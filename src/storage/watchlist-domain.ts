import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type { AlertHistoryRecord, MentionSource, WatchlistRecord } from '../types.ts'

const mentionSourceSchema = z.enum(['rss_news', 'apify', 'smcc', 'socialheat'])

const watchlistSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
  excludeKeywords: z.array(z.string()),
  sources: z.array(mentionSourceSchema),
  enabled: z.boolean(),
  crisisNegativeRatio: z.number().min(0).max(1),
  crisisSpikeMultiplier: z.number().min(1),
})

const alertHistorySchema = z.object({
  alertId: z.string().min(1),
  clusterId: z.string().min(1),
  level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  title: z.string().min(1),
  summary: z.string(),
  sentAt: z.string().min(1),
  channel: z.enum(['in_app', 'webhook', 'in_app+webhook']),
  dedupKey: z.string().min(1),
  mentionIds: z.array(z.string()),
})

export const SUN_GROUP_WATCHLIST: WatchlistRecord = {
  id: 'sun-group',
  name: 'Sun Group (Tập đoàn) — Thương hiệu, Dự án & Dư luận',
  keywords: [
    'Sun Group',
    'Sun World',
    'Sun Property',
    'Sun Hospitality',
    'Sun PhuQuoc Airways',
    'Sungroup',
    'Sun Premier Village',
  ],
  excludeKeywords: ['tuyển dụng', 'bán vé máy bay giá rẻ', 'combo giá sốc', 'rao vặt'],
  sources: ['rss_news', 'apify'] as MentionSource[],
  enabled: true,
  crisisNegativeRatio: 0.3,
  crisisSpikeMultiplier: 2.5,
}

export const DEFAULT_WATCHLISTS: readonly WatchlistRecord[] = [
  SUN_GROUP_WATCHLIST,
  {
    id: 'phu-quoc',
    name: 'Phú Quốc — Du lịch, Hạ tầng & Dư luận',
    keywords: ['Phú Quốc', 'Sun Group Phú Quốc', 'du lịch Phú Quốc', 'hạ tầng Phú Quốc'],
    excludeKeywords: ['tuyển dụng', 'bán vé máy bay giá rẻ', 'combo giá sốc', 'rao vặt'],
    sources: ['rss_news', 'apify'] as MentionSource[],
    enabled: true,
    crisisNegativeRatio: 0.35,
    crisisSpikeMultiplier: 2.5,
  },
  {
    id: 'apec-phu-quoc',
    name: 'APEC 2027 Phú Quốc — Chuẩn bị & Sự kiện',
    keywords: ['APEC Phú Quốc', 'APEC 2027', 'APEC Kiên Giang', 'hạ tầng APEC'],
    excludeKeywords: ['tuyển dụng', 'rao vặt'],
    sources: ['rss_news', 'apify'] as MentionSource[],
    enabled: true,
    crisisNegativeRatio: 0.25,
    crisisSpikeMultiplier: 2.0,
  },
]

export interface WatchlistSeedTarget {
  listWatchlists(): Promise<WatchlistRecord[]> | WatchlistRecord[]
  getWatchlist(id: string): Promise<WatchlistRecord | undefined> | WatchlistRecord | undefined
  upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord>
}

/**
 * Idempotently seeds default watchlists on both fresh and existing persisted stores:
 * - On an empty store: inserts all `DEFAULT_WATCHLISTS` (`sun-group`, `phu-quoc`, `apec-phu-quoc`).
 * - On an existing populated store: inserts `sun-group` only if missing so existing user
 *   edits to `phu-quoc`, `apec-phu-quoc`, or custom watchlists are never overwritten.
 */
export async function ensureDefaultWatchlists(store: WatchlistSeedTarget): Promise<string[]> {
  const existing = await store.listWatchlists()
  const added: string[] = []
  if (existing.length === 0) {
    for (const w of DEFAULT_WATCHLISTS) {
      await store.upsertWatchlist(structuredClone(w))
      added.push(w.id)
    }
    return added
  }

  const existingIds = new Set(existing.map((w) => w.id))
  if (!existingIds.has(SUN_GROUP_WATCHLIST.id)) {
    await store.upsertWatchlist(structuredClone(SUN_GROUP_WATCHLIST))
    added.push(SUN_GROUP_WATCHLIST.id)
  }
  return added
}

export interface WatchlistStore {
  listWatchlists(): WatchlistRecord[]
  getWatchlist(id: string): WatchlistRecord | undefined
  upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord>
  deleteWatchlist(id: string): Promise<boolean>
  listAlerts(): AlertHistoryRecord[]
  findAlertByDedupKey(dedupKey: string): AlertHistoryRecord | undefined
  recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord>
  close(): Promise<void> | void
}

export class MemoryWatchlistStore implements WatchlistStore {
  private readonly watchlists = new Map<string, WatchlistRecord>()
  private readonly alerts = new Map<string, AlertHistoryRecord>()

  constructor(seedDefaults = true) {
    if (seedDefaults) {
      for (const w of DEFAULT_WATCHLISTS) {
        this.watchlists.set(w.id, structuredClone(w))
      }
    }
  }

  listWatchlists(): WatchlistRecord[] {
    return [...this.watchlists.values()]
  }

  getWatchlist(id: string): WatchlistRecord | undefined {
    return this.watchlists.get(id)
  }

  async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
    const parsed = watchlistSchema.parse(record) as WatchlistRecord
    this.watchlists.set(parsed.id, parsed)
    return parsed
  }

  async deleteWatchlist(id: string): Promise<boolean> {
    return this.watchlists.delete(id)
  }

  listAlerts(): AlertHistoryRecord[] {
    return [...this.alerts.values()].sort((a, b) => b.sentAt.localeCompare(a.sentAt))
  }

  findAlertByDedupKey(dedupKey: string): AlertHistoryRecord | undefined {
    for (const alert of this.alerts.values()) {
      if (alert.dedupKey === dedupKey) return alert
    }
    return undefined
  }

  async recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord> {
    const parsed = alertHistorySchema.parse(alert) as AlertHistoryRecord
    this.alerts.set(parsed.alertId, parsed)
    return parsed
  }

  close(): void {
    // Nothing to release for in-memory store.
  }
}

export async function openWatchlistStore(ctx: Context): Promise<WatchlistStore> {
  const storageDomain = ctx.get('storageDomain')
  if (!storageDomain) {
    return new MemoryWatchlistStore(true)
  }

  const { defineDomain, domainTable } = await import('@deepseek-ai/dsh-storage-domain')
  const domainSpec = defineDomain({
    name: 'social_listening',
    version: 1,
    tables: {
      watchlists: domainTable(watchlistSchema),
      alert_history: domainTable(alertHistorySchema),
    },
  })

  const domain = await storageDomain.open(domainSpec)
  const watchlistsTable = domain.table('watchlists')
  const alertsTable = domain.table('alert_history')

  const store: WatchlistStore = {
    listWatchlists(): WatchlistRecord[] {
      return [...watchlistsTable.entries()].map(([, value]) => value as WatchlistRecord)
    },
    getWatchlist(id: string): WatchlistRecord | undefined {
      return watchlistsTable.get(id) as WatchlistRecord | undefined
    },
    async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
      const parsed = watchlistSchema.parse(record) as WatchlistRecord
      await watchlistsTable.put(parsed.id, parsed)
      return parsed
    },
    async deleteWatchlist(id: string): Promise<boolean> {
      return await watchlistsTable.delete(id)
    },
    listAlerts(): AlertHistoryRecord[] {
      return [...alertsTable.entries()]
        .map(([, value]) => value as AlertHistoryRecord)
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    },
    findAlertByDedupKey(dedupKey: string): AlertHistoryRecord | undefined {
      for (const [, value] of alertsTable.entries()) {
        const alert = value as AlertHistoryRecord
        if (alert.dedupKey === dedupKey) return alert
      }
      return undefined
    },
    async recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord> {
      const parsed = alertHistorySchema.parse(alert) as AlertHistoryRecord
      await alertsTable.put(parsed.alertId, parsed)
      return parsed
    },
    close(): Promise<void> {
      return domain.close()
    },
  }

  await ensureDefaultWatchlists(store)
  return store
}
