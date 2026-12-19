import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { enrichArticleContent } from '../pipeline/media.ts'
import type { ListeningRuntime } from '../runtime.ts'

export function createEnrichArticleTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_enrich_article',
    description: 'Tải toàn văn bài báo sạch (ưu tiên ctx.web.fetch, dự phòng HTTP fetch) hoặc lưu văn bản trích từ ảnh/video (media_text) cho các bài cần đọc sâu.',
    environment: 'independent',
    timeoutMs: 45_000,
    parameters: {
      mentionIds: {
        type: 'array',
        items: { type: 'string' },
        required: true,
        description: 'Danh sách ID bài viết trong kho dữ liệu Lắng nghe dư luận cần làm giàu nội dung (tối đa 10 bài/lượt).',
      },
      fetchFullText: {
        type: 'boolean',
        description: 'Tải toàn văn từ URL bài viết (mặc định true).',
      },
      mediaTextOverride: {
        type: 'string',
        description: 'Văn bản OCR/transcript thủ công nếu muốn lưu trực tiếp vào media_text (khi chỉ truyền 1 mentionId).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          enriched: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                title: { type: 'string', required: true },
                url: { type: 'string', required: true },
                via: { type: 'string', required: true },
                textLength: { type: 'integer', required: true },
                excerpt: { type: 'string', required: true },
              },
            },
          },
          errors: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render(_args, value) {
        const lines: string[] = [`Đã làm giàu nội dung cho ${value.enriched.length} bài.`]
        for (const item of value.enriched) {
          lines.push(`- [${item.id}] (${item.via}, ${item.textLength} ký tự) ${item.title}\n  ${item.excerpt}`)
        }
        if (value.errors.length > 0) {
          lines.push(`Lỗi: ${value.errors.join(' | ')}`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'enrich_article',
          enrichedCount: value.enriched.length,
          errorCount: value.errors.length,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const ids = args.mentionIds.slice(0, 10)
      const mentionRepo = runtime.mentionsAsync ?? runtime.repo
      const records = await mentionRepo.getByIds(ids)
      const byId = new Map(records.map(r => [r.id, r]))
      const fetchFullText = args.fetchFullText !== false

      const enriched: Array<{
        id: string
        title: string
        url: string
        via: string
        textLength: number
        excerpt: string
      }> = []
      const errors: string[] = []

      if (args.mediaTextOverride !== undefined && ids.length > 1) {
        errors.push('Cảnh báo: mediaTextOverride chỉ áp dụng khi truyền đúng 1 mentionId; đã bỏ qua mediaTextOverride và chuyển sang xử lý chuẩn.')
      }

      for (const id of ids) {
        exec.signal.throwIfAborted()
        const record = byId.get(id)
        if (!record) {
          errors.push(`Không tìm thấy bài viết ID ${id}.`)
          continue
        }

        if (args.mediaTextOverride && ids.length === 1) {
          const text = args.mediaTextOverride.trim()
          exec.signal.throwIfAborted()
          await mentionRepo.updateMediaText(id, text)
          enriched.push({
            id,
            title: record.title,
            url: record.url,
            via: 'manual_media_text',
            textLength: text.length,
            excerpt: text.slice(0, 400),
          })
          continue
        }

        if (!fetchFullText) {
          enriched.push({
            id,
            title: record.title,
            url: record.url,
            via: 'cached',
            textLength: (record.mediaText || record.content).length,
            excerpt: (record.mediaText || record.content).slice(0, 400),
          })
          continue
        }

        try {
          const result = await enrichArticleContent(runtime.ctx, record.url, exec.signal, runtime.fetchImpl)
          exec.signal.throwIfAborted()
          const cleanedText = result.text.trim()
          if (cleanedText.length < 40 || /^google\s+news$/i.test(cleanedText)) {
            errors.push(`${id}: Nội dung trích xuất quá ngắn hoặc không hợp lệ (${cleanedText.length} ký tự); giữ nguyên dữ liệu gốc.`)
            continue
          }
          await mentionRepo.updateMediaText(id, cleanedText, cleanedText)
          enriched.push({
            id,
            title: record.title,
            url: record.url,
            via: result.via,
            textLength: cleanedText.length,
            excerpt: cleanedText.slice(0, 600),
          })
        } catch (error) {
          if (exec.signal.aborted) throw error
          errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      return { enriched, errors }
    },
  })
}
