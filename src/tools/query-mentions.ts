import { formatIsoDatesInText } from '../format-date.ts'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ListeningRuntime } from '../runtime.ts'
import type { ChannelType, CrisisLevel, Sentiment } from '../types.ts'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function assertValidIsoDate(value: string, fieldName: string): string {
  const trimmed = value.trim()
  if (!ISO_DATE_RE.test(trimmed)) {
    throw new Error(`Tham số '${fieldName}' không hợp lệ ('${value}'): yêu cầu định dạng YYYY-MM-DD.`)
  }
  const [yearStr, monthStr, dayStr] = trimmed.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Tham số '${fieldName}' không phải ngày dương lịch hợp lệ ('${value}').`)
  }
  return trimmed
}

export function createQueryMentionsTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_query_mentions',
    description:
      'Truy vấn và lọc linh hoạt các bài báo, bài đăng MXH về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) đã lưu trong kho dữ liệu Lắng nghe dư luận theo ngày đăng gốc (+07:00), kênh, sắc thái, mức khủng hoảng, chủ đề hoặc từ khóa. Dùng khi cần lọc sâu dữ liệu đã lưu; nếu người dùng hỏi "hôm nay có thông tin/tin tức gì mới về Sun Group", hãy ưu tiên gọi listening_quick_brief để quét tin mới nhất trước.',
    environment: 'independent',
    isConcurrencySafe: () => true,
    parameters: {
      dateFrom: { type: 'string', description: 'Ngày đăng gốc bắt đầu (YYYY-MM-DD, theo +07:00).' },
      dateTo: { type: 'string', description: 'Ngày đăng gốc kết thúc (YYYY-MM-DD, theo +07:00).' },
      channelType: { type: 'string', enum: ['press', 'social'], description: 'Lọc theo kênh báo chí hoặc mạng xã hội.' },
      sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'], description: 'Lọc theo sắc thái.' },
      minCrisisLevel: { type: 'integer', enum: [0, 1, 2, 3], description: 'Mức khủng hoảng tối thiểu (0–3).' },
      onlyRelevant: { type: 'boolean', description: 'Chỉ lấy bài đúng trọng tâm (is_relevant = 1).' },
      excludeOldRecycled: { type: 'boolean', description: 'Loại bỏ tin cũ đào lại (is_old_recycled = 0).' },
      topic: { type: 'string', description: 'Lọc theo nhóm chủ đề.' },
      search: {
        type: 'string',
        description:
          'Từ khóa tìm kiếm toàn văn trong kho dữ liệu Lắng nghe dư luận (vd: "Sun Group", "Sun World", "Sun PhuQuoc Airways", "APEC 2027").',
      },
      limit: { type: 'integer', description: 'Số bài tối đa trả về (mặc định 30, tối đa 200).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          stats: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              totalMatched: { type: 'integer', required: true },
              positive: { type: 'integer', required: true },
              neutral: { type: 'integer', required: true },
              negative: { type: 'integer', required: true },
              pending: { type: 'integer', required: true },
              maxCrisisLevel: { type: 'integer', required: true },
            },
          },
          items: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                title: { type: 'string', required: true },
                publisher: { type: 'string', required: true },
                publisherTier: { type: 'integer', required: true },
                channelType: { type: 'string', required: true },
                publishedDate: { type: 'string', required: true },
                url: { type: 'string', required: true },
                sentiment: { type: 'string', required: true },
                crisisLevel: { type: 'integer', required: true },
                topic: { type: 'string', required: true },
                summary: { type: 'string', required: true },
                readCount: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
                engagementTotal: { type: 'integer', required: true },
                metricSource: { type: 'string', required: true },
                isOldRecycled: { type: 'boolean', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const s = value.stats
        const lines: string[] = [
          `Tìm thấy ${s.totalMatched} bài khớp điều kiện (Tích cực: ${s.positive} | Trung lập: ${s.neutral} | Tiêu cực: ${s.negative} | Chờ phân tích: ${s.pending} | Mức khủng hoảng cao nhất: Cấp ${s.maxCrisisLevel}).`,
        ]
        for (const item of value.items.slice(0, 25)) {
          const metric = item.readCount !== null
            ? `Lượt đọc: ${item.readCount} (${item.metricSource})`
            : item.engagementTotal > 0
              ? `Tương tác MXH: ${item.engagementTotal} (${item.metricSource})`
              : `Hạng đầu báo: Tier ${item.publisherTier} (${item.metricSource})`
          lines.push(
            `- [${item.publishedDate}] [Cấp ${item.crisisLevel} | ${item.sentiment}] ${item.title} — ${item.publisher} (${metric})\n  ${item.summary || ''}\n  Link: ${item.url}`,
          )
        }
        return [{ type: 'text', text: formatIsoDatesInText(lines.join('\n')) }]
      },
      presentationMeta(args, value) {
        return {
          kind: 'query_mentions',
          filter: {
            dateFrom: args.dateFrom ?? null,
            dateTo: args.dateTo ?? null,
            search: args.search ?? null,
          },
          stats: value.stats,
          items: value.items.slice(0, 20).map(item => ({
            id: item.id,
            title: item.title,
            publisher: item.publisher,
            publisherTier: item.publisherTier,
            channelType: item.channelType,
            publishedDate: item.publishedDate,
            url: item.url,
            sentiment: item.sentiment,
            crisisLevel: item.crisisLevel,
            topic: item.topic,
            summary: item.summary,
            readCount: item.readCount,
            engagementTotal: item.engagementTotal,
            metricSource: item.metricSource,
          })),
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const dateFrom = args.dateFrom !== undefined ? assertValidIsoDate(args.dateFrom, 'dateFrom') : undefined
      const dateTo = args.dateTo !== undefined ? assertValidIsoDate(args.dateTo, 'dateTo') : undefined

      const queryFilter = {
        dateFrom,
        dateTo,
        channelType: args.channelType as ChannelType | undefined,
        sentiment: args.sentiment as Sentiment | undefined,
        minCrisisLevel: args.minCrisisLevel as CrisisLevel | undefined,
        onlyRelevant: args.onlyRelevant,
        excludeOldRecycled: args.excludeOldRecycled,
        topic: args.topic,
        search: args.search,
        limit: args.limit ?? 30,
      }
      const result = runtime.storage
        ? await runtime.storage.getEffectiveMentions(queryFilter)
        : runtime.repo.query(queryFilter)

      return {
        stats: result.stats,
        items: result.items.map(m => ({
          id: m.id,
          title: m.title,
          publisher: m.publisher,
          publisherTier: m.publisherTier,
          channelType: m.channelType,
          publishedDate: m.publishedDate,
          url: m.url,
          sentiment: m.sentiment ?? 'pending',
          crisisLevel: m.crisisLevel,
          topic: m.topic ?? '',
          summary: m.summary ?? m.content.slice(0, 200),
          readCount: m.readCount,
          engagementTotal: m.engagementTotal,
          metricSource: m.metricSource,
          isOldRecycled: m.isOldRecycled,
        })),
      }
    },
  })
}
