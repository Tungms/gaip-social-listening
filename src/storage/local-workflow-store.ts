import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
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
import type { SqliteMentionRepository } from './sqlite-repo.ts'
import type { WatchlistStore } from './watchlist-domain.ts'

export interface LocalWorkflowStoreOptions {
  repo?: SqliteMentionRepository
  db?: DatabaseSync
  watchlists: WatchlistStore
}

/**
 * Local implementation of `WorkflowStateStore` backed by SQLite tables (`cases`,
 * `overrides`, `digests`, `alert_reads`) alongside the existing `WatchlistStore`.
 */
export class LocalWorkflowStore implements WorkflowStateStore {
  private readonly db: DatabaseSync
  private readonly watchlists: WatchlistStore

  constructor(options: LocalWorkflowStoreOptions) {
    const db = options.db ?? options.repo?.getDatabase()
    if (!db) {
      throw new Error('LocalWorkflowStore requires either `repo` or `db`')
    }
    this.db = db
    this.watchlists = options.watchlists
    this.ensureSchema()
  }

  private ensureSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
      CREATE INDEX IF NOT EXISTS idx_cases_severity ON cases(severity);
      CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at);

      CREATE TABLE IF NOT EXISTS overrides (
        mention_id TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_overrides_updated_at ON overrides(updated_at);

      CREATE TABLE IF NOT EXISTS digests (
        id TEXT PRIMARY KEY,
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_digests_generated_at ON digests(generated_at);

      CREATE TABLE IF NOT EXISTS alert_reads (
        alert_id TEXT PRIMARY KEY,
        read_at TEXT NOT NULL
      );
    `)
  }

  // --- Cases ---

  listCases(filter?: CaseListFilter): IncidentCase[] {
    const conditions: string[] = []
    const params: SQLInputValue[] = []

    if (filter?.status) {
      conditions.push('status = ?')
      params.push(filter.status)
    }
    if (filter?.minSeverity !== undefined) {
      conditions.push('severity >= ?')
      params.push(filter.minSeverity)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = this.db
      .prepare(`SELECT payload_json FROM cases ${whereClause} ORDER BY updated_at DESC`)
      .all(...params) as Array<{ payload_json: string }>

    const results: IncidentCase[] = []
    for (const row of rows) {
      try {
        const parsed = incidentCaseSchema.safeParse(JSON.parse(row.payload_json))
        if (parsed.success) results.push(parsed.data)
      } catch {
        // Skip malformed legacy payload safely.
      }
    }
    return results
  }

  getCase(id: string): IncidentCase | undefined {
    const row = this.db
      .prepare('SELECT payload_json FROM cases WHERE id = ?')
      .get(id) as { payload_json: string } | undefined
    if (!row) return undefined
    try {
      const parsed = incidentCaseSchema.safeParse(JSON.parse(row.payload_json))
      return parsed.success ? parsed.data : undefined
    } catch {
      return undefined
    }
  }

  async upsertCase(record: IncidentCase): Promise<IncidentCase> {
    const parsed = incidentCaseSchema.parse(record)
    this.db
      .prepare(`
        INSERT INTO cases (id, status, severity, updated_at, payload_json)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          severity = excluded.severity,
          updated_at = excluded.updated_at,
          payload_json = excluded.payload_json
      `)
      .run(parsed.id, parsed.status, parsed.severity, parsed.updatedAt, JSON.stringify(parsed))
    return parsed
  }

  async deleteCase(id: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM cases WHERE id = ?').run(id)
    return Number(res.changes) > 0
  }

  // --- Overrides ---

  getOverride(mentionId: string): LabelOverride | undefined {
    const row = this.db
      .prepare('SELECT payload_json FROM overrides WHERE mention_id = ?')
      .get(mentionId) as { payload_json: string } | undefined
    if (!row) return undefined
    try {
      const parsed = labelOverrideSchema.safeParse(JSON.parse(row.payload_json))
      return parsed.success ? parsed.data : undefined
    } catch {
      return undefined
    }
  }

  listOverrides(mentionIds?: readonly string[]): LabelOverride[] {
    let rows: Array<{ payload_json: string }>
    if (mentionIds && mentionIds.length > 0) {
      const uniqueIds = [...new Set(mentionIds)]
      const placeholders = uniqueIds.map(() => '?').join(', ')
      rows = this.db
        .prepare(
          `SELECT payload_json FROM overrides WHERE mention_id IN (${placeholders}) ORDER BY updated_at DESC`,
        )
        .all(...uniqueIds) as Array<{ payload_json: string }>
    } else {
      rows = this.db
        .prepare('SELECT payload_json FROM overrides ORDER BY updated_at DESC')
        .all() as Array<{ payload_json: string }>
    }

    const results: LabelOverride[] = []
    for (const row of rows) {
      try {
        const parsed = labelOverrideSchema.safeParse(JSON.parse(row.payload_json))
        if (parsed.success) results.push(parsed.data)
      } catch {
        // Skip malformed payload safely.
      }
    }
    return results
  }

  async upsertOverride(override: LabelOverride): Promise<LabelOverride> {
    const parsed = labelOverrideSchema.parse(override)
    this.db
      .prepare(`
        INSERT INTO overrides (mention_id, updated_at, payload_json)
        VALUES (?, ?, ?)
        ON CONFLICT(mention_id) DO UPDATE SET
          updated_at = excluded.updated_at,
          payload_json = excluded.payload_json
      `)
      .run(parsed.mentionId, parsed.updatedAt, JSON.stringify(parsed))
    return parsed
  }

  async deleteOverrides(mentionIds: readonly string[]): Promise<number> {
    const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    const placeholders = cleanIds.map(() => '?').join(', ')
    const res = this.db
      .prepare(`DELETE FROM overrides WHERE mention_id IN (${placeholders})`)
      .run(...cleanIds)
    return Number(res.changes ?? 0)
  }

  // --- Digests ---

  listDigests(limit = 50): PressDigestRecord[] {
    const safeLimit = Math.max(1, Math.min(200, limit))
    const rows = this.db
      .prepare('SELECT payload_json FROM digests ORDER BY generated_at DESC LIMIT ?')
      .all(safeLimit) as Array<{ payload_json: string }>

    const results: PressDigestRecord[] = []
    for (const row of rows) {
      try {
        const parsed = pressDigestRecordSchema.safeParse(JSON.parse(row.payload_json))
        if (parsed.success) results.push(parsed.data)
      } catch {
        // Skip malformed payload safely.
      }
    }
    return results
  }

  async saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord> {
    const parsed = pressDigestRecordSchema.parse(digest)
    this.db
      .prepare(`
        INSERT INTO digests (id, date_from, date_to, generated_at, payload_json)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          date_from = excluded.date_from,
          date_to = excluded.date_to,
          generated_at = excluded.generated_at,
          payload_json = excluded.payload_json
      `)
      .run(
        parsed.id,
        parsed.dateFrom,
        parsed.dateTo,
        parsed.generatedAt,
        JSON.stringify(parsed),
      )
    return parsed
  }

  // --- Watchlists (delegated to WatchlistStore) ---

  listWatchlists(): WatchlistRecord[] {
    return this.watchlists.listWatchlists()
  }

  getWatchlist(id: string): WatchlistRecord | undefined {
    return this.watchlists.getWatchlist(id)
  }

  async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
    const parsed = watchlistRecordSchema.parse(record)
    return this.watchlists.upsertWatchlist(parsed)
  }

  async deleteWatchlist(id: string): Promise<boolean> {
    return this.watchlists.deleteWatchlist(id)
  }

  // --- Alerts (delegated to WatchlistStore + durable read_at in SQLite) ---

  private getReadMap(): Map<string, string> {
    const rows = this.db
      .prepare('SELECT alert_id, read_at FROM alert_reads')
      .all() as Array<{ alert_id: string; read_at: string }>
    return new Map(rows.map((r) => [r.alert_id, r.read_at]))
  }

  private mergeReadState(alert: AlertHistoryRecord, readMap: Map<string, string>): AlertHistoryRecord {
    const readAt = alert.readAt ?? readMap.get(alert.alertId)
    return readAt ? { ...alert, readAt } : alert
  }

  listAlerts(): AlertHistoryRecord[] {
    const readMap = this.getReadMap()
    return this.watchlists.listAlerts().map((a) => this.mergeReadState(a, readMap))
  }

  listUnreadAlerts(): AlertHistoryRecord[] {
    return this.listAlerts().filter((a) => !a.readAt)
  }

  findAlertByDedupKey(dedupKey: string): AlertHistoryRecord | undefined {
    const found = this.watchlists.findAlertByDedupKey(dedupKey)
    if (!found) return undefined
    return this.mergeReadState(found, this.getReadMap())
  }

  async recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord> {
    const parsed = alertHistoryRecordSchema.parse(alert)
    const saved = await this.watchlists.recordAlert(parsed)
    if (parsed.readAt) {
      this.db
        .prepare(`
          INSERT INTO alert_reads (alert_id, read_at)
          VALUES (?, ?)
          ON CONFLICT(alert_id) DO UPDATE SET read_at = excluded.read_at
        `)
        .run(parsed.alertId, parsed.readAt)
      return { ...saved, readAt: parsed.readAt }
    }
    return saved
  }

  async markAlertRead(alertId: string): Promise<boolean> {
    const exists = this.watchlists.listAlerts().some((a) => a.alertId === alertId)
    if (!exists) return false
    const nowIso = new Date().toISOString()
    this.db
      .prepare(`
        INSERT INTO alert_reads (alert_id, read_at)
        VALUES (?, ?)
        ON CONFLICT(alert_id) DO NOTHING
      `)
      .run(alertId, nowIso)
    return true
  }

  close(): void {
    // SQLite DB and WatchlistStore lifecycles are owned by the caller / hybrid-factory.
  }
}
