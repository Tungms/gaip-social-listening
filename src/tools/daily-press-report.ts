import { formatIsoDatesInText } from '../format-date.ts'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { toVietnamIso } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'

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

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function formatClusterHeadline(title: string, publisher: string, tier: number): string {
  const cleanTitle = title.trim()
  const cleanPublisher = publisher.trim()
  if (!cleanPublisher) return `${cleanTitle} (Tier ${tier})`
  const escapedPub = cleanPublisher.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const trailingPublisherRe = new RegExp(`(?:[-–—|]\\s*)?${escapedPub}$`, 'i')
  if (trailingPublisherRe.test(cleanTitle)) {
    return `${cleanTitle} (Tier ${tier})`
  }
  return `${cleanTitle} — ${cleanPublisher} (Tier ${tier})`
}

function formatMetricSummary(
  readCountTotal: number | null,
  engagementTotal: number,
  tier1: number,
  tier2: number,
  tier3: number,
  metricSources: readonly string[],
): string {
  const sourceLabel = metricSources.length > 0 ? metricSources.join(', ') : 'unavailable'
  const tierPart = `Tier 1: ${tier1}, Tier 2: ${tier2}, Tier 3: ${tier3}`
  if (readCountTotal !== null) {
    return `Lượt đọc: ${readCountTotal.toLocaleString('vi-VN')} | Tương tác MXH: ${engagementTotal.toLocaleString('vi-VN')} | ${tierPart} [nguồn: ${sourceLabel}]`
  }
  return `Tương tác MXH: ${engagementTotal.toLocaleString('vi-VN')} | ${tierPart} (báo chí không công khai lượt đọc — nguồn: ${sourceLabel})`
}

export function createDailyPressReportTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_daily_press_report',
    description:
      'Tổng hợp Báo cáo báo chí lãnh đạo (điểm báo hôm nay, theo ngày, theo tuần) về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) từ kho dữ liệu Lắng nghe dư luận, gom theo ngày đăng gốc (published_date, +07:00) trên tập bài đúng chủ đề và không phải tin cũ đào lại (is_relevant = 1 AND is_old_recycled = 0). Hiển thị minh bạch nguồn chỉ số lượt đọc/tương tác và phân bổ hạng đầu báo Tier 1/2/3. Dùng cho yêu cầu điểm báo có bảng số liệu; với câu hỏi nhanh ad-hoc, dùng listening_quick_brief.',
    environment: 'independent',
    isConcurrencySafe: () => true,
    parameters: {
      dateFrom: {
        type: 'string',
        description: 'Ngày bắt đầu (YYYY-MM-DD, múi giờ +07:00). Mặc định 7 ngày trước.',
      },
      dateTo: {
        type: 'string',
        description: 'Ngày kết thúc (YYYY-MM-DD, múi giờ +07:00). Mặc định hôm nay.',
      },
      watchlistId: {
        type: 'string',
        description:
          'Lọc theo bộ từ khóa của 1 watchlist cụ thể (vd: "sun-group", "phu-quoc", "apec-phu-quoc").',
      },
      includeUnanalyzed: {
        type: 'boolean',
        description: 'Nếu true, bao gồm cả bài đang chờ AI phân tích (analysis_status = pending) để xem nhanh trước khi lọc ngữ nghĩa.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          dateFrom: { type: 'string', required: true },
          dateTo: { type: 'string', required: true },
          includeUnanalyzed: { type: 'boolean', required: true },
          totals: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              totalArticles: { type: 'integer', required: true },
              pressArticles: { type: 'integer', required: true },
              socialMentions: { type: 'integer', required: true },
              positive: { type: 'integer', required: true },
              neutral: { type: 'integer', required: true },
              negative: { type: 'integer', required: true },
              readCountTotal: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
              engagementTotal: { type: 'integer', required: true },
              tier1Count: { type: 'integer', required: true },
              tier2Count: { type: 'integer', required: true },
              tier3Count: { type: 'integer', required: true },
              metricSources: { type: 'array', items: { type: 'string' }, required: true },
              dateUncertainExcluded: { type: 'integer' },
            },
          },
          byDate: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                publishedDate: { type: 'string', required: true },
                totalArticles: { type: 'integer', required: true },
                pressArticles: { type: 'integer', required: true },
                socialMentions: { type: 'integer', required: true },
                positive: { type: 'integer', required: true },
                neutral: { type: 'integer', required: true },
                negative: { type: 'integer', required: true },
                unanalyzed: { type: 'integer', required: true },
                readCountTotal: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
                engagementTotal: { type: 'integer', required: true },
                tier1Count: { type: 'integer', required: true },
                tier2Count: { type: 'integer', required: true },
                tier3Count: { type: 'integer', required: true },
                metricSources: { type: 'array', items: { type: 'string' }, required: true },
              },
            },
          },
          topClusters: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                clusterId: { type: 'string', required: true },
                articleCount: { type: 'integer', required: true },
                publishedDate: { type: 'string', required: true },
                title: { type: 'string', required: true },
                publisher: { type: 'string', required: true },
                publisherTier: { type: 'integer', required: true },
                url: { type: 'string', required: true },
                sentiment: { type: 'string', required: true },
                crisisLevel: { type: 'integer', required: true },
                topic: { type: 'string', required: true },
                summary: { type: 'string', required: true },
                engagementTotal: { type: 'integer', required: true },
                readCount: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const t = value.totals
        const lines: string[] = [
          `BÁO CÁO BÁO CHÍ & MXH THEO NGÀY ĐĂNG GỐC (${value.dateFrom} → ${value.dateTo})`,
          `Tổng cộng: ${t.totalArticles} bài (Báo chí: ${t.pressArticles}, MXH: ${t.socialMentions}) | Sắc thái: +${t.positive} tích cực / ${t.neutral} trung lập / -${t.negative} tiêu cực`,
          `Chỉ số tiếp cận: ${formatMetricSummary(t.readCountTotal, t.engagementTotal, t.tier1Count, t.tier2Count, t.tier3Count, t.metricSources)}`,
          '',
          '| Ngày đăng | Tổng bài | Tích cực / Trung lập / Tiêu cực | Lượt đọc / Tương tác & Hạng báo |',
          '| :--- | :---: | :---: | :--- |',
        ]
        for (const row of value.byDate) {
          const metricCell = escapeMarkdownCell(
            formatMetricSummary(
              row.readCountTotal,
              row.engagementTotal,
              row.tier1Count,
              row.tier2Count,
              row.tier3Count,
              row.metricSources,
            ),
          )
          lines.push(
            `| ${escapeMarkdownCell(row.publishedDate)} | ${row.totalArticles} | +${row.positive} / ${row.neutral} / -${row.negative} | ${metricCell} |`,
          )
        }
        if (value.topClusters.length > 0) {
          lines.push('', 'Top cụm sự kiện nổi bật:')
          for (const cluster of value.topClusters) {
            const headline = formatClusterHeadline(cluster.title, cluster.publisher, cluster.publisherTier)
            lines.push(
              `- [${cluster.publishedDate}] (${cluster.articleCount} bài | Cấp ${cluster.crisisLevel} | ${cluster.sentiment}) ${headline}\n  Link: ${cluster.url}`,
            )
          }
        }
        return [{ type: 'text', text: formatIsoDatesInText(lines.join('\n')) }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'daily_press_report',
          dateFrom: value.dateFrom,
          dateTo: value.dateTo,
          includeUnanalyzed: value.includeUnanalyzed,
          totals: value.totals,
          byDate: value.byDate,
          topClusters: value.topClusters.slice(0, 8),
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const now = new Date()
      const dateTo = args.dateTo !== undefined
        ? assertValidIsoDate(args.dateTo, 'dateTo')
        : toVietnamIso(now).date
      const dateFrom = args.dateFrom !== undefined
        ? assertValidIsoDate(args.dateFrom, 'dateFrom')
        : toVietnamIso(new Date(now.getTime() - 6 * 24 * 3600 * 1000)).date

      let keywords: string[] | undefined
      if (args.watchlistId !== undefined) {
        const watchlistId = args.watchlistId.trim()
        const wl =
          (runtime.workflow ? await runtime.workflow.getWatchlist(watchlistId) : undefined) ??
          runtime.watchlists.getWatchlist(watchlistId)
        if (!wl) {
          throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`)
        }
        keywords = wl.keywords
      }

      const reportOptions = {
        dateFrom,
        dateTo,
        keywords,
        includeUnanalyzed: args.includeUnanalyzed,
      }
      const report = runtime.storage
        ? await runtime.storage.getEffectiveDailyPressReport(reportOptions)
        : runtime.repo.dailyPressReport(reportOptions)

      return {
        dateFrom: report.dateFrom,
        dateTo: report.dateTo,
        includeUnanalyzed: report.includeUnanalyzed,
        totals: report.totals,
        byDate: report.byDate,
        topClusters: report.topClusters.map(c => ({
          clusterId: c.clusterId,
          articleCount: c.articleCount,
          publishedDate: c.publishedDate,
          title: c.title,
          publisher: c.publisher,
          publisherTier: c.publisherTier,
          url: c.url,
          sentiment: c.sentiment ?? 'pending',
          crisisLevel: c.crisisLevel,
          topic: c.topic ?? '',
          summary: c.summary ?? '',
          engagementTotal: c.engagementTotal,
          readCount: c.readCount,
        })),
      }
    },
  })
}
