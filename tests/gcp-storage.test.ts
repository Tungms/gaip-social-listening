import { describe, expect, it, vi } from 'vitest'
import { normalizeMention } from '../src/pipeline/normalize.ts'
import {
  BQ_DIGESTS_TABLE,
  BQ_MENTIONS_TABLE,
  BigQueryMentionRepository,
} from '../src/storage/bigquery-repo.ts'
import {
  BQ_WORKFLOW_TABLES,
  BigQueryWorkflowStore,
} from '../src/storage/bigquery-workflow-store.ts'
import {
  FIRESTORE_COLLECTIONS,
  FirestoreWorkflowStore,
  decodeFirestoreFields,
  decodeFirestoreValue,
  encodeFirestoreFields,
  encodeFirestoreValue,
  type FirestoreDocument,
} from '../src/storage/firestore-store.ts'
import {
  AccessTokenProvider,
  METADATA_PROJECT_URL,
  METADATA_TOKEN_URL,
  resolveGcpProjectId,
} from '../src/storage/gcp-auth.ts'
import { applyOverride, createHybridStorage } from '../src/storage/hybrid-factory.ts'
import { LocalWorkflowStore } from '../src/storage/local-workflow-store.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import type {
  AlertHistoryRecord,
  IncidentCase,
  LabelOverride,
  MentionRecord,
  PluginConfig,
  PressDigestRecord,
  WatchlistRecord,
} from '../src/types.ts'

function makeBaseConfig(overrides: Partial<PluginConfig> = {}): PluginConfig {
  return {
    apifyTokenEnv: 'APIFY_API_TOKEN',
    smccKeyEnv: 'SMCC_API_KEY',
    socialheatKeyEnv: 'SOCIALHEAT_API_KEY',
    webhookUrlEnv: 'CRISIS_WEBHOOK_URL',
    pollIntervalMinutes: 15,
    enableBackgroundPoller: false,
    crisisNegativeThreshold: 0.35,
    crisisSpikeMultiplier: 2.5,
    enabledSources: ['rss_news'],
    apifyActorIds: [],
    smccBaseUrl: '',
    socialheatBaseUrl: '',
    dataDir: '',
    ...overrides,
  }
}

function makeSampleMention(
  overrides: Partial<MentionRecord> & { url?: string; title?: string; publishedAtRaw?: string | null } = {},
): MentionRecord {
  const base = normalizeMention({
    source: overrides.source ?? 'rss_news',
    channelType: overrides.channelType ?? 'press',
    publisher: overrides.publisher ?? 'VnExpress',
    url: overrides.url ?? 'https://vnexpress.net/phu-quoc-apec-2027.html',
    title: overrides.title ?? 'Phú Quốc tăng tốc hạ tầng chuẩn bị APEC 2027',
    content: overrides.content ?? 'Dự án hạ tầng trọng điểm tại Phú Quốc đạt tiến độ.',
    publishedAtRaw:
      overrides.publishedAtRaw !== undefined ? overrides.publishedAtRaw : '2026-12-09T09:00:00+07:00',
    engagementTotal: overrides.engagementTotal ?? 100,
    readCount: overrides.readCount ?? null,
    metricSource: overrides.metricSource ?? 'unavailable',
  })
  return {
    ...base,
    ...overrides,
  }
}

function makeSampleCase(id = 'case-1'): IncidentCase {
  return {
    id,
    title: 'Phản ánh giá dịch vụ bãi biển Phú Quốc',
    clusterId: 'cluster-pq-1',
    mentionIds: ['m-1', 'm-2'],
    status: 'verifying',
    severity: 2,
    assignee: 'Marcom Lead',
    summary: 'Cụm bài phản ánh giá dịch vụ cuối tuần.',
    notes: 'Đang xác minh hiện trường.',
    checklist: [
      {
        id: 'chk-1',
        window: '0-2h',
        department: 'Marcom',
        action: 'Xác minh thông tin hiện trường',
        done: false,
      },
    ],
    drafts: [],
    alertIds: ['alert-1'],
    createdAt: '2026-12-09T03:00:00Z',
    updatedAt: '2026-12-09T04:00:00Z',
  }
}

function makeSampleDigest(id = 'digest-2026-12-09'): PressDigestRecord {
  return {
    id,
    title: 'Báo cáo báo chí ngày 2026-12-09',
    dateFrom: '2026-12-09',
    dateTo: '2026-12-09',
    generatedAt: '2026-12-09T10:00:00Z',
    totalArticles: 5,
    markdown: '# Báo cáo ngày 2026-12-09\n\nTổng 5 bài.',
    html: '<h1>Báo cáo ngày 2026-12-09</h1>',
    reportMeta: { channelType: 'all', totalPositive: 3 },
  }
}

function makeSampleAlert(alertId = 'alert-1'): AlertHistoryRecord {
  return {
    alertId,
    clusterId: 'cluster-pq-1',
    level: 2,
    title: 'Cảnh báo khủng hoảng mức 2 tại Phú Quốc',
    summary: 'Tỷ lệ tiêu cực vượt ngưỡng 35%.',
    sentAt: '2026-12-09T04:30:00Z',
    channel: 'in_app',
    dedupKey: 'dedup-cluster-pq-1',
    mentionIds: ['m-1'],
  }
}

function toBqRow(fields: string[], values: unknown[]): { f: Array<{ v: unknown }> } {
  return {
    f: fields.map((_, idx) => {
      const val = values[idx]
      if (val === null || val === undefined) return { v: null }
      return { v: String(val) }
    }),
  }
}

describe('AccessTokenProvider & resolveGcpProjectId (Task 2.1)', () => {
  it('prioritizes GCP_ACCESS_TOKEN env var over metadata server and gcloud', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const gcloudMock = vi.fn()
    const provider = new AccessTokenProvider({
      env: { GCP_ACCESS_TOKEN: 'env-token-123' },
      fetchImpl: fetchMock,
      execGcloud: gcloudMock,
    })

    const token = await provider.getAccessToken()
    expect(token).toBe('env-token-123')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(gcloudMock).not.toHaveBeenCalled()
  })

  it('fetches from Metadata Server with Metadata-Flavor header and caches minus 60s expiry buffer', async () => {
    let currentTime = 1_000_000
    let callCount = 0
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      callCount += 1
      expect(String(input)).toBe(METADATA_TOKEN_URL)
      const headers = new Headers(init?.headers)
      expect(headers.get('Metadata-Flavor')).toBe('Google')
      return new Response(
        JSON.stringify({ access_token: `meta-token-${callCount}`, expires_in: 120 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })

    const provider = new AccessTokenProvider({
      env: {},
      fetchImpl: fetchMock,
      allowGcloudFallback: false,
      now: () => currentTime,
    })

    // First call fetches token (TTL = 120s - 60s = 60s)
    expect(await provider.getAccessToken()).toBe('meta-token-1')
    expect(callCount).toBe(1)

    // 59s later: still cached
    currentTime += 59_000
    expect(await provider.getAccessToken()).toBe('meta-token-1')
    expect(callCount).toBe(1)

    // 2s later (61s total): buffer expired, refreshes token
    currentTime += 2_000
    expect(await provider.getAccessToken()).toBe('meta-token-2')
    expect(callCount).toBe(2)
  })

  it('falls back to gcloud ADC then gcloud auth print-access-token when metadata server fails', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new Error('ENOTFOUND metadata.google.internal')
    })
    const gcloudMock = vi.fn(async (args: readonly string[]) => {
      if (args.includes('application-default')) return null
      return 'gcloud-user-token-456'
    })

    const provider = new AccessTokenProvider({
      env: {},
      fetchImpl: fetchMock,
      execGcloud: gcloudMock,
    })

    const token = await provider.getAccessToken()
    expect(token).toBe('gcloud-user-token-456')
    expect(gcloudMock).toHaveBeenCalledTimes(2)
    expect(gcloudMock.mock.calls[0]?.[0]).toEqual([
      'auth',
      'application-default',
      'print-access-token',
    ])
    expect(gcloudMock.mock.calls[1]?.[0]).toEqual(['auth', 'print-access-token'])
  })

  it('returns null cleanly without throwing when offline and unauthenticated', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new Error('network unreachable')
    })
    const gcloudMock = vi.fn(async () => null)

    const provider = new AccessTokenProvider({
      env: {},
      fetchImpl: fetchMock,
      execGcloud: gcloudMock,
    })

    await expect(provider.getAccessToken()).resolves.toBeNull()
  })

  it('resolves GCP project ID from config, env, metadata server, or returns null cleanly', async () => {
    expect(await resolveGcpProjectId('explicit-proj', { env: { GOOGLE_CLOUD_PROJECT: 'env-proj' } })).toBe(
      'explicit-proj',
    )
    expect(await resolveGcpProjectId(undefined, { env: { GOOGLE_CLOUD_PROJECT: 'env-proj' } })).toBe(
      'env-proj',
    )
    expect(await resolveGcpProjectId(undefined, { env: { GCLOUD_PROJECT: 'legacy-proj' } })).toBe(
      'legacy-proj',
    )

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe(METADATA_PROJECT_URL)
      expect(new Headers(init?.headers).get('Metadata-Flavor')).toBe('Google')
      return new Response('metadata-proj\n', { status: 200 })
    })
    expect(await resolveGcpProjectId(undefined, { env: {}, fetchImpl: fetchMock })).toBe(
      'metadata-proj',
    )

    const failingFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('offline')
    })
    expect(await resolveGcpProjectId(undefined, { env: {}, fetchImpl: failingFetch })).toBeNull()
  })
})

describe('BigQuery job completion', () => {
  it.each([
    ['still running', { jobComplete: false, jobReference: { jobId: 'running-job' } }],
    ['unknown completion', {}],
    ['query error', { jobComplete: true, errors: [{ message: 'failed' }] }],
  ])('rejects %s for mention writes and workflow reads', async (_name, response) => {
    const fetchMock: typeof fetch = async (input) => String(input).endsWith('/tables')
      ? Response.json({ id: 'table' }) : Response.json(response)
    const options = { projectId: 'test-project', tokenProvider: new AccessTokenProvider({ staticToken: 'test' }), fetchImpl: fetchMock }
    const mentions = new BigQueryMentionRepository(options)
    const workflow = new BigQueryWorkflowStore(options)
    await expect(mentions.deleteByIds(['item'])).rejects.toThrow()
    await expect(workflow.listWatchlists()).rejects.toThrow()
  })
  it.each(['http', 'network'])('rejects %s failures without reporting a completed job', async (failure) => {
    const fetchMock: typeof fetch = async (input) => {
      if (String(input).endsWith('/tables')) return Response.json({ id: 'table' })
      if (failure === 'network') throw new Error('connection lost')
      return new Response('server error', { status: 503 })
    }
    const options = { projectId: 'test-project', tokenProvider: new AccessTokenProvider({ staticToken: 'test' }), fetchImpl: fetchMock }
    await expect(new BigQueryMentionRepository(options).deleteByIds(['item'])).rejects.toThrow()
    await expect(new BigQueryWorkflowStore(options).listWatchlists()).rejects.toThrow()
  })
})

describe('BigQueryMentionRepository (Task 2.2)', () => {
  it('auto-creates gaip_sl_* tables idempotently (ignoring 409), uses DML MERGE + NAMED params, and computes dailyPressReport', async () => {
    const tableInsertCalls: string[] = []
    const queryPayloads: Array<{
      query: string
      parameterMode: string
      useLegacySql: boolean
      queryParameters: Array<{ name: string; parameterValue?: { value?: string } }>
    }> = []
    let insertAllCount = 0

    const mRelevant = makeSampleMention({
      id: 'm-rel-1',
      url: 'https://vnexpress.net/phu-quoc-apec-rel.html',
      title: 'Đầu tư hạ tầng Phú Quốc tăng tốc cho APEC 2027',
      publishedDate: '2026-12-09',
      publishedAt: '2026-12-09T09:00:00+07:00',
      dateUncertain: false,
      analysisStatus: 'analyzed',
      isRelevant: true,
      isOldRecycled: false,
      sentiment: 'positive',
      crisisLevel: 0,
      publisherTier: 1,
      engagementTotal: 250,
      readCount: null,
      metricSource: 'social_engagement_proxy',
    })

    const mDateUncertain = makeSampleMention({
      id: 'm-unc-2',
      url: 'https://tuoitre.vn/phu-quoc-khong-ro-ngay.html',
      title: 'Đầu tư hạ tầng Phú Quốc bài thiếu ngày đăng',
      publishedDate: '2026-12-09',
      publishedAt: '2026-12-09T08:00:00+07:00',
      dateUncertain: true,
      analysisStatus: 'analyzed',
      isRelevant: true,
      isOldRecycled: false,
      sentiment: 'neutral',
      crisisLevel: 0,
      publisherTier: 1,
      engagementTotal: 100,
      readCount: null,
      metricSource: 'unavailable',
    })

    const mentionFields = [
      'id',
      'source',
      'channel_type',
      'publisher',
      'publisher_tier',
      'url',
      'canonical_url',
      'title',
      'content',
      'media_type',
      'media_text',
      'published_at',
      'published_date',
      'date_uncertain',
      'collected_at',
      'read_count',
      'engagement_total',
      'metric_source',
      'analysis_status',
      'is_relevant',
      'is_old_recycled',
      'sentiment',
      'crisis_level',
      'topic',
      'event_cluster_id',
      'summary',
    ]

    const serializeMentionRow = (m: MentionRecord) =>
      toBqRow(mentionFields, [
        m.id,
        m.source,
        m.channelType,
        m.publisher,
        m.publisherTier,
        m.url,
        m.canonicalUrl,
        m.title,
        m.content,
        m.mediaType,
        m.mediaText,
        m.publishedAt,
        m.publishedDate,
        m.dateUncertain,
        m.collectedAt,
        m.readCount,
        m.engagementTotal,
        m.metricSource,
        m.analysisStatus,
        m.isRelevant,
        m.isOldRecycled,
        m.sentiment,
        m.crisisLevel,
        m.topic,
        m.eventClusterId,
        m.summary,
      ])

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined

      // Auto-create table (return 409 for mentions, 200 for digests)
      if (url.endsWith('/tables') && init?.method === 'POST') {
        const tableId = body.tableReference.tableId as string
        tableInsertCalls.push(tableId)
        if (tableId === BQ_MENTIONS_TABLE) {
          return new Response('Already Exists', { status: 409 })
        }
        return new Response(JSON.stringify({ id: tableId }), { status: 200 })
      }

      // Streaming insertAll must NEVER be called
      if (url.includes('/insertAll') && init?.method === 'POST') {
        insertAllCount += 1
        return new Response(JSON.stringify({}), { status: 200 })
      }

      // Queries
      if (url.endsWith('/queries') && init?.method === 'POST') {
        queryPayloads.push(body)
        const sql = body.query as string

        if (sql.includes('FROM latest_digests')) {
          const digestFields = [
            'id',
            'title',
            'date_from',
            'date_to',
            'generated_at',
            'total_articles',
            'markdown',
            'html',
            'report_meta_json',
          ]
          return new Response(
            JSON.stringify({
              jobComplete: true,
              schema: { fields: digestFields.map((name) => ({ name, type: 'STRING' })) },
              rows: [
                toBqRow(digestFields, [
                  'digest-2026-12-09',
                  'Báo cáo báo chí ngày 2026-12-09',
                  '2026-12-09',
                  '2026-12-09',
                  '2026-12-09T10:00:00Z',
                  5,
                  '# Báo cáo',
                  '<h1>Báo cáo</h1>',
                  JSON.stringify({ totalPositive: 3 }),
                ]),
              ],
            }),
            { status: 200 },
          )
        }

        if (sql.includes('is_old_recycled = FALSE') && sql.includes('is_relevant = TRUE')) {
          return new Response(
            JSON.stringify({
              jobComplete: true,
              schema: { fields: mentionFields.map((name) => ({ name, type: 'STRING' })) },
              rows: [serializeMentionRow(mRelevant), serializeMentionRow(mDateUncertain)],
            }),
            { status: 200 },
          )
        }

        if (sql.includes('COUNT(*) AS cnt')) {
          return new Response(
            JSON.stringify({
              jobComplete: true,
              schema: { fields: [{ name: 'cnt', type: 'INTEGER' }] },
              rows: [toBqRow(['cnt'], [7])],
            }),
            { status: 200 },
          )
        }

        return new Response(
          JSON.stringify({
            jobComplete: true,
            schema: { fields: mentionFields.map((name) => ({ name, type: 'STRING' })) },
            rows: [],
          }),
          { status: 200 },
        )
      }

      return new Response('Not Found', { status: 404 })
    })

    const tokenProvider = new AccessTokenProvider({ staticToken: 'test-bq-token' })
    const repo = new BigQueryMentionRepository({
      projectId: 'sgr-hack-agentcore',
      tokenProvider,
      fetchImpl: fetchMock,
    })

    // Concurrent ensureTables mutex should create each table only once
    await Promise.all([repo.ensureTables(), repo.ensureTables()])
    expect(tableInsertCalls).toEqual([BQ_MENTIONS_TABLE, BQ_DIGESTS_TABLE])

    // Upsert uses DML MERGE into gaip_sl_mentions (never streaming insertAll)
    const upsertRes = await repo.upsertMany([mRelevant])
    expect(upsertRes.inserted).toBe(1)
    expect(insertAllCount).toBe(0)
    expect(
      queryPayloads.some(
        (p) => p.query.includes('MERGE') && p.query.includes(`.${BQ_MENTIONS_TABLE}\``),
      ),
    ).toBe(true)

    // dailyPressReport filters dateUncertain and matches Vietnamese keyword "đầu tư"
    const report = await repo.dailyPressReport({
      dateFrom: '2026-12-09',
      dateTo: '2026-12-09',
      keywords: ['đầu tư'],
    })
    expect(report.totals.totalArticles).toBe(1)
    expect(report.totals.dateUncertainExcluded).toBe(1)
    expect(report.totals.readCountTotal).toBeNull()
    expect(report.totals.metricSources).toEqual(['social_engagement_proxy'])

    // countByPublishedWindow & saveDigest / listDigests (DML MERGE on gaip_sl_digests)
    expect(await repo.countByPublishedWindow('2026-12-08T00:00:00Z', '2026-12-09T23:59:59Z')).toBe(7)
    await repo.saveDigest(makeSampleDigest())
    expect(insertAllCount).toBe(0)
    expect(
      queryPayloads.some(
        (p) => p.query.includes('MERGE') && p.query.includes(`.${BQ_DIGESTS_TABLE}\``),
      ),
    ).toBe(true)
    const digests = await repo.listDigests(10)
    expect(digests).toHaveLength(1)
    expect(digests[0]?.id).toBe('digest-2026-12-09')

    // Every BigQuery SQL query MUST use NAMED parameters and ONLY gaip_sl_* tables
    expect(queryPayloads.length).toBeGreaterThan(0)
    for (const payload of queryPayloads) {
      expect(payload.parameterMode).toBe('NAMED')
      expect(payload.useLegacySql).toBe(false)
      expect(
        payload.query.includes(`.${BQ_MENTIONS_TABLE}\``) ||
          payload.query.includes(`.${BQ_DIGESTS_TABLE}\``),
      ).toBe(true)
    }

    // 2-word brand search "Sun Group" uses whole-word contiguous REGEXP_CONTAINS phrase pattern
    queryPayloads.length = 0
    await repo.query({ search: 'Sun Group', limit: 10 })
    const phraseQuery = queryPayloads.find((p) => p.query.includes('@searchPhrasePattern'))
    expect(phraseQuery).toBeDefined()
    expect(phraseQuery!.query).toContain('REGEXP_CONTAINS(')
    const patternVal = phraseQuery!.queryParameters.find((p) => p.name === 'searchPhrasePattern')
      ?.parameterValue?.value
    expect(patternVal).toBeTruthy()
    const re = new RegExp(patternVal!, 'u')
    expect(re.test('tập đoàn sun group đầu tư phú quốc')).toBe(true)
    expect(re.test('sun art & legacy ra mắt cùng vingroup')).toBe(false)
    expect(re.test('samsung công bố group mới')).toBe(false)
  })
})

describe('BigQueryWorkflowStore (V2 Cloud Run BigQuery Fallback)', () => {
  it('creates all gaip_sl_* workflow tables idempotently via mutex and performs full CRUD with NAMED params', async () => {
    const tableInsertCalls: string[] = []
    const queryPayloads: Array<{
      query: string
      parameterMode: string
      useLegacySql: boolean
      location: string
      queryParameters: Array<{
        name: string
        parameterValue?: { value?: string; arrayValues?: Array<{ value: string }> }
      }>
    }> = []
    let insertAllCount = 0

    const casesDb = new Map<string, string>()
    const overridesDb = new Map<string, string>()
    const watchlistsDb = new Map<string, string>()
    const alertsDb = new Map<string, string>()
    const digestsDb = new Map<string, Record<string, unknown>>()

    const getParam = (
      params: Array<{
        name: string
        parameterValue?: { value?: string; arrayValues?: Array<{ value: string }> }
      }>,
      name: string,
    ): string => params.find((p) => p.name === name)?.parameterValue?.value ?? ''

    const getArrayParam = (
      params: Array<{
        name: string
        parameterValue?: { value?: string; arrayValues?: Array<{ value: string }> }
      }>,
      name: string,
    ): string[] =>
      (params.find((p) => p.name === name)?.parameterValue?.arrayValues ?? []).map((x) => x.value)

    const payloadRows = (values: string[]) => ({
      jobComplete: true,
      schema: { fields: [{ name: 'payload_json', type: 'STRING' }] },
      rows: values.map((v) => toBqRow(['payload_json'], [v])),
    })

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined

      if (url.includes('/insertAll')) {
        insertAllCount += 1
        return new Response('{}', { status: 200 })
      }

      if (url.endsWith('/tables') && init?.method === 'POST') {
        const tableId = body.tableReference.tableId as string
        tableInsertCalls.push(tableId)
        if (tableId === BQ_WORKFLOW_TABLES.digests) {
          return new Response('Already Exists', { status: 409 })
        }
        return new Response(JSON.stringify({ id: tableId }), { status: 200 })
      }

      if (url.endsWith('/queries') && init?.method === 'POST') {
        queryPayloads.push(body)
        const sql = body.query as string
        const params = (body.queryParameters ?? []) as Array<{
          name: string
          parameterValue?: { value?: string; arrayValues?: Array<{ value: string }> }
        }>

        const handleIdTable = (table: string, map: Map<string, string>) => {
          if (sql.startsWith('MERGE') && sql.includes(`.${table}\``)) {
            map.set(getParam(params, 'id'), getParam(params, 'payloadJson'))
            return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
          }
          if (sql.startsWith('DELETE') && sql.includes(`.${table}\``)) {
            map.delete(getParam(params, 'id'))
            return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
          }
          if (sql.includes(`.${table}\``) && sql.includes('WHERE id = @id')) {
            const val = map.get(getParam(params, 'id'))
            return new Response(JSON.stringify(payloadRows(val ? [val] : [])), { status: 200 })
          }
          if (sql.includes(`.${table}\``)) {
            return new Response(JSON.stringify(payloadRows([...map.values()])), { status: 200 })
          }
          return null
        }

        const caseRes = handleIdTable(BQ_WORKFLOW_TABLES.cases, casesDb)
        if (caseRes) return caseRes
        const wlRes = handleIdTable(BQ_WORKFLOW_TABLES.watchlists, watchlistsDb)
        if (wlRes) return wlRes
        const alertRes = handleIdTable(BQ_WORKFLOW_TABLES.alerts, alertsDb)
        if (alertRes) return alertRes

        // Overrides table
        if (sql.startsWith('MERGE') && sql.includes(`.${BQ_WORKFLOW_TABLES.overrides}\``)) {
          overridesDb.set(getParam(params, 'mentionId'), getParam(params, 'payloadJson'))
          return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.overrides}\``) && sql.includes('WHERE mention_id = @mentionId')) {
          const val = overridesDb.get(getParam(params, 'mentionId'))
          return new Response(JSON.stringify(payloadRows(val ? [val] : [])), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.overrides}\``) && sql.includes('IN UNNEST(@mentionIds)')) {
          const ids = new Set(getArrayParam(params, 'mentionIds'))
          const vals = [...overridesDb.entries()]
            .filter(([k]) => ids.has(k))
            .map(([, v]) => v)
          return new Response(JSON.stringify(payloadRows(vals)), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.overrides}\``)) {
          return new Response(JSON.stringify(payloadRows([...overridesDb.values()])), { status: 200 })
        }

        // Digests table (shared gaip_sl_digests schema)
        if (sql.startsWith('MERGE') && sql.includes(`.${BQ_WORKFLOW_TABLES.digests}\``)) {
          const id = getParam(params, 'id')
          const html = getParam(params, 'html')
          digestsDb.set(id, {
            id,
            title: getParam(params, 'title'),
            date_from: getParam(params, 'dateFrom'),
            date_to: getParam(params, 'dateTo'),
            generated_at: getParam(params, 'generatedAt'),
            total_articles: Number(getParam(params, 'totalArticles')),
            markdown: getParam(params, 'markdown'),
            html: html.length > 0 ? html : null,
            report_meta_json: getParam(params, 'reportMetaJson'),
          })
          return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.digests}\``)) {
          const fields = [
            'id',
            'title',
            'date_from',
            'date_to',
            'generated_at',
            'total_articles',
            'markdown',
            'html',
            'report_meta_json',
          ]
          const rows = [...digestsDb.values()].map((d) =>
            toBqRow(
              fields,
              fields.map((f) => d[f]),
            ),
          )
          return new Response(
            JSON.stringify({
              jobComplete: true,
              schema: { fields: fields.map((name) => ({ name, type: 'STRING' })) },
              rows,
            }),
            { status: 200 },
          )
        }
      }

      return new Response('Not Found', { status: 404 })
    })

    const store = new BigQueryWorkflowStore({
      projectId: 'sgr-hack-agentcore',
      tokenProvider: new AccessTokenProvider({ staticToken: 'test-bq-wf-token' }),
      fetchImpl: fetchMock,
    })

    // Concurrent ensureTables mutex must create each table only once
    await Promise.all([store.ensureTables(), store.ensureTables()])
    expect(tableInsertCalls).toEqual([
      BQ_WORKFLOW_TABLES.cases,
      BQ_WORKFLOW_TABLES.overrides,
      BQ_WORKFLOW_TABLES.watchlists,
      BQ_WORKFLOW_TABLES.alerts,
      BQ_WORKFLOW_TABLES.digests,
    ])

    // Cases CRUD
    const c1 = makeSampleCase('case-bq-1')
    await store.upsertCase(c1)
    expect(await store.getCase('case-bq-1')).toEqual(c1)
    expect(await store.listCases({ status: 'verifying', minSeverity: 2 })).toEqual([c1])
    expect(await store.listCases({ status: 'resolved' })).toEqual([])
    expect(await store.deleteCase('case-bq-1')).toBe(true)
    expect(await store.deleteCase('case-bq-1')).toBe(false)
    expect(await store.getCase('case-bq-1')).toBeUndefined()

    // Overrides CRUD
    const ov1: LabelOverride = {
      mentionId: 'm-bq-1',
      isRelevant: true,
      sentiment: 'negative',
      crisisLevel: 3,
      socialCareTag: 'real_customer',
      handledStatus: 'in_progress',
      userOverridden: true,
      updatedAt: '2026-12-09T06:00:00Z',
      note: 'Xác minh khách thật tại Phú Quốc',
    }
    const ov2: LabelOverride = {
      mentionId: 'm-bq-2',
      sentiment: 'positive',
      userOverridden: true,
      updatedAt: '2026-12-09T05:00:00Z',
    }
    await store.upsertOverride(ov1)
    await store.upsertOverride(ov2)
    expect(await store.getOverride('m-bq-1')).toEqual(ov1)
    expect(await store.listOverrides()).toEqual([ov1, ov2])
    expect(await store.listOverrides(['m-bq-1'])).toEqual([ov1])

    // Watchlists CRUD
    const wl: WatchlistRecord = {
      id: 'wl-bq-1',
      name: 'Phú Quốc APEC 2027',
      keywords: ['Phú Quốc', 'APEC 2027'],
      excludeKeywords: ['bất động sản ảo'],
      sources: ['rss_news', 'apify'],
      enabled: true,
      crisisNegativeRatio: 0.35,
      crisisSpikeMultiplier: 2.5,
    }
    await store.upsertWatchlist(wl)
    expect(await store.getWatchlist('wl-bq-1')).toEqual(wl)
    expect(await store.listWatchlists()).toEqual([wl])
    expect(await store.deleteWatchlist('wl-bq-1')).toBe(true)
    expect(await store.getWatchlist('wl-bq-1')).toBeUndefined()

    // Alerts CRUD
    const alert = makeSampleAlert('alert-bq-1')
    await store.recordAlert(alert)
    expect(await store.listAlerts()).toEqual([alert])
    expect(await store.listUnreadAlerts()).toEqual([alert])
    expect(await store.findAlertByDedupKey(alert.dedupKey)).toEqual(alert)
    expect(await store.markAlertRead('alert-bq-1')).toBe(true)
    expect(await store.listUnreadAlerts()).toEqual([])
    expect(await store.markAlertRead('alert-missing')).toBe(false)

    // Digests CRUD (shared gaip_sl_digests table)
    const digest = makeSampleDigest('digest-bq-1')
    await store.saveDigest(digest)
    expect(await store.listDigests(10)).toEqual([digest])

    // Verify zero insertAll calls, NAMED params, Standard SQL, and strict gaip_sl_* table isolation
    expect(insertAllCount).toBe(0)
    expect(queryPayloads.length).toBeGreaterThan(0)
    const allowedTables = Object.values(BQ_WORKFLOW_TABLES)
    for (const payload of queryPayloads) {
      expect(payload.parameterMode).toBe('NAMED')
      expect(payload.useLegacySql).toBe(false)
      expect(payload.location).toBe('asia-southeast1')
      expect(allowedTables.some((t) => payload.query.includes(`.${t}\``))).toBe(true)
    }

    store.close()
  })

  it('caches listCases/getCase within TTL, updates cache on upsertCase, removes on deleteCase, and clears on close()', async () => {
    let nowMs = 1_000_000
    const casesDb = new Map<string, string>()
    let selectAllCount = 0
    let selectByIdCount = 0
    let mergeCount = 0
    let deleteCount = 0

    const getParam = (
      params: Array<{ name: string; parameterValue?: { value?: string } }>,
      name: string,
    ): string => params.find((p) => p.name === name)?.parameterValue?.value ?? ''

    const payloadRows = (values: string[]) => ({
      jobComplete: true,
      schema: { fields: [{ name: 'payload_json', type: 'STRING' }] },
      rows: values.map((v) => toBqRow(['payload_json'], [v])),
    })

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (url.endsWith('/tables') && init?.method === 'POST') {
        return new Response('Already Exists', { status: 409 })
      }
      if (url.endsWith('/queries') && init?.method === 'POST') {
        const sql = body.query as string
        const params = (body.queryParameters ?? []) as Array<{
          name: string
          parameterValue?: { value?: string }
        }>
        if (sql.startsWith('MERGE') && sql.includes(`.${BQ_WORKFLOW_TABLES.cases}\``)) {
          mergeCount += 1
          casesDb.set(getParam(params, 'id'), getParam(params, 'payloadJson'))
          return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
        }
        if (sql.startsWith('DELETE') && sql.includes(`.${BQ_WORKFLOW_TABLES.cases}\``)) {
          deleteCount += 1
          casesDb.delete(getParam(params, 'id'))
          return new Response(JSON.stringify({ jobComplete: true, rows: [] }), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.cases}\``) && sql.includes('WHERE id = @id')) {
          selectByIdCount += 1
          const val = casesDb.get(getParam(params, 'id'))
          return new Response(JSON.stringify(payloadRows(val ? [val] : [])), { status: 200 })
        }
        if (sql.includes(`.${BQ_WORKFLOW_TABLES.cases}\``)) {
          selectAllCount += 1
          return new Response(JSON.stringify(payloadRows([...casesDb.values()])), { status: 200 })
        }
      }
      return new Response('Not Found', { status: 404 })
    })

    const store = new BigQueryWorkflowStore({
      projectId: 'sgr-hack-agentcore',
      tokenProvider: new AccessTokenProvider({ staticToken: 'test-bq-cache-token' }),
      fetchImpl: fetchMock,
      casesCacheTtlMs: 15_000,
      now: () => nowMs,
    })

    const c1 = makeSampleCase('case-cache-1')
    casesDb.set(c1.id, JSON.stringify(c1))

    // 1. Cold listCases -> 1 SELECT
    expect(await store.listCases()).toEqual([c1])
    expect(selectAllCount).toBe(1)

    // 2. Warm listCases & getCase within TTL -> 0 additional SELECTs
    nowMs += 5_000
    expect(await store.listCases({ status: 'verifying' })).toEqual([c1])
    expect(await store.getCase('case-cache-1')).toEqual(c1)
    expect(await store.getCase('case-missing')).toBeUndefined()
    expect(selectAllCount).toBe(1)
    expect(selectByIdCount).toBe(0)

    // 3. upsertCase updates warm cache immediately -> subsequent getCase/listCases hit memory with fresh checklist
    const updatedCase: IncidentCase = {
      ...c1,
      checklist: [{ ...c1.checklist[0]!, done: true, updatedAt: '2026-12-09T05:00:00Z' }],
      updatedAt: '2026-12-09T05:00:00Z',
    }
    await store.upsertCase(updatedCase)
    expect(mergeCount).toBe(1)
    expect(await store.getCase('case-cache-1')).toEqual(updatedCase)
    expect(await store.listCases()).toEqual([updatedCase])
    expect(selectAllCount).toBe(1)
    expect(selectByIdCount).toBe(0)

    // 4. deleteCase removes from warm cache immediately
    expect(await store.deleteCase('case-cache-1')).toBe(true)
    expect(deleteCount).toBe(1)
    expect(await store.getCase('case-cache-1')).toBeUndefined()
    expect(await store.listCases()).toEqual([])
    expect(selectAllCount).toBe(1)

    // 5. After TTL expires, listCases queries BigQuery again
    const c2 = makeSampleCase('case-cache-2')
    casesDb.set(c2.id, JSON.stringify(c2))
    nowMs += 20_000
    expect(await store.listCases()).toEqual([c2])
    expect(selectAllCount).toBe(2)

    // 6. close() clears caches so next read queries BigQuery
    store.close()
    expect(await store.getCase('case-cache-2')).toEqual(c2)
    expect(selectByIdCount).toBe(2) // 1 from deleteById + 1 after close()
  })
})

describe('FirestoreWorkflowStore (Task 2.3)', () => {
  it('encodes and decodes nested objects, arrays, numbers, booleans, and nulls cleanly', () => {
    const sample = {
      str: 'Phú Quốc APEC 2027',
      int: 42,
      float: 0.75,
      bool: true,
      nil: null,
      undef: undefined,
      arr: ['a', 1, false, null, { nested: 'ok' }],
      map: { level: 3, tags: ['crisis', 'press'] },
    }

    const encoded = encodeFirestoreFields(sample)
    expect(encoded.undef).toBeUndefined()
    expect(encoded.int).toEqual({ integerValue: '42' })
    expect(encoded.float).toEqual({ doubleValue: 0.75 })
    expect(encoded.nil).toEqual({ nullValue: null })

    const decoded = decodeFirestoreFields(encoded)
    expect(decoded).toEqual({
      str: 'Phú Quốc APEC 2027',
      int: 42,
      float: 0.75,
      bool: true,
      nil: null,
      arr: ['a', 1, false, null, { nested: 'ok' }],
      map: { level: 3, tags: ['crisis', 'press'] },
    })
    expect(decodeFirestoreValue(encodeFirestoreValue([]))).toEqual([])
  })

  it('performs CRUD on gaip_sl_cases, gaip_sl_overrides, and gaip_sl_alerts via REST v1', async () => {
    const db = new Map<string, Map<string, FirestoreDocument>>()
    const touchedCollections = new Set<string>()

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      const parts = url.pathname.split('/documents/')[1]?.split('/') ?? []
      const collection = parts[0] ?? ''
      const docId = parts[1] ? decodeURIComponent(parts[1]) : undefined
      touchedCollections.add(collection)

      const colMap = db.get(collection) ?? new Map<string, FirestoreDocument>()
      db.set(collection, colMap)

      const method = init?.method ?? 'GET'
      if (method === 'PATCH' && docId) {
        const body = JSON.parse(String(init?.body)) as FirestoreDocument
        colMap.set(docId, { name: `${collection}/${docId}`, fields: body.fields })
        return new Response(JSON.stringify(colMap.get(docId)), { status: 200 })
      }
      if (method === 'GET' && docId) {
        const doc = colMap.get(docId)
        if (!doc) return new Response('Not Found', { status: 404 })
        return new Response(JSON.stringify(doc), { status: 200 })
      }
      if (method === 'GET' && !docId) {
        return new Response(JSON.stringify({ documents: [...colMap.values()] }), { status: 200 })
      }
      if (method === 'DELETE' && docId) {
        colMap.delete(docId)
        return new Response('{}', { status: 200 })
      }
      return new Response('Method Not Allowed', { status: 405 })
    })

    const store = new FirestoreWorkflowStore({
      projectId: 'sgr-hack-agentcore',
      tokenProvider: new AccessTokenProvider({ staticToken: 'test-fs-token' }),
      fetchImpl: fetchMock,
    })

    // Cases CRUD
    const c1 = makeSampleCase('case-fs-1')
    await store.upsertCase(c1)
    expect(await store.getCase('case-fs-1')).toEqual(c1)
    expect(await store.listCases({ status: 'verifying', minSeverity: 2 })).toHaveLength(1)
    expect(await store.deleteCase('case-fs-1')).toBe(true)
    expect(await store.getCase('case-fs-1')).toBeUndefined()

    // Overrides CRUD
    const ov: LabelOverride = {
      mentionId: 'm-99',
      isRelevant: true,
      sentiment: 'negative',
      crisisLevel: 3,
      socialCareTag: 'real_customer',
      handledStatus: 'in_progress',
      userOverridden: true,
      updatedAt: '2026-12-09T05:00:00Z',
      note: 'Khách hàng thật phản ánh tại quầy vé',
    }
    await store.upsertOverride(ov)
    expect(await store.getOverride('m-99')).toEqual(ov)
    expect(await store.listOverrides(['m-99'])).toHaveLength(1)

    // Alerts CRUD + markAlertRead
    const alert = makeSampleAlert('alert-fs-1')
    await store.recordAlert(alert)
    expect(await store.listUnreadAlerts()).toHaveLength(1)
    expect(await store.findAlertByDedupKey(alert.dedupKey)).toEqual(alert)
    expect(await store.markAlertRead('alert-fs-1')).toBe(true)
    expect(await store.listUnreadAlerts()).toHaveLength(0)

    // Verify ONLY gaip_sl_* collections were touched
    const allowed = new Set<string>(Object.values(FIRESTORE_COLLECTIONS))
    for (const col of touchedCollections) {
      expect(allowed.has(col)).toBe(true)
    }
  })
})

describe('LocalWorkflowStore & hybrid-factory (Tasks 2.3 & 2.4)', () => {
  it('supports LocalWorkflowStore CRUD and durable alert read tracking on SQLite', async () => {
    const repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)
    const store = new LocalWorkflowStore({ repo, watchlists })

    try {
      const c1 = makeSampleCase('case-local-1')
      await store.upsertCase(c1)
      expect(store.getCase('case-local-1')).toEqual(c1)
      expect(store.listCases({ status: 'verifying' })).toHaveLength(1)

      const d1 = makeSampleDigest('digest-local-1')
      await store.saveDigest(d1)
      expect(store.listDigests(10)).toEqual([d1])

      const a1 = makeSampleAlert('alert-local-1')
      await store.recordAlert(a1)
      expect(store.listUnreadAlerts()).toHaveLength(1)
      expect(await store.markAlertRead('alert-local-1')).toBe(true)
      expect(store.listUnreadAlerts()).toHaveLength(0)
      expect(store.listAlerts()[0]?.readAt).toBeTruthy()
    } finally {
      repo.close()
    }
  })

  it('auto-falls back cleanly to local storage when offline without ADC token', async () => {
    const warnMock = vi.fn()
    const failingFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('offline')
    })

    const hybrid = await createHybridStorage({
      config: makeBaseConfig({ storageMode: 'auto' }),
      watchlists: new MemoryWatchlistStore(true),
      dbPath: ':memory:',
      logger: { warn: warnMock },
      fetchImpl: failingFetch,
      env: {},
      tokenProviderOptions: { allowGcloudFallback: false },
    })

    try {
      expect(hybrid.status.mode).toBe('local')
      expect(hybrid.status.mentionsBackend).toBe('sqlite')
      expect(hybrid.status.workflowBackend).toBe('local')
      expect(hybrid.status.fallbackReason).toBeTruthy()
      expect(warnMock).toHaveBeenCalled()
    } finally {
      await hybrid.close()
    }
  })

  it('activates GCP mode when ADC token, project ID, and BigQuery/Firestore probes succeed', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      if (url.includes('bigquery.googleapis.com') && init?.method === 'GET') {
        return new Response(JSON.stringify({ id: 'sgr-hack-agentcore:marcom_social_listening' }), {
          status: 200,
        })
      }
      if (url.includes('bigquery.googleapis.com') && url.endsWith('/tables')) {
        return new Response('Already Exists', { status: 409 })
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(JSON.stringify({ documents: [] }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    })

    const hybrid = await createHybridStorage({
      config: makeBaseConfig({
        storageMode: 'auto',
        gcpProjectId: 'sgr-hack-agentcore',
      }),
      fetchImpl: fetchMock,
      env: { GCP_ACCESS_TOKEN: 'live-adc-token' },
    })

    try {
      expect(hybrid.status).toEqual({
        mode: 'gcp',
        mentionsBackend: 'bigquery',
        workflowBackend: 'firestore',
        gcpProjectId: 'sgr-hack-agentcore',
        bigQueryDataset: 'marcom_social_listening',
      })
    } finally {
      await hybrid.close()
    }
  })

  it('activates Tier 2 BigQuery-only Cloud mode when BigQuery probe succeeds (200) and Firestore API is disabled (403)', async () => {
    const warnMock = vi.fn()
    const createdTables = new Set<string>()
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      if (url.includes('bigquery.googleapis.com') && init?.method === 'GET') {
        return new Response(JSON.stringify({ id: 'sgr-hack-agentcore:marcom_social_listening' }), {
          status: 200,
        })
      }
      if (url.includes('bigquery.googleapis.com') && url.endsWith('/tables')) {
        const body = JSON.parse(String(init?.body)) as { tableReference: { tableId: string } }
        createdTables.add(body.tableReference.tableId)
        return new Response('Already Exists', { status: 409 })
      }
      if (url.includes('firestore.googleapis.com')) {
        return new Response(
          JSON.stringify({
            error: {
              code: 403,
              message:
                'Cloud Firestore API has not been used in project sgr-hack-agentcore before or it is disabled.',
            },
          }),
          { status: 403 },
        )
      }
      return new Response('Not Found', { status: 404 })
    })

    const hybrid = await createHybridStorage({
      config: makeBaseConfig({
        storageMode: 'auto',
        gcpProjectId: 'sgr-hack-agentcore',
      }),
      logger: { warn: warnMock },
      fetchImpl: fetchMock,
      env: { GCP_ACCESS_TOKEN: 'live-adc-token' },
    })

    try {
      expect(hybrid.status.mode).toBe('gcp')
      expect(hybrid.status.mentionsBackend).toBe('bigquery')
      expect(hybrid.status.workflowBackend).toBe('bigquery')
      expect(hybrid.status.gcpProjectId).toBe('sgr-hack-agentcore')
      expect(hybrid.status.bigQueryDataset).toBe('marcom_social_listening')
      expect(hybrid.status.fallbackReason).toContain('Firestore')
      expect(hybrid.status.fallbackReason).toContain('BigQuery')
      expect(hybrid.workflow).toBeInstanceOf(BigQueryWorkflowStore)
      expect(warnMock).toHaveBeenCalled()
      expect(createdTables.has(BQ_MENTIONS_TABLE)).toBe(true)
      expect(createdTables.has(BQ_WORKFLOW_TABLES.cases)).toBe(true)
      expect(createdTables.has(BQ_WORKFLOW_TABLES.overrides)).toBe(true)
      expect(createdTables.has(BQ_WORKFLOW_TABLES.watchlists)).toBe(true)
      expect(createdTables.has(BQ_WORKFLOW_TABLES.alerts)).toBe(true)
      expect(createdTables.has(BQ_WORKFLOW_TABLES.digests)).toBe(true)
    } finally {
      await hybrid.close()
    }
  })

  it('merges Human-in-the-loop overrides consistently over AI labels across queries and dailyPressReport', async () => {
    const hybrid = await createHybridStorage({
      config: makeBaseConfig({ storageMode: 'local' }),
      watchlists: new MemoryWatchlistStore(true),
      dbPath: ':memory:',
    })

    try {
      const m1 = makeSampleMention({
        id: 'm-override-1',
        url: 'https://facebook.com/posts/999',
        channelType: 'social',
        publisher: 'Group Phú Quốc',
        title: 'Bình luận chê giá dịch vụ cáp treo',
        content: 'Khách phản ánh giá vé và thời gian chờ.',
        publishedAtRaw: '2026-12-09T10:00:00+07:00',
        engagementTotal: 500,
        metricSource: 'social_engagement_proxy',
      })
      await hybrid.mentions.upsertMany([m1])
      await hybrid.mentions.saveAnalysis([
        {
          id: m1.id,
          isRelevant: false,
          isOldRecycled: false,
          sentiment: 'neutral',
          crisisLevel: 0,
          topic: 'khác',
          summary: 'AI phân loại nhầm là không liên quan.',
        },
      ])

      // Before override: excluded from dailyPressReport because AI marked isRelevant = false
      const beforeReport = await hybrid.getEffectiveDailyPressReport({
        dateFrom: '2026-12-09',
        dateTo: '2026-12-09',
      })
      expect(beforeReport.totals.totalArticles).toBe(0)

      // Human overrides AI classification
      const override: LabelOverride = {
        mentionId: m1.id,
        isRelevant: true,
        sentiment: 'negative',
        crisisLevel: 2,
        topic: 'dịch vụ khách hàng',
        summary: 'Phản ánh thật của du khách, cần CSKH xử lý.',
        socialCareTag: 'real_customer',
        handledStatus: 'in_progress',
        userOverridden: true,
        updatedAt: '2026-12-09T11:00:00Z',
        note: 'Đã xác minh khách hàng thật',
      }
      await hybrid.workflow.upsertOverride(override)

      const directMerged = applyOverride(m1, override)
      expect(directMerged.userOverridden).toBe(true)
      expect(directMerged.socialCareTag).toBe('real_customer')
      expect(directMerged.handledStatus).toBe('in_progress')

      // Effective query reflects override
      const effectiveQuery = await hybrid.getEffectiveMentions({
        onlyRelevant: true,
        sentiment: 'negative',
        minCrisisLevel: 2,
      })
      expect(effectiveQuery.items).toHaveLength(1)
      expect(effectiveQuery.items[0]?.userOverridden).toBe(true)
      expect(effectiveQuery.items[0]?.crisisLevel).toBe(2)
      expect(effectiveQuery.stats.negative).toBe(1)

      // Effective dailyPressReport also reflects override
      const afterReport = await hybrid.getEffectiveDailyPressReport({
        dateFrom: '2026-12-09',
        dateTo: '2026-12-09',
      })
      expect(afterReport.totals.totalArticles).toBe(1)
      expect(afterReport.totals.negative).toBe(1)
      expect(afterReport.totals.engagementTotal).toBe(500)
    } finally {
      await hybrid.close()
    }
  })

  it('exports and imports portable JSON backup with Zod validation and deduplication', async () => {
    const source = await createHybridStorage({
      config: makeBaseConfig({ storageMode: 'local' }),
      watchlists: new MemoryWatchlistStore(true),
      dbPath: ':memory:',
    })
    const target = await createHybridStorage({
      config: makeBaseConfig({ storageMode: 'local' }),
      watchlists: new MemoryWatchlistStore(false),
      dbPath: ':memory:',
    })

    try {
      const m1 = makeSampleMention({ id: 'm-bak-1' })
      await source.mentions.upsertMany([m1])
      await source.workflow.upsertCase(makeSampleCase('case-bak-1'))
      await source.workflow.upsertOverride({
        mentionId: 'm-bak-1',
        sentiment: 'positive',
        crisisLevel: 0,
        userOverridden: true,
        updatedAt: '2026-12-09T09:30:00Z',
      })
      await source.workflow.saveDigest(makeSampleDigest('digest-bak-1'))

      const bundle = await source.exportBackup()
      expect(bundle.version).toBe(2)
      expect(bundle.watchlists.length).toBeGreaterThanOrEqual(2)
      expect(bundle.cases).toHaveLength(1)
      expect(bundle.overrides).toHaveLength(1)
      expect(bundle.mentions).toHaveLength(1)
      expect(bundle.digests).toHaveLength(1)

      // Invalid payload must fail Zod validation
      await expect(target.importBackup({ version: 1, invalid: true })).rejects.toThrow()

      // First import restores everything
      const firstImport = await target.importBackup(bundle)
      expect(firstImport.watchlists.restored).toBe(bundle.watchlists.length)
      expect(firstImport.cases.restored).toBe(1)
      expect(firstImport.overrides.restored).toBe(1)
      expect(firstImport.mentions.inserted).toBe(1)
      expect(firstImport.digests.restored).toBe(1)
      expect(firstImport.totalSkipped).toBe(0)

      // Second import of identical bundle must skip all duplicates cleanly
      const secondImport = await target.importBackup(bundle)
      expect(secondImport.totalRestored).toBe(0)
      expect(secondImport.watchlists.skipped).toBe(bundle.watchlists.length)
      expect(secondImport.cases.skipped).toBe(1)
      expect(secondImport.overrides.skipped).toBe(1)
      expect(secondImport.mentions.deduplicated).toBe(1)
      expect(secondImport.digests.skipped).toBe(1)
    } finally {
      await source.close()
      await target.close()
    }
  })

  it('deletes mentions by IDs on BigQuery (parameterized DML DELETE) and SQLite + cleans up orphaned overrides', async () => {
    // 1. BigQuery parameterized DML DELETE
    const executedQueries: Array<{ query: string; queryParameters: unknown[] }> = []
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/tables')) {
        return new Response(JSON.stringify({ id: 'table' }), { status: 200 })
      }
      if (url.endsWith('/queries')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          query: string
          queryParameters?: unknown[]
        }
        executedQueries.push({ query: body.query, queryParameters: body.queryParameters ?? [] })
        return new Response(
          JSON.stringify({ jobComplete: true, numDmlAffectedRows: '2' }),
          { status: 200 },
        )
      }
      return new Response('{}', { status: 404 })
    })

    const tokenProvider = new AccessTokenProvider({
      env: { GCP_ACCESS_TOKEN: 'test-token' },
      fetchImpl: fetchMock,
      allowGcloudFallback: false,
    })
    const bqRepo = new BigQueryMentionRepository({
      projectId: 'sgr-hack-agentcore',
      datasetId: 'marcom_social_listening',
      tokenProvider,
      fetchImpl: fetchMock,
    })

    const bqDeleted = await bqRepo.deleteByIds(['rss_news:junk-1', 'rss_news:junk-2', 'rss_news:junk-1'])
    expect(bqDeleted).toBe(2)
    expect(executedQueries).toHaveLength(1)
    expect(executedQueries[0]!.query).toContain(`DELETE FROM \`sgr-hack-agentcore.marcom_social_listening.${BQ_MENTIONS_TABLE}\``)
    expect(executedQueries[0]!.query).toContain('WHERE id IN UNNEST(@ids)')
    expect(executedQueries[0]!.queryParameters).toEqual([
      {
        name: 'ids',
        parameterType: { type: 'ARRAY', arrayType: { type: 'STRING' } },
        parameterValue: { arrayValues: [{ value: 'rss_news:junk-1' }, { value: 'rss_news:junk-2' }] },
      },
    ])
    expect(await bqRepo.deleteByIds([])).toBe(0)

    // 2. SQLite + HybridStorage.deleteMentions (removes from mentions, FTS5, and orphaned overrides)
    const hybrid = await createHybridStorage({
      config: makeBaseConfig({ storageMode: 'local' }),
      watchlists: new MemoryWatchlistStore(false),
      dbPath: ':memory:',
    })
    try {
      const mKeep = makeSampleMention({
        id: 'm-keep',
        url: 'https://vnexpress.net/keep.html',
        title: 'Phú Quốc đón khách du lịch quốc tế',
      })
      const mJunk = makeSampleMention({
        id: 'm-junk',
        url: 'https://vnexpress.net/junk-israel.html',
        title: 'Thủ tướng Israel nhậm chức',
      })
      await hybrid.mentions.upsertMany([mKeep, mJunk])
      await hybrid.workflow.upsertOverride({
        mentionId: 'm-junk',
        isRelevant: false,
        userOverridden: true,
        updatedAt: '2026-12-11T09:00:00Z',
      })

      const deletedCount = await hybrid.deleteMentions(['m-junk'])
      expect(deletedCount).toBe(1)

      const remaining = await hybrid.mentions.getByIds(['m-keep', 'm-junk'])
      expect(remaining.map((m) => m.id)).toEqual(['m-keep'])

      // FTS5 index must also be cleaned
      const ftsHit = await hybrid.mentions.query({ search: 'Israel', limit: 10 })
      expect(ftsHit.items).toHaveLength(0)

      // Orphaned override must be removed
      expect(await hybrid.workflow.getOverride('m-junk')).toBeUndefined()
    } finally {
      await hybrid.close()
    }
  })
})
