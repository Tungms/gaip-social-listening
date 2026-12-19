import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { parsePublishedAt } from '../pipeline/normalize.ts'
import type { MediaType, PluginConfig, RawMentionInput } from '../types.ts'
import type { AdapterFetchRequest, AdapterFetchResult, MentionSourceAdapter } from './types.ts'

export const DEFAULT_APIFY_ACTORS: readonly string[] = [
  'apify~google-search-scraper',
]

const APIFY_PREFLIGHT_TIMEOUT_MS = 10_000

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,\s_]+/g, '').trim()
    if (cleaned.length > 0) {
      const n = Number(cleaned)
      return Number.isFinite(n) ? n : 0
    }
  }
  return 0
}

function extractSubtitlesText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) {
    const parts: string[] = []
    for (const entry of value) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim()
        if (trimmed) parts.push(trimmed)
      } else if (entry && typeof entry === 'object') {
        const text = asString((entry as Record<string, unknown>).text)
        if (text) parts.push(text)
      }
    }
    return parts.join('\n')
  }
  return ''
}

function extractTimestampRaw(raw: Record<string, unknown>): string | null {
  const str =
    asString(raw.publishedAt) ||
    asString(raw.time) ||
    asString(raw.createTimeISO) ||
    asString(raw.date)
  if (str) return str

  const ts = raw.timestamp
  if (typeof ts === 'number' && Number.isFinite(ts)) return String(ts)
  if (typeof ts === 'string' && ts.trim().length > 0) return ts.trim()
  return null
}

function normalizeActorId(actorId: string): string {
  return actorId.trim().replace(/\//g, '~')
}

function inferHostPublisher(url: string, fallback: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || fallback
  } catch {
    return fallback
  }
}

function mapGoogleSearchOrganicResults(raw: Record<string, unknown>, actorId: string): RawMentionInput[] {
  const organic = raw.organicResults
  if (!Array.isArray(organic)) return []

  const results: RawMentionInput[] = []
  for (const entry of organic) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const url = asString(row.url ?? row.link)
    if (!url) continue
    const title = asString(row.title) || url
    const content = asString(row.description ?? row.snippet)
    const publisher =
      asString(row.siteName ?? row.source ?? row.displayedUrl) ||
      inferHostPublisher(url, actorId)
    const publishedAtRaw = extractTimestampRaw(row)

    results.push({
      source: 'apify',
      channelType: 'press',
      publisher,
      url,
      title,
      content,
      mediaType: 'none',
      mediaText: '',
      publishedAtRaw,
      readCount: null,
      engagementTotal: 0,
      metricSource: 'unavailable',
    })
  }
  return results
}

function mapSingleApifyItem(raw: Record<string, unknown>, actorId: string): RawMentionInput | null {
  const url = asString(raw.url ?? raw.postUrl ?? raw.webVideoUrl ?? raw.link ?? raw.pageUrl)
  if (!url) return null

  const title =
    asString(raw.title) ||
    asString(raw.text).slice(0, 140) ||
    asString(raw.caption).slice(0, 140) ||
    asString(raw.description).slice(0, 140) ||
    '(Bài đăng MXH)'

  const content =
    asString(raw.text) ||
    asString(raw.description) ||
    asString(raw.caption) ||
    asString(raw.snippet)

  const transcript =
    asString(raw.transcript) ||
    extractSubtitlesText(raw.subtitles) ||
    asString(raw.ocrText) ||
    asString(raw.imageCaption)
  const caption = asString(raw.caption)
  const mediaText = [transcript, caption && caption !== content ? caption : ''].filter(Boolean).join('\n')

  const hasVideo = Boolean(raw.videoUrl || raw.webVideoUrl || raw.isVideo || actorId.includes('tiktok') || actorId.includes('youtube'))
  const hasImage = Boolean(raw.imageUrl || (Array.isArray(raw.images) && raw.images.length > 0))
  const mediaType: MediaType = hasVideo && hasImage
    ? 'mixed'
    : hasVideo
      ? 'video'
      : hasImage
        ? 'image'
        : 'none'

  const likes = asNumber(raw.likes ?? raw.likesCount ?? raw.diggCount ?? raw.reactionsCount)
  const comments = asNumber(raw.comments ?? raw.commentsCount ?? raw.commentCount)
  const shares = asNumber(raw.shares ?? raw.sharesCount ?? raw.shareCount)
  const views = asNumber(raw.views ?? raw.viewCount ?? raw.playCount)
  const engagementTotal = Math.round(likes + comments + shares + views)

  const publisher =
    asString(raw.pageName) ||
    asString(raw.authorName) ||
    asString(raw.channelName) ||
    asString((raw.authorMeta as Record<string, unknown> | undefined)?.name) ||
    asString(raw.source) ||
    actorId

  const publishedAtRaw = extractTimestampRaw(raw)

  const nativeId = asString(raw.id ?? raw.postId ?? raw.videoId) || undefined
  const isPress = actorId.includes('news') || actorId.includes('google-search')

  return {
    nativeId,
    source: 'apify',
    channelType: isPress ? 'press' : 'social',
    publisher,
    publisherTier: isPress ? undefined : 3,
    url,
    title,
    content,
    mediaType,
    mediaText,
    publishedAtRaw,
    readCount: null,
    engagementTotal,
    metricSource: engagementTotal > 0 ? 'social_engagement_proxy' : 'unavailable',
  }
}

export function mapApifyDatasetItems(raw: Record<string, unknown>, actorId: string): RawMentionInput[] {
  if (Array.isArray(raw.organicResults)) {
    return mapGoogleSearchOrganicResults(raw, actorId)
  }
  const single = mapSingleApifyItem(raw, actorId)
  return single ? [single] : []
}

export function mapApifyDatasetItem(raw: Record<string, unknown>, actorId: string): RawMentionInput | null {
  if (Array.isArray(raw.organicResults)) {
    return mapGoogleSearchOrganicResults(raw, actorId)[0] ?? null
  }
  return mapSingleApifyItem(raw, actorId)
}

function buildActorInputBody(normalizedActorId: string, keywords: readonly string[], perActorLimit: number): Record<string, unknown> {
  if (normalizedActorId.includes('google-search')) {
    return {
      queries: keywords.join('\n'),
      maxPagesPerQuery: 1,
      resultsPerPage: Math.min(100, perActorLimit),
    }
  }
  return {
    searchQueries: keywords,
    keywords,
    maxItems: perActorLimit,
  }
}

function passesExcludeKeywords(item: RawMentionInput, excludeKeywords: readonly string[]): boolean {
  if (excludeKeywords.length === 0) return true
  const haystack = `${item.title} ${item.content} ${item.mediaText ?? ''}`.toLowerCase().normalize('NFC')
  for (const ex of excludeKeywords) {
    const needle = ex.trim().toLowerCase().normalize('NFC')
    if (needle.length > 0 && haystack.includes(needle)) return false
  }
  return true
}

export class ApifyAdapter implements MentionSourceAdapter {
  readonly source = 'apify' as const

  constructor(
    private readonly ctx: Context,
    private readonly config: Pick<PluginConfig, 'apifyTokenEnv' | 'apifyActorIds' | 'apifyManualEnabled' | 'apifyMaxChargeUsd' | 'apifyTimeoutSecs' | 'apifyMaxItems'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetch(req: AdapterFetchRequest): Promise<AdapterFetchResult> {
    const skip = (warning: string): AdapterFetchResult => ({ source: this.source, items: [], skipped: true, warning })
    if (!this.config.apifyManualEnabled || req.apifyManual !== true) return skip('Apify chỉ chạy thủ công khi quản trị viên đã bật và yêu cầu xác nhận rõ nguồn Apify.')
    const maxCharge = this.config.apifyMaxChargeUsd
    const timeout = this.config.apifyTimeoutSecs
    const maxItems = this.config.apifyMaxItems
    if (typeof maxCharge !== 'number' || !Number.isFinite(maxCharge) || maxCharge <= 0 || maxCharge > 5 || !Number.isInteger(timeout) || timeout! < 1 || timeout! > 120 || !Number.isInteger(maxItems) || maxItems! < 1 || maxItems! > 100) return skip('Chưa cấu hình giới hạn Apify hợp lệ.')
    const token = await resolveCredentialRef(this.ctx, credentialRef(this.config.apifyTokenEnv))
    if (!token) {
      return {
        source: this.source,
        items: [],
        skipped: true,
        warning: `Chưa cấu hình ${this.config.apifyTokenEnv}; đã bỏ qua nguồn Apify (vẫn chạy các nguồn khác).`,
      }
    }

    const actorIds = this.config.apifyActorIds.length > 0
      ? this.config.apifyActorIds
      : [...DEFAULT_APIFY_ACTORS]

    if (actorIds.length !== 1 || !/^[\w-]+[~/][\w-]+$/.test(actorIds[0]!)) return skip('Cấu hình đúng một Apify Actor trước khi chạy.')
    const actorId = normalizeActorId(actorIds[0]!)
    const headers = { authorization: `Bearer ${token}` }
    const preflightSignal = req.signal ? AbortSignal.any([req.signal, AbortSignal.timeout(APIFY_PREFLIGHT_TIMEOUT_MS)]) : AbortSignal.timeout(APIFY_PREFLIGHT_TIMEOUT_MS)
    let pricingModel: string
    try {
      const account = await this.fetchImpl('https://api.apify.com/v2/users/me', { headers, signal: preflightSignal })
      if (!account.ok) return skip('Không xác minh được gói Apify Free.')
      const user = await account.json() as { data?: { plan?: { tier?: unknown; monthlyBasePriceUsd?: unknown }; isPaying?: unknown } }
      if (user.data?.plan?.tier !== 'FREE' || user.data.plan.monthlyBasePriceUsd !== 0 || user.data.isPaying !== false) return skip('Tài khoản Apify không được xác nhận là gói Free.')
      const actor = await this.fetchImpl(`https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}`, { headers, signal: preflightSignal })
      if (!actor.ok) return skip('Không xác minh được giá Apify Actor.')
      const info = await actor.json() as { data?: { pricingInfos?: Array<{ startedAt?: unknown; pricingModel?: unknown }> } }
      const records = info.data?.pricingInfos
      if (!Array.isArray(records) || records.length === 0 || records.some(p => typeof p.startedAt !== 'string' || !Number.isFinite(Date.parse(p.startedAt)))) return skip('Không xác minh được giá Apify Actor.')
      const active = records.filter(p => Date.parse(p.startedAt as string) <= Date.now()).sort((a, b) => Date.parse(b.startedAt as string) - Date.parse(a.startedAt as string))
      if (active.length === 0 || (active.length > 1 && active[0]!.startedAt === active[1]!.startedAt) || typeof active[0]!.pricingModel !== 'string') return skip('Không xác minh được giá Apify Actor.')
      pricingModel = active[0]!.pricingModel
      if (!['FREE', 'PAY_PER_EVENT', 'PRICE_PER_DATASET_ITEM'].includes(pricingModel)) return skip('Loại giá Apify Actor chưa được hỗ trợ.')
    } catch {
      return skip('Không xác minh được tài khoản hoặc giá Apify Actor.')
    }

    const now = new Date()
    const cutoffMs = now.getTime() - req.sinceHours * 3600 * 1000
    const exclude = req.excludeKeywords ?? []
    const items: RawMentionInput[] = []
    const warnings: string[] = []
    const perActorLimit = Math.min(req.limit, maxItems!)

    for (const rawActorId of actorIds) {
      if (req.signal?.aborted) break
      const actorId = normalizeActorId(rawActorId)
      const params = new URLSearchParams({ limit: String(perActorLimit), timeout: String(timeout), restartOnError: 'false' })
      if (pricingModel === 'PAY_PER_EVENT' || pricingModel === 'PRICE_PER_DATASET_ITEM') params.set('maxTotalChargeUsd', String(maxCharge))
      if (pricingModel === 'PRICE_PER_DATASET_ITEM') params.set('maxItems', String(perActorLimit))
      const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?${params}`
      const timeoutController = new AbortController()
      const timer = setTimeout(() => timeoutController.abort(), (timeout! + 15) * 1000)
      const signal = req.signal
        ? AbortSignal.any([req.signal, timeoutController.signal])
        : timeoutController.signal

      try {
        const res = await this.fetchImpl(endpoint, {
          method: 'POST',
          signal,
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(buildActorInputBody(actorId, req.keywords, perActorLimit)),
        })
        if (!res.ok) {
          warnings.push(`Apify actor ${actorId}: HTTP ${res.status}`)
          continue
        }
        const payload = await res.json() as unknown
        if (!Array.isArray(payload)) continue
        for (const row of payload) {
          if (!row || typeof row !== 'object') continue
          const mappedItems = mapApifyDatasetItems(row as Record<string, unknown>, actorId)
          for (const mapped of mappedItems) {
            if (!passesExcludeKeywords(mapped, exclude)) continue
            if (mapped.publishedAtRaw) {
              const parsedDate = parsePublishedAt(mapped.publishedAtRaw, now)
              if (!parsedDate.dateUncertain) {
                const ts = Date.parse(parsedDate.publishedAt)
                if (!Number.isNaN(ts) && ts < cutoffMs) continue
              }
            }
            items.push(mapped)
          }
        }
      } catch (error) {
        if (req.signal?.aborted) throw error
        warnings.push(`Apify actor ${actorId}: không xác định được kết quả; kiểm tra Apify trước khi chạy lại.`)
      } finally {
        clearTimeout(timer)
      }
    }

    return {
      source: this.source,
      items: items.slice(0, req.limit),
      ...(warnings.length > 0 ? { warning: warnings.join('; ') } : {}),
    }
  }
}
