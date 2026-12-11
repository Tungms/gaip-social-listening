import { formatIsoDatesInText } from '../format-date.ts'
import { randomUUID } from 'node:crypto'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { toVietnamIso } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type {
  CaseDraft,
  CrisisPackOutput,
  MentionRecord,
  OpportunityBriefOutput,
  SocialCareChannel,
  SocialCareReplyOutput,
} from '../types.ts'

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function formatCrisisPackMarkdown(title: string, data: CrisisPackOutput): string {
  const lines: string[] = [
    `# Bộ tài liệu Ứng phó Khủng hoảng: ${title}`,
    '',
    '## 1. Tóm tắt bản chất sự vụ',
    data.incidentSummary,
    '',
    `**Cơ sở đánh giá mức độ nghiêm trọng:** ${data.severityJustification}`,
    '',
    '## 2. Thông cáo tạm thời (Holding Statement)',
    data.holdingStatement,
    '',
    '## 3. Bộ câu hỏi & trả lời (Q&A)',
  ]

  data.qna.forEach((item, idx) => {
    lines.push(`${idx + 1}. **${item.question}**`)
    lines.push(`   ${item.answer}`)
  })

  lines.push('', '## 4. Checklist hành động 0–24 giờ theo phòng ban')
  for (const item of data.checklist) {
    lines.push(`- [${item.done ? 'x' : ' '}] (${item.window}) **${item.department}**: ${item.action}`)
  }

  lines.push('', '## 5. Lưu ý cho Người phát ngôn')
  lines.push('**Nên nói:**')
  for (const s of data.spokespersonNotes.say) {
    lines.push(`- ${s}`)
  }
  lines.push('**Tránh nói:**')
  for (const a of data.spokespersonNotes.avoid) {
    lines.push(`- ${a}`)
  }

  return lines.join('\n')
}

function formatSocialCareMarkdown(
  channel: SocialCareChannel,
  data: SocialCareReplyOutput,
): string {
  const lines: string[] = [
    `# Phương án Phản hồi Social Care (Kênh: ${channel})`,
    '',
    '## Phân loại nguồn tin',
    `- **Nhãn:** ${data.sourceAssessment.tag} (độ tin cậy ${Math.round(data.sourceAssessment.confidence * 100)}%)`,
    `- **Lý do:** ${data.sourceAssessment.rationale}`,
    `- **Khuyến nghị xử lý:** ${data.sourceAssessment.recommendedHandling}`,
    '',
    '## 3 phương án phản hồi đề xuất',
  ]

  data.replies.forEach((reply, idx) => {
    lines.push(`### Phương án ${idx + 1}: ${reply.label} (\`${reply.style}\`)`)
    lines.push(reply.text, '')
  })

  return lines.join('\n').trim()
}

function formatOpportunityBriefMarkdown(title: string, data: OpportunityBriefOutput): string {
  const lines: string[] = [
    `# Gói Cơ hội Truyền thông & Brief Video: ${title}`,
    '',
    '## 1. Nháp bài đăng Facebook nối sóng',
    data.facebookPostDraft,
    '',
    '## 2. Góc khai thác bài PR mở rộng',
  ]

  data.prAngles.forEach((angle, idx) => {
    lines.push(`${idx + 1}. **${angle.headline}** (${angle.targetOutletTier})`)
    lines.push(`   ${angle.angle}`)
  })

  lines.push(
    '',
    '## 3. Brief Kịch bản Video ngắn',
    `- **Tiêu đề:** ${data.videoBrief.title}`,
    `- **Thời lượng dự kiến:** ${data.videoBrief.durationSec} giây`,
    `- **Hook 3 giây đầu:** ${data.videoBrief.hook3s}`,
    `- **Thông điệp chính:** ${data.videoBrief.keyMessage}`,
    `- **CTA:** ${data.videoBrief.cta}`,
    '',
    '**Dàn ý cảnh quay:**',
  )

  for (const scene of data.videoBrief.scenes) {
    lines.push(`- **${scene.beat}** | Hình ảnh: ${scene.visual} | Lời bình: ${scene.voiceover}`)
  }

  return lines.join('\n')
}

export function createGenerateActionTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_generate_action',
    description:
      'Gọi AI Action Engine theo 3 nhánh nghiệp vụ: crisis_pack (Nhánh A - Holding Statement, 5 Q&A, Checklist 0-24h), social_care_reply (Nhánh B - phân loại nguồn & 3 câu trả lời theo kênh), hoặc opportunity_brief (Nhánh C - bài Facebook, 2 góc PR, Brief Video ngắn). Hỗ trợ lưu thẳng bản nháp vào Hồ sơ sự vụ.',
    environment: 'independent',
    timeoutMs: 60_000,
    parameters: {
      kind: {
        type: 'string',
        enum: ['crisis_pack', 'social_care_reply', 'opportunity_brief'],
        required: true,
        description:
          'Nhánh hành động cần sinh: crisis_pack (Nhánh A), social_care_reply (Nhánh B), opportunity_brief (Nhánh C).',
      },
      title: {
        type: 'string',
        description: 'Tiêu đề sự vụ hoặc chủ đề cơ hội truyền thông.',
      },
      clusterId: {
        type: 'string',
        description: 'Mã cụm sự kiện để nạp các bài nguồn liên quan.',
      },
      mentionIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Danh sách ID bài viết nguồn dùng làm ngữ cảnh.',
      },
      channel: {
        type: 'string',
        enum: ['facebook', 'tiktok', 'youtube', 'press'],
        description: 'Kênh phản hồi mục tiêu (dùng cho social_care_reply, mặc định facebook).',
      },
      customContext: {
        type: 'string',
        description: 'Ngữ cảnh bổ sung, định hướng giọng thương hiệu hoặc trọng tâm khai thác.',
      },
      saveToCaseId: {
        type: 'string',
        description: 'Nếu cung cấp, lưu ngay bản nháp CaseDraft vào Hồ sơ sự vụ có mã tương ứng.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: {
            type: 'string',
            enum: ['crisis_pack', 'social_care_reply', 'opportunity_brief'],
            required: true,
          },
          draftId: { type: 'string', required: true },
          model: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
          savedToCaseId: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
          renderedMarkdown: { type: 'string', required: true },
          data: { type: 'json', required: true },
        },
      },
      render(_args, value) {
        const footer = value.savedToCaseId
          ? `\n\n---\nĐã lưu bản nháp \`${value.draftId}\` vào Hồ sơ sự vụ \`${value.savedToCaseId}\`.`
          : ''
        return [{ type: 'text', text: formatIsoDatesInText(`${value.renderedMarkdown}${footer}`) }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'generate_action',
          actionKind: value.kind,
          draftId: value.draftId,
          savedToCaseId: value.savedToCaseId,
          model: value.model,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const engine = runtime.actionEngine
      if (!engine) {
        throw new Error(
          'Động cơ AI Action Engine chưa được khởi tạo. Vui lòng kiểm tra cấu hình plugin.',
        )
      }

      const saveToCaseId = args.saveToCaseId?.trim() || undefined
      let targetCase = undefined as Awaited<
        ReturnType<NonNullable<ListeningRuntime['workflow']>['getCase']>
      >
      if (saveToCaseId) {
        if (!runtime.workflow) {
          throw new Error(
            'Không thể lưu bản nháp vì kho Hồ sơ sự vụ (workflow) chưa được khởi tạo.',
          )
        }
        targetCase = await runtime.workflow.getCase(saveToCaseId)
        if (!targetCase) {
          throw new Error(`Không tìm thấy Hồ sơ sự vụ để lưu bản nháp: ${saveToCaseId}`)
        }
      }

      // Resolve source mentions from mentionIds, clusterId, or targetCase
      const mentionMap = new Map<string, MentionRecord>()
      const explicitIds = dedupeStrings([
        ...(args.mentionIds ?? []),
        ...(targetCase && (!args.mentionIds || args.mentionIds.length === 0)
          ? targetCase.mentionIds
          : []),
      ])
      if (explicitIds.length > 0) {
        for (const m of runtime.repo.getByIds(explicitIds)) {
          mentionMap.set(m.id, m)
        }
      }

      const clusterId = args.clusterId?.trim() || targetCase?.clusterId
      if (clusterId && mentionMap.size === 0) {
        const queried = runtime.repo.query({ limit: 500 })
        for (const m of queried.items) {
          if (m.eventClusterId === clusterId) {
            mentionMap.set(m.id, m)
          }
        }
      }

      const mentions = [...mentionMap.values()]
      const resolvedTitle =
        args.title?.trim() ||
        targetCase?.title ||
        mentions[0]?.title ||
        'Sự vụ truyền thông Phú Quốc & APEC'

      const nowIso = toVietnamIso(new Date()).iso
      const draftId = `draft-${randomUUID().slice(0, 8)}`
      const modelLabel = engine.getCurrentModelLabel() ?? null

      let draft: CaseDraft
      let renderedMarkdown: string

      if (args.kind === 'crisis_pack') {
        const pack = await engine.generateCrisisPack({
          incidentTitle: resolvedTitle,
          mentions,
          caseContext: args.customContext,
          signal: exec.signal,
        })
        draft = {
          id: draftId,
          kind: 'crisis_pack',
          createdAt: nowIso,
          ...(modelLabel ? { model: modelLabel } : {}),
          data: pack,
        }
        renderedMarkdown = formatCrisisPackMarkdown(resolvedTitle, pack)
      } else if (args.kind === 'social_care_reply') {
        const primaryMention = mentions[0]
        if (!primaryMention) {
          throw new Error(
            'Cần cung cấp ít nhất 1 bài viết nguồn (mentionIds, clusterId hoặc saveToCaseId có bài gắn kèm) để soạn phản hồi Social Care.',
          )
        }
        const channel = (args.channel ?? 'facebook') as SocialCareChannel
        const replyData = await engine.generateSocialCareReply({
          mention: primaryMention,
          channel,
          brandTone: args.customContext,
          signal: exec.signal,
        })
        draft = {
          id: draftId,
          kind: 'social_care_reply',
          channel,
          createdAt: nowIso,
          ...(modelLabel ? { model: modelLabel } : {}),
          data: replyData,
        }
        renderedMarkdown = formatSocialCareMarkdown(channel, replyData)
      } else {
        const brief = await engine.generateOpportunityBrief({
          title: resolvedTitle,
          mentions,
          focusTopic: args.customContext,
          signal: exec.signal,
        })
        draft = {
          id: draftId,
          kind: 'opportunity_brief',
          createdAt: nowIso,
          ...(modelLabel ? { model: modelLabel } : {}),
          data: brief,
        }
        renderedMarkdown = formatOpportunityBriefMarkdown(resolvedTitle, brief)
      }

      exec.signal.throwIfAborted()

      if (targetCase && runtime.workflow) {
        await runtime.workflow.upsertCase({
          ...targetCase,
          drafts: [...targetCase.drafts, draft],
          updatedAt: nowIso,
        })
      }

      return {
        kind: args.kind,
        draftId,
        model: modelLabel,
        savedToCaseId: targetCase ? targetCase.id : null,
        renderedMarkdown,
        data: JSON.parse(JSON.stringify(draft.data)),
      }
    },
  })
}
