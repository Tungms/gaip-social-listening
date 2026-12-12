import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-web'

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  bull: '•',
  middot: '·',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  aacute: 'á',
  Aacute: 'Á',
  agrave: 'à',
  Agrave: 'À',
  acirc: 'â',
  Acirc: 'Â',
  atilde: 'ã',
  Atilde: 'Ã',
  eacute: 'é',
  Eacute: 'É',
  egrave: 'è',
  Egrave: 'È',
  ecirc: 'ê',
  Ecirc: 'Ê',
  iacute: 'í',
  Iacute: 'Í',
  igrave: 'ì',
  Igrave: 'Ì',
  icirc: 'î',
  Icirc: 'Î',
  oacute: 'ó',
  Oacute: 'Ó',
  ograve: 'ò',
  Ograve: 'Ò',
  ocirc: 'ô',
  Ocirc: 'Ô',
  otilde: 'õ',
  Otilde: 'Õ',
  uacute: 'ú',
  Uacute: 'Ú',
  ugrave: 'ù',
  Ugrave: 'Ù',
  ucirc: 'û',
  Ucirc: 'Û',
  yacute: 'ý',
  Yacute: 'Ý',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
}

function isValidUnicodeCodePoint(code: number): boolean {
  return Number.isFinite(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g, (full, hex?: string, dec?: string, name?: string) => {
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16)
      return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full
    }
    if (dec !== undefined) {
      const code = Number.parseInt(dec, 10)
      return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full
    }
    if (name !== undefined) {
      return HTML_ENTITIES[name] ?? HTML_ENTITIES[name.toLowerCase()] ?? full
    }
    return full
  })
}

export function stripHtmlTagsOnly(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr|article|section)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, '\n')
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function stripHtmlToText(html: string): string {
  const withoutTags = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr|article|section)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, '\n')
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ')

  return decodeHtmlEntities(withoutTags)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export interface EnrichResult {
  text: string
  via: 'ctx.web' | 'http_fetch'
  statusCode?: number
  truncated: boolean
}

const MAX_ENRICHED_CHARS = 12_000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 5
const DEFAULT_FETCH_TIMEOUT_MS = 15_000

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
])

const ALLOWED_TEXT_MIME_TYPES = new Set([
  '',
  'text/html',
  'application/xhtml+xml',
  'text/plain',
])

function isBlockedIpv4Octets(a: number, b: number): boolean {
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
  if (a === 192 && b === 168) return true // 192.168.0.0/16
  if (a >= 224) return true // multicast & reserved
  return false
}

function parseIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0].toLowerCase()
  let input = withoutZone

  // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) to two 16-bit hex groups
  const lastColon = input.lastIndexOf(':')
  if (lastColon !== -1 && input.slice(lastColon + 1).includes('.')) {
    const v4Parts = input.slice(lastColon + 1).split('.').map(Number)
    if (v4Parts.length !== 4 || v4Parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) {
      return null
    }
    const hi = ((v4Parts[0] << 8) | v4Parts[1]).toString(16)
    const lo = ((v4Parts[2] << 8) | v4Parts[3]).toString(16)
    input = `${input.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = input.split('::')
  if (halves.length > 2) return null

  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - (left.length + right.length)
  if (halves.length === 1 && missing !== 0) return null
  if (halves.length === 2 && missing < 0) return null

  const fullParts = halves.length === 2
    ? [...left, ...Array<string>(missing).fill('0'), ...right]
    : left

  if (fullParts.length !== 8) return null
  const groups = fullParts.map(part => Number.parseInt(part, 16))
  if (groups.some(g => Number.isNaN(g) || g < 0 || g > 0xffff)) return null
  return groups
}

function isBlockedIp(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '').split('%')[0]
  const family = isIP(clean)
  if (family === 4) {
    const parts = clean.split('.').map(Number)
    if (parts.length !== 4) return true
    return isBlockedIpv4Octets(parts[0], parts[1])
  }
  if (family === 6) {
    const groups = parseIpv6Groups(clean)
    if (!groups) return true
    const allZero = groups.every(g => g === 0)
    if (allZero) return true // ::
    const isLoopback = groups.slice(0, 7).every(g => g === 0) && groups[7] === 1
    if (isLoopback) return true // ::1
    if ((groups[0] & 0xfe00) === 0xfc00) return true // fc00::/7 (unique local)
    if ((groups[0] & 0xffc0) === 0xfe80) return true // fe80::/10 (link-local)
    if ((groups[0] & 0xff00) === 0xff00) return true // ff00::/8 (multicast)
    // IPv4-mapped ::ffff:0:0/96
    if (groups.slice(0, 5).every(g => g === 0) && groups[5] === 0xffff) {
      return isBlockedIpv4Octets((groups[6] >> 8) & 0xff, groups[6] & 0xff)
    }
    // IPv4-compatible ::/96
    if (groups.slice(0, 6).every(g => g === 0)) {
      return isBlockedIpv4Octets((groups[6] >> 8) & 0xff, groups[6] & 0xff)
    }
    // NAT64 64:ff9b::/96
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every(g => g === 0)) {
      return isBlockedIpv4Octets((groups[6] >> 8) & 0xff, groups[6] & 0xff)
    }
    return false
  }
  return false
}

/**
 * Validate that a URL points to a public HTTP(S) host and does not target
 * loopback, private networks, link-local, or cloud metadata addresses.
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  allowPrivateForLocalTest = false,
  options?: { skipDnsLookup?: boolean },
): Promise<URL> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`URL không hợp lệ: ${rawUrl}`)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Giao thức URL không được phép (${parsed.protocol}); chỉ chấp nhận http: hoặc https:.`)
  }

  if (allowPrivateForLocalTest) {
    return parsed
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (!host) {
    throw new Error(`URL thiếu hostname hợp lệ: ${rawUrl}`)
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Chặn truy cập địa chỉ nội bộ/metadata (SSRF): ${host}`)
  }

  if (isIP(host) !== 0) {
    if (isBlockedIp(host)) {
      throw new Error(`Chặn truy cập IP nội bộ/loopback/metadata (SSRF): ${host}`)
    }
    return parsed
  }

  if (!options?.skipDnsLookup) {
    let records: Array<{ address: string; family: number }>
    try {
      records = await dnsLookup(host, { all: true })
    } catch (error) {
      throw new Error(`Không thể phân giải DNS cho ${host}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (records.length === 0) {
      throw new Error(`Không tìm thấy bản ghi DNS cho ${host}.`)
    }
    for (const record of records) {
      if (isBlockedIp(record.address)) {
        throw new Error(`Chặn truy cập ${host} vì phân giải tới IP nội bộ/metadata (${record.address}).`)
      }
    }
  }

  return parsed
}

export function isBinaryPayload(bytes: Uint8Array): boolean {
  if (bytes.length >= 4) {
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true
    // PDF: %PDF-
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return true
    // ZIP/DOCX/etc: PK\x03\x04
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return true
    // GIF: GIF8
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true
  }
  if (bytes.length >= 3) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true
  }
  const sampleLen = Math.min(bytes.length, 512)
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) return true
  }
  return false
}

export async function readResponseBytesLimited(
  response: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const reader = response.body?.getReader()
  if (!reader) {
    const text = await response.text()
    const encoded = new TextEncoder().encode(text)
    if (encoded.byteLength > maxBytes) {
      return { bytes: encoded.subarray(0, maxBytes), truncated: true }
    }
    return { bytes: encoded, truncated: false }
  }

  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      const remaining = maxBytes - total
      if (value.byteLength >= remaining) {
        chunks.push(value.subarray(0, remaining))
        total += remaining
        if (value.byteLength > remaining) truncated = true
        await reader.cancel().catch(() => undefined)
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { bytes: merged, truncated }
}

function isGoogleNewsWrapperUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return host === 'news.google.com' && (parsed.pathname.includes('/rss/articles/') || parsed.pathname.includes('/articles/'))
  } catch {
    return false
  }
}

function assertNotGoogleNewsStub(url: string, text: string): void {
  if (!isGoogleNewsWrapperUrl(url)) return
  const normalized = text.trim()
  if (normalized.length < 80 || /^google\s*news$/i.test(normalized)) {
    throw new Error('Link redirect của Google News chưa thể giải mã trực tiếp sang báo gốc; giữ nguyên nội dung tóm tắt từ RSS.')
  }
}

/**
 * Fetch clean full-text article content. Prefers `ctx.web.fetch` when mounted;
 * falls back to direct HTTP fetch with SSRF validation, manual redirect checks,
 * AbortSignal, body size cap, and HTML-to-text sanitization.
 */
export async function enrichArticleContent(
  ctx: Context,
  url: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<EnrichResult> {
  const skipDnsLookup = fetchImpl !== fetch
  await assertSafePublicUrl(url, false, { skipDnsLookup })

  const webService = ctx.get('web')
  if (webService) {
    try {
      const result = await webService.fetch({ url }, signal)
      if (typeof result.statusCode === 'number' && result.statusCode >= 400) {
        throw new Error(`Không thể tải nội dung bài viết qua ctx.web: HTTP ${result.statusCode}`)
      }
      const raw = result.body.kind === 'html'
        ? stripHtmlToText(result.body.content)
        : result.body.content.trim()
      assertNotGoogleNewsStub(url, raw)
      const truncated = result.truncated || raw.length > MAX_ENRICHED_CHARS
      return {
        text: raw.slice(0, MAX_ENRICHED_CHARS),
        via: 'ctx.web',
        statusCode: result.statusCode,
        truncated,
      }
    } catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof Error && error.message.includes('Google News')) throw error
      // Fall through to direct HTTP fetch when no web fetch provider is configured.
    }
  }

  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(), DEFAULT_FETCH_TIMEOUT_MS)
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal

  try {
    let currentUrl = url
    let response: Response | undefined

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertSafePublicUrl(currentUrl, false, { skipDnsLookup })
      const res = await fetchImpl(currentUrl, {
        signal: combinedSignal,
        redirect: 'manual',
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; GAIP-SocialListening/0.1)',
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        },
      })

      if (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) {
        if (hop === MAX_REDIRECTS) {
          throw new Error(`Quá số lần chuyển hướng tối đa (${MAX_REDIRECTS}) khi tải bài viết.`)
        }
        const location = res.headers.get('location')
        if (!location) {
          throw new Error(`Phản hồi HTTP ${res.status} thiếu header Location.`)
        }
        currentUrl = new URL(location, currentUrl).toString()
        await assertSafePublicUrl(currentUrl, false, { skipDnsLookup })
        continue
      }

      response = res
      break
    }

    if (!response) {
      throw new Error('Không nhận được phản hồi HTTP hợp lệ.')
    }

    if (!response.ok) {
      throw new Error(`Không thể tải nội dung bài viết: HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`)
    }

    const contentType = response.headers.get('content-type') ?? ''
    const mime = contentType.split(';')[0].trim().toLowerCase()
    if (!ALLOWED_TEXT_MIME_TYPES.has(mime)) {
      throw new Error(`Loại nội dung không được hỗ trợ để trích xuất văn bản: ${mime}`)
    }

    const { bytes, truncated: bodyTruncated } = await readResponseBytesLimited(response, MAX_RESPONSE_BYTES)
    if (isBinaryPayload(bytes)) {
      throw new Error('Phản hồi chứa dữ liệu nhị phân, không phải văn bản/HTML.')
    }

    const rawBody = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    const clean = mime === 'text/plain'
      ? rawBody.trim()
      : stripHtmlToText(rawBody)

    assertNotGoogleNewsStub(currentUrl, clean)
    if (isGoogleNewsWrapperUrl(url) && isGoogleNewsWrapperUrl(currentUrl)) {
      assertNotGoogleNewsStub(url, clean)
    }

    const truncated = bodyTruncated || clean.length > MAX_ENRICHED_CHARS
    return {
      text: clean.slice(0, MAX_ENRICHED_CHARS),
      via: 'http_fetch',
      statusCode: response.status,
      truncated,
    }
  } finally {
    clearTimeout(timer)
  }
}
