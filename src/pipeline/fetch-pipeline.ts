import {
  assignEventClusters,
  computeClusterWindowStartIso,
  normalizeMention,
} from './normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type { MentionSource, RawMentionInput, WatchlistRecord } from '../types.ts'

export const ALL_MENTION_SOURCES: readonly MentionSource[] = [
  'rss_news',
  'apify',
  'smcc',
  'socialheat',
]

export function isMentionSource(value: string): value is MentionSource {
  return (ALL_MENTION_SOURCES as readonly string[]).includes(value)
}

export function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export interface FetchScopeInput {
  watchlistId?: string
  query?: string
  keywords?: readonly string[]
  sources?: readonly string[]
}

export interface ResolvedFetchScope {
  keywords: string[]
  excludeKeywords: string[]
  targetSources: MentionSource[]
  watchlistId: string | null
  hasExplicitQueryOrKeywords: boolean
}

export interface FetchPipelineOptions extends FetchScopeInput {
  sinceHours?: number
  limit?: number
  signal: AbortSignal
}

export interface FetchPipelineResult {
  fetched: number
  inserted: number
  updated: number
  deduplicated: number
  pendingIds: string[]
  normalizedIds: string[]
  sourcesRun: MentionSource[]
  warnings: string[]
  scope: ResolvedFetchScope
  now: Date
}

async function listEffectiveWatchlists(runtime: ListeningRuntime): Promise<WatchlistRecord[]> {
  if (runtime.workflow) {
    const fromWorkflow = await runtime.workflow.listWatchlists()
    if (fromWorkflow.length > 0) return fromWorkflow
  }
  return runtime.watchlists.listWatchlists()
}

/**
 * Resolve keywords, excludeKeywords, and target sources from optional `query`,
 * `keywords`, `watchlistId`, and `sources` parameters.
 * Throws loudly when an explicit `watchlistId` does not exist.
 */
export async function resolveFetchScope(
  runtime: ListeningRuntime,
  input: FetchScopeInput,
): Promise<ResolvedFetchScope> {
  const explicitKeywords = dedupeStrings([
    ...(input.query ? [input.query] : []),
    ...(input.keywords ?? []),
  ])
  const hasExplicitQueryOrKeywords = explicitKeywords.length > 0

  const allWatchlists = await listEffectiveWatchlists(runtime)

  let keywords: string[] = [...explicitKeywords]
  let excludeKeywords: string[] = []
  let targetSources: MentionSource[] = []
  let resolvedWatchlistId: string | null = null

  if (input.watchlistId !== undefined && input.watchlistId.trim().length > 0) {
    const watchlistId = input.watchlistId.trim()
    const wl = allWatchlists.find((w) => w.id === watchlistId)
    if (!wl) {
      throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`)
    }
    resolvedWatchlistId = wl.id
    if (keywords.length === 0) {
      keywords = [...wl.keywords]
    }
    excludeKeywords = [...wl.excludeKeywords]
    targetSources = [...wl.sources]
  } else if (keywords.length === 0) {
    const enabled = allWatchlists.filter((w) => w.enabled)
    const kwSet = new Set<string>()
    const exSet = new Set<string>()
    const srcSet = new Set<MentionSource>()
    for (const wl of enabled) {
      for (const k of wl.keywords) kwSet.add(k)
      for (const e of wl.excludeKeywords) exSet.add(e)
      for (const s of wl.sources) srcSet.add(s)
    }
    keywords = [...kwSet]
    excludeKeywords = [...exSet]
    targetSources = [...srcSet]
  }

  if (input.sources && input.sources.length > 0) {
    targetSources = [...new Set(input.sources.filter(isMentionSource))]
  }
  if (targetSources.length === 0) {
    const fallbackSources =
      runtime.enabledSources && runtime.enabledSources.length > 0
        ? runtime.enabledSources
        : runtime.config.enabledSources
    targetSources = [...fallbackSources]
  }

  return {
    keywords,
    excludeKeywords,
    targetSources,
    watchlistId: resolvedWatchlistId,
    hasExplicitQueryOrKeywords,
  }
}

/**
 * Shared live-fetch, URL deduplication, 48h Union-Find event clustering, and persistence
 * pipeline reused across `listening_fetch_mentions` and `listening_quick_brief`.
 * Per-source adapter failures are caught as non-fatal warnings so partial results still succeed.
 */
export async function runMentionFetchPipeline(
  runtime: ListeningRuntime,
  options: FetchPipelineOptions,
): Promise<FetchPipelineResult> {
  options.signal.throwIfAborted()

  const sinceHours = Math.max(1, Math.min(720, Math.trunc(options.sinceHours ?? 48)))
  const limit = Math.max(1, Math.min(200, Math.trunc(options.limit ?? 50)))
  const scope = await resolveFetchScope(runtime, options)

  options.signal.throwIfAborted()

  if (scope.keywords.length === 0) {
    return {
      fetched: 0,
      inserted: 0,
      updated: 0,
      deduplicated: 0,
      pendingIds: [],
      normalizedIds: [],
      sourcesRun: [],
      warnings: ['Không có từ khóa hoặc watchlist nào đang bật; bỏ qua thu thập để tránh kéo tin rác.'],
      scope,
      now: new Date(),
    }
  }

  const warnings: string[] = []
  const sourcesRun: MentionSource[] = []
  const rawItems: RawMentionInput[] = []

  for (const source of scope.targetSources) {
    options.signal.throwIfAborted()
    const adapter = runtime.adapters[source]
    if (!adapter) continue
    sourcesRun.push(source)
    try {
      const result = await adapter.fetch({
        keywords: scope.keywords,
        excludeKeywords: scope.excludeKeywords,
        sinceHours,
        limit,
        signal: options.signal,
      })
      if (result.warning) warnings.push(result.warning)
      rawItems.push(...result.items)
    } catch (error) {
      if (options.signal.aborted) throw error
      warnings.push(
        `Nguồn ${source} gặp lỗi: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  options.signal.throwIfAborted()

  const now = new Date()
  const normalized = rawItems.map((raw) => normalizeMention(raw, now))
  const windowStartIso = computeClusterWindowStartIso(normalized, now)
  const mentionRepo = runtime.mentionsAsync ?? runtime.repo
  const recentCandidates = await mentionRepo.findRecentForClustering(windowStartIso, 300)
  assignEventClusters(normalized, recentCandidates)

  options.signal.throwIfAborted()
  const summary = await mentionRepo.upsertMany(normalized)

  return {
    fetched: normalized.length,
    inserted: summary.inserted,
    updated: summary.updated,
    deduplicated: summary.deduplicated,
    pendingIds: summary.pendingIds,
    normalizedIds: normalized.map((m) => m.id),
    sourcesRun,
    warnings,
    scope,
    now,
  }
}
