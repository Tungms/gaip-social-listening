import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  validateJsonSchemaValue,
  type ToolDefinition,
  type ToolRunContext,
} from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { matchesKeywordPhrase } from '../src/adapters/rss-news.ts'
import type { AdapterFetchResult, MentionSourceAdapter } from '../src/adapters/types.ts'
import { ActionEngine, ActionEngineError, extractJsonFromText } from '../src/ai/action-engine.ts'
import {
  extractCaseKeywords,
  matchesCaseTokens,
  runSpreadRadar,
} from '../src/ai/spread-radar.ts'
import type { ListeningRuntime } from '../src/runtime.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'
import { MemoryWatchlistStore } from '../src/storage/watchlist-domain.ts'
import { createListeningTools } from '../src/tools/index.ts'
import type {
  AlertHistoryRecord,
  CaseListFilter,
  CrisisPackOutput,
  IncidentCase,
  LabelOverride,
  MentionRecord,
  MentionSource,
  MentionWithOverride,
  OpportunityBriefOutput,
  PluginConfig,
  PressDigestRecord,
  SocialCareReplyOutput,
  WatchlistRecord,
  WorkflowStateStore,
} from '../src/types.ts'

interface MockStreamChunk {
  type: string
  text?: string
  reason?: { kind: string; failure?: { message?: string } }
}

function makeExec(signal?: AbortSignal): ToolRunContext {
  return {
    signal: signal ?? new AbortController().signal,
    callId: 'call-action-test',
    rootCallId: 'call-action-test',
    token: 'tok-action-test',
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
  }
}

function makeMention(overrides: Partial<MentionRecord> = {}): MentionRecord {
  const id = overrides.id ?? 'rss_news:m1'
  return {
    id,
    source: 'rss_news',
    channelType: 'press',
    publisher: 'VnExpress',
    publisherTier: 1,
    url: `https://vnexpress.net/${id}.html`,
    canonicalUrl: `https://vnexpress.net/${id}.html`,
    title: 'Phú Quốc đẩy nhanh tiến độ hạ tầng phục vụ APEC 2027',
    content: 'Các dự án hạ tầng trọng điểm tại Phú Quốc đang được triển khai đúng tiến độ.',
    mediaType: 'none',
    mediaText: '',
    publishedAt: '2026-12-10T08:00:00+07:00',
    publishedDate: '2026-12-10',
    dateUncertain: false,
    collectedAt: '2026-12-10T08:05:00+07:00',
    readCount: null,
    engagementTotal: 120,
    metricSource: 'unavailable',
    analysisStatus: 'analyzed',
    isRelevant: true,
    isOldRecycled: false,
    sentiment: 'positive',
    crisisLevel: 0,
    topic: 'hạ tầng APEC',
    eventClusterId: 'evt-apec-1',
    summary: 'Tiến độ hạ tầng APEC tại Phú Quốc đạt kết quả tích cực.',
    ...overrides,
  }
}

function makeMockCtx(options: {
  streamImpl?: (opts: { signal?: AbortSignal; messages: unknown[] }) => AsyncIterable<MockStreamChunk>
  hasLlm?: boolean
  selection?: { provider: string; model: string } | null
}): Context {
  const hasLlm = options.hasLlm ?? true
  const selection =
    options.selection === undefined
      ? { provider: 'google-vertex', model: 'gemini-4-hydrogen' }
      : options.selection

  return {
    get(key: string) {
      if (key === 'llm') {
        if (!hasLlm) return undefined
        return {
          stream:
            options.streamImpl ??
            (async function* () {
              yield { type: 'text-delta', text: '{}' }
              yield { type: 'finish', reason: { kind: 'stop' } }
            }),
        }
      }
      if (key === 'agentDefaultModel') {
        if (selection === null) return undefined
        return {
          currentSelection: () => selection,
        }
      }
      return undefined
    },
  } as unknown as Context
}

class MemoryWorkflowStore implements WorkflowStateStore {
  readonly cases = new Map<string, IncidentCase>()
  readonly overrides = new Map<string, LabelOverride>()
  readonly digests: PressDigestRecord[] = []
  readonly watchlists = new Map<string, WatchlistRecord>()
  readonly alerts: AlertHistoryRecord[] = []

  listCases(filter?: CaseListFilter): IncidentCase[] {
    let list = [...this.cases.values()]
    if (filter?.status) list = list.filter((c) => c.status === filter.status)
    if (filter?.minSeverity !== undefined) {
      list = list.filter((c) => c.severity >= filter.minSeverity!)
    }
    return list
  }

  getCase(id: string): IncidentCase | undefined {
    return this.cases.get(id)
  }

  async upsertCase(record: IncidentCase): Promise<IncidentCase> {
    this.cases.set(record.id, record)
    return record
  }

  async deleteCase(id: string): Promise<boolean> {
    return this.cases.delete(id)
  }

  getOverride(mentionId: string): LabelOverride | undefined {
    return this.overrides.get(mentionId)
  }

  listOverrides(mentionIds?: readonly string[]): LabelOverride[] {
    if (!mentionIds) return [...this.overrides.values()]
    return mentionIds
      .map((id) => this.overrides.get(id))
      .filter((v): v is LabelOverride => v !== undefined)
  }

  async upsertOverride(override: LabelOverride): Promise<LabelOverride> {
    this.overrides.set(override.mentionId, override)
    return override
  }

  listDigests(limit?: number): PressDigestRecord[] {
    return limit ? this.digests.slice(0, limit) : [...this.digests]
  }

  async saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord> {
    this.digests.unshift(digest)
    return digest
  }

  listWatchlists(): WatchlistRecord[] {
    return [...this.watchlists.values()]
  }

  getWatchlist(id: string): WatchlistRecord | undefined {
    return this.watchlists.get(id)
  }

  async upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord> {
    this.watchlists.set(record.id, record)
    return record
  }

  async deleteWatchlist(id: string): Promise<boolean> {
    return this.watchlists.delete(id)
  }

  listAlerts(): AlertHistoryRecord[] {
    return [...this.alerts]
  }

  listUnreadAlerts(): AlertHistoryRecord[] {
    return this.alerts.filter((a) => !a.readAt)
  }

  findAlertByDedupKey(dedupKey: string): AlertHistoryRecord | undefined {
    return this.alerts.find((a) => a.dedupKey === dedupKey)
  }

  async recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord> {
    this.alerts.push(alert)
    return alert
  }

  async markAlertRead(alertId: string): Promise<boolean> {
    const found = this.alerts.find((a) => a.alertId === alertId)
    if (!found) return false
    found.readAt = '2026-12-10T09:00:00+07:00'
    return true
  }

  close(): void {}
}

const SAMPLE_CRISIS_PACK: CrisisPackOutput = {
  incidentSummary:
    'Xuất hiện phản ánh tiêu cực về giá dịch vụ du lịch tại Phú Quốc trên 2 đầu báo lớn và mạng xã hội.',
  severityJustification:
    'Báo Tier 1 đã đưa tin và mức độ chia sẻ trên MXH đang tăng nhanh, cần phản hồi sớm để tránh lan rộng.',
  holdingStatement:
    'Chúng tôi đã ghi nhận thông tin phản ánh và đang phối hợp chặt chẽ với các đơn vị vận hành tại Phú Quốc để xác minh, xử lý minh bạch nhằm bảo vệ quyền lợi du khách.',
  qna: [
    { question: 'Đơn vị đã nắm được phản ánh chưa?', answer: 'Đã tiếp nhận và kiểm tra ngay.' },
    { question: 'Hướng xử lý trước mắt là gì?', answer: 'Rà soát quy trình niêm yết giá.' },
    { question: 'Khi nào có kết quả xác minh?', answer: 'Trong vòng 24 giờ tới.' },
    { question: 'Du khách liên hệ qua kênh nào?', answer: 'Tổng đài CSKH và Fanpage chính thức.' },
    { question: 'Có ảnh hưởng kế hoạch APEC không?', answer: 'Các hạng mục chuẩn bị vẫn đúng tiến độ.' },
  ],
  checklist: [
    { window: '0–1 giờ', department: 'Vận hành', action: 'Xác minh thực địa tại điểm dịch vụ', done: false },
    { window: '1–4 giờ', department: 'Truyền thông PR', action: 'Trình duyệt Holding Statement', done: false },
    { window: '1–4 giờ', department: 'CSKH / Social Care', action: 'Liên hệ hỗ trợ trực tiếp du khách', done: false },
    { window: '4–12 giờ', department: 'Pháp chế', action: 'Rà soát tính pháp lý của phát ngôn', done: false },
    { window: '12–24 giờ', department: 'Ban Lãnh đạo', action: 'Chốt phương án công bố kết quả xử lý', done: false },
  ],
  spokespersonNotes: {
    say: ['Thể hiện tinh thần cầu thị, minh bạch và đặt trải nghiệm du khách lên hàng đầu.'],
    avoid: ['Không đổ lỗi cho khách hàng hoặc suy đoán nguyên nhân khi chưa có biên bản xác minh.'],
  },
}

const SAMPLE_SOCIAL_CARE: SocialCareReplyOutput = {
  sourceAssessment: {
    tag: 'seeding_suspect',
    confidence: 0.82,
    rationale: 'Tài khoản mới tạo, nội dung lặp lại câu chữ giống nhiều bình luận khác và không có hóa đơn/thời điểm cụ thể.',
    recommendedHandling:
      'Không tranh cãi công khai; kiểm chứng nội bộ, giữ phản hồi trung lập ngắn gọn và thu thập bằng chứng để báo cáo nền tảng nếu xác nhận seeding.',
  },
  replies: [
    {
      style: 'public_concise',
      label: 'Ngắn gọn công khai',
      text: 'Cảm ơn bạn đã chia sẻ! Bạn vui lòng nhắn tin thời gian và địa điểm cụ thể để đội ngũ hỗ trợ kiểm tra ngay nhé.',
    },
    {
      style: 'empathetic_inbox',
      label: 'Mềm mỏng hỗ trợ inbox',
      text: 'Rất tiếc vì trải nghiệm chưa trọn vẹn của bạn. Mời bạn inbox Fanpage để bộ phận CSKH trực tiếp tiếp nhận và hỗ trợ kịp thời.',
    },
    {
      style: 'neutral_fact',
      label: 'Trung lập dẫn sự thật',
      text: 'Toàn bộ giá dịch vụ tại điểm đến đều được niêm yết công khai. Chúng tôi luôn sẵn sàng tiếp nhận thông tin cụ thể để kiểm tra minh bạch.',
    },
  ],
}

const SAMPLE_OPPORTUNITY: OpportunityBriefOutput = {
  facebookPostDraft:
    'Phú Quốc bứt tốc chuẩn bị hạ tầng cho APEC 2027! Cùng điểm lại những dấu ấn nổi bật từ báo chí hôm nay. #PhuQuoc #APEC2027',
  prAngles: [
    {
      headline: 'Hạ tầng Phú Quốc tăng tốc: Đòn bẩy nâng tầm điểm đến APEC 2027',
      angle: 'Góc nhìn quy hoạch dài hạn và lợi ích trực tiếp cho du khách quốc tế.',
      targetOutletTier: 'Tier 1 (VnExpress, Tuổi Trẻ)',
    },
    {
      headline: 'Doanh nghiệp du lịch đón sóng hạ tầng mới tại đảo Ngọc',
      angle: 'Phân tích tác động kinh tế - dịch vụ từ các tuyến kết nối trọng điểm.',
      targetOutletTier: 'Tier 2 (CafeF, Đầu Tư)',
    },
  ],
  videoBrief: {
    title: 'Phú Quốc trước thềm APEC 2027: Diện mạo mới từng ngày',
    durationSec: 45,
    hook3s: 'Chỉ trong vài tháng, diện mạo hạ tầng đảo Ngọc đang thay đổi ra sao cho APEC 2027?',
    scenes: [
      { beat: '0–3s', visual: 'Flycam toàn cảnh Phú Quốc bình minh', voiceover: 'Phú Quốc đang tăng tốc cho dấu mốc APEC 2027.' },
      { beat: '4–30s', visual: 'Cận cảnh các công trình hạ tầng trọng điểm', voiceover: 'Nhiều hạng mục giao thông và dịch vụ hoàn thiện đúng tiến độ.' },
      { beat: '31–45s', visual: 'Du khách trải nghiệm biển đảo', voiceover: 'Sẵn sàng chào đón bạn bè quốc tế đến đảo Ngọc.' },
    ],
    keyMessage: 'Hạ tầng đồng bộ nâng chuẩn trải nghiệm Phú Quốc hướng tới APEC 2027.',
    cta: 'Theo dõi kênh để cập nhật hành trình Phú Quốc hướng tới APEC 2027!',
  },
}

describe('ActionEngine & JSON extraction', () => {
  it('extractJsonFromText handles plain JSON, markdown fences, prose-wrapped JSON, and trailing commas', () => {
    expect(extractJsonFromText('{"ok": true}')).toEqual({ ok: true })
    expect(extractJsonFromText('```json\n{"a": 1}\n```')).toEqual({ a: 1 })
    expect(extractJsonFromText('Đây là kết quả:\n{"x": [1, 2,],}\nCảm ơn!')).toEqual({ x: [1, 2] })
    expect(() => extractJsonFromText('')).toThrowError(ActionEngineError)
    expect(() => extractJsonFromText('không phải json ở đây')).toThrowError(ActionEngineError)
  })

  it('generates Branch A crisis_pack from plain JSON stream', async () => {
    const ctx = makeMockCtx({
      streamImpl: async function* () {
        const json = JSON.stringify(SAMPLE_CRISIS_PACK)
        yield { type: 'text-delta', text: json.slice(0, 120) }
        yield { type: 'text-delta', text: json.slice(120) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })

    const engine = new ActionEngine({ ctx })
    const result = await engine.generateCrisisPack({
      incidentTitle: 'Phản ánh giá dịch vụ Phú Quốc',
      mentions: [makeMention({ crisisLevel: 2, sentiment: 'negative' })],
      caseContext: 'Đã có 2 báo Tier 1 đưa tin.',
    })

    expect(result.qna).toHaveLength(5)
    expect(result.checklist).toHaveLength(5)
    expect(result.spokespersonNotes.say.length).toBeGreaterThan(0)
    expect(result.spokespersonNotes.avoid.length).toBeGreaterThan(0)
    expect(engine.getCurrentModelLabel()).toBe('google-vertex/gemini-4-hydrogen')
  })

  it('generates Branch B social_care_reply from code-fenced JSON response', async () => {
    const ctx = makeMockCtx({
      streamImpl: async function* () {
        yield {
          type: 'text-delta',
          text: `Dưới đây là phân tích:\n\`\`\`json\n${JSON.stringify(SAMPLE_SOCIAL_CARE)}\n\`\`\``,
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })

    const engine = new ActionEngine({ ctx })
    const result = await engine.generateSocialCareReply({
      mention: makeMention({ channelType: 'social', publisher: 'TikTok User', sentiment: 'negative' }),
      channel: 'tiktok',
    })

    expect(result.sourceAssessment.tag).toBe('seeding_suspect')
    expect(result.replies).toHaveLength(3)
    expect(result.replies.map((r) => r.style)).toEqual([
      'public_concise',
      'empathetic_inbox',
      'neutral_fact',
    ])
  })

  it('generates Branch C opportunity_brief', async () => {
    const ctx = makeMockCtx({
      streamImpl: async function* () {
        yield { type: 'text-delta', text: JSON.stringify(SAMPLE_OPPORTUNITY) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })

    const engine = new ActionEngine({ ctx })
    const result = await engine.generateOpportunityBrief({
      title: 'Hạ tầng APEC Phú Quốc',
      mentions: [makeMention()],
    })

    expect(result.prAngles).toHaveLength(2)
    expect(result.videoBrief.durationSec).toBe(45)
    expect(result.videoBrief.scenes.length).toBeGreaterThanOrEqual(3)
  })

  it('triageBatch skips userOverridden mentions, caps batch at 15, and ignores hallucinated IDs', async () => {
    let llmCallCount = 0
    const ctx = makeMockCtx({
      streamImpl: async function* () {
        llmCallCount += 1
        // Return items for eligible IDs plus an overridden ID and a hallucinated ID
        const items = [
          {
            id: 'm-user-flag', // must be filtered out even if model returns it
            isRelevant: false,
            isOldRecycled: true,
            sentiment: 'negative',
            crisisLevel: 3,
            topic: 'khác',
            summary: 'Không được phép ghi đè.',
          },
          {
            id: 'm-override-map', // must be filtered out
            isRelevant: false,
            isOldRecycled: true,
            sentiment: 'negative',
            crisisLevel: 3,
            topic: 'khác',
            summary: 'Không được phép ghi đè.',
          },
          {
            id: 'm-hallucinated', // not in input batch
            isRelevant: true,
            isOldRecycled: false,
            sentiment: 'neutral',
            crisisLevel: 0,
            topic: 'khác',
            summary: 'ID ảo.',
          },
          ...Array.from({ length: 15 }, (_, idx) => ({
            id: `m-pending-${idx + 1}`,
            isRelevant: true,
            isOldRecycled: false,
            sentiment: 'positive',
            crisisLevel: 0,
            topic: 'hạ tầng APEC',
            summary: `Tóm tắt bài ${idx + 1}`,
            socialCareTag: 'normal',
          })),
        ]
        yield { type: 'text-delta', text: JSON.stringify({ items }) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })

    const mentions: MentionWithOverride[] = [
      { ...makeMention({ id: 'm-user-flag', analysisStatus: 'pending' }), userOverridden: true },
      makeMention({ id: 'm-override-map', analysisStatus: 'pending' }),
      ...Array.from({ length: 18 }, (_, idx) =>
        makeMention({ id: `m-pending-${idx + 1}`, analysisStatus: 'pending' }),
      ),
    ]

    const existingOverrides: LabelOverride[] = [
      {
        mentionId: 'm-override-map',
        sentiment: 'positive',
        userOverridden: true,
        updatedAt: '2026-12-10T08:10:00+07:00',
      },
    ]

    const engine = new ActionEngine({ ctx })
    const result = await engine.triageBatch({ mentions, existingOverrides })

    expect(llmCallCount).toBe(1)
    expect(result.skippedUserOverridden).toBe(2)
    expect(result.analyzed).toBe(15)
    expect(result.items).toHaveLength(15)
    expect(result.items.some((i) => i.id === 'm-user-flag')).toBe(false)
    expect(result.items.some((i) => i.id === 'm-override-map')).toBe(false)
    expect(result.items.some((i) => i.id === 'm-hallucinated')).toBe(false)

    // When all mentions are userOverridden, LLM is not called at all
    const allSkipped = await engine.triageBatch({
      mentions: [{ ...makeMention({ id: 'only-manual' }), userOverridden: true }],
    })
    expect(llmCallCount).toBe(1)
    expect(allSkipped).toEqual({ analyzed: 0, skippedUserOverridden: 1, items: [] })
  })

  it('reports clean Vietnamese errors for malformed JSON, missing LLM/model, LLM finish error, and mid-stream abort', async () => {
    // 1. Missing LLM service
    const noLlmEngine = new ActionEngine({ ctx: makeMockCtx({ hasLlm: false }) })
    await expect(
      noLlmEngine.generateCrisisPack({ incidentTitle: 'Test', mentions: [] }),
    ).rejects.toMatchObject({ code: 'LLM_UNAVAILABLE' })

    // 2. Missing default model
    const noModelEngine = new ActionEngine({ ctx: makeMockCtx({ selection: null }) })
    await expect(
      noModelEngine.generateCrisisPack({ incidentTitle: 'Test', mentions: [] }),
    ).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE' })

    // 3. Malformed JSON
    const badJsonEngine = new ActionEngine({
      ctx: makeMockCtx({
        streamImpl: async function* () {
          yield { type: 'text-delta', text: 'Xin lỗi, tôi không thể xuất JSON hợp lệ lúc này.' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }),
    })
    await expect(
      badJsonEngine.generateOpportunityBrief({ title: 'Test', mentions: [] }),
    ).rejects.toMatchObject({ code: 'INVALID_JSON' })

    // 4. Finish error chunk
    const finishErrEngine = new ActionEngine({
      ctx: makeMockCtx({
        streamImpl: async function* () {
          yield { type: 'text-delta', text: '{"partial":' }
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'Quota exceeded' } } }
        },
      }),
    })
    await expect(
      finishErrEngine.generateOpportunityBrief({ title: 'Test', mentions: [] }),
    ).rejects.toMatchObject({ code: 'LLM_ERROR' })

    // 5. AbortSignal cancelled mid-stream
    const ac = new AbortController()
    const abortEngine = new ActionEngine({
      ctx: makeMockCtx({
        streamImpl: async function* () {
          yield { type: 'text-delta', text: '{"incidentSummary": "dang stream"' }
          ac.abort()
          yield { type: 'text-delta', text: '}' }
        },
      }),
    })
    await expect(
      abortEngine.generateCrisisPack({ incidentTitle: 'Test', mentions: [], signal: ac.signal }),
    ).rejects.toMatchObject({ code: 'LLM_ABORTED' })
  })
})

describe('listening_manage_case & listening_generate_action tools (schema + E2E)', () => {
  let repo: SqliteMentionRepository | undefined

  afterEach(() => {
    repo?.close()
    repo = undefined
  })

  it('passes real @deepseek-ai/dsh-tools schema validators and executes end-to-end with mock WorkflowStateStore', async () => {
    repo = new SqliteMentionRepository(':memory:')
    const watchlists = new MemoryWatchlistStore(true)
    const workflow = new MemoryWorkflowStore()

    repo.upsertMany([
      makeMention({
        id: 'm-crisis-1',
        eventClusterId: 'evt-price-1',
        crisisLevel: 2,
        sentiment: 'negative',
        title: 'Du khách phản ánh giá dịch vụ tại Phú Quốc',
      }),
      makeMention({
        id: 'm-crisis-2',
        eventClusterId: 'evt-price-1',
        crisisLevel: 3,
        sentiment: 'negative',
        channelType: 'social',
        publisher: 'Facebook Group',
        title: 'Bài đăng lan truyền về giá dịch vụ tại Phú Quốc',
      }),
      makeMention({
        id: 'm-positive-1',
        eventClusterId: 'evt-apec-pos',
        crisisLevel: 0,
        sentiment: 'positive',
        title: 'Hạ tầng APEC Phú Quốc về đích sớm',
      }),
    ])

    let nextPayload: unknown = SAMPLE_CRISIS_PACK
    const ctx = makeMockCtx({
      streamImpl: async function* () {
        yield { type: 'text-delta', text: JSON.stringify(nextPayload) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })
    const actionEngine = new ActionEngine({ ctx })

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
      fetchImpl: async () => new Response('ok', { status: 200 }),
      workflow,
      actionEngine,
    }

    const tools = createListeningTools(runtime)
    expect(tools).toHaveLength(10)
    const byName = new Map<string, ToolDefinition>(tools.map((t) => [t.name, t]))

    const manageCaseTool = byName.get('listening_manage_case')!
    const generateActionTool = byName.get('listening_generate_action')!
    expect(manageCaseTool).toBeDefined()
    expect(generateActionTool).toBeDefined()

    // Validate compiled parameter and output schemas with @deepseek-ai/dsh-tools validators
    assertObjectJsonSchema(manageCaseTool.parameters)
    assertSupportedJsonSchema(manageCaseTool.output.schema)
    assertObjectJsonSchema(generateActionTool.parameters)
    assertSupportedJsonSchema(generateActionTool.output.schema)

    // Invalid args must produce violations under dsh-tools schema validator
    expect(validateJsonSchemaValue(manageCaseTool.parameters, { action: 'invalid_action' }).length).toBeGreaterThan(0)
    expect(validateJsonSchemaValue(generateActionTool.parameters, { kind: 'unknown_kind' }).length).toBeGreaterThan(0)

    const exec = makeExec()

    // 1. Create IncidentCase from clusterId -> inherits highest severity (3) and both mentions
    const created = (await manageCaseTool.execute(
      {
        action: 'create',
        clusterId: 'evt-price-1',
        assignee: 'Phòng Truyền thông PR',
        checklist: [
          { id: 'chk-pr-1', window: '0–1 giờ', department: 'Truyền thông PR', action: 'Soạn Holding Statement' },
          { id: 'chk-ops-1', window: '0–1 giờ', department: 'Vận hành', action: 'Kiểm tra hiện trường' },
        ],
      },
      exec,
    )) as {
      action: string
      caseId: string
      deleted: boolean
      cases: Array<{
        id: string
        status: string
        severity: number
        mentionCount: number
        checklistTotal: number
        checklistDone: number
        draftCount: number
      }>
    }

    expect(validateJsonSchemaValue(manageCaseTool.output.schema, created)).toEqual([])
    expect(created.caseId).toMatch(/^case-/)
    expect(created.cases).toHaveLength(1)
    expect(created.cases[0]?.status).toBe('new')
    expect(created.cases[0]?.severity).toBe(3)
    expect(created.cases[0]?.mentionCount).toBe(2)
    expect(created.cases[0]?.checklistTotal).toBe(2)
    expect(created.cases[0]?.checklistDone).toBe(0)
    expect(manageCaseTool.output.render({}, created)[0]).toBeTruthy()
    expect(manageCaseTool.output.presentationMeta?.({}, created)).toMatchObject({
      kind: 'manage_case',
      action: 'create',
      count: 1,
      openCount: 1,
    })

    const caseId = created.caseId

    // 2. Update lifecycle status & notes
    const updated = (await manageCaseTool.execute(
      {
        action: 'update',
        caseId,
        status: 'mitigating',
        notes: 'Đã gửi dự thảo thông cáo chờ Ban Lãnh đạo duyệt.',
      },
      exec,
    )) as { cases: Array<{ status: string; notes: string | null }> }
    expect(validateJsonSchemaValue(manageCaseTool.output.schema, updated)).toEqual([])
    expect(updated.cases[0]?.status).toBe('mitigating')
    expect(updated.cases[0]?.notes).toContain('Ban Lãnh đạo')

    // 3. Toggle checklist item
    const toggled = (await manageCaseTool.execute(
      {
        action: 'toggle_checklist',
        caseId,
        checklistItemId: 'chk-pr-1',
        done: true,
      },
      exec,
    )) as { cases: Array<{ checklistDone: number }> }
    expect(validateJsonSchemaValue(manageCaseTool.output.schema, toggled)).toEqual([])
    expect(toggled.cases[0]?.checklistDone).toBe(1)

    // 4. Generate crisis_pack and saveToCaseId
    nextPayload = SAMPLE_CRISIS_PACK
    const crisisRes = (await generateActionTool.execute(
      {
        kind: 'crisis_pack',
        saveToCaseId: caseId,
      },
      exec,
    )) as {
      kind: string
      draftId: string
      model: string | null
      savedToCaseId: string | null
      renderedMarkdown: string
    }
    expect(validateJsonSchemaValue(generateActionTool.output.schema, crisisRes)).toEqual([])
    expect(crisisRes.savedToCaseId).toBe(caseId)
    expect(crisisRes.renderedMarkdown).toContain('Holding Statement')
    expect(generateActionTool.output.render({}, crisisRes)[0]).toBeTruthy()
    expect(generateActionTool.output.presentationMeta?.({}, crisisRes)).toMatchObject({
      kind: 'generate_action',
      actionKind: 'crisis_pack',
      savedToCaseId: caseId,
    })
    expect(workflow.getCase(caseId)?.drafts).toHaveLength(1)
    expect(workflow.getCase(caseId)?.drafts[0]?.kind).toBe('crisis_pack')

    // 5. Generate social_care_reply
    nextPayload = SAMPLE_SOCIAL_CARE
    const careRes = (await generateActionTool.execute(
      {
        kind: 'social_care_reply',
        mentionIds: ['m-crisis-2'],
        channel: 'tiktok',
      },
      exec,
    )) as { kind: string; savedToCaseId: string | null; renderedMarkdown: string }
    expect(validateJsonSchemaValue(generateActionTool.output.schema, careRes)).toEqual([])
    expect(careRes.savedToCaseId).toBeNull()
    expect(careRes.renderedMarkdown).toContain('seeding_suspect')

    // 6. Generate opportunity_brief
    nextPayload = SAMPLE_OPPORTUNITY
    const oppRes = (await generateActionTool.execute(
      {
        kind: 'opportunity_brief',
        clusterId: 'evt-apec-pos',
      },
      exec,
    )) as { kind: string; renderedMarkdown: string }
    expect(validateJsonSchemaValue(generateActionTool.output.schema, oppRes)).toEqual([])
    expect(oppRes.renderedMarkdown).toContain('Brief Kịch bản Video')

    // 7. List & delete case
    const listed = (await manageCaseTool.execute({ action: 'list', minSeverity: 3 }, exec)) as {
      cases: Array<{ id: string }>
    }
    expect(listed.cases.map((c) => c.id)).toEqual([caseId])

    const deleted = (await manageCaseTool.execute({ action: 'delete', caseId }, exec)) as {
      deleted: boolean
      cases: unknown[]
    }
    expect(deleted.deleted).toBe(true)
    expect(deleted.cases).toHaveLength(0)

    // 8. Pre-aborted signal throws before executing
    const ac = new AbortController()
    ac.abort()
    await expect(manageCaseTool.execute({ action: 'list' }, makeExec(ac.signal))).rejects.toThrow()
    await expect(
      generateActionTool.execute({ kind: 'crisis_pack' }, makeExec(ac.signal)),
    ).rejects.toThrow()

    // 9. Missing workflow / actionEngine fails loudly with clear Vietnamese message
    const bareRuntime: ListeningRuntime = { ...runtime, workflow: undefined, actionEngine: undefined }
    const bareTools = new Map(createListeningTools(bareRuntime).map((t) => [t.name, t]))
    await expect(
      bareTools.get('listening_manage_case')!.execute({ action: 'list' }, exec),
    ).rejects.toThrow(/workflow/)
    await expect(
      bareTools.get('listening_generate_action')!.execute({ kind: 'crisis_pack' }, exec),
    ).rejects.toThrow(/Action Engine/)
  })

  it('keeps both SKILL.md files free of forbidden brand strings and updated with new tools', () => {
    const crisisSkill = readFileSync(
      resolve(import.meta.dirname, '../skills/social-crisis-triage/SKILL.md'),
      'utf8',
    )
    const briefSkill = readFileSync(
      resolve(import.meta.dirname, '../skills/daily-leadership-brief/SKILL.md'),
      'utf8',
    )

    for (const text of [crisisSkill, briefSkill]) {
      expect(text).not.toContain('listening_manage_case')
      expect(text).not.toContain('Xử lý Sự vụ')
      expect(text).toContain('listening_generate_action')
      expect(text).not.toMatch(/deepseek|harness|\bdsh\b/i)
    }
    expect(briefSkill).toContain('metricSources')
  })

  it('extracts distinctive case keywords and matches non-contiguous incident tokens without polluting on generic Phú Quốc APEC articles', () => {
    const incidentCase: IncidentCase = {
      id: 'case-bd-1',
      title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
      mentionIds: ['rss_news:bd-1'],
      status: 'verifying',
      severity: 2,
      summary: 'Cơ quan chức năng Kiên Giang khởi tố vụ tổ chức cho công dân Bangladesh lưu trú trái phép tại Phú Quốc.',
      checklist: [],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-10T08:00:00+07:00',
      updatedAt: '2026-12-10T08:00:00+07:00',
    }

    const extracted = extractCaseKeywords(incidentCase, [
      makeMention({
        id: 'rss_news:bd-1',
        title: 'Phú Quốc: Xử lý nhóm du khách Bangladesh ở lại trái phép',
      }),
    ])

    expect(extracted.anchorTerms).toContain('Phú Quốc')
    expect(extracted.distinctiveTerms.some((t) => t.toLowerCase().includes('bangladesh'))).toBe(true)
    expect(extracted.displayKeywords.length).toBeGreaterThanOrEqual(2)
    expect(extracted.displayKeywords.length).toBeLessThanOrEqual(6)
    expect(extracted.searchQueries[0]).toContain('when:14d')

    // Non-contiguous matching article -> MUST match
    expect(
      matchesCaseTokens(
        'Tạm giữ nhóm công dân Bangladesh lưu trú trái phép trên đảo ngọc Phú Quốc',
        extracted,
      ),
    ).toBe(true)

    // Unrelated Phú Quốc APEC article -> MUST NOT match
    expect(
      matchesCaseTokens(
        'Phú Quốc đẩy nhanh tiến độ hạ tầng giao thông phục vụ APEC 2027',
        extracted,
      ),
    ).toBe(false)

    // Unrelated non-Phú Quốc article with only 1 distinctive term -> MUST NOT match
    expect(
      matchesCaseTokens(
        'Xét xử đường dây đưa người vượt biên trái phép tại biên giới phía Bắc',
        extracted,
      ),
    ).toBe(false)
  })

  it('runs Spread Radar across stored repo + live RSS, deduplicates, computes exact tier/channel/trend, and falls back gracefully on network error', async () => {
    const repo = new SqliteMentionRepository(':memory:')
    const linked = makeMention({
      id: 'rss_news:bd-linked',
      publisher: 'VnExpress',
      publisherTier: 1,
      url: 'https://vnexpress.net/bangladesh-phu-quoc-1.html',
      canonicalUrl: 'https://vnexpress.net/bangladesh-phu-quoc-1.html',
      title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
      content: 'Vụ việc công dân Bangladesh lưu trú trái phép tại Phú Quốc đang được điều tra.',
      publishedAt: '2026-12-09T09:00:00+07:00',
      publishedDate: '2026-12-09',
    })
    const repoRelated = makeMention({
      id: 'apify:bd-social-1',
      source: 'apify',
      channelType: 'social',
      publisher: 'Facebook Group Phú Quốc',
      publisherTier: 3,
      url: 'https://facebook.com/groups/pq/posts/999',
      canonicalUrl: 'https://facebook.com/groups/pq/posts/999',
      title: 'Xôn xao vụ nhóm khách Bangladesh ở lại trái phép tại Phú Quốc',
      content: 'Cư dân mạng bàn tán vụ Bangladesh trái phép.',
      publishedAt: '2026-12-10T07:00:00+07:00',
      publishedDate: '2026-12-10',
    })
    const unrelated = makeMention({
      id: 'rss_news:apec-unrelated',
      publisher: 'Dân Trí',
      publisherTier: 1,
      url: 'https://dantri.com.vn/apec-2027-phu-quoc.html',
      canonicalUrl: 'https://dantri.com.vn/apec-2027-phu-quoc.html',
      title: 'Phú Quốc khánh thành tuyến đường mới đón APEC 2027',
      content: 'Hạ tầng du lịch Phú Quốc sẵn sàng đón sự kiện quốc tế.',
      publishedAt: '2026-12-10T08:00:00+07:00',
      publishedDate: '2026-12-10',
    })
    repo.upsertMany([linked, repoRelated, unrelated])

    const incidentCase: IncidentCase = {
      id: 'case-bd-radar',
      title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
      mentionIds: [linked.id],
      status: 'verifying',
      severity: 2,
      summary: 'Công dân Bangladesh lưu trú trái phép tại Phú Quốc.',
      checklist: [],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-09T10:00:00+07:00',
      updatedAt: '2026-12-09T10:00:00+07:00',
    }

    const res = await runSpreadRadar({
      incidentCase,
      repo,
      now: new Date('2026-12-10T10:00:00+07:00'),
      liveFetcher: async () => [
        // Duplicate of already-linked URL (with tracking param) -> must be deduplicated
        {
          source: 'rss_news',
          channelType: 'press',
          publisher: 'VnExpress',
          publisherTier: 1,
          url: 'https://vnexpress.net/bangladesh-phu-quoc-1.html?utm_source=google',
          title: 'Khởi tố vụ người Bangladesh ở lại Phú Quốc trái phép',
          content: 'Trùng URL với bài đã gắn.',
          publishedAtRaw: '2026-12-09T09:00:00+07:00',
        },
        // New Tier 1 article -> must be discovered & push trend to surging (>= 2 Tier 1)
        {
          source: 'rss_news',
          channelType: 'press',
          publisher: 'Tuổi Trẻ',
          publisherTier: 1,
          url: 'https://tuoitre.vn/truc-xuat-nhom-bangladesh-phu-quoc.htm',
          title: 'Làm rõ trách nhiệm vụ nhóm người Bangladesh lưu trú trái phép ở Phú Quốc',
          content: 'Công an Kiên Giang mở rộng điều tra.',
          publishedAtRaw: '2026-12-10T09:30:00+07:00',
        },
        // Unrelated live article -> must be filtered out
        {
          source: 'rss_news',
          channelType: 'press',
          publisher: 'Thanh Niên',
          publisherTier: 1,
          url: 'https://thanhnien.vn/phu-quoc-don-khach-le.htm',
          title: 'Phú Quốc đón hàng trăm nghìn lượt khách du lịch dịp lễ',
          content: 'Du lịch Phú Quốc tăng trưởng mạnh.',
          publishedAtRaw: '2026-12-10T09:00:00+07:00',
        },
      ],
    })

    expect(res.radar.totalRelated).toBe(3)
    expect(res.radar.alreadyLinkedCount).toBe(1)
    expect(res.radar.newlyDiscoveredCount).toBe(2)
    expect(res.radar.tierBreakdown).toEqual({ tier1: 2, tier2: 0, tier3: 1 })
    expect(res.radar.channelBreakdown).toEqual({ press: 2, social: 1 })
    expect(res.radar.trend).toBe('surging')
    expect(res.discoveredMentions).toHaveLength(2)

    // Network failure fallback -> returns stored repo matches cleanly without throwing
    const fallbackRes = await runSpreadRadar({
      incidentCase,
      repo,
      now: new Date('2026-12-10T10:00:00+07:00'),
      liveFetcher: async () => {
        throw new Error('ECONNRESET')
      },
    })
    expect(fallbackRes.radar.totalRelated).toBe(2)
    expect(fallbackRes.radar.trend).toBe('rising')

    repo.close()
  })

  it('generates Executable Checklist outputs via LLM and falls back gracefully when LLM is unavailable', async () => {
    const sampleCase: IncidentCase = {
      id: 'case-chk-1',
      title: 'Phản ánh xếp hàng dài tại Cáp treo Hòn Thơm',
      mentionIds: ['rss_news:m1'],
      status: 'verifying',
      severity: 2,
      summary: 'Khách phản ánh thời gian chờ lên cáp treo tăng cao vào khung giờ cao điểm.',
      checklist: [
        { id: 'chk-lead', window: '0–1 giờ', department: 'Ban Lãnh đạo', action: 'Báo cáo nhanh BGĐ', done: false },
        { id: 'chk-ops', window: '0–1 giờ', department: 'Vận hành', action: 'Xác minh thời gian chờ tại nhà ga', done: false },
        { id: 'chk-cs', window: '1–4 giờ', department: 'CSKH / Social Care', action: 'Chuẩn bị kịch bản trả lời tổng đài', done: false },
      ],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-10T08:00:00+07:00',
      updatedAt: '2026-12-10T08:00:00+07:00',
    }

    const mockCtx = makeMockCtx({
      streamImpl: async function* () {
        yield {
          type: 'text-delta',
          text: JSON.stringify({
            title: 'Email xác minh thời gian chờ nhà ga Cáp treo Hòn Thơm',
            summary: 'Đề nghị khối Vận hành xác minh số liệu chờ thực tế trong 1 giờ.',
            emailSubject: '[KHẨN 0-1H] Xác minh thời gian chờ tại nhà ga Cáp treo Hòn Thơm',
            contentMarkdown: 'Kính gửi anh/chị Vận hành, đề nghị xác minh thời gian chờ thực tế.',
            copyText: 'Tiêu đề: [KHẨN 0-1H] Xác minh thời gian chờ\n\nKính gửi anh/chị Vận hành...',
          }),
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    })

    const engine = new ActionEngine({ ctx: mockCtx })
    const emailOut = await engine.generateChecklistAction({
      incidentCase: sampleCase,
      checklistItem: sampleCase.checklist[1]!,
      kind: 'verify_email',
      linkedMentions: [makeMention()],
    })
    expect(emailOut.kind).toBe('verify_email')
    expect(emailOut.checklistItemId).toBe('chk-ops')
    expect(emailOut.emailSubject).toContain('Cáp treo Hòn Thơm')

    // Graceful fallback when LLM service is absent
    const offlineEngine = new ActionEngine({ ctx: makeMockCtx({ hasLlm: false }) })
    const briefFallback = await offlineEngine.generateChecklistAction({
      incidentCase: sampleCase,
      checklistItem: sampleCase.checklist[0]!,
      kind: 'exec_brief',
      linkedMentions: [makeMention()],
    })
    expect(briefFallback.kind).toBe('exec_brief')
    expect(briefFallback.copyText).toContain('TIN NHANH 30S')

    const faqFallback = await offlineEngine.generateChecklistAction({
      incidentCase: sampleCase,
      checklistItem: sampleCase.checklist[2]!,
      kind: 'cskh_faq',
      linkedMentions: [makeMention()],
      holdingStatement: 'Chúng tôi đang tăng cường điều phối tại nhà ga để rút ngắn thời gian chờ.',
    })
    expect(faqFallback.kind).toBe('cskh_faq')
    expect(faqFallback.faqItems?.length).toBeGreaterThanOrEqual(5)
    expect(faqFallback.faqItems?.[0]?.answer).toContain('rút ngắn thời gian chờ')
  })

  it('extracts contextual multi-word watchlistKeywords without generic Vietnamese syllables like "chức" and rejects unrelated national news', () => {
    const incidentCase: IncidentCase = {
      id: 'case-bd-v032',
      title: 'Khởi tố người phụ nữ tổ chức cho 7 công dân Bangladesh ở lại Phú Quốc trái phép',
      mentionIds: ['rss_news:bd-v032'],
      status: 'new',
      severity: 2,
      summary: 'Cơ quan chức năng tỉnh Kiên Giang khởi tố vụ tổ chức cho 7 công dân Bangladesh lưu trú trái phép tại Phú Quốc.',
      checklist: [],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-11T08:00:00+07:00',
      updatedAt: '2026-12-11T08:00:00+07:00',
    }

    const extracted = extractCaseKeywords(incidentCase)

    // Generic Vietnamese syllables must NEVER leak into distinctiveTerms or watchlistKeywords
    const lowerDistinctive = extracted.distinctiveTerms.map((t) => t.toLowerCase())
    const lowerWatchlist = extracted.watchlistKeywords.map((t) => t.toLowerCase())
    for (const forbidden of ['chức', 'tổ', 'phụ', 'nữ', 'người', 'công', 'dân']) {
      expect(lowerDistinctive).not.toContain(forbidden)
      expect(lowerWatchlist).not.toContain(forbidden)
    }

    // Watchlist keywords must be 2–4 contextual multi-word phrases, never bare anchor or bare incident compound
    expect(extracted.watchlistKeywords.length).toBeGreaterThanOrEqual(2)
    expect(extracted.watchlistKeywords.length).toBeLessThanOrEqual(4)
    for (const kw of extracted.watchlistKeywords) {
      expect(kw.trim().split(/\s+/).length).toBeGreaterThanOrEqual(2)
      expect(kw.toLowerCase()).not.toBe('phú quốc')
      expect(kw.toLowerCase()).not.toBe('khởi tố')
      expect(kw.toLowerCase()).not.toBe('trái phép')
    }

    const matchesAnyWatchlist = (headline: string) => {
      const norm = headline.toLowerCase().normalize('NFC')
      return extracted.watchlistKeywords.some((kw) => matchesKeywordPhrase(norm, kw))
    }

    // Relevant incident headlines MUST match (even when words are non-contiguous)
    expect(matchesAnyWatchlist('7 công dân Bangladesh ở lại Phú Quốc trái phép')).toBe(true)
    expect(matchesAnyWatchlist('Khởi tố vụ tổ chức cho người Bangladesh trái phép tại Phú Quốc')).toBe(true)

    // Unrelated national news that previously polluted on "chức" MUST NOT match
    expect(matchesAnyWatchlist('Thủ tướng Israel nhậm chức trong bối cảnh mới')).toBe(false)
    expect(matchesAnyWatchlist('MB bổ nhiệm ông Nguyễn Văn A giữ chức vụ Phó Tổng giám đốc')).toBe(false)
    expect(matchesAnyWatchlist('Giải Mai Vàng lần thứ 30 công bố danh sách đề cử')).toBe(false)
    expect(matchesAnyWatchlist('Phú Quốc đẩy nhanh hạ tầng đón APEC 2027')).toBe(false)
  })
})
