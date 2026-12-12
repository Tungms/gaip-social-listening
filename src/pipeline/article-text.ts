import { assertSafePublicUrl, decodeHtmlEntities, isBinaryPayload, readResponseBytesLimited } from './media.ts'

/** Longest article body kept per article; matches the limit of the `listening_enrich_article` tool. */
export const MAX_ARTICLE_CHARS = 12_000
/** Shorter extracted text is treated as a failed extraction (cookie wall, paywall or stub page). */
export const MIN_ARTICLE_CHARS = 200
/** Stored text at least this long counts as the article's full text. */
export const FULL_TEXT_MIN_CHARS = 300

const FETCH_TIMEOUT_MS = 12_000
const MAX_REDIRECTS = 5
const MAX_BYTES = 3 * 1024 * 1024
const USER_AGENT = 'Mozilla/5.0 (compatible; GAIP-SocialListening/0.5)'
const MAX_PARAGRAPH_GAP = 3000

export interface ArticleFetchOptions {
  fetchImpl: typeof fetch
  signal?: AbortSignal
  /** Waits between Google News decode calls and retries; tests pass an instant stub. */
  sleep?: (ms: number) => Promise<void>
}

const GOOGLE_DECODE_GAP_MS = 800
const GOOGLE_DECODE_RETRY_MS = [2000, 5000]
const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** Tail of the queue that serialises Google News decodes so parallel workers do not trip its rate limit. */
let googleDecodeQueue: Promise<unknown> = Promise.resolve()
const GOOGLE_BLOCK_MS = 90_000
/** Epoch ms until which decodes fail at once because Google kept answering HTTP 429. */
let googleBlockedUntil = 0

/** Clears the rate-limit pause and the decode queue; tests call it between cases. */
export function resetGoogleDecodeState(): void {
  googleBlockedUntil = 0
  googleDecodeQueue = Promise.resolve()
}

export interface FetchedArticle {
  /** Address the text was read from (after decoding a Google News link and following redirects). */
  finalUrl: string
  text: string
  title?: string
  publisher?: string
  publishedAt?: string
}

export function isGoogleNewsLink(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.hostname.toLowerCase() === 'news.google.com' && /\/(rss\/)?articles\//.test(parsed.pathname)
  } catch {
    return false
  }
}

/** The stored text counts as full text only when it is long enough to be an article body. */
export function fullTextOf(mention: { mediaText: string }): string {
  return mention.mediaText.trim().length >= FULL_TEXT_MIN_CHARS ? mention.mediaText.trim() : ''
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

async function readText(response: Response): Promise<string> {
  const { bytes } = await readResponseBytesLimited(response, MAX_BYTES)
  if (isBinaryPayload(bytes)) throw new Error('Phản hồi là dữ liệu nhị phân, không phải trang bài viết.')
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

async function fetchHtml(
  startUrl: string,
  options: ArticleFetchOptions,
): Promise<{ html: string; finalUrl: string }> {
  const skipDnsLookup = options.fetchImpl !== fetch
  const signal = withTimeout(options.signal, FETCH_TIMEOUT_MS)
  let current = startUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertSafePublicUrl(current, false, { skipDnsLookup })
    const res = await options.fetchImpl(current, {
      signal,
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml' },
    })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) throw new Error(`Phản hồi HTTP ${res.status} thiếu địa chỉ chuyển hướng.`)
      current = new URL(location, current).toString()
      continue
    }
    if (!res.ok) throw new Error(`Máy chủ báo chí trả về HTTP ${res.status}.`)
    return { html: await readText(res), finalUrl: current }
  }
  throw new Error('Quá nhiều lần chuyển hướng khi tải bài viết.')
}

/**
 * Resolves a Google News article link to the publisher's address. Google serves a page carrying a
 * signature and timestamp for the article; posting them to its public `batchexecute` endpoint
 * returns the original address. No account or API key is involved.
 */
export function decodeGoogleNewsUrl(url: string, options: ArticleFetchOptions): Promise<string> {
  const sleep = options.sleep ?? defaultSleep
  const run = googleDecodeQueue.then(async () => {
    if (Date.now() < googleBlockedUntil) {
      throw new Error('Google News đang giới hạn tốc độ (HTTP 429); thử lại sau ít phút.')
    }
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await decodeGoogleNewsUrlOnce(url, options)
      } catch (error) {
        const retryMs = GOOGLE_DECODE_RETRY_MS[attempt]
        if (!(error instanceof GoogleRateLimitError)) throw error
        if (retryMs === undefined) {
          googleBlockedUntil = Date.now() + GOOGLE_BLOCK_MS
          throw error
        }
        await sleep(retryMs)
      }
    }
  })
  googleDecodeQueue = run.then(
    () => sleep(GOOGLE_DECODE_GAP_MS),
    () => sleep(GOOGLE_DECODE_GAP_MS),
  )
  return run
}

/** Google answered HTTP 429; the decode may succeed after a pause. */
class GoogleRateLimitError extends Error {}

async function decodeGoogleNewsUrlOnce(url: string, options: ArticleFetchOptions): Promise<string> {
  const id = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
  if (!id) throw new Error('Link Google News không có mã bài.')
  const page = await fetchHtml(
    `https://news.google.com/rss/articles/${encodeURIComponent(id)}?hl=vi&gl=VN&ceid=VN:vi`,
    options,
  )
  const signature = /data-n-a-sg="([^"]+)"/.exec(page.html)?.[1]
  const timestamp = /data-n-a-ts="([^"]+)"/.exec(page.html)?.[1]
  if (!signature || !timestamp) throw new Error('Google News không trả thông tin để giải mã link bài gốc.')

  const inner = JSON.stringify([
    'garturlreq',
    [['X', 'X', ['X', 'X'], null, null, 1, 1, 'VN:vi', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
    id,
    Number(timestamp),
    signature,
  ])
  const body = `f.req=${encodeURIComponent(JSON.stringify([[['Fbv4je', inner, null, 'generic']]]))}`
  const res = await options.fetchImpl('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST',
    signal: withTimeout(options.signal, FETCH_TIMEOUT_MS),
    headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body,
  })
  if (res.status === 429) throw new GoogleRateLimitError('Google News đang giới hạn tốc độ (HTTP 429); thử lại sau ít phút.')
  if (!res.ok) throw new Error(`Google News trả về HTTP ${res.status} khi giải mã link.`)
  const resolved = parseBatchExecuteUrl(await res.text())
  if (!resolved) throw new Error('Không giải mã được link bài gốc từ Google News.')
  return resolved
}

/** Reads the address out of a `batchexecute` reply: `[["wrb.fr","Fbv4je","[\"garturlres\",\"<url>\",1]"]]`. */
export function parseBatchExecuteUrl(raw: string): string | null {
  for (const line of raw.split('\n')) {
    if (!line.startsWith('[[')) continue
    try {
      const outer = JSON.parse(line) as unknown
      const first = Array.isArray(outer) ? (outer[0] as unknown) : undefined
      const payload = Array.isArray(first) ? (first[2] as unknown) : undefined
      if (typeof payload !== 'string') continue
      const inner = JSON.parse(payload) as unknown
      if (
        Array.isArray(inner) &&
        inner[0] === 'garturlres' &&
        typeof inner[1] === 'string' &&
        /^https?:\/\//.test(inner[1])
      ) {
        return inner[1]
      }
    } catch {
      // A non-JSON line (length prefix or trailer) is skipped; the next line may hold the payload.
    }
  }
  return null
}

function stripTags(fragment: string): string {
  return decodeHtmlEntities(fragment.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function findString(node: unknown, key: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findString(child, key)
      if (found) return found
    }
    return undefined
  }
  const record = node as Record<string, unknown>
  const own = record[key]
  if (typeof own === 'string' && own.trim().length > 0) return own
  for (const value of Object.values(record)) {
    const found = findString(value, key)
    if (found) return found
  }
  return undefined
}

function metaContent(html: string, key: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase()
    if (name !== key) continue
    const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag)
    const value = decodeHtmlEntities(content?.[1] ?? content?.[2] ?? '').trim()
    if (value) return value
  }
  return undefined
}

const EXCLUDED_PARAGRAPH_CLASS = /related|box-category|trimline|expire|hidden|txtalert|comment|copyright/i

interface Paragraph {
  start: number
  end: number
  text: string
}

function collectParagraphs(html: string): Paragraph[] {
  const out: Paragraph[] = []
  let cursor = 0
  while (cursor < html.length) {
    const open = html.indexOf('<p', cursor)
    if (open === -1) break
    const afterName = html[open + 2]
    if (afterName !== '>' && afterName !== ' ' && afterName !== '\n' && afterName !== '\t') {
      cursor = open + 2
      continue
    }
    const tagEnd = html.indexOf('>', open)
    const close = tagEnd === -1 ? -1 : html.indexOf('</p>', tagEnd)
    if (tagEnd === -1 || close === -1) break
    const text = stripTags(html.slice(tagEnd + 1, close))
    if (text.length >= 30 && !EXCLUDED_PARAGRAPH_CLASS.test(html.slice(open, tagEnd))) {
      out.push({ start: open, end: close + 4, text })
    }
    cursor = close + 4
  }
  return out
}

/** Picks the largest run of nearby paragraphs, which is the article body rather than menus or related-story lists. */
function bodyFromParagraphs(html: string): string {
  let best: string[] = []
  let bestChars = 0
  let run: string[] = []
  let runChars = 0
  let previousEnd = -1
  const flush = () => {
    if (runChars > bestChars) {
      best = run
      bestChars = runChars
    }
    run = []
    runChars = 0
  }
  for (const paragraph of collectParagraphs(html)) {
    if (previousEnd !== -1 && paragraph.start - previousEnd > MAX_PARAGRAPH_GAP) flush()
    run.push(paragraph.text)
    runChars += paragraph.text.length
    previousEnd = paragraph.end
  }
  flush()
  return best.join('\n')
}

/** Extracts the article body and basic metadata from a publisher page. `text` is empty when no body is found. */
export function extractArticle(html: string): Omit<FetchedArticle, 'finalUrl'> {
  let jsonLdBody: string | undefined
  let jsonLdDate: string | undefined
  for (const block of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(block[1] ?? '') as unknown
      jsonLdBody ??= findString(parsed, 'articleBody')
      jsonLdDate ??= findString(parsed, 'datePublished')
    } catch {
      // Malformed structured data is common on news pages; the paragraph extractor covers it.
    }
  }

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside|form)\b[\s\S]*?<\/\1>/gi, ' ')

  const fromLd = jsonLdBody ? stripTags(jsonLdBody.replace(/<\/p>|<br\s*\/?>/gi, '\n')) : ''
  const text = (fromLd.length >= MIN_ARTICLE_CHARS ? fromLd : bodyFromParagraphs(cleaned)).slice(0, MAX_ARTICLE_CHARS)

  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]
  const title = metaContent(html, 'og:title') ?? (titleTag ? stripTags(titleTag) : undefined)
  const publisher = metaContent(html, 'og:site_name')
  const publishedAt = metaContent(html, 'article:published_time') ?? jsonLdDate
  return {
    text,
    ...(title ? { title } : {}),
    ...(publisher ? { publisher } : {}),
    ...(publishedAt ? { publishedAt } : {}),
  }
}

/** Downloads one article and returns its body text. Throws a Vietnamese message when the page cannot be read. */
export async function fetchArticle(url: string, options: ArticleFetchOptions): Promise<FetchedArticle> {
  const target = isGoogleNewsLink(url) ? await decodeGoogleNewsUrl(url, options) : url
  const { html, finalUrl } = await fetchHtml(target, options)
  const article = extractArticle(html)
  if (article.text.length < MIN_ARTICLE_CHARS) {
    throw new Error('Trang báo không trả nội dung bài (có thể bị chặn truy cập hoặc yêu cầu đăng nhập).')
  }
  return { ...article, finalUrl }
}
