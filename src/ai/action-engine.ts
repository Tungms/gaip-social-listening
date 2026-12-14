import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { AI_DATE_INSTRUCTION, formatIsoDatesDeep, formatIsoDatesInText } from '../format-date.ts'
import { toVietnamIso } from '../pipeline/normalize.ts'
import {
  ChecklistActionOutputSchema,
  crisisPackOutputSchema,
  opportunityBriefOutputSchema,
  socialCareReplyOutputSchema,
  triageBatchItemResultSchema,
  type CaseChecklistItem,
  type ChecklistActionKind,
  type ChecklistActionOutput,
  type CrisisPackOutput,
  type IncidentCase,
  type LabelOverride,
  type MentionRecord,
  type MentionWithOverride,
  type OpportunityBriefOutput,
  type SocialCareChannel,
  type SocialCareReplyOutput,
  type TriageBatchItemResult,
  type TriageBatchOutput,
} from '../types.ts'

const DEFAULT_TIMEOUT_MS = 45_000
const DEFAULT_TRIAGE_BATCH_SIZE = 20
const MAX_TRIAGE_BATCH_SIZE = 25

export type ActionEngineErrorCode =
  | 'LLM_UNAVAILABLE'
  | 'MODEL_UNAVAILABLE'
  | 'LLM_ABORTED'
  | 'LLM_TIMEOUT'
  | 'LLM_ERROR'
  | 'INVALID_JSON'
  | 'SCHEMA_VALIDATION_FAILED'

export class ActionEngineError extends Error {
  readonly code: ActionEngineErrorCode

  constructor(code: ActionEngineErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ActionEngineError'
    this.code = code
  }
}

export interface ActionEngineLogger {
  info?(message: string, ...args: unknown[]): void
  warn?(message: string, ...args: unknown[]): void
  error?(message: string, ...args: unknown[]): void
}

export interface ActionEngineOptions {
  readonly ctx: Context
  readonly logger?: ActionEngineLogger
  readonly defaultTimeoutMs?: number
}

interface LlmStreamChunk {
  type: string
  text?: string
  reason?: {
    kind: string
    failure?: {
      message?: string
    }
  }
}

interface LlmServiceLike {
  stream(options: {
    provider: string
    model: string
    reasoningEffort?: string
    system?: string
    messages: Array<{
      role: 'user' | 'assistant'
      content: Array<{ type: 'text'; text: string }>
    }>
    temperature?: number
    maxTokens?: number
    signal?: AbortSignal
  }): AsyncIterable<LlmStreamChunk>
}

interface DefaultModelSelectionLike {
  provider: string
  model: string
  reasoningEffort?: string
}

interface AgentDefaultModelLike {
  currentSelection(): DefaultModelSelectionLike | null | undefined
}

export interface GenerateCrisisPackInput {
  incidentTitle: string
  mentions: readonly (MentionRecord | MentionWithOverride)[]
  caseContext?: string
  signal?: AbortSignal
}

export interface GenerateSocialCareReplyInput {
  mention: MentionRecord | MentionWithOverride
  channel: SocialCareChannel
  brandTone?: string
  signal?: AbortSignal
}

export interface GenerateOpportunityBriefInput {
  title: string
  mentions: readonly (MentionRecord | MentionWithOverride)[]
  focusTopic?: string
  signal?: AbortSignal
}

export interface TriageBatchInput {
  mentions: readonly (MentionRecord | MentionWithOverride)[]
  existingOverrides?: readonly LabelOverride[] | ReadonlyMap<string, LabelOverride>
  watchlistContext?: string
  maxBatchSize?: number
  signal?: AbortSignal
}

export interface GenerateChecklistActionInput {
  incidentCase: IncidentCase
  checklistItem: CaseChecklistItem
  kind: ChecklistActionKind
  linkedMentions: readonly (MentionRecord | MentionWithOverride)[]
  holdingStatement?: string
  signal?: AbortSignal
}

const llmChecklistActionPayloadSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  contentMarkdown: z.string().min(1),
  copyText: z.string().min(1),
  emailSubject: z.string().optional(),
  faqItems: z
    .array(
      z.object({
        question: z.string().min(1),
        answer: z.string().min(1),
      }),
    )
    .optional(),
})

const caseIssueRawSchema = z.object({
  statements: z.array(
    z.object({
      text: z.string(),
      sources: z.array(z.object({ n: z.number().int(), quote: z.string() })).default([]),
    }),
  ),
  unknowns: z.array(z.string()).default([]),
})

export interface CaseIssueArticle {
  publisher: string
  publishedAt: string
  title: string
  /** Full article text, or empty when only the title is stored. */
  text: string
}

export interface GenerateCaseIssueInput {
  incidentTitle: string
  articles: readonly CaseIssueArticle[]
  signal?: AbortSignal
}

export interface CaseIssueDraft {
  statements: Array<{ text: string; sources: Array<{ n: number; quote: string }> }>
  unknowns: string[]
}

const triageBatchEnvelopeSchema = z.union([
  z.object({
    items: z.array(triageBatchItemResultSchema),
  }),
  z.array(triageBatchItemResultSchema),
])

function tryParseJsonCandidate(candidate: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = candidate.trim()
  if (!trimmed) return { ok: false }
  try {
    return { ok: true, value: JSON.parse(trimmed) }
  } catch {
    // Retry once after stripping trailing commas before closing brackets/braces.
    const repaired = trimmed.replace(/,\s*([}\]])/g, '$1')
    if (repaired !== trimmed) {
      try {
        return { ok: true, value: JSON.parse(repaired) }
      } catch {
        return { ok: false }
      }
    }
    return { ok: false }
  }
}

function findOutermostJsonSlice(text: string): string | null {
  let start = -1
  let openChar: '{' | '[' | null = null
  let closeChar: '}' | ']' | null = null

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '{' || ch === '[') {
      start = i
      openChar = ch
      closeChar = ch === '{' ? '}' : ']'
      break
    }
  }

  if (start === -1 || !openChar || !closeChar) return null

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (ch === '"') {
      inString = true
      continue
    }

    if (ch === openChar) {
      depth += 1
    } else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) {
        return text.slice(start, i + 1)
      }
    }
  }

  return null
}

/**
 * Defensively extract and parse a JSON object/array from raw LLM text.
 * Strips markdown code fences, locates the outermost balanced JSON block,
 * and tolerates trailing commas before throwing a localized ActionEngineError.
 */
export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new ActionEngineError(
      'INVALID_JSON',
      'Mô hình AI trả về phản hồi rỗng, không chứa dữ liệu JSON hợp lệ.',
    )
  }

  const direct = tryParseJsonCandidate(trimmed)
  if (direct.ok) return direct.value

  const fenceRegex = /```(?:json|JSON)?\s*([\s\S]*?)```/g
  let match: RegExpExecArray | null
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const fenced = tryParseJsonCandidate(match[1] ?? '')
    if (fenced.ok) return fenced.value
  }

  const outermost = findOutermostJsonSlice(trimmed)
  if (outermost) {
    const parsed = tryParseJsonCandidate(outermost)
    if (parsed.ok) return parsed.value
  }

  throw new ActionEngineError(
    'INVALID_JSON',
    'Phản hồi từ mô hình AI không đúng định dạng JSON hợp lệ. Vui lòng thử lại hoặc mở trong khung Chat.',
  )
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'root'
      return `${path}: ${issue.message}`
    })
    .join('; ')
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen - 1)}…`
}

function formatMentionContext(
  mentions: readonly (MentionRecord | MentionWithOverride)[],
  maxItems = 12,
): string {
  if (mentions.length === 0) {
    return '(Không có bài nguồn đính kèm; chỉ dựa trên tiêu đề và ngữ cảnh được cung cấp, tuyệt đối không bịa thêm số liệu.)'
  }
  return mentions
    .slice(0, maxItems)
    .map((m, idx) => {
      const excerpt = truncateText(m.content || m.mediaText || m.summary || '', 420)
      const parts = [
        `[${idx + 1}] ID=${m.id} | Kênh=${m.channelType} (${m.source}) | Nguồn=${m.publisher} (Tier ${m.publisherTier})`,
        `    Ngày đăng=${m.publishedDate}${m.dateUncertain ? ' (chưa chắc chắn)' : ''} | Tương tác=${m.engagementTotal}${m.readCount !== null ? ` | Lượt đọc=${m.readCount}` : ''}`,
        `    Sắc thái=${m.sentiment ?? 'chưa chấm'} | Cấp rủi ro=${m.crisisLevel} | Chủ đề=${m.topic ?? 'chưa rõ'}`,
        `    Tiêu đề: ${m.title}`,
        `    URL: ${m.url}`,
      ]
      if (excerpt) {
        parts.push(`    Trích đoạn: ${excerpt}`)
      }
      return parts.join('\n')
    })
    .join('\n\n')
}

function getChannelToneGuide(channel: SocialCareChannel): string {
  switch (channel) {
    case 'facebook':
      return 'Facebook: gần gũi, minh bạch, câu văn mạch lạc vừa phải, khuyến khích nhắn tin Fanpage để hỗ trợ trực tiếp.'
    case 'tiktok':
      return 'TikTok: ngắn gọn, súc tích, thân thiện, nhịp điệu hiện đại, tránh văn phong hành chính dài dòng.'
    case 'youtube':
      return 'YouTube: lịch sự, có thông tin rõ ràng, tôn trọng người xem bình luận và mời liên hệ kênh hỗ trợ chính thức.'
    case 'press':
      return 'Báo chí (Press): trang trọng, chuẩn mực phát ngôn doanh nghiệp, chặt chẽ về pháp lý và dữ kiện đã kiểm chứng.'
  }
}

export class ActionEngine {
  private readonly ctx: Context
  private readonly logger?: ActionEngineLogger
  private readonly defaultTimeoutMs: number

  constructor(options: ActionEngineOptions) {
    this.ctx = options.ctx
    this.logger = options.logger
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  private resolveLlmAndModel(): { llm: LlmServiceLike; selection: DefaultModelSelectionLike } {
    const llm = this.ctx.get('llm' as never) as LlmServiceLike | undefined
    if (!llm || typeof llm.stream !== 'function') {
      throw new ActionEngineError(
        'LLM_UNAVAILABLE',
        'Dịch vụ mô hình AI hiện chưa khả dụng trên GenAI Platform. Vui lòng thử lại sau hoặc chuyển sang khung Chat.',
      )
    }

    const defaultModelSvc = this.ctx.get('agentDefaultModel' as never) as
      | AgentDefaultModelLike
      | undefined
    const selection =
      defaultModelSvc && typeof defaultModelSvc.currentSelection === 'function'
        ? defaultModelSvc.currentSelection()
        : undefined

    if (!selection || !selection.provider || !selection.model) {
      throw new ActionEngineError(
        'MODEL_UNAVAILABLE',
        'Chưa xác định được mô hình AI mặc định của nền tảng. Vui lòng kiểm tra cấu hình mô hình hoặc mở trong khung Chat.',
      )
    }

    return { llm, selection }
  }

  getCurrentModelLabel(): string | undefined {
    const defaultModelSvc = this.ctx.get('agentDefaultModel' as never) as
      | AgentDefaultModelLike
      | undefined
    const selection =
      defaultModelSvc && typeof defaultModelSvc.currentSelection === 'function'
        ? defaultModelSvc.currentSelection()
        : undefined
    if (!selection?.provider || !selection?.model) return undefined
    return `${selection.provider}/${selection.model}`
  }

  private async invokeJsonLlm<T>(params: {
    system: string
    prompt: string
    schema: z.ZodType<T>
    temperature?: number
    maxTokens?: number
    signal?: AbortSignal
  }): Promise<T> {
    if (params.signal?.aborted) {
      throw new ActionEngineError('LLM_ABORTED', 'Yêu cầu phân tích AI đã bị hủy.')
    }

    const { llm, selection } = this.resolveLlmAndModel()
    const timeoutController = new AbortController()
    const timer = setTimeout(() => {
      timeoutController.abort(new Error('LLM request timeout'))
    }, this.defaultTimeoutMs)

    const combinedSignal = params.signal
      ? AbortSignal.any([params.signal, timeoutController.signal])
      : timeoutController.signal

    let fullText = ''
    try {
      for await (const chunk of llm.stream({
        provider: selection.provider,
        model: selection.model,
        reasoningEffort: selection.reasoningEffort,
        system: `${params.system}\n${AI_DATE_INSTRUCTION}`,
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: formatIsoDatesInText(params.prompt) }],
          },
        ],
        temperature: params.temperature ?? 0.25,
        maxTokens: params.maxTokens ?? 3072,
        signal: combinedSignal,
      })) {
        if (combinedSignal.aborted) {
          if (timeoutController.signal.aborted && !params.signal?.aborted) {
            throw new ActionEngineError(
              'LLM_TIMEOUT',
              `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1000)} giây). Vui lòng thử lại hoặc mở trong khung Chat.`,
            )
          }
          throw new ActionEngineError('LLM_ABORTED', 'Yêu cầu phân tích AI đã bị hủy giữa chừng.')
        }

        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          fullText += chunk.text
        } else if (chunk.type === 'finish' && chunk.reason) {
          if (chunk.reason.kind === 'aborted') {
            if (timeoutController.signal.aborted && !params.signal?.aborted) {
              throw new ActionEngineError(
                'LLM_TIMEOUT',
                `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1000)} giây). Vui lòng thử lại.`,
              )
            }
            throw new ActionEngineError('LLM_ABORTED', 'Yêu cầu phân tích AI đã bị hủy giữa chừng.')
          }
          if (chunk.reason.kind === 'error') {
            const detail = chunk.reason.failure?.message || 'Lỗi không xác định từ mô hình'
            throw new ActionEngineError(
              'LLM_ERROR',
              `Mô hình AI trả về lỗi: ${detail}. Vui lòng thử lại hoặc chuyển sang khung Chat.`,
            )
          }
        }
      }
    } catch (error) {
      if (error instanceof ActionEngineError) {
        throw error
      }
      if (timeoutController.signal.aborted && !params.signal?.aborted) {
        throw new ActionEngineError(
          'LLM_TIMEOUT',
          `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1000)} giây). Vui lòng thử lại hoặc mở trong khung Chat.`,
          { cause: error },
        )
      }
      if (params.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw new ActionEngineError('LLM_ABORTED', 'Yêu cầu phân tích AI đã bị hủy giữa chừng.', {
          cause: error,
        })
      }
      const message = error instanceof Error ? error.message : String(error)
      this.logger?.warn?.('ActionEngine LLM call failed:', message)
      throw new ActionEngineError(
        'LLM_ERROR',
        `Không thể kết nối mô hình AI: ${message}. Vui lòng thử lại hoặc chuyển sang khung Chat.`,
        { cause: error },
      )
    } finally {
      clearTimeout(timer)
    }

    const parsed = extractJsonFromText(fullText)
    const validated = params.schema.safeParse(parsed)
    if (!validated.success) {
      const issueText = formatZodIssues(validated.error)
      throw new ActionEngineError(
        'SCHEMA_VALIDATION_FAILED',
        `Dữ liệu AI trả về chưa khớp cấu trúc yêu cầu (${issueText}). Vui lòng thử lại.`,
      )
    }

    return formatIsoDatesDeep(validated.data)
  }

  /**
   * Branch A: Generate a 5-part crisis response kit (summary, holding statement,
   * 5 Q&A items, 0–24h cross-department checklist, and spokesperson say/avoid notes).
   */
  async generateCrisisPack(input: GenerateCrisisPackInput): Promise<CrisisPackOutput> {
    const system = [
      'Bạn là Giám đốc Truyền thông Khủng hoảng (Marcom) chuyên trách địa bàn Phú Quốc & sự kiện APEC.',
      'Yêu cầu bắt buộc:',
      '- Viết bằng tiếng Việt chuẩn mực, chuyên nghiệp, bình tĩnh, minh bạch và trung thực tuyệt đối với dữ kiện nguồn.',
      '- KHÔNG bịa đặt số liệu, tên nhân vật, văn bản pháp lý hay mốc thời gian không có trong bài nguồn.',
      '- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm lời giải thích ngoài JSON).',
      'Cấu trúc JSON bắt buộc:',
      '{',
      '  "incidentSummary": "Tóm tắt bản chất sự vụ (3-5 câu, nêu rõ diễn biến, kênh lan truyền và rủi ro chính)",',
      '  "severityJustification": "Cơ sở đánh giá mức độ nghiêm trọng dựa trên hạng nguồn, mức lan truyền và tác động",',
      '  "holdingStatement": "Thông cáo tạm thời (Holding Statement) sẵn sàng trình duyệt, thể hiện thái độ cầu thị, trách nhiệm và đang phối hợp xác minh",',
      '  "qna": [ /* ĐÚNG 5 cặp { "question": "...", "answer": "..." } cho báo chí & công chúng */ ],',
      '  "checklist": [ /* Checklist hành động 0-24 giờ, phân rõ các phòng ban: "Vận hành", "Truyền thông PR", "CSKH / Social Care", "Pháp chế", "Ban Lãnh đạo", mỗi mục có { "window": "0-1 giờ" | "1-4 giờ" | "4-12 giờ" | "12-24 giờ", "department": "...", "action": "...", "done": false } */ ],',
      '  "spokespersonNotes": { "say": ["..."], "avoid": ["..."] }',
      '}',
    ].join('\n')

    const prompt = [
      `Tiêu đề sự vụ: ${input.incidentTitle.trim() || 'Sự vụ truyền thông cần xử lý'}`,
      input.caseContext?.trim() ? `Ngữ cảnh bổ sung từ đội Marcom:\n${input.caseContext.trim()}` : '',
      `Danh sách bài nguồn liên quan (${input.mentions.length} bài):`,
      formatMentionContext(input.mentions),
      'Hãy soạn đầy đủ Bộ tài liệu ứng phó khủng hoảng 5 phần dưới dạng JSON.',
    ]
      .filter(Boolean)
      .join('\n\n')

    return this.invokeJsonLlm({
      system,
      prompt,
      schema: crisisPackOutputSchema,
      temperature: 0.25,
      maxTokens: 3500,
      signal: input.signal,
    })
  }

  /**
   * Branch B: Assess source authenticity (real_customer / seeding_suspect / rumor / normal)
   * and draft 3 channel-appropriate Social Care replies.
   */
  async generateSocialCareReply(input: GenerateSocialCareReplyInput): Promise<SocialCareReplyOutput> {
    const system = [
      'Bạn là Chuyên gia Social Care & Quản trị Cộng đồng của khối Marcom (chủ đề Phú Quốc & APEC).',
      'Yêu cầu bắt buộc:',
      '- Đánh giá khách quan nguồn bài viết/bình luận thành 1 trong 4 nhãn: "real_customer", "seeding_suspect", "rumor", "normal".',
      '- Nếu có dấu hiệu "seeding_suspect" hoặc "rumor", khuyến nghị rõ hướng kiểm chứng dữ kiện nội bộ và báo cáo nền tảng thay vì tranh cãi công khai.',
      '- Soạn ĐÚNG 3 phương án phản hồi với 3 mã style bắt buộc: "public_concise" (Ngắn gọn công khai), "empathetic_inbox" (Mềm mỏng hỗ trợ inbox), "neutral_fact" (Trung lập dẫn sự thật).',
      `- Điều chỉnh giọng điệu phù hợp kênh ${input.channel}: ${getChannelToneGuide(input.channel)}`,
      '- Trung thực dữ kiện, không bịa chính sách bồi thường hay số liệu ngoài nguồn.',
      '- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.',
      'Cấu trúc JSON bắt buộc:',
      '{',
      '  "sourceAssessment": {',
      '    "tag": "real_customer" | "seeding_suspect" | "rumor" | "normal",',
      '    "confidence": 0.0-1.0,',
      '    "rationale": "Lý do nhận diện ngắn gọn, cụ thể",',
      '    "recommendedHandling": "Khuyến nghị hướng xử lý cho đội Social Care"',
      '  },',
      '  "replies": [',
      '    { "style": "public_concise", "label": "Ngắn gọn công khai", "text": "..." },',
      '    { "style": "empathetic_inbox", "label": "Mềm mỏng hỗ trợ inbox", "text": "..." },',
      '    { "style": "neutral_fact", "label": "Trung lập dẫn sự thật", "text": "..." }',
      '  ]',
      '}',
    ].join('\n')

    const prompt = [
      `Kênh phản hồi mục tiêu: ${input.channel}`,
      input.brandTone?.trim() ? `Định hướng giọng thương hiệu bổ sung: ${input.brandTone.trim()}` : '',
      'Nội dung bài viết / phản ánh cần xử lý:',
      formatMentionContext([input.mention], 1),
      'Hãy phân loại nguồn và soạn đủ 3 phương án phản hồi dưới dạng JSON.',
    ]
      .filter(Boolean)
      .join('\n\n')

    return this.invokeJsonLlm({
      system,
      prompt,
      schema: socialCareReplyOutputSchema,
      temperature: 0.3,
      maxTokens: 2048,
      signal: input.signal,
    })
  }

  /**
   * Branch C: Turn positive or viral coverage into a Facebook draft, 2 PR angles,
   * and a short-form video brief anchored to Phú Quốc & APEC.
   */
  async generateOpportunityBrief(
    input: GenerateOpportunityBriefInput,
  ): Promise<OpportunityBriefOutput> {
    const system = [
      'Bạn là Giám đốc Nội dung & Truyền thông Thương hiệu (Marcom) phụ trách chiến dịch Phú Quốc & APEC.',
      'Yêu cầu bắt buộc:',
      '- Khai thác các tin bài tích cực / lan truyền tốt thành gói cơ hội truyền thông thực thi được ngay.',
      '- Bám sát sự kiện và chi tiết thực tế trong bài nguồn; TUYỆT ĐỐI không bịa số liệu thống kê, giải thưởng hay phát ngôn ngoài nguồn.',
      '- Gồm đủ: 1 bản nháp bài đăng Facebook nối sóng, ĐÚNG 2 góc khai thác bài PR mở rộng kèm hạng đầu báo mục tiêu (ví dụ: Tier 1 - Báo chính thống toàn quốc, Tier 2 - Báo kinh tế/du lịch), và 1 Brief kịch bản Video ngắn (hook 3 giây đầu, dàn ý cảnh quay, thông điệp chính và CTA gắn với Phú Quốc & APEC).',
      '- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.',
      'Cấu trúc JSON bắt buộc:',
      '{',
      '  "facebookPostDraft": "Nội dung bài đăng Facebook nối sóng có cấu trúc thu hút và hashtag phù hợp",',
      '  "prAngles": [',
      '    { "headline": "...", "angle": "...", "targetOutletTier": "..." },',
      '    { "headline": "...", "angle": "...", "targetOutletTier": "..." }',
      '  ],',
      '  "videoBrief": {',
      '    "title": "...",',
      '    "durationSec": 45,',
      '    "hook3s": "Câu/hình mở màn 3 giây đầu giữ chân người xem",',
      '    "scenes": [ { "beat": "0-3s", "visual": "...", "voiceover": "..." } ],',
      '    "keyMessage": "...",',
      '    "cta": "Lời kêu gọi hành động gắn với Phú Quốc & APEC"',
      '  }',
      '}',
    ].join('\n')

    const prompt = [
      `Chủ đề / Cụm tin tích cực: ${input.title.trim() || 'Cơ hội truyền thông Phú Quốc & APEC'}`,
      input.focusTopic?.trim() ? `Trọng tâm khai thác bổ sung: ${input.focusTopic.trim()}` : '',
      `Các bài nguồn tham chiếu (${input.mentions.length} bài):`,
      formatMentionContext(input.mentions),
      'Hãy tạo gói Cơ hội truyền thông & Brief Video ngắn dưới dạng JSON.',
    ]
      .filter(Boolean)
      .join('\n\n')

    return this.invokeJsonLlm({
      system,
      prompt,
      schema: opportunityBriefOutputSchema,
      temperature: 0.4,
      maxTokens: 2800,
      signal: input.signal,
    })
  }

  /**
   * Semantic batch triage (up to 25 mentions/call, default 20) using the Phú Quốc & APEC rubric.
   * Strictly skips any mention already marked `userOverridden === true`.
   */
  async triageBatch(input: TriageBatchInput): Promise<TriageBatchOutput> {
    const overriddenIds = new Set<string>()
    if (input.existingOverrides) {
      if (Array.isArray(input.existingOverrides)) {
        for (const ov of input.existingOverrides) {
          if (ov.userOverridden) overriddenIds.add(ov.mentionId)
        }
      } else {
        for (const [id, ov] of (input.existingOverrides as ReadonlyMap<string, LabelOverride>).entries()) {
          if (ov.userOverridden) overriddenIds.add(id)
        }
      }
    }

    let skippedUserOverridden = 0
    const eligible: Array<MentionRecord | MentionWithOverride> = []
    for (const mention of input.mentions) {
      const markedOnMention = 'userOverridden' in mention && mention.userOverridden === true
      if (markedOnMention || overriddenIds.has(mention.id)) {
        skippedUserOverridden += 1
        continue
      }
      eligible.push(mention)
    }

    const cap = Math.max(1, Math.min(input.maxBatchSize ?? DEFAULT_TRIAGE_BATCH_SIZE, MAX_TRIAGE_BATCH_SIZE))
    const batch = eligible.slice(0, cap)

    if (batch.length === 0) {
      return {
        analyzed: 0,
        skippedUserOverridden,
        items: [],
      }
    }

    const batchIdSet = new Set(batch.map((m) => m.id))

    const system = [
      'Bạn là Chuyên viên Lắng nghe Mạng xã hội & Đánh giá Khủng hoảng Truyền thông cho chủ đề Phú Quốc & APEC.',
      'Chấm điểm ngữ nghĩa từng bài theo bộ tiêu chí chuẩn:',
      '1. isRelevant: true nếu bài nói trực tiếp về hạ tầng/quy hoạch/APEC 2027 tại Phú Quốc, chất lượng dịch vụ/du lịch/môi trường/giá cả/giao thông/chính sách tại Phú Quốc hoặc thương hiệu/dự án trọng điểm tại Phú Quốc; false nếu là tin rao vặt, quảng cáo vé/combo tour đại trà, tuyển dụng, hoặc chỉ nhắc lướt tên Phú Quốc.',
      '2. isOldRecycled: true nếu là tin cũ đào lại sự vụ đã khép lại mà không có diễn biến mới.',
      '3. sentiment: "positive" | "neutral" | "negative".',
      '4. crisisLevel: 0 (Bình thường), 1 (Cần lưu ý - phản ánh nhỏ lẻ), 2 (Cảnh báo sớm - báo Tier 1-2 hoặc MXH lan nhanh/chủ đề nhạy cảm APEC, an toàn du khách), 3 (Khủng hoảng khẩn cấp - nhiều kênh đồng loạt tiêu cực, đột biến lớn).',
      '5. topic: ưu tiên dùng 1 trong các nhãn ngắn gọn: "hạ tầng APEC", "du lịch dịch vụ", "quy hoạch dự án", "chính sách", "môi trường", "thương hiệu", "an ninh trật tự", "khác".',
      '6. socialCareTag: "normal" | "real_customer" | "seeding_suspect" | "rumor".',
      '7. summary: tóm tắt trung thực 1-2 câu bằng tiếng Việt, không bịa số liệu.',
      'Chỉ trả về DUY NHẤT JSON dạng { "items": [ { "id", "isRelevant", "isOldRecycled", "sentiment", "crisisLevel", "topic", "summary", "socialCareTag" } ] } cho đúng các ID được cung cấp.',
    ].join('\n')

    const prompt = [
      input.watchlistContext?.trim() ? `Ngữ cảnh watchlist đang theo dõi:\n${input.watchlistContext.trim()}` : '',
      `Hãy chấm điểm ${batch.length} bài viết sau (giữ nguyên chính xác trường id):`,
      formatMentionContext(batch, cap),
    ]
      .filter(Boolean)
      .join('\n\n')

    const rawParsed = await this.invokeJsonLlm({
      system,
      prompt,
      schema: triageBatchEnvelopeSchema,
      temperature: 0.1,
      maxTokens: 4608,
      signal: input.signal,
    })

    const candidateItems = Array.isArray(rawParsed) ? rawParsed : rawParsed.items
    const seen = new Set<string>()
    const items: TriageBatchItemResult[] = []

    for (const item of candidateItems) {
      if (!batchIdSet.has(item.id)) continue
      if (overriddenIds.has(item.id)) continue
      if (seen.has(item.id)) continue
      seen.add(item.id)
      items.push({
        id: item.id,
        isRelevant: item.isRelevant,
        isOldRecycled: item.isOldRecycled,
        sentiment: item.sentiment,
        crisisLevel: item.crisisLevel,
        topic: item.topic.trim() || 'khác',
        summary: item.summary.trim(),
        ...(item.socialCareTag ? { socialCareTag: item.socialCareTag } : {}),
      })
    }

    return {
      analyzed: items.length,
      skippedUserOverridden,
      items,
    }
  }

  private buildChecklistFallback(
    input: GenerateChecklistActionInput,
    generatedAt: string,
    reason?: string,
  ): ChecklistActionOutput {
    const { incidentCase, checklistItem, kind, linkedMentions, holdingStatement } = input
    const severityLabel =
      incidentCase.severity === 3
        ? 'Cấp 3 — Khẩn cấp'
        : incidentCase.severity === 2
          ? 'Cấp 2 — Cảnh báo sớm'
          : incidentCase.severity === 1
            ? 'Cấp 1 — Lưu ý'
            : 'Cấp 0 — Bình thường'
    const doneTasks = incidentCase.checklist.filter((c) => c.done)
    const doneSummary =
      doneTasks.length > 0
        ? doneTasks.map((c) => `${c.department}: ${c.action}`).join('; ')
        : 'Đang triển khai các hạng mục xác minh ban đầu'
    const sourceLines =
      linkedMentions.length > 0
        ? linkedMentions
            .slice(0, 5)
            .map((m, i) => `${i + 1}. [${m.publisher} · ${m.publishedDate}] ${m.title} (${m.url})`)
            .join('\n')
        : '- Chưa có bài nguồn đính kèm (căn cứ trên mô tả Hồ sơ sự vụ).'
    const fallbackNote = reason
      ? `\n\n> Lưu ý: Bản nháp chuẩn hóa được khởi tạo tự động do dịch vụ AI tạm gián đoạn (${reason}). Vui lòng rà soát trước khi sử dụng.`
      : ''

    if (kind === 'exec_brief') {
      const copyText = [
        `[TIN NHANH 30S · ${severityLabel.toUpperCase()}] ${incidentCase.title}`,
        `• Vụ việc: ${incidentCase.summary || incidentCase.title}`,
        `• Ảnh hưởng thương hiệu/điểm đến: Ghi nhận ${linkedMentions.length} bài nguồn liên quan; cần theo dõi sát phản ứng dư luận tại Phú Quốc & APEC.`,
        `• Mức rủi ro: ${severityLabel} (Trạng thái hiện tại: ${incidentCase.status}).`,
        `• Đã xử lý: ${doneSummary}.`,
        `• Đề xuất xin duyệt: Phê duyệt hạng mục "${checklistItem.action}" (${checklistItem.window}) và thống nhất thông điệp phát ngôn.`,
      ].join('\n')

      return ChecklistActionOutputSchema.parse({
        kind,
        checklistItemId: checklistItem.id,
        dept: checklistItem.department,
        title: `Tin nhanh 30s trình Ban Lãnh đạo: ${incidentCase.title}`,
        summary: 'Bản tóm tắt 5 gạch đầu dòng sẵn sàng gửi Zalo/Lark/Telegram cho Ban Lãnh đạo.',
        contentMarkdown: `${copyText}${fallbackNote}`,
        copyText,
        generatedAt,
      })
    }

    if (kind === 'verify_email') {
      const emailSubject = `[KHẨN · ${checklistItem.window}] Đề nghị ${checklistItem.department} xác minh sự vụ: ${incidentCase.title}`
      const copyText = [
        `Kính gửi Anh/Chị phụ trách ${checklistItem.department},`,
        '',
        `Đội Truyền thông (Marcom) vừa ghi nhận sự vụ cần phối hợp xác minh gấp trong khung ${checklistItem.window}:`,
        `- Sự vụ: ${incidentCase.title} (${severityLabel})`,
        `- Tóm tắt: ${incidentCase.summary || incidentCase.title}`,
        `- Hạng mục đề nghị phối hợp: ${checklistItem.action}`,
        '',
        'Nguồn bài viết ghi nhận:',
        sourceLines,
        '',
        'Đề nghị Quý bộ phận xác minh và phản hồi các điểm sau:',
        '1. Tính xác thực của thông tin nêu trong bài phản ánh so với hồ sơ/biên bản thực tế.',
        '2. Nguyên nhân, mốc thời gian và các đơn vị liên quan đang xử lý.',
        '3. Phương án khắc phục và thông tin được phép công bố ra bên ngoài.',
        '',
        `Rất mong nhận được phản hồi trong khung thời gian ${checklistItem.window} để kịp thời tổng hợp trình Ban Lãnh đạo.`,
        'Trân trọng,\nĐội Marcom',
      ].join('\n')

      return ChecklistActionOutputSchema.parse({
        kind,
        checklistItemId: checklistItem.id,
        dept: checklistItem.department,
        title: `Email xác minh nội bộ gửi ${checklistItem.department}`,
        summary: `Mẫu email phối hợp xác minh gửi ${checklistItem.department} (SLA ${checklistItem.window}).`,
        emailSubject,
        contentMarkdown: `**Tiêu đề Email:** ${emailSubject}\n\n${copyText}${fallbackNote}`,
        copyText: `Tiêu đề: ${emailSubject}\n\n${copyText}`,
        generatedAt,
      })
    }

    if (kind === 'cskh_faq') {
      const baseStatement =
        holdingStatement?.trim() ||
        'Chúng tôi đã tiếp nhận thông tin phản ánh và đang phối hợp chặt chẽ với các bộ phận liên quan để kiểm tra, xử lý minh bạch.'
      const faqItems = [
        {
          question: 'Đơn vị đã nắm được thông tin về sự việc này chưa?',
          answer: baseStatement,
        },
        {
          question: 'Hiện tại dịch vụ / hoạt động tại điểm đến có bị ảnh hưởng không?',
          answer:
            'Các bộ phận vận hành đang kiểm tra thực tế và duy trì hỗ trợ du khách liên tục; mọi cập nhật chính thức sẽ được thông báo sớm nhất.',
        },
        {
          question: 'Khách hàng cần hỗ trợ trực tiếp hoặc phản ánh thêm thì liên hệ qua đâu?',
          answer:
            'Quý khách vui lòng nhắn tin trực tiếp qua Fanpage chính thức hoặc gọi Tổng đài CSKH để nhân viên tiếp nhận và xử lý kịp thời.',
        },
        {
          question: 'Khi nào đơn vị có thông tin phản hồi chính thức?',
          answer: `Đội ngũ phụ trách đang khẩn trương xác minh trong khung ${checklistItem.window} và sẽ cập nhật ngay khi có kết quả chính xác.`,
        },
        {
          question: 'Thông tin lan truyền trên mạng xã hội có chính xác hoàn toàn không?',
          answer:
            'Chúng tôi đang đối chiếu dữ kiện thực tế cùng các bên liên quan và kính mong Quý khách theo dõi thông báo từ kênh chính thức của đơn vị.',
        },
      ]
      const copyText = faqItems
        .map((f, idx) => `Q${idx + 1}: ${f.question}\nA${idx + 1}: ${f.answer}`)
        .join('\n\n')

      return ChecklistActionOutputSchema.parse({
        kind,
        checklistItemId: checklistItem.id,
        dept: checklistItem.department,
        title: `Bộ FAQ tổng đài & Social Care (${faqItems.length} câu hỏi)`,
        summary: 'Bộ câu hỏi – trả lời nhanh cho đội CSKH / Fanpage, thống nhất với Holding Statement.',
        contentMarkdown: `${copyText}${fallbackNote}`,
        copyText,
        faqItems,
        generatedAt,
      })
    }

    const copyText = [
      `Hạng mục thực thi (${checklistItem.window} · ${checklistItem.department}): ${checklistItem.action}`,
      `Sự vụ: ${incidentCase.title} (${severityLabel})`,
      '',
      'Các bước đề xuất thực hiện ngay:',
      `1. Rà soát thông tin nguồn (${linkedMentions.length} bài liên kết) và đối chiếu thực tế thuộc phạm vi ${checklistItem.department}.`,
      `2. Hoàn thành đầu việc "${checklistItem.action}" trong khung ${checklistItem.window}.`,
      '3. Báo cáo kết quả lên Hồ sơ sự vụ trên GenAI Platform để đồng bộ với các bộ phận khác.',
    ].join('\n')

    return ChecklistActionOutputSchema.parse({
      kind,
      checklistItemId: checklistItem.id,
      dept: checklistItem.department,
      title: `Bản nháp thực thi: ${checklistItem.department}`,
      summary: `Đề xuất triển khai cho hạng mục "${checklistItem.action}".`,
      contentMarkdown: `${copyText}${fallbackNote}`,
      copyText,
      generatedAt,
    })
  }

  /**
   * Case step 2: numbered statements of what happened, each citing numbered articles with a verbatim
   * quote, plus what the articles leave unclear. The caller checks every quote against the stored
   * article before showing a statement as fact.
   */
  async generateCaseIssue(input: GenerateCaseIssueInput): Promise<CaseIssueDraft> {
    const system = [
      'Bạn là biên tập viên theo dõi báo chí của khối Marcom, tóm tắt sự việc chỉ từ các bài báo được cung cấp.',
      'Yêu cầu bắt buộc:',
      '- Mỗi ý trong "statements" là MỘT dữ kiện cụ thể mà ít nhất một bài nêu rõ. Không suy đoán, không thêm bối cảnh ngoài bài, không gán sự việc cho thương hiệu nếu bài không nhắc.',
      '- Mỗi ý phải có "sources": số thứ tự bài [n] và "quote" là đoạn SAO CHÉP NGUYÊN VĂN (tối thiểu 8 ký tự, tối đa 200 ký tự) từ chính bài đó, chứng minh ý.',
      '- Bài chỉ có tiêu đề thì quote phải là một đoạn nguyên văn của tiêu đề.',
      '- Điều bài không nói rõ (đơn vị liên quan, nguyên nhân, con số mâu thuẫn giữa các báo) ghi vào "unknowns", mỗi mục một câu hỏi ngắn.',
      '- Tiếng Việt, ngắn gọn, tối đa 8 ý. Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.',
      'Cấu trúc JSON bắt buộc:',
      '{ "statements": [ { "text": "...", "sources": [ { "n": 1, "quote": "..." } ] } ], "unknowns": ["..."] }',
    ].join('\n')

    const blocks = input.articles.slice(0, 15).map((a, idx) => {
      const body = a.text ? truncateText(a.text, 3200) : '(chỉ có tiêu đề, chưa đọc toàn văn)'
      return `[${idx + 1}] ${a.publisher} · ${a.publishedAt}\nTiêu đề: ${a.title}\nNội dung: ${body}`
    })
    const prompt = [
      `Hồ sơ sự vụ: ${input.incidentTitle.trim()}`,
      `Các bài báo (${blocks.length} bài):`,
      blocks.join('\n\n'),
      'Hãy tạo bản tóm tắt có nguồn đúng cấu trúc JSON.',
    ].join('\n\n')

    return this.invokeJsonLlm({
      system,
      prompt,
      schema: caseIssueRawSchema,
      temperature: 0.1,
      maxTokens: 3000,
      signal: input.signal,
    })
  }

  /**
   * Proactive Branch A Executable Checklist generator:
   * produces role-matched drafts (`exec_brief`, `verify_email`, `cskh_faq`, `generic_task`)
   * with graceful deterministic fallback if the LLM service is unavailable or times out.
   */
  async generateChecklistAction(
    input: GenerateChecklistActionInput,
  ): Promise<ChecklistActionOutput> {
    const generatedAt = toVietnamIso(new Date()).iso

    if (input.kind === 'create_watchlist') {
      return formatIsoDatesDeep(this.buildChecklistFallback(input, generatedAt))
    }

    const modeInstructions: Record<Exclude<ChecklistActionKind, 'create_watchlist'>, string> = {
      exec_brief: [
        'Chế độ: TIN NHANH 30 GIÂY TRÌNH BAN LÃNH ĐẠO (exec_brief).',
        '- Viết ĐÚNG 5 gạch đầu dòng súc tích, đọc trong 30 giây:',
        '  1. Vụ việc gì',
        '  2. Mức ảnh hưởng tới thương hiệu/điểm đến Phú Quốc & APEC',
        '  3. Mức rủi ro hiện tại',
        '  4. Đã xử lý gì',
        '  5. Đề xuất xin duyệt gì',
        '- Trường `copyText` trình bày sạch, ngắn gọn, sẵn sàng dán gửi Zalo/Lark/Telegram.',
      ].join('\n'),
      verify_email: [
        `Chế độ: EMAIL XÁC MINH NỘI BỘ gửi phòng ban "${input.checklistItem.department}" (verify_email).`,
        '- Trả về `emailSubject` rõ ràng, mang tính khẩn cấp phù hợp khung SLA.',
        '- Nội dung email xưng hô chuyên nghiệp, trích dẫn các bài nguồn liên quan, nêu rõ 3–4 câu hỏi xác minh cụ thể cần phòng ban trả lời và mốc SLA.',
        '- Trường `copyText` bao gồm cả tiêu đề và nội dung email sẵn sàng dán vào trình gửi thư (không tự động gửi).',
      ].join('\n'),
      cskh_faq: [
        'Chế độ: BỘ FAQ TỔNG ĐÀI & SOCIAL CARE (cskh_faq).',
        '- Trả về `faqItems` gồm 5 đến 7 cặp `{ "question": "...", "answer": "..." }` ngắn gọn, lịch sự, nhất quán hoàn toàn với Holding Statement (nếu có).',
        '- Trường `copyText` trình bày toàn bộ Q1..Qn để nhân viên tổng đài / Fanpage sao chép nhanh.',
      ].join('\n'),
      generic_task: [
        `Chế độ: BẢN NHÁP THỰC THI HẠNG MỤC cho phòng ban "${input.checklistItem.department}" (generic_task).`,
        '- Tạo bản nháp hành động cụ thể, có cấu trúc rõ ràng, bám sát đầu việc checklist và dữ kiện nguồn.',
        '- Trường `copyText` sẵn sàng sao chép gửi nội bộ.',
      ].join('\n'),
    }

    const system = [
      'Bạn là Trợ lý Điều phối Khủng hoảng Truyền thông (Marcom) trên GenAI Platform (chủ đề Phú Quốc & APEC).',
      'Yêu cầu bắt buộc:',
      '- Viết bằng tiếng Việt chuyên nghiệp, trung thực tuyệt đối với dữ kiện nguồn; KHÔNG bịa số liệu, tên cá nhân hay văn bản pháp lý.',
      '- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.',
      modeInstructions[input.kind],
      'Cấu trúc JSON bắt buộc:',
      '{',
      '  "title": "Tiêu đề ngắn gọn của sản phẩm đầu ra",',
      '  "summary": "Tóm tắt 1 câu về mục đích sử dụng",',
      '  "contentMarkdown": "Nội dung trình bày Markdown rõ ràng",',
      '  "copyText": "Văn bản thuần sẵn sàng sao chép gửi Zalo/Email/Tổng đài",',
      '  "emailSubject": "(Bắt buộc nếu verify_email) Tiêu đề email xác minh",',
      '  "faqItems": [ /* (Bắt buộc nếu cskh_faq) 5-7 cặp { "question": "...", "answer": "..." } */ ]',
      '}',
    ].join('\n')

    const doneItems = input.incidentCase.checklist
      .filter((c) => c.done)
      .map((c) => `- [x] (${c.window} · ${c.department}) ${c.action}`)
      .join('\n')

    const prompt = [
      `Hồ sơ sự vụ: ${input.incidentCase.title} (Cấp ${input.incidentCase.severity}, trạng thái: ${input.incidentCase.status})`,
      `Tóm tắt sự vụ: ${input.incidentCase.summary || input.incidentCase.title}`,
      `Hạng mục checklist đang thực thi: [${input.checklistItem.window} · ${input.checklistItem.department}] ${input.checklistItem.action}`,
      doneItems ? `Các hạng mục đã hoàn thành:\n${doneItems}` : '',
      input.holdingStatement?.trim()
        ? `Holding Statement hiện có của Hồ sơ:\n${input.holdingStatement.trim()}`
        : '',
      `Các bài nguồn liên kết (${input.linkedMentions.length} bài):`,
      formatMentionContext(input.linkedMentions, 8),
      'Hãy tạo sản phẩm đầu ra đúng cấu trúc JSON yêu cầu.',
    ]
      .filter(Boolean)
      .join('\n\n')

    try {
      const llmData = await this.invokeJsonLlm({
        system,
        prompt,
        schema: llmChecklistActionPayloadSchema,
        temperature: 0.25,
        maxTokens: 2400,
        signal: input.signal,
      })

      return ChecklistActionOutputSchema.parse({
        kind: input.kind,
        checklistItemId: input.checklistItem.id,
        dept: input.checklistItem.department,
        title: llmData.title.trim(),
        summary: llmData.summary.trim(),
        contentMarkdown: llmData.contentMarkdown.trim(),
        copyText: llmData.copyText.trim(),
        ...(llmData.emailSubject?.trim() ? { emailSubject: llmData.emailSubject.trim() } : {}),
        ...(llmData.faqItems && llmData.faqItems.length > 0 ? { faqItems: llmData.faqItems } : {}),
        generatedAt,
      })
    } catch (error) {
      if (input.signal?.aborted) {
        throw error
      }
      const msg = error instanceof Error ? error.message : String(error)
      this.logger?.warn?.('generateChecklistAction fallback triggered:', msg)
      return formatIsoDatesDeep(this.buildChecklistFallback(input, generatedAt, msg))
    }
  }
}
