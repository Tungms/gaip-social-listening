import { formatIsoDatesInText } from '../format-date.ts'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  assignEventClusters,
  computeClusterWindowStartIso,
  normalizeMention,
} from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type { MentionSource } from '../types.ts'

const ALL_SOURCES: readonly MentionSource[] = ['rss_news', 'apify', 'smcc', 'socialheat']

function isMentionSource(value: string): value is MentionSource {
  return (ALL_SOURCES as readonly string[]).includes(value)
}

export function createFetchMentionsTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_fetch_mentions',
    description: 'Thu thập tin bài mới từ báo chí VN (RSS/Google News) và các nguồn MXH đã bật (Apify/SMCC/SocialHeat), chuẩn hóa ngày đăng gốc (+07:00), khử trùng URL, gom cụm sự kiện 48h và lưu vào SQLite.',
    environment: 'independent',
    timeoutMs: 60_000,
    parameters: {
      watchlistId: {
        type: 'string',
        description: 'Mã watchlist cần kéo tin (vd: "phu-quoc", "apec-phu-quoc"). Nếu bỏ trống và không truyền keywords, kéo toàn bộ watchlist đang bật.',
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

      const sinceHours = Math.max(1, Math.min(720, args.sinceHours ?? 48))
      const limit = Math.max(1, Math.min(200, args.limit ?? 50))

      let keywords: string[] = args.keywords
        ? args.keywords.map(k => k.trim()).filter(Boolean)
        : []
      let excludeKeywords: string[] = []
      let targetSources: MentionSource[] = []

      if (args.watchlistId !== undefined) {
        const watchlistId = args.watchlistId.trim()
        const wl = runtime.watchlists.getWatchlist(watchlistId)
        if (!wl) {
          throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`)
        }
        if (keywords.length === 0) keywords = [...wl.keywords]
        excludeKeywords = [...wl.excludeKeywords]
        targetSources = [...wl.sources]
      } else if (keywords.length === 0) {
        const enabled = runtime.watchlists.listWatchlists().filter(w => w.enabled)
        const kwSet = new Set<string>()
        const exSet = new Set<string>()
        const srcSet = new Set<MentionSource>()
        for (const wl of enabled) {
          for (const k of wl.keywords) kwSet.add(k)
          for (const e of wl.excludeKeywords) exSet.add(e)
          for (const s of wl.sources) srcSet.add(s)
        }
        keywords = [...kwSet]
        excludeKeywords = [...exSet]
        targetSources = [...srcSet]
      }

      if (keywords.length === 0) {
        return {
          inserted: 0,
          updated: 0,
          deduplicated: 0,
          sourcesRun: [],
          warnings: ['Không có từ khóa hoặc watchlist nào đang bật; bỏ qua thu thập để tránh kéo tin rác.'],
          pendingMentions: [],
        }
      }

      if (args.sources && args.sources.length > 0) {
        targetSources = args.sources.filter(isMentionSource)
      }
      if (targetSources.length === 0) {
        targetSources = [...runtime.config.enabledSources]
      }

      const warnings: string[] = []
      const sourcesRun: MentionSource[] = []
      const rawItems = []

      for (const source of targetSources) {
        exec.signal.throwIfAborted()
        const adapter = runtime.adapters[source]
        if (!adapter) continue
        sourcesRun.push(source)
        try {
          const result = await adapter.fetch({
            keywords,
            excludeKeywords,
            sinceHours,
            limit,
            signal: exec.signal,
          })
          if (result.warning) warnings.push(result.warning)
          rawItems.push(...result.items)
        } catch (error) {
          if (exec.signal.aborted) throw error
          warnings.push(`Nguồn ${source} gặp lỗi: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      exec.signal.throwIfAborted()

      const now = new Date()
      const normalized = rawItems.map(raw => normalizeMention(raw, now))
      const windowStartIso = computeClusterWindowStartIso(normalized, now)
      const recentCandidates = runtime.repo.findRecentForClustering(windowStartIso, 300)
      assignEventClusters(normalized, recentCandidates)

      exec.signal.throwIfAborted()
      const summary = runtime.repo.upsertMany(normalized)
      const pendingRecords = runtime.repo.getByIds(summary.pendingIds.slice(0, 30))

      return {
        inserted: summary.inserted,
        updated: summary.updated,
        deduplicated: summary.deduplicated,
        sourcesRun,
        warnings,
        pendingMentions: pendingRecords.map(m => ({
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
