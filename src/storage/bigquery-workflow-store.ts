import {
  alertHistoryRecordSchema,
  incidentCaseSchema,
  labelOverrideSchema,
  pressDigestRecordSchema,
  watchlistRecordSchema,
  type AlertHistoryRecord,
  type CaseListFilter,
  type IncidentCase,
  type LabelOverride,
  type PressDigestRecord,
  type WatchlistRecord,
  type WorkflowStateStore,
} from '../types.ts'
import {
  BQ_DIGESTS_TABLE,
  DEFAULT_BQ_DATASET,
  DEFAULT_BQ_LOCATION,
  DIGESTS_TABLE_SCHEMA,
} from './bigquery-repo.ts'
import type { AccessTokenProvider } from './gcp-auth.ts'

const BQ_API_BASE = 'https://bigquery.googleapis.com/bigquery/v2'
const SAFE_BQ_IDENT_RE = /^[A-Za-z0-9_-]+$/
const DEFAULT_CASES_CACHE_TTL_MS = 15_000

export const BQ_WORKFLOW_TABLES = {
  cases: 'gaip_sl_cases',
  overrides: 'gaip_sl_overrides',
  watchlists: 'gaip_sl_watchlists',
  alerts: 'gaip_sl_alerts',
  digests: BQ_DIGESTS_TABLE,
} as const

export type BigQueryWorkflowTableName =
  (typeof BQ_WORKFLOW_TABLES)[keyof typeof BQ_WORKFLOW_TABLES]

export interface BigQueryWorkflowStoreOptions {
  projectId: string
  datasetId?: string
  location?: string
  tokenProvider: AccessTokenProvider
  fetchImpl?: typeof fetch
  requestTimeoutMs?: number
  casesCacheTtlMs?: number
  now?: () => number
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
  errors?: Array<{ message?: string; reason?: string }>
}

const ID_PAYLOAD_TABLE_SCHEMA = {
  fields: [
    { name: 'id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'payload_json', type: 'STRING', mode: 'NULLABLE' },
    { name: 'updated_at', type: 'TIMESTAMP', mode: 'NULLABLE' },
  ],
}

const OVERRIDES_TABLE_SCHEMA = {
  fields: [
    { name: 'mention_id', type: 'STRING', mode: 'REQUIRED' },
    { name: 'payload_json', type: 'STRING', mode: 'NULLABLE' },
    { name: 'updated_at', type: 'TIMESTAMP', mode: 'NULLABLE' },
  ],
}

function assertSafeIdentifier(value: string, label: string): string {
  const trimmed = value.trim()
  if (!SAFE_BQ_IDENT_RE.test(trimmed)) {
    throw new Error(`Invalid BigQuery ${label}: "${value}"`)
  }
  return trimmed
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

function parseJsonPayload(raw: unknown): unknown {
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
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

/**
 * Zero-dependency BigQuery REST v2 implementation of `WorkflowStateStore`.
 *
 * Used as a Cloud Run durable fallback when BigQuery is available but Cloud Firestore API
 * is disabled or unprovisioned. Exclusively operates on `gaip_sl_*` tables inside the
 * configured dataset (`marcom_social_listening`) using DML `MERGE`/`DELETE` with `NAMED`
 * parameters and shares `gaip_sl_digests` with `BigQueryMentionRepository`.
 */
export class BigQueryWorkflowStore implements WorkflowStateStore {
  readonly projectId: string
  readonly datasetId: string
  readonly location: string

  private readonly tokenProvider: AccessTokenProvider
  private readonly fetchImpl: typeof fetch
  private readonly requestTimeoutMs: number
  private readonly casesCacheTtlMs: number
  private readonly now: () => number
  private ensureTablesPromise: Promise<void> | null = null
  private casesListCache: { items: Map<string, IncidentCase>; expiresAt: number } | null = null
  private readonly caseByIdCache = new Map<string, { value: IncidentCase; expiresAt: number }>()

  constructor(options: BigQueryWorkflowStoreOptions) {
    this.projectId = assertSafeIdentifier(options.projectId, 'projectId')
    this.datasetId = assertSafeIdentifier(options.datasetId ?? DEFAULT_BQ_DATASET, 'datasetId')
    this.location = options.location?.trim() || DEFAULT_BQ_LOCATION
    this.tokenProvider = options.tokenProvider
    this.fetchImpl = options.fetchImpl ?? fetch
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000
    this.casesCacheTtlMs = Math.max(0, options.casesCacheTtlMs ?? DEFAULT_CASES_CACHE_TTL_MS)
    this.now = options.now ?? (() => Date.now())
  }

  private tableFqn(table: BigQueryWorkflowTableName): string {
    return `\`${this.projectId}.${this.datasetId}.${table}\``
  }

  /** Idempotently creates all `gaip_sl_*` workflow tables once (guarded by a shared promise mutex). */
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
    await this.createTableIdempotent(BQ_WORKFLOW_TABLES.cases, ID_PAYLOAD_TABLE_SCHEMA)
    await this.createTableIdempotent(BQ_WORKFLOW_TABLES.overrides, OVERRIDES_TABLE_SCHEMA)
    await this.createTableIdempotent(BQ_WORKFLOW_TABLES.watchlists, ID_PAYLOAD_TABLE_SCHEMA)
    await this.createTableIdempotent(BQ_WORKFLOW_TABLES.alerts, ID_PAYLOAD_TABLE_SCHEMA)
    await this.createTableIdempotent(BQ_WORKFLOW_TABLES.digests, DIGESTS_TABLE_SCHEMA)
  }

  private async createTableIdempotent(
    tableId: BigQueryWorkflowTableName,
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
    throw new Error(
      `BigQuery tables.insert(${tableId}) failed (HTTP ${res.status}): ${text.slice(0, 300)}`,
    )
  }

  private async authorizedFetch(url: string, init: RequestInit): Promise<Response> {
    const token = await this.tokenProvider.getAccessToken()
    if (!token) {
      throw new Error('GCP access token unavailable for BigQuery workflow request')
    }
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    return this.fetchImpl(url, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs),
    })
  }

  private async runQuery(
    query: string,
    queryParameters: readonly BqQueryParameter[] = [],
  ): Promise<Array<Record<string, unknown>>> {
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
      throw new Error(`BigQuery workflow query failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
    }
    const payload = (await res.json()) as BqQueryResponse
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(
        `BigQuery workflow query error: ${payload.errors.map((e) => e.message).join('; ')}`,
      )
    }
    if (payload.jobComplete !== true) {
      throw new Error(`BigQuery job chưa xác nhận hoàn tất (${payload.jobReference?.jobId ?? 'không rõ job ID'}); giữ khóa quét để kiểm tra.`)
    }
    return parseBqRows(payload)
  }

  private async mergeById(
    table: 'gaip_sl_cases' | 'gaip_sl_watchlists' | 'gaip_sl_alerts',
    id: string,
    payloadJson: string,
  ): Promise<void> {
    await this.runQuery(
      `MERGE ${this.tableFqn(table)} AS T
       USING (
         SELECT @id AS id, @payloadJson AS payload_json, CURRENT_TIMESTAMP() AS updated_at
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         payload_json = S.payload_json,
         updated_at = S.updated_at
       WHEN NOT MATCHED THEN INSERT (id, payload_json, updated_at)
       VALUES (S.id, S.payload_json, S.updated_at)`,
      [strParam('id', id), strParam('payloadJson', payloadJson)],
    )
  }

  private async selectPayloadById(
    table: 'gaip_sl_cases' | 'gaip_sl_watchlists' | 'gaip_sl_alerts',
    id: string,
  ): Promise<unknown> {
    const rows = await this.runQuery(
      `SELECT payload_json
       FROM ${this.tableFqn(table)}
       WHERE id = @id
       LIMIT 1`,
      [strParam('id', id)],
    )
    return parseJsonPayload(rows[0]?.payload_json)
  }

  private async deleteById(
    table: 'gaip_sl_cases' | 'gaip_sl_watchlists' | 'gaip_sl_alerts',
    id: string,
  ): Promise<boolean> {
    const existing = await this.selectPayloadById(table, id)
    if (existing === undefined) return false
    await this.runQuery(
      `DELETE FROM ${this.tableFqn(table)}
       WHERE id = @id`,
      [strParam('id', id)],
    )
    return true
  }

  // --- Cases ---

  private filterAndSortCases(
    items: Iterable<IncidentCase>,
    filter?: CaseListFilter,
  ): IncidentCase[] {
    const out: IncidentCase[] = []
    for (const c of items) {
      if (filter?.status && c.status !== filter.status) continue
      if (filter?.minSeverity !== undefined && c.severity < filter.minSeverity) continue
      out.push(c)
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async listCases(filter?: CaseListFilter): Promise<IncidentCase[]> {
    const now = this.now()
    if (this.casesCacheTtlMs > 0 && this.casesListCache && now < this.casesListCache.expiresAt) {
      return this.filterAndSortCases(this.casesListCache.items.values(), filter)
    }

    const rows = await this.runQuery(
      `SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.cases)}
       ORDER BY updated_at DESC`,
    )
    const items = new Map<string, IncidentCase>()
    for (const row of rows) {
      const raw = parseJsonPayload(row.payload_json)
      const parsed = incidentCaseSchema.safeParse(raw)
      if (!parsed.success) continue
      items.set(parsed.data.id, parsed.data)
    }
    if (this.casesCacheTtlMs > 0) {
      const expiresAt = this.now() + this.casesCacheTtlMs
      this.casesListCache = { items, expiresAt }
      this.caseByIdCache.clear()
      for (const [id, c] of items.entries()) {
        this.caseByIdCache.set(id, { value: c, expiresAt })
      }
    }
    return this.filterAndSortCases(items.values(), filter)
  }

  async getCase(id: string): Promise<IncidentCase | undefined> {
    if (this.casesCacheTtlMs > 0) {
      const now = this.now()
      if (this.casesListCache && now < this.casesListCache.expiresAt) {
        return this.casesListCache.items.get(id)
      }
      const cached = this.caseByIdCache.get(id)
      if (cached) {
        if (now < cached.expiresAt) return cached.value
        this.caseByIdCache.delete(id)
      }
    }

    const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.cases, id)
    if (raw === undefined) return undefined
    const parsed = incidentCaseSchema.safeParse(raw)
    if (!parsed.success) return undefined
    if (this.casesCacheTtlMs > 0) {
      this.caseByIdCache.set(id, {
        value: parsed.data,
        expiresAt: this.now() + this.casesCacheTtlMs,
      })
    }
    return parsed.data
  }

  async upsertCase(record: IncidentCase): Promise<IncidentCase> {
    const parsed = incidentCaseSchema.parse(record)
    await this.mergeById(BQ_WORKFLOW_TABLES.cases, parsed.id, JSON.stringify(parsed))
    if (this.casesCacheTtlMs > 0) {
      const now = this.now()
      const expiresAt = now + this.casesCacheTtlMs
      this.caseByIdCache.set(parsed.id, { value: parsed, expiresAt })
      if (this.casesListCache && now < this.casesListCache.expiresAt) {
        this.casesListCache.items.set(parsed.id, parsed)
        this.casesListCache.expiresAt = expiresAt
      }
    }
    return parsed
  }

  async deleteCase(id: string): Promise<boolean> {
    const deleted = await this.deleteById(BQ_WORKFLOW_TABLES.cases, id)
    this.caseByIdCache.delete(id)
    if (this.casesListCache) {
      this.casesListCache.items.delete(id)
    }
    return deleted
  }

  // --- Overrides ---

  async getOverride(mentionId: string): Promise<LabelOverride | undefined> {
    const rows = await this.runQuery(
      `SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
       WHERE mention_id = @mentionId
       LIMIT 1`,
      [strParam('mentionId', mentionId)],
    )
    const raw = parseJsonPayload(rows[0]?.payload_json)
    if (raw === undefined) return undefined
    const parsed = labelOverrideSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  }

  async listOverrides(mentionIds?: readonly string[]): Promise<LabelOverride[]> {
    const hasFilter = mentionIds !== undefined && mentionIds.length > 0
    const rows = hasFilter
      ? await this.runQuery(
          `SELECT payload_json
           FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
           WHERE mention_id IN UNNEST(@mentionIds)
           ORDER BY updated_at DESC`,
          [strArrayParam('mentionIds', [...new Set(mentionIds)])],
        )
      : await this.runQuery(
          `SELECT payload_json
           FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
           ORDER BY updated_at DESC`,
        )

    const overrides: LabelOverride[] = []
    for (const row of rows) {
      const raw = parseJsonPayload(row.payload_json)
      const parsed = labelOverrideSchema.safeParse(raw)
      if (parsed.success) overrides.push(parsed.data)
    }
    return overrides.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async upsertOverride(override: LabelOverride): Promise<LabelOverride> {
    const parsed = labelOverrideSchema.parse(override)
    await this.runQuery(
      `MERGE ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)} AS T
       USING (
         SELECT @mentionId AS mention_id, @payloadJson AS payload_json, CURRENT_TIMESTAMP() AS updated_at
       ) AS S
       ON T.mention_id = S.mention_id
       WHEN MATCHED THEN UPDATE SET
         payload_json = S.payload_json,
         updated_at = S.updated_at
       WHEN NOT MATCHED THEN INSERT (mention_id, payload_json, updated_at)
       VALUES (S.mention_id, S.payload_json, S.updated_at)`,
      [strParam('mentionId', parsed.mentionId), strParam('payloadJson', JSON.stringify(parsed))],
    )
    return parsed
  }

  async deleteOverrides(mentionIds: readonly string[]): Promise<number> {
    const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    await this.runQuery(
      `DELETE FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
       WHERE mention_id IN UNNEST(@mentionIds)`,
      [strArrayParam('mentionIds', cleanIds)],
    )
    return cleanIds.length
  }

  // --- Digests (shared `gaip_sl_digests` table with BigQueryMentionRepository) ---

  async listDigests(limit = 50): Promise<PressDigestRecord[]> {
    const safeLimit = Math.max(1, Math.min(200, limit))
    const rows = await this.runQuery(
      `WITH latest_digests AS (
         SELECT *
         FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.digests)}
         QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY generated_at DESC) = 1
       )
       SELECT *
       FROM latest_digests
       ORDER BY generated_at DESC
       LIMIT @limit`,
      [intParam('limit', safeLimit)],
    )

    const digests: PressDigestRecord[] = []
    for (const row of rows) {
      let reportMeta: Record<string, unknown> = {}
      const rawMeta = toNullableString(row.report_meta_json)
      if (rawMeta) {
        try {
          const parsedMeta = JSON.parse(rawMeta) as unknown
          if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
            reportMeta = parsedMeta as Record<string, unknown>
          }
        } catch {
          reportMeta = {}
        }
      }
      const html = toNullableString(row.html)
      const candidate: PressDigestRecord = {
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
      const parsed = pressDigestRecordSchema.safeParse(candidate)
      if (parsed.success) digests.push(parsed.data)
    }
    return digests
  }

  async saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord> {
    const parsed = pressDigestRecordSchema.parse(digest)
    await this.runQuery(
      `MERGE ${this.tableFqn(BQ_WORKFLOW_TABLES.digests)} AS T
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
        strParam('id', parsed.id),
        strParam('title', parsed.title),
        strParam('dateFrom', parsed.dateFrom),
        strParam('dateTo', parsed.dateTo),
        strParam('generatedAt', parsed.generatedAt),
        intParam('totalArticles', parsed.totalArticles),
        strParam('markdown', parsed.markdown),
        strParam('html', parsed.html ?? ''),
        strParam('reportMetaJson', JSON.stringify(parsed.reportMeta ?? {})),
      ],
    )
    return parsed
  }

  // --- Watchlists ---

  async listWatchlists(): Promise<WatchlistRecord[]> {
    const rows = await this.runQuery(
      `SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.watchlists)}
       ORDER BY updated_at DESC`,
    )
    const items: WatchlistRecord[] = []
    for (const row of rows) {
      const raw = parseJsonPayload(row.payload_json)
      const parsed = watchlistRecordSchema.safeParse(raw)
      if (parsed.success) items.push(parsed.data)
    }
    return items
  }

  async getWatchlist(id: string): Promise<WatchlistRecord | undefined> {
    const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.watchlists, id)
    if (raw === undefined) return undefined
    const parsed = watchlistRecordSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  }

  async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
    const parsed = watchlistRecordSchema.parse(record)
    await this.mergeById(BQ_WORKFLOW_TABLES.watchlists, parsed.id, JSON.stringify(parsed))
    return parsed
  }

  async deleteWatchlist(id: string): Promise<boolean> {
    return this.deleteById(BQ_WORKFLOW_TABLES.watchlists, id)
  }

  // --- Alerts ---

  async listAlerts(): Promise<AlertHistoryRecord[]> {
    const rows = await this.runQuery(
      `SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.alerts)}
       ORDER BY updated_at DESC`,
    )
    const alerts: AlertHistoryRecord[] = []
    for (const row of rows) {
      const raw = parseJsonPayload(row.payload_json)
      const parsed = alertHistoryRecordSchema.safeParse(raw)
      if (parsed.success) alerts.push(parsed.data)
    }
    return alerts.sort((a, b) => b.sentAt.localeCompare(a.sentAt))
  }

  async listUnreadAlerts(): Promise<AlertHistoryRecord[]> {
    const all = await this.listAlerts()
    return all.filter((a) => !a.readAt)
  }

  async findAlertByDedupKey(dedupKey: string): Promise<AlertHistoryRecord | undefined> {
    const all = await this.listAlerts()
    return all.find((a) => a.dedupKey === dedupKey)
  }

  async recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord> {
    const parsed = alertHistoryRecordSchema.parse(alert)
    await this.mergeById(BQ_WORKFLOW_TABLES.alerts, parsed.alertId, JSON.stringify(parsed))
    return parsed
  }

  async markAlertRead(alertId: string): Promise<boolean> {
    const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.alerts, alertId)
    if (raw === undefined) return false
    const parsed = alertHistoryRecordSchema.safeParse(raw)
    if (!parsed.success) return false
    const updated: AlertHistoryRecord = {
      ...parsed.data,
      readAt: parsed.data.readAt ?? new Date().toISOString(),
    }
    await this.mergeById(BQ_WORKFLOW_TABLES.alerts, alertId, JSON.stringify(updated))
    return true
  }

  close(): void {
    this.casesListCache = null
    this.caseByIdCache.clear()
  }
}
