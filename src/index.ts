import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import Schema from '@deepseek-ai/schemastery'
import { ApifyAdapter } from './adapters/apify.ts'
import { RssNewsAdapter } from './adapters/rss-news.ts'
import { SmccAdapter } from './adapters/smcc.ts'
import { SocialHeatAdapter } from './adapters/socialheat.ts'
import type { ListeningRuntime } from './runtime.ts'
import { startBackgroundPoller } from './scheduler/poller.ts'
import { registerListeningSkills } from './skills-provider.ts'
import { SqliteMentionRepository } from './storage/sqlite-repo.ts'
import { openWatchlistStore } from './storage/watchlist-domain.ts'
import { registerListeningTools } from './tools/index.ts'
import type { MentionSource, PluginConfig } from './types.ts'

export type Config = PluginConfig
export type {
  AlertHistoryRecord,
  ChannelType,
  CrisisLevel,
  MentionRecord,
  MentionSource,
  MetricSource,
  PublisherTier,
  RawMentionInput,
  Sentiment,
  WatchlistRecord,
} from './types.ts'

export const name = 'gaip-social-listening'

export const inject = ['tools'] as const

export const Config: Schema<PluginConfig> = Schema.object({
  apifyTokenEnv: Schema.string().default('APIFY_API_TOKEN'),
  smccKeyEnv: Schema.string().default('SMCC_API_KEY'),
  socialheatKeyEnv: Schema.string().default('SOCIALHEAT_API_KEY'),
  webhookUrlEnv: Schema.string().default('CRISIS_WEBHOOK_URL'),
  pollIntervalMinutes: Schema.number().min(1).max(1440).default(15),
  enableBackgroundPoller: Schema.boolean().default(false),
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
  smccBaseUrl: Schema.string().default(''),
  socialheatBaseUrl: Schema.string().default(''),
  dataDir: Schema.string().default(''),
})

export async function apply(ctx: Context, config: PluginConfig): Promise<void> {
  const dbPath = config.dataDir && config.dataDir.trim().length > 0
    ? join(config.dataDir.trim(), 'mentions.db')
    : dshPath('data', 'gaip-social-listening', 'mentions.db')

  const repo = new SqliteMentionRepository(dbPath)
  ctx.effect(() => () => { repo.close() }, 'gaip-social-listening: sqlite repo')

  const watchlists = await openWatchlistStore(ctx)
  ctx.effect(() => () => watchlists.close(), 'gaip-social-listening: watchlist store')

  const runtime: ListeningRuntime = {
    ctx,
    config,
    repo,
    watchlists,
    adapters: {
      rss_news: new RssNewsAdapter(),
      apify: new ApifyAdapter(ctx, config),
      smcc: new SmccAdapter(ctx, config),
      socialheat: new SocialHeatAdapter(ctx, config),
    },
    fetchImpl: fetch,
  }

  registerListeningTools(ctx, runtime)
  ctx.inject(['skills'], (subCtx) => {
    registerListeningSkills(subCtx)
  })
  startBackgroundPoller(runtime)
}
