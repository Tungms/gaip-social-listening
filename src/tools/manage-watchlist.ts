import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ListeningRuntime } from '../runtime.ts'
import type { MentionSource, WatchlistRecord } from '../types.ts'

function normalizeStringList(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of items) {
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

export function createManageWatchlistTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_manage_watchlist',
    description: 'Xem, thêm mới, cập nhật hoặc xóa các bộ từ khóa theo dõi (watchlist như "sun-group", "phu-quoc", "apec-phu-quoc") và ngưỡng cảnh báo khủng hoảng trong kho dữ liệu Lắng nghe dư luận.',
    environment: 'independent',
    parameters: {
      action: {
        type: 'string',
        enum: ['list', 'upsert', 'delete'],
        required: true,
        description: 'Thao tác: list (xem danh sách), upsert (thêm/sửa), delete (xóa theo id).',
      },
      watchlistId: {
        type: 'string',
        description: 'Mã watchlist cần xóa (khi action = delete).',
      },
      watchlist: {
        type: 'object',
        additionalProperties: false,
        description: 'Thông tin watchlist khi action = upsert.',
        properties: {
          id: { type: 'string', required: true },
          name: { type: 'string', required: true },
          keywords: { type: 'array', items: { type: 'string' }, required: true },
          excludeKeywords: { type: 'array', items: { type: 'string' } },
          sources: {
            type: 'array',
            items: { type: 'string', enum: ['rss_news', 'apify', 'smcc', 'socialheat'] },
          },
          enabled: { type: 'boolean' },
          crisisNegativeRatio: { type: 'number' },
          crisisSpikeMultiplier: { type: 'number' },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          changedId: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
          watchlists: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                name: { type: 'string', required: true },
                keywords: { type: 'array', items: { type: 'string' }, required: true },
                excludeKeywords: { type: 'array', items: { type: 'string' }, required: true },
                sources: { type: 'array', items: { type: 'string' }, required: true },
                enabled: { type: 'boolean', required: true },
                crisisNegativeRatio: { type: 'number', required: true },
                crisisSpikeMultiplier: { type: 'number', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const lines = [`Danh sách watchlist hiện hành (${value.watchlists.length} mục):`]
        for (const wl of value.watchlists) {
          const state = wl.enabled ? 'BẬT' : 'TẮT'
          lines.push(
            `- [${wl.id}] (${state}) ${wl.name}\n  Từ khóa: ${wl.keywords.join(', ')}\n  Loại trừ: ${wl.excludeKeywords.join(', ') || '(không)'}\n  Nguồn: ${wl.sources.join(', ')} | Ngưỡng tiêu cực: ${Math.round(wl.crisisNegativeRatio * 100)}% | Đột biến: ${wl.crisisSpikeMultiplier}x`,
          )
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'manage_watchlist',
          action: value.action,
          count: value.watchlists.length,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      let changedId: string | null = null

      if (args.action === 'upsert') {
        if (!args.watchlist) {
          throw new Error('Cần truyền đối tượng watchlist khi action = upsert.')
        }
        const id = args.watchlist.id.trim()
        if (!id) {
          throw new Error('Mã watchlist (id) không được rỗng.')
        }
        const name = args.watchlist.name.trim()
        if (!name) {
          throw new Error('Tên watchlist (name) không được rỗng.')
        }
        const keywords = normalizeStringList(args.watchlist.keywords)
        if (keywords.length === 0) {
          throw new Error('Danh sách từ khóa không được rỗng.')
        }

        const existing = runtime.watchlists.getWatchlist(id)
        const excludeKeywords = args.watchlist.excludeKeywords !== undefined
          ? normalizeStringList(args.watchlist.excludeKeywords)
          : (existing?.excludeKeywords ? [...existing.excludeKeywords] : [])
        const rawSources = (args.watchlist.sources ?? existing?.sources ?? runtime.config.enabledSources) as MentionSource[]
        const sources = [...new Set(rawSources)]

        const record: WatchlistRecord = {
          id,
          name,
          keywords,
          excludeKeywords,
          sources,
          enabled: args.watchlist.enabled ?? existing?.enabled ?? true,
          crisisNegativeRatio: args.watchlist.crisisNegativeRatio ?? existing?.crisisNegativeRatio ?? runtime.config.crisisNegativeThreshold,
          crisisSpikeMultiplier: args.watchlist.crisisSpikeMultiplier ?? existing?.crisisSpikeMultiplier ?? runtime.config.crisisSpikeMultiplier,
        }
        exec.signal.throwIfAborted()
        await runtime.watchlists.upsertWatchlist(record)
        changedId = record.id
      } else if (args.action === 'delete') {
        const id = args.watchlistId?.trim()
        if (!id) {
          throw new Error('Cần truyền watchlistId khi action = delete.')
        }
        exec.signal.throwIfAborted()
        const removed = await runtime.watchlists.deleteWatchlist(id)
        changedId = removed ? id : null
      }

      return {
        action: args.action,
        changedId,
        watchlists: runtime.watchlists.listWatchlists(),
      }
    },
  })
}
