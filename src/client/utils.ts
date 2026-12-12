import { AI_DATE_INSTRUCTION, formatIsoDatesInText } from '../format-date.ts'
import type {
  CaseStatus,
  CrisisLevel,
  HandledStatus,
  MentionSource,
  MentionWithOverride,
  Sentiment,
  SocialCareChannel,
  SocialCareTag,
} from '../types.ts'
import type {
  BadgeTone,
  ClientContext,
  ClientLayoutService,
  ClientLocaleService,
  ClientUiWorkspaceService,
  RemoteResult,
} from './types.ts'

export const PKG_NAME = '@sungroup/gaip-social-listening'
export const PANEL_ID = 'social-listening'

const openCasesListeners = new Set<(count: number) => void>()

export function subscribeOpenCasesCount(listener: (count: number) => void): () => void {
  openCasesListeners.add(listener)
  return () => {
    openCasesListeners.delete(listener)
  }
}

export function notifyOpenCasesCount(count: number): void {
  for (const listener of openCasesListeners) {
    try {
      listener(count)
    } catch (_err) {
      // Ignore individual sidebar badge listener errors
    }
  }
}

export const CRISIS_BADGE: Record<CrisisLevel, BadgeTone> = {
  0: {
    label: 'Cấp 0 · Bình thường',
    className: 'gaip-sl-badge-c0',
    bg: 'var(--sl-ok-bg)',
    fg: 'var(--sl-ok)',
    border: 'var(--sl-ok-border)',
  },
  1: {
    label: 'Cấp 1 · Lưu ý',
    className: 'gaip-sl-badge-c1',
    bg: 'var(--sl-warn-bg)',
    fg: 'var(--sl-warn)',
    border: 'var(--sl-warn-border)',
  },
  2: {
    label: 'Cấp 2 · Cảnh báo sớm',
    className: 'gaip-sl-badge-c2',
    bg: 'var(--sl-orange-bg)',
    fg: 'var(--sl-orange)',
    border: 'var(--sl-orange-border)',
  },
  3: {
    label: 'Cấp 3 · Khẩn cấp',
    className: 'gaip-sl-badge-c3',
    bg: 'var(--sl-danger-bg)',
    fg: 'var(--sl-danger)',
    border: 'var(--sl-danger-border)',
  },
}

export const SENTIMENT_BADGE: Record<Sentiment | 'pending', BadgeTone> = {
  positive: {
    label: 'Tích cực',
    className: 'gaip-sl-badge-pos',
    bg: 'var(--sl-ok-bg)',
    fg: 'var(--sl-ok)',
    border: 'var(--sl-ok-border)',
  },
  neutral: {
    label: 'Trung tính',
    className: 'gaip-sl-badge-neu',
    bg: 'var(--sl-neutral-bg)',
    fg: 'var(--sl-neutral)',
    border: 'var(--sl-neutral-border)',
  },
  negative: {
    label: 'Tiêu cực',
    className: 'gaip-sl-badge-neg',
    bg: 'var(--sl-danger-bg)',
    fg: 'var(--sl-danger)',
    border: 'var(--sl-danger-border)',
  },
  pending: {
    label: 'Chờ phân tích',
    className: 'gaip-sl-badge-pen',
    bg: 'var(--sl-info-bg)',
    fg: 'var(--sl-info)',
    border: 'var(--sl-info-border)',
  },
}

export const SOCIAL_CARE_BADGE: Record<SocialCareTag, BadgeTone> = {
  normal: {
    label: 'Thông thường',
    className: 'gaip-sl-badge-neu',
    bg: 'var(--sl-neutral-bg)',
    fg: 'var(--sl-neutral)',
    border: 'var(--sl-neutral-border)',
  },
  real_customer: {
    label: 'Khách thật',
    className: 'gaip-sl-badge-customer',
    bg: 'var(--sl-sky-bg)',
    fg: 'var(--sl-sky)',
    border: 'var(--sl-sky-border)',
  },
  seeding_suspect: {
    label: 'Nghi Seeding',
    className: 'gaip-sl-badge-seeding',
    bg: 'var(--sl-purple-bg)',
    fg: 'var(--sl-purple)',
    border: 'var(--sl-purple-border)',
  },
  rumor: {
    label: 'Tin đồn / Chưa kiểm chứng',
    className: 'gaip-sl-badge-c2',
    bg: 'var(--sl-orange-bg)',
    fg: 'var(--sl-orange)',
    border: 'var(--sl-orange-border)',
  },
}

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  new: 'Mới',
  verifying: 'Xác minh',
  // Kept so cases stored with this status still open; the flow no longer sets it.
  pending_approval: 'Đang xác minh',
  mitigating: 'Đang xử lý',
  resolved: 'Đã xong',
}

export const HANDLED_STATUS_LABEL: Record<HandledStatus, string> = {
  new: 'Chưa xử lý',
  in_progress: 'Đang theo dõi',
  handled: 'Đã xử lý',
  ignored: 'Bỏ qua',
}

export const CHANNEL_LABEL: Record<SocialCareChannel, string> = {
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  press: 'Báo chí',
}

export const SOURCE_LABEL: Record<MentionSource, string> = {
  rss_news: 'RSS Báo chí VN + Google News',
  apify: 'Apify (Facebook / TikTok / YouTube)',
  smcc: 'SMCC.vn (Giai đoạn 2)',
  socialheat: 'SocialHeat (Giai đoạn 2)',
}

export const METRIC_SOURCE_LABEL: Record<string, string> = {
  smcc_views: 'Lượt đọc SMCC.vn',
  socialheat_reach: 'Tiếp cận SocialHeat',
  social_engagement_proxy: 'Tương tác MXH',
  unavailable: 'Báo chí không công khai lượt đọc',
}

export function formatNumber(n: unknown): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return n.toLocaleString('vi-VN')
}

export function safeText(v: unknown, fallback = '—'): string {
  if (v === null || v === undefined) return fallback
  const text = String(v).trim()
  if (!text || text === 'null' || text === 'undefined') return fallback
  return text
}

export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (typeof URL === 'function') {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href
      }
      return null
    } catch (_err) {
      // Malformed URL rejected cleanly
      return null
    }
  }
  return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null
}

export function unwrapRemoteResult<T>(
  res: RemoteResult<T>,
): { ok: true; value: T } | { ok: false; errorMessage: string } {
  if (res && typeof res === 'object' && 'ok' in res) {
    const record = res as { ok: unknown; value?: T; error?: unknown }
    if (record.ok === true) {
      return { ok: true, value: record.value as T }
    }
    const err = record.error
    const errorMessage =
      err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string' && (err as { message: string }).message.trim()
        ? (err as { message: string }).message.trim()
        : typeof err === 'string' && err.trim()
          ? err.trim()
          : 'Thao tác thất bại'
    return { ok: false, errorMessage }
  }
  return { ok: true, value: res as T }
}

export function getOptionalService<T>(ctx: ClientContext | undefined, name: 'layout' | 'locale' | 'uiWorkspace'): T | undefined {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const resolved = ctx.get(name)
      if (resolved) return resolved as T
    } catch (_err) {
      // Optional service absent on current runtime
    }
  }
  return ctx[name] as T | undefined
}

export function getLayoutService(ctx: ClientContext | undefined): ClientLayoutService | undefined {
  return getOptionalService<ClientLayoutService>(ctx, 'layout')
}

export function getLocaleService(ctx: ClientContext | undefined): ClientLocaleService | undefined {
  return getOptionalService<ClientLocaleService>(ctx, 'locale')
}

export function getUiWorkspaceService(ctx: ClientContext | undefined): ClientUiWorkspaceService | undefined {
  return getOptionalService<ClientUiWorkspaceService>(ctx, 'uiWorkspace')
}

export function openInChat(
  ctx: ClientContext | undefined,
  prompt: string,
): { ok: true } | { ok: false; message: string } {
  const uiWorkspace = getUiWorkspaceService(ctx)
  if (!uiWorkspace || typeof uiWorkspace.startSession !== 'function') {
    return {
      ok: false,
      message:
        'Không thể mở khung Chat tự động lúc này. Vui lòng chọn một không gian làm việc (Workspace) trên GenAI Platform rồi thử lại.',
    }
  }
  try {
    uiWorkspace.startSession(undefined, {
      prompt: `${formatIsoDatesInText(prompt)}\n${AI_DATE_INSTRUCTION}`,
      whenDraftExists: 'replace',
    })
    return { ok: true }
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : ''
    return {
      ok: false,
      message: `Không thể chuyển ngữ cảnh sang khung Chat${detail}. Vui lòng chọn không gian làm việc hợp lệ trước khi thử lại.`,
    }
  }
}

export function isEnglishLocale(ctx: ClientContext | undefined): boolean {
  const locale = getLocaleService(ctx)
  const lang =
    (typeof locale?.getLanguage === 'function' ? locale.getLanguage() : locale?.language) ?? ''
  return lang.toLowerCase().startsWith('en')
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (_err) {
    // Fallback below if clipboard API is unavailable or denied
  }
  try {
    if (typeof document !== 'undefined' && document.body) {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(textarea)
      return ok
    }
  } catch (_err) {
    // Clipboard unavailable in non-DOM environments
  }
  return false
}

export function downloadTextFile(filename: string, content: string, mimeType: string): boolean {
  try {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return false
    }
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    return true
  } catch (_err) {
    // Download unavailable in non-browser environments
    return false
  }
}

export function todayIsoVietnam(): string {
  const now = new Date()
  const vnMs = now.getTime() + 7 * 60 * 60 * 1000
  const d = new Date(vnMs)
  const yyyy = d.getUTCFullYear()
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function shiftDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  const yyyy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function quarterStartIso(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number)
  if (!y || !m) return isoDate
  const qMonth = Math.floor((m - 1) / 3) * 3 + 1
  return `${y}-${String(qMonth).padStart(2, '0')}-01`
}

const VN_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function formatIsoDateFallback(raw?: string): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`
  }
  return trimmed
}

export function formatVnDate(raw?: unknown): string {
  if (typeof raw !== 'string') return '—'
  return formatIsoDateFallback(raw) ?? '—'
}

export function formatVnDateTime(publishedAt?: string, fallbackDate?: string): string {
  if (publishedAt) {
    const trimmed = publishedAt.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const formattedDateOnly = formatIsoDateFallback(trimmed)
      if (formattedDateOnly) return formattedDateOnly
    }
    if (trimmed && trimmed !== 'null' && trimmed !== 'undefined') {
      const ms = Date.parse(trimmed)
      if (Number.isFinite(ms)) {
        const parts = VN_DATE_TIME_FORMATTER.formatToParts(new Date(ms))
        let day = ''
        let month = ''
        let year = ''
        let hour = ''
        let minute = ''
        for (const p of parts) {
          if (p.type === 'day') day = p.value
          else if (p.type === 'month') month = p.value
          else if (p.type === 'year') year = p.value
          else if (p.type === 'hour') hour = p.value === '24' ? '00' : p.value
          else if (p.type === 'minute') minute = p.value
        }
        if (day && month && year && hour && minute) {
          return `${day}/${month}/${year} · ${hour}:${minute}`
        }
      }
    }
  }
  return formatIsoDateFallback(fallbackDate) ?? '—'
}

export type MentionSortMode = 'newest' | 'crisis' | 'tier' | 'engagement'

export const MENTION_SORT_LABELS: Record<MentionSortMode, string> = {
  newest: 'Mới nhất trước',
  crisis: 'Ưu tiên Rủi ro (Cấp 3 → 0)',
  tier: 'Báo lớn trước (Tier 1 → 3)',
  engagement: 'Tương tác cao nhất',
}

type SortableMention = Pick<
  MentionWithOverride,
  'publishedAt' | 'publishedDate' | 'crisisLevel' | 'publisherTier' | 'engagementTotal'
>

function parseMentionTimestampMs(m: SortableMention): number {
  if (m.publishedAt) {
    const ms = Date.parse(m.publishedAt)
    if (Number.isFinite(ms)) return ms
  }
  if (m.publishedDate) {
    const ms = Date.parse(`${m.publishedDate}T00:00:00+07:00`)
    if (Number.isFinite(ms)) return ms
  }
  return Number.NEGATIVE_INFINITY
}

function compareNewestDesc(a: SortableMention, b: SortableMention): number {
  const aMs = parseMentionTimestampMs(a)
  const bMs = parseMentionTimestampMs(b)
  if (aMs !== bMs) return bMs - aMs
  const dateCmp = (b.publishedDate ?? '').localeCompare(a.publishedDate ?? '')
  if (dateCmp !== 0) return dateCmp
  return (b.crisisLevel ?? 0) - (a.crisisLevel ?? 0)
}

export function sortMentions<T extends SortableMention>(
  mentions: readonly T[],
  mode: MentionSortMode = 'newest',
): T[] {
  return [...mentions].sort((a, b) => {
    if (mode === 'crisis') {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
      return compareNewestDesc(a, b)
    }
    if (mode === 'tier') {
      if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier
      return compareNewestDesc(a, b)
    }
    if (mode === 'engagement') {
      const aEng = Number.isFinite(a.engagementTotal) ? a.engagementTotal : 0
      const bEng = Number.isFinite(b.engagementTotal) ? b.engagementTotal : 0
      if (bEng !== aEng) return bEng - aEng
      return compareNewestDesc(a, b)
    }
    return compareNewestDesc(a, b)
  })
}
