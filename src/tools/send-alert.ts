import { formatIsoDatesInText } from '../format-date.ts'
import { createHash, randomUUID } from 'node:crypto'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { toVietnamIso } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type { AlertChannel, AlertHistoryRecord, CrisisLevel } from '../types.ts'

const WEBHOOK_TIMEOUT_MS = 10_000
const TEAMS_WORKFLOW_URL_RE = /logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform/i

export function buildAlertDedupKey(clusterId: string, level: CrisisLevel, dateStr: string): string {
  return createHash('sha256').update(`${clusterId}:${level}:${dateStr}`).digest('hex').slice(0, 16)
}

function isWebhookDeliveredChannel(channel: AlertChannel): boolean {
  return channel === 'webhook' || channel === 'in_app+webhook'
}

function findBlockingAlert(
  alerts: readonly AlertHistoryRecord[],
  clusterId: string,
  level: CrisisLevel,
  dateStr: string,
  requireWebhookDelivery: boolean,
): AlertHistoryRecord | undefined {
  for (const alert of alerts) {
    if (alert.clusterId !== clusterId) continue
    if (!alert.sentAt.startsWith(dateStr)) continue
    if (alert.level < level) continue
    if (requireWebhookDelivery && !isWebhookDeliveredChannel(alert.channel)) continue
    return alert
  }
  return undefined
}

function buildWebhookPayload(
  webhookUrl: string,
  data: {
    formattedText: string
    headline: string
    level: CrisisLevel
    clusterId: string
    alertId: string
    summary: string
    recommendedAction: string | null
    sentAt: string
    mentions: Array<{
      id: string
      title: string
      publisher: string
      publishedDate: string
      url: string
    }>
  },
): Record<string, unknown> {
  const basePayload: Record<string, unknown> = {
    text: data.formattedText,
    title: data.headline,
    level: data.level,
    clusterId: data.clusterId,
    alertId: data.alertId,
    summary: data.summary,
    recommendedAction: data.recommendedAction,
    sentAt: data.sentAt,
    mentions: data.mentions,
  }

  if (TEAMS_WORKFLOW_URL_RE.test(webhookUrl)) {
    return {
      ...basePayload,
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: data.headline, wrap: true },
              { type: 'TextBlock', text: data.formattedText, wrap: true },
            ],
          },
        },
      ],
    }
  }

  return basePayload
}

export function createSendAlertTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_send_alert',
    description: 'Ghi nhận cảnh báo khủng hoảng truyền thông trong GenAI Platform và tùy chọn gửi ra Webhook (Slack/Teams/Zalo/nội bộ qua CRISIS_WEBHOOK_URL), có chống gửi trùng theo alert_history và hỗ trợ dryRun.',
    environment: 'independent',
    timeoutMs: 20_000,
    parameters: {
      level: {
        type: 'integer',
        enum: [1, 2, 3],
        required: true,
        description: 'Mức độ cảnh báo: 1 (Lưu ý), 2 (Cảnh báo sớm), 3 (Khủng hoảng khẩn cấp).',
      },
      title: {
        type: 'string',
        required: true,
        description: 'Tiêu đề ngắn gọn của cảnh báo.',
      },
      summary: {
        type: 'string',
        required: true,
        description: 'Tóm tắt diễn biến sự vụ (2–4 câu).',
      },
      mentionIds: {
        type: 'array',
        items: { type: 'string' },
        required: true,
        description: 'Danh sách ID bài viết liên quan trong kho dữ liệu Lắng nghe dư luận.',
      },
      clusterId: {
        type: 'string',
        description: 'Mã cụm sự kiện để chống gửi trùng. Mặc định suy ra từ bài viết đầu tiên hoặc tiêu đề.',
      },
      recommendedAction: {
        type: 'string',
        description: 'Đề xuất hành động hoặc thông điệp phản hồi nhanh cho đội Marcom.',
      },
      dryRun: {
        type: 'boolean',
        description: 'Nếu true, chỉ xem trước nội dung cảnh báo mà không ghi log hay gọi webhook.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          alertId: { type: 'string', required: true },
          status: { type: 'string', enum: ['sent', 'duplicate_suppressed', 'dry_run'], required: true },
          channel: { type: 'string', required: true },
          webhookDelivered: { type: 'boolean', required: true },
          dedupKey: { type: 'string', required: true },
          message: { type: 'string', required: true },
        },
      },
      render(_args, value) {
        return [{
          type: 'text',
          text: `[${value.status}] Cảnh báo ${value.alertId} (kênh: ${value.channel}, webhook: ${value.webhookDelivered ? 'đã gửi' : 'chưa gửi'}): ${value.message}`,
        }]
      },
      presentationMeta(args, value) {
        return {
          kind: 'send_alert',
          alertId: value.alertId,
          status: value.status,
          level: args.level,
          title: args.title,
          channel: value.channel,
          webhookDelivered: value.webhookDelivered,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const title = args.title.trim()
      const summary = args.summary.trim()
      if (title.length === 0) {
        throw new Error('Tiêu đề cảnh báo (title) không được rỗng.')
      }
      if (summary.length === 0) {
        throw new Error('Tóm tắt cảnh báo (summary) không được rỗng.')
      }

      const now = new Date()
      const vn = toVietnamIso(now)
      const mentionRepo = runtime.mentionsAsync ?? runtime.repo
      const mentions = await mentionRepo.getByIds(args.mentionIds)
      const clusterId =
        args.clusterId?.trim() ||
        mentions[0]?.eventClusterId ||
        createHash('sha256').update(title.toLowerCase()).digest('hex').slice(0, 10)
      const level = args.level as CrisisLevel
      const dedupKey = buildAlertDedupKey(clusterId, level, vn.date)

      const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv))
      exec.signal.throwIfAborted()

      if (!args.dryRun) {
        const existing = findBlockingAlert(
          runtime.watchlists.listAlerts(),
          clusterId,
          level,
          vn.date,
          Boolean(webhookUrl),
        )
        if (existing) {
          const reason = existing.level > level
            ? `Sự vụ (${clusterId}) đã được cảnh báo ở mức cao hơn (Cấp ${existing.level}) lúc ${formatIsoDatesInText(existing.sentAt)}; đã chặn gửi hạ cấp (Cấp ${level}).`
            : `Sự vụ (${clusterId}) mức Cấp ${level} đã được cảnh báo lúc ${formatIsoDatesInText(existing.sentAt)}; đã chặn gửi trùng.`
          return {
            alertId: existing.alertId,
            status: 'duplicate_suppressed' as const,
            channel: existing.channel,
            webhookDelivered: false,
            dedupKey,
            message: reason,
          }
        }
      }

      const levelLabel = level === 3 ? 'KHẨN CẤP (CẤP 3)' : level === 2 ? 'CẢNH BÁO SỚM (CẤP 2)' : 'LƯU Ý (CẤP 1)'
      const headline = `[${levelLabel}] ${title}`
      const topLinks = mentions.slice(0, 5).map(m => `- ${m.title} (${m.publisher}): ${m.url}`).join('\n')
      const formattedText = formatIsoDatesInText([
        headline,
        `Thời gian: ${vn.iso}`,
        `Tóm tắt: ${summary}`,
        args.recommendedAction ? `Đề xuất xử lý: ${args.recommendedAction}` : '',
        topLinks ? `Nguồn tiêu biểu:\n${topLinks}` : '',
      ].filter(Boolean).join('\n'))

      const alertId = `alt-${randomUUID().slice(0, 8)}`

      if (args.dryRun) {
        return {
          alertId,
          status: 'dry_run' as const,
          channel: webhookUrl ? 'in_app+webhook' : 'in_app',
          webhookDelivered: false,
          dedupKey,
          message: `Chế độ xem trước (dryRun). Nội dung sẽ gửi:\n${formattedText}`,
        }
      }

      let webhookDelivered = false
      let webhookWarning = ''
      if (webhookUrl) {
        const timeoutController = new AbortController()
        const timer = setTimeout(() => timeoutController.abort(), WEBHOOK_TIMEOUT_MS)
        const combinedSignal = AbortSignal.any([exec.signal, timeoutController.signal])
        try {
          const payload = buildWebhookPayload(webhookUrl, {
            formattedText,
            headline,
            level,
            clusterId,
            alertId,
            summary,
            recommendedAction: args.recommendedAction ?? null,
            sentAt: vn.iso,
            mentions: mentions.slice(0, 5).map(m => ({
              id: m.id,
              title: m.title,
              publisher: m.publisher,
              publishedDate: m.publishedDate,
              url: m.url,
            })),
          })
          const res = await runtime.fetchImpl(webhookUrl, {
            method: 'POST',
            signal: combinedSignal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          if (res.ok) {
            webhookDelivered = true
          } else {
            webhookWarning = ` Webhook trả về HTTP ${res.status}.`
          }
        } catch (error) {
          if (exec.signal.aborted) throw error
          if (timeoutController.signal.aborted) {
            webhookWarning = ` Gửi webhook quá thời gian chờ (${WEBHOOK_TIMEOUT_MS / 1000}s).`
          } else {
            webhookWarning = ` Gửi webhook thất bại: ${error instanceof Error ? error.message : String(error)}.`
          }
        } finally {
          clearTimeout(timer)
        }
      }

      exec.signal.throwIfAborted()

      const channel: AlertChannel = webhookDelivered ? 'in_app+webhook' : 'in_app'
      const record: AlertHistoryRecord = {
        alertId,
        clusterId,
        level,
        title,
        summary,
        sentAt: vn.iso,
        channel,
        dedupKey,
        mentionIds: args.mentionIds,
      }
      await runtime.watchlists.recordAlert(record)

      return {
        alertId,
        status: 'sent' as const,
        channel,
        webhookDelivered,
        dedupKey,
        message: webhookDelivered
          ? `Đã ghi nhận cảnh báo trong GenAI Platform và gửi webhook thành công.`
          : `Đã ghi nhận cảnh báo trong GenAI Platform.${webhookUrl ? webhookWarning : ' (Chưa cấu hình CRISIS_WEBHOOK_URL.)'}`,
      }
    },
  })
}
