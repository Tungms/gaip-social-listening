import { formatIsoDatesInText } from './format-date.ts'
import type {
  BrandRelevance,
  CaseDecision,
  CaseFlow,
  CaseIssue,
  CaseLogEntry,
  CaseLogKind,
  CaseResponseOption,
  CaseStatement,
  CaseStatus,
  CaseStep,
  CaseTask,
  CaseTextBasis,
  CaseTriage,
  CrisisLevel,
  IncidentCase,
  SpreadRadarMention,
  SpreadRadarResult,
  TriageDecision,
} from './types.ts'

// Pure state transitions of the 5-step case flow. No I/O and no Node imports: the host routes and
// the browser client both use this module, so a transition behaves the same on either side.

export const CASE_STEPS: readonly CaseStep[] = ['triage', 'issue', 'press', 'decision', 'close']

export const CASE_STEP_LABEL: Record<CaseStep, { title: string; question: string }> = {
  triage: { title: 'Sàng lọc', question: 'Có đụng tới mình?' },
  issue: { title: 'Vấn đề', question: 'Chuyện gì, ai nói?' },
  press: { title: 'Báo chí', question: 'Lan tới đâu?' },
  decision: { title: 'Quyết định', question: 'Phản hồi thế nào?' },
  close: { title: 'Thực hiện & đóng', question: 'Xong chưa?' },
}

export const RELEVANCE_LABEL: Record<BrandRelevance, string> = {
  direct: 'Trực tiếp',
  indirect: 'Gián tiếp',
  none: 'Không liên quan',
}

export const RESPONSE_OPTION_LABEL: Record<CaseResponseOption, string> = {
  watch: 'Theo dõi, chưa phát ngôn',
  prepare: 'Chuẩn bị sẵn, chưa công bố',
  respond: 'Đính chính hoặc ra phát ngôn',
}

/** Hours without a new article after which an opened case with no open task is suggested for closing. */
export const QUIET_HOURS_TO_CLOSE = 72

export type CaseFlowErrorCode =
  | 'REASON_REQUIRED'
  | 'NOT_OPENED'
  | 'NO_STATEMENTS'
  | 'EMPTY_TITLE'
  | 'TASKS_OPEN'
  | 'ALREADY_CLOSED'
  | 'NOT_CLOSED'
  | 'NOT_FOUND'

/** A refused transition; `code` lets the API answer 4xx and lets tests assert the exact rule. */
export class CaseFlowError extends Error {
  readonly code: CaseFlowErrorCode

  constructor(code: CaseFlowErrorCode, message: string) {
    super(message)
    this.name = 'CaseFlowError'
    this.code = code
  }
}

/** The part of a stored article the timeline, counts and summary read. */
export interface TimelineArticle {
  id: string
  title: string
  publisher: string
  url: string
  publishedAt: string
  /** Vietnam calendar day, YYYY-MM-DD. */
  publishedDate: string
}

/** A stored article together with the text the flow reasons over. */
export interface FlowArticle extends TimelineArticle {  /** Snippet stored with the article (for Google News: title and outlet only). */
  content: string
  /** Full article text when it was downloaded; empty otherwise. */
  fullText: string
}

export interface FlowMutation {
  flow: CaseFlow
  /** New lifecycle status, set only by transitions that mean a status change. */
  status?: CaseStatus
}

export function stepIndex(step: CaseStep): number {
  return CASE_STEPS.indexOf(step)
}

function laterStep(a: CaseStep, b: CaseStep): CaseStep {
  return stepIndex(a) >= stepIndex(b) ? a : b
}

/**
 * Flow of a case. Cases stored before v0.5 have no `flow`: a case still `new` starts at screening,
 * a `resolved` one is shown as closed, and any other status counts as already opened.
 */
export function resolveFlow(item: Pick<IncidentCase, 'flow' | 'status' | 'updatedAt'>): CaseFlow {
  if (item.flow) return item.flow
  if (item.status === 'resolved') {
    return {
      step: 'close',
      rejectedMentionIds: [],
      tasks: [],
      log: [],
      closedAt: item.updatedAt,
      closeReason: 'closed',
    }
  }
  return {
    step: item.status === 'new' ? 'triage' : 'issue',
    rejectedMentionIds: [],
    tasks: [],
    log: [],
  }
}

export function isOpened(flow: CaseFlow): boolean {
  return stepIndex(flow.step) >= stepIndex('issue') && !flow.closedAt
}

function logEntry(
  flow: CaseFlow,
  actor: string,
  kind: CaseLogKind,
  text: string,
  nowIso: string,
): CaseLogEntry {
  return { id: `log-${flow.log.length + 1}-${nowIso.replace(/\D/g, '').slice(0, 14)}`, at: nowIso, actor, kind, text }
}

function withLog(flow: CaseFlow, actor: string, kind: CaseLogKind, text: string, nowIso: string): CaseFlow {
  return { ...flow, log: [...flow.log, logEntry(flow, actor, kind, text, nowIso)] }
}

/** Starting flow for a case created from stored articles. */
export function createFlow(actor: string, articleCount: number, nowIso: string): CaseFlow {
  const base: CaseFlow = { step: 'triage', rejectedMentionIds: [], tasks: [], log: [] }
  return withLog(base, actor, 'created', `Tạo hồ sơ từ ${articleCount} bài đã lưu.`, nowIso)
}

// ---------------------------------------------------------------------------
// Step 1: screening
// ---------------------------------------------------------------------------

function normalizeForMatch(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whole-phrase match with Unicode word boundaries, so "Sun Group" never matches "Samsung group". */
export function containsPhrase(haystack: string, phrase: string): boolean {
  const words = normalizeForMatch(phrase)
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return false
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${words.map(escapeRegExp).join('\\s+')}(?=$|[^\\p{L}\\p{N}])`, 'u')
  return re.test(normalizeForMatch(haystack))
}

export function textBasis(articles: readonly FlowArticle[]): CaseTextBasis {
  if (articles.length === 0) return 'titles'
  const withText = articles.filter((a) => a.fullText.length > 0).length
  if (withText === 0) return 'titles'
  return withText === articles.length ? 'full_text' : 'mixed'
}

export interface RelevanceInput {
  articles: readonly FlowArticle[]
  brandKeywords: readonly string[]
  brandLocations: readonly string[]
  nowIso: string
}

/**
 * Brand relevance from what the articles say: a brand name anywhere in a title or text is direct,
 * a brand-related place without a brand name is indirect, anything else is none. The unknowns list
 * names what the stored text cannot answer.
 */
export function assessRelevance(input: RelevanceInput): CaseTriage {
  const { articles } = input
  const haystack = (a: FlowArticle) => `${a.title}\n${a.fullText || a.content}`
  const brandHits = new Map<string, FlowArticle[]>()
  const placeHits = new Map<string, FlowArticle[]>()
  for (const article of articles) {
    for (const term of input.brandKeywords) {
      if (containsPhrase(haystack(article), term)) brandHits.set(term, [...(brandHits.get(term) ?? []), article])
    }
    for (const term of input.brandLocations) {
      if (containsPhrase(haystack(article), term)) placeHits.set(term, [...(placeHits.get(term) ?? []), article])
    }
  }

  const basis = textBasis(articles)
  const reasons: string[] = []
  const unknowns: string[] = []
  let relevance: BrandRelevance = 'none'

  if (brandHits.size > 0) {
    relevance = 'direct'
    for (const [term, hits] of [...brandHits].slice(0, 3)) {
      const first = hits[0]!
      reasons.push(`${hits.length} bài nhắc "${term}", ví dụ ${first.publisher}: "${first.title}".`)
    }
  } else if (placeHits.size > 0) {
    relevance = 'indirect'
    for (const [term, hits] of [...placeHits].slice(0, 3)) {
      reasons.push(`${hits.length}/${articles.length} bài nhắc địa bàn "${term}" nhưng không nhắc tên thương hiệu.`)
    }
    unknowns.push('Chưa rõ đơn vị hoặc địa điểm trong sự việc có thuộc hệ thống của mình không.')
  } else {
    reasons.push('Không bài nào nhắc thương hiệu hay địa bàn liên quan.')
  }

  const withText = articles.filter((a) => a.fullText.length > 0).length
  if (articles.length === 0) {
    unknowns.push('Hồ sơ chưa có bài nào để xét.')
  } else if (basis !== 'full_text') {
    unknowns.push(
      withText === 0
        ? `Mới có tiêu đề của ${articles.length} bài, chưa đọc toàn văn; bài có thể nhắc thương hiệu ở phần nội dung.`
        : `Mới đọc toàn văn ${withText}/${articles.length} bài; các bài còn lại chỉ xét theo tiêu đề.`,
    )
  }

  return {
    relevance,
    reasons,
    unknowns,
    basis,
    assessedAt: input.nowIso,
  }
}

/** Stores a fresh assessment; an earlier decision stays until the user decides again. */
export function recordTriage(flow: CaseFlow, triage: CaseTriage): CaseFlow {
  const previous = flow.triage
  return {
    ...flow,
    triage: {
      ...triage,
      ...(previous?.decision
        ? {
            decision: previous.decision,
            ...(previous.dismissReason ? { dismissReason: previous.dismissReason } : {}),
            ...(previous.decidedAt ? { decidedAt: previous.decidedAt } : {}),
            ...(previous.decidedBy ? { decidedBy: previous.decidedBy } : {}),
          }
        : {}),
    },
  }
}

export interface TriageDecisionInput {
  decision: TriageDecision
  reason?: string
  actor: string
  nowIso: string
}

/** "Mở hồ sơ", "Chỉ theo dõi" or "Bỏ qua"; ignoring requires a reason. */
export function decideTriage(flow: CaseFlow, input: TriageDecisionInput): FlowMutation {
  if (flow.closedAt) throw new CaseFlowError('ALREADY_CLOSED', 'Hồ sơ đã đóng; mở lại hồ sơ trước khi sàng lọc.')
  const reason = input.reason?.trim() ?? ''
  if (input.decision === 'dismiss' && reason.length < 3) {
    throw new CaseFlowError('REASON_REQUIRED', 'Bỏ qua hồ sơ cần ghi lý do.')
  }
  const triage: CaseTriage = {
    ...(flow.triage ?? { relevance: 'none', reasons: [], unknowns: [], basis: 'titles', assessedAt: input.nowIso }),
    decision: input.decision,
    decidedAt: input.nowIso,
    decidedBy: input.actor,
    ...(input.decision === 'dismiss' ? { dismissReason: reason } : {}),
  }
  if (input.decision !== 'dismiss') delete triage.dismissReason

  if (input.decision === 'open') {
    const next = withLog({ ...flow, triage, step: laterStep(flow.step, 'issue') }, input.actor, 'triage', 'Mở hồ sơ để xử lý.', input.nowIso)
    return { flow: next, status: 'verifying' }
  }
  if (input.decision === 'watch') {
    return { flow: withLog({ ...flow, triage }, input.actor, 'triage', 'Chỉ theo dõi, chưa mở xử lý.', input.nowIso) }
  }
  const next = withLog(
    { ...flow, triage, step: 'close', closedAt: input.nowIso, closedBy: input.actor, closeReason: 'dismissed' },
    input.actor,
    'triage',
    `Bỏ qua hồ sơ. Lý do: ${reason}`,
    input.nowIso,
  )
  return { flow: next, status: 'resolved' }
}

// ---------------------------------------------------------------------------
// Step 2: issue statements
// ---------------------------------------------------------------------------

export interface RawStatement {
  text: string
  sources: Array<{ n: number; quote: string }>
}

function normalizeQuote(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[“”"'‘’]/g, '')
    .replace(/[\s ]+/g, ' ')
    .trim()
}

const MIN_QUOTE_CHARS = 8

/**
 * Keeps a statement only when at least one cited article exists and really contains the quoted
 * passage (the full text when downloaded, otherwise the title). Everything else is returned in
 * `unsupported` and never becomes a fact on screen.
 */
export function validateStatements(
  raw: readonly RawStatement[],
  articles: readonly FlowArticle[],
): { statements: CaseStatement[]; unsupported: string[]; basis: CaseTextBasis } {
  const statements: CaseStatement[] = []
  const unsupported: string[] = []
  const cited = new Set<string>()
  for (const item of raw) {
    const text = item.text.trim()
    if (!text) continue
    const sources: CaseStatement['sources'] = []
    for (const source of item.sources) {
      const article = articles[source.n - 1]
      const quote = source.quote.trim()
      if (!article || quote.length < MIN_QUOTE_CHARS) continue
      const raw = `${article.title}\n${article.fullText}`
      // The model reads dates as dd/MM/yyyy, so a quote may differ from the stored ISO text only there.
      const needle = normalizeQuote(quote)
      if (!normalizeQuote(raw).includes(needle) && !normalizeQuote(formatIsoDatesInText(raw)).includes(needle)) continue
      if (!sources.some((s) => s.mentionId === article.id && s.quote === quote)) {
        sources.push({ mentionId: article.id, quote })
        cited.add(article.id)
      }
    }
    if (sources.length === 0) {
      unsupported.push(text)
    } else {
      statements.push({ id: `stmt-${statements.length + 1}`, text, sources })
    }
  }
  return { statements, unsupported, basis: textBasis(articles.filter((a) => cited.has(a.id))) }
}

export interface IssueInput {
  statements: CaseStatement[]
  unsupported: string[]
  unknowns: string[]
  basis: CaseTextBasis
  model?: string
  actor: string
  nowIso: string
}

/** Stores a generated summary. Confirmation and verifier of an earlier summary do not carry over. */
export function recordIssue(flow: CaseFlow, input: IssueInput): CaseFlow {
  const issue: CaseIssue = {
    statements: input.statements,
    unsupported: input.unsupported,
    unknowns: input.unknowns,
    basis: input.basis,
    generatedAt: input.nowIso,
    ...(input.model ? { model: input.model } : {}),
    ...(flow.issue?.verifier ? { verifier: flow.issue.verifier } : {}),
    ...(flow.issue?.verifierRequestedAt ? { verifierRequestedAt: flow.issue.verifierRequestedAt } : {}),
  }
  const text = `Tạo tóm tắt: ${input.statements.length} ý có nguồn, ${input.unsupported.length} ý bị loại vì không có nguồn (${
    input.basis === 'full_text' ? 'đọc toàn văn' : input.basis === 'mixed' ? 'toàn văn một phần' : 'chỉ theo tiêu đề'
  }).`
  return withLog({ ...flow, issue }, input.actor, 'issue', text, input.nowIso)
}

export function assignVerifier(flow: CaseFlow, verifier: string, actor: string, nowIso: string): CaseFlow {
  const name = verifier.trim()
  if (!name) throw new CaseFlowError('REASON_REQUIRED', 'Cần nhập người xác minh.')
  if (!flow.issue) throw new CaseFlowError('NO_STATEMENTS', 'Chưa có tóm tắt để giao xác minh.')
  const issue: CaseIssue = { ...flow.issue, verifier: name, verifierRequestedAt: nowIso }
  return withLog({ ...flow, issue }, actor, 'issue', `Giao ${name} xác minh các điều chưa rõ.`, nowIso)
}

export function confirmIssue(flow: CaseFlow, actor: string, nowIso: string): CaseFlow {
  if (!isOpened(flow)) throw new CaseFlowError('NOT_OPENED', 'Cần mở hồ sơ ở bước Sàng lọc trước.')
  if (!flow.issue || flow.issue.statements.length === 0) {
    throw new CaseFlowError('NO_STATEMENTS', 'Chưa có ý nào có nguồn để xác nhận.')
  }
  const issue: CaseIssue = { ...flow.issue, confirmedAt: nowIso, confirmedBy: actor }
  return withLog(
    { ...flow, issue, step: laterStep(flow.step, 'press') },
    actor,
    'issue',
    `Xác nhận tóm tắt (${issue.statements.length} ý).`,
    nowIso,
  )
}

// ---------------------------------------------------------------------------
// Step 3: press
// ---------------------------------------------------------------------------

export interface DayCount {
  date: string
  count: number
}

/** Articles per Vietnam calendar day, oldest first. */
export function countByDay(articles: readonly TimelineArticle[]): DayCount[] {
  const counts = new Map<string, number>()
  for (const article of articles) counts.set(article.publishedDate, (counts.get(article.publishedDate) ?? 0) + 1)
  return [...counts].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date))
}

/** Articles oldest first; the first entry is the one the timeline marks as "đầu tiên". */
export function sortTimeline<T extends TimelineArticle>(articles: readonly T[]): T[] {
  return [...articles].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id))
}

/** Articles the latest radar scan suggested that are neither in the case nor rejected. */
export function pendingSuggestions(
  item: Pick<IncidentCase, 'drafts' | 'mentionIds'>,
  flow: CaseFlow,
): SpreadRadarMention[] {
  let radar: SpreadRadarResult | undefined
  for (const draft of item.drafts) {
    if (draft.kind === 'spread_radar') radar = draft.data
  }
  if (!radar) return []
  const linked = new Set(item.mentionIds)
  const rejected = new Set(flow.rejectedMentionIds)
  return radar.matchedMentions.filter((m) => !linked.has(m.id) && !rejected.has(m.id))
}

export function rejectSuggestion(flow: CaseFlow, mentionId: string, actor: string, title: string, nowIso: string): CaseFlow {
  if (flow.rejectedMentionIds.includes(mentionId)) return flow
  return withLog(
    { ...flow, rejectedMentionIds: [...flow.rejectedMentionIds, mentionId] },
    actor,
    'press',
    `Loại bài gợi ý: ${title}`,
    nowIso,
  )
}

export function logArticlesAttached(flow: CaseFlow, titles: readonly string[], how: 'accepted' | 'pasted', actor: string, nowIso: string): CaseFlow {
  if (titles.length === 0) return flow
  const verb = how === 'accepted' ? 'Nhận bài gợi ý' : 'Thêm bài từ link'
  const text = titles.length === 1 ? `${verb}: ${titles[0]}` : `${verb}: ${titles.length} bài.`
  return withLog(flow, actor, 'press', text, nowIso)
}

// ---------------------------------------------------------------------------
// Step 4: decision
// ---------------------------------------------------------------------------

export interface DecisionSuggestion {
  option: CaseResponseOption
  reason: string
}

/** Suggested response from relevance, severity and whether the issue was confirmed. */
export function suggestDecision(
  flow: CaseFlow,
  severity: CrisisLevel,
): DecisionSuggestion {
  const relevance = flow.triage?.relevance
  const confirmed = Boolean(flow.issue?.confirmedAt)
  if (relevance === 'direct' && severity >= 2) {
    return {
      option: 'respond',
      reason: 'Bài báo nhắc trực tiếp thương hiệu và hồ sơ ở cấp cảnh báo từ 2 trở lên; nên có phát ngôn hoặc đính chính.',
    }
  }
  if (relevance === 'direct') {
    return {
      option: 'prepare',
      reason: 'Bài báo nhắc trực tiếp thương hiệu nhưng mức độ còn thấp; nên soạn sẵn phát ngôn, chưa công bố.',
    }
  }
  return {
    option: 'watch',
    reason:
      relevance === 'indirect'
        ? 'Chỉ liên quan gián tiếp (cùng địa bàn), chưa bài nào nhắc thương hiệu. Lên tiếng lúc này có thể tự gắn mình vào vụ việc.'
        : confirmed
          ? 'Tóm tắt đã xác nhận không có ý nào nhắc thương hiệu.'
          : 'Chưa có căn cứ cho thấy sự việc đụng tới thương hiệu.',
  }
}

export function decideResponse(
  flow: CaseFlow,
  severity: CrisisLevel,
  input: { option: CaseResponseOption; note?: string; actor: string; nowIso: string },
): FlowMutation {
  if (!isOpened(flow)) throw new CaseFlowError('NOT_OPENED', 'Cần mở hồ sơ ở bước Sàng lọc trước.')
  const suggestion = suggestDecision(flow, severity)
  const note = input.note?.trim()
  const decision: CaseDecision = {
    option: input.option,
    suggested: suggestion.option,
    suggestedReason: suggestion.reason,
    ...(note ? { note } : {}),
    decidedAt: input.nowIso,
    decidedBy: input.actor,
    ...(flow.decision?.option === input.option && flow.decision.draftId ? { draftId: flow.decision.draftId } : {}),
  }
  const next = withLog(
    { ...flow, decision, step: laterStep(flow.step, 'close') },
    input.actor,
    'decision',
    `Quyết định: ${RESPONSE_OPTION_LABEL[input.option]}${input.option === suggestion.option ? ' (đúng gợi ý)' : ` (gợi ý là: ${RESPONSE_OPTION_LABEL[suggestion.option]})`}.`,
    input.nowIso,
  )
  return { flow: next, status: input.option === 'watch' ? 'verifying' : 'mitigating' }
}

export function linkDecisionDraft(flow: CaseFlow, draftId: string, actor: string, nowIso: string): CaseFlow {
  if (!flow.decision) throw new CaseFlowError('NOT_OPENED', 'Chọn cách xử lý trước khi soạn nháp.')
  return withLog(
    { ...flow, decision: { ...flow.decision, draftId } },
    actor,
    'decision',
    `AI soạn nháp cho phương án "${RESPONSE_OPTION_LABEL[flow.decision.option]}" từ tóm tắt và dòng thời gian báo chí.`,
    nowIso,
  )
}

// ---------------------------------------------------------------------------
// Step 5: tasks, log, closing
// ---------------------------------------------------------------------------

const DUE_RE = /^\d{4}-\d{2}-\d{2}$/

export function addTask(
  flow: CaseFlow,
  input: { title: string; assignee?: string; due?: string; actor: string; nowIso: string },
): CaseFlow {
  const title = input.title.trim()
  if (!title) throw new CaseFlowError('EMPTY_TITLE', 'Việc cần làm không được để trống.')
  const assignee = input.assignee?.trim()
  const due = input.due?.trim()
  if (due && !DUE_RE.test(due)) throw new CaseFlowError('EMPTY_TITLE', 'Hạn phải có dạng YYYY-MM-DD.')
  const maxSuffix = flow.tasks.reduce((max, t) => Math.max(max, Number(/(\d+)$/.exec(t.id)?.[1] ?? 0)), 0)
  const task: CaseTask = {
    id: `task-${maxSuffix + 1}`,
    title,
    ...(assignee ? { assignee } : {}),
    ...(due ? { due } : {}),
    done: false,
    createdAt: input.nowIso,
  }
  return withLog(
    { ...flow, tasks: [...flow.tasks, task] },
    input.actor,
    'task',
    `Thêm việc: ${title}${assignee ? ` · ${assignee}` : ''}${due ? ` · hạn ${formatDay(due)}` : ''}.`,
    input.nowIso,
  )
}

export function setTaskDone(flow: CaseFlow, taskId: string, done: boolean, actor: string, nowIso: string): CaseFlow {
  const task = flow.tasks.find((t) => t.id === taskId)
  if (!task) throw new CaseFlowError('NOT_FOUND', `Không tìm thấy việc '${taskId}'.`)
  if (task.done === done) return flow
  const tasks = flow.tasks.map((t) => {
    if (t.id !== taskId) return t
    const { doneAt: _doneAt, ...rest } = t
    return done ? { ...rest, done, doneAt: nowIso } : { ...rest, done }
  })
  return withLog({ ...flow, tasks }, actor, 'task', `${done ? 'Hoàn thành' : 'Mở lại'} việc: ${task.title}.`, nowIso)
}

export function removeTask(flow: CaseFlow, taskId: string, actor: string, nowIso: string): CaseFlow {
  const task = flow.tasks.find((t) => t.id === taskId)
  if (!task) throw new CaseFlowError('NOT_FOUND', `Không tìm thấy việc '${taskId}'.`)
  return withLog({ ...flow, tasks: flow.tasks.filter((t) => t.id !== taskId) }, actor, 'task', `Xóa việc: ${task.title}.`, nowIso)
}

export function logAlertSent(
  flow: CaseFlow,
  alert: { level: CrisisLevel; webhookSent: boolean },
  actor: string,
  nowIso: string,
): CaseFlow {
  return withLog(
    flow,
    actor,
    'alert',
    `Gửi cảnh báo cấp ${alert.level}${alert.webhookSent ? ' qua Webhook' : ' trong ứng dụng (Webhook chưa gửi)'}.`,
    nowIso,
  )
}

export interface CloseAdvice {
  suggest: boolean
  /** Hours since the newest article; null when the case has no dated article. */
  quietHours: number | null
  openTasks: number
}

/**
 * Closing is suggested when the case is open, no task is open, and the newest article is older
 * than `QUIET_HOURS_TO_CLOSE` hours.
 */
export function adviseClose(flow: CaseFlow, articles: readonly TimelineArticle[], nowIso: string): CloseAdvice {
  const openTasks = flow.tasks.filter((t) => !t.done).length
  const newest = articles
    .map((a) => Date.parse(a.publishedAt))
    .filter((t) => Number.isFinite(t))
    .reduce<number | null>((max, t) => (max === null || t > max ? t : max), null)
  const quietHours = newest === null ? null : Math.max(0, Math.floor((Date.parse(nowIso) - newest) / 3_600_000))
  return {
    suggest: isOpened(flow) && openTasks === 0 && quietHours !== null && quietHours >= QUIET_HOURS_TO_CLOSE,
    quietHours,
    openTasks,
  }
}

export function closeCase(
  flow: CaseFlow,
  input: { actor: string; nowIso: string; summary: string; acknowledgeOpenTasks?: boolean },
): FlowMutation {
  if (flow.closedAt) throw new CaseFlowError('ALREADY_CLOSED', 'Hồ sơ đã đóng.')
  if (!isOpened(flow)) throw new CaseFlowError('NOT_OPENED', 'Hồ sơ chưa mở xử lý; dùng "Bỏ qua" ở bước Sàng lọc.')
  const open = flow.tasks.filter((t) => !t.done).length
  if (open > 0 && !input.acknowledgeOpenTasks) {
    throw new CaseFlowError('TASKS_OPEN', `Còn ${open} việc chưa xong. Xác nhận đóng khi còn việc dở.`)
  }
  const next = withLog(
    { ...flow, step: 'close', closedAt: input.nowIso, closedBy: input.actor, closeReason: 'closed', closeSummary: input.summary },
    input.actor,
    'close',
    open > 0 ? `Đóng hồ sơ khi còn ${open} việc dở.` : 'Đóng hồ sơ.',
    input.nowIso,
  )
  return { flow: next, status: 'resolved' }
}

export function reopenCase(flow: CaseFlow, actor: string, nowIso: string): FlowMutation {
  if (!flow.closedAt) throw new CaseFlowError('NOT_CLOSED', 'Hồ sơ chưa đóng.')
  const { closedAt: _closedAt, closedBy: _closedBy, closeReason: _closeReason, closeSummary: _closeSummary, ...rest } = flow
  const opened = flow.triage?.decision === 'open' || flow.closeReason === 'closed'
  const next = withLog({ ...rest, step: opened ? 'issue' : 'triage' }, actor, 'reopen', 'Mở lại hồ sơ.', nowIso)
  return { flow: next, status: opened ? 'verifying' : 'new' }
}

// ---------------------------------------------------------------------------
// Presentation helpers shared by the UI and the one-page summary
// ---------------------------------------------------------------------------

export function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : isoDate
}

/** dd/MM/yyyy HH:mm in Vietnam time (+07:00) for an ISO timestamp. */
export function formatVietnamDateTime(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  const shifted = new Date(ms + 7 * 3_600_000).toISOString()
  return `${formatDay(shifted.slice(0, 10))} ${shifted.slice(11, 16)}`
}

/**
 * Article count shown in the case header. `linked` is the case's stored link count (the number the
 * case list shows); `loaded` is how many of them still exist in the store.
 */
export function describeArticleCount(linked: number, loaded: number): string {
  const missing = Math.max(0, linked - loaded)
  return missing > 0 ? `${linked} bài liên kết (${missing} bài không còn trong kho)` : `${linked} bài`
}

export interface NextActionView {
  pendingSuggestions: number
  advice: CloseAdvice
}

/** What the "Việc tiếp theo" panel says for the case's current step. */
export function nextAction(flow: CaseFlow, view: NextActionView, viewedStep: CaseStep = flow.step): string {
  if (flow.closedAt) {
    return flow.closeReason === 'dismissed'
      ? 'Hồ sơ đã bỏ qua. Có thể mở lại nếu có bài mới nhắc tới thương hiệu.'
      : 'Hồ sơ đã đóng. Tải bản tổng kết 1 trang hoặc mở lại nếu có bài mới.'
  }
  switch (viewedStep) {
    case 'triage':
      if (!flow.triage) return 'Bấm "Đánh giá liên quan" để xem sự việc có đụng tới thương hiệu không.'
      if (flow.triage.decision === 'watch') return 'Đang chỉ theo dõi. Mở hồ sơ khi có bài nhắc tới thương hiệu.'
      return 'Quyết định mở hồ sơ, chỉ theo dõi hay bỏ qua (cần ghi lý do).'
    case 'issue':
      if (!flow.issue) return 'Tải toàn văn bài và tạo tóm tắt; mỗi ý phải có bài nguồn.'
      if (!flow.issue.confirmedAt) return 'Mở bài nguồn kiểm tra từng ý, rồi xác nhận tóm tắt hoặc giao người xác minh.'
      return 'Tóm tắt đã xác nhận. Sang bước Báo chí.'
    case 'press':
      if (view.pendingSuggestions > 0) return `Duyệt ${view.pendingSuggestions} bài mới được gợi ý, nhận hoặc loại từng bài.`
      return 'Xem độ lan truyền, thêm bài còn thiếu bằng link, rồi sang bước Quyết định.'
    case 'decision':
      return flow.decision
        ? 'Đã chốt cách xử lý. Sang bước Thực hiện & đóng.'
        : 'Chọn một hướng xử lý rồi bấm "Chốt quyết định"; có thể nhờ AI soạn nháp từ bước 2 và 3.'
    case 'close':
      if (view.advice.openTasks > 0) return `Còn ${view.advice.openTasks} việc chưa xong. Hoàn thành hoặc giao lại trước khi đóng.`
      if (view.advice.suggest) return `Đã ${view.advice.quietHours} giờ không có bài mới và không còn việc dở: nên đóng hồ sơ.`
      return 'Thêm việc cần làm và người phụ trách. Đóng hồ sơ khi 72 giờ không có bài mới và hết việc dở.'
  }
}

export interface CloseSummaryInput {
  title: string
  severity: CrisisLevel
  flow: CaseFlow
  articles: readonly TimelineArticle[]
  alertCount: number
  nowIso: string
}

/** One-page Markdown summary written when the case is closed. */
export function buildCloseSummary(input: CloseSummaryInput): string {
  const { flow } = input
  const timeline = sortTimeline(input.articles)
  const first = timeline[0]
  const last = timeline[timeline.length - 1]
  const outlets = [...new Set(timeline.map((a) => a.publisher))]
  const lines: string[] = [`# Tổng kết hồ sơ sự vụ: ${input.title}`, '']
  lines.push(`- Mức độ: cấp ${input.severity} · Đóng lúc ${formatVietnamDateTime(input.nowIso)}`)
  if (first && last) {
    lines.push(`- Bài đầu tiên: ${formatVietnamDateTime(first.publishedAt)} (${first.publisher}) · bài mới nhất: ${formatVietnamDateTime(last.publishedAt)} (${last.publisher})`)
    lines.push(`- ${timeline.length} bài từ ${outlets.length} báo`)
  }
  if (flow.triage) lines.push(`- Liên quan thương hiệu: ${RELEVANCE_LABEL[flow.triage.relevance]}`)
  lines.push('', '## Chuyện gì đã xảy ra')
  if (flow.issue && flow.issue.statements.length > 0) {
    flow.issue.statements.forEach((s, i) => {
      const refs = s.sources
        .map((src) => input.articles.find((a) => a.id === src.mentionId))
        .filter((a): a is TimelineArticle => Boolean(a))
        .map((a) => a.publisher)
      lines.push(`${i + 1}. ${s.text} (${[...new Set(refs)].join(', ')})`)
    })
    if (!flow.issue.confirmedAt) lines.push('', '_Tóm tắt chưa được xác nhận._')
  } else {
    lines.push('Chưa có tóm tắt có nguồn.')
  }
  if (flow.issue && flow.issue.unknowns.length > 0) {
    lines.push('', '## Điều còn chưa rõ', ...flow.issue.unknowns.map((u) => `- ${u}`))
  }
  lines.push('', '## Quyết định')
  lines.push(
    flow.decision
      ? `${RESPONSE_OPTION_LABEL[flow.decision.option]} (${flow.decision.decidedBy}, ${formatVietnamDateTime(flow.decision.decidedAt)})${flow.decision.note ? `. Ghi chú: ${flow.decision.note}` : ''}`
      : 'Không ghi nhận quyết định.',
  )
  const done = flow.tasks.filter((t) => t.done)
  const open = flow.tasks.filter((t) => !t.done)
  lines.push('', `## Việc đã làm (${done.length}/${flow.tasks.length})`)
  for (const task of flow.tasks) {
    lines.push(`- [${task.done ? 'x' : ' '}] ${task.title}${task.assignee ? ` · ${task.assignee}` : ''}${task.due ? ` · hạn ${formatDay(task.due)}` : ''}`)
  }
  if (open.length > 0) lines.push(`_Đóng khi còn ${open.length} việc chưa xong._`)
  lines.push('', `Cảnh báo đã gửi: ${input.alertCount}.`)
  return lines.join('\n')
}
