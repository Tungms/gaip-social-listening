import type { HealthSignalGroup } from '../pipeline/health-score.ts'
import { consolidateMentionClusters } from '../pipeline/normalize.ts'
import type {
  AnalysisStatus,
  ChannelType,
  CrisisLevel,
  MediaType,
  MentionRecord,
  MentionSource,
  MetricSource,
  PressDigestRecord,
  PublisherTier,
  Sentiment,
} from '../types.ts'
import type { AccessTokenProvider } from './gcp-auth.ts'
import type {
  AnalysisUpdate,
  AsyncMentionRepository,
  DailyPressReport,
  DailyPressReportOptions,
  DailyPressReportRow,
  EventClusterSummary,
  MentionQueryFilter,
  MentionQueryResult,
  RecentClusterCandidate,
  UpsertSummary,
} from './repository.ts'

export const DEFAULT_BQ_DATASET = 'marcom_social_listening'
export const DEFAULT_BQ_LOCATION = 'asia-southeast1'
export const BQ_MENTIONS_TABLE = 'gaip_sl_mentions'
export const BQ_DIGESTS_TABLE = 'gaip_sl_digests'

const BQ_API_BASE = 'https://bigquery.googleapis.com/bigquery/v2'
const SAFE_BQ_IDENT_RE = /^[A-Za-z0-9_-]+$/

export interface BigQueryRepoOptions {
  projectId: string
  datasetId?: string
  location?: string
  tokenProvider: AccessTokenProvider
  fetchImpl?: typeof fetch
  requestTimeoutMs?: number
}

interface BqQueryParameter {
  name: string
  parameterType: {
    type: 'STRING' | 'INT64' | 'BOOL' | 'ARRAY'
    arrayType?: { type: 'STRING' | 'INT64' }
  }
  parameterValue: {
    value?: string
    arrayValues?: Array<{ value: string }>
  }
}

interface BqQueryResponse {
  jobComplete?: boolean
  jobReference?: { jobId?: string; location?: string }
  schema?: { fields?: Array<{ name: string; type: string }> }
  rows?: Array<{ f: Array<{ v: unknown }> }>
  totalRows?: string
  numDmlAffectedRows?: string
  errors?: Array<{ message?: string; reason?: string }>
}

const MENTIONS_TABLE_SCHEMA = {
  fields: [
    { name: 'id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'source', type: 'STRING', mode: 'REQUIRED' },
    { name: 'channel_type', type: 'STRING', mode: 'REQUIRED' },
    { name: 'publisher', type: 'STRING', mode: 'REQUIRED' },
    { name: 'publisher_tier', type: 'INT64', mode: 'REQUIRED' },
    { name: 'url', type: 'STRING', mode: 'REQUIRED' },
    { name: 'canonical_url', type: 'STRING', mode: 'REQUIRED' },
    { name: 'title', type: 'STRING', mode: 'REQUIRED' },
    { name: 'content', type: 'STRING', mode: 'NULLABLE' },
    { name: 'media_type', type: 'STRING', mode: 'NULLABLE' },
    { name: 'media_text', type: 'STRING', mode: 'NULLABLE' },
    { name: 'published_at', type: 'STRING', mode: 'REQUIRED' },
    { name: 'published_date', type: 'STRING', mode: 'REQUIRED' },
    { name: 'date_uncertain', type: 'BOOL', mode: 'REQUIRED' },
    { name: 'collected_at', type: 'STRING', mode: 'REQUIRED' },
    { name: 'updated_at', type: 'STRING', mode: 'REQUIRED' },
    { name: 'read_count', type: 'INT64', mode: 'NULLABLE' },
    { name: 'engagement_total', type: 'INT64', mode: 'REQUIRED' },
    { name: 'metric_source', type: 'STRING', mode: 'REQUIRED' },
    { name: 'analysis_status', type: 'STRING', mode: 'REQUIRED' },
    { name: 'is_relevant', type: 'BOOL', mode: 'NULLABLE' },
    { name: 'is_old_recycled', type: 'BOOL', mode: 'REQUIRED' },
    { name: 'sentiment', type: 'STRING', mode: 'NULLABLE' },
    { name: 'crisis_level', type: 'INT64', mode: 'REQUIRED' },
    { name: 'topic', type: 'STRING', mode: 'NULLABLE' },
    { name: 'event_cluster_id', type: 'STRING', mode: 'NULLABLE' },
    { name: 'summary', type: 'STRING', mode: 'NULLABLE' },
  ],
}

export const DIGESTS_TABLE_SCHEMA = {
  fields: [
    { name: 'id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'title', type: 'STRING', mode: 'REQUIRED' },
    { name: 'date_from', type: 'STRING', mode: 'REQUIRED' },
    { name: 'date_to', type: 'STRING', mode: 'REQUIRED' },
    { name: 'generated_at', type: 'STRING', mode: 'REQUIRED' },
    { name: 'total_articles', type: 'INT64', mode: 'REQUIRED' },
    { name: 'markdown', type: 'STRING', mode: 'REQUIRED' },
    { name: 'html', type: 'STRING', mode: 'NULLABLE' },
    { name: 'report_meta_json', type: 'STRING', mode: 'NULLABLE' },
  ],
}

function assertSafeIdentifier(value: string, label: string): string {
  const trimmed = value.trim()
  if (!SAFE_BQ_IDENT_RE.test(trimmed)) {
    throw new Error(`Invalid BigQuery ${label}: "${value}"`)
  }
  return trimmed
}

function toStringOrEmpty(v: unknown): string {
  return v === null || v === undefined ? '' : String(v)
}

function toNullableString(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v)
}

function toNumber(v: unknown, fallback = 0): number {
  if (v === null || v === undefined || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function toNullableNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return v.toLowerCase() === 'true' || v === '1'
  return false
}

function toNullableBool(v: unknown): boolean | null {
  if (v === null || v === undefined) return null
  return toBool(v)
}

function parseBqRows(response: BqQueryResponse): Array<Record<string, unknown>> {
  const fields = response.schema?.fields ?? []
  const rows = response.rows ?? []
  return rows.map((row) => {
    const obj: Record<string, unknown> = {}
    for (let i = 0; i < fields.length; i += 1) {
      const field = fields[i]
      if (!field) continue
      obj[field.name] = row.f[i]?.v ?? null
    }
    return obj
  })
}

function rowToMention(row: Record<string, unknown>): MentionRecord {
  const tierNum = toNumber(row.publisher_tier, 3)
  const crisisNum = toNumber(row.crisis_level, 0)
  return {
    id: toStringOrEmpty(row.id),
    source: toStringOrEmpty(row.source) as MentionSource,
    channelType: toStringOrEmpty(row.channel_type) as ChannelType,
    publisher: toStringOrEmpty(row.publisher),
    publisherTier: (tierNum === 1 || tierNum === 2 ? tierNum : 3) as PublisherTier,
    url: toStringOrEmpty(row.url),
    canonicalUrl: toStringOrEmpty(row.canonical_url),
    title: toStringOrEmpty(row.title),
    content: toStringOrEmpty(row.content),
    mediaType: (toStringOrEmpty(row.media_type) || 'none') as MediaType,
    mediaText: toStringOrEmpty(row.media_text),
    publishedAt: toStringOrEmpty(row.published_at),
    publishedDate: toStringOrEmpty(row.published_date),
    dateUncertain: toBool(row.date_uncertain),
    collectedAt: toStringOrEmpty(row.collected_at),
    readCount: toNullableNumber(row.read_count),
    engagementTotal: toNumber(row.engagement_total, 0),
    metricSource: (toStringOrEmpty(row.metric_source) || 'unavailable') as MetricSource,
    analysisStatus: (toStringOrEmpty(row.analysis_status) || 'pending') as AnalysisStatus,
    isRelevant: toNullableBool(row.is_relevant),
    isOldRecycled: toBool(row.is_old_recycled),
    sentiment: toNullableString(row.sentiment) as Sentiment | null,
    crisisLevel: Math.max(0, Math.min(3, crisisNum)) as CrisisLevel,
    topic: toNullableString(row.topic),
    eventClusterId: toNullableString(row.event_cluster_id),
    summary: toNullableString(row.summary),
  }
}

function mentionToBqJson(m: MentionRecord, updatedAt: string): Record<string, unknown> {
  return {
    id: m.id,
    source: m.source,
    channel_type: m.channelType,
    publisher: m.publisher,
    publisher_tier: m.publisherTier,
    url: m.url,
    canonical_url: m.canonicalUrl,
    title: m.title,
    content: m.content,
    media_type: m.mediaType,
    media_text: m.mediaText,
    published_at: m.publishedAt,
    published_date: m.publishedDate,
    date_uncertain: m.dateUncertain,
    collected_at: m.collectedAt,
    updated_at: updatedAt,
    read_count: m.readCount,
    engagement_total: m.engagementTotal,
    metric_source: m.metricSource,
    analysis_status: m.analysisStatus,
    is_relevant: m.isRelevant,
    is_old_recycled: m.isOldRecycled,
    sentiment: m.sentiment,
    crisis_level: m.crisisLevel,
    topic: m.topic,
    event_cluster_id: m.eventClusterId,
    summary: m.summary,
  }
}

function strParam(name: string, value: string): BqQueryParameter {
  return {
    name,
    parameterType: { type: 'STRING' },
    parameterValue: { value },
  }
}

function intParam(name: string, value: number): BqQueryParameter {
  return {
    name,
    parameterType: { type: 'INT64' },
    parameterValue: { value: String(Math.trunc(value)) },
  }
}

function strArrayParam(name: string, values: readonly string[]): BqQueryParameter {
  return {
    name,
    parameterType: { type: 'ARRAY', arrayType: { type: 'STRING' } },
    parameterValue: { arrayValues: values.map((v) => ({ value: v })) },
  }
}

/**
 * Shared daily press report aggregation logic matching SqliteMentionRepository semantics.
 * Never fabricates `readCount` (`null` when unavailable) and transparently lists `metricSources`.
 */
export function buildDailyPressReportFromMentions(
  candidates: readonly MentionRecord[],
  options: DailyPressReportOptions,
): DailyPressReport {
  const includeUnanalyzed = options.includeUnanalyzed === true
  const excludeDateUncertain = options.excludeDateUncertain !== false

  const normalizedKeywords = (options.keywords ?? [])
    .map((kw) => kw.trim().normalize('NFC').toLowerCase())
    .filter(Boolean)

  const includedMentions: MentionRecord[] = []
  let dateUncertainExcluded = 0

  for (const m of candidates) {
    if (m.publishedDate < options.dateFrom || m.publishedDate > options.dateTo) continue
    if (m.isOldRecycled) continue
    if (includeUnanalyzed) {
      if (m.isRelevant !== true && m.analysisStatus !== 'pending') continue
    } else if (m.isRelevant !== true) {
      continue
    }
    if (
      (options.channelType === 'press' || options.channelType === 'social') &&
      m.channelType !== options.channelType
    ) {
      continue
    }

    if (normalizedKeywords.length > 0) {
      const haystack = `${m.title}\n${m.content}\n${m.topic ?? ''}`.normalize('NFC').toLowerCase()
      if (!normalizedKeywords.some((kw) => haystack.includes(kw))) {
        continue
      }
    }

    if (excludeDateUncertain && m.dateUncertain) {
      dateUncertainExcluded += 1
      continue
    }

    includedMentions.push(m)
  }

  includedMentions.sort((a, b) => {
    if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
    if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier
    if (b.engagementTotal !== a.engagementTotal) return b.engagementTotal - a.engagementTotal
    return b.publishedAt.localeCompare(a.publishedAt)
  })

  const allMetricSources = new Set<MetricSource>()
  let totalReadCount: number | null = null
  let totalEngagement = 0
  let totalArticles = 0
  let pressArticles = 0
  let socialMentions = 0
  let positive = 0
  let neutral = 0
  let negative = 0
  let tier1Count = 0
  let tier2Count = 0
  let tier3Count = 0

  const byDateMap = new Map<
    string,
    {
      publishedDate: string
      totalArticles: number
      pressArticles: number
      socialMentions: number
      positive: number
      neutral: number
      negative: number
      unanalyzed: number
      readCountTotal: number | null
      engagementTotal: number
      tier1Count: number
      tier2Count: number
      tier3Count: number
      metricSources: Set<MetricSource>
    }
  >()

  const clusterMap = new Map<
    string,
    {
      count: number
      rep: MentionRecord
      engagement: number
      readCount: number | null
      maxCrisis: CrisisLevel
    }
  >()

  for (const m of includedMentions) {
    let bucket = byDateMap.get(m.publishedDate)
    if (!bucket) {
      bucket = {
        publishedDate: m.publishedDate,
        totalArticles: 0,
        pressArticles: 0,
        socialMentions: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
        unanalyzed: 0,
        readCountTotal: null,
        engagementTotal: 0,
        tier1Count: 0,
        tier2Count: 0,
        tier3Count: 0,
        metricSources: new Set<MetricSource>(),
      }
      byDateMap.set(m.publishedDate, bucket)
    }

    bucket.totalArticles += 1
    totalArticles += 1

    if (m.channelType === 'press') {
      bucket.pressArticles += 1
      pressArticles += 1
    } else if (m.channelType === 'social') {
      bucket.socialMentions += 1
      socialMentions += 1
    }

    if (m.sentiment === 'positive') {
      bucket.positive += 1
      positive += 1
    } else if (m.sentiment === 'neutral') {
      bucket.neutral += 1
      neutral += 1
    } else if (m.sentiment === 'negative') {
      bucket.negative += 1
      negative += 1
    }

    if (m.analysisStatus === 'pending') {
      bucket.unanalyzed += 1
    }

    if (m.readCount !== null) {
      bucket.readCountTotal = (bucket.readCountTotal ?? 0) + m.readCount
      totalReadCount = (totalReadCount ?? 0) + m.readCount
    }

    bucket.engagementTotal += m.engagementTotal
    totalEngagement += m.engagementTotal

    if (m.publisherTier === 1) {
      bucket.tier1Count += 1
      tier1Count += 1
    } else if (m.publisherTier === 2) {
      bucket.tier2Count += 1
      tier2Count += 1
    } else {
      bucket.tier3Count += 1
      tier3Count += 1
    }

    if (m.metricSource) {
      bucket.metricSources.add(m.metricSource)
      allMetricSources.add(m.metricSource)
    }
  }

  const consolidated = consolidateMentionClusters(includedMentions)
  for (const [clusterKey, items] of consolidated.entries()) {
    const first = items[0]!
    let rep = first
    let engagement = 0
    let readCount: number | null = null
    let maxCrisis: CrisisLevel = first.crisisLevel
    for (const m of items) {
      engagement += m.engagementTotal
      if (m.readCount !== null) {
        readCount = (readCount ?? 0) + m.readCount
      }
      if (m.crisisLevel > maxCrisis) {
        maxCrisis = m.crisisLevel
      }
      if (m.publisherTier < rep.publisherTier) {
        rep = m
      }
    }
    clusterMap.set(clusterKey, {
      count: items.length,
      rep,
      engagement,
      readCount,
      maxCrisis,
    })
  }

  const byDate: DailyPressReportRow[] = [...byDateMap.values()]
    .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate))
    .map((bucket) => ({
      publishedDate: bucket.publishedDate,
      totalArticles: bucket.totalArticles,
      pressArticles: bucket.pressArticles,
      socialMentions: bucket.socialMentions,
      positive: bucket.positive,
      neutral: bucket.neutral,
      negative: bucket.negative,
      unanalyzed: bucket.unanalyzed,
      readCountTotal: bucket.readCountTotal,
      engagementTotal: bucket.engagementTotal,
      tier1Count: bucket.tier1Count,
      tier2Count: bucket.tier2Count,
      tier3Count: bucket.tier3Count,
      metricSources: [...bucket.metricSources],
    }))

  const topClusters: EventClusterSummary[] = [...clusterMap.entries()]
    .sort((a, b) => {
      if (b[1].maxCrisis !== a[1].maxCrisis) return b[1].maxCrisis - a[1].maxCrisis
      if (b[1].count !== a[1].count) return b[1].count - a[1].count
      return b[1].engagement - a[1].engagement
    })
    .slice(0, 10)
    .map(([clusterId, entry]) => ({
      clusterId,
      articleCount: entry.count,
      publishedDate: entry.rep.publishedDate,
      title: entry.rep.title,
      publisher: entry.rep.publisher,
      publisherTier: entry.rep.publisherTier,
      url: entry.rep.url,
      sentiment: entry.rep.sentiment,
      crisisLevel: entry.maxCrisis,
      topic: entry.rep.topic,
      summary: entry.rep.summary,
      engagementTotal: entry.engagement,
      readCount: entry.readCount,
    }))

  return {
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
    includeUnanalyzed,
    totals: {
      totalArticles,
      pressArticles,
      socialMentions,
      positive,
      neutral,
      negative,
      readCountTotal: totalReadCount,
      engagementTotal: totalEngagement,
      tier1Count,
      tier2Count,
      tier3Count,
      metricSources: [...allMetricSources],
      dateUncertainExcluded,
    },
    byDate,
    topClusters,
  }
}

/**
 * Zero-dependency BigQuery REST v2 implementation of `AsyncMentionRepository`.
 *
 * Exclusively uses `gaip_sl_mentions` and `gaip_sl_digests` inside the configured dataset
 * (default `marcom_social_listening`, location `asia-southeast1`) so it never collides
 * with other plugins sharing the same GCP project.
 */
export class BigQueryMentionRepository implements AsyncMentionRepository {
  readonly projectId: string
  readonly datasetId: string
  readonly location: string

  private readonly tokenProvider: AccessTokenProvider
  private readonly fetchImpl: typeof fetch
  private readonly requestTimeoutMs: number
  private ensureTablesPromise: Promise<void> | null = null

  constructor(options: BigQueryRepoOptions) {
    this.projectId = assertSafeIdentifier(options.projectId, 'projectId')
    this.datasetId = assertSafeIdentifier(options.datasetId ?? DEFAULT_BQ_DATASET, 'datasetId')
    this.location = options.location?.trim() || DEFAULT_BQ_LOCATION
    this.tokenProvider = options.tokenProvider
    this.fetchImpl = options.fetchImpl ?? fetch
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000
  }

  private get mentionsTableFqn(): string {
    return `\`${this.projectId}.${this.datasetId}.${BQ_MENTIONS_TABLE}\``
  }

  private get digestsTableFqn(): string {
    return `\`${this.projectId}.${this.datasetId}.${BQ_DIGESTS_TABLE}\``
  }

  /** Lightweight probe verifying dataset visibility and credentials. */
  async probe(): Promise<{ ok: boolean; error?: string }> {
    try {
      const url = `${BQ_API_BASE}/projects/${encodeURIComponent(this.projectId)}/datasets/${encodeURIComponent(this.datasetId)}`
      const res = await this.authorizedFetch(url, { method: 'GET' })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        return { ok: false, error: `BigQuery dataset probe failed (HTTP ${res.status}): ${body.slice(0, 200)}` }
      }
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Idempotently creates `gaip_sl_mentions` and `gaip_sl_digests` once (ignoring HTTP 409). */
  async ensureTables(): Promise<void> {
    if (!this.ensureTablesPromise) {
      this.ensureTablesPromise = this.createTablesIfMissing().catch((err) => {
        this.ensureTablesPromise = null
        throw err
      })
    }
    return this.ensureTablesPromise
  }

  private async createTablesIfMissing(): Promise<void> {
    await this.createTableIdempotent(BQ_MENTIONS_TABLE, MENTIONS_TABLE_SCHEMA)
    await this.createTableIdempotent(BQ_DIGESTS_TABLE, DIGESTS_TABLE_SCHEMA)
  }

  private async createTableIdempotent(
    tableId: string,
    schema: { fields: Array<{ name: string; type: string; mode: string }> },
  ): Promise<void> {
    const url = `${BQ_API_BASE}/projects/${encodeURIComponent(this.projectId)}/datasets/${encodeURIComponent(this.datasetId)}/tables`
    const res = await this.authorizedFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tableReference: {
          projectId: this.projectId,
          datasetId: this.datasetId,
          tableId,
        },
        schema,
      }),
    })
    if (res.status === 409 || res.ok) {
      return
    }
    const text = await res.text().catch(() => '')
    throw new Error(`BigQuery tables.insert(${tableId}) failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
  }

  private async authorizedFetch(url: string, init: RequestInit): Promise<Response> {
    const token = await this.tokenProvider.getAccessToken()
    if (!token) {
      throw new Error('GCP access token unavailable for BigQuery request')
    }
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    return this.fetchImpl(url, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs),
    })
  }

  private async runQueryRaw(
    query: string,
    queryParameters: readonly BqQueryParameter[] = [],
  ): Promise<BqQueryResponse> {
    await this.ensureTables()
    const url = `${BQ_API_BASE}/projects/${encodeURIComponent(this.projectId)}/queries`
    const res = await this.authorizedFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query,
        useLegacySql: false,
        location: this.location,
        parameterMode: 'NAMED',
        queryParameters,
      }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`BigQuery query failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
    }
    const payload = (await res.json()) as BqQueryResponse
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(`BigQuery query error: ${payload.errors.map((e) => e.message).join('; ')}`)
    }
    if (payload.jobComplete !== true) {
      throw new Error(`BigQuery job chưa xác nhận hoàn tất (${payload.jobReference?.jobId ?? 'không rõ job ID'}); giữ khóa quét để kiểm tra.`)
    }
    return payload
  }

  private async runQuery(
    query: string,
    queryParameters: readonly BqQueryParameter[] = [],
  ): Promise<Array<Record<string, unknown>>> {
    const payload = await this.runQueryRaw(query, queryParameters)
    return parseBqRows(payload)
  }

  private async mergeMentions(
    records: ReadonlyArray<{ mention: MentionRecord; updatedAt: string }>,
  ): Promise<void> {
    if (records.length === 0) return
    const rowsJson = JSON.stringify(records.map((r) => mentionToBqJson(r.mention, r.updatedAt)))
    await this.runQuery(
      `MERGE ${this.mentionsTableFqn} AS T
       USING (
         SELECT
           COALESCE(JSON_VALUE(item, '$.id'), '') AS id,
           COALESCE(JSON_VALUE(item, '$.source'), '') AS source,
           COALESCE(JSON_VALUE(item, '$.channel_type'), '') AS channel_type,
           COALESCE(JSON_VALUE(item, '$.publisher'), '') AS publisher,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.publisher_tier') AS INT64), 3) AS publisher_tier,
           COALESCE(JSON_VALUE(item, '$.url'), '') AS url,
           COALESCE(JSON_VALUE(item, '$.canonical_url'), '') AS canonical_url,
           COALESCE(JSON_VALUE(item, '$.title'), '') AS title,
           JSON_VALUE(item, '$.content') AS content,
           JSON_VALUE(item, '$.media_type') AS media_type,
           JSON_VALUE(item, '$.media_text') AS media_text,
           COALESCE(JSON_VALUE(item, '$.published_at'), '') AS published_at,
           COALESCE(JSON_VALUE(item, '$.published_date'), '') AS published_date,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.date_uncertain') AS BOOL), FALSE) AS date_uncertain,
           COALESCE(JSON_VALUE(item, '$.collected_at'), '') AS collected_at,
           COALESCE(JSON_VALUE(item, '$.updated_at'), '') AS updated_at,
           SAFE_CAST(JSON_VALUE(item, '$.read_count') AS INT64) AS read_count,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.engagement_total') AS INT64), 0) AS engagement_total,
           COALESCE(JSON_VALUE(item, '$.metric_source'), 'unavailable') AS metric_source,
           COALESCE(JSON_VALUE(item, '$.analysis_status'), 'pending') AS analysis_status,
           SAFE_CAST(JSON_VALUE(item, '$.is_relevant') AS BOOL) AS is_relevant,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.is_old_recycled') AS BOOL), FALSE) AS is_old_recycled,
           JSON_VALUE(item, '$.sentiment') AS sentiment,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.crisis_level') AS INT64), 0) AS crisis_level,
           JSON_VALUE(item, '$.topic') AS topic,
           JSON_VALUE(item, '$.event_cluster_id') AS event_cluster_id,
           JSON_VALUE(item, '$.summary') AS summary
         FROM UNNEST(JSON_EXTRACT_ARRAY(@rowsJson)) AS item
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         source = S.source,
         channel_type = S.channel_type,
         publisher = S.publisher,
         publisher_tier = S.publisher_tier,
         url = S.url,
         canonical_url = S.canonical_url,
         title = S.title,
         content = S.content,
         media_type = S.media_type,
         media_text = S.media_text,
         published_at = S.published_at,
         published_date = S.published_date,
         date_uncertain = S.date_uncertain,
         collected_at = S.collected_at,
         updated_at = S.updated_at,
         read_count = S.read_count,
         engagement_total = S.engagement_total,
         metric_source = S.metric_source,
         analysis_status = S.analysis_status,
         is_relevant = S.is_relevant,
         is_old_recycled = S.is_old_recycled,
         sentiment = S.sentiment,
         crisis_level = S.crisis_level,
         topic = S.topic,
         event_cluster_id = S.event_cluster_id,
         summary = S.summary
       WHEN NOT MATCHED THEN INSERT (
         id, source, channel_type, publisher, publisher_tier, url, canonical_url,
         title, content, media_type, media_text, published_at, published_date,
         date_uncertain, collected_at, updated_at, read_count, engagement_total,
         metric_source, analysis_status, is_relevant, is_old_recycled, sentiment,
         crisis_level, topic, event_cluster_id, summary
       ) VALUES (
         S.id, S.source, S.channel_type, S.publisher, S.publisher_tier, S.url, S.canonical_url,
         S.title, S.content, S.media_type, S.media_text, S.published_at, S.published_date,
         S.date_uncertain, S.collected_at, S.updated_at, S.read_count, S.engagement_total,
         S.metric_source, S.analysis_status, S.is_relevant, S.is_old_recycled, S.sentiment,
         S.crisis_level, S.topic, S.event_cluster_id, S.summary
       )`,
      [strParam('rowsJson', rowsJson)],
    )
  }

  private latestMentionsCte(): string {
    return `
      WITH latest_mentions AS (
        SELECT *
        FROM ${this.mentionsTableFqn}
        QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY updated_at DESC, collected_at DESC) = 1
      )
    `
  }

  async upsertMany(mentions: readonly MentionRecord[]): Promise<UpsertSummary> {
    if (mentions.length === 0) {
      return { inserted: 0, updated: 0, deduplicated: 0, pendingIds: [] }
    }

    const ids = [...new Set(mentions.map((m) => m.id))]
    const canonicalUrls = [...new Set(mentions.map((m) => m.canonicalUrl))]

    const existingRows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE id IN UNNEST(@ids) OR canonical_url IN UNNEST(@canonicalUrls)`,
      [strArrayParam('ids', ids), strArrayParam('canonicalUrls', canonicalUrls)],
    )

    const existingById = new Map<string, MentionRecord>()
    const existingByCanonical = new Map<string, MentionRecord>()
    for (const row of existingRows) {
      const rec = rowToMention(row)
      existingById.set(rec.id, rec)
      existingByCanonical.set(rec.canonicalUrl, rec)
    }

    let inserted = 0
    let updated = 0
    let deduplicated = 0
    const pendingIds: string[] = []
    const pendingSet = new Set<string>()
    const toWrite = new Map<string, MentionRecord>()
    const nowIso = new Date().toISOString()

    for (let i = 0; i < mentions.length; i += 1) {
      const m = mentions[i]
      if (!m) continue
      const existing = existingById.get(m.id) ?? existingByCanonical.get(m.canonicalUrl)

      if (existing) {
        const readCountIncreased =
          m.readCount !== null && (existing.readCount === null || m.readCount > existing.readCount)
        const mediaTextUpdated = m.mediaText.length > existing.mediaText.length
        const engagementIncreased = m.engagementTotal > existing.engagementTotal
        const changed = engagementIncreased || readCountIncreased || mediaTextUpdated

        if (changed) {
          const merged: MentionRecord = {
            ...existing,
            engagementTotal: Math.max(existing.engagementTotal, m.engagementTotal),
            readCount:
              m.readCount === null
                ? existing.readCount
                : existing.readCount === null
                  ? m.readCount
                  : Math.max(existing.readCount, m.readCount),
            metricSource: m.metricSource !== 'unavailable' ? m.metricSource : existing.metricSource,
            mediaText: mediaTextUpdated ? m.mediaText : existing.mediaText,
            collectedAt: m.collectedAt,
          }
          existingById.set(merged.id, merged)
          existingByCanonical.set(merged.canonicalUrl, merged)
          toWrite.set(merged.id, merged)
          updated += 1
        } else {
          deduplicated += 1
        }

        if (existing.analysisStatus === 'pending' && !pendingSet.has(existing.id)) {
          pendingSet.add(existing.id)
          pendingIds.push(existing.id)
        }
        continue
      }

      existingById.set(m.id, m)
      existingByCanonical.set(m.canonicalUrl, m)
      toWrite.set(m.id, m)
      inserted += 1
      if (m.analysisStatus === 'pending' && !pendingSet.has(m.id)) {
        pendingSet.add(m.id)
        pendingIds.push(m.id)
      }
    }

    await this.mergeMentions(
      [...toWrite.values()].map((mention) => ({ mention, updatedAt: nowIso })),
    )
    return { inserted, updated, deduplicated, pendingIds }
  }

  async getByIds(ids: readonly string[]): Promise<MentionRecord[]> {
    if (ids.length === 0) return []
    const rows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE id IN UNNEST(@ids)`,
      [strArrayParam('ids', [...new Set(ids)])],
    )
    return rows.map(rowToMention)
  }

  async deleteByIds(ids: readonly string[]): Promise<number> {
    const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    const payload = await this.runQueryRaw(
      `DELETE FROM ${this.mentionsTableFqn}
       WHERE id IN UNNEST(@ids)`,
      [strArrayParam('ids', cleanIds)],
    )
    if (payload.numDmlAffectedRows !== undefined) {
      return toNumber(payload.numDmlAffectedRows, 0)
    }
    return cleanIds.length
  }

  async updateMediaText(id: string, mediaText: string, contentIfEmpty?: string): Promise<boolean> {
    const existingList = await this.getByIds([id])
    const existing = existingList[0]
    if (!existing) return false

    const nextContent =
      existing.content.trim().length < 40 &&
      contentIfEmpty &&
      contentIfEmpty.length > existing.content.length
        ? contentIfEmpty
        : existing.content

    const updated: MentionRecord = {
      ...existing,
      mediaText,
      content: nextContent,
    }
    const nowIso = new Date().toISOString()
    await this.mergeMentions([{ mention: updated, updatedAt: nowIso }])
    return true
  }

  async saveAnalysis(
    items: readonly AnalysisUpdate[],
  ): Promise<{ updated: number; highCrisisIds: string[] }> {
    if (items.length === 0) return { updated: 0, highCrisisIds: [] }

    const existingList = await this.getByIds(items.map((i) => i.id))
    const byId = new Map(existingList.map((m) => [m.id, m]))
    const toWrite = new Map<string, MentionRecord>()
    const highCrisisIds: string[] = []
    const nowIso = new Date().toISOString()

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      if (!item) continue
      const existing = byId.get(item.id)
      if (!existing) continue

      const next: MentionRecord = {
        ...existing,
        analysisStatus: 'analyzed',
        isRelevant: item.isRelevant,
        isOldRecycled: item.isOldRecycled,
        sentiment: item.sentiment,
        crisisLevel: item.crisisLevel,
        topic: item.topic,
        eventClusterId: item.eventClusterId ?? existing.eventClusterId,
        summary: item.summary,
      }
      toWrite.set(next.id, next)
      if (item.isRelevant && !item.isOldRecycled && item.crisisLevel >= 2) {
        highCrisisIds.push(item.id)
      }
    }

    await this.mergeMentions(
      [...toWrite.values()].map((mention) => ({ mention, updatedAt: nowIso })),
    )
    return { updated: toWrite.size, highCrisisIds }
  }

  async query(filter: MentionQueryFilter): Promise<MentionQueryResult> {
    const conditions: string[] = []
    const params: BqQueryParameter[] = []

    if (filter.dateFrom) {
      conditions.push('published_date >= @dateFrom')
      params.push(strParam('dateFrom', filter.dateFrom))
    }
    if (filter.dateTo) {
      conditions.push('published_date <= @dateTo')
      params.push(strParam('dateTo', filter.dateTo))
    }
    if (filter.channelType) {
      conditions.push('channel_type = @channelType')
      params.push(strParam('channelType', filter.channelType))
    }
    if (filter.sentiment) {
      conditions.push('sentiment = @sentiment')
      params.push(strParam('sentiment', filter.sentiment))
    }
    if (filter.minCrisisLevel !== undefined) {
      conditions.push('crisis_level >= @minCrisisLevel')
      params.push(intParam('minCrisisLevel', filter.minCrisisLevel))
    }
    if (filter.onlyRelevant === true) {
      conditions.push('is_relevant = TRUE')
    }
    if (filter.excludeOldRecycled === true) {
      conditions.push('is_old_recycled = FALSE')
    }
    if (filter.analysisStatus) {
      conditions.push('analysis_status = @analysisStatus')
      params.push(strParam('analysisStatus', filter.analysisStatus))
    }
    if (filter.topic) {
      conditions.push("STRPOS(LOWER(COALESCE(topic, '')), LOWER(@topic)) > 0")
      params.push(strParam('topic', filter.topic))
    }

    if (filter.search && filter.search.trim().length > 0) {
      const tokens = filter.search
        .trim()
        .normalize('NFC')
        .split(/\s+/)
        .map((t) => t.replace(/["'*^()[\]{}:]/g, '').trim())
        .filter(Boolean)

      if (tokens.length === 0) {
        return {
          items: [],
          stats: {
            totalMatched: 0,
            positive: 0,
            neutral: 0,
            negative: 0,
            pending: 0,
            maxCrisisLevel: 0,
          },
        }
      }

      const searchableExpr =
        "LOWER(CONCAT(title, ' | ', COALESCE(content, ''), ' | ', COALESCE(media_text, ''), ' | ', publisher, ' | ', COALESCE(topic, ''), ' | ', COALESCE(summary, '')))"

      if (tokens.length <= 2) {
        const escapedPhrase = tokens
          .map((t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('\\s+')
        const pattern = `(?:^|[^\\p{L}\\p{N}])${escapedPhrase}(?:$|[^\\p{L}\\p{N}])`
        conditions.push(`REGEXP_CONTAINS(${searchableExpr}, @searchPhrasePattern)`)
        params.push(strParam('searchPhrasePattern', pattern))
      } else {
        tokens.forEach((token, idx) => {
          const paramName = `searchToken${idx}`
          conditions.push(`STRPOS(${searchableExpr}, LOWER(@${paramName})) > 0`)
          params.push(strParam(paramName, token))
        })
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const limit = Math.max(1, Math.min(5000, filter.limit ?? 50))

    const statsRows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT
         COUNT(*) AS total_matched,
         COUNTIF(sentiment = 'positive') AS positive,
         COUNTIF(sentiment = 'neutral') AS neutral,
         COUNTIF(sentiment = 'negative') AS negative,
         COUNTIF(analysis_status = 'pending') AS pending,
         COALESCE(MAX(crisis_level), 0) AS max_crisis_level
       FROM latest_mentions
       ${whereClause}`,
      params,
    )

    const itemRows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       ${whereClause}
       ORDER BY crisis_level DESC, published_at DESC
       LIMIT @limit`,
      [...params, intParam('limit', limit)],
    )

    const statsRow = statsRows[0] ?? {}
    return {
      items: itemRows.map(rowToMention),
      stats: {
        totalMatched: toNumber(statsRow.total_matched, 0),
        positive: toNumber(statsRow.positive, 0),
        neutral: toNumber(statsRow.neutral, 0),
        negative: toNumber(statsRow.negative, 0),
        pending: toNumber(statsRow.pending, 0),
        maxCrisisLevel: Math.max(0, Math.min(3, toNumber(statsRow.max_crisis_level, 0))) as CrisisLevel,
      },
    }
  }

  async dailyPressReport(options: DailyPressReportOptions): Promise<DailyPressReport> {
    const includeUnanalyzed = options.includeUnanalyzed === true
    const conditions: string[] = [
      'published_date >= @dateFrom',
      'published_date <= @dateTo',
      'is_old_recycled = FALSE',
    ]
    const params: BqQueryParameter[] = [
      strParam('dateFrom', options.dateFrom),
      strParam('dateTo', options.dateTo),
    ]

    if (includeUnanalyzed) {
      conditions.push("(is_relevant = TRUE OR analysis_status = 'pending')")
    } else {
      conditions.push('is_relevant = TRUE')
    }

    if (options.channelType === 'press' || options.channelType === 'social') {
      conditions.push('channel_type = @channelType')
      params.push(strParam('channelType', options.channelType))
    }

    const rows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE ${conditions.join(' AND ')}
       ORDER BY crisis_level DESC, publisher_tier ASC, engagement_total DESC, published_at DESC`,
      params,
    )

    return buildDailyPressReportFromMentions(rows.map(rowToMention), options)
  }

  async countByPublishedWindow(fromIso: string, toIso: string): Promise<number> {
    const rows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT COUNT(*) AS cnt
       FROM latest_mentions
       WHERE published_at >= @fromIso AND published_at <= @toIso`,
      [strParam('fromIso', fromIso), strParam('toIso', toIso)],
    )
    return toNumber(rows[0]?.cnt, 0)
  }

  async healthSignals(
    fromIso: string,
    toIso: string,
    separateIds: readonly string[],
  ): Promise<HealthSignalGroup[]> {
    // Aggregated in SQL so the response stays small: this client reads a single result page.
    const payload = await this.runQueryRaw(
      `${this.latestMentionsCte()}
       SELECT
         IF(id IN UNNEST(@separateIds), id, NULL) AS separate_id,
         sentiment,
         crisis_level,
         COUNT(*) AS cnt
       FROM latest_mentions
       WHERE published_at >= @fromIso AND published_at <= @toIso
       GROUP BY separate_id, sentiment, crisis_level`,
      [
        strArrayParam('separateIds', separateIds),
        strParam('fromIso', fromIso),
        strParam('toIso', toIso),
      ],
    )
    if (payload.jobComplete === false) {
      throw new Error('BigQuery chưa trả xong số liệu điểm sức khỏe thương hiệu.')
    }
    return parseBqRows(payload).map((row) => ({
      id: toNullableString(row.separate_id),
      sentiment: toNullableString(row.sentiment) as Sentiment | null,
      crisisLevel: Math.max(0, Math.min(3, toNumber(row.crisis_level, 0))) as CrisisLevel,
      count: toNumber(row.cnt, 0),
    }))
  }

  async findRecentForClustering(
    windowStartIso: string,
    limit = 200,
  ): Promise<RecentClusterCandidate[]> {
    const rows = await this.runQuery(
      `${this.latestMentionsCte()}
       SELECT id, title, published_at, event_cluster_id, summary, content
       FROM latest_mentions
       WHERE published_at >= @windowStartIso
       ORDER BY published_at DESC
       LIMIT @limit`,
      [strParam('windowStartIso', windowStartIso), intParam('limit', limit)],
    )
    return rows.map((r) => ({
      id: toStringOrEmpty(r.id),
      title: toStringOrEmpty(r.title),
      publishedAt: toStringOrEmpty(r.published_at),
      eventClusterId: toNullableString(r.event_cluster_id),
      summary: toNullableString(r.summary),
      content: toNullableString(r.content),
    }))
  }

  /** Persists a leadership press digest into `gaip_sl_digests` via DML MERGE. */
  async saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord> {
    await this.runQuery(
      `MERGE ${this.digestsTableFqn} AS T
       USING (
         SELECT
           @id AS id,
           @title AS title,
           @dateFrom AS date_from,
           @dateTo AS date_to,
           @generatedAt AS generated_at,
           @totalArticles AS total_articles,
           @markdown AS markdown,
           NULLIF(@html, '') AS html,
           @reportMetaJson AS report_meta_json
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         title = S.title,
         date_from = S.date_from,
         date_to = S.date_to,
         generated_at = S.generated_at,
         total_articles = S.total_articles,
         markdown = S.markdown,
         html = S.html,
         report_meta_json = S.report_meta_json
       WHEN NOT MATCHED THEN INSERT (
         id, title, date_from, date_to, generated_at, total_articles, markdown, html, report_meta_json
       ) VALUES (
         S.id, S.title, S.date_from, S.date_to, S.generated_at, S.total_articles, S.markdown, S.html, S.report_meta_json
       )`,
      [
        strParam('id', digest.id),
        strParam('title', digest.title),
        strParam('dateFrom', digest.dateFrom),
        strParam('dateTo', digest.dateTo),
        strParam('generatedAt', digest.generatedAt),
        intParam('totalArticles', digest.totalArticles),
        strParam('markdown', digest.markdown),
        strParam('html', digest.html ?? ''),
        strParam('reportMetaJson', JSON.stringify(digest.reportMeta ?? {})),
      ],
    )
    return digest
  }

  /** Lists stored digests from `gaip_sl_digests` ordered newest first. */
  async listDigests(limit = 50): Promise<PressDigestRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit))
    const rows = await this.runQuery(
      `WITH latest_digests AS (
         SELECT *
         FROM ${this.digestsTableFqn}
         QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY generated_at DESC) = 1
       )
       SELECT *
       FROM latest_digests
       ORDER BY generated_at DESC
       LIMIT @limit`,
      [intParam('limit', safeLimit)],
    )

    return rows.map((row) => {
      let reportMeta: Record<string, unknown> = {}
      const rawMeta = toNullableString(row.report_meta_json)
      if (rawMeta) {
        try {
          const parsed = JSON.parse(rawMeta) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            reportMeta = parsed as Record<string, unknown>
          }
        } catch {
          reportMeta = {}
        }
      }
      const html = toNullableString(row.html)
      return {
        id: toStringOrEmpty(row.id),
        title: toStringOrEmpty(row.title),
        dateFrom: toStringOrEmpty(row.date_from),
        dateTo: toStringOrEmpty(row.date_to),
        generatedAt: toStringOrEmpty(row.generated_at),
        totalArticles: toNumber(row.total_articles, 0),
        markdown: toStringOrEmpty(row.markdown),
        ...(html !== null ? { html } : {}),
        reportMeta,
      }
    })
  }

  close(): void {
    // Stateless REST client; nothing to release.
  }
}
