import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import {
  backupBundleSchema,
  type BackupBundle,
  type CrisisLevel,
  type LabelOverride,
  type MentionRecord,
  type MentionWithOverride,
  type PluginConfig,
  type StorageBackendStatus,
  type WorkflowStateStore,
} from '../types.ts'
import {
  BigQueryMentionRepository,
  DEFAULT_BQ_DATASET,
  DEFAULT_BQ_LOCATION,
  buildDailyPressReportFromMentions,
} from './bigquery-repo.ts'
import { BigQueryWorkflowStore } from './bigquery-workflow-store.ts'
import { FirestoreWorkflowStore } from './firestore-store.ts'
import {
  AccessTokenProvider,
  resolveGcpProjectId,
  type AccessTokenProviderOptions,
} from './gcp-auth.ts'
import { LocalWorkflowStore } from './local-workflow-store.ts'
import type {
  AnalysisUpdate,
  AsyncMentionRepository,
  DailyPressReport,
  DailyPressReportOptions,
  MentionQueryFilter,
  MentionQueryStats,
  MentionRepository,
  RecentClusterCandidate,
  UpsertSummary,
} from './repository.ts'
import { SqliteMentionRepository } from './sqlite-repo.ts'
import { MemoryWatchlistStore, type WatchlistStore } from './watchlist-domain.ts'

export interface StorageLogger {
  info?(message: string, ...args: unknown[]): void
  warn?(message: string, ...args: unknown[]): void
  error?(message: string, ...args: unknown[]): void
}

export interface CreateHybridStorageOptions {
  ctx?: Context
  config: PluginConfig
  watchlists?: WatchlistStore
  logger?: StorageLogger
  fetchImpl?: typeof fetch
  /** Optional pre-configured token provider (primarily for testing). */
  tokenProvider?: AccessTokenProvider
  /** Optional token provider options when creating the default provider. */
  tokenProviderOptions?: AccessTokenProviderOptions
  /** Optional env map override for project/token discovery. */
  env?: Readonly<Record<string, string | undefined>>
  /** Optional explicit SQLite DB path override (defaults to `config.dataDir/mentions.db` or `dshPath`). */
  dbPath?: string
  /** Optional pre-opened SQLite repository (primarily for testing). */
  sqliteRepo?: SqliteMentionRepository
}

export interface EffectiveMentionsResult {
  items: MentionWithOverride[]
  stats: MentionQueryStats
}

export interface ExportBackupOptions {
  dateFrom?: string
  dateTo?: string
  mentionLimit?: number
  digestLimit?: number
}

export interface ImportBackupSummary {
  watchlists: { restored: number; skipped: number }
  cases: { restored: number; skipped: number }
  overrides: { restored: number; skipped: number }
  mentions: { inserted: number; updated: number; deduplicated: number }
  digests: { restored: number; skipped: number }
  totalRestored: number
  totalSkipped: number
}

export interface HybridStorageBundle {
  mentions: AsyncMentionRepository
  workflow: WorkflowStateStore
  status: StorageBackendStatus
  applyOverride: typeof applyOverride
  deleteMentions(ids: readonly string[]): Promise<number>
  getEffectiveMentions(filter?: MentionQueryFilter): Promise<EffectiveMentionsResult>
  getEffectiveDailyPressReport(options: DailyPressReportOptions): Promise<DailyPressReport>
  exportBackup(options?: ExportBackupOptions): Promise<BackupBundle>
  importBackup(rawBundle: unknown): Promise<ImportBackupSummary>
  close(): Promise<void>
}

/**
 * Merges a Human-in-the-loop `LabelOverride` onto a `MentionRecord` without mutating
 * the input. Used consistently across Dashboard views, KPI computation, and `dailyPressReport`.
 */
export function applyOverride(
  mention: MentionRecord,
  override?: LabelOverride | null,
): MentionWithOverride {
  if (!override) {
    return { ...mention }
  }

  const nextIsRelevant = override.isRelevant !== undefined ? override.isRelevant : mention.isRelevant
  const nextIsOldRecycled =
    override.isOldRecycled !== undefined ? override.isOldRecycled : mention.isOldRecycled
  const nextSentiment = override.sentiment !== undefined ? override.sentiment : mention.sentiment
  const nextCrisisLevel =
    override.crisisLevel !== undefined ? override.crisisLevel : mention.crisisLevel
  const nextTopic = override.topic !== undefined ? override.topic : mention.topic
  const nextSummary = override.summary !== undefined ? override.summary : mention.summary

  const hasLabelDecision =
    override.isRelevant !== undefined ||
    override.sentiment !== undefined ||
    override.crisisLevel !== undefined
  const nextAnalysisStatus =
    mention.analysisStatus === 'pending' && hasLabelDecision ? 'analyzed' : mention.analysisStatus

  return {
    ...mention,
    analysisStatus: nextAnalysisStatus,
    isRelevant: nextIsRelevant,
    isOldRecycled: nextIsOldRecycled,
    sentiment: nextSentiment,
    crisisLevel: nextCrisisLevel,
    topic: nextTopic,
    summary: nextSummary,
    ...(override.socialCareTag !== undefined ? { socialCareTag: override.socialCareTag } : {}),
    ...(override.handledStatus !== undefined ? { handledStatus: override.handledStatus } : {}),
    userOverridden: override.userOverridden,
    ...(override.note !== undefined ? { overrideNote: override.note } : {}),
    overrideUpdatedAt: override.updatedAt,
  }
}

/** Wraps a synchronous `MentionRepository` in an always-async `AsyncMentionRepository` adapter. */
export function wrapSyncMentionRepository(repo: MentionRepository): AsyncMentionRepository {
  return {
    async upsertMany(mentions: readonly MentionRecord[]): Promise<UpsertSummary> {
      return repo.upsertMany(mentions)
    },
    async getByIds(ids: readonly string[]): Promise<MentionRecord[]> {
      return repo.getByIds(ids)
    },
    ...(repo.deleteByIds
      ? {
          async deleteByIds(ids: readonly string[]): Promise<number> {
            return repo.deleteByIds!(ids)
          },
        }
      : {}),
    async updateMediaText(id: string, mediaText: string, contentIfEmpty?: string): Promise<boolean> {
      return repo.updateMediaText(id, mediaText, contentIfEmpty)
    },
    async saveAnalysis(
      items: readonly AnalysisUpdate[],
    ): Promise<{ updated: number; highCrisisIds: string[] }> {
      return repo.saveAnalysis(items)
    },
    async query(filter: MentionQueryFilter) {
      return repo.query(filter)
    },
    async dailyPressReport(options: DailyPressReportOptions): Promise<DailyPressReport> {
      return repo.dailyPressReport(options)
    },
    async countByPublishedWindow(fromIso: string, toIso: string): Promise<number> {
      return repo.countByPublishedWindow(fromIso, toIso)
    },
    async healthSignals(fromIso: string, toIso: string, separateIds: readonly string[]) {
      return repo.healthSignals(fromIso, toIso, separateIds)
    },
    async findRecentForClustering(
      windowStartIso: string,
      limit?: number,
    ): Promise<RecentClusterCandidate[]> {
      return repo.findRecentForClustering(windowStartIso, limit)
    },
    async close(): Promise<void> {
      repo.close()
    },
  }
}

function resolveDefaultDbPath(config: PluginConfig, explicitDbPath?: string): string {
  if (explicitDbPath) return explicitDbPath
  if (config.dataDir && config.dataDir.trim().length > 0) {
    return join(config.dataDir.trim(), 'mentions.db')
  }
  return dshPath('data', 'gaip-social-listening', 'mentions.db')
}

function matchesEffectiveFilter(m: MentionWithOverride, filter: MentionQueryFilter): boolean {
  if (filter.dateFrom && m.publishedDate < filter.dateFrom) return false
  if (filter.dateTo && m.publishedDate > filter.dateTo) return false
  if (filter.channelType && m.channelType !== filter.channelType) return false
  if (filter.sentiment && m.sentiment !== filter.sentiment) return false
  if (filter.minCrisisLevel !== undefined && m.crisisLevel < filter.minCrisisLevel) return false
  if (filter.onlyRelevant === true && m.isRelevant !== true) return false
  if (filter.excludeOldRecycled === true && m.isOldRecycled) return false
  if (filter.analysisStatus && m.analysisStatus !== filter.analysisStatus) return false
  if (filter.topic) {
    const needle = filter.topic.trim().normalize('NFC').toLowerCase()
    const hay = (m.topic ?? '').normalize('NFC').toLowerCase()
    if (!hay.includes(needle)) return false
  }
  return true
}

function computeStats(items: readonly MentionWithOverride[]): MentionQueryStats {
  let positive = 0
  let neutral = 0
  let negative = 0
  let pending = 0
  let maxCrisis: CrisisLevel = 0

  for (const m of items) {
    if (m.sentiment === 'positive') positive += 1
    else if (m.sentiment === 'neutral') neutral += 1
    else if (m.sentiment === 'negative') negative += 1
    if (m.analysisStatus === 'pending') pending += 1
    if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel
  }

  return {
    totalMatched: items.length,
    positive,
    neutral,
    negative,
    pending,
    maxCrisisLevel: maxCrisis,
  }
}

/**
 * Creates the hybrid durable storage layer with 3-tier resolution:
 * - Tier 1 (`storageMode !== 'local'`, BigQuery OK + Firestore OK) -> `mode: 'gcp'`,
 *   `mentionsBackend: 'bigquery'`, `workflowBackend: 'firestore'`.
 * - Tier 2 (`storageMode !== 'local'`, BigQuery OK + Firestore failed) -> `mode: 'gcp'`,
 *   `mentionsBackend: 'bigquery'`, `workflowBackend: 'bigquery'` using `BigQueryWorkflowStore`.
 * - Tier 3 (`storageMode === 'local'`, no ADC token/project, or BigQuery failed) -> `mode: 'local'`,
 *   `mentionsBackend: 'sqlite'`, `workflowBackend: 'local'` without crashing startup.
 */
export async function createHybridStorage(
  options: CreateHybridStorageOptions,
): Promise<HybridStorageBundle> {
  const { config, logger } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const env = options.env ?? process.env
  const requestedMode = config.storageMode ?? 'auto'

  let mentions: AsyncMentionRepository | undefined
  let workflow: WorkflowStateStore | undefined
  let status: StorageBackendStatus | undefined
  let ownedSqliteRepo: SqliteMentionRepository | undefined
  let ownedWatchlists: WatchlistStore | undefined

  const initLocal = (fallbackReason?: string): void => {
    const sqliteRepo =
      options.sqliteRepo ?? new SqliteMentionRepository(resolveDefaultDbPath(config, options.dbPath))
    if (!options.sqliteRepo) {
      ownedSqliteRepo = sqliteRepo
    }
    const watchlists = options.watchlists ?? new MemoryWatchlistStore(true)
    if (!options.watchlists) {
      ownedWatchlists = watchlists
    }
    mentions = wrapSyncMentionRepository(sqliteRepo)
    workflow = new LocalWorkflowStore({ repo: sqliteRepo, watchlists })
    status = {
      mode: 'local',
      mentionsBackend: 'sqlite',
      workflowBackend: 'local',
      ...(fallbackReason ? { fallbackReason } : {}),
    }
  }

  if (requestedMode === 'local') {
    initLocal()
  } else {
    let fallbackReason: string | undefined
    try {
      const tokenProvider =
        options.tokenProvider ??
        new AccessTokenProvider({
          fetchImpl,
          env,
          ...options.tokenProviderOptions,
        })

      const [token, projectId] = await Promise.all([
        tokenProvider.getAccessToken(),
        resolveGcpProjectId(config.gcpProjectId, { fetchImpl, env }),
      ])

      if (!token) {
        fallbackReason = 'GCP ADC access token unavailable'
      } else if (!projectId) {
        fallbackReason = 'GCP project ID not configured or discoverable'
      } else {
        const datasetId = config.gcpBigQueryDataset?.trim() || DEFAULT_BQ_DATASET
        const location = config.gcpLocation?.trim() || DEFAULT_BQ_LOCATION

        const bqRepo = new BigQueryMentionRepository({
          projectId,
          datasetId,
          location,
          tokenProvider,
          fetchImpl,
        })
        const firestoreStore = new FirestoreWorkflowStore({
          projectId,
          tokenProvider,
          fetchImpl,
        })

        const [bqProbe, fsProbe] = await Promise.all([bqRepo.probe(), firestoreStore.probe()])
        if (!bqProbe.ok) {
          fallbackReason = bqProbe.error ?? 'BigQuery probe failed'
        } else if (fsProbe.ok) {
          await bqRepo.ensureTables()
          mentions = bqRepo
          workflow = firestoreStore
          status = {
            mode: 'gcp',
            mentionsBackend: 'bigquery',
            workflowBackend: 'firestore',
            gcpProjectId: projectId,
            bigQueryDataset: datasetId,
          }
          logger?.info?.(
            `[gaip-social-listening] Cloud storage active: BigQuery (${projectId}.${datasetId}) + Firestore`,
          )
        } else {
          const bqWorkflow = new BigQueryWorkflowStore({
            projectId,
            datasetId,
            location,
            tokenProvider,
            fetchImpl,
          })
          await Promise.all([bqRepo.ensureTables(), bqWorkflow.ensureTables()])
          const fsReason = fsProbe.error ?? 'Firestore probe failed'
          const bqFallbackReason = `Firestore unavailable (${fsReason}); using BigQuery workflow store`
          mentions = bqRepo
          workflow = bqWorkflow
          status = {
            mode: 'gcp',
            mentionsBackend: 'bigquery',
            workflowBackend: 'bigquery',
            gcpProjectId: projectId,
            bigQueryDataset: datasetId,
            fallbackReason: bqFallbackReason,
          }
          logger?.warn?.(
            `[gaip-social-listening] Cloud storage active (BigQuery-only workflow): ${bqFallbackReason}`,
          )
        }
      }
    } catch (error) {
      fallbackReason = error instanceof Error ? error.message : String(error)
    }

    if (!mentions || !workflow || !status) {
      logger?.warn?.(
        `[gaip-social-listening] Falling back to local storage: ${fallbackReason ?? 'unknown reason'}`,
      )
      initLocal(fallbackReason ?? 'GCP storage initialization failed')
    }
  }

  const activeMentions = mentions!
  const activeWorkflow = workflow!
  const activeStatus = status!

  async function deleteMentions(ids: readonly string[]): Promise<number> {
    const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    if (!activeMentions.deleteByIds) {
      throw new Error('Backend lưu trữ hiện tại không hỗ trợ xóa bài viết.')
    }
    const deletedCount = await activeMentions.deleteByIds(cleanIds)
    if (activeWorkflow.deleteOverrides) {
      await activeWorkflow.deleteOverrides(cleanIds)
    }
    return deletedCount
  }

  async function getEffectiveMentions(
    filter: MentionQueryFilter = {},
  ): Promise<EffectiveMentionsResult> {
    const limit = Math.max(1, Math.min(5000, filter.limit ?? 50))
    const fetchLimit = Math.max(2000, limit)
    const [baseResult, overrides] = await Promise.all([
      activeMentions.query({
        dateFrom: filter.dateFrom,
        dateTo: filter.dateTo,
        channelType: filter.channelType,
        search: filter.search,
        limit: fetchLimit,
      }),
      activeWorkflow.listOverrides(),
    ])

    const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]))
    const mergedAll = baseResult.items
      .map((m) => applyOverride(m, overrideMap.get(m.id)))
      .filter((m) => matchesEffectiveFilter(m, filter))
      .sort((a, b) => {
        if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
        return b.publishedAt.localeCompare(a.publishedAt)
      })

    return {
      items: mergedAll.slice(0, limit),
      stats: computeStats(mergedAll),
    }
  }

  async function getEffectiveDailyPressReport(
    reportOptions: DailyPressReportOptions,
  ): Promise<DailyPressReport> {
    const [baseResult, overrides] = await Promise.all([
      activeMentions.query({
        dateFrom: reportOptions.dateFrom,
        dateTo: reportOptions.dateTo,
        channelType:
          reportOptions.channelType === 'press' || reportOptions.channelType === 'social'
            ? reportOptions.channelType
            : undefined,
        limit: 2000,
      }),
      activeWorkflow.listOverrides(),
    ])

    const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]))
    const effectiveMentions = baseResult.items.map((m) => applyOverride(m, overrideMap.get(m.id)))
    return buildDailyPressReportFromMentions(effectiveMentions, reportOptions)
  }

  async function exportBackup(exportOptions: ExportBackupOptions = {}): Promise<BackupBundle> {
    const [watchlists, cases, overrides, digests, mentionRes] = await Promise.all([
      activeWorkflow.listWatchlists(),
      activeWorkflow.listCases(),
      activeWorkflow.listOverrides(),
      activeWorkflow.listDigests(exportOptions.digestLimit ?? 100),
      activeMentions.query({
        dateFrom: exportOptions.dateFrom,
        dateTo: exportOptions.dateTo,
        limit: Math.max(1, Math.min(200, exportOptions.mentionLimit ?? 200)),
      }),
    ])

    return backupBundleSchema.parse({
      version: 2,
      exportedAt: new Date().toISOString(),
      sourceBackend: activeStatus.mode,
      watchlists,
      cases,
      overrides,
      mentions: mentionRes.items,
      digests,
    })
  }

  async function importBackup(rawBundle: unknown): Promise<ImportBackupSummary> {
    const bundle = backupBundleSchema.parse(rawBundle)

    const [existingWatchlists, existingCases, existingOverrides, existingDigests] =
      await Promise.all([
        activeWorkflow.listWatchlists(),
        activeWorkflow.listCases(),
        activeWorkflow.listOverrides(),
        activeWorkflow.listDigests(200),
      ])

    const existingWatchlistIds = new Set(existingWatchlists.map((w) => w.id))
    const existingCaseMap = new Map(existingCases.map((c) => [c.id, c]))
    const existingOverrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]))
    const existingDigestIds = new Set(existingDigests.map((d) => d.id))

    let watchlistsRestored = 0
    let watchlistsSkipped = 0
    for (const w of bundle.watchlists) {
      if (existingWatchlistIds.has(w.id)) {
        watchlistsSkipped += 1
        continue
      }
      await activeWorkflow.upsertWatchlist(w)
      existingWatchlistIds.add(w.id)
      watchlistsRestored += 1
    }

    let casesRestored = 0
    let casesSkipped = 0
    for (const c of bundle.cases) {
      const existing = existingCaseMap.get(c.id)
      if (existing && existing.updatedAt >= c.updatedAt) {
        casesSkipped += 1
        continue
      }
      await activeWorkflow.upsertCase(c)
      existingCaseMap.set(c.id, c)
      casesRestored += 1
    }

    let overridesRestored = 0
    let overridesSkipped = 0
    for (const o of bundle.overrides) {
      const existing = existingOverrideMap.get(o.mentionId)
      if (existing && existing.updatedAt >= o.updatedAt) {
        overridesSkipped += 1
        continue
      }
      await activeWorkflow.upsertOverride(o)
      existingOverrideMap.set(o.mentionId, o)
      overridesRestored += 1
    }

    const mentionSummary = await activeMentions.upsertMany(bundle.mentions)

    let digestsRestored = 0
    let digestsSkipped = 0
    for (const d of bundle.digests) {
      if (existingDigestIds.has(d.id)) {
        digestsSkipped += 1
        continue
      }
      await activeWorkflow.saveDigest(d)
      existingDigestIds.add(d.id)
      digestsRestored += 1
    }

    const totalRestored =
      watchlistsRestored +
      casesRestored +
      overridesRestored +
      mentionSummary.inserted +
      mentionSummary.updated +
      digestsRestored
    const totalSkipped =
      watchlistsSkipped +
      casesSkipped +
      overridesSkipped +
      mentionSummary.deduplicated +
      digestsSkipped

    return {
      watchlists: { restored: watchlistsRestored, skipped: watchlistsSkipped },
      cases: { restored: casesRestored, skipped: casesSkipped },
      overrides: { restored: overridesRestored, skipped: overridesSkipped },
      mentions: {
        inserted: mentionSummary.inserted,
        updated: mentionSummary.updated,
        deduplicated: mentionSummary.deduplicated,
      },
      digests: { restored: digestsRestored, skipped: digestsSkipped },
      totalRestored,
      totalSkipped,
    }
  }

  async function close(): Promise<void> {
    await activeWorkflow.close()
    if (ownedWatchlists) {
      await ownedWatchlists.close()
    }
    if (ownedSqliteRepo) {
      ownedSqliteRepo.close()
    } else if (!options.sqliteRepo) {
      await activeMentions.close()
    }
  }

  return {
    mentions: activeMentions,
    workflow: activeWorkflow,
    status: activeStatus,
    applyOverride,
    deleteMentions,
    getEffectiveMentions,
    getEffectiveDailyPressReport,
    exportBackup,
    importBackup,
    close,
  }
}
