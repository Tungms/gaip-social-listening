import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ListeningRuntime } from '../runtime.ts'
import type { CrisisLevel, Sentiment } from '../types.ts'

export function createSaveAnalysisTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_save_analysis',
    description: 'Lưu kết quả lọc ngữ nghĩa và chấm điểm khủng hoảng của AI (isRelevant, isOldRecycled, sentiment, crisisLevel, topic, summary) ngược vào kho dữ liệu Lắng nghe dư luận.',
    environment: 'independent',
    parameters: {
      items: {
        type: 'array',
        required: true,
        description: 'Danh sách kết quả phân tích cho từng bài viết.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string', required: true },
            isRelevant: { type: 'boolean', required: true },
            isOldRecycled: { type: 'boolean', required: true },
            sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'], required: true },
            crisisLevel: { type: 'integer', enum: [0, 1, 2, 3], required: true },
            topic: { type: 'string', required: true },
            eventClusterId: { type: 'string' },
            summary: { type: 'string', required: true },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          updated: { type: 'integer', required: true },
          highCrisisIds: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render(_args, value) {
        const parts = [`Đã lưu kết quả phân tích ngữ nghĩa cho ${value.updated} bài viết.`]
        if (value.highCrisisIds.length > 0) {
          parts.push(`⚠️ Phát hiện ${value.highCrisisIds.length} bài có mức khủng hoảng Cấp 2–3: ${value.highCrisisIds.join(', ')}. Cân nhắc gọi listening_send_alert.`)
        }
        return [{ type: 'text', text: parts.join('\n') }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'save_analysis',
          updated: value.updated,
          highCrisisIds: value.highCrisisIds,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const normalized = args.items.map(item => ({
        id: item.id,
        isRelevant: item.isRelevant,
        isOldRecycled: item.isOldRecycled,
        sentiment: item.sentiment as Sentiment,
        crisisLevel: item.crisisLevel as CrisisLevel,
        topic: item.topic.trim() || 'chưa phân loại',
        eventClusterId: item.eventClusterId,
        summary: item.summary.trim(),
      }))
      exec.signal.throwIfAborted()
      const mentionRepo = runtime.mentionsAsync ?? runtime.repo
      return await mentionRepo.saveAnalysis(normalized)
    },
  })
}
