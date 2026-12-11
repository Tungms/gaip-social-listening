import { buildGoogleNewsRssUrl, parseFeedXml } from '../adapters/rss-news.ts'
import { canonicalizeUrl, normalizeMention, toVietnamIso } from '../pipeline/normalize.ts'
import type { AsyncMentionRepository, MentionRepository } from '../storage/repository.ts'
import type {
  IncidentCase,
  MentionRecord,
  RawMentionInput,
  SpreadRadarMention,
  SpreadRadarResult,
  SpreadRadarTrend,
} from '../types.ts'

const LIVE_RSS_TIMEOUT_MS = 6_000
const REPO_LOOKBACK_DAYS = 30

export interface ExtractedCaseKeywords {
  anchorTerms: string[]
  distinctiveTerms: string[]
  searchQueries: string[]
  displayKeywords: string[]
  watchlistKeywords: string[]
}

export interface RunSpreadRadarInput {
  incidentCase: IncidentCase
  repo: MentionRepository | AsyncMentionRepository
  fetchImpl?: typeof fetch
  liveFetcher?: (query: string, signal?: AbortSignal) => Promise<RawMentionInput[]>
  signal?: AbortSignal
  now?: Date
}

export interface RunSpreadRadarOutput {
  radar: SpreadRadarResult
  discoveredMentions: MentionRecord[]
}

const MULTIWORD_ANCHORS: ReadonlyArray<{ norm: string; display: string }> = [
  { norm: 'phú quốc', display: 'Phú Quốc' },
  { norm: 'apec 2027', display: 'APEC 2027' },
  { norm: 'sun group', display: 'Sun Group' },
  { norm: 'sun world', display: 'Sun World' },
  { norm: 'kiên giang', display: 'Kiên Giang' },
  { norm: 'an giang', display: 'An Giang' },
  { norm: 'việt nam', display: 'Việt Nam' },
  { norm: 'đảo ngọc', display: 'Đảo Ngọc' },
  { norm: 'du lịch', display: 'Du lịch' },
]

const SINGLEWORD_ANCHORS = new Map<string, string>([
  ['apec', 'APEC'],
  ['sungroup', 'Sun Group'],
  ['vietnam', 'Việt Nam'],
])

const ANCHOR_SUBWORDS = new Set([
  'phú', 'quốc', 'kiên', 'giang', 'an', 'việt', 'nam', 'sun', 'group', 'world', 'apec', 'đảo', 'ngọc', 'du', 'lịch',
])

const VIETNAMESE_STOPWORDS = new Set([
  'và', 'của', 'cho', 'với', 'tại', 'các', 'những', 'một', 'hai', 'ba', 'bốn', 'sáu', 'bảy', 'tám', 'chín', 'mười',
  'trăm', 'nghìn', 'triệu', 'được', 'trong', 'trên', 'khi', 'này', 'đã', 'đang', 'sẽ', 'từ', 'về', 'đến', 'theo',
  'sau', 'trước', 'bị', 'là', 'có', 'không', 'nhiều', 'người', 'ngày', 'tháng', 'năm', 'tin', 'bài', 'mới',
  'cũng', 'nhưng', 'nên', 'vì', 'do', 'bởi', 'như', 'hay', 'hoặc', 'còn', 'rất', 'quá', 'lại', 'để', 'vào', 'ra',
  'lên', 'xuống', 'tới', 'qua', 'ở', 'vụ', 'việc', 'sự', 'hiện', 'nay', 'đây', 'đó', 'nào', 'gì', 'ai', 'sao',
  'thế', 'nhất', 'hơn', 'cùng', 'giữa', 'ngoài', 'dưới', 'mọi', 'toàn', 'bộ', 'chỉ', 'vẫn', 'vừa', 'ngay', 'rồi',
  'lúc', 'nơi', 'chỗ', 'cách', 'bên', 'đối', 'tượng', 'nhóm', 'công', 'dân', 'tỉnh', 'thành', 'phố', 'huyện', 'xã',
  'phường', 'khu', 'vực', 'địa', 'bàn', 'hồ', 'sơ', 'khủng', 'hoảng', 'truyền', 'thông', 'mạng', 'hội', 'báo', 'chí',
  // Generic Vietnamese syllables that must never become standalone tokens/keywords
  'chức', 'tổ', 'cơ', 'quan', 'hành', 'vi', 'phụ', 'nữ', 'liên', 'năng', 'lực', 'trách', 'nhiệm', 'thời', 'gian',
  'báo', 'xác', 'minh', 'điều', 'tra', 'xử', 'lý', 'khách', 'ban', 'ngành', 'cục', 'sở', 'chính', 'phủ', 'thủ',
  'tướng', 'chủ', 'tịch', 'phó', 'trưởng', 'phòng', 'giám', 'đốc', 'bổ', 'nhậm', 'giữ', 'đầu', 'cuối', 'lần',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'after', 'about',
])

/** Generic multi-word Vietnamese administrative/filler compounds consumed atomically without becoming incident keywords. */
const GENERIC_COMPOUNDS = new Set([
  'tổ chức', 'cơ quan', 'chức năng', 'phụ nữ', 'công dân', 'hành vi', 'xử lý', 'điều tra',
  'thông báo', 'xác minh', 'trách nhiệm', 'thời gian', 'liên quan', 'đối tượng', 'địa bàn',
  'cơ quan chức năng', 'người phụ nữ', 'nhóm người',
])

/** Known Vietnamese incident & hospitality multi-word compounds worth preserving intact. */
const INCIDENT_COMPOUNDS = new Set([
  'xuất nhập cảnh', 'khởi tố', 'trái phép', 'lưu trú', 'cư trú', 'quá hạn', 'tạm giữ', 'bắt giữ',
  'trục xuất', 'nhập cảnh', 'xuất cảnh', 'an ninh', 'cáp treo', 'hòn thơm', 'xếp hàng',
  'chặt chém', 'hét giá', 'tăng giá', 'cúp điện', 'mất điện', 'mất nước',
  'tai nạn', 'cháy nổ', 'ô nhiễm', 'rác thải', 'ngập úng', 'sạt lở', 'sự cố',
  'quá tải', 'kẹt xe', 'ùn tắc', 'hủy chuyến', 'trễ chuyến', 'ngộ độc',
  'lừa đảo', 'tẩy chay', 'mất tích', 'sai phạm', 'thu hồi', 'hành hung',
  'đánh nhau', 'mất cắp', 'đình công', 'vỡ trận', 'hoàng hôn', 'bãi sao',
  'an thới', 'dương đông', 'gành dầu', 'bãi trường', 'bãi kem', 'cầu hôn',
  'nước ngoài', 'ở lại', 'chờ đợi', 'dịch vụ', 'giá vé', 'nhà ga',
])

function normalizeNfcLower(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsWholeTerm(normalizedText: string, normalizedTerm: string): boolean {
  if (!normalizedText || !normalizedTerm) return false
  const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(normalizedTerm)}(?=$|[^\\p{L}\\p{N}])`, 'u')
  return pattern.test(normalizedText)
}

function isCapitalizedToken(token: string): boolean {
  if (token.length < 2) return false
  const first = token[0]!
  return first === first.toUpperCase() && first !== first.toLowerCase()
}

function extractProperNouns(rawText: string): string[] {
  const results: string[] = []
  // Split into sentence-like segments so we don't blindly treat every sentence-start word as a proper noun
  const segments = rawText.normalize('NFC').split(/[.!?\n:;\-–—|()[\]"]+/)
  for (const seg of segments) {
    const words = seg
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      .filter((w) => w.length >= 2)

    for (let i = 0; i < words.length; i += 1) {
      const w = words[i]!
      const next = words[i + 1]
      // Two adjacent capitalized words (e.g. "Hòn Thơm", "Bãi Sao", "Cáp Treo", "Phú Quốc")
      if (isCapitalizedToken(w) && next && isCapitalizedToken(next)) {
        const pair = `${w} ${next}`
        results.push(pair)
        i += 1
        continue
      }
      // Single capitalized word inside a sentence, or containing digits/all-caps (e.g. "Bangladesh", "Kenh14", "APEC")
      if (
        isCapitalizedToken(w) &&
        (i > 0 || /[0-9]/.test(w) || w === w.toUpperCase() || w.length >= 6)
      ) {
        results.push(w)
      }
    }
  }
  return results
}

/**
 * Extract anchor terms (geo/brand) and distinctive incident tokens from a case
 * and its linked mentions, preserving Vietnamese diacritics and proper nouns.
 */
export function extractCaseKeywords(
  incidentCase: Pick<IncidentCase, 'title' | 'summary'>,
  linkedMentions: readonly Pick<MentionRecord, 'title'>[] = [],
): ExtractedCaseKeywords {
  const weightedSources: Array<{ text: string; weight: number }> = [
    { text: incidentCase.title || '', weight: 3 },
    { text: incidentCase.summary || '', weight: 1.8 },
    ...linkedMentions.slice(0, 6).map((m) => ({ text: m.title || '', weight: 1.5 })),
  ].filter((s) => s.text.trim().length > 0)

  const combinedRaw = weightedSources.map((s) => s.text).join(' . ')
  const combinedNorm = normalizeNfcLower(combinedRaw)

  // 1. Identify anchor terms present in the case
  const anchorNormSet = new Set<string>()
  const anchorTerms: string[] = []
  for (const anchor of MULTIWORD_ANCHORS) {
    if (containsWholeTerm(combinedNorm, anchor.norm)) {
      anchorNormSet.add(anchor.norm)
      anchorTerms.push(anchor.display)
    }
  }
  for (const [norm, display] of SINGLEWORD_ANCHORS.entries()) {
    if (anchorNormSet.has(`${norm} 2027`)) continue
    if (containsWholeTerm(combinedNorm, norm) && !anchorNormSet.has(norm)) {
      anchorNormSet.add(norm)
      anchorTerms.push(display)
    }
  }

  // 2. Score distinctive candidate terms
  const scores = new Map<string, { display: string; score: number; isCompound: boolean; isProper: boolean }>()

  const bump = (rawTerm: string, delta: number, isCompound: boolean, isProper: boolean) => {
    const norm = normalizeNfcLower(rawTerm)
    if (!norm || norm.length < 3) return
    if (anchorNormSet.has(norm)) return
    if (VIETNAMESE_STOPWORDS.has(norm)) return
    if (GENERIC_COMPOUNDS.has(norm)) return
    if (/^\d+$/.test(norm)) return

    const parts = norm.split(' ')
    if (parts.length === 1 && ANCHOR_SUBWORDS.has(parts[0]!)) return
    if (parts.every((p) => VIETNAMESE_STOPWORDS.has(p) || ANCHOR_SUBWORDS.has(p))) return

    const prev = scores.get(norm)
    if (prev) {
      prev.score += delta
      if (isProper && !prev.isProper) {
        prev.display = rawTerm.trim()
        prev.isProper = true
      }
    } else {
      scores.set(norm, {
        display: rawTerm.trim(),
        score: delta,
        isCompound,
        isProper,
      })
    }
  }

  for (const src of weightedSources) {
    // 2a. Proper nouns / capitalized entities from original casing
    for (const proper of extractProperNouns(src.text)) {
      const norm = normalizeNfcLower(proper)
      if (!norm || anchorNormSet.has(norm) || VIETNAMESE_STOPWORDS.has(norm)) continue
      const isCompound = norm.includes(' ')
      bump(proper, src.weight * (isCompound ? 2.6 : 2.4), isCompound, true)
    }

    // 2b. Known Vietnamese 3-word and 2-word compounds & content tokens
    const normSrc = normalizeNfcLower(src.text)
    const tokens = normSrc.split(' ').filter(Boolean)
    const usedInCompound = new Set<number>()

    // First pass: 3-word compounds (e.g. "xuất nhập cảnh", "người phụ nữ")
    for (let i = 0; i < tokens.length - 2; i += 1) {
      if (usedInCompound.has(i) || usedInCompound.has(i + 1) || usedInCompound.has(i + 2)) continue
      const triple = `${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`
      if (GENERIC_COMPOUNDS.has(triple)) {
        usedInCompound.add(i)
        usedInCompound.add(i + 1)
        usedInCompound.add(i + 2)
        continue
      }
      if (INCIDENT_COMPOUNDS.has(triple)) {
        bump(triple, src.weight * 2.7, true, false)
        usedInCompound.add(i)
        usedInCompound.add(i + 1)
        usedInCompound.add(i + 2)
      }
    }

    // Second pass: 2-word compounds (anchors, generic fillers, incident compounds)
    for (let i = 0; i < tokens.length - 1; i += 1) {
      if (usedInCompound.has(i) || usedInCompound.has(i + 1)) continue
      const pair = `${tokens[i]} ${tokens[i + 1]}`
      if (anchorNormSet.has(pair) || GENERIC_COMPOUNDS.has(pair)) {
        usedInCompound.add(i)
        usedInCompound.add(i + 1)
        continue
      }
      if (INCIDENT_COMPOUNDS.has(pair)) {
        bump(pair, src.weight * 2.5, true, false)
        usedInCompound.add(i)
        usedInCompound.add(i + 1)
      }
    }

    for (let i = 0; i < tokens.length; i += 1) {
      if (usedInCompound.has(i)) continue
      const tok = tokens[i]!
      if (tok.length < 3 || VIETNAMESE_STOPWORDS.has(tok) || ANCHOR_SUBWORDS.has(tok)) continue
      if (/^\d+$/.test(tok)) continue
      const bonus = tok.length >= 6 ? 1.4 : 1.0
      bump(tok, src.weight * bonus, false, false)
    }
  }

  // Sort candidates by score descending, preferring compounds & proper nouns on ties
  const ranked = [...scores.entries()].sort((a, b) => {
    if (b[1].score !== a[1].score) return b[1].score - a[1].score
    if (b[1].isProper !== a[1].isProper) return Number(b[1].isProper) - Number(a[1].isProper)
    if (b[1].isCompound !== a[1].isCompound) return Number(b[1].isCompound) - Number(a[1].isCompound)
    return b[0].length - a[0].length
  })

  // Deduplicate: skip single words that are already covered by a higher-ranked compound
  const distinctiveTerms: string[] = []
  const coveredWords = new Set<string>()
  for (const [norm, entry] of ranked) {
    if (distinctiveTerms.length >= 8) break
    const parts = norm.split(' ')
    if (parts.length === 1 && coveredWords.has(parts[0]!)) continue
    distinctiveTerms.push(entry.display)
    for (const p of parts) coveredWords.add(p)
  }

  // Build concise search queries for Google News VN RSS
  const primaryAnchor = anchorTerms[0]
  const topDistinctive = distinctiveTerms.slice(0, 3)
  const searchQueries: string[] = []

  if (topDistinctive.length > 0) {
    const mainParts = [...topDistinctive.slice(0, 2)]
    if (primaryAnchor) mainParts.push(primaryAnchor)
    searchQueries.push(`${mainParts.join(' ')} when:14d`)

    if (distinctiveTerms.length >= 3) {
      const altParts = [distinctiveTerms[0]!, distinctiveTerms[2]!]
      if (primaryAnchor) altParts.push(primaryAnchor)
      const altQuery = `${altParts.join(' ')} when:14d`
      if (altQuery !== searchQueries[0]) {
        searchQueries.push(altQuery)
      }
    }
  } else if (primaryAnchor) {
    searchQueries.push(`${primaryAnchor} when:14d`)
  } else if (incidentCase.title.trim()) {
    const shortTitle = incidentCase.title.trim().split(/\s+/).slice(0, 6).join(' ')
    searchQueries.push(`${shortTitle} when:14d`)
  }

  // Display keywords (3–6 concise keywords for UI pills)
  const displayKeywords: string[] = []
  const seenDisplay = new Set<string>()
  for (const term of [...distinctiveTerms.slice(0, 4), ...anchorTerms.slice(0, 2)]) {
    const key = normalizeNfcLower(term)
    if (!key || seenDisplay.has(key)) continue
    seenDisplay.add(key)
    displayKeywords.push(term)
    if (displayKeywords.length >= 6) break
  }

  // Contextual multi-word Watchlist keywords (2–4 phrases combining anchor + incident terms).
  // Invariant: NEVER emit single-word/generic syllables, bare anchors, or bare single incident compounds.
  const watchlistKeywords: string[] = []
  const seenWatchlistBag = new Set<string>()

  const tryAddWatchlistPhrase = (parts: readonly string[]) => {
    if (watchlistKeywords.length >= 4) return
    const cleanedParts = parts.map((p) => p.trim()).filter(Boolean)
    if (cleanedParts.length < 2) return
    const phrase = cleanedParts.join(' ').replace(/\s+/g, ' ').trim()
    const normPhrase = normalizeNfcLower(phrase)
    if (!normPhrase) return
    const words = normPhrase.split(' ').filter(Boolean)
    if (words.length < 2) return
    if (anchorNormSet.has(normPhrase)) return
    if (INCIDENT_COMPOUNDS.has(normPhrase) || GENERIC_COMPOUNDS.has(normPhrase)) return
    if (words.every((w) => VIETNAMESE_STOPWORDS.has(w))) return

    const bagKey = [...new Set(words)].sort().join(' ')
    if (seenWatchlistBag.has(bagKey)) return
    seenWatchlistBag.add(bagKey)
    watchlistKeywords.push(phrase)
  }

  const topForWatchlist = distinctiveTerms.slice(0, 4)
  if (primaryAnchor && topForWatchlist.length > 0) {
    // 1. Anchor + top distinctive term (e.g. "Phú Quốc Bangladesh")
    tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[0]!])
    // 2. Top distinctive + 2nd/3rd distinctive (e.g. "Bangladesh trái phép" / "Bangladesh khởi tố")
    if (topForWatchlist.length >= 3) {
      tryAddWatchlistPhrase([topForWatchlist[0]!, topForWatchlist[2]!])
    }
    if (topForWatchlist.length >= 2) {
      tryAddWatchlistPhrase([topForWatchlist[1]!, topForWatchlist[0]!, primaryAnchor])
      tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[1]!])
    }
    if (topForWatchlist.length >= 3) {
      tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[2]!])
    }
  } else if (topForWatchlist.length >= 2) {
    tryAddWatchlistPhrase([topForWatchlist[0]!, topForWatchlist[1]!])
    if (topForWatchlist.length >= 3) {
      tryAddWatchlistPhrase([topForWatchlist[0]!, topForWatchlist[2]!])
      tryAddWatchlistPhrase([topForWatchlist[1]!, topForWatchlist[2]!])
    }
  }

  // Fallback when case has very sparse text: compose a contextual multi-word phrase from meaningful title words
  if (watchlistKeywords.length === 0 && incidentCase.title.trim()) {
    const titleWords = incidentCase.title
      .normalize('NFC')
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      .filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(normalizeNfcLower(w)))
    if (titleWords.length >= 2) {
      const fallbackPhrase = titleWords.slice(0, 4).join(' ')
      const normFallback = normalizeNfcLower(fallbackPhrase)
      if (!anchorNormSet.has(normFallback) && !INCIDENT_COMPOUNDS.has(normFallback)) {
        watchlistKeywords.push(fallbackPhrase)
      }
    }
  }

  return {
    anchorTerms,
    distinctiveTerms,
    searchQueries,
    displayKeywords,
    watchlistKeywords,
  }
}

function isSpecificDistinctiveTerm(term: string): boolean {
  const norm = normalizeNfcLower(term)
  if (norm.includes(' ')) return true // 2-word Vietnamese compound (e.g. "cáp treo", "trái phép", "khởi tố")
  if (norm.length >= 5) return true // Specific token / proper noun (e.g. "bangladesh", "kenh14")
  if (isCapitalizedToken(term) && term.length >= 4) return true
  return false
}

/**
 * Order-independent token-bag matching against extracted case keywords.
 * Matches when text contains >= 2 distinctive tokens, OR 1 specific distinctive token + >= 1 anchor term.
 */
export function matchesCaseTokens(text: string, extracted: ExtractedCaseKeywords): boolean {
  const normText = normalizeNfcLower(text)
  if (!normText) return false

  const matchedDistinctive: string[] = []
  for (const term of extracted.distinctiveTerms) {
    const normTerm = normalizeNfcLower(term)
    if (normTerm && containsWholeTerm(normText, normTerm)) {
      matchedDistinctive.push(term)
    }
  }

  let anchorHits = 0
  for (const anchor of extracted.anchorTerms) {
    const normAnchor = normalizeNfcLower(anchor)
    if (normAnchor && containsWholeTerm(normText, normAnchor)) {
      anchorHits += 1
    }
  }

  if (extracted.distinctiveTerms.length === 0) {
    return anchorHits >= 1
  }

  if (matchedDistinctive.length >= 2) {
    return true
  }

  if (matchedDistinctive.length === 1 && anchorHits >= 1) {
    return isSpecificDistinctiveTerm(matchedDistinctive[0]!)
  }

  return false
}

function normalizeTitleFingerprint(title: string): string {
  return normalizeNfcLower(title)
    .split(' ')
    .filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(w))
    .slice(0, 12)
    .join(' ')
}

function computeSpreadTrend(params: {
  totalRelated: number
  newlyDiscoveredCount: number
  tierBreakdown: { tier1: number; tier2: number; tier3: number }
}): { trend: SpreadRadarTrend; trendReason: string } {
  const { totalRelated, newlyDiscoveredCount, tierBreakdown } = params
  const tierDetail = `Tier 1: ${tierBreakdown.tier1}, Tier 2: ${tierBreakdown.tier2}, Tier 3: ${tierBreakdown.tier3}`

  if (totalRelated >= 8 || tierBreakdown.tier1 >= 2) {
    return {
      trend: 'surging',
      trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — độ lan truyền đang bùng phát trên các đầu báo trọng điểm, cần kích hoạt ứng phó ngay.`,
    }
  }

  if (totalRelated >= 3 || tierBreakdown.tier1 >= 1 || tierBreakdown.tier2 >= 2) {
    return {
      trend: 'rising',
      trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — độ lan truyền đang tăng, cần bám sát diễn biến và chuẩn bị phát ngôn.`,
    }
  }

  return {
    trend: 'calm',
    trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — phạm vi lan truyền hiện đang ở mức ổn định.`,
  }
}

async function fetchGoogleNewsLive(
  query: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<RawMentionInput[]> {
  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(), LIVE_RSS_TIMEOUT_MS)
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal

  try {
    const url = buildGoogleNewsRssUrl(query)
    const res = await fetchImpl(url, {
      signal: combinedSignal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; GAIP-SocialListening/0.3)',
        accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    })
    if (!res.ok) return []
    const xml = await res.text()
    return parseFeedXml(xml, { name: 'Google News VN', isGoogleNews: true })
  } catch (err) {
    if (signal?.aborted) throw err
    // Graceful fallback to repo-only on network or timeout error
    return []
  } finally {
    clearTimeout(timer)
  }
}

function toRadarMention(mention: MentionRecord, alreadyLinked: boolean): SpreadRadarMention {
  const rawSnippet = (mention.summary || mention.content || '').replace(/\s+/g, ' ').trim()
  const snippet = rawSnippet.length > 180 ? `${rawSnippet.slice(0, 179)}…` : rawSnippet
  return {
    id: mention.id,
    title: mention.title,
    url: mention.url,
    sourceName: mention.publisher,
    channel: mention.channelType,
    tier: mention.publisherTier,
    sentiment: mention.sentiment,
    publishedDate: mention.publishedDate,
    alreadyLinked,
    ...(snippet ? { snippet } : {}),
  }
}

/**
 * Scan stored mentions (30-day window) + live Google News VN RSS using token-bag
 * keyword matching to measure how widely an incident case is spreading.
 */
export async function runSpreadRadar(input: RunSpreadRadarInput): Promise<RunSpreadRadarOutput> {
  const now = input.now ?? new Date()
  const scannedAt = toVietnamIso(now).iso
  const lookbackDate = toVietnamIso(new Date(now.getTime() - REPO_LOOKBACK_DAYS * 24 * 3600 * 1000)).date

  const [linkedRecords, recentResult] = await Promise.all([
    input.incidentCase.mentionIds.length > 0
      ? Promise.resolve(input.repo.getByIds(input.incidentCase.mentionIds))
      : Promise.resolve([]),
    Promise.resolve(input.repo.query({ dateFrom: lookbackDate, limit: 200 })),
  ])

  const extracted = extractCaseKeywords(input.incidentCase, linkedRecords)

  // Build lookup sets for already-linked mentions
  const linkedIdSet = new Set(input.incidentCase.mentionIds)
  const linkedUrlSet = new Set(linkedRecords.map((m) => canonicalizeUrl(m.url)))
  const linkedTitleSet = new Set(
    linkedRecords.map((m) => normalizeTitleFingerprint(m.title)).filter(Boolean),
  )

  // Live Google News VN RSS query (top search query, 6000ms timeout, graceful fallback)
  let liveNormalized: MentionRecord[] = []
  const primaryQuery = extracted.searchQueries[0]
  if (primaryQuery && !input.signal?.aborted) {
    try {
      const rawItems = input.liveFetcher
        ? await input.liveFetcher(primaryQuery, input.signal)
        : await fetchGoogleNewsLive(primaryQuery, input.fetchImpl ?? fetch, input.signal)
      liveNormalized = rawItems.map((raw) => normalizeMention(raw, now))
    } catch (err) {
      if (input.signal?.aborted) throw err
      liveNormalized = []
    }
  }

  // Deduplicate across linkedRecords, recent repo matches, and live RSS matches
  const seenUrls = new Set<string>()
  const seenTitles = new Set<string>()
  const seenIds = new Set<string>()

  const matchedEntries: Array<{ record: MentionRecord; alreadyLinked: boolean }> = []

  const tryAdd = (record: MentionRecord, forceLinked: boolean) => {
    const canonUrl = canonicalizeUrl(record.url)
    const titleFp = normalizeTitleFingerprint(record.title)
    if (seenIds.has(record.id)) return
    if (canonUrl && seenUrls.has(canonUrl)) return
    if (titleFp && titleFp.length >= 12 && seenTitles.has(titleFp)) return

    const alreadyLinked =
      forceLinked ||
      linkedIdSet.has(record.id) ||
      (canonUrl ? linkedUrlSet.has(canonUrl) : false) ||
      (titleFp.length >= 12 ? linkedTitleSet.has(titleFp) : false)

    seenIds.add(record.id)
    if (canonUrl) seenUrls.add(canonUrl)
    if (titleFp && titleFp.length >= 12) seenTitles.add(titleFp)
    matchedEntries.push({ record, alreadyLinked })
  }

  // 1. Always include already-linked mentions of this case first
  for (const m of linkedRecords) {
    tryAdd(m, true)
  }

  // 2. Stored repo mentions matching case tokens
  for (const m of recentResult.items) {
    const haystack = `${m.title} ${m.summary ?? ''} ${m.content}`
    if (matchesCaseTokens(haystack, extracted)) {
      tryAdd(m, false)
    }
  }

  // 3. Live Google News RSS mentions matching case tokens
  for (const m of liveNormalized) {
    const haystack = `${m.title} ${m.content}`
    if (matchesCaseTokens(haystack, extracted)) {
      tryAdd(m, false)
    }
  }

  // Sort: newest publishedDate first, then higher tier (Tier 1 before Tier 3)
  matchedEntries.sort((a, b) => {
    if (b.record.publishedDate !== a.record.publishedDate) {
      return b.record.publishedDate.localeCompare(a.record.publishedDate)
    }
    return a.record.publisherTier - b.record.publisherTier
  })

  const tierBreakdown = { tier1: 0, tier2: 0, tier3: 0 }
  const channelBreakdown = { press: 0, social: 0 }
  let alreadyLinkedCount = 0
  let newlyDiscoveredCount = 0
  const discoveredMentions: MentionRecord[] = []

  const matchedMentions: SpreadRadarMention[] = matchedEntries.map(({ record, alreadyLinked }) => {
    if (record.publisherTier === 1) tierBreakdown.tier1 += 1
    else if (record.publisherTier === 2) tierBreakdown.tier2 += 1
    else tierBreakdown.tier3 += 1

    if (record.channelType === 'press') channelBreakdown.press += 1
    else channelBreakdown.social += 1

    if (alreadyLinked) {
      alreadyLinkedCount += 1
    } else {
      newlyDiscoveredCount += 1
      discoveredMentions.push(record)
    }

    return toRadarMention(record, alreadyLinked)
  })

  const totalRelated = matchedMentions.length
  const { trend, trendReason } = computeSpreadTrend({
    totalRelated,
    newlyDiscoveredCount,
    tierBreakdown,
  })

  const radar: SpreadRadarResult = {
    caseId: input.incidentCase.id,
    scannedAt,
    keywordsUsed: extracted.displayKeywords,
    totalRelated,
    alreadyLinkedCount,
    newlyDiscoveredCount,
    tierBreakdown,
    channelBreakdown,
    trend,
    trendReason,
    matchedMentions,
  }

  return { radar, discoveredMentions }
}
