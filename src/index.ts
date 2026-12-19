import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import Schema from '@deepseek-ai/schemastery'
import { ApifyAdapter } from './adapters/apify.ts'
import { RssNewsAdapter } from './adapters/rss-news.ts'
import { SmccAdapter } from './adapters/smcc.ts'
import { SocialHeatAdapter } from './adapters/socialheat.ts'
import { ActionEngine } from './ai/action-engine.ts'
import {
  registerSocialListeningRoutes,
  type ConnectionContextLike,
} from './api/routes.ts'
import {
  registerListeningRoutingPrompt,
  type SystemPromptContextLike,
} from './routing-prompt.ts'
import type { ListeningRuntime } from './runtime.ts'
import { startHourlyScan } from './scheduler/hourly-scan.ts'
import { startBackgroundPoller } from './scheduler/poller.ts'
import { ScanCoordinator } from './scheduler/scan-coordinator.ts'
import { registerListeningSkills } from './skills-provider.ts'
import { createHybridStorage } from './storage/hybrid-factory.ts'
import { SqliteMentionRepository } from './storage/sqlite-repo.ts'
import { ensureDefaultWatchlists, openWatchlistStore } from './storage/watchlist-domain.ts'
import { registerListeningTools } from './tools/index.ts'
import type { MentionSource, PluginConfig, StorageMode } from './types.ts'

export type Config = PluginConfig
export type {
  AiActionKind,
  AiActionRequest,
  AiActionResponse,
  AlertHistoryRecord,
  BackupBundle,
  CaseChecklistItem,
  CaseDraft,
  CaseFlow,
  CaseStatus,
  CaseStep,
  ChannelType,
  ChecklistActionKind,
  ChecklistActionOutput,
  CrisisLevel,
  CrisisPackOutput,
  IncidentCase,
  LabelOverride,
  MentionRecord,
  MentionSource,
  MentionWithOverride,
  MetricSource,
  OpportunityBriefOutput,
  OverviewResponse,
  PressDigestRecord,
  PublisherTier,
  RawMentionInput,
  Sentiment,
  SocialCareChannel,
  SocialCareReplyOutput,
  SocialCareTag,
  SpreadRadarMention,
  SpreadRadarResult,
  SpreadRadarTrend,
  StorageBackendStatus,
  StorageMode,
  WatchlistRecord,
} from './types.ts'

export const name = 'gaip-social-listening'

export const inject = ['tools'] as const

export const Config = Schema.object({
  apifyTokenEnv: Schema.string().default('APIFY_API_TOKEN'),
  smccKeyEnv: Schema.string().default('SMCC_API_KEY'),
  socialheatKeyEnv: Schema.string().default('SOCIALHEAT_API_KEY'),
  webhookUrlEnv: Schema.string().default('CRISIS_WEBHOOK_URL'),
  pollIntervalMinutes: Schema.number().min(1).max(1440).default(15).volatile(),
  enableBackgroundPoller: Schema.boolean().default(false).volatile(),
  crisisNegativeThreshold: Schema.number().min(0).max(1).default(0.35),
  crisisSpikeMultiplier: Schema.number().min(1).max(20).default(2.5),
  enabledSources: Schema.array(
    Schema.union([
      Schema.const('rss_news' as MentionSource),
      Schema.const('apify' as MentionSource),
      Schema.const('smcc' as MentionSource),
      Schema.const('socialheat' as MentionSource),
    ]),
  ).default(['rss_news', 'apify']),
  apifyActorIds: Schema.array(Schema.string()).default([]),
  apifyManualEnabled: Schema.boolean().default(false),
  apifyMaxChargeUsd: Schema.number().min(0.01).max(5).default(0.25),
  apifyTimeoutSecs: Schema.number().min(1).max(120).default(30),
  apifyMaxItems: Schema.number().min(1).max(100).default(10),
  smccBaseUrl: Schema.string().default(''),
  socialheatBaseUrl: Schema.string().default(''),
  dataDir: Schema.string().default(''),
  storageMode: Schema.union([
    Schema.const('auto' as StorageMode),
    Schema.const('gcp' as StorageMode),
    Schema.const('local' as StorageMode),
  ]).default('auto'),
  gcpProjectId: Schema.string().default(''),
  gcpBigQueryDataset: Schema.string().default('marcom_social_listening'),
  gcpLocation: Schema.string().default('asia-southeast1'),
  brandKeywords: Schema.array(Schema.string()).default([
    'Sun Group',
    'Sungroup',
    'Sun World',
    'Sun Property',
    'Sun Hospitality',
    'Sun PhuQuoc Airways',
    'Sun Premier Village',
  ]),
  brandLocations: Schema.array(Schema.string()).default(['Phú Quốc', 'APEC']),
})

export async function apply(ctx: Context, config: PluginConfig): Promise<void> {
  const dbPath =
    config.dataDir && config.dataDir.trim().length > 0
      ? join(config.dataDir.trim(), 'mentions.db')
      : dshPath('data', 'gaip-social-listening', 'mentions.db')

  const sqliteRepo = new SqliteMentionRepository(dbPath)
  const watchlists = await openWatchlistStore(ctx)
  const storage = await createHybridStorage({
    ctx,
    config,
    sqliteRepo,
    watchlists,
  })

  if (storage.status.mode === 'gcp') {
    try {
      await ensureDefaultWatchlists(storage.workflow)
    } catch (error) {
      ctx.logger?.warn?.('gaip-social-listening: failed to seed default cloud watchlists:', error)
    }
  }

  // Ensure async teardown awaits storageDomain.close() before hot-reload remounts.
  ctx.effect(
    () => async () => {
      await storage.close()
      await watchlists.close()
      sqliteRepo.close()
    },
    'gaip-social-listening: storage lifecycle',
  )

  const actionEngine = new ActionEngine({ ctx })

  const runtime: ListeningRuntime = {
    ctx,
    config,
    repo: sqliteRepo,
    watchlists,
    workflow: storage.workflow,
    mentionsAsync: storage.mentions,
    storageStatus: storage.status,
    storage,
    actionEngine,
    enabledSources: [...config.enabledSources],
    scanCoordinator: process.env.PLUGIN_HUB_BUCKET
      ? new ScanCoordinator(process.env.PLUGIN_HUB_BUCKET) : undefined,
    adapters: {
      rss_news: new RssNewsAdapter(),
      apify: new ApifyAdapter(ctx, config),
      smcc: new SmccAdapter(ctx, config),
      socialheat: new SocialHeatAdapter(ctx, config),
    },
    fetchImpl: fetch,
  }

  registerListeningTools(ctx, runtime)

  ctx.inject(['systemPrompt' as never], (subCtx) => {
    registerListeningRoutingPrompt(subCtx as unknown as SystemPromptContextLike)
  })

  ctx.inject(['skills'], (subCtx) => {
    registerListeningSkills(subCtx)
  })

  ctx.inject(['connection' as never], (connCtx) => {
    registerSocialListeningRoutes(connCtx as unknown as ConnectionContextLike, runtime)
  })

  if (runtime.scanCoordinator) startHourlyScan(runtime)
  else startBackgroundPoller(runtime)
}
