/** Appended to every AI system prompt and chat prompt that produces Vietnamese prose. */
export const AI_DATE_INSTRUCTION =
  '- Ghi mọi ngày tháng theo định dạng Việt Nam dd/MM/yyyy (ví dụ 08/12/2026); tuyệt đối không dùng dạng YYYY-MM-DD trong văn bản. Giữ nguyên các URL.'

// First alternative: spans that must stay byte-identical (URLs, Markdown link targets, HTML tags).
// Second: an ISO date, optionally with a time, that is not part of an id, path or file name.
const ISO_DATE_OR_PROTECTED =
  /((?:https?:\/\/|www\.)[^\s<>"']+|\]\([^)\s]*\)|<\/?[a-zA-Z!][^<>]*>)|(?<![\w\-/\\.%#?&])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\w\-/]|\.\w)/g

const VIETNAM_OFFSET_MS = 7 * 3_600_000

/**
 * Rewrite ISO dates inside display text as `dd/MM/yyyy`, and ISO timestamps as
 * `dd/MM/yyyy HH:mm` in Vietnam time. URLs, link targets, HTML tags, ids and file names are kept.
 */
export function formatIsoDatesInText(text: string): string {
  return text.replace(
    ISO_DATE_OR_PROTECTED,
    (match, kept?: string, year?: string, month?: string, day?: string, hour?: string, minute?: string, zone?: string) => {
      if (kept !== undefined) return kept
      if (hour === undefined) return `${day}/${month}/${year}`
      if (zone === undefined || zone === '+07:00' || zone === '+0700') return `${day}/${month}/${year} ${hour}:${minute}`
      const ms = Date.parse(match)
      if (!Number.isFinite(ms)) return match
      const vn = new Date(ms + VIETNAM_OFFSET_MS).toISOString()
      return `${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)} ${vn.slice(11, 16)}`
    },
  )
}

const MACHINE_KEY = /^(?:id|kind|url)$|(?:Id|Ids|Url|At|Date)$/

/** Copy of `value` with {@link formatIsoDatesInText} applied to every string outside machine fields. */
export function formatIsoDatesDeep<T>(value: T): T {
  if (typeof value === 'string') return formatIsoDatesInText(value) as T
  if (Array.isArray(value)) return value.map((item: unknown) => formatIsoDatesDeep(item)) as T
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, MACHINE_KEY.test(key) ? item : formatIsoDatesDeep(item)]),
  ) as T
}
