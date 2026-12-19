import { createHash, randomUUID } from 'node:crypto'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { z } from 'zod'
import { ActionEngineError } from '../ai/action-engine.ts'
import { extractCaseKeywords, runSpreadRadar } from '../ai/spread-radar.ts'
import { formatIsoDatesInText } from '../format-date.ts'
import { actorFromRequest, jsonError, jsonOk } from './http.ts'
import {
  describeCase,
  flowErrorResponse,
  logCaseAlert,
  runFlowOp,
  flowOpSchema,
} from './case-flow.ts'
import { CaseFlowError, createFlow } from '../case-flow.ts'
import { updateCaseAtomically } from '../storage/case-update.ts'
import { assertSafePublicUrl } from '../pipeline/media.ts'
import {
  HEALTH_WINDOW_DAYS,
  computeBrandHealth,
  healthOverrideIds,
  type BrandHealth,
} from '../pipeline/health-score.ts'
import {
  assignEventClusters,
  computeClusterWindowStartIso,
  consolidateMentionClusters,
  normalizeMention,
  toVietnamIso,
} from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import { runPollerCycle } from '../scheduler/poller.ts'
import { buildDailyPressReportFromMentions } from '../storage/bigquery-repo.ts'
import { applyOverride } from '../storage/hybrid-factory.ts'
import type { DailyPressReport, WorkflowStateStore } from '../storage/repository.ts'
import { buildAlertDedupKey } from '../tools/send-alert.ts'
import {
  aiActionRequestSchema,
  backupBundleSchema,
  caseChecklistItemSchema,
  caseStatusSchema,
  channelTypeSchema,
  crisisLevelSchema,
  handledStatusSchema,
  mentionRecordSchema,
  mentionSourceSchema,
  overviewQuerySchema,
  publisherTierSchema,
  sentimentSchema,
  socialCareTagSchema,
  watchlistRecordSchema,
  type AiActionResponse,
  type AlertChannel,
  type AlertHistoryRecord,
  type CaseChecklistItem,
  type CaseDraft,
  type CaseStatus,
  type ChannelType,
  type ChecklistActionOutput,
  type CrisisLevel,
  type DailyTrendPoint,
  type IncidentCase,
  type LabelOverride,
  type MentionRecord,
  type MentionSource,
  type MentionWithOverride,
  type OverviewClusterSummary,
  type OverviewDateRange,
  type OverviewKpis,
  type OverviewQuery,
  type OverviewResponse,
  type PressDigestRecord,
  type Sentiment,
  type SocialCareChannel,
  type StorageBackendStatus,
  type TriageBatchItemResult,
  type WatchlistRecord,
} from '../types.ts'

export type ConnectionFetchMethod = 'GET' | 'HEAD' | 'POST'
export type ConnectionRequestBodyMode = 'buffered' | 'streaming'

export interface ConnectionFetchRoute {
  readonly path: string
  readonly methods: readonly ConnectionFetchMethod[]
  readonly requestBody: ConnectionRequestBodyMode
  readonly fetch: (request: Request) => Promise<Response>
}

export interface HostConnectionFetchLike {
  register(route: ConnectionFetchRoute): () => Promise<void> | void
}

export interface ConnectionContextLike {
  readonly connection: {
    readonly fetch: HostConnectionFetchLike
  }
  effect?: (
    fn: () => (() => Promise<void> | void) | void,
    label?: string,
  ) => unknown
}

export const SOCIAL_LISTENING_ROUTE_PATHS = [
  '/api/social-listening/treg-catalog',
  '/api/social-listening/overview',
  '/api/social-listening/fetch',
  '/api/social-listening/override',
  '/api/social-listening/cases',
  '/api/social-listening/ai-action',
  '/api/social-listening/report',
  '/api/social-listening/watchlists',
  '/api/social-listening/alert',
  '/api/social-listening/backup',
] as const

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const WEBHOOK_TIMEOUT_MS = 10_000
const TEAMS_WORKFLOW_URL_RE = /logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform/i
const OVERVIEW_DEFAULT_DISPLAY_LIMIT = 200
const OVERVIEW_AGGREGATION_LIMIT = 2000
const DEFAULT_TRIAGE_BATCH_SIZE = 20
const MAX_TRIAGE_BATCH_SIZE = 25
const MAX_FETCH_AUTO_TRIAGE = 60

// ---------------------------------------------------------------------------
// Input validation schemas
// ---------------------------------------------------------------------------

const isoDateStringSchema = z.string().regex(ISO_DATE_RE, 'Yêu cầu định dạng ngày YYYY-MM-DD')

const fetchRequestSchema = z.object({
  apifyManual: z.boolean().optional(),
  watchlistId: z.string().min(1).optional(),
  keywords: z.array(z.string().min(1)).optional(),
  sources: z.array(mentionSourceSchema).optional(),
  sinceHours: z.number().int().min(1).max(720).optional(),
  limit: z.number().int().min(1).max(200).optional(),
  runTriage: z.boolean().optional(),
})

const overrideRequestSchema = z.object({
  mentionId: z.string().min(1, 'Thiếu mentionId'),
  isRelevant: z.boolean().optional(),
  isOldRecycled: z.boolean().optional(),
  sentiment: sentimentSchema.optional(),
  crisisLevel: crisisLevelSchema.optional(),
  topic: z.string().optional(),
  summary: z.string().optional(),
  socialCareTag: socialCareTagSchema.optional(),
  handledStatus: handledStatusSchema.optional(),
  userOverridden: z.boolean().optional(),
  note: z.string().optional(),
})

const deleteMentionsRequestSchema = z.object({
  action: z.literal('delete_mentions'),
  mentionIds: z
    .array(z.string().min(1, 'mentionId không được rỗng'))
    .min(1, 'Cần ít nhất 1 mentionId để xóa')
    .max(100, 'Chỉ được xóa tối đa 100 bài mỗi lần'),
})

const checklistInputSchema = z.object({
  id: z.string().min(1).optional(),
  window: z.string().min(1),
  department: z.string().min(1),
  action: z.string().min(1),
  done: z.boolean().optional(),
  updatedAt: z.string().optional(),
})

const attachMentionInputSchema = z.object({
  id: z.string().min(1).optional(),
  source: mentionSourceSchema.optional(),
  channelType: channelTypeSchema.optional(),
  channel: channelTypeSchema.optional(),
  publisher: z.string().optional(),
  sourceName: z.string().optional(),
  publisherTier: publisherTierSchema.optional(),
  tier: publisherTierSchema.optional(),
  url: z.string().min(1),
  title: z.string().min(1),
  content: z.string().optional(),
  snippet: z.string().optional(),
  publishedAt: z.string().optional(),
  publishedDate: z.string().optional(),
})

const casesPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    title: z.string().min(1).optional(),
    clusterId: z.string().optional(),
    mentionIds: z.array(z.string().min(1)).optional(),
    severity: crisisLevelSchema.optional(),
    assignee: z.string().optional(),
    summary: z.string().optional(),
    notes: z.string().optional(),
    checklist: z.array(checklistInputSchema).optional(),
  }),
  z.object({
    action: z.literal('update'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
    title: z.string().min(1).optional(),
    status: caseStatusSchema.optional(),
    severity: crisisLevelSchema.optional(),
    /** An empty string or null clears the person in charge. */
    assignee: z.string().nullable().optional(),
    summary: z.string().optional(),
    notes: z.string().optional(),
    mentionIds: z.array(z.string().min(1)).optional(),
    checklist: z.array(caseChecklistItemSchema).optional(),
  }),
  z.object({
    action: z.literal('flow'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
    flow: flowOpSchema,
  }),
  z.object({
    action: z.literal('toggle_checklist'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
    checklistItemId: z.string().min(1),
    done: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('delete'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal('spread_radar'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal('attach_mentions'),
    id: z.string().min(1).optional(),
    caseId: z.string().min(1).optional(),
    mentions: z.array(attachMentionInputSchema).optional(),
    mentionIds: z.array(z.string().min(1)).optional(),
  }),
])

const reportPostSchema = z.object({
  dateFrom: isoDateStringSchema,
  dateTo: isoDateStringSchema,
  channelType: z.enum(['press', 'social', 'all']).optional(),
  title: z.string().min(1).optional(),
  saveDigest: z.boolean().optional(),
  includeUnanalyzed: z.boolean().optional(),
})

const watchlistsPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert'),
    watchlist: watchlistRecordSchema,
  }),
  z.object({
    action: z.literal('delete'),
    id: z.string().min(1).optional(),
    watchlistId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal('toggle_source'),
    enabledSources: z.array(mentionSourceSchema),
  }),
])

const alertPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('mark_read'),
    alertId: z.string().min(1),
  }),
  z.object({
    action: z.literal('send_webhook'),
    caseId: z.string().min(1).optional(),
    clusterId: z.string().min(1).optional(),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    title: z.string().min(1),
    summary: z.string().min(1),
    mentionIds: z.array(z.string().min(1)).optional(),
    recommendedAction: z.string().optional(),
    dryRun: z.boolean().optional(),
  }),
])

// ---------------------------------------------------------------------------
// Response & Error Helpers
// ---------------------------------------------------------------------------

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  if (error instanceof ActionEngineError && error.code === 'LLM_ABORTED') return true
  if (error instanceof Error && (error.name === 'AbortError' || error.message === 'The operation was aborted')) {
    return true
  }
  return false
}

function checkAborted(signal?: AbortSignal): Response | null {
  if (signal?.aborted) {
    return jsonError(499, 'ABORTED', 'Yêu cầu đã bị hủy bởi người dùng.')
  }
  return null
}

async function readJsonBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const aborted = checkAborted(request.signal)
  if (aborted) return { ok: false, response: aborted }
  try {
    const raw = await request.text()
    if (!raw.trim()) {
      return { ok: true, value: {} }
    }
    return { ok: true, value: JSON.parse(raw) }
  } catch (error) {
    if (isAbortError(error, request.signal)) {
      return { ok: false, response: jsonError(499, 'ABORTED', 'Yêu cầu đã bị hủy.') }
    }
    return {
      ok: false,
      response: jsonError(400, 'INVALID_INPUT', 'Nội dung JSON gửi lên không hợp lệ.'),
    }
  }
}

function formatZodIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.slice(0, 8).map((issue) => ({
    path: issue.path.join('.') || 'root',
    message: issue.message,
  }))
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function requireWorkflow(runtime: ListeningRuntime): WorkflowStateStore {
  if (!runtime.workflow) {
    throw new Error('Kho trạng thái sự vụ (workflow) chưa được khởi tạo.')
  }
  return runtime.workflow
}

function getStorageStatus(runtime: ListeningRuntime): StorageBackendStatus {
  return (
    runtime.storageStatus ??
    runtime.storage?.status ?? {
      mode: 'local',
      mentionsBackend: 'sqlite',
      workflowBackend: 'local',
    }
  )
}

function getEnabledSources(runtime: ListeningRuntime): MentionSource[] {
  return runtime.enabledSources ? [...runtime.enabledSources] : [...runtime.config.enabledSources]
}

async function queryEffectiveMentions(
  runtime: ListeningRuntime,
  query: OverviewQuery,
): Promise<MentionWithOverride[]> {
  const baseFilter = {
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    channelType: query.channelType && query.channelType !== 'all' ? query.channelType : undefined,
    sentiment: query.sentiment && query.sentiment !== 'all' ? query.sentiment : undefined,
    minCrisisLevel: query.minCrisisLevel,
    onlyRelevant: query.onlyRelevant,
    excludeOldRecycled: query.excludeOldRecycled,
    search: query.search,
    limit: OVERVIEW_AGGREGATION_LIMIT,
  }

  let items: MentionWithOverride[]
  if (runtime.storage) {
    const res = await runtime.storage.getEffectiveMentions(baseFilter)
    items = res.items
  } else {
    const base = runtime.mentionsAsync
      ? await runtime.mentionsAsync.query({ ...baseFilter, limit: OVERVIEW_AGGREGATION_LIMIT })
      : runtime.repo.query({ ...baseFilter, limit: OVERVIEW_AGGREGATION_LIMIT })
    const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : []
    const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]))
    items = base.items
      .map((m) => applyOverride(m, overrideMap.get(m.id)))
      .filter((m) => {
        if (baseFilter.sentiment && m.sentiment !== baseFilter.sentiment) return false
        if (baseFilter.minCrisisLevel !== undefined && m.crisisLevel < baseFilter.minCrisisLevel) return false
        if (baseFilter.onlyRelevant === true && m.isRelevant !== true) return false
        if (baseFilter.excludeOldRecycled === true && m.isOldRecycled) return false
        return true
      })
  }

  return items.filter((m) => {
    if (query.socialCareTag && query.socialCareTag !== 'all') {
      if ((m.socialCareTag ?? 'normal') !== query.socialCareTag) return false
    }
    if (query.handledStatus && query.handledStatus !== 'all') {
      if ((m.handledStatus ?? 'new') !== query.handledStatus) return false
    }
    return true
  })
}

async function queryEffectivePendingMentions(
  runtime: ListeningRuntime,
  limit: number,
): Promise<{ items: MentionWithOverride[]; totalPending: number }> {
  let effectiveItems: MentionWithOverride[]
  if (runtime.storage) {
    const res = await runtime.storage.getEffectiveMentions({
      analysisStatus: 'pending',
      limit: OVERVIEW_AGGREGATION_LIMIT,
    })
    effectiveItems = res.items
  } else {
    const base = runtime.mentionsAsync
      ? await runtime.mentionsAsync.query({
          analysisStatus: 'pending',
          limit: OVERVIEW_AGGREGATION_LIMIT,
        })
      : runtime.repo.query({
          analysisStatus: 'pending',
          limit: OVERVIEW_AGGREGATION_LIMIT,
        })
    const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : []
    const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]))
    effectiveItems = base.items
      .map((m) => applyOverride(m, overrideMap.get(m.id)))
      .filter((m) => m.analysisStatus === 'pending')
  }

  const eligible = effectiveItems.filter(
    (m) => m.analysisStatus === 'pending' && m.userOverridden !== true,
  )
  const cap = Math.max(0, limit)
  return {
    items: cap > 0 ? eligible.slice(0, cap) : [],
    totalPending: eligible.length,
  }
}

async function persistTriageItems(
  runtime: ListeningRuntime,
  items: readonly TriageBatchItemResult[],
  overrideMap: Map<string, LabelOverride>,
  nowIso: string,
): Promise<void> {
  if (items.length === 0) return

  const updates = items.map((item) => ({
    id: item.id,
    isRelevant: item.isRelevant,
    isOldRecycled: item.isOldRecycled,
    sentiment: item.sentiment,
    crisisLevel: item.crisisLevel,
    topic: item.topic,
    summary: item.summary,
  }))

  let needsOverrideFallback = false
  try {
    const saveResult = runtime.mentionsAsync
      ? await runtime.mentionsAsync.saveAnalysis(updates)
      : runtime.repo.saveAnalysis(updates)
    if (saveResult.updated < updates.length) {
      needsOverrideFallback = true
    }
  } catch (err) {
    if (!runtime.workflow) throw err
    needsOverrideFallback = true
  }

  const workflow = runtime.workflow
  if (!workflow) return

  for (const item of items) {
    const existing = overrideMap.get(item.id)
    if (existing?.userOverridden) continue

    const hasNonNormalTag = Boolean(item.socialCareTag && item.socialCareTag !== 'normal')
    if (needsOverrideFallback || existing || hasNonNormalTag) {
      const nextOverride: LabelOverride = {
        ...(existing ?? {}),
        mentionId: item.id,
        isRelevant: item.isRelevant,
        isOldRecycled: item.isOldRecycled,
        sentiment: item.sentiment,
        crisisLevel: item.crisisLevel,
        topic: item.topic,
        summary: item.summary,
        ...(hasNonNormalTag ? { socialCareTag: item.socialCareTag } : {}),
        userOverridden: false,
        updatedAt: nowIso,
      }
      const saved = await workflow.upsertOverride(nextOverride)
      overrideMap.set(item.id, saved)
    }
  }
}

function computeDateRange(
  mentions: readonly MentionWithOverride[],
  filterDateFrom?: string,
  filterDateTo?: string,
): OverviewDateRange {
  let earliestMs = Number.POSITIVE_INFINITY
  let earliestIso: string | null = null
  let latestMs = Number.NEGATIVE_INFINITY
  let latestIso: string | null = null

  for (const m of mentions) {
    const raw = m.publishedAt?.trim() || (m.publishedDate ? `${m.publishedDate}T00:00:00+07:00` : '')
    if (!raw) continue
    const ms = Date.parse(raw)
    if (!Number.isFinite(ms)) continue
    if (ms < earliestMs) {
      earliestMs = ms
      earliestIso = raw
    }
    if (ms > latestMs) {
      latestMs = ms
      latestIso = raw
    }
  }

  return {
    earliestPublishedAt: earliestIso,
    latestPublishedAt: latestIso,
    filterDateFrom: filterDateFrom ?? null,
    filterDateTo: filterDateTo ?? null,
  }
}

function formatScanWindowLabel(sinceHours: number): string {
  if (sinceHours % 24 === 0 && sinceHours >= 72) {
    return `${sinceHours / 24} ngày qua`
  }
  return `${sinceHours} giờ qua`
}

function formatIsoDateVn(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : isoDate
}

function parseBoolParam(raw: string | null): boolean | undefined | 'invalid' {
  if (raw === null) return undefined
  if (raw === 'true' || raw === '1') return true
  if (raw === 'false' || raw === '0') return false
  return 'invalid'
}

function parseOverviewQuery(url: URL): { ok: true; data: OverviewQuery } | { ok: false; response: Response } {
  const sp = url.searchParams
  const rawObj: Record<string, unknown> = {}

  const dateFrom = sp.get('dateFrom')
  if (dateFrom !== null) {
    if (!ISO_DATE_RE.test(dateFrom)) {
      return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số dateFrom phải có định dạng YYYY-MM-DD.') }
    }
    rawObj.dateFrom = dateFrom
  }

  const dateTo = sp.get('dateTo')
  if (dateTo !== null) {
    if (!ISO_DATE_RE.test(dateTo)) {
      return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số dateTo phải có định dạng YYYY-MM-DD.') }
    }
    rawObj.dateTo = dateTo
  }

  const channelType = sp.get('channelType')
  if (channelType !== null) rawObj.channelType = channelType

  const sentiment = sp.get('sentiment')
  if (sentiment !== null) rawObj.sentiment = sentiment

  const minCrisisRaw = sp.get('minCrisisLevel')
  if (minCrisisRaw !== null) {
    const parsedNum = Number(minCrisisRaw)
    if (!Number.isInteger(parsedNum)) {
      return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số minCrisisLevel phải là số nguyên 0–3.') }
    }
    rawObj.minCrisisLevel = parsedNum
  }

  const socialCareTag = sp.get('socialCareTag')
  if (socialCareTag !== null) rawObj.socialCareTag = socialCareTag

  const handledStatus = sp.get('handledStatus')
  if (handledStatus !== null) rawObj.handledStatus = handledStatus

  const onlyRelevant = parseBoolParam(sp.get('onlyRelevant'))
  if (onlyRelevant === 'invalid') {
    return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số onlyRelevant phải là true/false.') }
  }
  if (onlyRelevant !== undefined) rawObj.onlyRelevant = onlyRelevant

  const excludeOldRecycled = parseBoolParam(sp.get('excludeOldRecycled'))
  if (excludeOldRecycled === 'invalid') {
    return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số excludeOldRecycled phải là true/false.') }
  }
  if (excludeOldRecycled !== undefined) rawObj.excludeOldRecycled = excludeOldRecycled

  const search = sp.get('search')
  if (search !== null && search.trim()) rawObj.search = search.trim()

  const limitRaw = sp.get('limit')
  if (limitRaw !== null) {
    const parsedLimit = Number(limitRaw)
    if (!Number.isInteger(parsedLimit)) {
      return { ok: false, response: jsonError(400, 'INVALID_INPUT', 'Tham số limit phải là số nguyên.') }
    }
    rawObj.limit = parsedLimit
  }

  const parsed = overviewQuerySchema.safeParse(rawObj)
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(400, 'INVALID_INPUT', 'Tham số truy vấn tổng quan không hợp lệ.', formatZodIssues(parsed.error)),
    }
  }
  return { ok: true, data: parsed.data }
}

function buildDailySeries(mentions: readonly MentionWithOverride[]): DailyTrendPoint[] {
  const byDate = new Map<string, DailyTrendPoint>()
  for (const m of mentions) {
    const date = m.publishedDate || 'unknown'
    let row = byDate.get(date)
    if (!row) {
      row = { date, total: 0, press: 0, social: 0, positive: 0, neutral: 0, negative: 0 }
      byDate.set(date, row)
    }
    row.total += 1
    if (m.channelType === 'press') row.press += 1
    else row.social += 1
    if (m.sentiment === 'positive') row.positive += 1
    else if (m.sentiment === 'neutral') row.neutral += 1
    else if (m.sentiment === 'negative') row.negative += 1
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export function buildClusterSummaries(
  mentions: readonly MentionWithOverride[],
  cases: readonly IncidentCase[],
): OverviewClusterSummary[] {
  const caseByCluster = new Map<string, string>()
  for (const c of cases) {
    if (c.clusterId && !caseByCluster.has(c.clusterId)) {
      caseByCluster.set(c.clusterId, c.id)
    }
  }

  const groups = consolidateMentionClusters(mentions, {
    preferredClusterIds: new Set(caseByCluster.keys()),
  })

  const clusters: OverviewClusterSummary[] = []
  for (const [clusterId, items] of groups.entries()) {
    const sorted = [...items].sort((a, b) => {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
      if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier
      return b.publishedAt.localeCompare(a.publishedAt)
    })
    const lead = sorted[0]!
    const channelSet = new Set<ChannelType>(items.map((m) => m.channelType))
    let maxCrisis: CrisisLevel = 0
    let engagementTotal = 0
    let negCount = 0
    let posCount = 0
    for (const m of items) {
      if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel
      engagementTotal += m.engagementTotal
      if (m.sentiment === 'negative') negCount += 1
      else if (m.sentiment === 'positive') posCount += 1
    }
    const sentiment: Sentiment | null =
      negCount > 0 && negCount >= posCount
        ? 'negative'
        : posCount > 0
          ? 'positive'
          : lead.sentiment

    clusters.push({
      clusterId,
      title: lead.title,
      publishedDate: lead.publishedDate,
      articleCount: items.length,
      channels: [...channelSet],
      sentiment,
      crisisLevel: maxCrisis,
      topic: lead.topic,
      summary: lead.summary,
      topUrl: lead.url,
      topPublisher: lead.publisher,
      mentionIds: items.map((m) => m.id),
      engagementTotal,
      ...(caseByCluster.has(clusterId) ? { caseId: caseByCluster.get(clusterId) } : {}),
    })
  }

  return clusters
    .sort((a, b) => {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
      if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount
      return b.publishedDate.localeCompare(a.publishedDate)
    })
    .slice(0, 20)
}

async function computeHealthScore(
  runtime: ListeningRuntime,
  fromIso: string,
  toIso: string,
): Promise<BrandHealth> {
  const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : []
  const groups = await (runtime.mentionsAsync ?? runtime.repo).healthSignals(
    fromIso,
    toIso,
    healthOverrideIds(overrides),
  )
  return computeBrandHealth(groups, overrides)
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function renderReportMarkdown(report: DailyPressReport): string {
  const t = report.totals
  const sourcesText = t.metricSources.length > 0 ? t.metricSources.join(', ') : 'unavailable'
  const lines = [
    `# Báo cáo Báo chí & MXH theo Ngày đăng gốc (+07:00)`,
    `Khoảng ngày: ${formatIsoDatesInText(report.dateFrom)} → ${formatIsoDatesInText(report.dateTo)}`,
    `Tổng cộng: ${t.totalArticles} bài (Báo chí: ${t.pressArticles}, MXH: ${t.socialMentions}) | Sắc thái: +${t.positive} tích cực / ${t.neutral} trung tính / -${t.negative} tiêu cực`,
    `Hạng đầu báo: Tier 1 (${t.tier1Count}), Tier 2 (${t.tier2Count}), Tier 3 (${t.tier3Count}) | Nguồn chỉ số: ${sourcesText}`,
    '',
    '| Ngày đăng (+07:00) | Tổng bài | Sắc thái (+/=/−) | Lượt đọc / Tương tác | Hạng báo (T1/T2/T3) |',
    '|---|---:|---|---|---|',
    ...report.byDate.map((r) => {
      const metric =
        r.readCountTotal !== null
          ? `${r.readCountTotal.toLocaleString('vi-VN')} lượt đọc`
          : `${r.engagementTotal.toLocaleString('vi-VN')} tương tác MXH`
      return `| ${formatIsoDatesInText(r.publishedDate)} | ${r.totalArticles} | +${r.positive} / ${r.neutral} / -${r.negative} | ${metric} | ${r.tier1Count}/${r.tier2Count}/${r.tier3Count} |`
    }),
  ]
  if (report.topClusters.length > 0) {
    lines.push('', '## Cụm sự kiện nổi bật')
    for (const c of report.topClusters.slice(0, 8)) {
      lines.push(`- [${formatIsoDatesInText(c.publishedDate)} · ${c.articleCount} bài] **${c.title}** — ${c.publisher} (Tier ${c.publisherTier})`)
    }
  }
  return formatIsoDatesInText(lines.join('\n'))
}

function renderReportHtml(report: DailyPressReport): string {
  const rows = report.byDate
    .map((r) => {
      const metric =
        r.readCountTotal !== null
          ? `${r.readCountTotal.toLocaleString('vi-VN')} lượt đọc`
          : `${r.engagementTotal.toLocaleString('vi-VN')} tương tác MXH`
      return `<tr><td>${escapeHtml(formatIsoDatesInText(r.publishedDate))}</td><td>${r.totalArticles}</td><td>+${r.positive} / ${r.neutral} / -${r.negative}</td><td>${escapeHtml(metric)}</td><td>${r.tier1Count}/${r.tier2Count}/${r.tier3Count}</td></tr>`
    })
    .join('')
  return [
    '<!doctype html><html lang="vi"><head><meta charset="utf-8">',
    `<title>Báo cáo Lãnh đạo ${escapeHtml(formatIsoDatesInText(report.dateFrom))} - ${escapeHtml(formatIsoDatesInText(report.dateTo))}</title>`,
    '<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}</style>',
    `</head><body><h1>Báo cáo Lãnh đạo (${escapeHtml(formatIsoDatesInText(report.dateFrom))} → ${escapeHtml(formatIsoDatesInText(report.dateTo))})</h1>`,
    `<p>Tổng số bài: ${report.totals.totalArticles} | Nguồn chỉ số: ${escapeHtml(report.totals.metricSources.join(', ') || 'unavailable')}</p>`,
    '<table><thead><tr><th>Ngày đăng (+07:00)</th><th>Số bài</th><th>Sắc thái (+/=/−)</th><th>Lượt đọc / Tương tác</th><th>Tier 1/2/3</th></tr></thead>',
    `<tbody>${rows}</tbody></table></body></html>`,
  ].join('')
}

function buildWebhookPayload(
  webhookUrl: string,
  data: {
    formattedText: string
    headline: string
    level: CrisisLevel
    clusterId: string
    alertId: string
    summary: string
    recommendedAction: string | null
    sentAt: string
    mentions: Array<{
      id: string
      title: string
      publisher: string
      publishedDate: string
      url: string
    }>
  },
): Record<string, unknown> {
  const basePayload: Record<string, unknown> = {
    text: data.formattedText,
    title: data.headline,
    level: data.level,
    clusterId: data.clusterId,
    alertId: data.alertId,
    summary: data.summary,
    recommendedAction: data.recommendedAction,
    sentAt: data.sentAt,
    mentions: data.mentions,
  }

  if (TEAMS_WORKFLOW_URL_RE.test(webhookUrl)) {
    return {
      ...basePayload,
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: data.headline, wrap: true },
              { type: 'TextBlock', text: data.formattedText, wrap: true },
            ],
          },
        },
      ],
    }
  }

  return basePayload
}

// ---------------------------------------------------------------------------
// Route Handlers Factory
// ---------------------------------------------------------------------------

export function createFetchHandler(runtime: ListeningRuntime) {
  return async (req: Request, slot?: string): Promise<Response> => {
    const bodyRes = await readJsonBody(req)
    if (!bodyRes.ok) return bodyRes.response

    const parsed = fetchRequestSchema.safeParse(bodyRes.value)
    if (!parsed.success) {
      return jsonError(400, 'INVALID_INPUT', 'Tham số quét tin không hợp lệ.', formatZodIssues(parsed.error))
    }

    const args = parsed.data
    let generation: string | null = null
    let safeRelease = false
    try {
      if (runtime.scanCoordinator) {
        generation = await runtime.scanCoordinator.acquire()
        if (!generation) return jsonError(409, 'SCAN_BUSY', 'Một lượt quét khác đang chạy hoặc khóa cần được kiểm tra.')
        if (runtime.storageStatus && runtime.storageStatus.mentionsBackend !== 'bigquery') {
          safeRelease = true
          return jsonError(503, 'STORAGE_UNAVAILABLE', 'Kho BigQuery chưa sẵn sàng để quét tin.')
        }
        if (slot && !(await runtime.scanCoordinator.claimSlot(slot))) {
          safeRelease = true
          return jsonOk({ skipped: true })
        }
        if (slot) {
          const result = await runPollerCycle(runtime, req.signal)
          safeRelease = result.failedSources.length === 0
          return jsonOk(result)
        }
      }
      const sinceHours = args.sinceHours ?? 48
      const defaultLimit = sinceHours >= 168 ? 100 : 50
      const limit = args.limit ?? defaultLimit

      const allWatchlists = runtime.workflow
        ? await runtime.workflow.listWatchlists()
        : runtime.watchlists.listWatchlists()

      let keywords = args.keywords ? dedupeStrings(args.keywords) : []
      let excludeKeywords: string[] = []
      let targetSources: MentionSource[] = []

      if (args.watchlistId) {
        const wl = allWatchlists.find((w) => w.id === args.watchlistId)
        if (!wl) {
          safeRelease = true
          return jsonError(404, 'NOT_FOUND', `Không tìm thấy Watchlist '${args.watchlistId}'.`)
        }
        if (keywords.length === 0) keywords = [...wl.keywords]
        excludeKeywords = [...wl.excludeKeywords]
        targetSources = [...wl.sources]
      } else if (keywords.length === 0) {
        const enabled = allWatchlists.filter((w) => w.enabled)
        const kwSet = new Set<string>()
        const exSet = new Set<string>()
        const srcSet = new Set<MentionSource>()
        for (const wl of enabled) {
          for (const k of wl.keywords) kwSet.add(k)
          for (const e of wl.excludeKeywords) exSet.add(e)
          for (const s of wl.sources) srcSet.add(s)
        }
        keywords = [...kwSet]
        excludeKeywords = [...exSet]
        targetSources = [...srcSet]
      }

      if (args.sources && args.sources.length > 0) {
        targetSources = [...new Set(args.sources)]
      }
      if (targetSources.length === 0) {
        targetSources = getEnabledSources(runtime)
      }

      if (keywords.length === 0) {
        safeRelease = true
        return jsonOk({
          fetched: 0,
          inserted: 0,
          updated: 0,
          deduplicated: 0,
          analyzed: 0,
          sourcesRun: [],
          warnings: ['Chưa có Watchlist hoặc từ khóa nào đang bật.'],
          errors: [],
          message: 'Chưa có Watchlist hoặc từ khóa nào đang bật để quét tin.',
        })
      }

      const warnings: string[] = []
      let uncertain = false
      const sourcesRun: MentionSource[] = []
      const rawItems = []

      for (const source of targetSources) {
        const aborted = checkAborted(req.signal)
        if (aborted) return aborted
        const adapter = runtime.adapters[source]
        if (!adapter) continue
        sourcesRun.push(source)
        try {
          const result = await adapter.fetch({
            keywords,
            excludeKeywords,
            sinceHours,
            limit,
            apifyManual: args.apifyManual === true && args.sources?.includes('apify') === true,
            signal: req.signal,
          })
          if (result.warning) warnings.push(result.warning)
          rawItems.push(...result.items)
        } catch (error) {
          if (isAbortError(error, req.signal)) {
            return jsonError(499, 'ABORTED', 'Đã hủy thao tác quét tin theo yêu cầu.')
          }
          uncertain = true
          warnings.push(`Nguồn ${source}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      const abortedBeforeSave = checkAborted(req.signal)
      if (abortedBeforeSave) return abortedBeforeSave

      const now = new Date()
      const normalized = rawItems.map((raw) => normalizeMention(raw, now))
      const windowStartIso = computeClusterWindowStartIso(normalized, now)
      const recentCandidates = runtime.mentionsAsync
        ? await runtime.mentionsAsync.findRecentForClustering(windowStartIso, 300)
        : runtime.repo.findRecentForClustering(windowStartIso, 300)
      assignEventClusters(normalized, recentCandidates)

      const abortedBeforeUpsert = checkAborted(req.signal)
      if (abortedBeforeUpsert) return abortedBeforeUpsert

      const summary = runtime.mentionsAsync
        ? await runtime.mentionsAsync.upsertMany(normalized)
        : runtime.repo.upsertMany(normalized)

      let analyzed = 0
      let remainingPending = 0
      if (args.runTriage && runtime.actionEngine && summary.pendingIds.length > 0) {
        const targetIds = summary.pendingIds.slice(0, MAX_FETCH_AUTO_TRIAGE)
        const pendingRecords = runtime.mentionsAsync
          ? await runtime.mentionsAsync.getByIds(targetIds)
          : runtime.repo.getByIds(targetIds)
        const existingOverrides = runtime.workflow ? await runtime.workflow.listOverrides() : []
        const overrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]))
        const effectiveQueue = pendingRecords
          .map((m) => applyOverride(m, overrideMap.get(m.id)))
          .filter((m) => m.analysisStatus === 'pending' && m.userOverridden !== true)

        for (let offset = 0; offset < effectiveQueue.length; offset += DEFAULT_TRIAGE_BATCH_SIZE) {
          const abortedInTriage = checkAborted(req.signal)
          if (abortedInTriage) return abortedInTriage
          const chunk = effectiveQueue.slice(offset, offset + DEFAULT_TRIAGE_BATCH_SIZE)
          if (chunk.length === 0) break
          try {
            const triageRes = await runtime.actionEngine.triageBatch({
              mentions: chunk,
              existingOverrides,
              maxBatchSize: DEFAULT_TRIAGE_BATCH_SIZE,
              signal: req.signal,
            })
            if (triageRes.items.length > 0) {
              await persistTriageItems(
                runtime,
                triageRes.items,
                overrideMap,
                toVietnamIso(new Date()).iso,
              )
              analyzed += triageRes.analyzed
            }
          } catch (err) {
            if (isAbortError(err, req.signal)) {
              return jsonError(499, 'ABORTED', 'Đã hủy thao tác quét tin & phân tích AI theo yêu cầu.')
            }
            uncertain = true
            warnings.push(
              `Phân tích AI tự động tạm dừng: ${err instanceof Error ? err.message : String(err)}`,
            )
            break
          }
        }
        const pendingAfter = await queryEffectivePendingMentions(runtime, 0)
        remainingPending = pendingAfter.totalPending
      }

      const scanFromDate = formatIsoDateVn(toVietnamIso(new Date(now.getTime() - sinceHours * 3600 * 1000)).date)
      const scanToDate = formatIsoDateVn(toVietnamIso(now).date)
      const windowLabel = formatScanWindowLabel(sinceHours)

      const fetchMessage = args.runTriage
        ? `Đã quét tin ${windowLabel} (${scanFromDate} – ${scanToDate}) từ [${sourcesRun.join(', ')}]: thu thập ${normalized.length} bài, lưu mới ${summary.inserted} bài, AI đã phân tích ${analyzed} bài${remainingPending > 0 ? ` (còn ${remainingPending} bài chờ phân tích)` : ''}.`
        : `Đã quét tin ${windowLabel} (${scanFromDate} – ${scanToDate}) từ [${sourcesRun.join(', ')}]: thu thập ${normalized.length} bài, lưu mới ${summary.inserted} bài, cập nhật ${summary.updated} bài.`

      safeRelease = !uncertain
      return jsonOk({
        fetched: normalized.length,
        inserted: summary.inserted,
        updated: summary.updated,
        deduplicated: summary.deduplicated,
        analyzed,
        ...(args.runTriage ? { remainingPending } : {}),
        sourcesRun,
        warnings,
        errors: warnings,
        message: fetchMessage,
      })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy thao tác quét tin theo yêu cầu.')
      }
      return jsonError(
        500,
        'FETCH_ERROR',
        error instanceof Error ? error.message : 'Quét tin thất bại.',
      )
    } finally {
      if (generation && runtime.scanCoordinator && safeRelease && !req.signal.aborted) {
        try { await runtime.scanCoordinator.release(generation) }
        catch (error) { runtime.ctx.logger.error('Không thể giải phóng khóa quét:', error) }
      } else if (generation) {
        runtime.ctx.logger.warn(`Giữ khóa quét generation ${generation}: kết quả chưa chắc chắn.`)
      }
    }
  }

}

export function createSocialListeningRoutes(runtime: ListeningRuntime): ConnectionFetchRoute[] {
  const handleTregCatalog = async (req: Request): Promise<Response> => {
    const platform = new URL(req.url).searchParams.get('platform')
    if (platform !== null && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(platform)) {
      return jsonError(400, 'INVALID_PLATFORM', 'Nền tảng không hợp lệ.')
    }
    const price = z.object({ value: z.number().nullish().catch(undefined), currency: z.string().nullish().catch(undefined), unit: z.string().nullish().catch(undefined), per: z.number().nullish().catch(undefined), type: z.string().nullish().catch(undefined), usd: z.number().nullish().catch(undefined) }).nullable().optional()
    const inputField = z.object({ type: z.string().optional().catch(undefined), required: z.boolean().optional().catch(undefined), note: z.string().optional().catch(undefined) })
    const fields = z.record(z.string(), z.unknown()).transform((data) => Object.fromEntries(Object.entries(data).flatMap(([key, value]) => { const parsed = inputField.safeParse(value); return parsed.success ? [[key, parsed.data]] : [] })))
    const endpoint = z.object({ id: z.string(), name: z.string(), provider_display: z.string(), summary: z.string().nullable().optional(), cost: price, input: z.object({ queryParams: fields.optional(), body: fields.optional() }).nullable().optional() })
    const schema = platform === null
      ? z.object({ platforms: z.array(z.object({ slug: z.string(), label: z.string(), category: z.string(), summary: z.string().nullable().optional(), capabilities: z.number(), endpoints: z.number(), providers: z.array(z.string()), price_from: price })) })
      : z.object({ platform: z.object({ slug: z.string(), label: z.string(), category: z.string() }), capabilities: z.array(z.object({ id: z.string(), description: z.string(), endpoints: z.array(endpoint) })), extended: z.array(endpoint) })
    try {
      const url = `https://treg.to/catalog/platforms${platform === null ? '' : `/${platform}`}`
      const response = await runtime.fetchImpl(url, {
        method: 'GET', redirect: 'error', signal: AbortSignal.any([req.signal, AbortSignal.timeout(10000)]),
      })
      if (!response.ok) throw new Error('Catalog unavailable')
      return jsonOk(schema.parse(await response.json()))
    } catch {
      return jsonError(502, 'TREG_CATALOG_UNAVAILABLE', 'Không thể tải catalog treg. Vui lòng thử lại.')
    }
  }

  const handleOverview = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      const url = new URL(req.url)
      const parsedQuery = parseOverviewQuery(url)
      if (!parsedQuery.ok) return parsedQuery.response

      const query = parsedQuery.data
      const displayLimit = Math.max(1, Math.min(500, query.limit ?? OVERVIEW_DEFAULT_DISPLAY_LIMIT))
      const [allMentions, cases] = await Promise.all([
        queryEffectiveMentions(runtime, query),
        runtime.workflow ? runtime.workflow.listCases() : Promise.resolve([]),
      ])

      const abortedAfterLoad = checkAborted(req.signal)
      if (abortedAfterLoad) return abortedAfterLoad

      const now = new Date()
      const last24hFrom = toVietnamIso(new Date(now.getTime() - 24 * 3600 * 1000)).iso
      const prev6dFrom = toVietnamIso(new Date(now.getTime() - 7 * 24 * 3600 * 1000)).iso
      const healthFrom = toVietnamIso(new Date(now.getTime() - HEALTH_WINDOW_DAYS * 24 * 3600 * 1000)).iso
      const nowIso = toVietnamIso(now).iso

      const [count24h, countPrev6d, health] = await Promise.all([
        runtime.mentionsAsync
          ? Promise.resolve(runtime.mentionsAsync.countByPublishedWindow(last24hFrom, nowIso))
          : Promise.resolve(runtime.repo.countByPublishedWindow(last24hFrom, nowIso)),
        runtime.mentionsAsync
          ? Promise.resolve(runtime.mentionsAsync.countByPublishedWindow(prev6dFrom, last24hFrom))
          : Promise.resolve(runtime.repo.countByPublishedWindow(prev6dFrom, last24hFrom)),
        computeHealthScore(runtime, healthFrom, nowIso),
      ])

      const baselineAvg = Math.max(1, countPrev6d / 6)
      const spikeRatio24h = Number((count24h / baselineAvg).toFixed(2))
      const openHighCrisisCases = cases.filter((c) => c.status !== 'resolved' && c.severity >= 2).length

      let positive = 0
      let neutral = 0
      let negative = 0
      let pending = 0
      for (const m of allMentions) {
        if (m.sentiment === 'positive') positive += 1
        else if (m.sentiment === 'neutral') neutral += 1
        else if (m.sentiment === 'negative') negative += 1
        if (m.analysisStatus === 'pending') pending += 1
      }

      const displayedMentions = allMentions.slice(0, displayLimit)

      const kpis: OverviewKpis = {
        totalMentions: allMentions.length,
        displayedMentions: displayedMentions.length,
        healthScore: health.score,
        healthAnalyzed: health.analyzed,
        healthTotal: health.total,
        openHighCrisisCases,
        spikeRatio24h,
        positive,
        neutral,
        negative,
        pending,
      }

      const payload: OverviewResponse = {
        kpis,
        dateRange: computeDateRange(allMentions, query.dateFrom, query.dateTo),
        dailySeries: buildDailySeries(allMentions),
        clusters: buildClusterSummaries(allMentions, cases),
        mentions: displayedMentions,
        openCasesCount: openHighCrisisCases,
        storageStatus: getStorageStatus(runtime),
        generatedAt: nowIso,
      }

      return jsonOk(payload)
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Yêu cầu tải tổng quan đã bị hủy.')
      }
      return jsonError(
        500,
        'INTERNAL_ERROR',
        error instanceof Error ? error.message : 'Không thể tải dữ liệu tổng quan.',
      )
    }
  }

  const handleFetch = createFetchHandler(runtime)

  const handleOverride = async (req: Request): Promise<Response> => {
    const bodyRes = await readJsonBody(req)
    if (!bodyRes.ok) return bodyRes.response

    const rawBody = bodyRes.value
    if (
      rawBody &&
      typeof rawBody === 'object' &&
      !Array.isArray(rawBody) &&
      (rawBody as Record<string, unknown>).action === 'delete_mentions'
    ) {
      const parsedDelete = deleteMentionsRequestSchema.safeParse(rawBody)
      if (!parsedDelete.success) {
        return jsonError(
          400,
          'INVALID_INPUT',
          'Danh sách bài viết cần xóa không hợp lệ.',
          formatZodIssues(parsedDelete.error),
        )
      }

      try {
        const aborted = checkAborted(req.signal)
        if (aborted) return aborted

        const mentionIds = dedupeStrings(parsedDelete.data.mentionIds)
        let deletedCount = 0
        if (runtime.storage) {
          deletedCount = await runtime.storage.deleteMentions(mentionIds)
        } else if (runtime.mentionsAsync?.deleteByIds) {
          deletedCount = await runtime.mentionsAsync.deleteByIds(mentionIds)
          if (runtime.workflow?.deleteOverrides) {
            await runtime.workflow.deleteOverrides(mentionIds)
          }
        } else if (runtime.repo.deleteByIds) {
          deletedCount = runtime.repo.deleteByIds(mentionIds)
          if (runtime.workflow?.deleteOverrides) {
            await runtime.workflow.deleteOverrides(mentionIds)
          }
        } else {
          return jsonError(501, 'NOT_SUPPORTED', 'Backend lưu trữ hiện tại chưa hỗ trợ xóa bài viết.')
        }

        return jsonOk({ deletedCount, mentionIds })
      } catch (error) {
        if (isAbortError(error, req.signal)) {
          return jsonError(499, 'ABORTED', 'Đã hủy thao tác xóa bài viết.')
        }
        return jsonError(
          500,
          'DELETE_MENTIONS_ERROR',
          error instanceof Error ? error.message : 'Không thể xóa bài viết.',
        )
      }
    }

    const parsed = overrideRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      return jsonError(400, 'INVALID_INPUT', 'Dữ liệu chỉnh sửa nhãn không hợp lệ.', formatZodIssues(parsed.error))
    }

    try {
      const workflow = requireWorkflow(runtime)
      const aborted = checkAborted(req.signal)
      if (aborted) return aborted

      const data = parsed.data
      const existing = await workflow.getOverride(data.mentionId)
      const nowIso = toVietnamIso(new Date()).iso

      const merged: LabelOverride = {
        ...(existing ?? {}),
        mentionId: data.mentionId,
        ...(data.isRelevant !== undefined ? { isRelevant: data.isRelevant } : {}),
        ...(data.isOldRecycled !== undefined ? { isOldRecycled: data.isOldRecycled } : {}),
        ...(data.sentiment !== undefined ? { sentiment: data.sentiment } : {}),
        ...(data.crisisLevel !== undefined ? { crisisLevel: data.crisisLevel } : {}),
        ...(data.topic !== undefined ? { topic: data.topic } : {}),
        ...(data.summary !== undefined ? { summary: data.summary } : {}),
        ...(data.socialCareTag !== undefined ? { socialCareTag: data.socialCareTag } : {}),
        ...(data.handledStatus !== undefined ? { handledStatus: data.handledStatus } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        userOverridden: data.userOverridden ?? true,
        updatedAt: nowIso,
      }

      const saved = await workflow.upsertOverride(merged)
      return jsonOk({ override: saved })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy lưu nhãn chỉnh tay.')
      }
      return jsonError(
        500,
        'OVERRIDE_ERROR',
        error instanceof Error ? error.message : 'Không thể lưu nhãn chỉnh tay.',
      )
    }
  }

  const handleCases = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      const workflow = requireWorkflow(runtime)

      if (req.method === 'GET') {
        const url = new URL(req.url)
        const statusParam = url.searchParams.get('status')
        const minSeverityParam = url.searchParams.get('minSeverity')
        let status: CaseStatus | undefined
        let minSeverity: CrisisLevel | undefined

        if (statusParam !== null) {
          const check = caseStatusSchema.safeParse(statusParam)
          if (!check.success) {
            return jsonError(400, 'INVALID_INPUT', 'Tham số status không hợp lệ.')
          }
          status = check.data
        }
        if (minSeverityParam !== null) {
          const check = crisisLevelSchema.safeParse(Number(minSeverityParam))
          if (!check.success) {
            return jsonError(400, 'INVALID_INPUT', 'Tham số minSeverity phải là số nguyên 0–3.')
          }
          minSeverity = check.data
        }

        const detailId = url.searchParams.get('caseId')?.trim()
        if (detailId) {
          const found = await workflow.getCase(detailId)
          if (!found) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${detailId}'.`)
          return jsonOk(await describeCase(runtime, found))
        }

        const cases = await workflow.listCases({
          ...(status ? { status } : {}),
          ...(minSeverity !== undefined ? { minSeverity } : {}),
        })
        return jsonOk({ cases })
      }

      const bodyRes = await readJsonBody(req)
      if (!bodyRes.ok) return bodyRes.response

      const parsed = casesPostSchema.safeParse(bodyRes.value)
      if (!parsed.success) {
        return jsonError(400, 'INVALID_INPUT', 'Dữ liệu thao tác Hồ sơ sự vụ không hợp lệ.', formatZodIssues(parsed.error))
      }

      const args = parsed.data
      const nowIso = toVietnamIso(new Date()).iso

      if (args.action === 'create') {
        const clusterId = args.clusterId?.trim() || undefined
        const explicitIds = args.mentionIds ? dedupeStrings(args.mentionIds) : []
        const resolvedMap = new Map<string, MentionRecord>()

        if (explicitIds.length > 0) {
          const found = runtime.mentionsAsync
            ? await runtime.mentionsAsync.getByIds(explicitIds)
            : runtime.repo.getByIds(explicitIds)
          for (const m of found) resolvedMap.set(m.id, m)
        }
        if (clusterId) {
          const queried = runtime.mentionsAsync
            ? await runtime.mentionsAsync.query({ limit: 200 })
            : runtime.repo.query({ limit: 200 })
          for (const m of queried.items) {
            if (m.eventClusterId === clusterId) resolvedMap.set(m.id, m)
          }
        }

        const resolvedMentions = [...resolvedMap.values()]
        if (resolvedMentions.length === 0) {
          return jsonError(
            400,
            'INVALID_INPUT',
            'Hồ sơ sự vụ phải được tạo từ bài đã lưu: chọn ít nhất một bài (mentionIds) hoặc một cụm sự kiện (clusterId) có bài trong kho.',
          )
        }
        const title =
          args.title?.trim() ||
          resolvedMentions[0]?.title ||
          (clusterId ? `Hồ sơ sự vụ ${clusterId}` : '')

        if (!title) {
          return jsonError(400, 'INVALID_INPUT', 'Cần cung cấp tiêu đề, clusterId hoặc mentionIds khi tạo Hồ sơ sự vụ.')
        }

        let maxCrisis = Math.max(1, Number(args.severity ?? 1)) as 1 | 2 | 3
        for (const m of resolvedMentions) {
          if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel as 1 | 2 | 3
        }

        const checklist: CaseChecklistItem[] = (args.checklist ?? []).map((item, idx) => ({
          id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
          window: item.window.trim(),
          department: item.department.trim(),
          action: item.action.trim(),
          done: item.done ?? false,
          ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
        }))

        const newCase: IncidentCase = {
          id: `case-${randomUUID().slice(0, 8)}`,
          title,
          ...(clusterId ? { clusterId } : {}),
          mentionIds: dedupeStrings(resolvedMentions.map((m) => m.id)),
          status: 'new',
          severity: maxCrisis,
          ...(args.assignee?.trim() ? { assignee: args.assignee.trim() } : {}),
          summary: args.summary?.trim() || resolvedMentions[0]?.summary || title,
          ...(args.notes?.trim() ? { notes: args.notes.trim() } : {}),
          checklist,
          drafts: [],
          alertIds: [],
          flow: createFlow(actorFromRequest(req), resolvedMentions.length, nowIso),
          createdAt: nowIso,
          updatedAt: nowIso,
        }

        const saved = await workflow.upsertCase(newCase)
        const cases = await workflow.listCases()
        return jsonOk({ cases, case: saved }, 201)
      }

      const targetId = (args.id ?? args.caseId)?.trim()
      if (!targetId) {
        return jsonError(400, 'INVALID_INPUT', `Thiếu mã Hồ sơ sự vụ (id/caseId) cho hành động '${args.action}'.`)
      }

      if (args.action === 'delete') {
        const deleted = await workflow.deleteCase(targetId)
        const cases = await workflow.listCases()
        return jsonOk({ deleted, id: targetId, cases })
      }

      if (args.action === 'flow') {
        return await runFlowOp(
          { runtime, caseId: targetId, actor: actorFromRequest(req), nowIso, signal: req.signal },
          args.flow,
        )
      }

      if (args.action === 'toggle_checklist') {
        const saved = await updateCaseAtomically(workflow, targetId, (fresh) => {
          let found = false
          const nextChecklist = fresh.checklist.map((item) => {
            if (item.id !== args.checklistItemId) return item
            found = true
            return {
              ...item,
              done: args.done !== undefined ? args.done : !item.done,
              updatedAt: nowIso,
            }
          })
          if (!found) throw new CaseFlowError('NOT_FOUND', `Không tìm thấy hạng mục checklist '${args.checklistItemId}'.`)
          return { ...fresh, checklist: nextChecklist, updatedAt: nowIso }
        })
        if (!saved) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`)
        const cases = await workflow.listCases()
        return jsonOk({ cases, case: saved })
      }

      if (args.action === 'spread_radar') {
        const existing = await workflow.getCase(targetId)
        if (!existing) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`)
        const { radar, discoveredMentions } = await runSpreadRadar({
          incidentCase: existing,
          repo: runtime.mentionsAsync ?? runtime.repo,
          fetchImpl: runtime.fetchImpl,
          signal: req.signal,
        })
        const abortedAfterRadar = checkAborted(req.signal)
        if (abortedAfterRadar) return abortedAfterRadar

        const radarDraft: CaseDraft = {
          id: `draft-radar-${randomUUID().slice(0, 8)}`,
          kind: 'spread_radar',
          createdAt: nowIso,
          data: radar,
        }
        const saved = await updateCaseAtomically(workflow, targetId, (fresh) => ({
          ...fresh,
          drafts: [...fresh.drafts.filter((d) => d.kind !== 'spread_radar'), radarDraft],
          updatedAt: nowIso,
        }))
        if (!saved) return jsonError(404, 'NOT_FOUND', `Hồ sơ sự vụ '${targetId}' đã bị xóa trong lúc quét.`)
        return jsonOk({ radar, discoveredMentions, case: saved })
      }

      if (args.action === 'attach_mentions') {
        const now = new Date()
        const recordsToUpsert: MentionRecord[] = []
        const incomingIds: string[] = [...(args.mentionIds ?? [])]

        for (const rawItem of args.mentions ?? []) {
          const fullParsed = mentionRecordSchema.safeParse(rawItem)
          if (fullParsed.success) {
            recordsToUpsert.push(fullParsed.data)
            incomingIds.push(fullParsed.data.id)
          } else {
            const normalized = normalizeMention(
              {
                source: rawItem.source ?? 'rss_news',
                channelType: rawItem.channelType ?? rawItem.channel ?? 'press',
                publisher: rawItem.publisher ?? rawItem.sourceName ?? 'Google News VN',
                publisherTier: rawItem.publisherTier ?? rawItem.tier,
                url: rawItem.url,
                title: rawItem.title,
                content: rawItem.content ?? rawItem.snippet ?? '',
                publishedAtRaw: rawItem.publishedAt ?? rawItem.publishedDate ?? null,
              },
              now,
            )
            const record: MentionRecord = rawItem.id
              ? { ...normalized, id: rawItem.id }
              : normalized
            recordsToUpsert.push(record)
            incomingIds.push(record.id)
          }
        }

        if (recordsToUpsert.length > 0) {
          if (runtime.mentionsAsync) {
            await runtime.mentionsAsync.upsertMany(recordsToUpsert)
          } else {
            runtime.repo.upsertMany(recordsToUpsert)
          }
        }

        let attachedCount = 0
        const saved = await updateCaseAtomically(workflow, targetId, (fresh) => {
          const existingIdSet = new Set(fresh.mentionIds)
          const nextMentionIds = dedupeStrings([...fresh.mentionIds, ...incomingIds])
          attachedCount = Math.max(0, nextMentionIds.length - existingIdSet.size)
          const nextIdSet = new Set(nextMentionIds)

          const nextDrafts = fresh.drafts.map((d) => {
            if (d.kind !== 'spread_radar') return d
            const updatedMentions = d.data.matchedMentions.map((m) =>
              nextIdSet.has(m.id) ? { ...m, alreadyLinked: true } : m,
            )
            const alreadyLinkedCount = updatedMentions.filter((m) => m.alreadyLinked).length
            const newlyDiscoveredCount = updatedMentions.length - alreadyLinkedCount
            return {
              ...d,
              data: {
                ...d.data,
                alreadyLinkedCount,
                newlyDiscoveredCount,
                matchedMentions: updatedMentions,
              },
            }
          })

          return { ...fresh, mentionIds: nextMentionIds, drafts: nextDrafts, updatedAt: nowIso }
        })
        if (!saved) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`)
        return jsonOk({ case: saved, attachedCount })
      }

      // action === 'update': only the fields present in the request change, applied to the stored case.
      const saved = await updateCaseAtomically(workflow, targetId, (fresh) => {
        const { assignee: _previousAssignee, ...withoutAssignee } = fresh
        const nextAssignee =
          args.assignee === undefined ? fresh.assignee : args.assignee?.trim() || undefined
        const nextNotes = args.notes !== undefined ? args.notes.trim() || undefined : fresh.notes
        const { notes: _previousNotes, ...base } = withoutAssignee
        return {
          ...base,
          ...(nextAssignee ? { assignee: nextAssignee } : {}),
          ...(nextNotes ? { notes: nextNotes } : {}),
          title: args.title?.trim() || fresh.title,
          status: args.status ?? fresh.status,
          severity: args.severity ?? fresh.severity,
          summary: args.summary !== undefined ? args.summary.trim() : fresh.summary,
          mentionIds: args.mentionIds !== undefined ? dedupeStrings(args.mentionIds) : fresh.mentionIds,
          checklist: args.checklist !== undefined ? args.checklist : fresh.checklist,
          updatedAt: nowIso,
        }
      })
      if (!saved) return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`)
      return jsonOk({ case: saved })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy thao tác Hồ sơ sự vụ.')
      }
      const refused = flowErrorResponse(error)
      if (refused) return refused
      return jsonError(
        500,
        'CASES_ERROR',
        error instanceof Error ? error.message : 'Lỗi xử lý Hồ sơ sự vụ.',
      )
    }
  }

  const handleAiAction = async (req: Request): Promise<Response> => {
    const bodyRes = await readJsonBody(req)
    if (!bodyRes.ok) return bodyRes.response

    const parsed = aiActionRequestSchema.safeParse(bodyRes.value)
    if (!parsed.success) {
      return jsonError(400, 'INVALID_INPUT', 'Yêu cầu AI Action không hợp lệ.', formatZodIssues(parsed.error))
    }

    const args = parsed.data
    if (!runtime.actionEngine && !(args.action === 'checklist_action' && args.kind === 'create_watchlist')) {
      return jsonError(503, 'AI_UNAVAILABLE', 'Động cơ AI Action Engine chưa được khởi tạo trên GenAI Platform.')
    }

    try {
      const aborted = checkAborted(req.signal)
      if (aborted) return aborted

      const workflow = runtime.workflow
      const targetCase = args.caseId && workflow ? await workflow.getCase(args.caseId) : undefined
      if (args.caseId && !targetCase) {
        return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${args.caseId}'.`)
      }

      const existingOverrides = workflow ? await workflow.listOverrides() : []
      const overrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]))

      const resolveMentions = async (): Promise<MentionWithOverride[]> => {
        const byId = new Map<string, MentionWithOverride>()
        const explicitIds = dedupeStrings([
          ...(args.mentionIds ?? []),
          ...(targetCase && (!args.mentionIds || args.mentionIds.length === 0) ? targetCase.mentionIds : []),
        ])
        if (explicitIds.length > 0) {
          const found = runtime.mentionsAsync
            ? await runtime.mentionsAsync.getByIds(explicitIds)
            : runtime.repo.getByIds(explicitIds)
          for (const m of found) {
            byId.set(m.id, applyOverride(m, overrideMap.get(m.id)))
          }
        }
        const clusterId = args.clusterId?.trim() || targetCase?.clusterId
        if (clusterId && byId.size === 0) {
          const queried = runtime.mentionsAsync
            ? await runtime.mentionsAsync.query({ limit: 200 })
            : runtime.repo.query({ limit: 200 })
          for (const m of queried.items) {
            if (m.eventClusterId === clusterId) {
              byId.set(m.id, applyOverride(m, overrideMap.get(m.id)))
            }
          }
        }
        return [...byId.values()]
      }

      const modelLabel = runtime.actionEngine?.getCurrentModelLabel()
      const nowIso = toVietnamIso(new Date()).iso

      if (args.action === 'checklist_action') {
        if (!args.caseId || !args.checklistItemId || !args.kind) {
          return jsonError(
            400,
            'INVALID_INPUT',
            'Yêu cầu checklist_action cần đủ caseId, checklistItemId và kind.',
          )
        }
        if (!targetCase || !workflow) {
          return jsonError(404, 'NOT_FOUND', `Không tìm thấy Hồ sơ sự vụ '${args.caseId}'.`)
        }
        const checklistItem = targetCase.checklist.find((item) => item.id === args.checklistItemId)
        if (!checklistItem) {
          return jsonError(
            404,
            'NOT_FOUND',
            `Không tìm thấy hạng mục checklist '${args.checklistItemId}'.`,
          )
        }

        const linkedMentions = await resolveMentions()
        const draftId = `draft-chk-${randomUUID().slice(0, 8)}`
        let checklistOutput: ChecklistActionOutput

        if (args.kind === 'create_watchlist') {
          const extracted = extractCaseKeywords(targetCase, linkedMentions)
          const keywords =
            extracted.watchlistKeywords.length > 0
              ? extracted.watchlistKeywords
              : extracted.displayKeywords.length > 0
                ? extracted.displayKeywords
                : [targetCase.title.trim().slice(0, 60)]
          const shortId =
            targetCase.id.replace(/^case-/, '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) ||
            randomUUID().slice(0, 8)
          const shortTitle =
            targetCase.title.trim().length > 48
              ? `${targetCase.title.trim().slice(0, 47)}…`
              : targetCase.title.trim()
          const wlRecord: WatchlistRecord = {
            id: `case-wl-${shortId}`,
            name: `Bám sát: ${shortTitle}`,
            keywords,
            excludeKeywords: [],
            sources: ['rss_news'],
            enabled: true,
            crisisNegativeRatio: 0.35,
            crisisSpikeMultiplier: 2.0,
          }

          await workflow.upsertWatchlist(wlRecord)

          let fetchedCount = 0
          let insertedCount = 0
          const rssAdapter = runtime.adapters.rss_news
          if (rssAdapter) {
            try {
              const fetchRes = await rssAdapter.fetch({
                keywords,
                excludeKeywords: [],
                sinceHours: 168,
                limit: 30,
                signal: req.signal,
              })
              const now = new Date()
              const normalized = fetchRes.items.map((raw) => normalizeMention(raw, now))
              fetchedCount = normalized.length
              if (normalized.length > 0) {
                const summary = runtime.mentionsAsync
                  ? await runtime.mentionsAsync.upsertMany(normalized)
                  : runtime.repo.upsertMany(normalized)
                insertedCount = summary.inserted
              }
            } catch (err) {
              if (isAbortError(err, req.signal)) {
                return jsonError(499, 'ABORTED', 'Đã hủy thao tác tạo Watchlist bám sát sự vụ.')
              }
              // Graceful fallback if RSS network fetch fails
            }
          }

          const copyText = [
            `Watchlist bám sát sự vụ: ${wlRecord.name}`,
            `Mã Watchlist: ${wlRecord.id}`,
            `Từ khóa theo dõi: ${keywords.join(', ')}`,
            `Kết quả quét tức thì: ${fetchedCount} bài quét được (${insertedCount} bài mới lưu kho).`,
          ].join('\n')

          checklistOutput = {
            kind: 'create_watchlist',
            checklistItemId: checklistItem.id,
            dept: checklistItem.department,
            title: `Đã kích hoạt Watchlist: ${wlRecord.name}`,
            summary: `Đã tạo bộ từ khóa bám sát (${keywords.length} từ khóa) và quét nhanh ${fetchedCount} bài báo chí.`,
            contentMarkdown: copyText,
            copyText,
            watchlistCreated: {
              id: wlRecord.id,
              name: wlRecord.name,
              keywords,
              fetchedCount,
              insertedCount,
            },
            generatedAt: nowIso,
          }
        } else {
          const latestCrisisDraft = [...targetCase.drafts]
            .reverse()
            .find((d) => d.kind === 'crisis_pack')
          const holdingStatement =
            latestCrisisDraft && latestCrisisDraft.kind === 'crisis_pack'
              ? latestCrisisDraft.data.holdingStatement
              : undefined

          checklistOutput = await runtime.actionEngine!.generateChecklistAction({
            incidentCase: targetCase,
            checklistItem,
            kind: args.kind,
            linkedMentions,
            holdingStatement,
            signal: req.signal,
          })
          const abortedAfterGen = checkAborted(req.signal)
          if (abortedAfterGen) return abortedAfterGen
        }

        const draft: CaseDraft = {
          id: draftId,
          kind: 'checklist_action',
          checklistItemId: checklistItem.id,
          createdAt: nowIso,
          ...(args.kind !== 'create_watchlist' && modelLabel ? { model: modelLabel } : {}),
          data: checklistOutput,
        }

        // Merged into the case as stored now: edits made while the AI worked are kept.
        const updatedCase = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
          ...fresh,
          drafts: [
            ...fresh.drafts.filter(
              (d) =>
                !(
                  d.kind === 'checklist_action' &&
                  (d.checklistItemId === checklistItem.id || d.data.checklistItemId === checklistItem.id)
                ),
            ),
            draft,
          ],
          updatedAt: nowIso,
        }))
        if (!updatedCase) {
          return jsonError(404, 'NOT_FOUND', `Hồ sơ sự vụ '${targetCase.id}' đã bị xóa trong lúc AI xử lý.`)
        }

        return jsonOk<AiActionResponse>({
          action: 'checklist_action',
          ...(args.kind !== 'create_watchlist' && modelLabel ? { model: modelLabel } : {}),
          draft,
          checklistOutput,
          case: updatedCase,
          savedToCaseId: updatedCase.id,
        })
      }

      if (!runtime.actionEngine) {
        return jsonError(503, 'AI_UNAVAILABLE', 'Động cơ AI Action Engine chưa được khởi tạo trên GenAI Platform.')
      }

      if (args.action === 'triage_batch') {
        const requestedBatchSize = Math.max(
          1,
          Math.min(args.maxBatchSize ?? DEFAULT_TRIAGE_BATCH_SIZE, MAX_TRIAGE_BATCH_SIZE),
        )
        let candidates = await resolveMentions()
        if (candidates.length === 0) {
          const pending = await queryEffectivePendingMentions(runtime, requestedBatchSize)
          candidates = pending.items
        }

        const triageBatch = await runtime.actionEngine.triageBatch({
          mentions: candidates,
          existingOverrides,
          watchlistContext: args.customContext,
          maxBatchSize: requestedBatchSize,
          signal: req.signal,
        })

        const abortedAfterTriage = checkAborted(req.signal)
        if (abortedAfterTriage) return abortedAfterTriage

        if (triageBatch.items.length > 0) {
          await persistTriageItems(runtime, triageBatch.items, overrideMap, nowIso)
        }

        const pendingAfter = await queryEffectivePendingMentions(runtime, 0)
        const response: AiActionResponse = {
          action: 'triage_batch',
          ...(modelLabel ? { model: modelLabel } : {}),
          triageBatch: {
            ...triageBatch,
            remainingPending: pendingAfter.totalPending,
          },
        }
        return jsonOk(response)
      }

      const mentions = await resolveMentions()
      const resolvedTitle =
        targetCase?.title || mentions[0]?.title || 'Sự vụ truyền thông Phú Quốc & APEC'
      const draftId = `draft-${randomUUID().slice(0, 8)}`

      if (args.action === 'crisis_pack') {
        const crisisPack = await runtime.actionEngine.generateCrisisPack({
          incidentTitle: resolvedTitle,
          mentions,
          caseContext: args.customContext,
          signal: req.signal,
        })
        const abortedAfterGen = checkAborted(req.signal)
        if (abortedAfterGen) return abortedAfterGen

        const draft: CaseDraft = {
          id: draftId,
          kind: 'crisis_pack',
          createdAt: nowIso,
          ...(modelLabel ? { model: modelLabel } : {}),
          data: crisisPack,
        }

        let savedToCaseId: string | undefined
        if (args.saveToCase && targetCase && workflow) {
          const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => {
            const nextChecklist: CaseChecklistItem[] =
              fresh.checklist.length > 0
                ? fresh.checklist
                : crisisPack.checklist.map((item, idx) => ({
                    id: `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
                    window: item.window,
                    department: item.department,
                    action: item.action,
                    done: item.done ?? false,
                  }))
            return { ...fresh, checklist: nextChecklist, drafts: [...fresh.drafts, draft], updatedAt: nowIso }
          })
          if (saved) savedToCaseId = saved.id
        }

        return jsonOk<AiActionResponse>({
          action: 'crisis_pack',
          ...(modelLabel ? { model: modelLabel } : {}),
          draft,
          crisisPack,
          ...(savedToCaseId ? { savedToCaseId } : {}),
        })
      }

      if (args.action === 'social_care_reply') {
        const primary = mentions[0]
        if (!primary) {
          return jsonError(400, 'INVALID_INPUT', 'Cần cung cấp ít nhất 1 bài viết nguồn (mentionIds hoặc clusterId) để soạn phản hồi Social Care.')
        }
        const channel: SocialCareChannel = args.channel ?? 'facebook'
        const socialCareReply = await runtime.actionEngine.generateSocialCareReply({
          mention: primary,
          channel,
          brandTone: args.customContext,
          signal: req.signal,
        })
        const abortedAfterGen = checkAborted(req.signal)
        if (abortedAfterGen) return abortedAfterGen

        const draft: CaseDraft = {
          id: draftId,
          kind: 'social_care_reply',
          channel,
          createdAt: nowIso,
          ...(modelLabel ? { model: modelLabel } : {}),
          data: socialCareReply,
        }

        let savedToCaseId: string | undefined
        if (args.saveToCase && targetCase && workflow) {
          const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
            ...fresh,
            drafts: [...fresh.drafts, draft],
            updatedAt: nowIso,
          }))
          if (saved) savedToCaseId = saved.id
        }

        return jsonOk<AiActionResponse>({
          action: 'social_care_reply',
          ...(modelLabel ? { model: modelLabel } : {}),
          draft,
          socialCareReply,
          ...(savedToCaseId ? { savedToCaseId } : {}),
        })
      }

      // opportunity_brief
      const opportunityBrief = await runtime.actionEngine.generateOpportunityBrief({
        title: resolvedTitle,
        mentions,
        focusTopic: args.customContext,
        signal: req.signal,
      })
      const abortedAfterGen = checkAborted(req.signal)
      if (abortedAfterGen) return abortedAfterGen

      const draft: CaseDraft = {
        id: draftId,
        kind: 'opportunity_brief',
        createdAt: nowIso,
        ...(modelLabel ? { model: modelLabel } : {}),
        data: opportunityBrief,
      }

      let savedToCaseId: string | undefined
      if (args.saveToCase && targetCase && workflow) {
        const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
          ...fresh,
          drafts: [...fresh.drafts, draft],
          updatedAt: nowIso,
        }))
        if (saved) savedToCaseId = saved.id
      }

      return jsonOk<AiActionResponse>({
        action: 'opportunity_brief',
        ...(modelLabel ? { model: modelLabel } : {}),
        draft,
        opportunityBrief,
        ...(savedToCaseId ? { savedToCaseId } : {}),
      })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy yêu cầu phân tích AI giữa chừng.')
      }
      if (error instanceof ActionEngineError) {
        const status =
          error.code === 'LLM_UNAVAILABLE' || error.code === 'MODEL_UNAVAILABLE'
            ? 503
            : error.code === 'LLM_TIMEOUT'
              ? 504
              : 502
        return jsonError(status, error.code, error.message)
      }
      return jsonError(
        500,
        'AI_ACTION_ERROR',
        error instanceof Error ? error.message : 'Lỗi khi thực thi AI Action.',
      )
    }
  }

  const handleReport = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      const now = new Date()
      let dateFrom: string
      let dateTo: string
      let channelType: 'press' | 'social' | 'all' = 'press'
      let includeUnanalyzed = false
      let saveDigest = false
      let customTitle: string | undefined

      if (req.method === 'GET') {
        const url = new URL(req.url)
        const df = url.searchParams.get('dateFrom')
        const dt = url.searchParams.get('dateTo')
        const ch = url.searchParams.get('channelType')
        const inc = parseBoolParam(url.searchParams.get('includeUnanalyzed'))

        if (df !== null && !ISO_DATE_RE.test(df)) {
          return jsonError(400, 'INVALID_INPUT', 'Tham số dateFrom phải có định dạng YYYY-MM-DD.')
        }
        if (dt !== null && !ISO_DATE_RE.test(dt)) {
          return jsonError(400, 'INVALID_INPUT', 'Tham số dateTo phải có định dạng YYYY-MM-DD.')
        }
        if (ch !== null && ch !== 'press' && ch !== 'social' && ch !== 'all') {
          return jsonError(400, 'INVALID_INPUT', 'Tham số channelType phải là press, social hoặc all.')
        }
        if (inc === 'invalid') {
          return jsonError(400, 'INVALID_INPUT', 'Tham số includeUnanalyzed phải là true/false.')
        }

        dateTo = dt ?? toVietnamIso(now).date
        dateFrom = df ?? toVietnamIso(new Date(now.getTime() - 6 * 24 * 3600 * 1000)).date
        channelType = (ch as 'press' | 'social' | 'all' | null) ?? 'press'
        includeUnanalyzed = inc ?? false
      } else {
        const bodyRes = await readJsonBody(req)
        if (!bodyRes.ok) return bodyRes.response
        const parsed = reportPostSchema.safeParse(bodyRes.value)
        if (!parsed.success) {
          return jsonError(400, 'INVALID_INPUT', 'Tham số tạo báo cáo không hợp lệ.', formatZodIssues(parsed.error))
        }
        dateFrom = parsed.data.dateFrom
        dateTo = parsed.data.dateTo
        channelType = parsed.data.channelType ?? 'press'
        includeUnanalyzed = parsed.data.includeUnanalyzed ?? false
        saveDigest = parsed.data.saveDigest ?? true
        customTitle = parsed.data.title
      }

      let report: DailyPressReport
      if (runtime.storage) {
        report = await runtime.storage.getEffectiveDailyPressReport({
          dateFrom,
          dateTo,
          channelType,
          includeUnanalyzed,
        })
      } else {
        const base = runtime.mentionsAsync
          ? await runtime.mentionsAsync.query({
              dateFrom,
              dateTo,
              channelType: channelType === 'all' ? undefined : channelType,
              limit: 200,
            })
          : runtime.repo.query({
              dateFrom,
              dateTo,
              channelType: channelType === 'all' ? undefined : channelType,
              limit: 200,
            })
        const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : []
        const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]))
        const effective = base.items.map((m) => applyOverride(m, overrideMap.get(m.id)))
        report = buildDailyPressReportFromMentions(effective, {
          dateFrom,
          dateTo,
          channelType,
          includeUnanalyzed,
        })
      }

      const markdown = renderReportMarkdown(report)
      const html = renderReportHtml(report)
      let savedDigest: PressDigestRecord | undefined

      if (req.method === 'POST' && saveDigest && runtime.workflow) {
        const digest: PressDigestRecord = {
          id: `digest-${randomUUID().slice(0, 8)}`,
          title: customTitle ?? formatIsoDatesInText(`Báo cáo Lãnh đạo (${dateFrom} → ${dateTo})`),
          dateFrom,
          dateTo,
          generatedAt: toVietnamIso(now).iso,
          totalArticles: report.totals.totalArticles,
          markdown,
          html,
          reportMeta: {
            channelType,
            metricSources: report.totals.metricSources,
            tier1Count: report.totals.tier1Count,
            tier2Count: report.totals.tier2Count,
            tier3Count: report.totals.tier3Count,
          },
        }
        savedDigest = await runtime.workflow.saveDigest(digest)
      }

      const digests = runtime.workflow ? await runtime.workflow.listDigests(20) : []

      return jsonOk({
        dateFrom: report.dateFrom,
        dateTo: report.dateTo,
        channelType,
        totals: report.totals,
        byDate: report.byDate,
        topClusters: report.topClusters,
        dateUncertainExcluded: report.totals.dateUncertainExcluded ?? 0,
        markdown,
        html,
        digests,
        ...(savedDigest ? { savedDigest } : {}),
      })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy tổng hợp báo cáo.')
      }
      return jsonError(
        500,
        'REPORT_ERROR',
        error instanceof Error ? error.message : 'Không thể tổng hợp báo cáo.',
      )
    }
  }

  const handleWatchlists = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      const workflow = runtime.workflow
      if (req.method === 'GET') {
        const watchlists = workflow ? await workflow.listWatchlists() : runtime.watchlists.listWatchlists()
        return jsonOk({ watchlists, enabledSources: getEnabledSources(runtime) })
      }

      const bodyRes = await readJsonBody(req)
      if (!bodyRes.ok) return bodyRes.response

      const parsed = watchlistsPostSchema.safeParse(bodyRes.value)
      if (!parsed.success) {
        return jsonError(400, 'INVALID_INPUT', 'Dữ liệu cấu hình Watchlist không hợp lệ.', formatZodIssues(parsed.error))
      }

      const args = parsed.data
      if (args.action === 'upsert') {
        if (workflow) {
          await workflow.upsertWatchlist(args.watchlist)
        } else {
          await runtime.watchlists.upsertWatchlist(args.watchlist)
        }
      } else if (args.action === 'delete') {
        const id = (args.id ?? args.watchlistId)?.trim()
        if (!id) {
          return jsonError(400, 'INVALID_INPUT', 'Thiếu id Watchlist cần xóa.')
        }
        if (workflow) {
          await workflow.deleteWatchlist(id)
        } else {
          await runtime.watchlists.deleteWatchlist(id)
        }
      } else {
        runtime.enabledSources = [...new Set(args.enabledSources)]
      }

      const watchlists = workflow ? await workflow.listWatchlists() : runtime.watchlists.listWatchlists()
      return jsonOk({ watchlists, enabledSources: getEnabledSources(runtime) })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy thao tác Watchlist.')
      }
      return jsonError(
        500,
        'WATCHLIST_ERROR',
        error instanceof Error ? error.message : 'Lỗi cập nhật Watchlist.',
      )
    }
  }

  const handleAlert = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      const workflow = runtime.workflow
      const listAlerts = async (): Promise<AlertHistoryRecord[]> =>
        workflow ? await workflow.listAlerts() : runtime.watchlists.listAlerts()

      if (req.method === 'GET') {
        const alerts = await listAlerts()
        const unreadCount = alerts.filter((a) => !a.readAt).length
        return jsonOk({ alerts, unreadCount })
      }

      const bodyRes = await readJsonBody(req)
      if (!bodyRes.ok) return bodyRes.response

      const parsed = alertPostSchema.safeParse(bodyRes.value)
      if (!parsed.success) {
        return jsonError(400, 'INVALID_INPUT', 'Dữ liệu cảnh báo không hợp lệ.', formatZodIssues(parsed.error))
      }

      const args = parsed.data
      if (args.action === 'mark_read') {
        if (workflow) {
          await workflow.markAlertRead(args.alertId)
        }
        const alerts = await listAlerts()
        const unreadCount = alerts.filter((a) => !a.readAt).length
        return jsonOk({ alerts, unreadCount })
      }

      const now = new Date()
      const vn = toVietnamIso(now)
      const level = args.level as CrisisLevel
      const title = args.title.trim()
      const summary = args.summary.trim()
      const mentionIds = args.mentionIds ? dedupeStrings(args.mentionIds) : []
      const mentions =
        mentionIds.length > 0
          ? runtime.mentionsAsync
            ? await runtime.mentionsAsync.getByIds(mentionIds)
            : runtime.repo.getByIds(mentionIds)
          : []
      const clusterId =
        args.clusterId?.trim() ||
        mentions[0]?.eventClusterId ||
        createHash('sha256').update(title.toLowerCase()).digest('hex').slice(0, 10)
      const dedupKey = buildAlertDedupKey(clusterId, level, vn.date)

      const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv))
      const abortedAfterCred = checkAborted(req.signal)
      if (abortedAfterCred) return abortedAfterCred

      const levelLabel = level === 3 ? 'KHẨN CẤP (CẤP 3)' : level === 2 ? 'CẢNH BÁO SỚM (CẤP 2)' : 'LƯU Ý (CẤP 1)'
      const headline = `[${levelLabel}] ${title}`
      const topLinks = mentions.slice(0, 5).map((m) => `- ${m.title} (${m.publisher}): ${m.url}`).join('\n')
      const formattedText = formatIsoDatesInText([
        headline,
        `Thời gian: ${vn.iso}`,
        `Tóm tắt: ${summary}`,
        args.recommendedAction ? `Đề xuất xử lý: ${args.recommendedAction}` : '',
        topLinks ? `Nguồn tiêu biểu:\n${topLinks}` : '',
      ]
        .filter(Boolean)
        .join('\n'))

      const alertId = `alt-${randomUUID().slice(0, 8)}`
      const existingAlerts = await listAlerts()

      if (args.dryRun) {
        return jsonOk({
          alerts: existingAlerts,
          unreadCount: existingAlerts.filter((a) => !a.readAt).length,
          alertId,
          status: 'dry_run',
          preview: formattedText,
          webhookSent: false,
          webhookConfigured: Boolean(webhookUrl),
          message: 'Đã tạo bản xem trước cảnh báo (chế độ chạy thử, chưa gửi thật).',
        })
      }

      const blocking = existingAlerts.find(
        (a) =>
          a.clusterId === clusterId &&
          a.sentAt.startsWith(vn.date) &&
          a.level >= level &&
          (!webhookUrl || a.channel === 'webhook' || a.channel === 'in_app+webhook'),
      )
      if (blocking) {
        return jsonOk({
          alerts: existingAlerts,
          unreadCount: existingAlerts.filter((a) => !a.readAt).length,
          alertId: blocking.alertId,
          status: 'duplicate_suppressed',
          webhookSent: false,
          message: `Sự vụ (${clusterId}) đã được cảnh báo lúc ${formatIsoDatesInText(blocking.sentAt)}; đã chặn gửi trùng.`,
        })
      }

      let webhookSent = false
      let webhookWarning = ''
      if (webhookUrl) {
        // SSRF protection identical to the media pipeline
        await assertSafePublicUrl(webhookUrl, false, { skipDnsLookup: runtime.fetchImpl !== fetch })
        const timeoutController = new AbortController()
        const timer = setTimeout(() => timeoutController.abort(), WEBHOOK_TIMEOUT_MS)
        const combinedSignal = AbortSignal.any([req.signal, timeoutController.signal])
        try {
          const payload = buildWebhookPayload(webhookUrl, {
            formattedText,
            headline,
            level,
            clusterId,
            alertId,
            summary,
            recommendedAction: args.recommendedAction ?? null,
            sentAt: vn.iso,
            mentions: mentions.slice(0, 5).map((m) => ({
              id: m.id,
              title: m.title,
              publisher: m.publisher,
              publishedDate: m.publishedDate,
              url: m.url,
            })),
          })
          const res = await runtime.fetchImpl(webhookUrl, {
            method: 'POST',
            signal: combinedSignal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          if (res.ok) {
            webhookSent = true
          } else {
            webhookWarning = ` Webhook trả về HTTP ${res.status}.`
          }
        } catch (error) {
          if (isAbortError(error, req.signal) && !timeoutController.signal.aborted) {
            return jsonError(499, 'ABORTED', 'Đã hủy gửi cảnh báo Webhook.')
          }
          webhookWarning = timeoutController.signal.aborted
            ? ` Gửi webhook quá thời gian chờ (${WEBHOOK_TIMEOUT_MS / 1000}s).`
            : ` Gửi webhook thất bại: ${error instanceof Error ? error.message : String(error)}.`
        } finally {
          clearTimeout(timer)
        }
      }

      const channel: AlertChannel = webhookSent ? 'in_app+webhook' : 'in_app'
      const record: AlertHistoryRecord = {
        alertId,
        clusterId,
        level,
        title,
        summary,
        sentAt: vn.iso,
        channel,
        dedupKey,
        mentionIds,
      }

      if (workflow) {
        await workflow.recordAlert(record)
        if (args.caseId) {
          await logCaseAlert(
            runtime,
            args.caseId,
            { alertId, level: args.level, webhookSent },
            actorFromRequest(req),
            vn.iso,
          )
        }
      } else {
        await runtime.watchlists.recordAlert(record)
      }

      const alerts = await listAlerts()
      return jsonOk({
        alerts,
        unreadCount: alerts.filter((a) => !a.readAt).length,
        alertId,
        status: 'sent',
        webhookSent,
        message: webhookSent
          ? 'Đã ghi nhận cảnh báo trên GenAI Platform và gửi Webhook thành công.'
          : `Đã ghi nhận cảnh báo trên GenAI Platform.${webhookUrl ? webhookWarning : ' (Chưa cấu hình CRISIS_WEBHOOK_URL.)'}`,
      })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy thao tác cảnh báo.')
      }
      return jsonError(
        400,
        'ALERT_ERROR',
        error instanceof Error ? error.message : 'Lỗi xử lý cảnh báo.',
      )
    }
  }

  const handleBackup = async (req: Request): Promise<Response> => {
    const aborted = checkAborted(req.signal)
    if (aborted) return aborted

    try {
      if (req.method === 'GET') {
        if (runtime.storage) {
          const bundle = await runtime.storage.exportBackup()
          return jsonOk(bundle)
        }
        const workflow = requireWorkflow(runtime)
        const [watchlists, cases, overrides, digests, mentionRes] = await Promise.all([
          workflow.listWatchlists(),
          workflow.listCases(),
          workflow.listOverrides(),
          workflow.listDigests(100),
          runtime.mentionsAsync ? runtime.mentionsAsync.query({ limit: 200 }) : Promise.resolve(runtime.repo.query({ limit: 200 })),
        ])
        return jsonOk(
          backupBundleSchema.parse({
            version: 2,
            exportedAt: new Date().toISOString(),
            sourceBackend: getStorageStatus(runtime).mode,
            watchlists,
            cases,
            overrides,
            mentions: mentionRes.items,
            digests,
          }),
        )
      }

      const bodyRes = await readJsonBody(req)
      if (!bodyRes.ok) return bodyRes.response

      const parsed = backupBundleSchema.safeParse(bodyRes.value)
      if (!parsed.success) {
        return jsonError(
          400,
          'INVALID_INPUT',
          'Tệp sao lưu JSON không đúng định dạng BackupBundle v2.',
          formatZodIssues(parsed.error),
        )
      }

      if (!runtime.storage) {
        return jsonError(503, 'STORAGE_UNAVAILABLE', 'Dịch vụ sao lưu lai chưa được khởi tạo.')
      }

      const summary = await runtime.storage.importBackup(parsed.data)
      return jsonOk({
        imported: {
          watchlists: summary.watchlists.restored,
          cases: summary.cases.restored,
          overrides: summary.overrides.restored,
          mentions: summary.mentions.inserted + summary.mentions.updated,
          digests: summary.digests.restored,
        },
        summary,
        message: `Đã khôi phục thành công ${summary.totalRestored} mục (bỏ qua ${summary.totalSkipped} mục đã tồn tại).`,
      })
    } catch (error) {
      if (isAbortError(error, req.signal)) {
        return jsonError(499, 'ABORTED', 'Đã hủy thao tác sao lưu/khôi phục.')
      }
      return jsonError(
        500,
        'BACKUP_ERROR',
        error instanceof Error ? error.message : 'Lỗi sao lưu/khôi phục dữ liệu.',
      )
    }
  }

  return [
    { path: '/api/social-listening/treg-catalog', methods: ['GET'], requestBody: 'buffered', fetch: handleTregCatalog },
    {
      path: '/api/social-listening/overview',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handleOverview,
    },
    {
      path: '/api/social-listening/fetch',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (req) => handleFetch(req),
    },
    {
      path: '/api/social-listening/override',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handleOverride,
    },
    {
      path: '/api/social-listening/cases',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleCases,
    },
    {
      path: '/api/social-listening/ai-action',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handleAiAction,
    },
    {
      path: '/api/social-listening/report',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleReport,
    },
    {
      path: '/api/social-listening/watchlists',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleWatchlists,
    },
    {
      path: '/api/social-listening/alert',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleAlert,
    },
    {
      path: '/api/social-listening/backup',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleBackup,
    },
  ]
}

export function registerSocialListeningRoutes(
  connCtx: ConnectionContextLike,
  runtime: ListeningRuntime,
): () => Promise<void> {
  const routes = createSocialListeningRoutes(runtime)
  const disposers = routes.map((route) => connCtx.connection.fetch.register(route))
  const disposeAll = async (): Promise<void> => {
    await Promise.all(disposers.map((dispose) => Promise.resolve(dispose?.())))
  }
  if (typeof connCtx.effect === 'function') {
    connCtx.effect(() => disposeAll, 'gaip-social-listening: host api routes')
  }
  return disposeAll
}
