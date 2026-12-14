import { describe, expect, it } from 'vitest'
import { buildClusterSummaries } from '../src/api/routes.ts'
import { buildClusterQuickView } from '../src/client/components/ClusterQuickView.tsx'
import { countHighRiskHits, evaluateCrisisMetrics } from '../src/pipeline/crisis-math.ts'
import {
  areSameEventArticles,
  assignEventClusters,
  canonicalizeUrl,
  computeClusterWindowStartIso,
  consolidateMentionClusters,
  inferPublisherTier,
  normalizeMention,
  parsePublishedAt,
  titleOverlapScore,
  tokenizeTitle,
} from '../src/pipeline/normalize.ts'
import { buildDailyPressReportFromMentions } from '../src/storage/bigquery-repo.ts'
import type { IncidentCase, MentionRecord, MentionWithOverride } from '../src/types.ts'

describe('normalize pipeline', () => {
  it('parses RFC-2822, ISO, and Vietnamese timestamps into +07:00', () => {
    const refNow = new Date('2026-12-09T12:00:00Z')
    const iso = parsePublishedAt('2026-12-08T18:30:00Z', refNow)
    expect(iso.dateUncertain).toBe(false)
    expect(iso.publishedAt).toBe('2026-12-09T01:30:00+07:00')
    expect(iso.publishedDate).toBe('2026-12-09')

    const vn = parsePublishedAt('09/12/2026 08:15', refNow)
    expect(vn.dateUncertain).toBe(false)
    expect(vn.publishedDate).toBe('2026-12-09')
    expect(vn.publishedAt).toBe('2026-12-09T08:15:00+07:00')

    const missing = parsePublishedAt(null, new Date('2026-12-09T03:00:00Z'))
    expect(missing.dateUncertain).toBe(true)
    expect(missing.publishedDate).toBe('2026-12-09')
  })

  it('handles timezone-less dates under TZ=UTC, Tuoi Tre AM/PM, ICT, rollovers, and far-future dates', () => {
    const refNow = new Date('2026-12-09T15:00:00Z')

    // Timezone-less ISO must be treated as +07:00 (not shifted by +7h under TZ=UTC)
    const naiveIso = parsePublishedAt('2026-12-09T20:00:00', refNow)
    expect(naiveIso.dateUncertain).toBe(false)
    expect(naiveIso.publishedAt).toBe('2026-12-09T20:00:00+07:00')
    expect(naiveIso.publishedDate).toBe('2026-12-09')

    // Tuoi Tre US-style M/D/YYYY h:mm:ss PM
    const tuoitre = parsePublishedAt('12/9/2026 3:12:00 PM', refNow)
    expect(tuoitre.dateUncertain).toBe(false)
    expect(tuoitre.publishedAt).toBe('2026-12-09T15:12:00+07:00')
    expect(tuoitre.publishedDate).toBe('2026-12-09')

    // ICT timezone abbreviation
    const ict = parsePublishedAt('Wed, 09 Dec 2026 14:30:00 ICT', refNow)
    expect(ict.dateUncertain).toBe(false)
    expect(ict.publishedAt).toBe('2026-12-09T14:30:00+07:00')
    expect(ict.publishedDate).toBe('2026-12-09')

    // Calendar rollover 31/02/2026 must be rejected -> fallback with dateUncertain = true
    const rollover = parsePublishedAt('31/02/2026', refNow)
    expect(rollover.dateUncertain).toBe(true)
    expect(rollover.publishedDate).toBe('2026-12-09')

    // Far-future date 2099-01-01 -> dateUncertain = true
    const future = parsePublishedAt('2099-01-01', refNow)
    expect(future.dateUncertain).toBe(true)
    expect(future.publishedDate).toBe('2099-01-01')
  })

  it('canonicalizes URLs by stripping tracking params, fragments, and trailing slashes', () => {
    const clean = canonicalizeUrl(
      'https://VNExpress.net/phu-quoc-apec-2027-4812345.html/?utm_source=facebook&fbclid=abc123&id=99&gclid=xyz#comments',
    )
    expect(clean).toBe('https://vnexpress.net/phu-quoc-apec-2027-4812345.html?id=99')
  })

  it('infers Vietnamese publisher tiers accurately', () => {
    expect(inferPublisherTier('VnExpress')).toBe(1)
    expect(inferPublisherTier('Tuổi Trẻ')).toBe(1)
    expect(inferPublisherTier('Báo Kiên Giang')).toBe(2)
    expect(inferPublisherTier('CafeF')).toBe(2)
    expect(inferPublisherTier('Fanpage Review Phú Quốc')).toBe(3)
  })

  it('clusters near-duplicate headlines within 48h and avoids false Dice merges for short generic titles', () => {
    const base = new Date('2026-12-09T02:00:00Z')
    const a = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/a',
      title: 'Phú Quốc đẩy nhanh tiến độ dự án hạ tầng phục vụ APEC 2027',
      content: 'Nội dung A',
      publishedAtRaw: '2026-12-09T08:00:00+07:00',
    }, base)

    const b = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Tuổi Trẻ',
      url: 'https://tuoitre.vn/b',
      title: 'Phú Quốc đẩy nhanh tiến độ dự án hạ tầng phục vụ APEC 2027 quy mô lớn',
      content: 'Nội dung B',
      publishedAtRaw: '2026-12-09T14:00:00+07:00',
    }, base)

    const c = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Thanh Niên',
      url: 'https://thanhnien.vn/c',
      title: 'Phú Quốc đẩy nhanh tiến độ dự án hạ tầng phục vụ APEC 2027',
      content: 'Nội dung C',
      publishedAtRaw: '2026-12-13T08:00:00+07:00', // > 48h later
    }, base)

    expect(titleOverlapScore(a.title, b.title)).toBeGreaterThanOrEqual(0.8)
    // Dice score must not falsely cluster generic "Phú Quốc APEC 2027" with unrelated long articles
    expect(titleOverlapScore('Phú Quốc APEC 2027', 'Phú Quốc đẩy nhanh tiến độ dự án hạ tầng phục vụ APEC 2027')).toBeLessThan(0.72)

    assignEventClusters([a, b, c])
    expect(a.eventClusterId).toBeTruthy()
    expect(b.eventClusterId).toBe(a.eventClusterId)
    expect(c.eventClusterId).not.toBe(a.eventClusterId)
  })

  it('preserves single-digit integer tokens in tokenizeTitle', () => {
    const tokens = tokenizeTitle('Khởi tố 1 phụ nữ tuyển 7 lao động nước ngoài ở Phú Quốc')
    expect(tokens.has('1')).toBe(true)
    expect(tokens.has('7')).toBe(true)
    expect(tokens.has('ở')).toBe(false)
  })

  it('merges all 7 Bangladesh articles and all 5 Diep Chi articles while keeping 5 noise articles separate', () => {
    const refNow = new Date('2026-12-09T10:00:00+07:00')
    const makeArticle = (
      idSuffix: string,
      publisher: string,
      title: string,
      summary: string,
      publishedAtRaw: string,
      legacyClusterId: string,
      crisisLevel: 0 | 1 | 2 | 3 = 0,
      sentiment: 'positive' | 'neutral' | 'negative' = 'neutral',
    ): MentionWithOverride => {
      const m = normalizeMention({
        source: 'rss_news',
        channelType: 'press',
        publisher,
        url: `https://example.vn/${idSuffix}`,
        title,
        content: summary,
        publishedAtRaw,
      }, refNow)
      return {
        ...m,
        analysisStatus: 'analyzed',
        isRelevant: true,
        sentiment,
        crisisLevel,
        summary,
        eventClusterId: legacyClusterId,
      }
    }

    const bangladeshArticles: MentionWithOverride[] = [
      makeArticle(
        'bd-1',
        'Dân trí',
        'Khởi tố người phụ nữ tuyển trái phép 7 lao động nước ngoài ở Phú Quốc',
        'Báo Dân trí (Tier 1) đưa tin khởi tố người phụ nữ tuyển trái phép 7 lao động nước ngoài tại Phú Quốc.',
        '2026-12-08T08:10:00+07:00',
        'evt-legacy-bd-1',
        2,
        'negative',
      ),
      makeArticle(
        'bd-2',
        'Thanh Niên',
        'Khởi tố bị can tổ chức cho 7 người nước ngoài ở lại Phú Quốc trái phép',
        'Báo Thanh Niên (Tier 1) đưa tin khởi tố bị can tổ chức cho 7 người nước ngoài ở lại Phú Quốc trái phép.',
        '2026-12-08T09:15:00+07:00',
        'evt-legacy-bd-2',
        2,
        'negative',
      ),
      makeArticle(
        'bd-3',
        'Lao Động',
        'Khởi tố người phụ nữ thuê 7 người nước ngoài hết thị thực làm bốc xếp ở Phú Quốc',
        'Báo Lao Động (Tier 1) đưa tin khởi tố người phụ nữ thuê 7 người nước ngoài hết thị thực làm bốc xếp ở Phú Quốc.',
        '2026-12-08T10:20:00+07:00',
        'evt-legacy-bd-3',
        2,
        'negative',
      ),
      makeArticle(
        'bd-4',
        'Sài Gòn Giải Phóng',
        'Khởi tố đối tượng tổ chức cho người nước ngoài ở lại trái phép tại Phú Quốc',
        'Báo Sài Gòn Giải Phóng (Tier 1) đưa tin khởi tố đối tượng tổ chức cho người nước ngoài ở lại trái phép tại Phú Quốc.',
        '2026-12-08T11:30:00+07:00',
        'evt-legacy-bd-4',
        2,
        'negative',
      ),
      makeArticle(
        'bd-5',
        'Tuổi Trẻ',
        'Khởi tố người phụ nữ tổ chức cho 7 công dân Bangladesh ở lại Phú Quốc trái phép',
        'Cơ quan chức năng khởi tố người phụ nữ tổ chức cho 7 công dân Bangladesh ở lại Phú Quốc trái phép.',
        '2026-12-08T12:40:00+07:00',
        'evt-legacy-bd-5',
        2,
        'negative',
      ),
      makeArticle(
        'bd-6',
        'Phụ Nữ Việt Nam',
        'Cho 7 người Bangladesh ở lại Việt Nam trái phép, 1 phụ nữ bị khởi tố',
        'Báo Phụ Nữ Việt Nam đưa tin khởi tố 1 phụ nữ cho 7 người Bangladesh ở lại Việt Nam trái phép.',
        '2026-12-08T14:00:00+07:00',
        'evt-legacy-bd-6',
        2,
        'negative',
      ),
      makeArticle(
        'bd-7',
        'Cần Thơ',
        'An Giang: Khởi tố bị can tổ chức cho 7 người Bangladesh ở lại Việt Nam trái phép',
        'Báo Cần Thơ đưa tin vụ việc khởi tố bị can tổ chức cho 7 người Bangladesh ở lại Việt Nam trái phép.',
        '2026-12-08T15:30:00+07:00',
        'evt-legacy-bd-7',
        2,
        'negative',
      ),
    ]

    const diepChiArticles: MentionWithOverride[] = [
      makeArticle(
        'dc-1',
        'VnExpress',
        'MC Diệp Chi đầu quân cho Sun Group sau 20 năm gắn bó VTV',
        'Báo VnExpress (Tier 1) đưa tin MC Diệp Chi rời VTV, đảm nhận vai trò mới tại Sun Group.',
        '2026-12-08T09:00:00+07:00',
        'evt-legacy-dc-1',
        0,
        'positive',
      ),
      makeArticle(
        'dc-2',
        'Dân trí',
        'BTV Diệp Chi rời VTV, đảm nhận vai trò mới tại Sun Group',
        'Báo Dân trí (Tier 1) đưa tin BTV Diệp Chi rời VTV để đảm nhận vai trò mới tại Sun Group.',
        '2026-12-08T10:00:00+07:00',
        'evt-legacy-dc-2',
        0,
        'positive',
      ),
      makeArticle(
        'dc-3',
        'VietNamNet',
        'MC Diệp Chi chia tay VTV sau 20 năm, gia nhập Sun Group',
        'Báo VietNamNet (Tier 1) đưa tin MC Diệp Chi rời VTV sau 20 năm gắn bó, gia nhập Sun Group.',
        '2026-12-08T11:00:00+07:00',
        'evt-legacy-dc-3',
        0,
        'positive',
      ),
      makeArticle(
        'dc-4',
        'Thanh Niên',
        'Diệp Chi rời VTV, gia nhập Sun Group với vai trò mới',
        'Báo Thanh Niên (Tier 1) đưa tin MC Diệp Chi rời VTV, đảm nhận vai trò mới tại Sun Group.',
        '2026-12-08T12:00:00+07:00',
        'evt-legacy-dc-4',
        0,
        'positive',
      ),
      makeArticle(
        'dc-5',
        'Tiền Phong',
        'Sau khi rời VTV, MC Diệp Chi đảm nhận vị trí mới tại Sun Group',
        'Báo Tiền Phong (Tier 1) đưa tin sau khi rời VTV, MC Diệp Chi đảm nhận vai trò mới tại Sun Group.',
        '2026-12-08T13:00:00+07:00',
        'evt-legacy-dc-5',
        0,
        'positive',
      ),
    ]

    const noiseArticles: MentionWithOverride[] = [
      makeArticle(
        'noise-stadium',
        'Tuổi Trẻ',
        'Nhiều hạn chế trong quản lý, sử dụng Sân vận động Phú Quốc',
        'Thanh tra chỉ ra nhiều hạn chế trong quản lý, sử dụng Sân vận động Phú Quốc.',
        '2026-12-08T10:30:00+07:00',
        'evt-legacy-noise-1',
        1,
        'negative',
      ),
      makeArticle(
        'noise-17t',
        'CafeF',
        'Loạt dự án của Vingroup, Sun Group, Masterise cần hơn 1,7 triệu tỷ đồng',
        'Loạt dự án hạ tầng của Vingroup, Sun Group, Masterise có tổng nhu cầu vốn hơn 1,7 triệu tỷ đồng.',
        '2026-12-08T10:45:00+07:00',
        'evt-legacy-noise-2',
        0,
        'neutral',
      ),
      makeArticle(
        'noise-22k',
        'VnEconomy',
        'Quá nhanh: Đại công trình 22.000 tỷ đồng của Sun Group tại hòn đảo đẹp bậc nhất',
        'Đại công trình 22.000 tỷ đồng của Sun Group tại Phú Quốc tăng tốc thi công vượt tiến độ.',
        '2026-12-08T11:00:00+07:00',
        'evt-legacy-noise-3',
        0,
        'positive',
      ),
      makeArticle(
        'noise-dth',
        'VietNamNet',
        'Vai trò mới của đạo diễn Đỗ Thanh Hải tại Sun Group',
        'Đạo diễn Đỗ Thanh Hải đảm nhận trọng trách mới trong mảng nội dung giải trí tại Sun Group.',
        '2026-12-08T11:15:00+07:00',
        'evt-legacy-noise-4',
        0,
        'positive',
      ),
      makeArticle(
        'noise-apec',
        'Lao Động',
        'Phú Quốc đẩy nhanh tiến độ tuyến đường huyết mạch phục vụ APEC 2027',
        'Các tuyến giao thông trọng điểm tại Phú Quốc tăng tốc thi công phục vụ APEC 2027.',
        '2026-12-08T11:30:00+07:00',
        'evt-legacy-noise-5',
        0,
        'positive',
      ),
    ]

    const allMentions = [...bangladeshArticles, ...diepChiArticles, ...noiseArticles]

    // 1. Fresh clustering via assignEventClusters (without legacy cluster IDs)
    const freshRecords: MentionRecord[] = allMentions.map((m) => ({
      ...m,
      eventClusterId: null,
    }))
    assignEventClusters(freshRecords)
    const freshById = new Map(freshRecords.map((r) => [r.id, r.eventClusterId]))

    const bdFreshIds = new Set(bangladeshArticles.map((m) => freshById.get(m.id)))
    expect(bdFreshIds.size).toBe(1)

    const dcFreshIds = new Set(diepChiArticles.map((m) => freshById.get(m.id)))
    expect(dcFreshIds.size).toBe(1)

    const noiseFreshIds = noiseArticles.map((m) => freshById.get(m.id))
    const allDistinctClusters = new Set([...bdFreshIds, ...dcFreshIds, ...noiseFreshIds])
    expect(allDistinctClusters.size).toBe(7) // 1 Bangladesh + 1 Diep Chi + 5 separate noise articles

    // 2. Legacy consolidation via consolidateMentionClusters + buildClusterSummaries
    const consolidated = consolidateMentionClusters(allMentions)
    expect(consolidated.size).toBe(7)

    const linkedCase: IncidentCase = {
      id: 'case-bd-01',
      title: 'Vụ 7 người Bangladesh ở lại Phú Quốc trái phép',
      status: 'verifying',
      severity: 2,
      clusterId: 'evt-legacy-bd-4',
      mentionIds: [bangladeshArticles[3]!.id],
      summary: 'Đang theo dõi diễn biến báo chí.',
      checklist: [],
      drafts: [],
      alertIds: [],
      createdAt: '2026-12-08T12:00:00+07:00',
      updatedAt: '2026-12-08T12:00:00+07:00',
    }
    const summaries = buildClusterSummaries(allMentions, [linkedCase])
    expect(summaries).toHaveLength(7)

    const bdSummary = summaries.find((c) => c.mentionIds.includes(bangladeshArticles[0]!.id))
    expect(bdSummary).toBeDefined()
    expect(bdSummary!.articleCount).toBe(7)
    expect(bdSummary!.mentionIds).toHaveLength(7)
    expect(bdSummary!.clusterId).toBe('evt-legacy-bd-4')
    expect(bdSummary!.caseId).toBe('case-bd-01')

    const dcSummary = summaries.find((c) => c.mentionIds.includes(diepChiArticles[0]!.id))
    expect(dcSummary).toBeDefined()
    expect(dcSummary!.articleCount).toBe(5)
    expect(dcSummary!.mentionIds).toHaveLength(5)

    for (const noise of noiseArticles) {
      const noiseSummary = summaries.find((c) => c.mentionIds.includes(noise.id))
      expect(noiseSummary).toBeDefined()
      expect(noiseSummary!.articleCount).toBe(1)
    }

    // 3. QuickView shows all 7 consolidated articles
    const qv = buildClusterQuickView(bdSummary!, allMentions)
    expect(qv.articleCount).toBe(7)
    expect(qv.articles).toHaveLength(7)

    // 4. DailyPressReport topClusters is consistent with OverviewTab
    const report = buildDailyPressReportFromMentions(allMentions, {
      dateFrom: '2026-12-08',
      dateTo: '2026-12-08',
    })
    const reportBd = report.topClusters.find((c) => c.articleCount === 7)
    expect(reportBd).toBeDefined()
    const reportDc = report.topClusters.find((c) => c.articleCount === 5)
    expect(reportDc).toBeDefined()

    // 5. Explicit pairwise guard check
    expect(areSameEventArticles(noiseArticles[0]!, bangladeshArticles[0]!)).toBe(false)
    expect(areSameEventArticles(noiseArticles[1]!, diepChiArticles[0]!)).toBe(false)
    expect(areSameEventArticles(noiseArticles[3]!, diepChiArticles[1]!)).toBe(false)
  })

  it('does not bridge unrelated Sun Group articles sharing AI relevance-disclaimer boilerplate in summaries', () => {
    const refNow = new Date('2026-12-12T10:00:00+07:00')
    const mk = (id: string, title: string, summary: string): MentionWithOverride => ({
      ...normalizeMention({
        source: 'rss_news',
        channelType: 'press',
        publisher: 'VnExpress',
        url: `https://example.vn/${id}`,
        title,
        content: summary,
        publishedAtRaw: '2026-12-11T10:00:00+07:00',
      }, refNow),
      analysisStatus: 'analyzed',
      isRelevant: true,
      sentiment: 'positive',
      crisisLevel: 0,
      summary,
      eventClusterId: `evt-legacy-${id}`,
    })

    const articles = [
      mk(
        'dc',
        'MC Diệp Chi giám đốc cấp cao tại Sun Group',
        'Bài viết đưa tin MC Diệp Chi giữ chức giám đốc cấp cao tại Sun Group, là tin nhân sự không liên quan đến Phú Quốc.',
      ),
      mk(
        'dth',
        'Nguyên Phó Tổng giám đốc VTV Đỗ Thanh Hải làm Tổng giám đốc điện ảnh tại Sun Group',
        'Bài viết đưa tin nguyên Phó Tổng giám đốc VTV Đỗ Thanh Hải làm Tổng giám đốc điện ảnh tại Sun Group, không liên quan đến Phú Quốc.',
      ),
      mk(
        'v17',
        'Loạt dự án của Vingroup, Sun Group, Masterise cần hơn 1,7 triệu tỷ đồng',
        'Bài viết thông tin về nhu cầu vốn hơn 1,7 triệu tỷ đồng cho loạt dự án của Vingroup, Sun Group, Masterise, không đề cập cụ thể đến Phú Quốc.',
      ),
      mk(
        'opera',
        'Nhà hát Opera 12.756 tỷ đồng và tham vọng mới của Sun Group',
        'Bài viết đề cập đến dự án Nhà hát Opera 12.756 tỷ đồng và tham vọng mới của Sun Group, không nêu rõ thông tin liên quan trực tiếp đến Phú Quốc.',
      ),
      mk(
        'cnvh',
        'Sun Group cam kết đầu tư dài hạn cho công nghiệp văn hóa',
        'Bài viết đưa tin Sun Group cam kết đầu tư dài hạn cho công nghiệp văn hóa hưởng ứng Nghị quyết 80, không đề cập trực tiếp đến Phú Quốc hay APEC 2027.',
      ),
    ]

    const groups = consolidateMentionClusters(articles)
    expect(groups.size).toBe(5)
  })

  it('computes clustering lookback window around earliest backfilled article (capped at 35 days)', () => {
    const now = new Date('2026-12-14T10:00:00+07:00')

    // Normal recent fetch -> now - 48h
    const recentIso = computeClusterWindowStartIso(
      [{ publishedAt: '2026-12-14T08:00:00+07:00' }],
      now,
    )
    expect(recentIso).toBe('2026-12-12T08:00:00+07:00')

    // 7-day backfill -> earliestNewTs (Dec 7) - 48h = Dec 5
    const backfill7dIso = computeClusterWindowStartIso(
      [
        { publishedAt: '2026-12-12T09:00:00+07:00' },
        { publishedAt: '2026-12-07T08:00:00+07:00' },
      ],
      now,
    )
    expect(backfill7dIso).toBe('2026-12-05T08:00:00+07:00')

    // Very old article -> capped at now - 35 days (Nov 9)
    const cappedIso = computeClusterWindowStartIso(
      [{ publishedAt: '2020-01-01T00:00:00+07:00' }],
      now,
    )
    expect(cappedIso).toBe('2026-11-09T10:00:00+07:00')
  })
})

describe('crisis-math', () => {
  it('computes level 0, 2, and 3 deterministically without LLM tokens', () => {
    const calm = evaluateCrisisMetrics({
      totalCount: 10,
      negativeCount: 0,
      currentWindowCount: 2,
      baselineWindowAvg: 2,
      negativeThreshold: 0.35,
      spikeMultiplier: 2.5,
    })
    expect(calm.preliminaryLevel).toBe(0)
    expect(calm.shouldAlert).toBe(false)

    const warning = evaluateCrisisMetrics({
      totalCount: 10,
      negativeCount: 4,
      currentWindowCount: 3,
      baselineWindowAvg: 2,
      negativeThreshold: 0.35,
      spikeMultiplier: 2.5,
    })
    expect(warning.preliminaryLevel).toBe(2)
    expect(warning.shouldAlert).toBe(true)

    const critical = evaluateCrisisMetrics({
      totalCount: 10,
      negativeCount: 5,
      currentWindowCount: 12,
      baselineWindowAvg: 3,
      negativeThreshold: 0.35,
      spikeMultiplier: 2.5,
    })
    expect(critical.preliminaryLevel).toBe(3)
    expect(critical.shouldAlert).toBe(true)
    expect(countHighRiskHits(['Khách phản ánh tình trạng chặt chém tại bãi biển', 'Tin du lịch bình thường'])).toBe(1)
  })

  it('guards against NaN, Infinity, and negative inputs without emitting NaN/Infinity', () => {
    const guarded = evaluateCrisisMetrics({
      totalCount: Number.NaN,
      negativeCount: Number.POSITIVE_INFINITY,
      currentWindowCount: -5,
      baselineWindowAvg: Number.NEGATIVE_INFINITY,
      negativeThreshold: Number.NaN,
      spikeMultiplier: Number.POSITIVE_INFINITY,
      highRiskKeywordHits: Number.NaN,
    })
    expect(Number.isFinite(guarded.negativeRatio)).toBe(true)
    expect(Number.isFinite(guarded.spikeRatio)).toBe(true)
    expect(guarded.negativeRatio).toBe(0)
    expect(guarded.spikeRatio).toBe(0)
    expect(guarded.preliminaryLevel).toBe(0)
    expect(guarded.shouldAlert).toBe(false)
  })
})
