import { describe, expect, it } from 'vitest'
import { countHighRiskHits, evaluateCrisisMetrics } from '../src/pipeline/crisis-math.ts'
import {
  assignEventClusters,
  canonicalizeUrl,
  inferPublisherTier,
  normalizeMention,
  parsePublishedAt,
  titleOverlapScore,
} from '../src/pipeline/normalize.ts'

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
