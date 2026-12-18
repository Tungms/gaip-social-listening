import { Context } from '@deepseek-ai/cordis'
import { afterEach, expect, it, vi } from 'vitest'
import { runPollerCycle, startBackgroundPoller } from '../src/scheduler/poller.ts'
import { LocalWorkflowStore } from '../src/storage/local-workflow-store.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import type { MentionSourceAdapter } from '../src/adapters/types.ts'

const empty: MentionSourceAdapter = { source: 'rss_news', async fetch() { return { source: 'rss_news', items: [] } } }

afterEach(() => vi.useRealTimers())

it('uses the active workflow and mention repository instead of the local stores', async () => {
  const localRepo = new SqliteMentionRepository(':memory:')
  const cloudRepo = new SqliteMentionRepository(':memory:')
  const localWatchlists = new MemoryWatchlistStore(false)
  const activeWatchlists = new MemoryWatchlistStore(true)
  const workflow = new LocalWorkflowStore({ repo: cloudRepo, watchlists: activeWatchlists })
  const fetch = vi.fn(async () => ({ source: 'rss_news' as const, items: [{ source: 'rss_news' as const, channelType: 'press' as const, publisher: 'VnExpress', url: 'https://vnexpress.net/poller-test.html', title: 'Phú Quốc APEC', content: 'Phú Quốc', publishedAtRaw: new Date().toUTCString() }] }))
  const runtime = {
    ctx: new Context(), config: { apifyTokenEnv: 'APIFY_API_TOKEN', smccKeyEnv: 'SMCC_API_KEY', socialheatKeyEnv: 'SOCIALHEAT_API_KEY', webhookUrlEnv: 'NONE', pollIntervalMinutes: 60, enableBackgroundPoller: true, crisisNegativeThreshold: .35, crisisSpikeMultiplier: 20, enabledSources: ['rss_news'], apifyActorIds: [], smccBaseUrl: '', socialheatBaseUrl: '', dataDir: '' },
    repo: localRepo, watchlists: localWatchlists, workflow, mentionsAsync: cloudRepo,
    adapters: { rss_news: { source: 'rss_news', fetch }, apify: empty, smcc: empty, socialheat: empty }, fetchImpl: globalThis.fetch,
  } as ListeningRuntime
  try {
    const result = await runPollerCycle(runtime, new AbortController().signal)
    expect(fetch).toHaveBeenCalled()
    expect(result.inserted).toBe(1)
    expect((await cloudRepo.query({ limit: 10 })).items).toHaveLength(1)
    expect(localRepo.query({ limit: 10 }).items).toHaveLength(0)
  } finally { localRepo.close(); cloudRepo.close() }
})

it('logs an automatically scheduled empty cycle after the configured interval', async () => {
  vi.useFakeTimers()
  const info = vi.fn()
  let dispose = () => {}
  const ctx = { logger: { info, warn: vi.fn() }, effect(fn: () => () => void) { dispose = fn() }, on() { return () => {} } }
  const runtime = { ctx, config: { enableBackgroundPoller: true, pollIntervalMinutes: 60 }, watchlists: new MemoryWatchlistStore(false) } as unknown as ListeningRuntime
  startBackgroundPoller(runtime)
  await vi.advanceTimersByTimeAsync(59 * 60_000)
  expect(info).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(info).toHaveBeenCalledWith(expect.stringContaining('automatic poll completed fetched=0 inserted=0'))
  dispose()
  await vi.advanceTimersByTimeAsync(60 * 60_000)
  expect(info).toHaveBeenCalledTimes(2)
})

it('applies a live interval change and disables the timer', async () => {
  vi.useFakeTimers()
  let enabled = false
  let minutes = 15
  let changed = () => {}
  let dispose = () => {}
  const info = vi.fn()
  const ctx = { logger: { info, warn: vi.fn() }, effect(fn: () => () => void) { dispose = fn() }, on(_event: string, fn: () => void) { changed = fn; return () => {} } }
  const runtime = { ctx, config: { enableBackgroundPoller: { get: () => enabled }, pollIntervalMinutes: { get: () => minutes } }, watchlists: new MemoryWatchlistStore(false) } as unknown as ListeningRuntime
  startBackgroundPoller(runtime)
  enabled = true
  minutes = 60
  changed()
  await vi.advanceTimersByTimeAsync(59 * 60_000)
  expect(info).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(info).toHaveBeenCalledWith(expect.stringContaining('automatic poll completed fetched=0 inserted=0'))
  enabled = false
  changed()
  await vi.advanceTimersByTimeAsync(60 * 60_000)
  expect(info).toHaveBeenCalledTimes(2)
  dispose()
})
