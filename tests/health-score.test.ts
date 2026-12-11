import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSocialListeningRoutes } from '../src/api/routes.ts'
import { OverviewTab } from '../src/client/tabs/OverviewTab.tsx'
import { computeBrandHealth, type HealthSignalGroup } from '../src/pipeline/health-score.ts'
import { normalizeMention, toVietnamIso } from '../src/pipeline/normalize.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import { BigQueryMentionRepository } from '../src/storage/bigquery-repo.ts'
import { createHybridStorage } from '../src/storage/hybrid-factory.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import type { MentionRecord, OverviewKpis, OverviewResponse, PluginConfig } from '../src/types.ts'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})

function group(overrides: Partial<HealthSignalGroup>): HealthSignalGroup {
  return { id: null, sentiment: 'positive', crisisLevel: 0, count: 1, ...overrides }
}

function mention(index: number, ageHours: number, overrides: Partial<MentionRecord> = {}): MentionRecord {
  const published = toVietnamIso(new Date(Date.now() - ageHours * 3600 * 1000))
  return {
    ...normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: `https://vnexpress.net/health-${index}.html`,
      title: `Bài kiểm thử sức khỏe ${index}`,
      content: 'Nội dung',
      publishedAtRaw: published.iso,
    }),
    analysisStatus: 'analyzed',
    sentiment: 'positive',
    isRelevant: true,
    crisisLevel: 0,
    ...overrides,
  }
}

async function harness(records: MentionRecord[]) {
  const dir = mkdtempSync(join(tmpdir(), 'gaip-sl-health-'))
  const config = { dataDir: dir, storageMode: 'local', enabledSources: [] } as unknown as PluginConfig
  const repo = new SqliteMentionRepository(join(dir, 'mentions.db'))
  const watchlists = new MemoryWatchlistStore(true)
  const storage = await createHybridStorage({ config, sqliteRepo: repo, watchlists })
  cleanups.push(async () => {
    await storage.close()
    repo.close()
    rmSync(dir, { recursive: true, force: true })
  })
  repo.upsertMany(records)
  const runtime = {
    config,
    repo,
    watchlists,
    storage,
    mentionsAsync: storage.mentions,
    workflow: storage.workflow,
  } as unknown as ListeningRuntime
  const route = createSocialListeningRoutes(runtime).find((r) => r.path.endsWith('/overview'))!
  const overview = async (query = ''): Promise<OverviewKpis> => {
    const res = await route.fetch(new Request(`http://local${route.path}${query}`))
    return ((await res.json()) as { data: OverviewResponse }).data.kpis
  }
  return { storage, overview }
}

describe('computeBrandHealth', () => {
  it('reports no score below 20 analyzed articles', () => {
    const health = computeBrandHealth([group({ count: 19 }), group({ sentiment: null, count: 50 })], [])
    expect(health).toEqual({ score: null, analyzed: 19, total: 69 })
  })

  it('keeps the weights and the capped crisis penalty', () => {
    const groups = [
      group({ count: 10 }),
      group({ sentiment: 'neutral', count: 6 }),
      group({ sentiment: 'negative', count: 4 }),
      group({ sentiment: null, crisisLevel: 2, count: 1 }),
    ]
    // (1000 + 390 + 40) / 20 = 71.5, minus 8
    expect(computeBrandHealth(groups, []).score).toBe(64)
    expect(computeBrandHealth([...groups, group({ sentiment: null, crisisLevel: 3, count: 9 })], []).score).toBe(37)
  })
})

describe('overview health score', () => {
  it('covers more than 200 articles of the last 7 days regardless of feed filters', async () => {
    const records = Array.from({ length: 250 }, (_, i) => mention(i, 24))
    records.push(...Array.from({ length: 50 }, (_, i) => mention(300 + i, 48, { sentiment: 'negative' })))
    records.push(mention(900, 8 * 24, { sentiment: 'negative' }))
    const { overview } = await harness(records)

    const expected = { healthScore: 85, healthAnalyzed: 300, healthTotal: 300 }
    expect(await overview()).toMatchObject(expected)
    expect(await overview('?sentiment=negative&limit=1&search=khongtontai&channelType=social')).toMatchObject({
      ...expected,
      totalMentions: 0,
    })
  })

  it('applies manual label overrides, including on pending articles', async () => {
    const records = Array.from({ length: 19 }, (_, i) => mention(i, 5))
    records.push(mention(19, 5, { analysisStatus: 'pending', sentiment: null }))
    const { overview, storage } = await harness(records)
    expect(await overview()).toMatchObject({ healthScore: null, healthAnalyzed: 19, healthTotal: 20 })

    await storage.workflow.upsertOverride({
      mentionId: records[19]!.id,
      sentiment: 'negative',
      crisisLevel: 2,
      userOverridden: true,
      updatedAt: new Date().toISOString(),
    })
    // (1900 + 10) / 20 = 95.5, minus 8
    expect(await overview()).toMatchObject({ healthScore: 88, healthAnalyzed: 20 })
  })
})

describe('BigQueryMentionRepository.healthSignals', () => {
  function repoReturning(payload: unknown) {
    const queries: string[] = []
    const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
      if (!String(url).endsWith('/queries')) return Response.json({})
      queries.push((JSON.parse(String(init?.body)) as { query: string }).query)
      return Response.json(payload)
    }) as unknown as typeof fetch
    const repo = new BigQueryMentionRepository({
      projectId: 'proj',
      datasetId: 'ds',
      tokenProvider: { getAccessToken: async () => 'token' } as never,
      fetchImpl,
    })
    return { repo, queries }
  }

  it('aggregates the window in SQL without a row limit', async () => {
    const { repo, queries } = repoReturning({
      jobComplete: true,
      schema: { fields: ['separate_id', 'sentiment', 'crisis_level', 'cnt'].map((name) => ({ name, type: 'STRING' })) },
      rows: [{ f: [{ v: null }, { v: 'positive' }, { v: '0' }, { v: '5000' }] }],
    })
    expect(await repo.healthSignals('a', 'b', [])).toEqual([group({ count: 5000 })])
    expect(queries.at(-1)).toContain('GROUP BY')
    expect(queries.at(-1)).not.toContain('LIMIT')
  })

  it('fails instead of reporting an empty window when the job is unfinished', async () => {
    const { repo } = repoReturning({ jobComplete: false })
    await expect(repo.healthSignals('a', 'b', [])).rejects.toThrow('BigQuery')
  })
})

describe('health card', () => {
  const render = (kpis: Partial<OverviewKpis>) =>
    renderToStaticMarkup(
      React.createElement(OverviewTab, {
        initialData: {
          kpis: {
            totalMentions: 0,
            openHighCrisisCases: 0,
            spikeRatio24h: 0,
            positive: 0,
            neutral: 0,
            negative: 0,
            pending: 0,
            healthScore: null,
            healthAnalyzed: 7,
            healthTotal: 31,
            ...kpis,
          },
          dailySeries: [],
          clusters: [],
          mentions: [],
          openCasesCount: 0,
          storageStatus: { mode: 'local', mentionsBackend: 'sqlite', workflowBackend: 'local' },
          generatedAt: '2026-12-11T09:00:00+07:00',
        },
      }),
    )

  it('shows the coverage line and a neutral "not enough data" value', () => {
    const html = render({})
    expect(html).toContain('color:var(--sl-muted)">Chưa đủ dữ liệu')
    expect(html).toContain('Dựa trên 7/31 bài đã phân tích (7 ngày)')
  })

  it('shows the score when there is enough data', () => {
    const html = render({ healthScore: 82, healthAnalyzed: 24 })
    expect(html).toContain('82/100')
    expect(html).not.toContain('Chưa đủ dữ liệu')
  })
})
