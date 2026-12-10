import { createHash } from 'node:crypto'
import type { MentionRecord, MentionSource, PublisherTier, RawMentionInput } from '../types.ts'
import type { RecentClusterCandidate } from '../storage/repository.ts'

const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000
const FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'spm',
  'yclid',
  '_hsenc',
  '_hsmi',
  'igshid',
])

const STOP_WORDS = new Set([
  'và', 'của', 'cho', 'với', 'tại', 'các', 'những', 'một', 'được', 'trong', 'trên',
  'khi', 'này', 'đã', 'đang', 'sẽ', 'từ', 'về', 'đến', 'theo', 'sau', 'trước', 'bị',
  'là', 'có', 'không', 'nhiều', 'người', 'ngày', 'tháng', 'năm', 'tin', 'bài', 'mới',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'after',
])

const TIER1_PUBLISHERS = [
  'vnexpress',
  'tuoi tre',
  'tuổi trẻ',
  'thanh nien',
  'thanh niên',
  'vietnamplus',
  'dan tri',
  'dân trí',
  'lao dong',
  'lao động',
  'tien phong',
  'tiền phong',
  'vietnamnet',
  'chinh phu',
  'chính phủ',
  'vtv',
  'vov',
  'nhan dan',
  'nhân dân',
  'thong tan xa',
  'thông tấn xã',
]

const TIER2_PUBLISHERS = [
  'cafef',
  'cafebiz',
  'kien giang',
  'kiên giang',
  'dau tu',
  'đầu tư',
  'vneconomy',
  'xay dung',
  'xây dựng',
  'nguoi lao dong',
  'người lao động',
  'sai gon giai phong',
  'sài gòn giải phóng',
  'cong thuong',
  'công thương',
  'hai quan',
  'hải quan',
  'kinh te do thi',
  'kinh tế đô thị',
  'znews',
  'zing',
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Format a Date instance into Vietnam timezone (`Asia/Ho_Chi_Minh`, UTC+07:00).
 */
export function toVietnamIso(date: Date): { iso: string; date: string } {
  const shifted = new Date(date.getTime() + VN_OFFSET_MS)
  const y = shifted.getUTCFullYear()
  const m = pad2(shifted.getUTCMonth() + 1)
  const d = pad2(shifted.getUTCDate())
  const hh = pad2(shifted.getUTCHours())
  const mm = pad2(shifted.getUTCMinutes())
  const ss = pad2(shifted.getUTCSeconds())
  const dateStr = `${y}-${m}-${d}`
  return {
    iso: `${dateStr}T${hh}:${mm}:${ss}+07:00`,
    date: dateStr,
  }
}

function buildValidVietnamDate(
  year: number,
  month: number,
  day: number,
  hh: number,
  mm: number,
  ss: number,
): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null
  const iso = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}+07:00`
  const candidate = new Date(iso)
  if (Number.isNaN(candidate.getTime())) return null
  const shifted = new Date(candidate.getTime() + VN_OFFSET_MS)
  if (
    shifted.getUTCFullYear() !== year ||
    shifted.getUTCMonth() + 1 !== month ||
    shifted.getUTCDate() !== day
  ) {
    return null
  }
  return candidate
}

function finalizeParsedDate(
  date: Date,
  fallbackNow: Date,
): { publishedAt: string; publishedDate: string; dateUncertain: boolean } {
  const vn = toVietnamIso(date)
  const isFarFuture = date.getTime() > fallbackNow.getTime() + FUTURE_DRIFT_MS
  return {
    publishedAt: vn.iso,
    publishedDate: vn.date,
    dateUncertain: isFarFuture,
  }
}

/**
 * Parse a raw publication timestamp into `+07:00` ISO-8601 and `YYYY-MM-DD`.
 * Sets `dateUncertain = true` whenever the source omitted or sent an unparseable timestamp,
 * or when the parsed date is more than 24 hours in the future.
 */
export function parsePublishedAt(
  raw: string | null | undefined,
  fallbackNow: Date = new Date(),
): { publishedAt: string; publishedDate: string; dateUncertain: boolean } {
  const makeFallback = () => {
    const fallback = toVietnamIso(fallbackNow)
    return {
      publishedAt: fallback.iso,
      publishedDate: fallback.date,
      dateUncertain: true,
    }
  }

  if (raw && raw.trim().length > 0) {
    const trimmed = raw.trim()

    // Unix epoch seconds (10 digits) or milliseconds (13 digits)
    if (/^(?:\d{10}|\d{13})$/.test(trimmed)) {
      const ms = trimmed.length === 10 ? Number(trimmed) * 1000 : Number(trimmed)
      const parsed = new Date(ms)
      if (!Number.isNaN(parsed.getTime())) {
        return finalizeParsedDate(parsed, fallbackNow)
      }
      return makeFallback()
    }

    // US-style M/D/YYYY h:mm[:ss] AM|PM (e.g. Tuoi Tre RSS: "12/9/2026 3:12:00 PM") — always +07:00
    const usAmPmMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(trimmed)
    if (usAmPmMatch) {
      const month = Number(usAmPmMatch[1])
      const day = Number(usAmPmMatch[2])
      const year = Number(usAmPmMatch[3])
      const hour12 = Number(usAmPmMatch[4])
      const mm = Number(usAmPmMatch[5])
      const ss = Number(usAmPmMatch[6] ?? 0)
      const meridiem = usAmPmMatch[7]!.toUpperCase()
      if (hour12 >= 1 && hour12 <= 12) {
        const hh = meridiem === 'PM'
          ? (hour12 === 12 ? 12 : hour12 + 12)
          : (hour12 === 12 ? 0 : hour12)
        const candidate = buildValidVietnamDate(year, month, day, hh, mm, ss)
        if (candidate) {
          return finalizeParsedDate(candidate, fallbackNow)
        }
      }
      return makeFallback()
    }

    // Vietnamese dd/MM/yyyy [HH:mm[:ss]] — always +07:00, reject calendar rollovers
    const vnMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed)
    if (vnMatch) {
      const day = Number(vnMatch[1])
      const month = Number(vnMatch[2])
      const year = Number(vnMatch[3])
      const hh = Number(vnMatch[4] ?? 0)
      const mm = Number(vnMatch[5] ?? 0)
      const ss = Number(vnMatch[6] ?? 0)
      const candidate = buildValidVietnamDate(year, month, day, hh, mm, ss)
      if (candidate) {
        return finalizeParsedDate(candidate, fallbackNow)
      }
      return makeFallback()
    }

    // Timezone-less ISO-8601 or space-separated (YYYY-MM-DD[T| HH:mm[:ss][.sss]]) — always +07:00
    const naiveIsoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(trimmed)
    if (naiveIsoMatch) {
      const year = Number(naiveIsoMatch[1])
      const month = Number(naiveIsoMatch[2])
      const day = Number(naiveIsoMatch[3])
      const hh = Number(naiveIsoMatch[4] ?? 0)
      const mm = Number(naiveIsoMatch[5] ?? 0)
      const ss = Number(naiveIsoMatch[6] ?? 0)
      const candidate = buildValidVietnamDate(year, month, day, hh, mm, ss)
      if (candidate) {
        return finalizeParsedDate(candidate, fallbackNow)
      }
      return makeFallback()
    }

    // Standard ISO-8601 or RFC-2822 (support ICT -> +0700; reinterpret timezone-less valid dates in +07:00)
    const normalizedTz = trimmed.replace(/\bICT$/i, '+0700')
    const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2}|\b(?:GMT|UTC|EST|EDT|CST|CDT|MST|MDT|PST|PDT))$/i.test(normalizedTz)
    const direct = new Date(normalizedTz)
    if (!Number.isNaN(direct.getTime())) {
      if (hasExplicitTz) {
        return finalizeParsedDate(direct, fallbackNow)
      }
      const vnCandidate = new Date(`${normalizedTz} +0700`)
      if (!Number.isNaN(vnCandidate.getTime())) {
        return finalizeParsedDate(vnCandidate, fallbackNow)
      }
      return finalizeParsedDate(direct, fallbackNow)
    }
  }

  return makeFallback()
}

/**
 * Strip tracking parameters (`utm_*`, `fbclid`, `gclid`, ...), fragments, and trailing slashes.
 */
export function canonicalizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  try {
    const parsed = new URL(trimmed)
    parsed.hash = ''
    parsed.hostname = parsed.hostname.toLowerCase()
    const keys = [...parsed.searchParams.keys()]
    for (const key of keys) {
      const lower = key.toLowerCase()
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        parsed.searchParams.delete(key)
      }
    }
    parsed.searchParams.sort()
    let pathname = parsed.pathname.replace(/\/+$/, '')
    if (pathname.length === 0) pathname = '/'
    parsed.pathname = pathname
    return parsed.toString()
  } catch {
    return trimmed
  }
}

export function stableMentionId(source: MentionSource, canonicalUrl: string, nativeId?: string): string {
  if (nativeId && nativeId.trim().length > 0) {
    const cleaned = nativeId.trim().replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80)
    return `${source}:${cleaned}`
  }
  const digest = createHash('sha256').update(canonicalUrl).digest('hex').slice(0, 16)
  return `${source}:${digest}`
}

export function inferPublisherTier(publisher: string, url?: string): PublisherTier {
  const haystack = `${publisher} ${url ?? ''}`.toLowerCase()
  for (const name of TIER1_PUBLISHERS) {
    if (haystack.includes(name)) return 1
  }
  for (const name of TIER2_PUBLISHERS) {
    if (haystack.includes(name)) return 2
  }
  return 3
}

export function tokenizeTitle(title: string): Set<string> {
  const cleaned = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(token => token.length >= 2 && !STOP_WORDS.has(token))
  return new Set(cleaned)
}

export function titleOverlapScore(titleA: string, titleB: string): number {
  const setA = tokenizeTitle(titleA)
  const setB = tokenizeTitle(titleB)
  if (setA.size < 3 || setB.size < 3) return 0
  let intersection = 0
  for (const token of setA) {
    if (setB.has(token)) intersection += 1
  }
  const denom = setA.size + setB.size
  return denom === 0 ? 0 : (2 * intersection) / denom
}

function makeClusterId(seed: string): string {
  return `evt-${createHash('sha256').update(seed).digest('hex').slice(0, 10)}`
}

/**
 * Group articles whose titles have >= 0.72 Dice token overlap within a 48-hour window into one `eventClusterId`.
 */
export function assignEventClusters(
  records: MentionRecord[],
  recentCandidates: readonly RecentClusterCandidate[] = [],
  threshold = 0.72,
): MentionRecord[] {
  const pool: Array<{ title: string; ts: number; clusterId: string }> = []

  for (const c of recentCandidates) {
    const ts = Date.parse(c.publishedAt)
    if (Number.isNaN(ts)) continue
    pool.push({
      title: c.title,
      ts,
      clusterId: c.eventClusterId ?? makeClusterId(`${c.id}:${c.title}`),
    })
  }

  for (const record of records) {
    const ts = Date.parse(record.publishedAt)
    let matchedCluster: string | null = null

    if (!Number.isNaN(ts)) {
      for (const candidate of pool) {
        if (Math.abs(ts - candidate.ts) > CLUSTER_WINDOW_MS) continue
        if (titleOverlapScore(record.title, candidate.title) >= threshold) {
          matchedCluster = candidate.clusterId
          break
        }
      }
    }

    const clusterId = matchedCluster ?? record.eventClusterId ?? makeClusterId(`${record.publishedDate}:${record.title}`)
    record.eventClusterId = clusterId
    if (!Number.isNaN(ts)) {
      pool.push({ title: record.title, ts, clusterId })
    }
  }

  return records
}

export function normalizeMention(input: RawMentionInput, now: Date = new Date()): MentionRecord {
  const canonicalUrl = canonicalizeUrl(input.url)
  const id = stableMentionId(input.source, canonicalUrl, input.nativeId)
  const { publishedAt, publishedDate, dateUncertain } = parsePublishedAt(input.publishedAtRaw, now)
  const collectedAt = input.collectedAt ?? toVietnamIso(now).iso
  const publisher = input.publisher.trim() || 'Không rõ nguồn'
  const publisherTier = input.publisherTier ?? inferPublisherTier(publisher, canonicalUrl)

  return {
    id,
    source: input.source,
    channelType: input.channelType,
    publisher,
    publisherTier,
    url: input.url.trim(),
    canonicalUrl,
    title: input.title.trim() || '(Không có tiêu đề)',
    content: input.content.trim(),
    mediaType: input.mediaType ?? 'none',
    mediaText: (input.mediaText ?? '').trim(),
    publishedAt,
    publishedDate,
    dateUncertain,
    collectedAt,
    readCount: input.readCount ?? null,
    engagementTotal: Math.max(0, Math.round(input.engagementTotal ?? 0)),
    metricSource: input.metricSource ?? 'unavailable',
    analysisStatus: 'pending',
    isRelevant: null,
    isOldRecycled: false,
    sentiment: null,
    crisisLevel: 0,
    topic: null,
    eventClusterId: null,
    summary: null,
  }
}
