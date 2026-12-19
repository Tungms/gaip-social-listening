import type { ScanCoordinator } from './scheduler/scan-coordinator.ts'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import type { MentionSourceAdapter } from './adapters/types.ts'
import type { ActionEngine } from './ai/action-engine.ts'
import type { HybridStorageBundle } from './storage/hybrid-factory.ts'
import type {
  AsyncMentionRepository,
  MentionRepository,
  WorkflowStateStore,
} from './storage/repository.ts'
import type { WatchlistStore } from './storage/watchlist-domain.ts'
import type { MentionSource, PluginConfig, StorageBackendStatus } from './types.ts'

export interface ListeningRuntime {
  readonly ctx: Context
  readonly config: Omit<PluginConfig, 'pollIntervalMinutes' | 'enableBackgroundPoller'> & {
    pollIntervalMinutes: number | Volatile<number>
    enableBackgroundPoller: boolean | Volatile<boolean>
  }
  readonly repo: MentionRepository
  readonly watchlists: WatchlistStore
  readonly adapters: Readonly<Record<MentionSource, MentionSourceAdapter>>
  readonly fetchImpl: typeof fetch
  readonly workflow?: WorkflowStateStore
  readonly actionEngine?: ActionEngine
  readonly storageStatus?: StorageBackendStatus
  readonly mentionsAsync?: AsyncMentionRepository
  readonly storage?: HybridStorageBundle
  scanCoordinator?: ScanCoordinator
  enabledSources?: MentionSource[]
}
