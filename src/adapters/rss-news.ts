import { decodeHtmlEntities, stripHtmlTagsOnly, stripHtmlToText } from '../pipeline/media.ts'
import { inferPublisherTier, parsePublishedAt } from '../pipeline/normalize.ts'
import type { PublisherTier, RawMentionInput } from '../types.ts'
import type { AdapterFetchRequest, AdapterFetchResult, MentionSourceAdapter } from './types.ts'

export interface RssFeedSource {
  name: string
  url: string
  tier: PublisherTier
}

export const DEFAULT_VN_RSS_FEEDS: readonly RssFeedSource[] = [
  { name: 'VnExpress', url: 'https://vnexpress.net/rss/thoi-su.rss', tier: 1 },
  { name: 'VnExpress Kinh doanh', url: 'https://vnexpress.net/rss/kinh-doanh.rss', tier: 1 },
  { name: 'VnExpress Du lịch', url: 'https://vnexpress.net/rss/du-lich.rss', tier: 1 },
  { name: 'Tuổi Trẻ', url: 'https://tuoitre.vn/rss/tin-moi-nhat.rss', tier: 1 },
  { name: 'Thanh Niên', url: 'https://thanhnien.vn/rss/home.rss', tier: 1 },
  { name: 'Dân Trí', url: 'https://dantri.com.vn/rss/home.rss', tier: 1 },
  { name: 'VietnamPlus', url: 'https://www.vietnamplus.vn/rss/home.rss', tier: 1 },
  { name: 'Sài Gòn Giải Phóng', url: 'https://www.sggp.org.vn/rss/home.rss', tier: 2 },
]

const FEED_FETCH_TIMEOUT_MS = 4_500

function unwrapCdata(raw: string): { text: string; hasCdata: boolean } {
  if (!raw.includes('<![CDATA[')) {
    return { text: raw, hasCdata: false }
  }
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => inner)
  return { text: unwrapped, hasCdata: true }
}

function extractTagRaw(block: string, tagNames: readonly string[]): { text: string; hasCdata: boolean } {
  for (const tag of tagNames) {
    const escaped = tag.replace(':', '\\:')
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i')
    const match = re.exec(block)
    if (match?.[1] !== undefined) {
      const { text, hasCdata } = unwrapCdata(match[1])
      return { text: text.trim(), hasCdata }
    }
  }
  return { text: '', hasCdata: false }
}

function extractTag(block: string, tagNames: readonly string[]): string {
  const { text } = extractTagRaw(block, tagNames)
  return text ? decodeHtmlEntities(text) : ''
}

function extractHtmlFieldText(block: string, tagNames: readonly string[]): string {
  const { text, hasCdata } = extractTagRaw(block, tagNames)
  if (!text) return ''
  // XML-escaped HTML outside CDATA (e.g. &lt;p&gt;Hello &amp; world&lt;/p&gt;):
  // decode XML entities once, then strip HTML tags without decoding entities a second time.
  if (!hasCdata && /&lt;\/?[a-zA-Z]/.test(text)) {
    return stripHtmlTagsOnly(decodeHtmlEntities(text))
  }
  return stripHtmlToText(text)
}

function extractAtomLink(block: string): string {
  const linkTags = block.match(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*\/?>/gi) ?? []
  let alternateHref = ''
  let defaultHref = ''
  let fallbackHref = ''

  for (const tag of linkTags) {
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim()
    if (!href) continue
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? '').trim().toLowerCase()
    if (rel === 'alternate' && !alternateHref) {
      alternateHref = href
    } else if (!rel && !defaultHref) {
      defaultHref = href
    } else if (!fallbackHref) {
      fallbackHref = href
    }
  }

  const chosen = alternateHref || defaultHref || fallbackHref
  if (chosen) return decodeHtmlEntities(chosen)
  return extractTag(block, ['link'])
}

export function parseFeedXml(
  xml: string,
  feedMeta: { name: string; tier?: PublisherTier; isGoogleNews?: boolean },
): RawMentionInput[] {
  const items: RawMentionInput[] = []

  // RSS 2.0 <item>
  const rssItemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi
  let match: RegExpExecArray | null
  while ((match = rssItemRe.exec(xml)) !== null) {
    const block = match[1]
    const link = extractTag(block, ['link', 'guid'])
    if (!link) continue

    const pubDate = extractTag(block, ['pubDate', 'dc:date', 'published', 'updated'])
    const sourceTag = extractTag(block, ['source'])

    let title = extractHtmlFieldText(block, ['title'])
    let publisher = sourceTag || feedMeta.name
    if (feedMeta.isGoogleNews && title.includes(' - ')) {
      const idx = title.lastIndexOf(' - ')
      const suffix = title.slice(idx + 3).trim()
      if (suffix.length > 0) {
        if (!sourceTag) {
          publisher = suffix
        }
        title = title.slice(0, idx).trim() || title
      }
    }

    const tier = feedMeta.isGoogleNews
      ? inferPublisherTier(publisher, link)
      : (feedMeta.tier ?? inferPublisherTier(publisher, link))

    items.push({
      source: 'rss_news',
      channelType: 'press',
      publisher,
      publisherTier: tier,
      url: link,
      title,
      content: extractHtmlFieldText(block, ['content:encoded', 'description']),
      publishedAtRaw: pubDate || null,
      readCount: null,
      engagementTotal: 0,
      metricSource: 'unavailable',
    })
  }

  // Atom <entry>
  if (items.length === 0) {
    const atomEntryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi
    while ((match = atomEntryRe.exec(xml)) !== null) {
      const block = match[1]
      const title = extractHtmlFieldText(block, ['title'])
      const link = extractAtomLink(block)
      if (!link) continue
      const published = extractTag(block, ['published', 'updated'])
      const author = extractTag(block, ['name']) || feedMeta.name

      items.push({
        source: 'rss_news',
        channelType: 'press',
        publisher: author,
        publisherTier: feedMeta.tier ?? inferPublisherTier(author, link),
        url: link,
        title,
        content: extractHtmlFieldText(block, ['content', 'summary']),
        publishedAtRaw: published || null,
        readCount: null,
        engagementTotal: 0,
        metricSource: 'unavailable',
      })
    }
  }

  return items
}

function normalizeForMatch(text: string): string {
  return text.toLowerCase().normalize('NFC')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsWholeToken(normalizedHaystack: string, token: string): boolean {
  if (!token) return false
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(token)}(?=$|[^\\p{L}\\p{N}])`, 'u')
  return re.test(normalizedHaystack)
}

function containsWholePhrase(normalizedHaystack: string, words: readonly string[]): boolean {
  if (words.length === 0) return false
  const body = words.map(escapeRegExp).join('\\s+')
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}(?=$|[^\\p{L}\\p{N}])`, 'u')
  return re.test(normalizedHaystack)
}

/**
 * Matches a single keyword, 2-word brand/entity phrase, or 3+ word contextual incident phrase
 * against normalized text:
 * - 1-word and 2-word keywords (e.g. `"Sun Group"`, `"Phú Quốc"`, `"APEC 2027"`): require
 *   an exact contiguous phrase match with whole-word boundaries so `"Sun Group"` never falsely
 *   matches `"Sun Art ... Vingroup"` or `"Samsung ... group"`.
 * - 3+ word contextual phrases (e.g. `"Phú Quốc chặt chém"`, `"khởi tố Bangladesh Phú Quốc"`):
 *   match if EITHER the contiguous phrase appears OR all meaningful tokens appear in any order
 *   as whole words.
 */
export function matchesKeywordPhrase(normalizedHaystack: string, rawKeyword: string): boolean {
  const cleaned = rawKeyword
    .replace(/\bwhen:\d+[dhmy]\b/gi, '')
    .replace(/^["']+|["']+$/g, '')
    .trim()
  const needle = normalizeForMatch(cleaned)
  if (!needle) return false

  const words = needle
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return false

  if (containsWholePhrase(normalizedHaystack, words)) return true

  // 1-word and 2-word brand/entity keywords strictly require contiguous whole-word phrase match
  if (words.length <= 2) return false

  // 3+ word contextual incident phrases allow all meaningful tokens in any order as whole words
  const meaningfulTokens = words.filter((t) => t.length >= 2)
  if (meaningfulTokens.length === 0) return false
  return meaningfulTokens.every((tok) => containsWholeToken(normalizedHaystack, tok))
}

function matchesKeywords(
  item: RawMentionInput,
  keywords: readonly string[],
  excludeKeywords: readonly string[],
): boolean {
  const haystack = normalizeForMatch(`${item.title} ${item.content}`)
  for (const ex of excludeKeywords) {
    const needle = normalizeForMatch(ex.trim())
    if (needle.length > 0 && haystack.includes(needle)) return false
  }
  if (keywords.length === 0) return true
  return keywords.some((kw) => matchesKeywordPhrase(haystack, kw))
}

export function buildGoogleNewsRssUrl(keyword: string): string {
  const trimmed = keyword.trim()
  const hasOperatorsOrQuotes = /["']|\b(?:OR|AND)\b|\b(?:when|site|intitle|inurl):/i.test(trimmed)
  const words = trimmed.split(/\s+/).filter(Boolean)
  const query = !hasOperatorsOrQuotes && words.length === 2 ? `"${trimmed}"` : trimmed
  const q = encodeURIComponent(query)
  return `https://news.google.com/rss/search?q=${q}&hl=vi&gl=VN&ceid=VN:vi`
}

export class RssNewsAdapter implements MentionSourceAdapter {
  readonly source = 'rss_news' as const

  constructor(
    private readonly feeds: readonly RssFeedSource[] = DEFAULT_VN_RSS_FEEDS,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetch(req: AdapterFetchRequest): Promise<AdapterFetchResult> {
    const now = new Date()
    const cutoffMs = now.getTime() - req.sinceHours * 3600 * 1000
    const collected: Array<{ item: RawMentionInput; publishedMs: number }> = []
    const warnings: string[] = []
    const exclude = req.excludeKeywords ?? []

    const tasks: Array<{ name: string; url: string; tier?: PublisherTier; isGoogleNews?: boolean }> = [
      ...this.feeds.map(f => ({ name: f.name, url: f.url, tier: f.tier, isGoogleNews: false })),
      ...req.keywords.slice(0, 6).map(kw => ({
        name: 'Google News VN',
        url: buildGoogleNewsRssUrl(kw),
        isGoogleNews: true,
      })),
    ]

    await Promise.all(
      tasks.map(async task => {
        if (req.signal?.aborted) return
        const timeout = new AbortController()
        const timer = setTimeout(() => timeout.abort(), FEED_FETCH_TIMEOUT_MS)
        const signal = req.signal ? AbortSignal.any([req.signal, timeout.signal]) : timeout.signal
        try {
          const res = await this.fetchImpl(task.url, {
            signal,
            headers: {
              'user-agent': 'Mozilla/5.0 (compatible; GAIP-SocialListening/0.1)',
              accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            },
          })
          if (!res.ok) {
            warnings.push(`${task.name}: HTTP ${res.status}`)
            return
          }
          const xml = await res.text()
          const parsed = parseFeedXml(xml, task)
          for (const item of parsed) {
            if (!matchesKeywords(item, req.keywords, exclude)) continue
            let publishedMs = -Infinity
            if (item.publishedAtRaw) {
              const parsedDate = parsePublishedAt(item.publishedAtRaw, now)
              if (!parsedDate.dateUncertain) {
                const ts = Date.parse(parsedDate.publishedAt)
                if (!Number.isNaN(ts)) {
                  if (ts < cutoffMs) continue
                  publishedMs = ts
                }
              }
            }
            collected.push({ item, publishedMs })
          }
        } catch (error) {
          if (req.signal?.aborted) throw error
          warnings.push(`${task.name}: ${error instanceof Error ? error.message : String(error)}`)
        } finally {
          clearTimeout(timer)
        }
      }),
    )

    collected.sort((a, b) => b.publishedMs - a.publishedMs)

    return {
      source: this.source,
      items: collected.slice(0, req.limit).map(entry => entry.item),
      ...(warnings.length > 0 ? { warning: warnings.slice(0, 5).join('; ') } : {}),
    }
  }
}
