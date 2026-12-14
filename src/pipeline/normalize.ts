import { createHash } from 'node:crypto'
import type { MentionRecord, MentionSource, PublisherTier, RawMentionInput } from '../types.ts'
import type { RecentClusterCandidate } from '../storage/repository.ts'

const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const CLUSTER_WINDOW_MS = 48 * 60 * 60 * 1000
const MAX_CLUSTER_LOOKBACK_MS = 35 * 24 * 60 * 60 * 1000
const FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000
const CLUSTER_SUMMARY_MAX_CHARS = 240
const DEFAULT_CLUSTER_TITLE_THRESHOLD = 0.6
const DEFAULT_CLUSTER_COMBINED_THRESHOLD = 0.48
const CLUSTER_DISTINCTIVE_COVERAGE_THRESHOLD = 0.55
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

const GENERIC_CLUSTER_TOKENS = new Set([
  'sun', 'group', 'world', 'tập', 'đoàn', 'phú', 'quốc', 'việt', 'nam', 'an', 'giang',
  'đà', 'nẵng', 'apec', 'dự', 'án', 'du', 'lịch',
  'viết', 'đưa', 'đề', 'cập', 'trực', 'tiếp', 'liên', 'quan',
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
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(token => (token.length >= 2 || /^\d+$/.test(token)) && !STOP_WORDS.has(token))
  return new Set(cleaned)
}

function cleanSummaryForClustering(summary: string | null | undefined): string {
  if (!summary) return ''
  let text = summary.normalize('NFC').trim()
  if (!text) return ''
  text = text
    .replace(/^Báo\s+[^(\n]{1,40}\(Tier\s*\d\)\s*đưa\s*tin(?:\s+vụ\s+việc)?\s*/i, '')
    .replace(/^Báo\s+[^\n:,.;]{1,35}\s+đưa\s*tin(?:\s+vụ\s+việc)?\s*/i, '')
    .replace(/^Cơ\s*quan\s*chức\s*năng\s*/i, '')
    .replace(/^Bài\s+(?:viết|báo)\s+(?:đưa\s+tin|thông\s+tin|đề\s+cập(?:\s+đến)?|nhắc\s+đến|phản\s+ánh|so\s+sánh|nêu|giới\s+thiệu)\s*/i, '')
    .replace(/[\s,;(–-]*(?:là\s+tin\s+[^,.;)\n]{1,40}\s+)?(?:không|chưa)\s+(?:đề\s+cập|nêu|liên\s+quan|có\s+thông\s+tin)[^.\n]*\.?\)?\s*$/i, '')
    .trim()
  return text.slice(0, CLUSTER_SUMMARY_MAX_CHARS)
}

function canonicalizeClusterText(text: string): string {
  let normalized = text.normalize('NFC').toLowerCase()
  const hasIllegalContext = /\b(?:trái\s+phép|hết\s+thị\s+thực)\b/u.test(normalized)
  if (hasIllegalContext) {
    normalized = normalized
      .replace(/\btuyển\s+dụng\b/gu, 'tổ chức')
      .replace(/\b(?:tuyển|thuê)\b/gu, 'tổ chức')
      .replace(/\bcông\s+dân\b/gu, 'lao động')
  }
  return normalized
}

export interface ClusterArticleInput {
  title: string
  summary?: string | null
  content?: string | null
  publishedAt: string
}

export function tokenizeClusterText(
  article: Pick<ClusterArticleInput, 'title' | 'summary' | 'content'>,
): Set<string> {
  const cleanedSummary = cleanSummaryForClustering(article.summary)
  const combined = cleanedSummary ? `${article.title} ${cleanedSummary}` : article.title
  return tokenizeTitle(canonicalizeClusterText(combined))
}

function countIntersection(setA: ReadonlySet<string>, setB: ReadonlySet<string>): number {
  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA]
  let count = 0
  for (const token of smaller) {
    if (larger.has(token)) count += 1
  }
  return count
}

function diceFromSets(setA: ReadonlySet<string>, setB: ReadonlySet<string>): number {
  if (setA.size < 3 || setB.size < 3) return 0
  const intersection = countIntersection(setA, setB)
  const denom = setA.size + setB.size
  return denom === 0 ? 0 : (2 * intersection) / denom
}

function extractDistinctiveTokens(tokens: ReadonlySet<string>): Set<string> {
  const out = new Set<string>()
  for (const token of tokens) {
    if (!GENERIC_CLUSTER_TOKENS.has(token)) out.add(token)
  }
  return out
}

interface PrecomputedClusterArticle {
  ts: number
  titleTokens: Set<string>
  titleDistinctiveTokens: Set<string>
  combinedTokens: Set<string>
  distinctiveTokens: Set<string>
}

function precomputeClusterArticle(article: ClusterArticleInput): PrecomputedClusterArticle {
  const ts = Date.parse(article.publishedAt)
  const titleTokens = tokenizeTitle(article.title)
  const titleDistinctiveTokens = extractDistinctiveTokens(titleTokens)
  const combinedTokens = tokenizeClusterText(article)
  const distinctiveTokens = extractDistinctiveTokens(combinedTokens)
  return { ts, titleTokens, titleDistinctiveTokens, combinedTokens, distinctiveTokens }
}

function areSamePrecomputedArticles(
  a: PrecomputedClusterArticle,
  b: PrecomputedClusterArticle,
  threshold = DEFAULT_CLUSTER_TITLE_THRESHOLD,
): boolean {
  if (Number.isNaN(a.ts) || Number.isNaN(b.ts)) return false
  if (Math.abs(a.ts - b.ts) > CLUSTER_WINDOW_MS) return false

  // Require at least 2 distinctive tokens shared directly in the titles so
  // boilerplate AI summaries can never bridge unrelated events.
  if (countIntersection(a.titleDistinctiveTokens, b.titleDistinctiveTokens) < 2) return false

  const sharedDistinctive = countIntersection(a.distinctiveTokens, b.distinctiveTokens)
  if (sharedDistinctive < 3) return false

  const titleDice = diceFromSets(a.titleTokens, b.titleTokens)
  if (titleDice >= threshold && sharedDistinctive >= 3) {
    return true
  }

  const combinedThreshold = Math.max(
    DEFAULT_CLUSTER_COMBINED_THRESHOLD,
    threshold - (DEFAULT_CLUSTER_TITLE_THRESHOLD - DEFAULT_CLUSTER_COMBINED_THRESHOLD),
  )
  const combinedDice = diceFromSets(a.combinedTokens, b.combinedTokens)
  if (combinedDice >= combinedThreshold && sharedDistinctive >= 4) {
    return true
  }

  const minDist = Math.min(a.distinctiveTokens.size, b.distinctiveTokens.size)
  if (
    sharedDistinctive >= 5 &&
    minDist > 0 &&
    sharedDistinctive / minDist >= CLUSTER_DISTINCTIVE_COVERAGE_THRESHOLD &&
    combinedDice >= 0.42
  ) {
    return true
  }

  return false
}

/**
 * Determine whether two articles describe the same real-world event within a 48-hour window
 * around their publication timestamps, using integer-preserving title/summary tokens and
 * distinctive-token guards to avoid false merges on shared brand/location terms.
 */
export function areSameEventArticles(
  a: ClusterArticleInput,
  b: ClusterArticleInput,
  threshold = DEFAULT_CLUSTER_TITLE_THRESHOLD,
): boolean {
  return areSamePrecomputedArticles(
    precomputeClusterArticle(a),
    precomputeClusterArticle(b),
    threshold,
  )
}

export function titleOverlapScore(titleA: string, titleB: string): number {
  return diceFromSets(tokenizeTitle(titleA), tokenizeTitle(titleB))
}

function makeClusterId(seed: string): string {
  return `evt-${createHash('sha256').update(seed).digest('hex').slice(0, 10)}`
}

class DisjointSet {
  private readonly parent: number[]

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i)
  }

  find(x: number): number {
    let root = x
    while (this.parent[root] !== root) {
      root = this.parent[root]!
    }
    let curr = x
    while (curr !== root) {
      const next = this.parent[curr]!
      this.parent[curr] = root
      curr = next
    }
    return root
  }

  union(a: number, b: number): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) {
      this.parent[rb] = ra
    }
  }
}

/**
 * Compute the lookback `windowStartIso` for querying recent cluster candidates before
 * `assignEventClusters`. Uses `min(now, earliest valid publishedAt in records) - 48h`,
 * capped at 35 days before `now` so multi-day backfills cluster against contemporaneous rows.
 */
export function computeClusterWindowStartIso(
  records: readonly Pick<MentionRecord, 'publishedAt'>[],
  now: Date = new Date(),
): string {
  const nowMs = now.getTime()
  let earliestMs = nowMs
  for (const r of records) {
    const ts = Date.parse(r.publishedAt)
    if (Number.isFinite(ts) && ts < earliestMs) {
      earliestMs = ts
    }
  }
  const minAllowedMs = nowMs - MAX_CLUSTER_LOOKBACK_MS
  const targetMs = Math.max(minAllowedMs, earliestMs - CLUSTER_WINDOW_MS)
  return toVietnamIso(new Date(targetMs)).iso
}

/**
 * Group articles describing the same event within a 48-hour window into one `eventClusterId`
 * using Union-Find (connected components) across `recentCandidates` and incoming `records`.
 */
export function assignEventClusters(
  records: MentionRecord[],
  recentCandidates: readonly RecentClusterCandidate[] = [],
  threshold = DEFAULT_CLUSTER_TITLE_THRESHOLD,
): MentionRecord[] {
  if (records.length === 0) return records

  const candidateCount = recentCandidates.length
  const totalCount = candidateCount + records.length
  const dsu = new DisjointSet(totalCount)
  const precomputed: PrecomputedClusterArticle[] = []
  const firstIndexByClusterId = new Map<string, number>()

  for (let i = 0; i < candidateCount; i += 1) {
    const c = recentCandidates[i]!
    precomputed.push(precomputeClusterArticle(c))
    const cid = c.eventClusterId?.trim()
    if (cid) {
      const existing = firstIndexByClusterId.get(cid)
      if (existing !== undefined) dsu.union(existing, i)
      else firstIndexByClusterId.set(cid, i)
    }
  }

  for (let r = 0; r < records.length; r += 1) {
    const idx = candidateCount + r
    const rec = records[r]!
    precomputed.push(precomputeClusterArticle(rec))
    const cid = rec.eventClusterId?.trim()
    if (cid) {
      const existing = firstIndexByClusterId.get(cid)
      if (existing !== undefined) dsu.union(existing, idx)
      else firstIndexByClusterId.set(cid, idx)
    }
  }

  for (let j = candidateCount; j < totalCount; j += 1) {
    const pj = precomputed[j]!
    if (Number.isNaN(pj.ts)) continue
    for (let i = 0; i < j; i += 1) {
      if (dsu.find(i) === dsu.find(j)) continue
      if (areSamePrecomputedArticles(precomputed[i]!, pj, threshold)) {
        dsu.union(i, j)
      }
    }
  }

  const componentMembers = new Map<number, number[]>()
  for (let i = 0; i < totalCount; i += 1) {
    const root = dsu.find(i)
    const arr = componentMembers.get(root)
    if (arr) arr.push(i)
    else componentMembers.set(root, [i])
  }

  for (const members of componentMembers.values()) {
    const recordIndices = members.filter(idx => idx >= candidateCount)
    if (recordIndices.length === 0) continue

    let chosenClusterId: string | null = null
    for (const idx of members) {
      if (idx < candidateCount) {
        const c = recentCandidates[idx]!
        chosenClusterId = c.eventClusterId?.trim() || makeClusterId(`${c.id}:${c.title}`)
        break
      }
    }
    if (!chosenClusterId) {
      for (const idx of recordIndices) {
        const rec = records[idx - candidateCount]!
        const existing = rec.eventClusterId?.trim()
        if (existing) {
          chosenClusterId = existing
          break
        }
      }
    }
    if (!chosenClusterId) {
      const firstRec = records[recordIndices[0]! - candidateCount]!
      chosenClusterId = makeClusterId(`${firstRec.publishedDate}:${firstRec.title}`)
    }

    for (const idx of recordIndices) {
      records[idx - candidateCount]!.eventClusterId = chosenClusterId
    }
  }

  return records
}

export interface ConsolidatableMention extends ClusterArticleInput {
  id: string
  eventClusterId?: string | null
}

export interface ConsolidateClusterOptions {
  /** Cluster IDs already linked to an IncidentCase take priority as the representative ID. */
  preferredClusterIds?: ReadonlySet<string>
  threshold?: number
}

/**
 * Consolidate stored mentions into unified event clusters using Union-Find.
 * Preserves existing `eventClusterId` groupings while merging separate clusters whose articles
 * satisfy `areSameEventArticles`, choosing a deterministic representative `clusterId`.
 */
export function consolidateMentionClusters<T extends ConsolidatableMention>(
  mentions: readonly T[],
  options?: ConsolidateClusterOptions,
): Map<string, T[]> {
  const result = new Map<string, T[]>()
  if (mentions.length === 0) return result

  const threshold = options?.threshold ?? DEFAULT_CLUSTER_TITLE_THRESHOLD
  const preferred = options?.preferredClusterIds
  const dsu = new DisjointSet(mentions.length)
  const precomputed: PrecomputedClusterArticle[] = []
  const firstByClusterId = new Map<string, number>()

  for (let i = 0; i < mentions.length; i += 1) {
    const m = mentions[i]!
    precomputed.push(precomputeClusterArticle(m))
    const cid = m.eventClusterId?.trim()
    if (cid) {
      const existing = firstByClusterId.get(cid)
      if (existing !== undefined) dsu.union(existing, i)
      else firstByClusterId.set(cid, i)
    }
  }

  for (let i = 0; i < mentions.length; i += 1) {
    const pi = precomputed[i]!
    if (Number.isNaN(pi.ts)) continue
    for (let j = i + 1; j < mentions.length; j += 1) {
      if (dsu.find(i) === dsu.find(j)) continue
      if (areSamePrecomputedArticles(pi, precomputed[j]!, threshold)) {
        dsu.union(i, j)
      }
    }
  }

  const components = new Map<number, T[]>()
  for (let i = 0; i < mentions.length; i += 1) {
    const root = dsu.find(i)
    const arr = components.get(root)
    if (arr) arr.push(mentions[i]!)
    else components.set(root, [mentions[i]!])
  }

  for (const items of components.values()) {
    const counts = new Map<string, number>()
    for (const m of items) {
      const cid = m.eventClusterId?.trim()
      if (cid) counts.set(cid, (counts.get(cid) ?? 0) + 1)
    }

    let chosenId: string | null = null
    if (preferred && counts.size > 0) {
      let bestCount = -1
      for (const [cid, count] of counts.entries()) {
        if (preferred.has(cid) && count > bestCount) {
          chosenId = cid
          bestCount = count
        }
      }
    }
    if (!chosenId && counts.size > 0) {
      let bestCount = -1
      for (const [cid, count] of counts.entries()) {
        if (count > bestCount) {
          chosenId = cid
          bestCount = count
        }
      }
    }
    if (!chosenId) {
      chosenId = items[0]!.id
    }

    result.set(chosenId, items)
  }

  return result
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
