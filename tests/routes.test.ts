import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionEngine } from '../src/ai/action-engine.ts'
import {
  SOCIAL_LISTENING_ROUTE_PATHS,
  createFetchHandler,
  registerSocialListeningRoutes,
  type ConnectionContextLike,
  type ConnectionFetchRoute,
} from '../src/api/routes.ts'
import { normalizeMention } from '../src/pipeline/normalize.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import { ScanCoordinator } from '../src/scheduler/scan-coordinator.ts'
import { startHourlyScan } from '../src/scheduler/hourly-scan.ts'
import { createHybridStorage } from '../src/storage/hybrid-factory.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import { createDailyPressReportTool } from '../src/tools/daily-press-report.ts'
import { createManageCaseTool } from '../src/tools/manage-case.ts'
import { createQueryMentionsTool } from '../src/tools/query-mentions.ts'
import type { MentionRecord, PluginConfig } from '../src/types.ts'

const tempDirs: string[] = []

afterEach(() => {
  delete process.env.TEST_ROUTES_WEBHOOK_URL
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeConfig(dataDir: string): PluginConfig {
  return {
    apifyTokenEnv: 'APIFY_API_TOKEN',
    smccKeyEnv: 'SMCC_API_KEY',
    socialheatKeyEnv: 'SOCIALHEAT_API_KEY',
    webhookUrlEnv: 'TEST_ROUTES_WEBHOOK_URL',
    pollIntervalMinutes: 15,
    enableBackgroundPoller: false,
    crisisNegativeThreshold: 0.35,
    crisisSpikeMultiplier: 2.5,
    enabledSources: ['rss_news'],
    apifyActorIds: [],
    smccBaseUrl: '',
    socialheatBaseUrl: '',
    dataDir,
    storageMode: 'local',
  }
}

async function createTestHarness(options?: {
  llmText?: string
  llmDelayMs?: number
  webhookUrl?: string
  fetchMock?: typeof fetch
  rssFetchDelayMs?: number
  scanCloud?: boolean
}) {
  const dir = mkdtempSync(join(tmpdir(), 'gaip-sl-routes-'))
  tempDirs.push(dir)
  const config = makeConfig(dir)
  const sqliteRepo = new SqliteMentionRepository(join(dir, 'mentions.db'))
  const watchlists = new MemoryWatchlistStore(true)
  const storage = await createHybridStorage({
    config,
    sqliteRepo,
    watchlists,
  })

  const llmService = {
    async *stream(opts: { signal?: AbortSignal }) {
      if (options?.llmDelayMs) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, options.llmDelayMs)
          opts.signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            const err = new Error('The operation was aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
      }
      if (opts.signal?.aborted) {
        yield { type: 'finish', reason: { kind: 'aborted' } }
        return
      }
      yield { type: 'text-delta', text: options?.llmText ?? '{}' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }

  if (options?.webhookUrl) {
    process.env.TEST_ROUTES_WEBHOOK_URL = options.webhookUrl
  } else {
    delete process.env.TEST_ROUTES_WEBHOOK_URL
  }

  const mockCtx = {
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    get(name: string) {
      if (name === 'llm') return llmService
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'google-vertex', model: 'gemini-4-hydrogen' }) }
      }
      return undefined
    },
  } as unknown as Context

  const actionEngine = new ActionEngine({ ctx: mockCtx })

  const runtime: ListeningRuntime = {
    ctx: mockCtx,
    config,
    repo: sqliteRepo,
    watchlists,
    workflow: storage.workflow,
    mentionsAsync: storage.mentions,
    storageStatus: options?.scanCloud ? { ...storage.status, mentionsBackend: 'bigquery' } : storage.status,
    storage,
    actionEngine,
    enabledSources: [...config.enabledSources],
    fetchImpl: options?.fetchMock ?? (vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch),
    adapters: {
      rss_news: {
        source: 'rss_news',
        async fetch(req) {
          if (options?.rssFetchDelayMs) {
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, options.rssFetchDelayMs)
              req.signal?.addEventListener('abort', () => {
                clearTimeout(timer)
                const err = new Error('The operation was aborted')
                err.name = 'AbortError'
                reject(err)
              })
            })
          }
          req.signal?.throwIfAborted()
          return {
            source: 'rss_news',
            items: [
              {
                source: 'rss_news',
                channelType: 'press',
                publisher: 'VnExpress',
                publisherTier: 1,
                url: 'https://vnexpress.net/phu-quoc-apec-test-1',
                title: 'Phú Quốc đẩy nhanh hạ tầng đón APEC 2027',
                content: 'Tiến độ các dự án giao thông trọng điểm tại Phú Quốc đạt kết quả khả quan.',
                publishedAtRaw: '2026-12-09T09:00:00+07:00',
              },
            ],
          }
        },
      },
      apify: { source: 'apify', async fetch() { return { source: 'apify', items: [] } } },
      smcc: { source: 'smcc', async fetch() { return { source: 'smcc', items: [] } } },
      socialheat: { source: 'socialheat', async fetch() { return { source: 'socialheat', items: [] } } },
    },
  }

  const routeMap = new Map<string, ConnectionFetchRoute>()
  const connCtx: ConnectionContextLike = {
    connection: {
      fetch: {
        register(route) {
          routeMap.set(route.path, route)
          return async () => {
            routeMap.delete(route.path)
          }
        },
      },
    },
  }

  const dispose = registerSocialListeningRoutes(connCtx, runtime)

  async function callRoute(
    path: string,
    init?: { method?: 'GET' | 'POST'; query?: string; body?: unknown; signal?: AbortSignal },
  ) {
    const route = routeMap.get(path)
    if (!route) throw new Error(`Route not registered: ${path}`)
    const method = init?.method ?? 'GET'
    const url = `http://localhost${path}${init?.query ?? ''}`
    const req = new Request(url, {
      method,
      headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(init?.body ?? {}) : undefined,
      signal: init?.signal,
    })
    const res = await route.fetch(req)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const json = (await res.json()) as { ok: boolean; data?: unknown; error?: { code: string; message: string } }
    return { status: res.status, json, res }
  }

  return {
    runtime,
    storage,
    sqliteRepo,
    routeMap,
    dispose,
    callRoute,
  }
}

/** Stores one press article and returns its id; cases can only be created from stored articles. */
function seedArticle(harness: Awaited<ReturnType<typeof createTestHarness>>, key: string): string {
  const mention = normalizeMention(
    {
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Tuổi Trẻ',
      publisherTier: 1,
      url: `https://tuoitre.vn/${key}`,
      title: `Bài kiểm thử ${key}`,
      content: 'Nội dung bài kiểm thử.',
      publishedAtRaw: '2026-12-09T08:00:00+07:00',
    },
    new Date('2026-12-09T10:00:00+07:00'),
  )
  harness.sqliteRepo.upsertMany([mention])
  return mention.id
}

const crisisPackJson = JSON.stringify({
  incidentSummary: 'Cụm bài phản ánh dịch vụ tại Phú Quốc cần theo dõi.',
  severityJustification: 'Đang lan truyền trên báo chí Tier 1.',
  holdingStatement: 'Chúng tôi đang phối hợp xác minh và sẽ cập nhật sớm nhất.',
  qna: [{ question: 'Nguyên nhân là gì?', answer: 'Đang kiểm tra thực tế tại hiện trường.' }],
  checklist: [
    { window: '0-2h', department: 'Vận hành', action: 'Kiểm tra hiện trường', done: false },
  ],
  spokespersonNotes: { say: ['Đặt trải nghiệm du khách lên hàng đầu'], avoid: ['Suy đoán nguyên nhân'] },
})

describe('Host API Routes (/api/social-listening/*)', () => {
  it('forwards Apify manual permission only with an explicitly selected source', async () => {
    const harness = await createTestHarness()
    const seen: boolean[] = []
    const runtime: ListeningRuntime = { ...harness.runtime, adapters: { ...harness.runtime.adapters, apify: { source: 'apify', async fetch(req) { seen.push(req.apifyManual === true); return { source: 'apify', items: [] } } } } }
    const handler = createFetchHandler(runtime)
    const request = (apifyManual: boolean) => new Request('http://localhost/api/social-listening/fetch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keywords: ['Sun'], sources: ['apify'], apifyManual }) })
    await handler(request(false))
    await handler(request(true))
    expect(seen).toEqual([false, true])
    await harness.dispose()
    await harness.storage.close()
  })

  it('registers all 10 exact-path routes and disposes them cleanly', async () => {
    const harness = await createTestHarness()
    expect(harness.routeMap.size).toBe(10)
    for (const path of SOCIAL_LISTENING_ROUTE_PATHS) {
      expect(harness.routeMap.has(path)).toBe(true)
    }
    await harness.dispose()
    expect(harness.routeMap.size).toBe(0)
    await harness.storage.close()
  })

  it('reads public catalog lists and platform details and rejects invalid slugs', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/threads')) return new Response('unavailable', { status: 503 })
      if (String(url).endsWith('/platforms')) return Response.json({ platforms: [{ slug: 'tiktok', label: 'TikTok', category: 'Social', capabilities: 1, endpoints: 1, providers: ['one'] }] })
      return Response.json({ platform: { slug: 'tiktok', label: 'TikTok', category: 'Social' }, capabilities: [{ id: 'tiktok.search', description: 'Search posts', endpoints: [{ id: 'one', name: 'Search', provider_display: 'Provider' }] }], extended: [] })
    })
    const harness = await createTestHarness({ fetchMock })
    expect((await harness.callRoute('/api/social-listening/treg-catalog')).json.data).toMatchObject({ platforms: [{ slug: 'tiktok' }] })
    const detail = await harness.callRoute('/api/social-listening/treg-catalog', { query: '?platform=tiktok' })
    expect(detail.json.data).toMatchObject({ capabilities: [{ endpoints: [{ provider_display: 'Provider' }] }] })
    expect((await harness.callRoute('/api/social-listening/treg-catalog', { query: '?platform=threads' })).status).toBe(502)
    expect((await harness.callRoute('/api/social-listening/treg-catalog', { query: '?platform=..%2Fcall' })).status).toBe(400)
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['https://treg.to/catalog/platforms', 'https://treg.to/catalog/platforms/tiktok', 'https://treg.to/catalog/platforms/threads'])
    await harness.dispose()
    await harness.storage.close()
  })

  it('shares scan ownership between an hourly run and the manual route', async () => {
    const previous = process.env.GCP_ACCESS_TOKEN
    process.env.GCP_ACCESS_TOKEN = 'test-token'
    const objects = new Map<string, string>()
    let next = 0
    const mock: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      if (init?.method === 'POST') {
        const name = url.searchParams.get('name')!
        if (objects.has(name)) return new Response('', { status: 412 })
        const generation = String(++next)
        objects.set(name, generation)
        return Response.json({ generation })
      }
      const name = decodeURIComponent(url.pathname.split('/o/')[1]!)
      if (objects.get(name) !== url.searchParams.get('ifGenerationMatch')) return new Response('', { status: 412 })
      objects.delete(name)
      return new Response(null, { status: 204 })
    }
    const harness = await createTestHarness({ rssFetchDelayMs: 80, scanCloud: true })
    harness.runtime.scanCoordinator = new ScanCoordinator('bucket', mock)
    const fetchRss = harness.runtime.adapters.rss_news.fetch.bind(harness.runtime.adapters.rss_news)
    vi.spyOn(harness.runtime.adapters.rss_news, 'fetch').mockImplementation(async (args) => ({ ...await fetchRss(args), warning: 'Nguồn chưa cấu hình' }))
    const request = () => new Request('http://localhost/api/social-listening/fetch', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sources: ['rss_news'], runTriage: false }),
    })
    try {
      const hourly = createFetchHandler(harness.runtime)(request(), '2026-12-18T04')
      await new Promise(resolve => setTimeout(resolve, 10))
      const manual = await harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] } })
      expect(manual.status).toBe(409)
      expect((await hourly).status).toBe(200)
      const repeated = await createFetchHandler(harness.runtime)(request(), '2026-12-18T04')
      expect(await repeated.json()).toMatchObject({ ok: true, data: { skipped: true } })
      expect((await harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] } })).status).toBe(200)
      const save = vi.spyOn(harness.runtime.mentionsAsync!, 'upsertMany').mockRejectedValueOnce(new Error('BigQuery job chưa xác nhận hoàn tất'))
      expect((await harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] } })).status).toBe(500)
      expect((await harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] } })).status).toBe(409)
      objects.delete('social-listening/scan-lock.json')
      save.mockRestore()
      const abort = new AbortController()
      const interrupted = harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] }, signal: abort.signal })
      await new Promise(resolve => setTimeout(resolve, 10))
      abort.abort()
      expect((await interrupted).status).toBe(499)
      expect((await harness.callRoute('/api/social-listening/fetch', { method: 'POST', body: { sources: ['rss_news'] } })).status).toBe(409)
    } finally {
      if (previous === undefined) delete process.env.GCP_ACCESS_TOKEN; else process.env.GCP_ACCESS_TOKEN = previous
      await harness.dispose()
      await harness.storage.close()
    }
  })

  it('runs the real timer, keeps slot markers across restart, and runs the next slot', async () => {
    const previous = process.env.GCP_ACCESS_TOKEN
    process.env.GCP_ACCESS_TOKEN = 'test-token'
    const objects = new Map<string, string>()
    let next = 0
    const mock: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      if (init?.method === 'POST') {
        const name = url.searchParams.get('name')!
        if (objects.has(name)) return new Response('', { status: 412 })
        const generation = String(++next)
        objects.set(name, generation)
        return Response.json({ generation })
      }
      const name = decodeURIComponent(url.pathname.split('/o/')[1]!)
      if (objects.get(name) !== url.searchParams.get('ifGenerationMatch')) return new Response('', { status: 412 })
      objects.delete(name)
      return new Response(null, { status: 204 })
    }
    const harness = await createTestHarness({ scanCloud: true })
    const fetchSpy = vi.spyOn(harness.runtime.adapters.rss_news, 'fetch').mockResolvedValue({
      source: 'rss_news', items: [{ source: 'rss_news', channelType: 'press', publisher: 'VnExpress',
        url: 'https://vnexpress.net/risk', title: 'Khủng hoảng tại Phú Quốc', content: 'Tin mới',
        publishedAtRaw: new Date().toISOString() }],
    })
    let current = new Date('2026-12-18T04:00:00Z')
    let dispose: (() => void) | undefined
    const runtime: ListeningRuntime = {
      ...harness.runtime,
      config: { ...harness.runtime.config, enableBackgroundPoller: true, pollIntervalMinutes: 5 },
      actionEngine: undefined,
      scanCoordinator: new ScanCoordinator('bucket', mock),
      ctx: Object.assign(Object.create(harness.runtime.ctx) as Context, { effect(callback: () => () => void) { dispose = callback() }, on() { return () => {} } }),
    }
    const waitUntil = async (predicate: () => boolean) => {
      for (let n = 0; n < 100 && !predicate(); n++) await new Promise(resolve => setTimeout(resolve, 10))
      expect(predicate()).toBe(true)
    }
    try {
      startHourlyScan(runtime, { now: () => current, intervalMs: 10 })
      await waitUntil(() => objects.has('social-listening/scan-slots/5m-2026-12-18T04:00:00.000Z.json') && !objects.has('social-listening/scan-lock.json'))
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(await harness.runtime.workflow!.listAlerts()).toHaveLength(1)
      dispose?.()
      startHourlyScan(runtime, { now: () => current, intervalMs: 10 })
      await new Promise(resolve => setTimeout(resolve, 60))
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      current = new Date('2026-12-18T04:05:00Z')
      await waitUntil(() => objects.has('social-listening/scan-slots/5m-2026-12-18T04:05:00.000Z.json') && !objects.has('social-listening/scan-lock.json'))
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    } finally {
      dispose?.()
      if (previous === undefined) delete process.env.GCP_ACCESS_TOKEN; else process.env.GCP_ACCESS_TOKEN = previous
      await harness.dispose()
      await harness.storage.close()
    }
  })

  it('exercises happy paths for all 9 routes with cache-control: no-store', async () => {

    const webhookFetch = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch
    const harness = await createTestHarness({
      llmText: crisisPackJson,
      webhookUrl: 'https://hooks.slack.com/services/T000/B000/XXX',
      fetchMock: webhookFetch,
    })

    // 1. POST /fetch
    const fetchRes = await harness.callRoute('/api/social-listening/fetch', {
      method: 'POST',
      body: { sources: ['rss_news'], runTriage: false },
    })
    expect(fetchRes.status).toBe(200)
    expect(fetchRes.json.ok).toBe(true)
    expect((fetchRes.json.data as { inserted: number }).inserted).toBe(1)

    // 2. GET /overview
    const ovRes = await harness.callRoute('/api/social-listening/overview', { method: 'GET' })
    expect(ovRes.status).toBe(200)
    const ovData = ovRes.json.data as {
      kpis: { totalMentions: number; healthScore: number }
      mentions: Array<{ id: string }>
      dailySeries: unknown[]
    }
    expect(ovData.kpis.totalMentions).toBe(1)
    expect(ovData.dailySeries.length).toBe(1)
    const mentionId = ovData.mentions[0]!.id

    // 3. POST /override
    const ovrRes = await harness.callRoute('/api/social-listening/override', {
      method: 'POST',
      body: {
        mentionId,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'negative',
        crisisLevel: 2,
        socialCareTag: 'real_customer',
        note: 'Kiểm duyệt bởi Marcom',
      },
    })
    expect(ovrRes.status).toBe(200)
    expect((ovrRes.json.data as { override: { userOverridden: boolean } }).override.userOverridden).toBe(true)

    // 4. POST + GET /cases
    const createCaseRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'create',
        title: 'Sự vụ kiểm thử Phú Quốc',
        mentionIds: [mentionId],
        severity: 2,
      },
    })
    expect(createCaseRes.status).toBe(201)
    const createdCase = (createCaseRes.json.data as { case: { id: string } }).case
    expect(createdCase.id).toMatch(/^case-/)

    const listCasesRes = await harness.callRoute('/api/social-listening/cases', { method: 'GET' })
    expect(listCasesRes.status).toBe(200)
    expect((listCasesRes.json.data as { cases: unknown[] }).cases).toHaveLength(1)

    // 5. POST /ai-action (crisis_pack with saveToCase -> populates drafts & checklist)
    const aiRes = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: {
        action: 'crisis_pack',
        caseId: createdCase.id,
        mentionIds: [mentionId],
        saveToCase: true,
      },
    })
    expect(aiRes.status).toBe(200)
    expect((aiRes.json.data as { savedToCaseId: string }).savedToCaseId).toBe(createdCase.id)

    const updatedCasesRes = await harness.callRoute('/api/social-listening/cases', { method: 'GET' })
    const savedCase = (updatedCasesRes.json.data as { cases: Array<{ checklist: Array<{ id: string }>; drafts: unknown[] }> }).cases[0]!
    expect(savedCase.drafts).toHaveLength(1)
    expect(savedCase.checklist).toHaveLength(1)

    // Toggle checklist item
    const toggleRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'toggle_checklist',
        id: createdCase.id,
        checklistItemId: savedCase.checklist[0]!.id,
      },
    })
    expect(toggleRes.status).toBe(200)
    expect((toggleRes.json.data as { case: { checklist: Array<{ done: boolean }> } }).case.checklist[0]!.done).toBe(true)

    // 6. GET + POST /report
    const repGetRes = await harness.callRoute('/api/social-listening/report', {
      method: 'GET',
      query: '?dateFrom=2026-12-01&dateTo=2026-12-10&channelType=press',
    })
    expect(repGetRes.status).toBe(200)
    expect((repGetRes.json.data as { totals: { totalArticles: number } }).totals.totalArticles).toBe(1)

    const repPostRes = await harness.callRoute('/api/social-listening/report', {
      method: 'POST',
      body: { dateFrom: '2026-12-01', dateTo: '2026-12-10', channelType: 'press', saveDigest: true },
    })
    expect(repPostRes.status).toBe(200)
    expect((repPostRes.json.data as { savedDigest?: { id: string } }).savedDigest?.id).toMatch(/^digest-/)
    const saved = (repPostRes.json.data as { savedDigest: { title: string; markdown: string; html: string } }).savedDigest
    expect(saved.title).toBe('Báo cáo Lãnh đạo (01/12/2026 → 10/12/2026)')
    expect(saved.markdown).toContain('Khoảng ngày: 01/12/2026 → 10/12/2026')
    expect(saved.html).not.toMatch(/\d{4}-\d{2}-\d{2}/)

    // 7. GET + POST /watchlists
    const wlGetRes = await harness.callRoute('/api/social-listening/watchlists', { method: 'GET' })
    expect(wlGetRes.status).toBe(200)
    expect((wlGetRes.json.data as { watchlists: unknown[] }).watchlists.length).toBeGreaterThanOrEqual(2)

    const wlUpsertRes = await harness.callRoute('/api/social-listening/watchlists', {
      method: 'POST',
      body: {
        action: 'upsert',
        watchlist: {
          id: 'wl-custom',
          name: 'Cáp treo Hòn Thơm',
          keywords: ['Hòn Thơm'],
          excludeKeywords: [],
          sources: ['rss_news'],
          enabled: true,
          crisisNegativeRatio: 0.3,
          crisisSpikeMultiplier: 2,
        },
      },
    })
    expect(wlUpsertRes.status).toBe(200)
    expect((wlUpsertRes.json.data as { watchlists: Array<{ id: string }> }).watchlists.some((w) => w.id === 'wl-custom')).toBe(true)

    // 8. GET + POST /alert (dryRun -> real send -> mark_read)
    const dryAlertRes = await harness.callRoute('/api/social-listening/alert', {
      method: 'POST',
      body: {
        action: 'send_webhook',
        caseId: createdCase.id,
        level: 2,
        title: 'Cảnh báo thử nghiệm',
        summary: 'Tóm tắt sự vụ thử nghiệm',
        dryRun: true,
      },
    })
    expect(dryAlertRes.status).toBe(200)
    expect((dryAlertRes.json.data as { preview: string }).preview).toContain('CẢNH BÁO SỚM')
    expect((dryAlertRes.json.data as { webhookConfigured: boolean }).webhookConfigured).toBe(true)
    expect(webhookFetch).not.toHaveBeenCalled()

    const sendAlertRes = await harness.callRoute('/api/social-listening/alert', {
      method: 'POST',
      body: {
        action: 'send_webhook',
        caseId: createdCase.id,
        level: 2,
        title: 'Cảnh báo thử nghiệm',
        summary: 'Tóm tắt sự vụ thử nghiệm',
        dryRun: false,
      },
    })
    expect(sendAlertRes.status).toBe(200)
    expect((sendAlertRes.json.data as { webhookSent: boolean }).webhookSent).toBe(true)
    const alertId = (sendAlertRes.json.data as { alertId: string }).alertId

    const markReadRes = await harness.callRoute('/api/social-listening/alert', {
      method: 'POST',
      body: { action: 'mark_read', alertId },
    })
    expect(markReadRes.status).toBe(200)
    expect((markReadRes.json.data as { unreadCount: number }).unreadCount).toBe(0)

    // 9. GET + POST /backup
    const exportRes = await harness.callRoute('/api/social-listening/backup', { method: 'GET' })
    expect(exportRes.status).toBe(200)
    const bundle = exportRes.json.data
    const importRes = await harness.callRoute('/api/social-listening/backup', {
      method: 'POST',
      body: bundle,
    })
    expect(importRes.status).toBe(200)
    expect((importRes.json.data as { imported: Record<string, number> }).imported).toBeDefined()

    await harness.storage.close()
  })

  it('returns HTTP 400 on invalid payloads and blocks SSRF loopback webhooks', async () => {
    const harness = await createTestHarness({
      webhookUrl: 'http://127.0.0.1:8080/internal-hook',
    })

    const badOverview = await harness.callRoute('/api/social-listening/overview', {
      method: 'GET',
      query: '?dateFrom=not-a-date',
    })
    expect(badOverview.status).toBe(400)
    expect(badOverview.json.ok).toBe(false)
    expect(badOverview.json.error?.code).toBe('INVALID_INPUT')

    const badOverride = await harness.callRoute('/api/social-listening/override', {
      method: 'POST',
      body: { sentiment: 'invalid_value' },
    })
    expect(badOverride.status).toBe(400)
    expect(badOverride.json.error?.code).toBe('INVALID_INPUT')

    const badCase = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: { action: 'unknown_action' },
    })
    expect(badCase.status).toBe(400)

    const badBackup = await harness.callRoute('/api/social-listening/backup', {
      method: 'POST',
      body: { version: 999 },
    })
    expect(badBackup.status).toBe(400)

    const ssrfAlert = await harness.callRoute('/api/social-listening/alert', {
      method: 'POST',
      body: {
        action: 'send_webhook',
        level: 3,
        title: 'SSRF Test',
        summary: 'Should block loopback',
      },
    })
    expect(ssrfAlert.status).toBe(400)
    expect(ssrfAlert.json.ok).toBe(false)
    expect(ssrfAlert.json.error?.message).toContain('SSRF')

    await harness.storage.close()
  })

  it('cancels mid-flight fetch and ai-action cleanly via AbortSignal', async () => {
    const harness = await createTestHarness({
      rssFetchDelayMs: 200,
      llmDelayMs: 200,
    })

    const fetchAc = new AbortController()
    setTimeout(() => fetchAc.abort(), 30)
    const fetchRes = await harness.callRoute('/api/social-listening/fetch', {
      method: 'POST',
      body: { sources: ['rss_news'] },
      signal: fetchAc.signal,
    })
    expect(fetchRes.status).toBe(499)
    expect(fetchRes.json.error?.code).toBe('ABORTED')

    const aiAc = new AbortController()
    setTimeout(() => aiAc.abort(), 30)
    const aiRes = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'opportunity_brief', customContext: 'Phú Quốc' },
      signal: aiAc.signal,
    })
    expect(aiRes.status).toBe(499)
    expect(aiRes.json.error?.code).toBe('ABORTED')

    await harness.storage.close()
  })

  it('maintains two-way state consistency between HTTP API routes and listening_* Chat tools', async () => {
    const harness = await createTestHarness()
    const mention = normalizeMention(
      {
        source: 'rss_news',
        channelType: 'press',
        publisher: 'Tuổi Trẻ',
        publisherTier: 1,
        url: 'https://tuoitre.vn/phu-quoc-two-way-sync',
        title: 'Phú Quốc rà soát chất lượng dịch vụ du lịch',
        content: 'Nội dung bài viết kiểm thử đồng bộ hai chiều.',
        publishedAtRaw: '2026-12-09T08:00:00+07:00',
      },
      new Date('2026-12-09T10:00:00+07:00'),
    )
    harness.sqliteRepo.upsertMany([mention])
    harness.sqliteRepo.saveAnalysis([
      {
        id: mention.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'negative',
        crisisLevel: 2,
        topic: 'du lịch dịch vụ',
        summary: 'AI đánh giá ban đầu là tiêu cực Cấp 2.',
      },
    ])

    const manageCaseTool = createManageCaseTool(harness.runtime)
    const queryMentionsTool = createQueryMentionsTool(harness.runtime)
    const dailyReportTool = createDailyPressReportTool(harness.runtime)
    const execCtx = { signal: new AbortController().signal } as Parameters<typeof manageCaseTool.execute>[1]

    // A) Create case via Chat tool -> visible on Dashboard HTTP GET /cases & /overview
    const toolCreateRes = (await manageCaseTool.execute(
      { action: 'create', title: 'Case từ khung Chat', mentionIds: [mention.id], severity: 2 },
      execCtx,
    )) as { caseId: string }
    const httpCases = await harness.callRoute('/api/social-listening/cases', { method: 'GET' })
    expect(
      (httpCases.json.data as { cases: Array<{ id: string }> }).cases.some(
        (c) => c.id === toolCreateRes.caseId,
      ),
    ).toBe(true)

    // B) Create case via HTTP POST /cases -> visible in Chat tool listening_manage_case
    const httpCreate = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: { action: 'create', title: 'Case từ Dashboard', mentionIds: [mention.id], severity: 3 },
    })
    const httpCaseId = (httpCreate.json.data as { case: { id: string } }).case.id
    const toolListRes = (await manageCaseTool.execute({ action: 'list' }, execCtx)) as {
      cases: Array<{ id: string }>
    }
    expect(toolListRes.cases.some((c) => c.id === httpCaseId)).toBe(true)

    // C) Override sentiment via HTTP POST /override -> immediately reflected in Chat tools
    await harness.callRoute('/api/social-listening/override', {
      method: 'POST',
      body: {
        mentionId: mention.id,
        sentiment: 'positive',
        crisisLevel: 0,
        userOverridden: true,
      },
    })

    const toolQueryRes = (await queryMentionsTool.execute(
      { dateFrom: '2026-12-09', dateTo: '2026-12-09' },
      execCtx,
    )) as { items: Array<{ sentiment: string; crisisLevel: number }> }
    expect(toolQueryRes.items[0]?.sentiment).toBe('positive')
    expect(toolQueryRes.items[0]?.crisisLevel).toBe(0)

    const toolReportRes = (await dailyReportTool.execute(
      { dateFrom: '2026-12-09', dateTo: '2026-12-09' },
      execCtx,
    )) as { totals: { positive: number; negative: number } }
    expect(toolReportRes.totals.positive).toBe(1)
    expect(toolReportRes.totals.negative).toBe(0)

    await harness.storage.close()
  })

  it('clamps Crisis Case severity to minimum 1 on create (HTTP & tool) and deletes cases cleanly', async () => {
    const harness = await createTestHarness()
    const manageCaseTool = createManageCaseTool(harness.runtime)
    const execCtx = { signal: new AbortController().signal } as Parameters<typeof manageCaseTool.execute>[1]

    // HTTP create with severity: 0 -> clamped to 1
    const httpCreate = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'create',
        title: 'Sự vụ kiểm thử clamp severity 0',
        mentionIds: [seedArticle(harness, 'clamp-http')],
        severity: 0,
      },
    })
    expect(httpCreate.status).toBe(201)
    expect(httpCreate.json.ok).toBe(true)
    const createdHttpCase = (httpCreate.json.data as { case: { id: string; severity: number } }).case
    expect(createdHttpCase.severity).toBe(1)

    // Tool create with severity: 0 -> clamped to 1
    const toolCreate = (await manageCaseTool.execute(
      { action: 'create', title: 'Tool case clamp severity 0', mentionIds: [seedArticle(harness, 'clamp-tool')], severity: 0 },
      execCtx,
    )) as { caseId: string; cases: Array<{ id: string; severity: number }> }
    const createdToolCase = toolCreate.cases.find((c) => c.id === toolCreate.caseId)
    expect(createdToolCase?.severity).toBe(1)

    // HTTP delete using caseId -> returns { deleted: true, id } and removes case
    const delRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'delete',
        caseId: createdHttpCase.id,
      },
    })
    expect(delRes.status).toBe(200)
    expect(delRes.json.ok).toBe(true)
    const delData = delRes.json.data as { deleted: boolean; id: string; cases: Array<{ id: string }> }
    expect(delData.deleted).toBe(true)
    expect(delData.id).toBe(createdHttpCase.id)
    expect(delData.cases.some((c) => c.id === createdHttpCase.id)).toBe(false)

    // Verify GET /cases no longer contains the deleted case
    const afterList = await harness.callRoute('/api/social-listening/cases', { method: 'GET' })
    const remaining = (afterList.json.data as { cases: Array<{ id: string }> }).cases
    expect(remaining.some((c) => c.id === createdHttpCase.id)).toBe(false)
    expect(remaining.some((c) => c.id === toolCreate.caseId)).toBe(true)

    await harness.storage.close()
  })

  it('updates case checklist via POST /cases action=update with at most 1 getCase + 1 upsertCase and zero listCases', async () => {
    const harness = await createTestHarness()

    const createRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'create',
        title: 'Sự vụ kiểm thử checklist batch update',
        mentionIds: [seedArticle(harness, 'checklist-batch')],
        severity: 2,
        checklist: [
          { id: 'chk-a', window: '0–2h', department: 'Marcom', action: 'Kiểm tra nguồn tin', done: false },
          { id: 'chk-b', window: '2–6h', department: 'Vận hành', action: 'Xác minh hiện trường', done: false },
        ],
      },
    })
    expect(createRes.status).toBe(201)
    const created = (createRes.json.data as { case: { id: string; checklist: Array<{ id: string; window: string; department: string; action: string; done: boolean }> } }).case

    const workflow = harness.runtime.workflow!
    const getCaseSpy = vi.spyOn(workflow, 'getCase')
    const upsertCaseSpy = vi.spyOn(workflow, 'upsertCase')
    const listCasesSpy = vi.spyOn(workflow, 'listCases')

    const nextChecklist = created.checklist.map((item) => ({
      ...item,
      done: true,
      updatedAt: '2026-12-10T08:00:00Z',
    }))

    const updateRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'update',
        id: created.id,
        checklist: nextChecklist,
      },
    })

    expect(updateRes.status).toBe(200)
    expect(updateRes.json.ok).toBe(true)
    const updateData = updateRes.json.data as {
      case: { id: string; checklist: Array<{ id: string; done: boolean }> }
      cases?: unknown
    }
    expect(updateData.case.id).toBe(created.id)
    expect(updateData.case.checklist.every((i) => i.done)).toBe(true)
    expect(updateData.cases).toBeUndefined()
    expect(getCaseSpy).toHaveBeenCalledTimes(1)
    expect(upsertCaseSpy).toHaveBeenCalledTimes(1)
    expect(listCasesSpy).toHaveBeenCalledTimes(0)

    await harness.storage.close()
  })

  it('supports v0.3.0 checklist_action (create_watchlist & exec_brief) and spread_radar + attach_mentions', async () => {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>Làm rõ vụ nhóm người Bangladesh lưu trú trái phép tại Phú Quốc - Tuổi Trẻ</title>
          <link>https://tuoitre.vn/bangladesh-phu-quoc-moi.htm</link>
          <pubDate>Thu, 10 Dec 2026 09:00:00 +0700</pubDate>
          <source>Tuổi Trẻ</source>
          <description>Công an Kiên Giang mở rộng xác minh vụ Bangladesh lưu trú trái phép ở Phú Quốc.</description>
        </item>
        <item>
          <title>Phú Quốc đẩy nhanh hạ tầng APEC 2027 - VnExpress</title>
          <link>https://vnexpress.net/phu-quoc-apec-unrelated.html</link>
          <pubDate>Thu, 10 Dec 2026 08:00:00 +0700</pubDate>
          <source>VnExpress</source>
          <description>Các dự án giao thông trọng điểm tại Phú Quốc đang tăng tốc.</description>
        </item>
      </channel></rss>`

    const mockFetch = vi.fn(async () => new Response(rssXml, { status: 200 })) as unknown as typeof fetch
    const execBriefJson = JSON.stringify({
      title: 'Tin nhanh 30s gửi Ban Lãnh đạo',
      summary: '5 gạch đầu dòng báo cáo nhanh cho BGĐ.',
      contentMarkdown: '• Vụ việc: Người Bangladesh ở lại Phú Quốc trái phép',
      copyText: '[TIN NHANH 30S] Người Bangladesh ở lại Phú Quốc trái phép',
    })

    const harness = await createTestHarness({
      llmText: execBriefJson,
      fetchMock: mockFetch,
    })

    // Seed initial linked mention
    const linkedMention = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      publisherTier: 1,
      url: 'https://vnexpress.net/bangladesh-phu-quoc-goc.html',
      title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
      content: 'Cơ quan chức năng khởi tố vụ công dân Bangladesh lưu trú trái phép tại Phú Quốc.',
      publishedAtRaw: '2026-12-09T10:00:00+07:00',
    })
    await harness.storage.mentions.upsertMany([linkedMention])

    // Create case with PR + Leadership checklist items
    const createRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'create',
        title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
        mentionIds: [linkedMention.id],
        severity: 2,
        checklist: [
          { id: 'chk-pr', window: '0–1 giờ', department: 'Truyền thông PR', action: 'Theo dõi từ khóa vụ việc', done: false },
          { id: 'chk-bgd', window: '1–4 giờ', department: 'Ban Lãnh đạo', action: 'Báo cáo nhanh trình BGĐ', done: false },
        ],
      },
    })
    expect(createRes.status).toBe(201)
    const createdCase = (createRes.json.data as { case: { id: string } }).case

    // 1. checklist_action: create_watchlist
    const wlActionRes = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: {
        action: 'checklist_action',
        caseId: createdCase.id,
        checklistItemId: 'chk-pr',
        kind: 'create_watchlist',
      },
    })
    expect(wlActionRes.status).toBe(200)
    const wlActionData = wlActionRes.json.data as {
      checklistOutput: {
        kind: string
        watchlistCreated?: { id: string; name: string; keywords: string[]; fetchedCount: number }
      }
      case: { drafts: Array<{ kind: string; checklistItemId?: string }> }
    }
    expect(wlActionData.checklistOutput.kind).toBe('create_watchlist')
    expect(wlActionData.checklistOutput.watchlistCreated?.id).toMatch(/^case-wl-/)
    const createdKeywords = wlActionData.checklistOutput.watchlistCreated?.keywords ?? []
    expect(createdKeywords.length).toBeGreaterThanOrEqual(2)
    for (const kw of createdKeywords) {
      expect(kw.trim().split(/\s+/).length).toBeGreaterThanOrEqual(2)
      expect(kw.toLowerCase()).not.toBe('chức')
    }
    expect(wlActionData.case.drafts.some((d) => d.kind === 'checklist_action' && d.checklistItemId === 'chk-pr')).toBe(true)

    const allWatchlists = await harness.storage.workflow.listWatchlists()
    expect(allWatchlists.some((w) => w.id === wlActionData.checklistOutput.watchlistCreated?.id)).toBe(true)

    // 2. checklist_action: exec_brief
    const briefRes = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: {
        action: 'checklist_action',
        caseId: createdCase.id,
        checklistItemId: 'chk-bgd',
        kind: 'exec_brief',
      },
    })
    expect(briefRes.status).toBe(200)
    const briefData = briefRes.json.data as {
      checklistOutput: { kind: string; copyText: string }
      case: { drafts: Array<{ kind: string; checklistItemId?: string }> }
    }
    expect(briefData.checklistOutput.kind).toBe('exec_brief')
    expect(briefData.checklistOutput.copyText).toContain('TIN NHANH 30S')
    expect(briefData.case.drafts.some((d) => d.kind === 'checklist_action' && d.checklistItemId === 'chk-bgd')).toBe(true)

    // 3. cases action=spread_radar
    const radarRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'spread_radar',
        caseId: createdCase.id,
      },
    })
    expect(radarRes.status).toBe(200)
    const radarData = radarRes.json.data as {
      radar: {
        totalRelated: number
        alreadyLinkedCount: number
        newlyDiscoveredCount: number
        trend: string
        matchedMentions: Array<{ id: string; url: string; title: string; alreadyLinked: boolean }>
      }
      discoveredMentions: Array<{ id: string; url: string; title: string }>
    }
    expect(radarData.radar.totalRelated).toBe(2)
    expect(radarData.radar.alreadyLinkedCount).toBe(1)
    expect(radarData.radar.newlyDiscoveredCount).toBe(1)
    expect(radarData.radar.trend).toBe('surging')
    expect(radarData.discoveredMentions).toHaveLength(1)
    expect(radarData.discoveredMentions[0]!.url).toContain('tuoitre.vn')

    // 4. cases action=attach_mentions
    const attachRes = await harness.callRoute('/api/social-listening/cases', {
      method: 'POST',
      body: {
        action: 'attach_mentions',
        caseId: createdCase.id,
        mentions: radarData.discoveredMentions,
      },
    })
    expect(attachRes.status).toBe(200)
    const attachData = attachRes.json.data as {
      attachedCount: number
      case: { mentionIds: string[]; drafts: Array<{ kind: string; data: { newlyDiscoveredCount?: number } }> }
    }
    expect(attachData.attachedCount).toBe(1)
    expect(attachData.case.mentionIds).toHaveLength(2)
    const savedRadarDraft = attachData.case.drafts.find((d) => d.kind === 'spread_radar')
    expect(savedRadarDraft?.data.newlyDiscoveredCount).toBe(0)

    // 5. POST /override with action='delete_mentions'
    const badDeleteRes = await harness.callRoute('/api/social-listening/override', {
      method: 'POST',
      body: { action: 'delete_mentions', mentionIds: [] },
    })
    expect(badDeleteRes.status).toBe(400)
    expect(badDeleteRes.json.error?.code).toBe('INVALID_INPUT')

    const junkMention = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/thu-tuong-israel-nham-chuc.html',
      title: 'Thủ tướng Israel nhậm chức',
      content: 'Tin quốc tế không liên quan.',
      publishedAtRaw: '2026-12-10T10:00:00+07:00',
    })
    await harness.storage.mentions.upsertMany([junkMention])
    await harness.storage.workflow.upsertOverride({
      mentionId: junkMention.id,
      isRelevant: false,
      userOverridden: true,
      updatedAt: '2026-12-10T10:05:00+07:00',
    })

    const deleteRes = await harness.callRoute('/api/social-listening/override', {
      method: 'POST',
      body: { action: 'delete_mentions', mentionIds: [junkMention.id] },
    })
    expect(deleteRes.status).toBe(200)
    expect(deleteRes.json.ok).toBe(true)
    expect(deleteRes.json.data).toEqual({
      deletedCount: 1,
      mentionIds: [junkMention.id],
    })
    expect(await harness.storage.mentions.getByIds([junkMention.id])).toHaveLength(0)
    expect(await harness.storage.workflow.getOverride(junkMention.id)).toBeUndefined()

    await harness.storage.close()
  })
})

describe('Hồ sơ sự vụ flow routes', () => {
  type Harness = Awaited<ReturnType<typeof createTestHarness>>
  const CASES = '/api/social-listening/cases'

  async function createCase(harness: Harness, key: string, extra: Record<string, unknown> = {}) {
    const res = await harness.callRoute(CASES, {
      method: 'POST',
      body: { action: 'create', title: `Hồ sơ ${key}`, mentionIds: [seedArticle(harness, key)], severity: 2, ...extra },
    })
    expect(res.status).toBe(201)
    return (res.json.data as { case: { id: string; mentionIds: string[]; flow?: { step: string } } }).case
  }

  async function loadCase(harness: Harness, id: string) {
    const res = await harness.callRoute(CASES, { query: `?caseId=${id}` })
    expect(res.status).toBe(200)
    return res.json.data as {
      case: {
        id: string
        status: string
        assignee?: string
        drafts: unknown[]
        alertIds: string[]
        flow: {
          step: string
          closedAt?: string
          tasks: Array<{ id: string; title: string; done: boolean }>
          log: Array<{ kind: string; actor: string; text: string }>
        }
      }
      articles: Array<{ id: string; hasFullText: boolean }>
    }
  }

  async function flowOp(harness: Harness, id: string, flow: Record<string, unknown>) {
    return harness.callRoute(CASES, { method: 'POST', body: { action: 'flow', caseId: id, flow } })
  }

  it('refuses to create a case without stored articles', async () => {
    const harness = await createTestHarness()
    const none = await harness.callRoute(CASES, { method: 'POST', body: { action: 'create', title: 'Không bài' } })
    expect(none.status).toBe(400)
    const unknown = await harness.callRoute(CASES, {
      method: 'POST',
      body: { action: 'create', title: 'Bài lạ', mentionIds: ['khong-ton-tai'] },
    })
    expect(unknown.status).toBe(400)
    expect(((await harness.callRoute(CASES)).json.data as { cases: unknown[] }).cases).toHaveLength(0)
    await harness.storage.close()
  })

  it('opens a case stored before v0.5 (title and outlet only, legacy status) at the right step', async () => {
    const harness = await createTestHarness()
    const ids = Array.from({ length: 13 }, (_, i) => seedArticle(harness, `old-${i}`))
    await harness.storage.workflow!.upsertCase({
      id: 'case-legacy',
      title: 'Hồ sơ đã lưu từ bản cũ',
      summary: 'Tóm tắt cũ',
      status: 'pending_approval',
      severity: 2,
      mentionIds: ids,
      checklist: [],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-01T08:00:00+07:00',
      updatedAt: '2026-12-02T08:00:00+07:00',
    })
    const detail = await loadCase(harness, 'case-legacy')
    expect(detail.articles).toHaveLength(13)
    expect(detail.articles.every((a) => !a.hasFullText)).toBe(true)
    expect(detail.case.flow.step).toBe('issue')
    // The stored copy is not rewritten by merely viewing it.
    expect((await harness.storage.workflow!.getCase('case-legacy'))?.flow).toBeUndefined()
    await harness.storage.close()
  })

  it('walks a case through the five steps and records who did what', async () => {
    const harness = await createTestHarness()
    const created = await createCase(harness, 'walk')
    expect(created.flow?.step).toBe('triage')

    const dismissNoReason = await flowOp(harness, created.id, { op: 'decide_triage', decision: 'dismiss' })
    expect(dismissNoReason.status).toBe(409)

    expect((await flowOp(harness, created.id, { op: 'decide_triage', decision: 'open' })).status).toBe(200)
    expect((await loadCase(harness, created.id)).case.flow.step).toBe('issue')

    const early = await flowOp(harness, created.id, { op: 'confirm_issue' })
    expect(early.status).toBe(409)

    const decided = await flowOp(harness, created.id, { op: 'decide_response', option: 'watch' })
    expect(decided.status).toBe(200)
    await flowOp(harness, created.id, { op: 'add_task', title: 'Gọi báo xác minh', assignee: 'Bình', due: '2026-12-13' })
    const afterTask = await loadCase(harness, created.id)
    expect(afterTask.case.flow.tasks).toHaveLength(1)

    const refused = await flowOp(harness, created.id, { op: 'close' })
    expect(refused.status).toBe(409)
    const closed = await flowOp(harness, created.id, { op: 'close', acknowledgeOpenTasks: true })
    expect(closed.status).toBe(200)

    const final = await loadCase(harness, created.id)
    expect(final.case.status).toBe('resolved')
    expect(final.case.flow.closedAt).toBeTruthy()
    expect(final.case.flow.log.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['created', 'triage', 'decision', 'task', 'close']),
    )
    expect(final.case.flow.log.every((e) => e.actor.length > 0)).toBe(true)

    expect((await flowOp(harness, created.id, { op: 'reopen' })).status).toBe(200)
    expect((await loadCase(harness, created.id)).case.status).toBe('verifying')
    await harness.storage.close()
  })

  it('does not undo status or person-in-charge edits made while AI drafting runs', async () => {
    const harness = await createTestHarness({ llmDelayMs: 250, llmText: crisisPackJson })
    const created = await createCase(harness, 'race')
    const drafting = harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'crisis_pack', caseId: created.id, mentionIds: created.mentionIds, saveToCase: true },
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    const edit = await harness.callRoute(CASES, {
      method: 'POST',
      body: { action: 'update', id: created.id, status: 'mitigating', assignee: 'Lan' },
    })
    expect(edit.status).toBe(200)
    expect((await drafting).status).toBe(200)

    const after = await loadCase(harness, created.id)
    expect(after.case.status).toBe('mitigating')
    expect(after.case.assignee).toBe('Lan')
    expect(after.case.drafts).toHaveLength(1)
    await harness.storage.close()
  })

  it('clears the person in charge when the field is emptied', async () => {
    const harness = await createTestHarness()
    const created = await createCase(harness, 'owner', { assignee: 'Lan' })
    expect((await loadCase(harness, created.id)).case.assignee).toBe('Lan')

    for (const cleared of ['', null, '   ']) {
      await harness.callRoute(CASES, { method: 'POST', body: { action: 'update', id: created.id, assignee: 'Lan' } })
      const res = await harness.callRoute(CASES, {
        method: 'POST',
        body: { action: 'update', id: created.id, assignee: cleared },
      })
      expect(res.status).toBe(200)
      expect((await loadCase(harness, created.id)).case.assignee).toBeUndefined()
    }

    await harness.callRoute(CASES, { method: 'POST', body: { action: 'update', id: created.id, assignee: 'Lan' } })
    await harness.callRoute(CASES, { method: 'POST', body: { action: 'update', id: created.id, summary: 'Chỉ đổi tóm tắt' } })
    expect((await loadCase(harness, created.id)).case.assignee).toBe('Lan')
    await harness.storage.close()
  })

  it('logs a webhook preview without sending and without recording an alert on the case', async () => {
    const fetchMock = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch
    const harness = await createTestHarness({ webhookUrl: 'https://example.invalid/hook', fetchMock })
    const created = await createCase(harness, 'alert')
    const res = await harness.callRoute('/api/social-listening/alert', {
      method: 'POST',
      body: {
        action: 'send_webhook',
        caseId: created.id,
        level: 2,
        title: 'Thử nghiệm',
        summary: 'Chỉ xem trước',
        dryRun: true,
      },
    })
    expect(res.status).toBe(200)
    expect((res.json.data as { webhookSent: boolean }).webhookSent).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await loadCase(harness, created.id)).case.alertIds).toEqual([])
    await harness.storage.close()
  })

  it('returns true totalMentions (125), full sentiment breakdown, and dateRange when limit=80', async () => {
    const harness = await createTestHarness()
    const sentiments: Array<'positive' | 'neutral' | 'negative'> = ['positive', 'neutral', 'negative']
    const records: MentionRecord[] = []
    for (let i = 0; i < 125; i += 1) {
      const day = String(1 + (i % 14)).padStart(2, '0')
      const hour = String(8 + (i % 10)).padStart(2, '0')
      const minute = String(i % 60).padStart(2, '0')
      const dateStr = `2026-12-${day}`
      records.push({
        id: `m-bulk-${i}`,
        source: 'rss_news',
        channelType: i % 3 === 0 ? 'social' : 'press',
        publisher: `Báo ${i % 5}`,
        publisherTier: ((i % 3) + 1) as 1 | 2 | 3,
        url: `https://example.com/bulk/${i}`,
        canonicalUrl: `https://example.com/bulk/${i}`,
        title: `Tin Phú Quốc số ${i}`,
        content: `Nội dung chi tiết bài số ${i} về Phú Quốc.`,
        mediaType: 'none',
        mediaText: '',
        publishedAt: `${dateStr}T${hour}:${minute}:00+07:00`,
        publishedDate: dateStr,
        dateUncertain: false,
        collectedAt: '2026-12-14T10:00:00+07:00',
        readCount: null,
        engagementTotal: i * 5,
        metricSource: 'unavailable',
        analysisStatus: 'analyzed',
        isRelevant: true,
        isOldRecycled: false,
        sentiment: sentiments[i % 3]!,
        crisisLevel: 0,
        topic: 'Phú Quốc',
        eventClusterId: null,
        summary: `Tóm tắt ${i}`,
      })
    }
    await harness.storage.mentions.upsertMany(records)

    const res = await harness.callRoute('/api/social-listening/overview', { query: '?limit=80' })
    expect(res.status).toBe(200)
    const data = res.json.data as {
      kpis: {
        totalMentions: number
        displayedMentions: number
        positive: number
        neutral: number
        negative: number
      }
      dateRange: {
        earliestPublishedAt: string | null
        latestPublishedAt: string | null
        filterDateFrom: string | null
        filterDateTo: string | null
      }
      dailySeries: Array<{ date: string; total: number }>
      mentions: MentionRecord[]
    }

    expect(data.kpis.totalMentions).toBe(125)
    expect(data.kpis.displayedMentions).toBe(80)
    expect(data.mentions).toHaveLength(80)
    expect(data.kpis.positive + data.kpis.neutral + data.kpis.negative).toBe(125)
    expect(data.dailySeries.reduce((sum, pt) => sum + pt.total, 0)).toBe(125)
    expect(data.dateRange.earliestPublishedAt).toMatch(/^2026-12-01T/)
    expect(data.dateRange.latestPublishedAt).toMatch(/^2026-12-14T/)
    expect(data.dateRange.filterDateFrom).toBeNull()
    expect(data.dateRange.filterDateTo).toBeNull()

    // Filter by dateFrom / dateTo
    const filteredRes = await harness.callRoute('/api/social-listening/overview', {
      query: '?dateFrom=2026-12-05&dateTo=2026-12-07&limit=80',
    })
    expect(filteredRes.status).toBe(200)
    const filtered = filteredRes.json.data as typeof data
    const expectedFiltered = records.filter(
      (r) => r.publishedDate >= '2026-12-05' && r.publishedDate <= '2026-12-07',
    ).length
    expect(filtered.kpis.totalMentions).toBe(expectedFiltered)
    expect(filtered.mentions).toHaveLength(expectedFiltered)
    expect(filtered.dateRange.filterDateFrom).toBe('2026-12-05')
    expect(filtered.dateRange.filterDateTo).toBe('2026-12-07')
    expect(filtered.dateRange.earliestPublishedAt).toMatch(/^2026-12-05T/)
    expect(filtered.dateRange.latestPublishedAt).toMatch(/^2026-12-07T/)

    await harness.storage.close()
  })

  it('forwards sinceHours=168 to POST /fetch with elevated default limit (100) and dd/MM/yyyy window in message', async () => {
    const harness = await createTestHarness()
    const spy = vi.spyOn(harness.runtime.adapters.rss_news, 'fetch')

    const res = await harness.callRoute('/api/social-listening/fetch', {
      method: 'POST',
      body: { sinceHours: 168, runTriage: false },
    })
    expect(res.status).toBe(200)
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        sinceHours: 168,
        limit: 100,
      }),
    )
    const data = res.json.data as { message: string }
    expect(data.message).toContain('7 ngày qua')
    expect(data.message).toMatch(/\d{2}\/\d{2}\/\d{4}\s–\s\d{2}\/\d{2}\/\d{4}/)

    await harness.storage.close()
  })

  it('triages 35 pending mentions across 2 rolling batches (20 + 15) with zero duplicates and accurate remainingPending', async () => {
    const harness = await createTestHarness()
    const baseTime = new Date('2026-12-14T10:00:00+07:00').getTime()
    const records = Array.from({ length: 35 }, (_, idx) => {
      const n = idx + 1
      return normalizeMention({
        source: 'rss_news',
        channelType: 'press',
        publisher: 'VnExpress',
        url: `https://vnexpress.net/rolling-${n}.html`,
        title: `Tin Phú Quốc APEC rolling ${n}`,
        content: `Nội dung chi tiết bài viết Phú Quốc APEC số ${n}.`,
        publishedAtRaw: new Date(baseTime - idx * 60_000).toISOString(),
      })
    })
    await harness.storage.mentions.upsertMany(records)

    const seenBatches: string[][] = []
    vi.spyOn(harness.runtime.actionEngine!, 'triageBatch').mockImplementation(async (input) => {
      const cap = input.maxBatchSize ?? 20
      const slice = input.mentions.slice(0, cap)
      seenBatches.push(slice.map((m) => m.id))
      return {
        analyzed: slice.length,
        skippedUserOverridden: 0,
        items: slice.map((m, idx) => ({
          id: m.id,
          isRelevant: true,
          isOldRecycled: false,
          sentiment: idx % 3 === 0 ? 'positive' : idx % 3 === 1 ? 'neutral' : 'negative',
          crisisLevel: 0,
          topic: 'hạ tầng APEC',
          summary: `Tóm tắt ${m.title}`,
        })),
      }
    })

    const batch1Res = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'triage_batch', maxBatchSize: 20 },
    })
    expect(batch1Res.status).toBe(200)
    const b1 = (batch1Res.json.data as { triageBatch: { analyzed: number; remainingPending: number } }).triageBatch
    expect(b1.analyzed).toBe(20)
    expect(b1.remainingPending).toBe(15)

    const batch2Res = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'triage_batch', maxBatchSize: 20 },
    })
    expect(batch2Res.status).toBe(200)
    const b2 = (batch2Res.json.data as { triageBatch: { analyzed: number; remainingPending: number } }).triageBatch
    expect(b2.analyzed).toBe(15)
    expect(b2.remainingPending).toBe(0)

    expect(seenBatches).toHaveLength(2)
    expect(seenBatches[0]).toHaveLength(20)
    expect(seenBatches[1]).toHaveLength(15)
    const allTriaged = [...seenBatches[0]!, ...seenBatches[1]!]
    expect(new Set(allTriaged).size).toBe(35)

    await harness.storage.close()
  })

  it('prevents re-triaging across rolling batches even when base saveAnalysis fails (BigQuery streaming buffer fallback via overrides)', async () => {
    const harness = await createTestHarness()
    const baseTime = new Date('2026-12-14T10:00:00+07:00').getTime()
    const records = Array.from({ length: 35 }, (_, idx) => {
      const n = idx + 1
      return normalizeMention({
        source: 'rss_news',
        channelType: 'press',
        publisher: 'Tuổi Trẻ',
        url: `https://tuoitre.vn/bq-buffer-${n}.html`,
        title: `Tin Sun Group Phú Quốc ${n}`,
        content: `Nội dung bài báo Sun Group Phú Quốc ${n}.`,
        publishedAtRaw: new Date(baseTime - idx * 60_000).toISOString(),
      })
    })
    await harness.storage.mentions.upsertMany(records)

    // Simulate BigQuery streaming buffer rejecting DML UPDATE/MERGE on recently inserted rows
    vi.spyOn(harness.runtime.mentionsAsync!, 'saveAnalysis').mockRejectedValue(
      new Error('UPDATE or DELETE statement over table gaip_sl_mentions would affect rows in the streaming buffer'),
    )

    const seenBatches: string[][] = []
    vi.spyOn(harness.runtime.actionEngine!, 'triageBatch').mockImplementation(async (input) => {
      const cap = input.maxBatchSize ?? 20
      const slice = input.mentions.slice(0, cap)
      seenBatches.push(slice.map((m) => m.id))
      return {
        analyzed: slice.length,
        skippedUserOverridden: 0,
        items: slice.map((m) => ({
          id: m.id,
          isRelevant: true,
          isOldRecycled: false,
          sentiment: 'positive',
          crisisLevel: 0,
          topic: 'thương hiệu',
          summary: `AI fallback summary ${m.title}`,
        })),
      }
    })

    const b1Res = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'triage_batch', maxBatchSize: 20 },
    })
    expect(b1Res.status).toBe(200)
    const b1 = (b1Res.json.data as { triageBatch: { analyzed: number; remainingPending: number } }).triageBatch
    expect(b1.analyzed).toBe(20)
    expect(b1.remainingPending).toBe(15)

    const b2Res = await harness.callRoute('/api/social-listening/ai-action', {
      method: 'POST',
      body: { action: 'triage_batch', maxBatchSize: 20 },
    })
    expect(b2Res.status).toBe(200)
    const b2 = (b2Res.json.data as { triageBatch: { analyzed: number; remainingPending: number } }).triageBatch
    expect(b2.analyzed).toBe(15)
    expect(b2.remainingPending).toBe(0)

    const overlap = seenBatches[0]!.filter((id) => seenBatches[1]!.includes(id))
    expect(overlap).toHaveLength(0)
    expect(new Set([...seenBatches[0]!, ...seenBatches[1]!]).size).toBe(35)

    // Overview KPI reflects 0 pending and 35 positive via effectiveMentions (overrides applied)
    const ovRes = await harness.callRoute('/api/social-listening/overview')
    expect(ovRes.status).toBe(200)
    const ov = ovRes.json.data as { kpis: { pending: number; positive: number; totalMentions: number } }
    expect(ov.kpis.totalMentions).toBe(35)
    expect(ov.kpis.pending).toBe(0)
    expect(ov.kpis.positive).toBe(35)

    await harness.storage.close()
  })

  it('auto-triages newly fetched mentions in chunks of 20 when POST /fetch runs with runTriage: true', async () => {
    const harness = await createTestHarness()
    const baseTime = new Date('2026-12-14T11:00:00+07:00').getTime()
    vi.spyOn(harness.runtime.adapters.rss_news, 'fetch').mockResolvedValue({
      source: 'rss_news',
      items: Array.from({ length: 25 }, (_, idx) => ({
        source: 'rss_news' as const,
        channelType: 'press' as const,
        publisher: 'VnExpress',
        url: `https://vnexpress.net/auto-triage-${idx + 1}.html`,
        title: `Tin mới Phú Quốc ${idx + 1}`,
        content: `Nội dung tin mới Phú Quốc số ${idx + 1}.`,
        publishedAtRaw: new Date(baseTime - idx * 60_000).toISOString(),
      })),
    })

    const chunkSizes: number[] = []
    vi.spyOn(harness.runtime.actionEngine!, 'triageBatch').mockImplementation(async (input) => {
      chunkSizes.push(input.mentions.length)
      return {
        analyzed: input.mentions.length,
        skippedUserOverridden: 0,
        items: input.mentions.map((m) => ({
          id: m.id,
          isRelevant: true,
          isOldRecycled: false,
          sentiment: 'neutral',
          crisisLevel: 0,
          topic: 'du lịch dịch vụ',
          summary: `Tóm tắt ${m.title}`,
        })),
      }
    })

    const res = await harness.callRoute('/api/social-listening/fetch', {
      method: 'POST',
      body: { sinceHours: 48, runTriage: true },
    })
    expect(res.status).toBe(200)
    const data = res.json.data as {
      fetched: number
      inserted: number
      analyzed: number
      remainingPending: number
      message: string
    }
    expect(data.fetched).toBe(25)
    expect(data.inserted).toBe(25)
    expect(data.analyzed).toBe(25)
    expect(data.remainingPending).toBe(0)
    expect(chunkSizes).toEqual([20, 5])
    expect(data.message).toContain('AI đã phân tích 25 bài')

    await harness.storage.close()
  })
})
