import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { RssNewsAdapter } from '../src/adapters/rss-news.ts'
import type { AdapterFetchResult, MentionSourceAdapter } from '../src/adapters/types.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import { runPollerCycle } from '../src/scheduler/poller.ts'
import { defaultSkillsRoot, registerListeningSkills } from '../src/skills-provider.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import { createListeningTools } from '../src/tools/index.ts'
import type { MentionSource, PluginConfig } from '../src/types.ts'

const RECENT_PUB_DATE = new Date(Date.now() - 30 * 60 * 1000).toUTCString()
const RECENT_DATE_VN = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)

const MOCK_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Phú Quốc đẩy nhanh hạ tầng APEC 2027</title>
    <link>https://vnexpress.net/phu-quoc-apec-test.html</link>
    <description>Tiến độ hạ tầng Phú Quốc đạt kết quả tích cực.</description>
    <pubDate>${RECENT_PUB_DATE}</pubDate>
  </item>
  <item>
    <title>Khách phản ánh chặt chém giá dịch vụ tại Phú Quốc</title>
    <link>https://tuoitre.vn/phu-quoc-chat-chem-test.html</link>
    <description>Sự cố chặt chém du khách gây bức xúc trên mạng xã hội.</description>
    <pubDate>${RECENT_PUB_DATE}</pubDate>
  </item>
</channel></rss>`

function makeExec(signal?: AbortSignal): ToolRunContext {
  return {
    signal: signal ?? new AbortController().signal,
    callId: 'call-test-1',
    rootCallId: 'call-test-1',
    token: 'tok-test',
    deferContext() {},
    concludeTurn() {},
  } as unknown as ToolRunContext
}

function makeStubAdapter(source: MentionSource): MentionSourceAdapter {
  return {
    source,
    async fetch(): Promise<AdapterFetchResult> {
      return { source, items: [], skipped: true }
    },
  }
}

function makeDefaultConfig(): PluginConfig {
  return {
    apifyTokenEnv: 'APIFY_API_TOKEN',
    smccKeyEnv: 'SMCC_API_KEY',
    socialheatKeyEnv: 'SOCIALHEAT_API_KEY',
    webhookUrlEnv: 'TEST_CRISIS_WEBHOOK_URL',
    pollIntervalMinutes: 15,
    enableBackgroundPoller: false,
    crisisNegativeThreshold: 0.35,
    crisisSpikeMultiplier: 2.5,
    enabledSources: ['rss_news'],
    apifyActorIds: [],
    smccBaseUrl: '',
    socialheatBaseUrl: '',
    dataDir: '',
  }
}

describe('All 7 tools, skills provider & poller', () => {
  let repo: SqliteMentionRepository | undefined

  afterEach(() => {
    repo?.close()
    repo = undefined
    delete process.env.TEST_CRISIS_WEBHOOK_URL
  })

  it('executes all 7 tools end-to-end with render, presentationMeta, alert dedup & webhook mock', async () => {
    const ctx = new Context()
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)

    const webhookCalls: Array<{ url: string; body: Record<string, unknown> }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.includes('webhook.example.test')) {
        webhookCalls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
        return new Response('ok', { status: 200 })
      }
      if (url.includes('vnexpress.net/phu-quoc-apec-test.html')) {
        return new Response('<html><body><article><h1>Phú Quốc</h1><p>Toàn văn bài báo chi tiết về dự án hạ tầng APEC 2027.</p></article></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
      }
      return new Response(MOCK_RSS, { status: 200 })
    }

    const runtime: ListeningRuntime = {
      ctx,
      config: makeDefaultConfig(),
      repo,
      watchlists,
      adapters: {
        rss_news: new RssNewsAdapter(
          [{ name: 'VnExpress', url: 'https://vnexpress.net/rss/thoi-su.rss', tier: 1 }],
          mockFetch,
        ),
        apify: makeStubAdapter('apify'),
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: mockFetch,
    }

    const tools = createListeningTools(runtime)
    expect(tools).toHaveLength(10)
    const byName = new Map<string, ToolDefinition>(tools.map(t => [t.name, t]))
    const exec = makeExec()

    // 1. listening_manage_watchlist
    const wlTool = byName.get('listening_manage_watchlist')!
    const wlList = await wlTool.execute({ action: 'list' }, exec) as { watchlists: Array<{ id: string }> }
    expect(wlList.watchlists.map(w => w.id)).toEqual(['sun-group', 'phu-quoc', 'apec-phu-quoc'])
    await wlTool.execute({
      action: 'upsert',
      watchlist: { id: 'custom-test', name: 'Test', keywords: ['Phú Quốc'] },
    }, exec)
    const wlAfterDel = await wlTool.execute({ action: 'delete', watchlistId: 'custom-test' }, exec) as { watchlists: Array<{ id: string }> }
    expect(wlAfterDel.watchlists).toHaveLength(3)

    // 2. listening_fetch_mentions
    const fetchTool = byName.get('listening_fetch_mentions')!
    const fetched = await fetchTool.execute({ watchlistId: 'phu-quoc', sources: ['rss_news'], sinceHours: 720 }, exec) as {
      inserted: number
      pendingMentions: Array<{ id: string; title: string }>
    }
    expect(fetched.inserted).toBe(2)
    expect(fetched.pendingMentions).toHaveLength(2)
    expect(fetchTool.output.render({}, fetched)[0]).toBeTruthy()
    expect(fetchTool.output.presentationMeta?.({}, fetched)).toMatchObject({ kind: 'fetch_mentions', inserted: 2 })

    const positiveId = fetched.pendingMentions.find(m => m.title.includes('APEC'))!.id
    const negativeId = fetched.pendingMentions.find(m => m.title.includes('chặt chém'))!.id

    // 3. listening_enrich_article
    const enrichTool = byName.get('listening_enrich_article')!
    const enriched = await enrichTool.execute({ mentionIds: [positiveId] }, exec) as { enriched: Array<{ textLength: number; excerpt: string }> }
    expect(enriched.enriched).toHaveLength(1)
    expect(enriched.enriched[0]?.excerpt).toContain('Toàn văn bài báo chi tiết')

    // 4. listening_save_analysis
    const saveTool = byName.get('listening_save_analysis')!
    const saved = await saveTool.execute({
      items: [
        {
          id: positiveId,
          isRelevant: true,
          isOldRecycled: false,
          sentiment: 'positive',
          crisisLevel: 0,
          topic: 'hạ tầng APEC',
          summary: 'Tiến độ hạ tầng APEC tại Phú Quốc tích cực.',
        },
        {
          id: negativeId,
          isRelevant: true,
          isOldRecycled: false,
          sentiment: 'negative',
          crisisLevel: 2,
          topic: 'du lịch dịch vụ',
          summary: 'Phản ánh chặt chém giá dịch vụ cần kiểm tra ngay.',
        },
      ],
    }, exec) as { updated: number; highCrisisIds: string[] }
    expect(saved.updated).toBe(2)
    expect(saved.highCrisisIds).toEqual([negativeId])

    // 5. listening_query_mentions
    const queryTool = byName.get('listening_query_mentions')!
    expect(queryTool.isConcurrencySafe?.({})).toBe(true)
    const queried = await queryTool.execute({ onlyRelevant: true, excludeOldRecycled: true }, exec) as {
      stats: { totalMatched: number; maxCrisisLevel: number }
      items: Array<{ [key: string]: string | number | boolean | null }>
    }
    expect(queried.stats.totalMatched).toBe(2)
    expect(queried.stats.maxCrisisLevel).toBe(2)
    expect(queryTool.output.presentationMeta?.({}, queried)).toMatchObject({ kind: 'query_mentions' })

    // 6. listening_daily_press_report
    const reportTool = byName.get('listening_daily_press_report')!
    expect(reportTool.isConcurrencySafe?.({})).toBe(true)
    const report = await reportTool.execute({ dateFrom: RECENT_DATE_VN, dateTo: RECENT_DATE_VN }, exec) as {
      totals: { totalArticles: number; positive: number; negative: number }
      byDate: Array<{ publishedDate: string }>
    }
    expect(report.totals.totalArticles).toBe(2)
    expect(report.totals.positive).toBe(1)
    expect(report.totals.negative).toBe(1)
    expect(reportTool.output.presentationMeta?.({}, report)).toMatchObject({ kind: 'daily_press_report' })
    const renderedReport = reportTool.output.render({}, report)[0] as { text: string }
    expect(renderedReport.text).toBeTruthy()
    // Pipe characters inside table cells must be escaped so Markdown table does not break
    const tableRows = renderedReport.text.split('\n').filter(line => line.startsWith(`| ${RECENT_DATE_VN.split('-').reverse().join('/')} |`))
    expect(tableRows).toHaveLength(1)
    expect(tableRows[0]).toContain('\\|')

    // 7. listening_send_alert (dryRun -> real webhook -> duplicate suppressed)
    process.env.TEST_CRISIS_WEBHOOK_URL = 'https://webhook.example.test/crisis'
    const alertTool = byName.get('listening_send_alert')!

    const dry = await alertTool.execute({
      level: 2,
      title: 'Cảnh báo phản ánh giá dịch vụ Phú Quốc',
      summary: 'Xuất hiện bài phản ánh trên báo Tier 1.',
      mentionIds: [negativeId],
      dryRun: true,
    }, exec) as { status: string; webhookDelivered: boolean }
    expect(dry.status).toBe('dry_run')
    expect(dry.webhookDelivered).toBe(false)
    expect(webhookCalls).toHaveLength(0)

    const sent = await alertTool.execute({
      level: 2,
      title: 'Cảnh báo phản ánh giá dịch vụ Phú Quốc',
      summary: 'Xuất hiện bài phản ánh trên báo Tier 1.',
      mentionIds: [negativeId],
    }, exec) as { status: string; webhookDelivered: boolean; channel: string }
    expect(sent.status).toBe('sent')
    expect(sent.webhookDelivered).toBe(true)
    expect(sent.channel).toBe('in_app+webhook')
    expect(webhookCalls).toHaveLength(1)

    const dup = await alertTool.execute({
      level: 2,
      title: 'Cảnh báo phản ánh giá dịch vụ Phú Quốc',
      summary: 'Gửi lặp cùng sự vụ trong ngày.',
      mentionIds: [negativeId],
    }, exec) as { status: string; webhookDelivered: boolean }
    expect(dup.status).toBe('duplicate_suppressed')
    expect(dup.webhookDelivered).toBe(false)
    expect(webhookCalls).toHaveLength(1)

    // Background poller cycle smoke test
    const pollRes = await runPollerCycle(runtime, new AbortController().signal)
    expect(pollRes.fetched).toBeGreaterThanOrEqual(2)
  })

  it('throws AbortError on pre-aborted exec.signal across all 7 tools without writing to DB or store', async () => {
    const ctx = new Context()
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)
    const runtime: ListeningRuntime = {
      ctx,
      config: makeDefaultConfig(),
      repo,
      watchlists,
      adapters: {
        rss_news: makeStubAdapter('rss_news'),
        apify: makeStubAdapter('apify'),
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: async () => new Response('', { status: 200 }),
    }

    const tools = createListeningTools(runtime)
    const byName = new Map<string, ToolDefinition>(tools.map(t => [t.name, t]))

    const ac = new AbortController()
    ac.abort()
    const abortedExec = makeExec(ac.signal)

    const calls: Array<[string, Record<string, unknown>]> = [
      ['listening_quick_brief', { query: 'Sun Group' }],
      ['listening_manage_watchlist', { action: 'upsert', watchlist: { id: 'aborted-wl', name: 'A', keywords: ['Phú Quốc'] } }],
      ['listening_fetch_mentions', { keywords: ['Phú Quốc'] }],
      ['listening_enrich_article', { mentionIds: ['m1'] }],
      ['listening_save_analysis', { items: [{ id: 'm1', isRelevant: true, isOldRecycled: false, sentiment: 'positive', crisisLevel: 0, topic: 't', summary: 's' }] }],
      ['listening_query_mentions', {}],
      ['listening_daily_press_report', {}],
      ['listening_send_alert', { level: 2, title: 'T', summary: 'S', mentionIds: [] }],
    ]

    for (const [name, args] of calls) {
      const tool = byName.get(name)!
      await expect(tool.execute(args, abortedExec)).rejects.toThrow()
    }

    expect(watchlists.getWatchlist('aborted-wl')).toBeUndefined()
    expect(watchlists.listAlerts()).toHaveLength(0)
    expect(repo.query({}).stats.totalMatched).toBe(0)
  })

  it('validates watchlists, partial upsert preservation, unknown watchlistId, and YYYY-MM-DD dates', async () => {
    const ctx = new Context()
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)
    const runtime: ListeningRuntime = {
      ctx,
      config: makeDefaultConfig(),
      repo,
      watchlists,
      adapters: {
        rss_news: makeStubAdapter('rss_news'),
        apify: makeStubAdapter('apify'),
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: async () => new Response('', { status: 200 }),
    }

    const byName = new Map<string, ToolDefinition>(createListeningTools(runtime).map(t => [t.name, t]))
    const exec = makeExec()

    // Partial upsert preserves existing excludeKeywords & crisis thresholds
    const wlTool = byName.get('listening_manage_watchlist')!
    const before = watchlists.getWatchlist('phu-quoc')!
    await wlTool.execute({
      action: 'upsert',
      watchlist: { id: 'phu-quoc', name: 'Phú Quốc (Updated)', keywords: ['Phú Quốc', 'Sun Group'] },
    }, exec)
    const after = watchlists.getWatchlist('phu-quoc')!
    expect(after.name).toBe('Phú Quốc (Updated)')
    expect(after.excludeKeywords).toEqual(before.excludeKeywords)
    expect(after.crisisNegativeRatio).toBe(before.crisisNegativeRatio)
    expect(after.crisisSpikeMultiplier).toBe(before.crisisSpikeMultiplier)

    // Unknown watchlistId throws loudly in fetch & daily_press_report
    const fetchTool = byName.get('listening_fetch_mentions')!
    await expect(fetchTool.execute({ watchlistId: 'non-existent-id' }, exec)).rejects.toThrow(/Không tìm thấy watchlist/)
    const reportTool = byName.get('listening_daily_press_report')!
    await expect(reportTool.execute({ watchlistId: 'non-existent-id' }, exec)).rejects.toThrow(/Không tìm thấy watchlist/)

    // Empty enabled watchlists & no keywords -> skips safely without throwing
    await watchlists.deleteWatchlist('sun-group')
    await watchlists.deleteWatchlist('phu-quoc')
    await watchlists.deleteWatchlist('apec-phu-quoc')
    const emptyFetch = await fetchTool.execute({}, exec) as { inserted: number; warnings: string[] }
    expect(emptyFetch.inserted).toBe(0)
    expect(emptyFetch.warnings.length).toBeGreaterThan(0)

    // Invalid YYYY-MM-DD dates rejected in query & daily_press_report
    const queryTool = byName.get('listening_query_mentions')!
    await expect(queryTool.execute({ dateFrom: '2026/12/09' }, exec)).rejects.toThrow(/YYYY-MM-DD/)
    await expect(queryTool.execute({ dateTo: '2026-02-31' }, exec)).rejects.toThrow(/không phải ngày dương lịch hợp lệ/)
    await expect(reportTool.execute({ dateFrom: 'not-a-date' }, exec)).rejects.toThrow(/YYYY-MM-DD/)
    await expect(reportTool.execute({ dateTo: '2026-02-30' }, exec)).rejects.toThrow(/không phải ngày dương lịch hợp lệ/)
  })

  it('handles send_alert webhook HTTP 500 retry, blocks level 3->1 downgrade, allows level 2->3 escalation, and rejects blank title', async () => {
    const ctx = new Context()
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)
    process.env.TEST_CRISIS_WEBHOOK_URL = 'https://webhook.example.test/retry'

    let webhookStatus = 500
    let webhookCalls = 0
    const mockFetch: typeof fetch = async () => {
      webhookCalls += 1
      return new Response(webhookStatus === 200 ? 'ok' : 'err', { status: webhookStatus })
    }

    const runtime: ListeningRuntime = {
      ctx,
      config: makeDefaultConfig(),
      repo,
      watchlists,
      adapters: {
        rss_news: makeStubAdapter('rss_news'),
        apify: makeStubAdapter('apify'),
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: mockFetch,
    }

    const alertTool = createListeningTools(runtime).find(t => t.name === 'listening_send_alert')!
    const exec = makeExec()

    // Blank title rejected
    await expect(alertTool.execute({
      level: 2,
      title: '   ',
      summary: 'Tóm tắt hợp lệ',
      mentionIds: [],
    }, exec)).rejects.toThrow(/title/i)

    // Attempt 1: HTTP 500 -> recorded as in_app, webhookDelivered = false
    const failed = await alertTool.execute({
      level: 2,
      clusterId: 'evt-crisis-1',
      title: 'Sự cố dịch vụ',
      summary: 'Lần gửi đầu gặp HTTP 500.',
      mentionIds: [],
    }, exec) as { status: string; webhookDelivered: boolean; channel: string }
    expect(failed.status).toBe('sent')
    expect(failed.webhookDelivered).toBe(false)
    expect(failed.channel).toBe('in_app')

    // Attempt 2: HTTP 200 -> retry ALLOWED because previous attempt did not deliver webhook
    webhookStatus = 200
    const retried = await alertTool.execute({
      level: 2,
      clusterId: 'evt-crisis-1',
      title: 'Sự cố dịch vụ',
      summary: 'Gửi lại sau khi webhook hồi phục.',
      mentionIds: [],
    }, exec) as { status: string; webhookDelivered: boolean; channel: string }
    expect(retried.status).toBe('sent')
    expect(retried.webhookDelivered).toBe(true)
    expect(retried.channel).toBe('in_app+webhook')
    expect(webhookCalls).toBe(2)

    // Escalation Level 2 -> Level 3 is ALLOWED
    const escalated = await alertTool.execute({
      level: 3,
      clusterId: 'evt-crisis-1',
      title: 'Sự cố dịch vụ leo thang khẩn cấp',
      summary: 'Dư luận bùng phát mạnh.',
      mentionIds: [],
    }, exec) as { status: string; webhookDelivered: boolean }
    expect(escalated.status).toBe('sent')
    expect(escalated.webhookDelivered).toBe(true)
    expect(webhookCalls).toBe(3)

    // Downgrade Level 3 -> Level 1 is BLOCKED
    const downgraded = await alertTool.execute({
      level: 1,
      clusterId: 'evt-crisis-1',
      title: 'Sự cố dịch vụ hạ cấp',
      summary: 'Cố gửi cảnh báo mức thấp hơn.',
      mentionIds: [],
    }, exec) as { status: string; webhookDelivered: boolean; message: string }
    expect(downgraded.status).toBe('duplicate_suppressed')
    expect(downgraded.webhookDelivered).toBe(false)
    expect(downgraded.message).toContain('hạ cấp')
    expect(webhookCalls).toBe(3)
  })

  it('isolates multi-source adapter errors in poller and respects per-watchlist thresholds', async () => {
    const ctx = new Context()
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(false)
    await watchlists.upsertWatchlist({
      id: 'strict-wl',
      name: 'Watchlist nhạy cao',
      keywords: ['Phú Quốc'],
      excludeKeywords: [],
      sources: ['rss_news', 'apify'],
      enabled: true,
      crisisNegativeRatio: 0.2,
      crisisSpikeMultiplier: 1.5, // stricter than config default 2.5
    })

    const failingAdapter: MentionSourceAdapter = {
      source: 'apify',
      async fetch() {
        throw new Error('Apify 503 outage')
      },
    }
    const okAdapter: MentionSourceAdapter = {
      source: 'rss_news',
      async fetch() {
        return {
          source: 'rss_news',
          items: Array.from({ length: 5 }, (_, i) => ({
            source: 'rss_news' as const,
            channelType: 'press' as const,
            publisher: 'VnExpress',
            url: `https://vnexpress.net/spike-${i}.html`,
            title: `Tin Phú Quốc sự kiện ${i}`,
            content: 'Nội dung tin tức bình thường không có từ khóa rủi ro cao.',
            publishedAtRaw: RECENT_PUB_DATE,
          })),
        }
      },
    }

    const runtime: ListeningRuntime = {
      ctx,
      config: { ...makeDefaultConfig(), crisisSpikeMultiplier: 10 }, // high default
      repo,
      watchlists,
      adapters: {
        rss_news: okAdapter,
        apify: failingAdapter,
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: async () => new Response('ok', { status: 200 }),
    }

    // Even though apify throws, rss_news items are still fetched and watchlist spikeMultiplier=1.5 triggers level 2 alert
    const res = await runPollerCycle(runtime, new AbortController().signal)
    expect(res.fetched).toBe(5)
    expect(res.inserted).toBe(5)
    expect(res.preliminaryLevel).toBeGreaterThanOrEqual(2)
    expect(res.alertSent).toBe(true)
  })

  it('registers both bundled SKILL.md files at rank 600, parses multiline YAML, and verifies daily-leadership-brief uses metricSources', async () => {
    let registeredProvider: {
      name: string
      list: (opts: { signal?: AbortSignal }) => Promise<{ candidates: Array<{ name: string; rank: number; locator: string; description: string }>; complete: boolean }>
      get: (candidate: Record<string, unknown>, opts: { signal?: AbortSignal }) => Promise<{ content: string } | undefined>
    } | null = null

    const mockCtx = {
      get(key: string) {
        if (key === 'skills') {
          return {
            registerProvider(factory: (control: { invalidate: () => void }) => typeof registeredProvider) {
              registeredProvider = factory({ invalidate() {} })
              return () => {}
            },
          }
        }
        return undefined
      },
    } as unknown as Context

    registerListeningSkills(mockCtx, defaultSkillsRoot())
    expect(registeredProvider).not.toBeNull()

    const listed = await registeredProvider!.list({})
    expect(listed.complete).toBe(true)
    expect(listed.candidates.map(c => c.name)).toEqual(['social-crisis-triage', 'daily-leadership-brief'])
    expect(listed.candidates.every(c => c.rank === 600)).toBe(true)

    for (const candidate of listed.candidates) {
      const loaded = await registeredProvider!.get(candidate, {})
      expect(loaded).toBeDefined()
      expect(loaded!.content.length).toBeGreaterThan(200)
    }

    // Verify daily-leadership-brief/SKILL.md references metricSources (not metricSource)
    const briefSkillText = readFileSync(resolve(import.meta.dirname, '../skills/daily-leadership-brief/SKILL.md'), 'utf8')
    expect(briefSkillText).toContain('metricSources')
    expect(briefSkillText).not.toMatch(/\bmetricSource\b(?!s)/)

    // Multiline YAML frontmatter (> folded and | literal)
    const tmpSkills = mkdtempSync(join(tmpdir(), 'gaip-skills-yaml-'))
    try {
      mkdirSync(join(tmpSkills, 'social-crisis-triage'), { recursive: true })
      mkdirSync(join(tmpSkills, 'daily-leadership-brief'), { recursive: true })
      writeFileSync(
        join(tmpSkills, 'social-crisis-triage', 'SKILL.md'),
        `---\nname: social-crisis-triage\ndescription: >\n  Dòng một mô tả\n  dòng hai gộp.\n---\n# Body 1\n`,
        'utf8',
      )
      writeFileSync(
        join(tmpSkills, 'daily-leadership-brief', 'SKILL.md'),
        `---\nname: daily-leadership-brief\ndescription: |\n  Dòng A\n  Dòng B\n---\n# Body 2\n`,
        'utf8',
      )

      registeredProvider = null
      registerListeningSkills(mockCtx, tmpSkills)
      const multiListed = await registeredProvider!.list({})
      expect(multiListed.complete).toBe(true)
      expect(multiListed.candidates).toHaveLength(2)
      expect(multiListed.candidates[0]?.description).toBe('Dòng một mô tả dòng hai gộp.')
      expect(multiListed.candidates[1]?.description).toBe('Dòng A\nDòng B')
    } finally {
      rmSync(tmpSkills, { recursive: true, force: true })
    }
  })
})
