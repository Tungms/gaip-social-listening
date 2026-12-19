import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { ApifyAdapter, mapApifyDatasetItem, mapApifyDatasetItems } from '../src/adapters/apify.ts'
import {
  buildGoogleNewsRssUrl,
  matchesKeywordPhrase,
  parseFeedXml,
  RssNewsAdapter,
} from '../src/adapters/rss-news.ts'
import { SmccAdapter } from '../src/adapters/smcc.ts'
import { SocialHeatAdapter } from '../src/adapters/socialheat.ts'
import { assertSafePublicUrl, decodeHtmlEntities, enrichArticleContent } from '../src/pipeline/media.ts'

const SAMPLE_RSS_2 = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>VnExpress</title>
    <item>
      <title><![CDATA[Phú Quốc chuẩn bị hạ tầng đón APEC 2027 &amp; du khách quốc tế]]></title>
      <link>https://vnexpress.net/phu-quoc-apec-2027.html</link>
      <description><![CDATA[<p>Các dự án trọng điểm đang tăng tốc tại Phú Quốc.</p>]]></description>
      <pubDate>Wed, 09 Dec 2026 02:00:00 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[Tuyển dụng nhân viên bán vé máy bay Phú Quốc]]></title>
      <link>https://vnexpress.net/tuyen-dung-phu-quoc.html</link>
      <description><![CDATA[<p>Tin tuyển dụng.</p>]]></description>
      <pubDate>Wed, 09 Dec 2026 02:30:00 GMT</pubDate>
    </item>
  </channel>
</rss>`

const SAMPLE_ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>VietnamPlus</title>
  <entry>
    <title>Hội nghị xúc tiến đầu tư APEC tại Kiên Giang</title>
    <link rel="self" href="https://www.vietnamplus.vn/self-link" />
    <link rel="alternate" href="https://www.vietnamplus.vn/apec-kien-giang.vnp" />
    <updated>2026-12-09T09:00:00+07:00</updated>
    <summary>Thảo luận tiến độ hạ tầng APEC.</summary>
  </entry>
</feed>`

const SAMPLE_GNEWS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Phú Quốc đón lượng khách kỷ lục dịp lễ - Tuổi Trẻ</title>
      <link>https://news.google.com/rss/articles/CBMi123</link>
      <description>Khách quốc tế đến Phú Quốc tăng mạnh.</description>
      <pubDate>Wed, 09 Dec 2026 03:00:00 GMT</pubDate>
      <source url="https://tuoitre.vn">Tuổi Trẻ</source>
    </item>
  </channel>
</rss>`

describe('RSS & Atom XML parser + Adapter', () => {
  it('parses RSS 2.0, Atom alternate <link>, split CDATA, and strips Google News - <Publisher> suffix even with <source>', () => {
    const rss = parseFeedXml(SAMPLE_RSS_2, { name: 'VnExpress', tier: 1 })
    expect(rss).toHaveLength(2)
    expect(rss[0]?.title).toBe('Phú Quốc chuẩn bị hạ tầng đón APEC 2027 & du khách quốc tế')
    expect(rss[0]?.publisherTier).toBe(1)
    expect(rss[0]?.metricSource).toBe('unavailable')

    const atom = parseFeedXml(SAMPLE_ATOM, { name: 'VietnamPlus', tier: 1 })
    expect(atom).toHaveLength(1)
    expect(atom[0]?.url).toBe('https://www.vietnamplus.vn/apec-kien-giang.vnp')

    const gnews = parseFeedXml(SAMPLE_GNEWS, { name: 'Google News VN', isGoogleNews: true })
    expect(gnews).toHaveLength(1)
    expect(gnews[0]?.publisher).toBe('Tuổi Trẻ')
    expect(gnews[0]?.title).toBe('Phú Quốc đón lượng khách kỷ lục dịp lễ')
    expect(gnews[0]?.publisherTier).toBe(1)

    // Split CDATA blocks inside one tag
    const splitCdataXml = `<rss><channel><item>
      <title><![CDATA[Phú Quốc ]]><![CDATA[APEC 2027]]></title>
      <link>https://vnexpress.net/split-cdata.html</link>
      <description><![CDATA[Đoạn 1 ]]>và<![CDATA[ Đoạn 2]]></description>
    </item></channel></rss>`
    const splitItems = parseFeedXml(splitCdataXml, { name: 'VnExpress', tier: 1 })
    expect(splitItems).toHaveLength(1)
    expect(splitItems[0]?.title).toBe('Phú Quốc APEC 2027')
    expect(splitItems[0]?.content).toBe('Đoạn 1 và Đoạn 2')
  })

  it('filters by keywords, excludeKeywords, and sinceHours with dd/MM/yyyy dates via mocked fetch', async () => {
    const nowVn = new Date(Date.now() + 7 * 3600 * 1000)
    const dd = String(nowVn.getUTCDate()).padStart(2, '0')
    const mm = String(nowVn.getUTCMonth() + 1).padStart(2, '0')
    const yyyy = nowVn.getUTCFullYear()
    const todayDdMmYyyy = `${dd}/${mm}/${yyyy} 08:00`

    const vnDateRss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
      <item>
        <title>Phú Quốc đón sóng đầu tư mới</title>
        <link>https://vnexpress.net/moi.html</link>
        <description>Tin mới hôm nay.</description>
        <pubDate>${todayDdMmYyyy}</pubDate>
      </item>
      <item>
        <title>Phú Quốc tin cũ năm 2020</title>
        <link>https://vnexpress.net/cu.html</link>
        <description>Tin rất cũ.</description>
        <pubDate>01/01/2020 08:00</pubDate>
      </item>
      <item>
        <title>Tuyển dụng tại Phú Quốc</title>
        <link>https://vnexpress.net/tuyen-dung.html</link>
        <description>Tin tuyển dụng.</description>
        <pubDate>${todayDdMmYyyy}</pubDate>
      </item>
    </channel></rss>`

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes('vnexpress')) {
        return new Response(vnDateRss, { status: 200 })
      }
      return new Response('<rss><channel></channel></rss>', { status: 200 })
    }

    const adapter = new RssNewsAdapter(
      [{ name: 'VnExpress', url: 'https://vnexpress.net/rss/thoi-su.rss', tier: 1 }],
      mockFetch,
    )
    const res = await adapter.fetch({
      keywords: ['Phú Quốc'],
      excludeKeywords: ['tuyển dụng'],
      sinceHours: 48,
      limit: 20,
    })
    expect(res.items).toHaveLength(1)
    expect(res.items[0]?.url).toBe('https://vnexpress.net/moi.html')
  })

  it('tightens 1-2 word brand phrase matching and quotes 2-word Google News RSS queries while keeping 3+ word contextual matching', () => {
    const norm = (s: string) => s.toLowerCase().normalize('NFC')

    // 2-word brand phrase: contiguous whole-word match only
    expect(matchesKeywordPhrase(norm('Tập đoàn Sun Group đầu tư hạ tầng Phú Quốc'), 'Sun Group')).toBe(true)
    expect(matchesKeywordPhrase(norm('Sun Art & Legacy ra mắt cùng Vingroup'), 'Sun Group')).toBe(false)
    expect(matchesKeywordPhrase(norm('Samsung công bố chiến lược group mới'), 'Sun Group')).toBe(false)
    expect(matchesKeywordPhrase(norm('Hội nghị APEC 2027 tại đảo Ngọc'), 'APEC 2027')).toBe(true)
    expect(matchesKeywordPhrase(norm('APEC thảo luận tầm nhìn đến 2027'), 'APEC 2027')).toBe(false)

    // 3+ word contextual incident phrase: allows non-contiguous whole-word tokens
    expect(matchesKeywordPhrase(norm('Quán ăn chặt chém du khách tại Phú Quốc'), 'Phú Quốc chặt chém')).toBe(true)
    expect(matchesKeywordPhrase(norm('Du lịch Phú Quốc đắt đỏ dịp lễ'), 'du lịch Phú Quốc đắt đỏ')).toBe(true)

    // buildGoogleNewsRssUrl quotes 2-word brand/entity phrases without operators
    expect(buildGoogleNewsRssUrl('Sun Group')).toContain('q=%22Sun%20Group%22')
    expect(buildGoogleNewsRssUrl('Phú Quốc')).toContain(`q=${encodeURIComponent('"Phú Quốc"')}`)
    expect(buildGoogleNewsRssUrl('Phú Quốc when:14d')).not.toContain('%22')
    expect(buildGoogleNewsRssUrl('Phú Quốc chặt chém')).not.toContain('%22')
  })
})

describe('media pipeline security & HTML entity decoding', () => {
  it('blocks SSRF targets: 127.0.0.1, 169.254.169.254, file://, and 302 redirect to loopback', async () => {
    await expect(assertSafePublicUrl('http://127.0.0.1/admin')).rejects.toThrow(/SSRF|loopback/i)
    await expect(assertSafePublicUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/SSRF|metadata/i)
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow(/Giao thức/i)

    const ctx = new Context()
    const redirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:8080/internal' },
      })

    await expect(
      enrichArticleContent(ctx, 'https://vnexpress.net/redirect-test', undefined, redirectFetch),
    ).rejects.toThrow(/SSRF|loopback/i)
  })

  it('decodes HTML entities safely without crashing on out-of-range Unicode code points', () => {
    expect(decodeHtmlEntities('A &amp; B &#65; &#x42;')).toBe('A & B A B')
    expect(decodeHtmlEntities('Invalid &#99999999; and &#x110000; stay safe')).toBe(
      'Invalid &#99999999; and &#x110000; stay safe',
    )
  })

  it('rejects HTTP 403, binary PNG/PDF payloads, and Google News stub pages', async () => {
    const ctx = new Context()

    // HTTP 403
    const fetch403: typeof fetch = async () => new Response('Forbidden', { status: 403 })
    await expect(
      enrichArticleContent(ctx, 'https://vnexpress.net/blocked', undefined, fetch403),
    ).rejects.toThrow(/HTTP 403/)

    // Binary PNG magic bytes even if content-type is omitted
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const fetchPng: typeof fetch = async () => new Response(pngBytes, { status: 200 })
    await expect(
      enrichArticleContent(ctx, 'https://vnexpress.net/image', undefined, fetchPng),
    ).rejects.toThrow(/nhị phân/i)

    // Binary PDF content-type
    const fetchPdf: typeof fetch = async () =>
      new Response('%PDF-1.7 binary', { status: 200, headers: { 'content-type': 'application/pdf' } })
    await expect(
      enrichArticleContent(ctx, 'https://vnexpress.net/doc.pdf', undefined, fetchPdf),
    ).rejects.toThrow(/không được hỗ trợ/i)

    // Google News stub returning "Google News"
    const fetchGnewsStub: typeof fetch = async () =>
      new Response('<html><head><title>Google News</title></head><body>Google News</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    await expect(
      enrichArticleContent(ctx, 'https://news.google.com/rss/articles/CBMi123', undefined, fetchGnewsStub),
    ).rejects.toThrow(/Google News/i)
  })
})

describe('Apify, SMCC & SocialHeat adapters', () => {
  afterEach(() => {
    delete process.env.TEST_APIFY_TOKEN
    delete process.env.TEST_SMCC_KEY
    delete process.env.TEST_SOCIALHEAT_KEY
  })

  it('skips Apify gracefully when APIFY_API_TOKEN is missing', async () => {
    const ctx = new Context()
    const adapter = new ApifyAdapter(ctx, { apifyTokenEnv: 'APIFY_API_TOKEN_MISSING_TEST', apifyActorIds: [], apifyManualEnabled: true, apifyMaxChargeUsd: 0.25, apifyTimeoutSecs: 30, apifyMaxItems: 10 })
    const res = await adapter.fetch({ keywords: ['Phú Quốc'], sinceHours: 24, limit: 10, apifyManual: true })
    expect(res.skipped).toBe(true)
    expect(res.items).toHaveLength(0)
    expect(res.warning).toContain('APIFY_API_TOKEN_MISSING_TEST')
  })

  it('maps Apify social dataset items with array subtitles, comma numbers, null timestamp, and expands organicResults[]', () => {
    const mapped = mapApifyDatasetItem(
      {
        id: 'vid_1',
        webVideoUrl: 'https://www.tiktok.com/@user/video/1',
        text: 'Trải nghiệm du lịch Phú Quốc mùa cao điểm',
        subtitles: [{ text: 'Hôm nay mình đi cáp treo Hòn Thơm.' }, 'Khách rất đông vui.'],
        diggCount: '1,200',
        commentCount: 85,
        shareCount: 40,
        playCount: '15,000',
        authorMeta: { name: 'TravelVloggerVN' },
        timestamp: null,
      },
      'clockworks~tiktok-scraper',
    )
    expect(mapped).not.toBeNull()
    expect(mapped?.channelType).toBe('social')
    expect(mapped?.mediaType).toBe('video')
    expect(mapped?.mediaText).toContain('cáp treo Hòn Thơm')
    expect(mapped?.mediaText).toContain('Khách rất đông vui.')
    expect(mapped?.engagementTotal).toBe(16325)
    expect(mapped?.publishedAtRaw).toBeNull()
    expect(mapped?.metricSource).toBe('social_engagement_proxy')

    const organic = mapApifyDatasetItems(
      {
        organicResults: [
          {
            title: 'Phú Quốc chuẩn bị APEC',
            url: 'https://vnexpress.net/apec-1.html',
            description: 'Mô tả 1',
            siteName: 'VnExpress',
          },
          {
            title: 'Du lịch Phú Quốc tăng trưởng',
            url: 'https://tuoitre.vn/pq-2.html',
            snippet: 'Mô tả 2',
          },
        ],
      },
      'apify~google-search-scraper',
    )
    expect(organic).toHaveLength(2)
    expect(organic[0]?.publisher).toBe('VnExpress')
    expect(organic[1]?.publisher).toBe('tuoitre.vn')
  })

  it('blocks concurrent requests even with an Apify token configured', async () => {
    process.env.TEST_APIFY_TOKEN = 'apify_secret_xyz'
    const ctx = new Context()
    let capturedUrl = ''
    let capturedAuth = ''

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input)
      const headers = new Headers(init?.headers)
      capturedAuth = headers.get('authorization') ?? ''
      return new Response(
        JSON.stringify([
          {
            organicResults: [
              { title: 'Tin Phú Quốc', url: 'https://vnexpress.net/pq-1.html', description: 'Chi tiết' },
            ],
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }

    const adapter = new ApifyAdapter(
      ctx,
      { apifyTokenEnv: 'TEST_APIFY_TOKEN', apifyActorIds: ['apify/google-search-scraper'] },
      mockFetch,
    )
    const [res, second] = await Promise.all([
      adapter.fetch({ keywords: ['Phú Quốc'], sinceHours: 24, limit: 10 }),
      adapter.fetch({ keywords: ['Phú Quốc'], sinceHours: 24, limit: 10 }),
    ])
    expect(capturedAuth).toBe('')
    expect(capturedUrl).toBe('')
    expect(res.skipped).toBe(true)
    expect(second.skipped).toBe(true)
    expect(res.items).toHaveLength(0)
  })

  it.each(['PAY_PER_EVENT', 'PRICE_PER_DATASET_ITEM', 'FREE'])('verifies Free account and applies limits for %s', async (pricingModel) => {
    process.env.TEST_APIFY_TOKEN = 'test-token'
    const calls: Array<{ url: string; auth: string }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      calls.push({ url, auth: new Headers(init?.headers).get('authorization') ?? '' })
      if (url.endsWith('/users/me')) return Response.json({ data: { plan: { tier: 'FREE', monthlyBasePriceUsd: 0 }, isPaying: false } })
      if (init?.method !== 'POST') return Response.json({ data: { pricingInfos: [{ startedAt: '2020-01-01T00:00:00Z', pricingModel }] } })
      return Response.json([{ url: 'https://example.com/post', text: 'Sun Group' }])
    }
    const adapter = new ApifyAdapter(new Context(), { apifyTokenEnv: 'TEST_APIFY_TOKEN', apifyActorIds: ['a/b'], apifyManualEnabled: true, apifyMaxChargeUsd: 0.25, apifyTimeoutSecs: 30, apifyMaxItems: 4 }, mockFetch)
    const res = await adapter.fetch({ keywords: ['Sun'], sinceHours: 24, limit: 50, apifyManual: true })
    expect(res.items).toHaveLength(1)
    expect(calls).toHaveLength(3)
    expect(calls.every(c => c.auth === 'Bearer test-token' && !c.url.includes('test-token'))).toBe(true)
    const url = new URL(calls[2]!.url)
    expect(url.searchParams.get('timeout')).toBe('30')
    expect(url.searchParams.get('limit')).toBe('4')
    expect(url.searchParams.get('maxItems')).toBe(pricingModel === 'PRICE_PER_DATASET_ITEM' ? '4' : null)
    expect(url.searchParams.get('maxTotalChargeUsd')).toBe(pricingModel === 'FREE' ? null : '0.25')
  })

  it('reads the saved credential reference for a manual run', async () => {
    const ctx = new Context()
    const stored = new Map<string, string>()
    const credentials = {
      async set(ref: string, value: string) { stored.set(ref, value) },
      async resolve(ref: string) { const value = stored.get(ref); return value ? { value, source: 'memory' } : undefined },
    }
    ctx.provide('credentials', credentials as never)
    await credentials.set('APIFY_API_TOKEN', 'fake-token-from-ui')
    const authorizations: string[] = []
    const mockFetch: typeof fetch = async (input, init) => {
      authorizations.push(new Headers(init?.headers).get('authorization') ?? '')
      if (String(input).endsWith('/users/me')) return Response.json({ data: { plan: { tier: 'FREE', monthlyBasePriceUsd: 0 }, isPaying: false } })
      if (init?.method !== 'POST') return Response.json({ data: { pricingInfos: [{ startedAt: '2020-01-01T00:00:00Z', pricingModel: 'FREE' }] } })
      return Response.json([])
    }
    const adapter = new ApifyAdapter(ctx, { apifyTokenEnv: 'APIFY_API_TOKEN', apifyActorIds: ['a/b'], apifyManualEnabled: true, apifyMaxChargeUsd: 0.25, apifyTimeoutSecs: 30, apifyMaxItems: 4 }, mockFetch)
    const result = await adapter.fetch({ keywords: ['Sun'], sinceHours: 24, limit: 10, apifyManual: true })
    expect(result.skipped).toBeUndefined()
    expect(authorizations).toEqual(Array(3).fill('Bearer fake-token-from-ui'))
    expect(JSON.stringify(result)).not.toContain('fake-token-from-ui')
    await ctx.fiber.dispose()
  })

  it.each(['paid', 'missing', 'failure', 'unknown-price'])('does not start an Actor when verification is %s', async (caseName) => {
    process.env.TEST_APIFY_TOKEN = 'test-token'
    let started = false
    const mockFetch: typeof fetch = async (input, init) => {
      if (init?.method === 'POST') { started = true; return Response.json([]) }
      if (caseName === 'failure') throw new Error('test-token')
      if (String(input).endsWith('/users/me')) return Response.json(caseName === 'missing' ? {} : { data: { plan: { tier: caseName === 'paid' ? 'PERSONAL' : 'FREE', monthlyBasePriceUsd: 0 }, isPaying: false } })
      return Response.json({ data: { pricingInfos: [{ startedAt: '2020-01-01T00:00:00Z', pricingModel: 'UNKNOWN' }] } })
    }
    const adapter = new ApifyAdapter(new Context(), { apifyTokenEnv: 'TEST_APIFY_TOKEN', apifyActorIds: ['a/b'], apifyManualEnabled: true, apifyMaxChargeUsd: 0.25, apifyTimeoutSecs: 30, apifyMaxItems: 4 }, mockFetch)
    const res = await adapter.fetch({ keywords: ['Sun'], sinceHours: 24, limit: 10, apifyManual: true })
    expect(res.skipped).toBe(true)
    expect(res.warning).not.toContain('test-token')
    expect(started).toBe(false)
  })

  it('checks the Free account and pricing separately for concurrent manual runs', async () => {
    process.env.TEST_APIFY_TOKEN = 'test-token'
    let accounts = 0
    let prices = 0
    let starts = 0
    const mockFetch: typeof fetch = async (input, init) => {
      if (String(input).endsWith('/users/me')) { accounts++; return Response.json({ data: { plan: { tier: 'FREE', monthlyBasePriceUsd: 0 }, isPaying: false } }) }
      if (init?.method !== 'POST') { prices++; return Response.json({ data: { pricingInfos: [{ startedAt: '2020-01-01T00:00:00Z', pricingModel: 'PAY_PER_EVENT' }] } }) }
      starts++
      return Response.json([])
    }
    const adapter = new ApifyAdapter(new Context(), { apifyTokenEnv: 'TEST_APIFY_TOKEN', apifyActorIds: ['a/b'], apifyManualEnabled: true, apifyMaxChargeUsd: 0.25, apifyTimeoutSecs: 30, apifyMaxItems: 4 }, mockFetch)
    const req = { keywords: ['Sun'], sinceHours: 24, limit: 10, apifyManual: true }
    await Promise.all([adapter.fetch(req), adapter.fetch(req)])
    expect([accounts, prices, starts]).toEqual([2, 2, 2])
  })

  it('reports unconfigured status, preserves baseUrl path prefix, and wraps network/JSON errors for SMCC and SocialHeat', async () => {
    const ctx = new Context()
    const smccUnset = new SmccAdapter(ctx, { smccKeyEnv: 'SMCC_API_KEY_UNSET_TEST', smccBaseUrl: '' })
    const shUnset = new SocialHeatAdapter(ctx, { socialheatKeyEnv: 'SOCIALHEAT_API_KEY_UNSET_TEST', socialheatBaseUrl: '' })

    const r1 = await smccUnset.fetch({ keywords: ['APEC'], sinceHours: 24, limit: 10 })
    const r2 = await shUnset.fetch({ keywords: ['APEC'], sinceHours: 24, limit: 10 })
    expect(r1.skipped).toBe(true)
    expect(r2.skipped).toBe(true)

    process.env.TEST_SMCC_KEY = 'smcc_key_1'
    process.env.TEST_SOCIALHEAT_KEY = 'sh_key_1'

    let smccRequestedUrl = ''
    const smccBadJsonFetch: typeof fetch = async (input) => {
      smccRequestedUrl = String(input)
      return new Response('{invalid-json', { status: 200 })
    }
    const smcc = new SmccAdapter(
      ctx,
      { smccKeyEnv: 'TEST_SMCC_KEY', smccBaseUrl: 'https://api.smcc.vn/partner/api/' },
      smccBadJsonFetch,
    )
    const smccRes = await smcc.fetch({ keywords: ['APEC'], sinceHours: 24, limit: 10 })
    expect(smccRequestedUrl).toBe('https://api.smcc.vn/partner/api/v1/mentions/search')
    expect(smccRes.items).toHaveLength(0)
    expect(smccRes.warning).toContain('SMCC.vn lỗi kết nối/phản hồi')

    let shRequestedUrl = ''
    const shNetErrFetch: typeof fetch = async (input) => {
      shRequestedUrl = String(input)
      throw new Error('ECONNRESET')
    }
    const sh = new SocialHeatAdapter(
      ctx,
      { socialheatKeyEnv: 'TEST_SOCIALHEAT_KEY', socialheatBaseUrl: 'https://api.socialheat.io/enterprise/proxy' },
      shNetErrFetch,
    )
    const shRes = await sh.fetch({ keywords: ['APEC'], sinceHours: 24, limit: 10 })
    expect(shRequestedUrl).toBe('https://api.socialheat.io/enterprise/proxy/v1/mentions/search')
    expect(shRes.items).toHaveLength(0)
    expect(shRes.warning).toContain('ECONNRESET')
  })
})
