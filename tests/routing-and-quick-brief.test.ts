import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  validateJsonSchemaValue,
  type ToolRunContext,
} from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RssNewsAdapter } from '../src/adapters/rss-news.ts'
import type { AdapterFetchResult, MentionSourceAdapter } from '../src/adapters/types.ts'
import * as plugin from '../src/index.ts'
import { normalizeMention } from '../src/pipeline/normalize.ts'
import {
  DEFAULT_PERSONA_SUFFIX_ORDER,
  LISTENING_ROUTING_PROMPT,
  ROUTING_PROMPT_SECTION_NAME,
  ROUTING_SECTION_ORDER_OFFSET,
  registerListeningRoutingPrompt,
  type SystemPromptSectionInput,
} from '../src/routing-prompt.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import {
  DEFAULT_WATCHLISTS,
  MemoryWatchlistStore,
  SUN_GROUP_WATCHLIST,
  ensureDefaultWatchlists,
  openWatchlistStore,
} from '../src/storage/watchlist-domain.ts'
import { createListeningTools } from '../src/tools/index.ts'
import type { MentionSource, PluginConfig, WatchlistRecord } from '../src/types.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeExec(signal?: AbortSignal): ToolRunContext {
  return {
    signal: signal ?? new AbortController().signal,
    callId: 'call-qb-1',
    rootCallId: 'call-qb-1',
    token: 'tok-qb',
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

function makeConfig(dataDir: string, overrides: Partial<PluginConfig> = {}): PluginConfig {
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
    dataDir,
    storageMode: 'local',
    ...overrides,
  }
}

function collectParamDescriptions(params: Record<string, unknown>): string[] {
  const out: string[] = []
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    const rec = node as Record<string, unknown>
    if (typeof rec.description === 'string') out.push(rec.description)
    if (rec.properties && typeof rec.properties === 'object') {
      for (const child of Object.values(rec.properties as Record<string, unknown>)) {
        walk(child)
      }
    }
    if (rec.items) walk(rec.items)
  }
  for (const param of Object.values(params)) walk(param)
  return out
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('systemPrompt routing section registration', () => {
  it('boots cleanly when ctx.systemPrompt is absent', async () => {
    const dir = makeTempDir('gaip-sl-no-sp-')
    const ctx = new Context()
    const registeredTools: string[] = []
    ctx.provide('tools', {
      register(tool: { name: string }) {
        registeredTools.push(tool.name)
        return () => {}
      },
    } as never)

    const fiber = ctx.plugin(plugin, makeConfig(dir))
    await fiber
    expect(registeredTools).toContain('listening_quick_brief')
    expect(registeredTools).toHaveLength(10)
    await fiber.dispose()
  })

  it('registers gaip-social-listening:routing after DEPLOYMENT_PERSONA_SUFFIX when systemPrompt is present and disposes on unload', async () => {
    const dir = makeTempDir('gaip-sl-with-sp-')
    const ctx = new Context()
    const sections: SystemPromptSectionInput[] = []
    const disposeSpy = vi.fn()

    ctx.provide('tools', {
      register() {
        return () => {}
      },
    } as never)

    ctx.provide('systemPrompt' as never, {
      getSectionOrder(name: string) {
        return name === 'DEPLOYMENT_PERSONA_SUFFIX' ? 10_200 : 0
      },
      section(def: SystemPromptSectionInput) {
        sections.push(def)
        return disposeSpy
      },
    } as never)

    const fiber = ctx.plugin(plugin, makeConfig(dir))
    await fiber

    expect(sections).toHaveLength(1)
    const sec = sections[0]!
    expect(sec.name).toBe(ROUTING_PROMPT_SECTION_NAME)
    expect(sec.order).toBe(10_200 + ROUTING_SECTION_ORDER_OFFSET)
    expect(sec.interpolate).toBe(false)
    expect(sec.text).toBe(LISTENING_ROUTING_PROMPT)
    expect(sec.text).toContain('Sun Group')
    expect(sec.text).toContain('listening_quick_brief')
    expect(sec.text).toContain('listening_daily_press_report')
    expect(sec.text).toContain('listening_query_mentions')
    expect(sec.text).toContain('radar_*')
    expect(sec.text).toContain('Radar dư luận')
    expect(sec.text).toContain('web_search')

    await fiber.dispose()
    expect(disposeSpy).toHaveBeenCalledTimes(1)
  })

  it('falls back safely when getSectionOrder is unavailable on systemPrompt', () => {
    const sections: SystemPromptSectionInput[] = []
    const disposeSpy = vi.fn()
    const dispose = registerListeningRoutingPrompt({
      systemPrompt: {
        section(def) {
          sections.push(def)
          return disposeSpy
        },
      },
    })

    expect(sections).toHaveLength(1)
    expect(sections[0]!.order).toBe(DEFAULT_PERSONA_SUFFIX_ORDER + ROUTING_SECTION_ORDER_OFFSET)
    dispose?.()
    expect(disposeSpy).toHaveBeenCalledTimes(1)
  })
})

describe('default sun-group watchlist seeding and migration', () => {
  it('seeds sun-group alongside phu-quoc and apec-phu-quoc on fresh storageDomain DB', async () => {
    const watchlistsMap = new Map<string, WatchlistRecord>()
    const alertsMap = new Map<string, unknown>()
    const mockCtx = {
      get(key: string) {
        if (key !== 'storageDomain') return undefined
        return {
          async open() {
            return {
              table(name: string) {
                const map = name === 'watchlists' ? watchlistsMap : alertsMap
                return {
                  get size() {
                    return map.size
                  },
                  entries: () => map.entries(),
                  get: (id: string) => map.get(id),
                  put: async (id: string, val: unknown) => {
                    map.set(id, val as WatchlistRecord)
                  },
                  delete: async (id: string) => map.delete(id),
                }
              },
              close: async () => {},
            }
          },
        }
      },
    } as unknown as Context

    const store = await openWatchlistStore(mockCtx)
    const ids = store.listWatchlists().map((w) => w.id)
    expect(ids).toEqual(['sun-group', 'phu-quoc', 'apec-phu-quoc'])
    expect(DEFAULT_WATCHLISTS.map((w) => w.id)).toEqual(['sun-group', 'phu-quoc', 'apec-phu-quoc'])

    const sg = store.getWatchlist('sun-group')!
    expect(sg.enabled).toBe(true)
    expect(sg.keywords).toEqual(
      expect.arrayContaining([
        'Sun Group',
        'Sun World',
        'Sun Property',
        'Sun Hospitality',
        'Sun PhuQuoc Airways',
      ]),
    )
    await store.close()
  })

  it('adds sun-group to an existing persisted DB without overwriting user edits to phu-quoc or apec-phu-quoc, and stays idempotent', async () => {
    const customPhuQuoc: WatchlistRecord = {
      id: 'phu-quoc',
      name: 'Phú Quốc (Tùy chỉnh bởi Marcom)',
      keywords: ['Phú Quốc', 'Cáp treo Hòn Thơm'],
      excludeKeywords: ['rao vặt'],
      sources: ['rss_news'],
      enabled: true,
      crisisNegativeRatio: 0.2,
      crisisSpikeMultiplier: 1.8,
    }
    const customApec: WatchlistRecord = {
      id: 'apec-phu-quoc',
      name: 'APEC 2027 (Tùy chỉnh)',
      keywords: ['APEC 2027'],
      excludeKeywords: [],
      sources: ['rss_news'],
      enabled: false,
      crisisNegativeRatio: 0.3,
      crisisSpikeMultiplier: 2.2,
    }

    const watchlistsMap = new Map<string, WatchlistRecord>([
      ['phu-quoc', structuredClone(customPhuQuoc)],
      ['apec-phu-quoc', structuredClone(customApec)],
    ])
    const alertsMap = new Map<string, unknown>()
    const mockCtx = {
      get(key: string) {
        if (key !== 'storageDomain') return undefined
        return {
          async open() {
            return {
              table(name: string) {
                const map = name === 'watchlists' ? watchlistsMap : alertsMap
                return {
                  get size() {
                    return map.size
                  },
                  entries: () => map.entries(),
                  get: (id: string) => map.get(id),
                  put: async (id: string, val: unknown) => {
                    map.set(id, val as WatchlistRecord)
                  },
                  delete: async (id: string) => map.delete(id),
                }
              },
              close: async () => {},
            }
          },
        }
      },
    } as unknown as Context

    // First boot on existing DB: adds sun-group, preserves custom phu-quoc & apec-phu-quoc
    const store1 = await openWatchlistStore(mockCtx)
    expect(store1.getWatchlist('sun-group')?.keywords).toEqual(SUN_GROUP_WATCHLIST.keywords)
    expect(store1.getWatchlist('phu-quoc')).toEqual(customPhuQuoc)
    expect(store1.getWatchlist('apec-phu-quoc')).toEqual(customApec)

    // User customizes sun-group; second boot must NOT overwrite user's sun-group edits
    const editedSunGroup: WatchlistRecord = {
      ...store1.getWatchlist('sun-group')!,
      name: 'Sun Group (Đã chỉnh tay)',
      keywords: ['Sun Group', 'Sun World Ba Na Hills'],
    }
    await store1.upsertWatchlist(editedSunGroup)
    await store1.close()

    const store2 = await openWatchlistStore(mockCtx)
    expect(store2.getWatchlist('sun-group')).toEqual(editedSunGroup)
    expect(store2.getWatchlist('phu-quoc')).toEqual(customPhuQuoc)
    expect(store2.getWatchlist('apec-phu-quoc')).toEqual(customApec)

    const addedAgain = await ensureDefaultWatchlists(store2)
    expect(addedAgain).toEqual([])
    await store2.close()
  })
})

describe('listening_quick_brief 1-step tool', () => {
  let repo: SqliteMentionRepository | undefined

  afterEach(() => {
    repo?.close()
    repo = undefined
  })

  it('runs live fetch, merges fresh unanalyzed and stored mentions, excludes recycled/irrelevant items, and survives partial source errors', async () => {
    const now = new Date()
    const recent1h = new Date(now.getTime() - 1 * 3600 * 1000).toUTCString()
    const recent3h = new Date(now.getTime() - 3 * 3600 * 1000).toUTCString()
    const recent5hIso = new Date(now.getTime() - 5 * 3600 * 1000).toISOString()

    const mockRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Sun Group khai trương tổ hợp giải trí mới tại Phú Quốc</title>
    <link>https://vnexpress.net/sun-group-khai-truong-moi.html</link>
    <description>Sun Group và Sun World công bố sản phẩm du lịch mới thu hút đông đảo du khách.</description>
    <pubDate>${recent1h}</pubDate>
  </item>
  <item>
    <title>Sun PhuQuoc Airways mở thêm đường bay mới đón khách quốc tế</title>
    <link>https://tuoitre.vn/sun-phuquoc-airways-duong-bay-moi.html</link>
    <description>Sun Group mở rộng hệ sinh thái hàng không với Sun PhuQuoc Airways.</description>
    <pubDate>${recent3h}</pubDate>
  </item>
</channel></rss>`

    const mockFetch: typeof fetch = async () => new Response(mockRss, { status: 200 })

    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)

    // Pre-seed 3 stored mentions: 1 analyzed crisis alert, 1 old recycled (must be excluded), 1 irrelevant (must be excluded)
    const crisisStored = normalizeMention(
      {
        source: 'rss_news',
        channelType: 'press',
        publisher: 'Thanh Niên',
        publisherTier: 1,
        url: 'https://thanhnien.vn/sun-group-su-co-dich-vu.html',
        title: 'Du khách phản ánh sự cố xếp hàng tại dự án Sun Group',
        content: 'Báo Thanh Niên ghi nhận phản ánh của du khách về quy trình kiểm soát vé.',
        publishedAtRaw: recent5hIso,
      },
      now,
    )
    const recycledStored = normalizeMention(
      {
        source: 'rss_news',
        channelType: 'press',
        publisher: 'VnExpress',
        publisherTier: 1,
        url: 'https://vnexpress.net/sun-group-tin-cu-dao-lai.html',
        title: 'Sun Group nhắc lại câu chuyện năm 2022',
        content: 'Tin cũ đào lại không có diễn biến mới về Sun Group.',
        publishedAtRaw: recent5hIso,
      },
      now,
    )
    const irrelevantStored = normalizeMention(
      {
        source: 'rss_news',
        channelType: 'press',
        publisher: 'VnExpress',
        publisherTier: 3,
        url: 'https://vnexpress.net/sun-group-tuyen-dung-spam.html',
        title: 'Tin rao vặt không liên quan Sun Group',
        content: 'Quảng cáo tuyển dụng đại trà.',
        publishedAtRaw: recent5hIso,
      },
      now,
    )

    repo.upsertMany([crisisStored, recycledStored, irrelevantStored])
    repo.saveAnalysis([
      {
        id: crisisStored.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'negative',
        crisisLevel: 2,
        topic: 'du lịch dịch vụ',
        summary: 'Phản ánh xếp hàng kéo dài tại điểm tham quan Sun Group, cần theo dõi.',
      },
      {
        id: recycledStored.id,
        isRelevant: true,
        isOldRecycled: true,
        sentiment: 'neutral',
        crisisLevel: 0,
        topic: 'thương hiệu Sun Group',
        summary: 'Tin cũ đào lại.',
      },
      {
        id: irrelevantStored.id,
        isRelevant: false,
        isOldRecycled: false,
        sentiment: 'neutral',
        crisisLevel: 0,
        topic: 'khác',
        summary: 'Không đúng trọng tâm.',
      },
    ])

    const failingApify: MentionSourceAdapter = {
      source: 'apify',
      async fetch() {
        throw new Error('Apify 503 tạm gián đoạn')
      },
    }

    const runtime: ListeningRuntime = {
      ctx: new Context(),
      config: makeConfig('', { enabledSources: ['rss_news', 'apify'] }),
      repo,
      watchlists,
      adapters: {
        rss_news: new RssNewsAdapter(
          [{ name: 'VnExpress', url: 'https://vnexpress.net/rss/thoi-su.rss', tier: 1 }],
          mockFetch,
        ),
        apify: failingApify,
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: mockFetch,
    }

    const quickBrief = createListeningTools(runtime).find((t) => t.name === 'listening_quick_brief')!
    assertObjectJsonSchema(quickBrief.parameters)
    assertSupportedJsonSchema(quickBrief.output.schema)
    expect(
      validateJsonSchemaValue(quickBrief.parameters, { sources: ['invalid_source'] }).length,
    ).toBeGreaterThan(0)

    const exec = makeExec()

    const result = (await quickBrief.execute(
      { watchlistId: 'sun-group', sinceHours: 48, limit: 10 },
      exec,
    )) as {
      scope: { watchlistId: string | null; refreshed: boolean; sinceHours: number }
      scan: { fetched: number; inserted: number; deduplicated: number; sourcesRun: string[]; warnings: string[] }
      stats: { totalMatched: number; negative: number; pending: number; maxCrisisLevel: number; highCrisisCount: number }
      alerts: Array<{ mentionId: string; crisisLevel: number; title: string }>
      highlights: Array<{ mentionId: string; title: string; analysisStatus: string; publishedAt: string; url: string }>
    }

    expect(validateJsonSchemaValue(quickBrief.output.schema, result)).toEqual([])

    expect(result.scope.watchlistId).toBe('sun-group')
    expect(result.scope.refreshed).toBe(true)
    expect(result.scan.sourcesRun).toEqual(['rss_news', 'apify'])
    expect(result.scan.fetched).toBeGreaterThanOrEqual(2)
    expect(result.scan.inserted).toBe(2)
    expect(result.scan.warnings.some((w) => w.includes('apify') && w.includes('503'))).toBe(true)

    // Includes 2 newly fetched pending articles + 1 analyzed crisis alert; excludes recycled & irrelevant
    expect(result.stats.totalMatched).toBe(3)
    expect(result.stats.pending).toBe(2)
    expect(result.stats.negative).toBe(1)
    expect(result.stats.maxCrisisLevel).toBe(2)
    expect(result.stats.highCrisisCount).toBe(1)

    expect(result.alerts).toHaveLength(1)
    expect(result.alerts[0]!.mentionId).toBe(crisisStored.id)
    expect(result.alerts[0]!.crisisLevel).toBe(2)

    const highlightUrls = result.highlights.map((h) => h.url)
    expect(highlightUrls).toContain('https://thanhnien.vn/sun-group-su-co-dich-vu.html')
    expect(highlightUrls).toContain('https://vnexpress.net/sun-group-khai-truong-moi.html')
    expect(highlightUrls).toContain('https://tuoitre.vn/sun-phuquoc-airways-duong-bay-moi.html')
    expect(highlightUrls).not.toContain('https://vnexpress.net/sun-group-tin-cu-dao-lai.html')
    expect(highlightUrls).not.toContain('https://vnexpress.net/sun-group-tuyen-dung-spam.html')

    // Crisis alert bubbles to top of highlights
    expect(result.highlights[0]!.mentionId).toBe(crisisStored.id)
    expect(result.highlights.some((h) => h.analysisStatus === 'pending')).toBe(true)
    expect(result.highlights.every((h) => h.publishedAt.endsWith('+07:00'))).toBe(true)

    const rendered = quickBrief.output.render({}, result)[0] as { text: string }
    expect(rendered.text).toContain('BẢN TIN NHANH LẮNG NGHE DƯ LUẬN')
    expect(rendered.text).toContain('CẢNH BÁO KHỦNG HOẢNG CẤP 2–3')
    expect(rendered.text).toMatch(/\d{2}\/\d{2}\/\d{4}/)
    expect(quickBrief.output.presentationMeta?.({}, result)).toMatchObject({ kind: 'quick_brief' })

    // Running again with refresh=false skips live fetch and returns stored mentions
    const cached = (await quickBrief.execute(
      { query: 'Sun PhuQuoc Airways', sinceHours: 48, refresh: false },
      exec,
    )) as typeof result
    expect(cached.scope.refreshed).toBe(false)
    expect(cached.scan.sourcesRun).toEqual([])
    expect(cached.stats.totalMatched).toBe(1)
    expect(cached.alerts).toHaveLength(0)
    const cachedRendered = quickBrief.output.render({}, cached)[0] as { text: string }
    expect(cachedRendered.text).toContain('Không phát hiện cảnh báo Cấp 2–3')
  })

  it('rejects unknown watchlistId loudly in listening_quick_brief', async () => {
    repo = new SqliteMentionRepository(':memory:')
    const runtime: ListeningRuntime = {
      ctx: new Context(),
      config: makeConfig(''),
      repo,
      watchlists: new MemoryWatchlistStore(true),
      adapters: {
        rss_news: makeStubAdapter('rss_news'),
        apify: makeStubAdapter('apify'),
        smcc: makeStubAdapter('smcc'),
        socialheat: makeStubAdapter('socialheat'),
      },
      fetchImpl: async () => new Response('', { status: 200 }),
    }
    const quickBrief = createListeningTools(runtime).find((t) => t.name === 'listening_quick_brief')!
    await expect(
      quickBrief.execute({ watchlistId: 'missing-wl', refresh: false }, makeExec()),
    ).rejects.toThrow(/Không tìm thấy watchlist/)
  })
})

describe('LLM-facing tool descriptions, locales, and skills checks', () => {
  it('mentions Sun Group in core listening tool descriptions and contains no stray SQLite references', () => {
    const repo = new SqliteMentionRepository(':memory:')
    try {
      const runtime: ListeningRuntime = {
        ctx: new Context(),
        config: makeConfig(''),
        repo,
        watchlists: new MemoryWatchlistStore(true),
        adapters: {
          rss_news: makeStubAdapter('rss_news'),
          apify: makeStubAdapter('apify'),
          smcc: makeStubAdapter('smcc'),
          socialheat: makeStubAdapter('socialheat'),
        },
        fetchImpl: async () => new Response('', { status: 200 }),
      }

      const tools = createListeningTools(runtime)
      for (const tool of tools) {
        expect(tool.description, `${tool.name} description should not mention SQLite`).not.toMatch(/sqlite/i)
        const paramDescs = collectParamDescriptions((tool.parameters ?? {}) as Record<string, unknown>)
        for (const desc of paramDescs) {
          expect(desc, `${tool.name} param description should not mention SQLite`).not.toMatch(/sqlite/i)
        }
      }

      for (const coreName of [
        'listening_quick_brief',
        'listening_fetch_mentions',
        'listening_query_mentions',
        'listening_daily_press_report',
      ]) {
        const tool = tools.find((t) => t.name === coreName)
        expect(tool, `missing tool ${coreName}`).toBeDefined()
        expect(tool!.description).toContain('Sun Group')
      }
    } finally {
      repo.close()
    }
  })

  it('broadens package.json, locales, and bundled skills to Sun Group alongside Phu Quoc & APEC', () => {
    const root = resolve(import.meta.dirname, '..')
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { description: string }
    const viLocale = JSON.parse(readFileSync(join(root, 'locale/vi.json'), 'utf8')) as { meta: { description: string } }
    const enLocale = JSON.parse(readFileSync(join(root, 'locale/en.json'), 'utf8')) as { meta: { description: string } }
    const briefSkill = readFileSync(join(root, 'skills/daily-leadership-brief/SKILL.md'), 'utf8')
    const triageSkill = readFileSync(join(root, 'skills/social-crisis-triage/SKILL.md'), 'utf8')

    expect(pkg.description).toContain('Sun Group')
    expect(viLocale.meta.description).toContain('Sun Group')
    expect(enLocale.meta.description).toContain('Sun Group')
    expect(briefSkill).toContain('Sun Group')
    expect(briefSkill).toContain('listening_quick_brief')
    expect(triageSkill).toContain('Sun Group')
    expect(triageSkill).toContain('listening_quick_brief')
  })
})
