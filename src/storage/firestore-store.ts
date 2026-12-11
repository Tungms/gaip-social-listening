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
import type { AccessTokenProvider } from './gcp-auth.ts'

const FIRESTORE_API_BASE = 'https://firestore.googleapis.com/v1'

export const FIRESTORE_COLLECTIONS = {
  cases: 'gaip_sl_cases',
  overrides: 'gaip_sl_overrides',
  watchlists: 'gaip_sl_watchlists',
  alerts: 'gaip_sl_alerts',
  digests: 'gaip_sl_digests',
} as const

export type FirestoreCollectionName =
  (typeof FIRESTORE_COLLECTIONS)[keyof typeof FIRESTORE_COLLECTIONS]

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }

export interface FirestoreDocument {
  name?: string
  fields?: Record<string, FirestoreValue>
  createTime?: string
  updateTime?: string
}

interface FirestoreListResponse {
  documents?: FirestoreDocument[]
  nextPageToken?: string
}

export interface FirestoreWorkflowStoreOptions {
  projectId: string
  databaseId?: string
  tokenProvider: AccessTokenProvider
  fetchImpl?: typeof fetch
  requestTimeoutMs?: number
}

/** Encodes a plain JS value into a Firestore REST v1 `Value` object. */
export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null }
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { nullValue: null }
    }
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) }
    }
    return { doubleValue: value }
  }
  if (typeof value === 'string') {
    return { stringValue: value }
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((item) => encodeFirestoreValue(item)),
      },
    }
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue
      fields[k] = encodeFirestoreValue(v)
    }
    return { mapValue: { fields } }
  }
  return { stringValue: String(value) }
}

/** Decodes a Firestore REST v1 `Value` object back into a plain JS value. */
export function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value || typeof value !== 'object') return null
  if ('nullValue' in value) return null
  if ('booleanValue' in value) return Boolean(value.booleanValue)
  if ('integerValue' in value) {
    const n = Number(value.integerValue)
    return Number.isFinite(n) ? n : 0
  }
  if ('doubleValue' in value) return Number(value.doubleValue)
  if ('stringValue' in value) return String(value.stringValue)
  if ('timestampValue' in value) return String(value.timestampValue)
  if ('arrayValue' in value) {
    const items = value.arrayValue?.values ?? []
    return items.map((item) => decodeFirestoreValue(item))
  }
  if ('mapValue' in value) {
    return decodeFirestoreFields(value.mapValue?.fields)
  }
  return null
}

/** Encodes a plain record into Firestore REST v1 document `fields`. */
export function encodeFirestoreFields(
  record: Record<string, unknown>,
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {}
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue
    fields[key] = encodeFirestoreValue(value)
  }
  return fields
}

/** Decodes Firestore REST v1 document `fields` into a plain JS object. */
export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!fields) return out
  for (const [key, value] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(value)
  }
  return out
}

/**
 * Zero-dependency Firestore REST v1 implementation of `WorkflowStateStore`.
 *
 * Exclusively operates on `gaip_sl_*` collections (`gaip_sl_cases`, `gaip_sl_overrides`,
 * `gaip_sl_watchlists`, `gaip_sl_alerts`, `gaip_sl_digests`).
 */
export class FirestoreWorkflowStore implements WorkflowStateStore {
  readonly projectId: string
  readonly databaseId: string

  private readonly tokenProvider: AccessTokenProvider
  private readonly fetchImpl: typeof fetch
  private readonly requestTimeoutMs: number

  constructor(options: FirestoreWorkflowStoreOptions) {
    this.projectId = options.projectId.trim()
    this.databaseId = options.databaseId?.trim() || '(default)'
    this.tokenProvider = options.tokenProvider
    this.fetchImpl = options.fetchImpl ?? fetch
    this.requestTimeoutMs = options.requestTimeoutMs ?? 10_000
  }

  private get documentsBaseUrl(): string {
    return `${FIRESTORE_API_BASE}/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.databaseId)}/documents`
  }

  private docUrl(collection: FirestoreCollectionName, docId: string): string {
    return `${this.documentsBaseUrl}/${collection}/${encodeURIComponent(docId)}`
  }

  private collectionUrl(collection: FirestoreCollectionName): string {
    return `${this.documentsBaseUrl}/${collection}`
  }

  /** Lightweight probe verifying Firestore REST v1 reachability and IAM permissions. */
  async probe(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.authorizedFetch(
        `${this.collectionUrl(FIRESTORE_COLLECTIONS.watchlists)}?pageSize=1`,
        { method: 'GET' },
      )
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        return {
          ok: false,
          error: `Firestore probe failed (HTTP ${res.status}): ${text.slice(0, 200)}`,
        }
      }
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  private async authorizedFetch(url: string, init: RequestInit): Promise<Response> {
    const token = await this.tokenProvider.getAccessToken()
    if (!token) {
      throw new Error('GCP access token unavailable for Firestore request')
    }
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    return this.fetchImpl(url, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs),
    })
  }

  private async getDocument(
    collection: FirestoreCollectionName,
    docId: string,
  ): Promise<Record<string, unknown> | undefined> {
    const res = await this.authorizedFetch(this.docUrl(collection, docId), { method: 'GET' })
    if (res.status === 404) return undefined
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Firestore GET ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
    }
    const doc = (await res.json()) as FirestoreDocument
    return decodeFirestoreFields(doc.fields)
  }

  private async putDocument(
    collection: FirestoreCollectionName,
    docId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    const res = await this.authorizedFetch(this.docUrl(collection, docId), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Firestore PATCH ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
    }
  }

  private async deleteDocument(
    collection: FirestoreCollectionName,
    docId: string,
  ): Promise<boolean> {
    const existing = await this.getDocument(collection, docId)
    if (!existing) return false
    const res = await this.authorizedFetch(this.docUrl(collection, docId), { method: 'DELETE' })
    if (res.status === 404) return false
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Firestore DELETE ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
    }
    return true
  }

  private async listCollection(
    collection: FirestoreCollectionName,
    maxPages = 20,
  ): Promise<Array<Record<string, unknown>>> {
    const results: Array<Record<string, unknown>> = []
    let pageToken: string | undefined

    for (let page = 0; page < maxPages; page += 1) {
      const query = new URLSearchParams({ pageSize: '200' })
      if (pageToken) query.set('pageToken', pageToken)
      const res = await this.authorizedFetch(`${this.collectionUrl(collection)}?${query.toString()}`, {
        method: 'GET',
      })
      if (res.status === 404) break
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`Firestore LIST ${collection} failed (HTTP ${res.status}): ${text.slice(0, 300)}`)
      }
      const payload = (await res.json()) as FirestoreListResponse
      for (const doc of payload.documents ?? []) {
        results.push(decodeFirestoreFields(doc.fields))
      }
      if (!payload.nextPageToken) break
      pageToken = payload.nextPageToken
    }

    return results
  }

  // --- Cases ---

  async listCases(filter?: CaseListFilter): Promise<IncidentCase[]> {
    const docs = await this.listCollection(FIRESTORE_COLLECTIONS.cases)
    const cases: IncidentCase[] = []
    for (const raw of docs) {
      const parsed = incidentCaseSchema.safeParse(raw)
      if (!parsed.success) continue
      const c = parsed.data
      if (filter?.status && c.status !== filter.status) continue
      if (filter?.minSeverity !== undefined && c.severity < filter.minSeverity) continue
      cases.push(c)
    }
    return cases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async getCase(id: string): Promise<IncidentCase | undefined> {
    const raw = await this.getDocument(FIRESTORE_COLLECTIONS.cases, id)
    if (!raw) return undefined
    const parsed = incidentCaseSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  }

  async upsertCase(record: IncidentCase): Promise<IncidentCase> {
    const parsed = incidentCaseSchema.parse(record)
    await this.putDocument(
      FIRESTORE_COLLECTIONS.cases,
      parsed.id,
      parsed as unknown as Record<string, unknown>,
    )
    return parsed
  }

  async deleteCase(id: string): Promise<boolean> {
    return this.deleteDocument(FIRESTORE_COLLECTIONS.cases, id)
  }

  // --- Overrides ---

  async getOverride(mentionId: string): Promise<LabelOverride | undefined> {
    const raw = await this.getDocument(FIRESTORE_COLLECTIONS.overrides, mentionId)
    if (!raw) return undefined
    const parsed = labelOverrideSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  }

  async listOverrides(mentionIds?: readonly string[]): Promise<LabelOverride[]> {
    const docs = await this.listCollection(FIRESTORE_COLLECTIONS.overrides)
    const idFilter = mentionIds && mentionIds.length > 0 ? new Set(mentionIds) : null
    const overrides: LabelOverride[] = []
    for (const raw of docs) {
      const parsed = labelOverrideSchema.safeParse(raw)
      if (!parsed.success) continue
      if (idFilter && !idFilter.has(parsed.data.mentionId)) continue
      overrides.push(parsed.data)
    }
    return overrides.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async upsertOverride(override: LabelOverride): Promise<LabelOverride> {
    const parsed = labelOverrideSchema.parse(override)
    await this.putDocument(
      FIRESTORE_COLLECTIONS.overrides,
      parsed.mentionId,
      parsed as unknown as Record<string, unknown>,
    )
    return parsed
  }

  async deleteOverrides(mentionIds: readonly string[]): Promise<number> {
    const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    let deleted = 0
    for (const id of cleanIds) {
      if (await this.deleteDocument(FIRESTORE_COLLECTIONS.overrides, id)) {
        deleted += 1
      }
    }
    return deleted
  }

  // --- Digests ---

  async listDigests(limit = 50): Promise<PressDigestRecord[]> {
    const docs = await this.listCollection(FIRESTORE_COLLECTIONS.digests)
    const digests: PressDigestRecord[] = []
    for (const raw of docs) {
      const parsed = pressDigestRecordSchema.safeParse(raw)
      if (parsed.success) digests.push(parsed.data)
    }
    return digests
      .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))
      .slice(0, Math.max(1, limit))
  }

  async saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord> {
    const parsed = pressDigestRecordSchema.parse(digest)
    await this.putDocument(
      FIRESTORE_COLLECTIONS.digests,
      parsed.id,
      parsed as unknown as Record<string, unknown>,
    )
    return parsed
  }

  // --- Watchlists ---

  async listWatchlists(): Promise<WatchlistRecord[]> {
    const docs = await this.listCollection(FIRESTORE_COLLECTIONS.watchlists)
    const items: WatchlistRecord[] = []
    for (const raw of docs) {
      const parsed = watchlistRecordSchema.safeParse(raw)
      if (parsed.success) items.push(parsed.data)
    }
    return items
  }

  async getWatchlist(id: string): Promise<WatchlistRecord | undefined> {
    const raw = await this.getDocument(FIRESTORE_COLLECTIONS.watchlists, id)
    if (!raw) return undefined
    const parsed = watchlistRecordSchema.safeParse(raw)
    return parsed.success ? parsed.data : undefined
  }

  async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
    const parsed = watchlistRecordSchema.parse(record)
    await this.putDocument(
      FIRESTORE_COLLECTIONS.watchlists,
      parsed.id,
      parsed as unknown as Record<string, unknown>,
    )
    return parsed
  }

  async deleteWatchlist(id: string): Promise<boolean> {
    return this.deleteDocument(FIRESTORE_COLLECTIONS.watchlists, id)
  }

  // --- Alerts ---

  async listAlerts(): Promise<AlertHistoryRecord[]> {
    const docs = await this.listCollection(FIRESTORE_COLLECTIONS.alerts)
    const alerts: AlertHistoryRecord[] = []
    for (const raw of docs) {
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
    await this.putDocument(
      FIRESTORE_COLLECTIONS.alerts,
      parsed.alertId,
      parsed as unknown as Record<string, unknown>,
    )
    return parsed
  }

  async markAlertRead(alertId: string): Promise<boolean> {
    const raw = await this.getDocument(FIRESTORE_COLLECTIONS.alerts, alertId)
    if (!raw) return false
    const parsed = alertHistoryRecordSchema.safeParse(raw)
    if (!parsed.success) return false
    const updated: AlertHistoryRecord = {
      ...parsed.data,
      readAt: parsed.data.readAt ?? new Date().toISOString(),
    }
    await this.putDocument(
      FIRESTORE_COLLECTIONS.alerts,
      alertId,
      updated as unknown as Record<string, unknown>,
    )
    return true
  }

  close(): void {
    // Stateless REST client; nothing to release.
  }
}
