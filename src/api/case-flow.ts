import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ActionEngineError } from '../ai/action-engine.ts'
import {
  CaseFlowError,
  addTask,
  assessRelevance,
  assignVerifier,
  buildCloseSummary,
  closeCase,
  confirmIssue,
  decideResponse,
  decideTriage,
  formatDay,
  formatVietnamDateTime,
  linkDecisionDraft,
  logAlertSent,
  logArticlesAttached,
  pendingSuggestions,
  recordIssue,
  recordTriage,
  rejectSuggestion,
  removeTask,
  reopenCase,
  resolveFlow,
  setTaskDone,
  sortTimeline,
  validateStatements,
  type FlowArticle,
  type FlowMutation,
} from '../case-flow.ts'
import { fetchArticle, fullTextOf } from '../pipeline/article-text.ts'
import { normalizeMention } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import { updateCaseAtomically } from '../storage/case-update.ts'
import {
  caseResponseOptionSchema,
  triageDecisionSchema,
  type CaseArticleDto,
  type CaseDraft,
  type CaseFlow,
  type IncidentCase,
  type MentionRecord,
  type TextLoadResult,
} from '../types.ts'
import { jsonError, jsonOk } from './http.ts'

/** Brand names and places used for screening when the plugin config does not list any. */
export const DEFAULT_BRAND_KEYWORDS: readonly string[] = [
  'Sun Group',
  'Sungroup',
  'Sun World',
  'Sun Property',
  'Sun Hospitality',
  'Sun Premier Village',
]
export const DEFAULT_BRAND_LOCATIONS: readonly string[] = ['Phú Quốc', 'APEC']

const TEXT_FETCH_CONCURRENCY = 4
const MAX_TEXTS_PER_CALL = 20
const MAX_CASE_ARTICLES = 200

export const flowOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('assess_triage') }),
  z.object({
    op: z.literal('decide_triage'),
    decision: triageDecisionSchema,
    reason: z.string().optional(),
  }),
  z.object({ op: z.literal('load_texts') }),
  z.object({ op: z.literal('generate_issue') }),
  z.object({ op: z.literal('assign_verifier'), verifier: z.string() }),
  z.object({ op: z.literal('confirm_issue') }),
  z.object({
    op: z.literal('review_suggestion'),
    mentionId: z.string().min(1),
    accept: z.boolean(),
  }),
  z.object({ op: z.literal('add_link'), url: z.string().min(1) }),
  z.object({
    op: z.literal('decide_response'),
    option: caseResponseOptionSchema,
    note: z.string().optional(),
  }),
  z.object({ op: z.literal('draft_response') }),
  z.object({
    op: z.literal('add_task'),
    title: z.string(),
    assignee: z.string().optional(),
    due: z.string().optional(),
  }),
  z.object({ op: z.literal('set_task'), taskId: z.string().min(1), done: z.boolean() }),
  z.object({ op: z.literal('remove_task'), taskId: z.string().min(1) }),
  z.object({ op: z.literal('close'), acknowledgeOpenTasks: z.boolean().optional() }),
  z.object({ op: z.literal('reopen') }),
])

export type FlowOp = z.infer<typeof flowOpSchema>

function toFlowArticle(m: MentionRecord): FlowArticle {
  return {
    id: m.id,
    title: m.title,
    publisher: m.publisher,
    url: m.url,
    publishedAt: m.publishedAt,
    publishedDate: m.publishedDate,
    content: m.content,
    fullText: fullTextOf(m),
  }
}

export function toCaseArticleDto(m: MentionRecord): CaseArticleDto {
  const text = fullTextOf(m)
  return {
    id: m.id,
    title: m.title,
    publisher: m.publisher,
    url: m.url,
    publishedAt: m.publishedAt,
    publishedDate: m.publishedDate,
    hasFullText: text.length > 0,
    textChars: text.length,
  }
}

export async function loadCaseMentions(runtime: ListeningRuntime, item: IncidentCase): Promise<MentionRecord[]> {
  const ids = item.mentionIds.slice(0, MAX_CASE_ARTICLES)
  if (ids.length === 0) return []
  const found = runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(ids) : runtime.repo.getByIds(ids)
  return [...found].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id))
}

/** Case with the flow filled in for cases stored before v0.5; the stored case is not changed. */
export function withResolvedFlow(item: IncidentCase): IncidentCase {
  return { ...item, flow: resolveFlow(item) }
}

export async function describeCase(
  runtime: ListeningRuntime,
  item: IncidentCase,
): Promise<{ case: IncidentCase; articles: CaseArticleDto[] }> {
  const mentions = await loadCaseMentions(runtime, item)
  return { case: withResolvedFlow(item), articles: mentions.map(toCaseArticleDto) }
}

async function saveMentionText(runtime: ListeningRuntime, id: string, text: string): Promise<void> {
  if (runtime.mentionsAsync) await runtime.mentionsAsync.updateMediaText(id, text)
  else runtime.repo.updateMediaText(id, text)
}

/**
 * Downloads full text for articles that have none and stores it in the article's `mediaText`.
 * Articles already holding full text are skipped, so a repeat call only retries failures.
 */
export async function loadArticleTexts(
  runtime: ListeningRuntime,
  mentions: readonly MentionRecord[],
  signal?: AbortSignal,
): Promise<TextLoadResult[]> {
  const missing = mentions.filter((m) => m.channelType === 'press' && !fullTextOf(m)).slice(0, MAX_TEXTS_PER_CALL)
  const results: TextLoadResult[] = []
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < missing.length) {
      const mention = missing[cursor++]!
      signal?.throwIfAborted()
      try {
        const article = await fetchArticle(mention.url, { fetchImpl: runtime.fetchImpl, signal })
        await saveMentionText(runtime, mention.id, article.text)
        mention.mediaText = article.text
        results.push({ id: mention.id, title: mention.title, ok: true, chars: article.text.length })
      } catch (error) {
        if (signal?.aborted) throw error
        results.push({
          id: mention.id,
          title: mention.title,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(TEXT_FETCH_CONCURRENCY, missing.length) }, worker))
  return results
}

export interface FlowEnv {
  runtime: ListeningRuntime
  caseId: string
  actor: string
  nowIso: string
  signal?: AbortSignal
}

/** Maps a refused transition to a 4xx answer; anything else is left to the caller's error handling. */
export function flowErrorResponse(error: unknown): Response | null {
  if (error instanceof CaseFlowError) {
    return jsonError(error.code === 'NOT_FOUND' ? 404 : 409, `CASE_${error.code}`, error.message)
  }
  return null
}

function applyMutation(item: IncidentCase, mutation: FlowMutation, nowIso: string): IncidentCase {
  return {
    ...item,
    flow: mutation.flow,
    ...(mutation.status ? { status: mutation.status } : {}),
    updatedAt: nowIso,
  }
}

function applyFlow(item: IncidentCase, flow: CaseFlow, nowIso: string): IncidentCase {
  return { ...item, flow, updatedAt: nowIso }
}

function hostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'Không rõ nguồn'
  }
}

function describeDay(m: Pick<MentionRecord, 'publishedAt' | 'publishedDate'>): string {
  return m.publishedAt ? formatVietnamDateTime(m.publishedAt) : formatDay(m.publishedDate)
}

function buildDraftContext(item: IncidentCase, flow: CaseFlow, mentions: readonly MentionRecord[]): string {
  const timeline = sortTimeline(mentions.map(toFlowArticle))
  const lines: string[] = [`Hồ sơ: ${item.title}`]
  const issue = flow.issue
  if (issue && issue.statements.length > 0) {
    lines.push(`Các ý ${issue.confirmedAt ? 'đã được xác nhận' : 'CHƯA được xác nhận'} (mỗi ý có bài nguồn):`)
    issue.statements.forEach((s, i) => {
      const cites = s.sources
        .map((src) => timeline.find((a) => a.id === src.mentionId))
        .filter((a): a is FlowArticle => Boolean(a))
        .map((a) => `${a.publisher} ${formatVietnamDateTime(a.publishedAt)}`)
      lines.push(`${i + 1}. ${s.text} [${cites.join('; ')}]`)
    })
    if (issue.unknowns.length > 0) lines.push(`Điều chưa rõ: ${issue.unknowns.join('; ')}`)
  }
  if (timeline.length > 0) {
    const first = timeline[0]!
    const last = timeline[timeline.length - 1]!
    lines.push(
      `Báo chí: ${timeline.length} bài từ ${new Set(timeline.map((a) => a.publisher)).size} báo; bài đầu tiên ${formatVietnamDateTime(first.publishedAt)} (${first.publisher}), bài mới nhất ${formatVietnamDateTime(last.publishedAt)} (${last.publisher}).`,
    )
  }
  if (flow.triage) {
    lines.push(`Liên quan thương hiệu: ${flow.triage.relevance}. ${flow.triage.reasons.join(' ')}`)
  }
  if (flow.decision?.note) lines.push(`Ghi chú người xử lý: ${flow.decision.note}`)
  return lines.join('\n')
}

/**
 * Runs one flow operation. Slow work (downloads, AI) happens before the write; the write itself is
 * applied to the case as stored at that moment, so edits made meanwhile are kept.
 */
export async function runFlowOp(env: FlowEnv, op: FlowOp): Promise<Response> {
  const { runtime, caseId, actor, nowIso, signal } = env
  const workflow = runtime.workflow
  if (!workflow) return jsonError(503, 'WORKFLOW_UNAVAILABLE', 'Kho trạng thái Hồ sơ sự vụ chưa được khởi tạo.')

  const existing = await workflow.getCase(caseId)
  if (!existing) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${caseId}'.`)

  const save = async (mutate: (fresh: IncidentCase) => IncidentCase): Promise<IncidentCase> => {
    const saved = await updateCaseAtomically(workflow, caseId, mutate)
    if (!saved) throw new CaseFlowError('NOT_FOUND', `Hồ sơ '${caseId}' đã bị xóa.`)
    return saved
  }
  const respond = async (saved: IncidentCase, extra: Record<string, unknown> = {}): Promise<Response> =>
    jsonOk({ ...(await describeCase(runtime, saved)), ...extra })
  const flowOf = (fresh: IncidentCase): CaseFlow => resolveFlow(fresh)

  try {
    switch (op.op) {
      case 'assess_triage': {
        const mentions = await loadCaseMentions(runtime, existing)
        const triage = assessRelevance({
          articles: mentions.map(toFlowArticle),
          brandKeywords: runtime.config.brandKeywords ?? DEFAULT_BRAND_KEYWORDS,
          brandLocations: runtime.config.brandLocations ?? DEFAULT_BRAND_LOCATIONS,
          nowIso,
        })
        return respond(await save((fresh) => applyFlow(fresh, recordTriage(flowOf(fresh), triage), nowIso)))
      }

      case 'decide_triage': {
        const saved = await save((fresh) =>
          applyMutation(
            fresh,
            decideTriage(flowOf(fresh), { decision: op.decision, reason: op.reason, actor, nowIso }),
            nowIso,
          ),
        )
        return respond(saved)
      }

      case 'load_texts': {
        const mentions = await loadCaseMentions(runtime, existing)
        const results = await loadArticleTexts(runtime, mentions, signal)
        return respond(existing, { textResults: results })
      }

      case 'generate_issue': {
        if (!runtime.actionEngine) {
          return jsonError(503, 'AI_UNAVAILABLE', 'Động cơ AI chưa được khởi tạo trên GenAI Platform.')
        }
        const mentions = await loadCaseMentions(runtime, existing)
        if (mentions.length === 0) return jsonError(409, 'CASE_NO_ARTICLES', 'Hồ sơ chưa có bài nào để tóm tắt.')
        const articles = mentions.map(toFlowArticle)
        const draft = await runtime.actionEngine.generateCaseIssue({
          incidentTitle: existing.title,
          articles: articles.map((a) => ({
            publisher: a.publisher,
            publishedAt: formatVietnamDateTime(a.publishedAt),
            title: a.title,
            text: a.fullText,
          })),
          signal,
        })
        const checked = validateStatements(draft.statements, articles)
        const withoutText = articles.filter((a) => !a.fullText).length
        const unknowns = [...draft.unknowns.map((u) => u.trim()).filter(Boolean)]
        if (withoutText > 0) {
          unknowns.push(
            withoutText === articles.length
              ? `Chưa đọc được toàn văn bài nào; các ý chỉ dựa trên tiêu đề (${articles.length} bài).`
              : `Chưa đọc được toàn văn ${withoutText}/${articles.length} bài; các bài đó chỉ dựa trên tiêu đề.`,
          )
        }
        const model = runtime.actionEngine.getCurrentModelLabel()
        const saved = await save((fresh) =>
          applyFlow(
            fresh,
            recordIssue(flowOf(fresh), {
              statements: checked.statements,
              unsupported: checked.unsupported,
              unknowns,
              basis: withoutText === 0 ? 'full_text' : withoutText === articles.length ? 'titles' : 'mixed',
              ...(model ? { model } : {}),
              actor,
              nowIso,
            }),
            nowIso,
          ),
        )
        return respond(saved)
      }

      case 'assign_verifier': {
        const saved = await save((fresh) => {
          const flow = assignVerifier(flowOf(fresh), op.verifier, actor, nowIso)
          return applyFlow(
            fresh,
            addTask(flow, {
              title: 'Xác minh các điều chưa rõ trong tóm tắt hồ sơ',
              assignee: op.verifier,
              actor,
              nowIso,
            }),
            nowIso,
          )
        })
        return respond(saved)
      }

      case 'confirm_issue':
        return respond(await save((fresh) => applyFlow(fresh, confirmIssue(flowOf(fresh), actor, nowIso), nowIso)))

      case 'review_suggestion': {
        if (!op.accept) {
          const radarTitle = pendingSuggestions(existing, flowOf(existing)).find((m) => m.id === op.mentionId)?.title ?? op.mentionId
          const saved = await save((fresh) =>
            applyFlow(fresh, rejectSuggestion(flowOf(fresh), op.mentionId, actor, radarTitle, nowIso), nowIso),
          )
          return respond(saved)
        }
        const suggestion = pendingSuggestions(existing, flowOf(existing)).find((m) => m.id === op.mentionId)
        if (!suggestion) {
          return jsonError(404, 'NOT_FOUND', 'Bài gợi ý này không còn trong danh sách chờ duyệt.')
        }
        const stored = runtime.mentionsAsync
          ? await runtime.mentionsAsync.getByIds([suggestion.id])
          : runtime.repo.getByIds([suggestion.id])
        if (stored.length === 0) {
          const record: MentionRecord = {
            ...normalizeMention(
              {
                source: 'rss_news',
                channelType: suggestion.channel,
                publisher: suggestion.sourceName,
                publisherTier: suggestion.tier,
                url: suggestion.url,
                title: suggestion.title,
                content: suggestion.snippet ?? '',
                publishedAtRaw: suggestion.publishedDate,
              },
              new Date(nowIso),
            ),
            id: suggestion.id,
          }
          if (runtime.mentionsAsync) await runtime.mentionsAsync.upsertMany([record])
          else runtime.repo.upsertMany([record])
        }
        const saved = await save((fresh) => {
          const mentionIds = fresh.mentionIds.includes(suggestion.id) ? fresh.mentionIds : [...fresh.mentionIds, suggestion.id]
          const drafts: CaseDraft[] = fresh.drafts.map((d) =>
            d.kind === 'spread_radar'
              ? {
                  ...d,
                  data: {
                    ...d.data,
                    matchedMentions: d.data.matchedMentions.map((m) => (m.id === suggestion.id ? { ...m, alreadyLinked: true } : m)),
                  },
                }
              : d,
          )
          return {
            ...applyFlow(fresh, logArticlesAttached(flowOf(fresh), [suggestion.title], 'accepted', actor, nowIso), nowIso),
            mentionIds,
            drafts,
          }
        })
        return respond(saved)
      }

      case 'add_link': {
        let target: URL
        try {
          target = new URL(op.url.trim())
        } catch {
          return jsonError(400, 'INVALID_INPUT', 'Link không hợp lệ. Hãy dán địa chỉ đầy đủ bắt đầu bằng http hoặc https.')
        }
        const article = await fetchArticle(target.toString(), { fetchImpl: runtime.fetchImpl, signal })
        const record: MentionRecord = normalizeMention(
          {
            source: 'rss_news',
            channelType: 'press',
            publisher: article.publisher ?? hostnameLabel(article.finalUrl),
            url: target.toString(),
            title: article.title ?? hostnameLabel(article.finalUrl),
            content: article.text.slice(0, 400),
            mediaText: article.text,
            publishedAtRaw: article.publishedAt ?? null,
          },
          new Date(nowIso),
        )
        if (runtime.mentionsAsync) await runtime.mentionsAsync.upsertMany([record])
        else runtime.repo.upsertMany([record])
        const stored = (runtime.mentionsAsync
          ? await runtime.mentionsAsync.getByIds([record.id])
          : runtime.repo.getByIds([record.id]))[0] ?? record
        const alreadyIn = existing.mentionIds.includes(stored.id)
        const saved = await save((fresh) => {
          const base = fresh.mentionIds.includes(stored.id) ? fresh.mentionIds : [...fresh.mentionIds, stored.id]
          const flow = alreadyIn ? flowOf(fresh) : logArticlesAttached(flowOf(fresh), [stored.title], 'pasted', actor, nowIso)
          return { ...applyFlow(fresh, flow, nowIso), mentionIds: base }
        })
        return respond(saved, {
          addedArticle: { ...toCaseArticleDto(stored), dateUncertain: stored.dateUncertain, alreadyInCase: alreadyIn },
        })
      }

      case 'decide_response': {
        const saved = await save((fresh) =>
          applyMutation(
            fresh,
            decideResponse(flowOf(fresh), fresh.severity, { option: op.option, note: op.note, actor, nowIso }),
            nowIso,
          ),
        )
        return respond(saved)
      }

      case 'draft_response': {
        const flow = flowOf(existing)
        if (flow.decision?.option !== 'prepare' && flow.decision?.option !== 'respond') {
          return jsonError(409, 'CASE_NO_DECISION', 'Chỉ soạn nháp khi đã chọn "Chuẩn bị sẵn" hoặc "Đính chính hoặc ra phát ngôn".')
        }
        if (!runtime.actionEngine) {
          return jsonError(503, 'AI_UNAVAILABLE', 'Động cơ AI chưa được khởi tạo trên GenAI Platform.')
        }
        const mentions = await loadCaseMentions(runtime, existing)
        const pack = await runtime.actionEngine.generateCrisisPack({
          incidentTitle: existing.title,
          mentions: mentions.map((m) => ({ ...m, content: fullTextOf(m) || m.content })),
          caseContext: [
            `Phương án đã chọn: ${flow.decision.option === 'respond' ? 'đính chính hoặc ra phát ngôn' : 'chuẩn bị sẵn, chưa công bố'}.`,
            buildDraftContext(existing, flow, mentions),
          ].join('\n'),
          signal,
        })
        const model = runtime.actionEngine.getCurrentModelLabel()
        const draft: CaseDraft = {
          id: `draft-${randomUUID().slice(0, 8)}`,
          kind: 'crisis_pack',
          createdAt: nowIso,
          ...(model ? { model } : {}),
          data: pack,
        }
        const saved = await save((fresh) => {
          const checklist =
            fresh.checklist.length > 0
              ? fresh.checklist
              : pack.checklist.map((item, idx) => ({
                  id: `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
                  window: item.window,
                  department: item.department,
                  action: item.action,
                  done: item.done ?? false,
                }))
          return {
            ...applyFlow(fresh, linkDecisionDraft(flowOf(fresh), draft.id, actor, nowIso), nowIso),
            checklist,
            drafts: [...fresh.drafts, draft],
          }
        })
        return respond(saved)
      }

      case 'add_task':
        return respond(
          await save((fresh) =>
            applyFlow(fresh, addTask(flowOf(fresh), { title: op.title, assignee: op.assignee, due: op.due, actor, nowIso }), nowIso),
          ),
        )

      case 'set_task':
        return respond(await save((fresh) => applyFlow(fresh, setTaskDone(flowOf(fresh), op.taskId, op.done, actor, nowIso), nowIso)))

      case 'remove_task':
        return respond(await save((fresh) => applyFlow(fresh, removeTask(flowOf(fresh), op.taskId, actor, nowIso), nowIso)))

      case 'close': {
        const mentions = await loadCaseMentions(runtime, existing)
        const saved = await save((fresh) => {
          const flow = flowOf(fresh)
          const summary = buildCloseSummary({
            title: fresh.title,
            severity: fresh.severity,
            flow,
            articles: mentions.map(toFlowArticle),
            alertCount: fresh.alertIds.length,
            nowIso,
          })
          return applyMutation(
            fresh,
            closeCase(flow, { actor, nowIso, summary, acknowledgeOpenTasks: op.acknowledgeOpenTasks }),
            nowIso,
          )
        })
        return respond(saved)
      }

      case 'reopen':
        return respond(await save((fresh) => applyMutation(fresh, reopenCase(flowOf(fresh), actor, nowIso), nowIso)))
    }
  } catch (error) {
    const refused = flowErrorResponse(error)
    if (refused) return refused
    if (error instanceof ActionEngineError) {
      const status = error.code === 'LLM_ABORTED' ? 499 : error.code === 'LLM_UNAVAILABLE' || error.code === 'MODEL_UNAVAILABLE' ? 503 : 502
      return jsonError(status, error.code, error.message)
    }
    if (signal?.aborted) return jsonError(499, 'ABORTED', 'Yêu cầu đã bị hủy.')
    if (op.op === 'add_link') {
      return jsonError(422, 'ARTICLE_UNREADABLE', `Không đọc được bài từ link này: ${error instanceof Error ? error.message : String(error)}`)
    }
    throw error
  }
}

/** Records a sent alert in the case's handling log. Dry runs and suppressed duplicates are not logged. */
export async function logCaseAlert(
  runtime: ListeningRuntime,
  caseId: string,
  alert: { alertId: string; level: 1 | 2 | 3; webhookSent: boolean },
  actor: string,
  nowIso: string,
): Promise<void> {
  const workflow = runtime.workflow
  if (!workflow) return
  await updateCaseAtomically(workflow, caseId, (fresh) => {
    const flow = logAlertSent(resolveFlow(fresh), alert, actor, nowIso)
    return {
      ...fresh,
      alertIds: fresh.alertIds.includes(alert.alertId) ? fresh.alertIds : [...fresh.alertIds, alert.alertId],
      flow,
      updatedAt: nowIso,
    }
  })
}

