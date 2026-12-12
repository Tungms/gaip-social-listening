import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  decodeGoogleNewsUrl,
  resetGoogleDecodeState,
  extractArticle,
  fetchArticle,
  fullTextOf,
  isGoogleNewsLink,
  parseBatchExecuteUrl,
} from '../src/pipeline/article-text.ts'

const PARAGRAPH =
  'Hành khách phản ánh phải chờ hơn hai giờ tại nhà ga trong dịp cao điểm, nhiều chuyến bay bị chậm do thời tiết xấu.'
const BODY = Array.from({ length: 4 }, () => `<p>${PARAGRAPH}</p>`).join('\n')

function html(body: string, head = ''): string {
  return `<html><head>${head}</head><body><nav><p>Trang chủ</p></nav><article>${body}</article><footer><p>Liên hệ</p></footer></body></html>`
}

function respond(text: string, init: ResponseInit = {}): Response {
  return new Response(text, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init })
}

describe('article text extraction', () => {
  it('reads articleBody from JSON-LD when present', () => {
    const ld = JSON.stringify({ '@type': 'NewsArticle', articleBody: PARAGRAPH.repeat(3), datePublished: '2026-12-09T09:00:00+07:00' })
    const result = extractArticle(html('', `<script type="application/ld+json">${ld}</script>`))
    expect(result.text).toContain('phải chờ hơn hai giờ')
    expect(result.publishedAt).toBe('2026-12-09T09:00:00+07:00')
  })

  it('falls back to the largest cluster of paragraphs and ignores navigation text', () => {
    const result = extractArticle(html(BODY))
    expect(result.text).toContain('phải chờ hơn hai giờ')
    expect(result.text).not.toContain('Trang chủ')
    expect(result.text).not.toContain('Liên hệ')
  })

  it('counts stored text as full text only above the minimum length', () => {
    expect(fullTextOf({ mediaText: 'ngắn' })).toBe('')
    expect(fullTextOf({ mediaText: PARAGRAPH.repeat(4) })).not.toBe('')
  })
})

const instant = async (): Promise<void> => {}
beforeEach(resetGoogleDecodeState)

describe('Google News link decoding', () => {
  it('retries a rate-limited decode after a pause and then succeeds', async () => {
    const inner = JSON.stringify(['garturlres', 'https://vnexpress.net/bai-goc-2.html', 1])
    const batch = `)]}'\n\n${JSON.stringify([['wrb.fr', 'Fbv4je', inner, null, null, null, 'generic']])}\n`
    let posts = 0
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://news.google.com/rss/articles/')) {
        return respond('<c-wiz><div data-n-a-sg="SIG" data-n-a-ts="123"></div></c-wiz>')
      }
      posts += 1
      return posts === 1 ? new Response('slow down', { status: 429 }) : respond(batch)
    }) as unknown as typeof fetch
    const sleep = vi.fn(instant)
    expect(await decodeGoogleNewsUrl('https://news.google.com/rss/articles/CBMiretry', { fetchImpl, sleep })).toBe(
      'https://vnexpress.net/bai-goc-2.html',
    )
    expect(posts).toBe(2)
    expect(sleep).toHaveBeenCalledWith(2000)
  })

  it('gives up with a rate-limit message after the retries are used', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith('https://news.google.com/rss/articles/')
        ? respond('<c-wiz><div data-n-a-sg="SIG" data-n-a-ts="123"></div></c-wiz>')
        : new Response('no', { status: 429 }),
    ) as unknown as typeof fetch
    await expect(
      decodeGoogleNewsUrl('https://news.google.com/rss/articles/CBMilimit', { fetchImpl, sleep: instant }),
    ).rejects.toThrow('HTTP 429')
    // The pause now fails later decodes at once, without another request to Google.
    const calls = (fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls.length
    await expect(
      decodeGoogleNewsUrl('https://news.google.com/rss/articles/CBMinext', { fetchImpl, sleep: instant }),
    ).rejects.toThrow('HTTP 429')
    expect((fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(calls)
  })

  it('recognizes only news.google.com article links', () => {
    expect(isGoogleNewsLink('https://news.google.com/rss/articles/CBMiabc?oc=5')).toBe(true)
    expect(isGoogleNewsLink('https://example.com/rss/articles/abc')).toBe(false)
    expect(isGoogleNewsLink('not a url')).toBe(false)
  })

  it('parses the publisher address from a batchexecute response', () => {
    const inner = JSON.stringify(['garturlres', 'https://vnexpress.net/bai-goc-1.html', 1])
    const raw = `)]}'\n\n${JSON.stringify([['wrb.fr', 'Fbv4je', inner, null, null, null, 'generic']])}\n`
    expect(parseBatchExecuteUrl(raw)).toBe('https://vnexpress.net/bai-goc-1.html')
    expect(parseBatchExecuteUrl('rác')).toBeNull()
  })

  it('decodes through the page signature and downloads the original article', async () => {
    const inner = JSON.stringify(['garturlres', 'https://vnexpress.net/bai-goc-1.html', 1])
    const batch = `)]}'\n\n${JSON.stringify([['wrb.fr', 'Fbv4je', inner, null, null, null, 'generic']])}\n`
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://news.google.com/rss/articles/')) {
        return respond('<c-wiz><div data-n-a-sg="SIG" data-n-a-ts="123"></div></c-wiz>')
      }
      if (url.includes('batchexecute')) return respond(batch)
      if (url === 'https://vnexpress.net/bai-goc-1.html') return respond(html(BODY))
      return new Response('not found', { status: 404 })
    }) as unknown as typeof fetch

    expect(await decodeGoogleNewsUrl('https://news.google.com/rss/articles/CBMiabc', { fetchImpl, sleep: instant })).toBe(
      'https://vnexpress.net/bai-goc-1.html',
    )
    const article = await fetchArticle('https://news.google.com/rss/articles/CBMiabc', { fetchImpl, sleep: instant })
    expect(article.finalUrl).toBe('https://vnexpress.net/bai-goc-1.html')
    expect(article.text).toContain('phải chờ hơn hai giờ')
  })

  it('reports a stub or blocked page instead of storing it as the article', async () => {
    const fetchImpl = vi.fn(async () => respond(html('<p>Vui lòng đăng nhập để đọc tiếp.</p>'))) as unknown as typeof fetch
    await expect(fetchArticle('https://vnexpress.net/chan', { fetchImpl })).rejects.toThrow(/không trả nội dung/)
  })

  it('refuses private and loopback addresses', async () => {
    const fetchImpl = vi.fn(async () => respond(html(BODY))) as unknown as typeof fetch
    await expect(fetchArticle('http://127.0.0.1/admin', { fetchImpl })).rejects.toThrow()
    await expect(fetchArticle('http://169.254.169.254/latest', { fetchImpl })).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
