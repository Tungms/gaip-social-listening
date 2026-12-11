import { afterEach, describe, expect, it } from 'vitest'
import { assignEventClusters, normalizeMention } from '../src/pipeline/normalize.ts'
import { SqliteMentionRepository } from '../src/storage/sqlite-repo.ts'

describe('SqliteMentionRepository', () => {
  let repo: SqliteMentionRepository | undefined

  afterEach(() => {
    repo?.close()
    repo = undefined
  })

  it('deduplicates by canonical URL, supports FTS5 search, and filters dailyPressReport strictly', () => {
    repo = new SqliteMentionRepository(':memory:')

    const m1 = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/phu-quoc-apec.html?utm_source=zalo',
      title: 'Phú Quốc khởi công tuyến đường trục phục vụ APEC 2027',
      content: 'Hạ tầng giao thông Phú Quốc được đầu tư đồng bộ hướng tới APEC.',
      publishedAtRaw: '2026-12-08T09:00:00+07:00',
      metricSource: 'unavailable',
    })

    const m1Dup = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/phu-quoc-apec.html?fbclid=xyz',
      title: 'Phú Quốc khởi công tuyến đường trục phục vụ APEC 2027',
      content: 'Bản trùng URL tracking',
      publishedAtRaw: '2026-12-08T09:00:00+07:00',
      engagementTotal: 120,
      metricSource: 'social_engagement_proxy',
    })

    const m2Irrelevant = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Trang Rao Vặt',
      url: 'https://example.com/ve-may-bay-phu-quoc',
      title: 'Combo vé máy bay Phú Quốc giá rẻ tháng 12',
      content: 'Quảng cáo bán tour đại trà.',
      publishedAtRaw: '2026-12-08T10:00:00+07:00',
    })

    const m3Recycled = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Báo Kiên Giang',
      url: 'https://baokiengiang.vn/dao-lai-su-vu-cu',
      title: 'Nhắc lại sự vụ Phú Quốc năm 2023 không có diễn biến mới',
      content: 'Tin cũ đào lại.',
      publishedAtRaw: '2026-12-09T07:00:00+07:00',
    })

    const m4Social = normalizeMention({
      source: 'apify',
      channelType: 'social',
      publisher: 'Cộng đồng Du lịch Phú Quốc',
      url: 'https://facebook.com/groups/pq/posts/123',
      title: 'Phản ánh giá dịch vụ tại bãi biển Phú Quốc cuối tuần',
      content: 'Du khách chia sẻ trải nghiệm dịch vụ cần cải thiện.',
      publishedAtRaw: '2026-12-09T11:30:00+07:00',
      engagementTotal: 850,
      metricSource: 'social_engagement_proxy',
    })

    assignEventClusters([m1, m1Dup, m2Irrelevant, m3Recycled, m4Social])

    const upsert = repo.upsertMany([m1, m1Dup, m2Irrelevant, m3Recycled, m4Social])
    expect(upsert.inserted).toBe(4)
    expect(upsert.updated + upsert.deduplicated).toBe(1)

    const saved = repo.saveAnalysis([
      {
        id: m1.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'positive',
        crisisLevel: 0,
        topic: 'hạ tầng APEC',
        summary: 'Khởi công tuyến đường phục vụ APEC 2027 tại Phú Quốc.',
      },
      {
        id: m2Irrelevant.id,
        isRelevant: false,
        isOldRecycled: false,
        sentiment: 'neutral',
        crisisLevel: 0,
        topic: 'khác',
        summary: 'Bài quảng cáo vé máy bay, không thuộc trọng tâm.',
      },
      {
        id: m3Recycled.id,
        isRelevant: true,
        isOldRecycled: true,
        sentiment: 'negative',
        crisisLevel: 1,
        topic: 'du lịch dịch vụ',
        summary: 'Đào lại tin cũ năm 2023.',
      },
      {
        id: m4Social.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'negative',
        crisisLevel: 2,
        topic: 'du lịch dịch vụ',
        summary: 'Phản ánh tiêu cực về giá dịch vụ, tương tác cao.',
      },
    ])

    expect(saved.updated).toBe(4)
    expect(saved.highCrisisIds).toEqual([m4Social.id])

    // FTS5 search
    const searchRes = repo.query({ search: 'APEC', onlyRelevant: true, excludeOldRecycled: true })
    expect(searchRes.items.length).toBe(1)
    expect(searchRes.items[0]?.id).toBe(m1.id)

    // Punctuation-only FTS5 query returns 0 rows safely without crashing
    const punctRes = repo.query({ search: ':::' })
    expect(punctRes.items).toHaveLength(0)
    expect(punctRes.stats.totalMatched).toBe(0)

    // Daily press report MUST only include is_relevant = 1 AND is_old_recycled = 0
    const report = repo.dailyPressReport({ dateFrom: '2026-12-08', dateTo: '2026-12-09' })
    expect(report.totals.totalArticles).toBe(2)
    expect(report.totals.positive).toBe(1)
    expect(report.totals.negative).toBe(1)
    expect(report.totals.readCountTotal).toBeNull()
    expect(report.totals.engagementTotal).toBe(970)
    expect(report.totals.tier1Count).toBe(1)
    expect(report.totals.tier3Count).toBe(1)
    expect(report.totals.metricSources).toContain('social_engagement_proxy')
    expect(report.byDate.map(d => d.publishedDate)).toEqual(['2026-12-09', '2026-12-08'])
  })

  it('syncs FTS5 on media_text upsert, keeps null-safe MAX(read_count), and deduplicates cross-source canonical URLs', () => {
    repo = new SqliteMentionRepository(':memory:')

    const fromRss = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/du-an-ha-tang.html?utm_medium=rss',
      title: 'Đầu tư hạ tầng Phú Quốc tăng tốc',
      content: 'Tóm tắt ban đầu.',
      publishedAtRaw: '2026-12-09T09:00:00+07:00',
      readCount: null,
      metricSource: 'unavailable',
    })

    // Same canonical URL coming from a different source (smcc) with readCount & mediaText
    const fromSmcc = normalizeMention({
      source: 'smcc',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/du-an-ha-tang.html?fbclid=track99',
      title: 'Đầu tư hạ tầng Phú Quốc tăng tốc',
      content: 'Tóm tắt ban đầu.',
      mediaText: 'Phụ đề video: Khởi công cảng hành khách quốc tế Hòn Thơm.',
      publishedAtRaw: '2026-12-09T09:00:00+07:00',
      readCount: 4500,
      metricSource: 'smcc_views',
    })

    // Third upsert with readCount: null must NOT wipe existing 4500 read_count
    const laterNullRead = normalizeMention({
      source: 'apify',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/du-an-ha-tang.html',
      title: 'Đầu tư hạ tầng Phú Quốc tăng tốc',
      content: 'Tóm tắt ban đầu.',
      publishedAtRaw: '2026-12-09T09:00:00+07:00',
      readCount: null,
      metricSource: 'unavailable',
    })

    const r1 = repo.upsertMany([fromRss])
    expect(r1.inserted).toBe(1)

    const r2 = repo.upsertMany([fromSmcc])
    expect(r2.inserted).toBe(0)
    expect(r2.updated).toBe(1)

    const r3 = repo.upsertMany([laterNullRead])
    expect(r3.inserted).toBe(0)
    expect(r3.deduplicated).toBe(1)

    const stored = repo.getByIds([fromRss.id])
    expect(stored).toHaveLength(1)
    expect(stored[0]?.readCount).toBe(4500)
    expect(stored[0]?.metricSource).toBe('smcc_views')

    // FTS5 must find the updated media_text
    const ftsHit = repo.query({ search: 'cảng hành khách' })
    expect(ftsHit.items).toHaveLength(1)
    expect(ftsHit.items[0]?.id).toBe(fromRss.id)
  })

  it('supports excludeDateUncertain and Vietnamese Unicode keyword filtering in dailyPressReport', () => {
    repo = new SqliteMentionRepository(':memory:')
    const refNow = new Date('2026-12-09T04:00:00Z')

    const certain = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/dau-tu-ha-tang-pq.html',
      title: 'Đầu tư hạ tầng Phú Quốc đạt kỷ lục',
      content: 'Nội dung về phát triển kinh tế.',
      publishedAtRaw: '2026-12-09T08:00:00+07:00',
    }, refNow)

    const uncertain = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Tuổi Trẻ',
      url: 'https://tuoitre.vn/dau-tu-khong-ro-ngay.html',
      title: 'Đầu tư hạ tầng Phú Quốc chưa rõ ngày đăng',
      content: 'Bài viết không có pubDate.',
      publishedAtRaw: null,
    }, refNow)

    repo.upsertMany([certain, uncertain])
    repo.saveAnalysis([
      {
        id: certain.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'positive',
        crisisLevel: 0,
        topic: 'hạ tầng',
        summary: 'Đầu tư hạ tầng.',
      },
      {
        id: uncertain.id,
        isRelevant: true,
        isOldRecycled: false,
        sentiment: 'neutral',
        crisisLevel: 0,
        topic: 'hạ tầng',
        summary: 'Bài thiếu ngày đăng.',
      },
    ])

    // Default excludeDateUncertain = true + Unicode lowercase keyword "đầu tư" matches "Đầu tư hạ tầng Phú Quốc"
    const excludedReport = repo.dailyPressReport({
      dateFrom: '2026-12-09',
      dateTo: '2026-12-09',
      keywords: ['đầu tư'],
    })
    expect(excludedReport.totals.totalArticles).toBe(1)
    expect(excludedReport.totals.dateUncertainExcluded).toBe(1)

    // excludeDateUncertain = false includes both
    const includedReport = repo.dailyPressReport({
      dateFrom: '2026-12-09',
      dateTo: '2026-12-09',
      keywords: ['đầu tư'],
      excludeDateUncertain: false,
    })
    expect(includedReport.totals.totalArticles).toBe(2)
    expect(includedReport.totals.dateUncertainExcluded).toBe(0)
  })

  it('uses exact contiguous phrase matching for 2-word brand searches like "Sun Group"', () => {
    repo = new SqliteMentionRepository(':memory:')

    const trueMatch = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/sun-group-phu-quoc.html',
      title: 'Tập đoàn Sun Group đầu tư hạ tầng Phú Quốc',
      content: 'Dự án trọng điểm tại đảo Ngọc.',
      publishedAtRaw: '2026-12-11T08:00:00+07:00',
    })
    const falseMatch = normalizeMention({
      source: 'rss_news',
      channelType: 'press',
      publisher: 'Dân Trí',
      url: 'https://dantri.com.vn/sun-art-vingroup.html',
      title: 'Sun Art & Legacy ra mắt cùng Vingroup',
      content: 'Sự kiện nghệ thuật có sự tham gia của nhiều group đối tác.',
      publishedAtRaw: '2026-12-11T08:30:00+07:00',
    })

    repo.upsertMany([trueMatch, falseMatch])

    const res = repo.query({ search: 'Sun Group' })
    expect(res.items).toHaveLength(1)
    expect(res.items[0]?.id).toBe(trueMatch.id)
  })
})
