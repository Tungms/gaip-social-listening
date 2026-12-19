import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { matchesKeywordPhrase } from '../adapters/rss-news.ts'
import { formatIsoDatesInText } from '../format-date.ts'
import { countHighRiskHits } from '../pipeline/crisis-math.ts'
import { resolveFetchScope, runMentionFetchPipeline } from '../pipeline/fetch-pipeline.ts'
import { consolidateMentionClusters, toVietnamIso } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type { CrisisLevel, MentionWithOverride } from '../types.ts'

const DEFAULT_QUICK_BRIEF_SINCE_HOURS = 48
const DEFAULT_QUICK_BRIEF_LIMIT = 12
const MAX_QUICK_BRIEF_LIMIT = 50
const LIVE_FETCH_PER_SOURCE_LIMIT = 50

function normalizeText(text: string): string {
  return text.toLowerCase().normalize('NFC')
}

function foldVietnameseAccents(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
}

function isAsciiOnly(text: string): boolean {
  return /^[\x00-\x7F]*$/.test(text)
}

function buildSnippet(m: MentionWithOverride): string {
  const raw = (m.summary?.trim() || m.content.trim() || m.mediaText.trim()).replace(/\s+/g, ' ')
  if (raw.length <= 260) return raw
  return `${raw.slice(0, 257)}...`
}

function withinTimeWindow(m: MentionWithOverride, cutoffMs: number): boolean {
  if (!m.dateUncertain) {
    const publishedMs = Date.parse(m.publishedAt)
    if (Number.isFinite(publishedMs)) {
      return publishedMs >= cutoffMs
    }
  }
  const collectedMs = Date.parse(m.collectedAt)
  if (Number.isFinite(collectedMs)) {
    return collectedMs >= cutoffMs
  }
  return true
}

function matchesScopeKeywords(
  m: MentionWithOverride,
  keywords: readonly string[],
  excludeKeywords: readonly string[],
  freshlyFetchedIds: ReadonlySet<string>,
): boolean {
  const haystack = normalizeText(
    `${m.title}\n${m.content}\n${m.topic ?? ''}\n${m.summary ?? ''}`,
  )
  if (m.isRelevant !== true && excludeKeywords.length > 0) {
    for (const ex of excludeKeywords) {
      const needle = normalizeText(ex.trim())
      if (needle.length > 0 && haystack.includes(needle)) {
        return false
      }
    }
  }
  if (freshlyFetchedIds.has(m.id)) return true
  if (keywords.length === 0) return true
  if (keywords.some((kw) => matchesKeywordPhrase(haystack, kw))) return true

  // Fallback for ASCII / unaccented Vietnamese queries (e.g. "Phu Quoc" matching "Phú Quốc").
  const asciiKeywords = keywords.filter((kw) => isAsciiOnly(kw))
  if (asciiKeywords.length > 0) {
    const foldedHaystack = foldVietnameseAccents(haystack)
    if (asciiKeywords.some((kw) => matchesKeywordPhrase(foldedHaystack, kw))) {
      return true
    }
  }
  return false
}

export function createQuickBriefTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_quick_brief',
    description:
      'Quét tin nóng trực tiếp và tổng hợp bản tin nhanh 1 bước cho Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027 và các thương hiệu/dự án trực thuộc). GỌI CÔNG CỤ NÀY ĐẦU TIÊN cho các câu hỏi như "hôm nay có thông tin/tin tức gì mới về Sun Group", "điểm báo nhanh hôm nay", "tình hình dư luận / báo chí / mạng xã hội". Tự động quét tin mới, khử trùng URL, gom cụm sự kiện, lưu vào kho dữ liệu Lắng nghe dư luận và trả về ngay thống kê sắc thái, cảnh báo khủng hoảng Cấp 2–3 cùng các cụm tin nổi bật kèm ngày đăng gốc (+07:00) và link.',
    environment: 'independent',
    timeoutMs: 60_000,
    parameters: {
      query: {
        type: 'string',
        description:
          'Cụm từ khóa tìm kiếm nhanh (vd: "Sun Group", "Sun World", "Sun Property", "Sun Hospitality", "Sun PhuQuoc Airways", "Phú Quốc", "APEC 2027").',
      },
      keywords: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Danh sách từ khóa bổ sung/thay thế để quét và lọc (vd: ["Sun Group", "Sun World"]). Nếu bỏ trống cả query, keywords và watchlistId thì quét toàn bộ watchlist đang bật.',
      },
      watchlistId: {
        type: 'string',
        description:
          'Mã watchlist cần quét nhanh (vd: "sun-group", "phu-quoc", "apec-phu-quoc"). Dùng "sun-group" để phủ toàn bộ hệ sinh thái Sun Group.',
      },
      sinceHours: {
        type: 'integer',
        description:
          'Khung thời gian quét & tổng hợp tính từ hiện tại theo giờ (mặc định 48 giờ để phủ hôm nay và hôm qua; dùng 24 cho đúng 24h hôm nay, 72 cho 3 ngày gần nhất; tối đa 720).',
      },
      limit: {
        type: 'integer',
        description: 'Số cụm sự kiện / điểm tin nổi bật tối đa trả về (mặc định 12, tối đa 50).',
      },
      sources: {
        type: 'array',
        items: { type: 'string', enum: ['rss_news', 'apify', 'smcc', 'socialheat'] },
        description: 'Danh sách nguồn dữ liệu cần quét. Mặc định theo cấu hình watchlist hoặc plugin.',
      },
      refresh: {
        type: 'boolean',
        description:
          'Có chạy quét tin trực tiếp trước khi tổng hợp hay không (mặc định true; đặt false để chỉ tóm tắt nhanh từ kho dữ liệu Lắng nghe dư luận).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          scope: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              query: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
              keywords: { type: 'array', items: { type: 'string' }, required: true },
              watchlistId: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
              sinceHours: { type: 'integer', required: true },
              dateFrom: { type: 'string', required: true },
              dateTo: { type: 'string', required: true },
              refreshed: { type: 'boolean', required: true },
            },
          },
          scan: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              fetched: { type: 'integer', required: true },
              inserted: { type: 'integer', required: true },
              updated: { type: 'integer', required: true },
              deduplicated: { type: 'integer', required: true },
              sourcesRun: { type: 'array', items: { type: 'string' }, required: true },
              warnings: { type: 'array', items: { type: 'string' }, required: true },
            },
          },
          stats: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              totalMatched: { type: 'integer', required: true },
              clusterCount: { type: 'integer', required: true },
              pressCount: { type: 'integer', required: true },
              socialCount: { type: 'integer', required: true },
              positive: { type: 'integer', required: true },
              neutral: { type: 'integer', required: true },
              negative: { type: 'integer', required: true },
              pending: { type: 'integer', required: true },
              maxCrisisLevel: { type: 'integer', required: true },
              highCrisisCount: { type: 'integer', required: true },
              preliminaryHighRiskPending: { type: 'integer', required: true },
            },
          },
          alerts: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                mentionId: { type: 'string', required: true },
                clusterId: { type: 'string', required: true },
                crisisLevel: { type: 'integer', required: true },
                sentiment: { type: 'string', required: true },
                title: { type: 'string', required: true },
                publisher: { type: 'string', required: true },
                publisherTier: { type: 'integer', required: true },
                publishedAt: { type: 'string', required: true },
                publishedDate: { type: 'string', required: true },
                url: { type: 'string', required: true },
                summary: { type: 'string', required: true },
              },
            },
          },
          highlights: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                clusterId: { type: 'string', required: true },
                mentionId: { type: 'string', required: true },
                articleCount: { type: 'integer', required: true },
                title: { type: 'string', required: true },
                publisher: { type: 'string', required: true },
                publisherTier: { type: 'integer', required: true },
                channelType: { type: 'string', required: true },
                publishedAt: { type: 'string', required: true },
                publishedDate: { type: 'string', required: true },
                dateUncertain: { type: 'boolean', required: true },
                url: { type: 'string', required: true },
                snippet: { type: 'string', required: true },
                sentiment: { type: 'string', required: true },
                crisisLevel: { type: 'integer', required: true },
                analysisStatus: { type: 'string', required: true },
                topic: { type: 'string', required: true },
                engagementTotal: { type: 'integer', required: true },
                readCount: { oneOf: [{ type: 'integer' }, { type: 'null' }], required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const sc = value.scope
        const s = value.stats
        const label =
          sc.query ||
          (sc.watchlistId ? `watchlist:${sc.watchlistId}` : null) ||
          (sc.keywords.length > 0 ? sc.keywords.slice(0, 3).join(', ') : 'toàn bộ watchlist')

        const lines: string[] = [
          `BẢN TIN NHANH LẮNG NGHE DƯ LUẬN — ${label} (${sc.sinceHours}h gần nhất: ${sc.dateFrom} → ${sc.dateTo})`,
        ]

        if (sc.refreshed) {
          lines.push(
            `Quét trực tiếp [${value.scan.sourcesRun.join(', ') || 'không có nguồn'}]: thu thập ${value.scan.fetched} bài, lưu mới ${value.scan.inserted}, cập nhật ${value.scan.updated}, bỏ trùng ${value.scan.deduplicated}. Khớp bộ lọc: ${s.totalMatched} bài (${s.clusterCount} cụm sự kiện | Báo chí: ${s.pressCount}, MXH: ${s.socialCount}).`,
          )
        } else {
          lines.push(
            `Đọc nhanh từ kho dữ liệu Lắng nghe dư luận (refresh=false). Khớp bộ lọc: ${s.totalMatched} bài (${s.clusterCount} cụm sự kiện | Báo chí: ${s.pressCount}, MXH: ${s.socialCount}).`,
          )
        }

        if (value.scan.warnings.length > 0) {
          lines.push(`Lưu ý nguồn: ${value.scan.warnings.join(' | ')}`)
        }

        lines.push(
          `Sắc thái & rủi ro: +${s.positive} tích cực | ${s.neutral} trung lập | -${s.negative} tiêu cực | ${s.pending} chờ phân tích AI | Mức khủng hoảng cao nhất: Cấp ${s.maxCrisisLevel}.`,
        )

        if (value.alerts.length > 0) {
          lines.push('', `⚠️ CẢNH BÁO KHỦNG HOẢNG CẤP 2–3 (${value.alerts.length} tin):`)
          for (const alert of value.alerts) {
            lines.push(
              `- [${alert.mentionId}] [Cấp ${alert.crisisLevel} | ${alert.sentiment}] (${alert.publishedAt} +07:00 | ${alert.publisher} Tier ${alert.publisherTier}) ${alert.title}\n  ${alert.summary}\n  Link: ${alert.url}`,
            )
          }
        } else if (s.preliminaryHighRiskPending > 0) {
          lines.push(
            `⚠️ Chưa có cảnh báo Cấp 2–3 đã xác nhận; phát hiện ${s.preliminaryHighRiskPending} bài mới (pending) chứa từ khóa rủi ro cao — nên rà soát và lưu đánh giá bằng listening_save_analysis.`,
          )
        } else {
          lines.push('Cảnh báo khủng hoảng: Không phát hiện cảnh báo Cấp 2–3 nào trong khung thời gian này.')
        }

        if (value.highlights.length > 0) {
          lines.push('', `Điểm tin & cụm sự kiện nổi bật (${value.highlights.length}/${s.clusterCount}):`)
          for (const item of value.highlights) {
            const uncertain = item.dateUncertain ? ' [ngày đăng chưa chắc chắn]' : ''
            const countTag = item.articleCount > 1 ? `${item.articleCount} bài | ` : ''
            const topicTag = item.topic ? ` | Chủ đề: ${item.topic}` : ''
            lines.push(
              `- [${item.mentionId}] (${item.publishedAt} +07:00${uncertain} | ${item.publisher} Tier ${item.publisherTier} | ${countTag}${item.sentiment} | Cấp ${item.crisisLevel} | ${item.analysisStatus}${topicTag}) ${item.title}`,
            )
            if (item.snippet) {
              lines.push(`  Trích/Tóm tắt: ${item.snippet}`)
            }
            lines.push(`  Link: ${item.url}`)
          }
        } else {
          lines.push('', `Chưa ghi nhận bài viết mới phù hợp trong ${sc.sinceHours} giờ gần nhất.`)
        }

        lines.push(
          '',
          'Bước tiếp theo tùy chọn: gọi listening_daily_press_report để lập báo cáo lãnh đạo có bảng ngày, listening_save_analysis để chấm nhãn bài pending, listening_send_alert nếu có điểm nóng Cấp 2–3, hoặc listening_manage_case để mở hồ sơ sự vụ.',
        )

        return [{ type: 'text', text: formatIsoDatesInText(lines.join('\n')) }]
      },
      presentationMeta(_args, value) {
        return {
          kind: 'quick_brief',
          scope: value.scope,
          scan: {
            fetched: value.scan.fetched,
            inserted: value.scan.inserted,
            updated: value.scan.updated,
            deduplicated: value.scan.deduplicated,
            sourcesRun: value.scan.sourcesRun,
            warnings: value.scan.warnings,
          },
          stats: value.stats,
          alerts: value.alerts.slice(0, 5),
          highlights: value.highlights.slice(0, 12),
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const sinceHours = Math.max(
        1,
        Math.min(720, Math.trunc(args.sinceHours ?? DEFAULT_QUICK_BRIEF_SINCE_HOURS)),
      )
      const limit = Math.max(
        1,
        Math.min(MAX_QUICK_BRIEF_LIMIT, Math.trunc(args.limit ?? DEFAULT_QUICK_BRIEF_LIMIT)),
      )
      const refresh = args.refresh !== false
      const normalizedQuery = args.query?.trim() || null

      let scan = {
        fetched: 0,
        inserted: 0,
        updated: 0,
        deduplicated: 0,
        sourcesRun: [] as string[],
        warnings: [] as string[],
      }

      let resolvedScope: Awaited<ReturnType<typeof resolveFetchScope>>
      let now: Date
      let freshlyFetchedIds = new Set<string>()

      if (refresh) {
        const fetchResult = await runMentionFetchPipeline(runtime, {
          watchlistId: args.watchlistId,
          query: normalizedQuery ?? undefined,
          keywords: args.keywords,
          sources: args.sources,
          sinceHours,
          limit: LIVE_FETCH_PER_SOURCE_LIMIT,
          signal: exec.signal,
        })
        resolvedScope = fetchResult.scope
        now = fetchResult.now
        freshlyFetchedIds = new Set(fetchResult.normalizedIds)
        scan = {
          fetched: fetchResult.fetched,
          inserted: fetchResult.inserted,
          updated: fetchResult.updated,
          deduplicated: fetchResult.deduplicated,
          sourcesRun: fetchResult.sourcesRun,
          warnings: fetchResult.warnings,
        }
      } else {
        resolvedScope = await resolveFetchScope(runtime, {
          watchlistId: args.watchlistId,
          query: normalizedQuery ?? undefined,
          keywords: args.keywords,
          sources: args.sources,
        })
        now = new Date()
      }

      exec.signal.throwIfAborted()

      const cutoffMs = now.getTime() - sinceHours * 3600 * 1000
      const dateFrom = toVietnamIso(new Date(cutoffMs)).date
      const dateTo = toVietnamIso(now).date

      const queryFilter = {
        dateFrom,
        dateTo,
        excludeOldRecycled: true,
        limit: 500,
      }

      const rawStored = runtime.storage
        ? await runtime.storage.getEffectiveMentions(queryFilter)
        : runtime.repo.query(queryFilter)

      const matched: MentionWithOverride[] = rawStored.items.filter((m) => {
        if (m.isOldRecycled) return false
        if (m.analysisStatus === 'analyzed' && m.isRelevant === false) return false
        if (!withinTimeWindow(m, cutoffMs)) return false
        return matchesScopeKeywords(
          m,
          resolvedScope.keywords,
          resolvedScope.excludeKeywords,
          freshlyFetchedIds,
        )
      })

      let pressCount = 0
      let socialCount = 0
      let positive = 0
      let neutral = 0
      let negative = 0
      let pending = 0
      let maxCrisisLevel: CrisisLevel = 0
      let highCrisisCount = 0
      const pendingTexts: string[] = []

      for (const m of matched) {
        if (m.channelType === 'press') pressCount += 1
        else if (m.channelType === 'social') socialCount += 1

        if (m.sentiment === 'positive') positive += 1
        else if (m.sentiment === 'neutral') neutral += 1
        else if (m.sentiment === 'negative') negative += 1

        if (m.analysisStatus === 'pending') {
          pending += 1
          pendingTexts.push(`${m.title} ${m.content}`)
        }
        if (m.crisisLevel > maxCrisisLevel) maxCrisisLevel = m.crisisLevel
        if (m.crisisLevel >= 2) highCrisisCount += 1
      }

      const preliminaryHighRiskPending = countHighRiskHits(pendingTexts)

      const alerts = matched
        .filter((m) => m.crisisLevel >= 2)
        .sort((a, b) => {
          if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
          if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier
          return b.publishedAt.localeCompare(a.publishedAt)
        })
        .slice(0, 10)
        .map((m) => ({
          mentionId: m.id,
          clusterId: m.eventClusterId ?? m.id,
          crisisLevel: m.crisisLevel,
          sentiment: m.sentiment ?? 'pending',
          title: m.title,
          publisher: m.publisher,
          publisherTier: m.publisherTier,
          publishedAt: m.publishedAt,
          publishedDate: m.publishedDate,
          url: m.url,
          summary: buildSnippet(m),
        }))

      const consolidated = consolidateMentionClusters(matched)
      const clusterEntries = [...consolidated.entries()].map(([clusterId, items]) => {
        const sortedItems = [...items].sort((a, b) => {
          if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
          if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier
          return b.publishedAt.localeCompare(a.publishedAt)
        })
        const rep = sortedItems[0]!
        let clusterMaxCrisis: CrisisLevel = rep.crisisLevel
        let engagementTotal = 0
        let readCount: number | null = null
        let latestPublishedAt = rep.publishedAt
        let hasNegativeCrisis = false

        for (const item of items) {
          if (item.crisisLevel > clusterMaxCrisis) clusterMaxCrisis = item.crisisLevel
          engagementTotal += item.engagementTotal
          if (item.readCount !== null) {
            readCount = (readCount ?? 0) + item.readCount
          }
          if (item.publishedAt > latestPublishedAt) {
            latestPublishedAt = item.publishedAt
          }
          if (item.crisisLevel >= 2 && item.sentiment === 'negative') {
            hasNegativeCrisis = true
          }
        }

        return {
          clusterId,
          mentionId: rep.id,
          articleCount: items.length,
          title: rep.title,
          publisher: rep.publisher,
          publisherTier: rep.publisherTier,
          channelType: rep.channelType,
          publishedAt: rep.publishedAt,
          publishedDate: rep.publishedDate,
          latestPublishedAt,
          dateUncertain: rep.dateUncertain,
          url: rep.url,
          snippet: buildSnippet(rep),
          sentiment: hasNegativeCrisis ? 'negative' : (rep.sentiment ?? 'pending'),
          crisisLevel: clusterMaxCrisis,
          analysisStatus: rep.analysisStatus,
          topic: rep.topic ?? '',
          engagementTotal,
          readCount,
        }
      })

      clusterEntries.sort((a, b) => {
        const aAlert = a.crisisLevel >= 2 ? 1 : 0
        const bAlert = b.crisisLevel >= 2 ? 1 : 0
        if (bAlert !== aAlert) return bAlert - aAlert
        if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
        const timeCmp = b.latestPublishedAt.localeCompare(a.latestPublishedAt)
        if (timeCmp !== 0) return timeCmp
        if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount
        return a.publisherTier - b.publisherTier
      })

      const highlights = clusterEntries.slice(0, limit).map(({ latestPublishedAt: _latest, ...rest }) => rest)

      return {
        scope: {
          query: normalizedQuery,
          keywords: resolvedScope.keywords,
          watchlistId: resolvedScope.watchlistId,
          sinceHours,
          dateFrom,
          dateTo,
          refreshed: refresh,
        },
        scan,
        stats: {
          totalMatched: matched.length,
          clusterCount: consolidated.size,
          pressCount,
          socialCount,
          positive,
          neutral,
          negative,
          pending,
          maxCrisisLevel,
          highCrisisCount,
          preliminaryHighRiskPending,
        },
        alerts,
        highlights,
      }
    },
  })
}
