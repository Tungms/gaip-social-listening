import { formatIsoDatesInText } from '../format-date.ts'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { runMentionFetchPipeline } from '../pipeline/fetch-pipeline.ts'
import type { ListeningRuntime } from '../runtime.ts'

export function createFetchMentionsTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_fetch_mentions',
    description:
      'Thu thập tin bài mới về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) từ báo chí VN (RSS/Google News) và các nguồn MXH đã bật (Apify/SMCC/SocialHeat), chuẩn hóa ngày đăng gốc (+07:00), khử trùng URL, gom cụm sự kiện 48h và lưu vào kho dữ liệu Lắng nghe dư luận. Dùng khi cần quy trình thu thập + lọc ngữ nghĩa nhiều bước; với câu hỏi nhanh "hôm nay có thông tin/tin tức gì mới về Sun Group", ưu tiên gọi listening_quick_brief.',
    environment: 'independent',
    timeoutMs: 60_000,
    parameters: {
      watchlistId: {
        type: 'string',
        description:
          'Mã watchlist cần kéo tin (vd: "sun-group", "phu-quoc", "apec-phu-quoc"). Nếu bỏ trống và không truyền keywords, kéo toàn bộ watchlist đang bật.',
      },
      keywords: {
        type: 'array',
        items: { type: 'string' },
        description: 'Danh sách từ khóa tìm kiếm tùy chọn (ghi đè watchlist nếu truyền).',
      },
      sources: {
        type: 'array',
        items: { type: 'string', enum: ['rss_news', 'apify', 'smcc', 'socialheat'] },
        description: 'Danh sách nguồn dữ liệu cần gọi. Mặc định theo cấu hình watchlist hoặc plugin.',
      },
      sinceHours: {
        type: 'integer',
        description: 'Chỉ lấy bài đăng trong N giờ gần nhất (mặc định 48, tối đa 720).',
      },
      limit: {
        type: 'integer',
        description: 'Số lượng bài tối đa mỗi nguồn (mặc định 50, tối đa 200).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          inserted: { type: 'integer', required: true },
          updated: { type: 'integer', required: true },
          deduplicated: { type: 'integer', required: true },
          sourcesRun: { type: 'array', items: { type: 'string' }, required: true },
          warnings: { type: 'array', items: { type: 'string' }, required: true },
          pendingMentions: {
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
                dateUncertain: { type: 'boolean', required: true },
                url: { type: 'string', required: true },
                excerpt: { type: 'string', required: true },
                eventClusterId: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const lines: string[] = [
          `Đã thu thập xong từ [${value.sourcesRun.join(', ')}]: ${value.inserted} bài mới, ${value.updated} bài cập nhật chỉ số, ${value.deduplicated} bài trùng đã bỏ qua.`,
        ]
        if (value.warnings.length > 0) {
          lines.push(`Lưu ý nguồn: ${value.warnings.join(' | ')}`)
        }
        if (value.pendingMentions.length > 0) {
          lines.push(`\nCó ${value.pendingMentions.length} bài chờ lọc ngữ nghĩa (analysis_status = pending):`)
          for (const item of value.pendingMentions.slice(0, 20)) {
            const uncertain = item.dateUncertain ? ' [ngày đăng chưa chắc chắn]' : ''
            lines.push(`- [${item.id}] (${item.publishedDate}${uncertain} | ${item.publisher} T${item.publisherTier}) ${item.title}\n  Link: ${item.url}\n  Trích: ${item.excerpt}`)
          }
        } else {
          lines.push('Không có bài mới nào đang chờ phân tích.')
        }
        return [{ type: 'text', text: formatIsoDatesInText(lines.join('\n')) }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'fetch_mentions',
          inserted: value.inserted,
          updated: value.updated,
          deduplicated: value.deduplicated,
          pendingCount: value.pendingMentions.length,
          sourcesRun: value.sourcesRun,
          warnings: value.warnings,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const result = await runMentionFetchPipeline(runtime, {
        watchlistId: args.watchlistId,
        keywords: args.keywords,
        sources: args.sources,
        sinceHours: args.sinceHours,
        limit: args.limit,
        signal: exec.signal,
      })

      exec.signal.throwIfAborted()
      const mentionRepo = runtime.mentionsAsync ?? runtime.repo
      const pendingRecords = await mentionRepo.getByIds(result.pendingIds.slice(0, 30))

      return {
        inserted: result.inserted,
        updated: result.updated,
        deduplicated: result.deduplicated,
        sourcesRun: result.sourcesRun,
        warnings: result.warnings,
        pendingMentions: pendingRecords.map((m) => ({
          id: m.id,
          title: m.title,
          publisher: m.publisher,
          publisherTier: m.publisherTier,
          channelType: m.channelType,
          publishedDate: m.publishedDate,
          dateUncertain: m.dateUncertain,
          url: m.url,
          excerpt: (m.content || m.mediaText).slice(0, 260),
          eventClusterId: m.eventClusterId ?? m.id,
        })),
      }
    },
  })
}
