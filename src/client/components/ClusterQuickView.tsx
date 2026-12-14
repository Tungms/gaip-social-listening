import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CrisisLevel, MentionWithOverride, OverviewClusterSummary } from '../../types.ts'
import { formatIsoDatesInText } from '../../format-date.ts'
import { postAlertAction } from '../api.ts'
import type { ClientContext } from '../types.ts'
import {
  copyToClipboard,
  CRISIS_BADGE,
  formatNumber,
  formatVnDate,
  formatVnDateTime,
  openInChat,
  safeHttpUrl,
  safeText,
  SENTIMENT_BADGE,
} from '../utils.ts'
import { SpinnerIcon } from './Motion.tsx'

const MAX_TIMELINE_ARTICLES = 30
const MAX_PROMPT_ARTICLES = 12

export interface QuickViewDayCount {
  date: string
  count: number
}

export interface ClusterQuickViewModel {
  title: string
  crisisLevel: CrisisLevel
  sentiment: OverviewClusterSummary['sentiment']
  /** Tổng số bài của cụm theo máy chủ (có thể lớn hơn số bài đang tải trong bộ lọc). */
  articleCount: number
  /** Bài đang có trong bộ lọc hiện tại, mới nhất trước. */
  articles: MentionWithOverride[]
  firstAt: string | null
  latestAt: string | null
  byDay: QuickViewDayCount[]
  publishers: string[]
  summary: string
}

function pickTime(m: MentionWithOverride): string {
  return m.publishedAt || m.publishedDate
}

function timeMs(m: MentionWithOverride): number {
  const ms = Date.parse(m.publishedAt || `${m.publishedDate}T00:00:00+07:00`)
  return Number.isFinite(ms) ? ms : 0
}

/**
 * Builds the read-only view model of a cluster from the mentions loaded on the overview.
 * Pure: no network, no case state.
 */
export function buildClusterQuickView(
  cluster: OverviewClusterSummary,
  mentions: readonly MentionWithOverride[],
): ClusterQuickViewModel {
  const ids = new Set(cluster.mentionIds)
  const articles = mentions.filter((m) => ids.has(m.id)).sort((a, b) => timeMs(b) - timeMs(a))
  const byDayMap = new Map<string, number>()
  for (const m of articles) {
    byDayMap.set(m.publishedDate, (byDayMap.get(m.publishedDate) ?? 0) + 1)
  }
  const byDay = [...byDayMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))
  const publishers: string[] = []
  for (const m of articles) {
    const name = safeText(m.publisher, '')
    if (name && !publishers.includes(name)) publishers.push(name)
  }
  if (publishers.length === 0 && cluster.topPublisher) publishers.push(cluster.topPublisher)

  const oldest = articles[articles.length - 1]
  const newest = articles[0]
  const articleSummaries = articles
    .map((m) => m.summary?.trim())
    .filter((s): s is string => Boolean(s))
  const summary =
    cluster.summary?.trim() ||
    articleSummaries.slice(0, 2).join(' ') ||
    `Cụm gồm ${formatNumber(cluster.articleCount)} bài, nguồn tiêu biểu ${safeText(cluster.topPublisher)}. Chưa có tóm tắt AI; bấm “Mở trong Chat” để nhờ AI tóm tắt.`

  return {
    title: safeText(cluster.title, '(Không có tiêu đề)'),
    crisisLevel: cluster.crisisLevel,
    sentiment: cluster.sentiment,
    articleCount: Math.max(cluster.articleCount, articles.length),
    articles,
    firstAt: oldest ? pickTime(oldest) : cluster.publishedDate || null,
    latestAt: newest ? pickTime(newest) : cluster.publishedDate || null,
    byDay,
    publishers: publishers.slice(0, 4),
    summary: formatIsoDatesInText(summary),
  }
}

function formatRange(model: ClusterQuickViewModel): string {
  const first = model.firstAt ? formatVnDateTime(model.firstAt) : '—'
  const latest = model.latestAt ? formatVnDateTime(model.latestAt) : '—'
  return first === latest ? first : `${first} → ${latest}`
}

function articleLine(m: MentionWithOverride): string {
  const url = safeHttpUrl(m.url)
  return `- ${formatVnDateTime(m.publishedAt, m.publishedDate)} · ${safeText(m.publisher)}: ${safeText(m.title)}${url ? ` (${url})` : ''}`
}

/** Plain-text digest used by “Sao chép tóm tắt”. */
export function buildQuickViewDigest(model: ClusterQuickViewModel): string {
  const level = CRISIS_BADGE[model.crisisLevel] ?? CRISIS_BADGE[0]
  const sentiment = SENTIMENT_BADGE[model.sentiment ?? 'pending']
  const lines = [
    `CỤM SỰ VỤ: ${model.title}`,
    `Mức độ: ${level.label} | Sắc thái: ${sentiment.label}`,
    `Thời gian: ${formatRange(model)} | ${formatNumber(model.articleCount)} bài`,
    model.publishers.length > 0 ? `Nguồn tiêu biểu: ${model.publishers.join(', ')}` : '',
    `Tóm tắt: ${model.summary}`,
  ]
  const articles = model.articles.slice(0, MAX_TIMELINE_ARTICLES).map(articleLine)
  if (articles.length > 0) lines.push('Bài báo gốc:', ...articles)
  return formatIsoDatesInText(lines.filter(Boolean).join('\n'))
}

/** Context handed to Chat so the user can ask for statements, Q&A, customer replies or PR angles. */
export function buildQuickViewChatPrompt(model: ClusterQuickViewModel): string {
  const level = CRISIS_BADGE[model.crisisLevel] ?? CRISIS_BADGE[0]
  const sentiment = SENTIMENT_BADGE[model.sentiment ?? 'pending']
  const articles = model.articles.slice(0, MAX_PROMPT_ARTICLES).map(articleLine)
  return [
    `Ngữ cảnh cụm tin từ Lắng nghe MXH & Báo chí: "${model.title}"`,
    `- Mức độ: ${level.label} | Sắc thái: ${sentiment.label} | ${formatNumber(model.articleCount)} bài | ${formatRange(model)}`,
    model.publishers.length > 0 ? `- Nguồn tiêu biểu: ${model.publishers.join(', ')}` : '',
    `- Tóm tắt: ${model.summary}`,
    articles.length > 0 ? `- Bài báo gốc:\n${articles.join('\n')}` : '',
    'Tôi cần hỗ trợ khi cần: soạn phát ngôn, Q&A, phản hồi khách hoặc góc PR. Hãy hỏi lại tôi mục tiêu trước khi soạn.',
  ]
    .filter(Boolean)
    .join('\n')
}

function alertLevel(level: CrisisLevel): 1 | 2 | 3 {
  return level >= 3 ? 3 : level === 2 ? 2 : 1
}

function DayBars({ byDay }: { byDay: QuickViewDayCount[] }): React.ReactElement {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (byDay.length === 0) {
    return <div className="gaip-sl-empty">Chưa có bài trong bộ lọc hiện tại để vẽ biểu đồ ngày.</div>
  }
  const activeIdx = hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < byDay.length ? hoveredIdx : null
  const activeDay = activeIdx !== null ? byDay[activeIdx]! : null
  const max = Math.max(1, ...byDay.map((d) => d.count))
  const centerPct = activeIdx !== null ? ((activeIdx + 0.5) / byDay.length) * 100 : 50
  const align = centerPct <= 24 ? 'left' : centerPct >= 76 ? 'right' : 'center'
  const left =
    align === 'left'
      ? `${Math.max(1, centerPct - 4).toFixed(1)}%`
      : align === 'right'
        ? `${Math.min(99, centerPct + 4).toFixed(1)}%`
        : `${centerPct.toFixed(1)}%`

  return (
    <div
      className="gaip-qv-bars-stage"
      onMouseLeave={() => setHoveredIdx(null)}
      onPointerLeave={() => setHoveredIdx(null)}
    >
      <div className="gaip-qv-bars" role="img" aria-label="Số bài theo ngày đăng">
        {byDay.map((d, idx) => {
          const fullDate = formatVnDate(d.date)
          const isHovered = activeIdx === idx
          return (
            <div
              key={d.date}
              className="gaip-qv-bar"
              tabIndex={0}
              data-qv-day={d.date}
              data-active={isHovered ? 'true' : undefined}
              aria-label={`${fullDate}: ${formatNumber(d.count)} bài`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onPointerEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
            >
              <span className="gaip-qv-bar-count">{d.count}</span>
              <i style={{ height: `${Math.max(6, Math.round((d.count / max) * 56))}px` }} />
              <span className="gaip-qv-bar-date">{fullDate.slice(0, 5)}</span>
            </div>
          )
        })}
      </div>
      {activeDay !== null ? (
        <div
          role="tooltip"
          data-testid="quickview-day-tooltip"
          data-align={align}
          className="gaip-chart-tooltip gaip-chart-tooltip-compact gaip-chart-tooltip-above"
          style={{ left }}
        >
          <div className="gaip-chart-tooltip-row">
            <strong>{formatVnDate(activeDay.date)}</strong>
            <strong>{`${formatNumber(activeDay.count)} bài`}</strong>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export interface ClusterQuickViewProps {
  cluster: OverviewClusterSummary
  mentions: readonly MentionWithOverride[]
  ctx?: ClientContext
  onClose: () => void
}

type Notice = { tone: 'ok' | 'error' | 'info'; text: string }

/**
 * Read-only quick view of one hotspot cluster. Hand-off actions only: open in Chat,
 * preview/send the alert webhook, copy the digest. No case workflow state.
 */
export function ClusterQuickView({
  cluster,
  mentions,
  ctx,
  onClose,
}: ClusterQuickViewProps): React.ReactElement {
  const model = useMemo(() => buildClusterQuickView(cluster, mentions), [cluster, mentions])
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null)
  const [confirmSend, setConfirmSend] = useState(false)
  const [preview, setPreview] = useState<{ text: string; configured: boolean | undefined } | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const level = CRISIS_BADGE[model.crisisLevel] ?? CRISIS_BADGE[0]
  const sentiment = SENTIMENT_BADGE[model.sentiment ?? 'pending']

  const handleChat = () => {
    const res = openInChat(ctx, buildQuickViewChatPrompt(model))
    setNotice(res.ok ? { tone: 'ok', text: 'Đã chuyển ngữ cảnh cụm tin sang khung Chat.' } : { tone: 'error', text: res.message })
  }

  const handleCopy = async () => {
    const ok = await copyToClipboard(buildQuickViewDigest(model))
    setNotice(
      ok
        ? { tone: 'ok', text: 'Đã sao chép tóm tắt cụm tin vào bộ nhớ tạm.' }
        : { tone: 'error', text: 'Không thể truy cập bộ nhớ tạm.' },
    )
  }

  const handleWebhook = async (dryRun: boolean) => {
    setBusy(dryRun ? 'preview' : 'send')
    setConfirmSend(false)
    setNotice(null)
    try {
      const res = await postAlertAction({
        action: 'send_webhook',
        clusterId: cluster.clusterId,
        level: alertLevel(model.crisisLevel),
        title: model.title,
        summary: model.summary,
        mentionIds: cluster.mentionIds.slice(0, 20),
        dryRun,
      })
      if (dryRun) {
        setPreview({
          text: res.preview ?? `[${level.label}] ${model.title}\n${model.summary}`,
          configured: res.webhookConfigured,
        })
        setNotice({
          tone: 'info',
          text:
            res.webhookConfigured === false
              ? 'Đã tạo bản xem trước (chưa gửi). Chưa cấu hình CRISIS_WEBHOOK_URL nên khi gửi chỉ ghi nhận cảnh báo trong GenAI Platform.'
              : 'Đã tạo bản xem trước cảnh báo Webhook (chưa gửi thật).',
        })
      } else {
        setPreview(null)
        setNotice({
          tone: res.webhookSent ? 'ok' : 'info',
          text: res.message ?? 'Đã ghi nhận cảnh báo.',
        })
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Thao tác cảnh báo Webhook thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const shown = model.articles.slice(0, MAX_TIMELINE_ARTICLES)

  return (
    <div className="gaip-qv-backdrop" onClick={onClose} data-gaip-quick-view="backdrop">
      <aside
        className="gaip-qv-panel gaip-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Xem nhanh cụm sự vụ: ${model.title}`}
        onClick={(e) => e.stopPropagation()}
        data-gaip-quick-view="panel"
      >
        <div className="gaip-qv-head">
          <div className="gaip-qv-head-text">
            <span className="gaip-sl-muted">Xem nhanh cụm sự vụ · chỉ đọc</span>
            <h2 className="gaip-qv-title">{model.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            aria-label="Đóng khung xem nhanh"
            onClick={onClose}
          >
            Đóng
          </button>
        </div>

        <div className="gaip-sl-meta-row">
          <span
            className="gaip-sl-badge"
            style={{ background: level.bg, color: level.fg, borderColor: level.border }}
          >
            {level.label}
          </span>
          <span
            className="gaip-sl-badge"
            style={{ background: sentiment.bg, color: sentiment.fg, borderColor: sentiment.border }}
          >
            {sentiment.label}
          </span>
          <span className="gaip-sl-muted">{`${formatNumber(model.articleCount)} bài · ${formatRange(model)}`}</span>
        </div>

        <section className="gaip-qv-section">
          <strong>Tóm tắt diễn biến</strong>
          <p className="gaip-qv-summary">{model.summary}</p>
          {model.publishers.length > 0 ? (
            <span className="gaip-sl-muted">{`Nguồn tiêu biểu: ${model.publishers.join(', ')}`}</span>
          ) : null}
        </section>

        <section className="gaip-qv-section">
          <strong>Số bài theo ngày đăng</strong>
          <DayBars byDay={model.byDay} />
        </section>

        <section className="gaip-qv-section">
          <strong>{`Bài báo gốc theo dòng thời gian (${formatNumber(shown.length)}/${formatNumber(model.articleCount)})`}</strong>
          {shown.length === 0 ? (
            <div className="gaip-sl-empty">
              Các bài của cụm không nằm trong bộ lọc hiện tại. Nới lỏng bộ lọc để xem danh sách bài.
            </div>
          ) : (
            <ul className="gaip-qv-timeline">
              {shown.map((m) => {
                const url = safeHttpUrl(m.url)
                return (
                  <li key={m.id}>
                    <span className="gaip-qv-time">{formatVnDateTime(m.publishedAt, m.publishedDate)}</span>
                    <span className="gaip-qv-article">
                      <span className="gaip-sl-muted">{safeText(m.publisher)}</span>
                      {url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="gaip-sl-link">
                          {safeText(m.title, '(Không có tiêu đề)')}
                        </a>
                      ) : (
                        <span>{safeText(m.title, '(Không có tiêu đề)')}</span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {notice ? (
          <div className="gaip-sl-notice" data-tone={notice.tone} role="status">
            <span>{notice.text}</span>
          </div>
        ) : null}

        {preview ? (
          <div className="gaip-sl-draft-box">
            <strong>Xem trước nội dung cảnh báo Webhook (chạy thử)</strong>
            <pre className="gaip-sl-pre">{formatIsoDatesInText(preview.text)}</pre>
          </div>
        ) : null}

        <div className="gaip-qv-actions">
          <button type="button" className="gaip-sl-btn gaip-sl-btn-primary" onClick={handleChat}>
            Mở trong Chat
          </button>
          <button type="button" className="gaip-sl-btn" onClick={() => void handleCopy()}>
            Sao chép tóm tắt
          </button>
          <button
            type="button"
            className="gaip-sl-btn"
            disabled={busy !== null}
            onClick={() => void handleWebhook(true)}
          >
            {busy === 'preview' ? <SpinnerIcon /> : null}
            Xem trước Webhook
          </button>
          {confirmSend ? (
            <>
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-danger"
                disabled={busy !== null}
                onClick={() => void handleWebhook(false)}
              >
                {busy === 'send' ? <SpinnerIcon /> : null}
                Xác nhận gửi
              </button>
              <button type="button" className="gaip-sl-btn" onClick={() => setConfirmSend(false)}>
                Hủy
              </button>
            </>
          ) : (
            <button
              type="button"
              className="gaip-sl-btn gaip-sl-btn-danger"
              disabled={busy !== null}
              onClick={() => setConfirmSend(true)}
            >
              Gửi cảnh báo Webhook
            </button>
          )}
        </div>
        <span className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
          Webhook cấu hình tại tab “Từ khóa, Nguồn &amp; Cảnh báo” (CRISIS_WEBHOOK_URL).
        </span>
      </aside>
    </div>
  )
}
