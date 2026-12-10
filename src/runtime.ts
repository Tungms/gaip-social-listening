import type { Context } from '@deepseek-ai/cordis'
import type { MentionSourceAdapter } from './adapters/types.ts'
import type { MentionRepository } from './storage/repository.ts'
import type { WatchlistStore } from './storage/watchlist-domain.ts'
import type { MentionSource, PluginConfig } from './types.ts'

export interface ListeningRuntime {
  readonly ctx: Context
  readonly config: PluginConfig
  readonly repo: MentionRepository
  readonly watchlists: WatchlistStore
  readonly adapters: Readonly<Record<MentionSource, MentionSourceAdapter>>
  readonly fetchImpl: typeof fetch
}
