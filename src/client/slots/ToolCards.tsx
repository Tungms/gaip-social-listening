import { formatIsoDatesInText } from '../../format-date.ts'
import type React from 'react'
import type { CrisisLevel, Sentiment } from '../../types.ts'
import {
  CRISIS_BADGE,
  formatNumber,
  formatVnDate,
  METRIC_SOURCE_LABEL,
  safeHttpUrl,
  safeText,
  SENTIMENT_BADGE,
} from '../utils.ts'

interface ToolCardBlock {
  isError?: boolean
  content?: unknown
  meta?: Record<string, unknown> | null
}

export interface ToolCardProps {
  phase?: string
  block?: ToolCardBlock | null
}

function extractFallbackText(block: ToolCardBlock | null | undefined): string {
  if (!block || typeof block !== 'object') return ''
  const content = block.content
  let text = ''
  if (typeof content === 'string') {
    text = content.trim()
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text
        }
        return ''
      })
      .filter(Boolean)
      .join(' ')
      .trim()
  } else if (
    content &&
    typeof content === 'object' &&
    typeof (content as { message?: unknown }).message === 'string'
  ) {
    text = (content as { message: string }).message.trim()
  }
  if (text.length > 320) {
    return `${text.slice(0, 317)}...`
  }
  return text
}

function renderStatusCard(title: string, message: string, isError: boolean): React.ReactElement {
  return (
    <div
      style={{
        border: isError ? '1px solid var(--sl-danger-border, #fecaca)' : '1px solid var(--sl-border, rgba(128,128,128,0.25))',
        borderRadius: '10px',
        padding: '10px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
        fontSize: '13px',
        background: isError ? 'var(--sl-danger-bg, #fef2f2)' : 'transparent',
        color: isError ? 'var(--sl-danger, #991b1b)' : 'inherit',
      }}
    >
      <strong>{title}</strong>
      {message ? (
        <div style={{ fontSize: '12px', color: isError ? undefined : 'var(--sl-muted, inherit)' }}>{message}</div>
      ) : null}
    </div>
  )
}

function getCrisisBadge(level: unknown) {
  if (level === 0 || level === 1 || level === 2 || level === 3) {
    return CRISIS_BADGE[level as CrisisLevel]
  }
  return CRISIS_BADGE[0]
}

function getSentimentBadge(sentiment: unknown) {
  if (sentiment === 'positive' || sentiment === 'neutral' || sentiment === 'negative') {
    return SENTIMENT_BADGE[sentiment as Sentiment]
  }
  return SENTIMENT_BADGE.pending
}

export function QueryMentionsCard({ phase, block }: ToolCardProps): React.ReactElement {
  if (phase === 'preparing' || phase === 'start') {
    return renderStatusCard('Lắng nghe MXH & Báo chí', 'Đang truy vấn kho tin...', false)
  }
  if (block && block.isError) {
    const errText = extractFallbackText(block) || 'Không thể truy vấn kho tin trên GenAI Platform.'
    return renderStatusCard('Truy vấn kho tin không thành công', errText, true)
  }
  if (phase !== 'result' || !block || !block.meta || typeof block.meta !== 'object') {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất truy vấn kho tin.'
    return renderStatusCard('Kết quả Lắng nghe MXH & Báo chí', fallbackText, false)
  }
  const meta = block.meta as {
    kind?: string
    stats?: {
      totalMatched?: number
      positive?: number
      neutral?: number
      negative?: number
      pending?: number
      maxCrisisLevel?: CrisisLevel
    }
    items?: Array<{
      id?: string
      title?: unknown
      publisher?: unknown
      publisherTier?: unknown
      publishedDate?: unknown
      url?: unknown
      sentiment?: unknown
      crisisLevel?: unknown
      summary?: unknown
    }>
  }

  if (meta.kind !== 'query_mentions' || !Array.isArray(meta.items)) {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất truy vấn kho tin.'
    return renderStatusCard('Kết quả Lắng nghe MXH & Báo chí', fallbackText, false)
  }

  const stats = meta.stats ?? {}
  const maxBadge = getCrisisBadge(stats.maxCrisisLevel)
  const visibleItems = meta.items.slice(0, 10)
  const remainingCount = meta.items.length - visibleItems.length

  return (
    <div
      style={{
        border: '1px solid rgba(128,128,128,0.25)',
        borderRadius: '10px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        fontSize: '13px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <strong>
          Kết quả Lắng nghe MXH &amp; Báo chí ({formatNumber(stats.totalMatched)} bài)
        </strong>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 600,
            padding: '2px 8px',
            borderRadius: '999px',
            background: maxBadge.bg,
            color: maxBadge.fg,
            border: `1px solid ${maxBadge.border}`,
          }}
        >
          {maxBadge.label}
        </span>
      </div>

      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '12px', opacity: 0.85 }}>
        <span>Tích cực: {formatNumber(stats.positive)}</span>
        <span>Trung tính: {formatNumber(stats.neutral)}</span>
        <span>Tiêu cực: {formatNumber(stats.negative)}</span>
        {typeof stats.pending === 'number' && stats.pending > 0 ? (
          <span>Chờ phân tích: {formatNumber(stats.pending)}</span>
        ) : null}
      </div>

      {meta.items.length === 0 ? (
        <div style={{ opacity: 0.7 }}>Không tìm thấy bài viết nào khớp điều kiện.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {visibleItems.map((item, idx) => {
            const cBadge = getCrisisBadge(item.crisisLevel)
            const sBadge = getSentimentBadge(item.sentiment)
            const safeUrl = safeHttpUrl(item.url)
            const titleText = safeText(item.title, '(Không có tiêu đề)')
            const summaryText = typeof item.summary === 'string' ? item.summary.trim() : ''

            return (
              <div
                key={item.id || `item-${idx}`}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid rgba(128,128,128,0.18)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: '6px',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    fontSize: '11px',
                  }}
                >
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: cBadge.bg,
                      color: cBadge.fg,
                      border: `1px solid ${cBadge.border}`,
                    }}
                  >
                    {cBadge.label}
                  </span>
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: sBadge.bg,
                      color: sBadge.fg,
                    }}
                  >
                    {sBadge.label}
                  </span>
                  <span className="gaip-sl-muted" style={{ color: 'var(--sl-muted)' }}>
                    {`${formatVnDate(item.publishedDate)} · ${safeText(item.publisher)} (Tier ${safeText(item.publisherTier)})`}
                  </span>
                </div>

                {safeUrl !== null ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontWeight: 600, color: 'inherit', textDecoration: 'underline' }}
                  >
                    {titleText}
                  </a>
                ) : (
                  <span style={{ fontWeight: 600 }}>{titleText}</span>
                )}

                {summaryText ? (
                  <div style={{ fontSize: '12px', opacity: 0.8 }}>{formatIsoDatesInText(summaryText)}</div>
                ) : null}
              </div>
            )
          })}

          {remainingCount > 0 ? (
            <div style={{ fontSize: '12px', opacity: 0.72, fontStyle: 'italic' }}>
              {`+${formatNumber(remainingCount)} bài viết khác...`}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

export function DailyPressReportCard({ phase, block }: ToolCardProps): React.ReactElement {
  if (phase === 'preparing' || phase === 'start') {
    return renderStatusCard('Báo cáo Báo chí theo Ngày', 'Đang tổng hợp báo cáo báo chí theo ngày...', false)
  }
  if (block && block.isError) {
    const errText = extractFallbackText(block) || 'Không thể tổng hợp báo cáo báo chí trên GenAI Platform.'
    return renderStatusCard('Tổng hợp báo cáo báo chí không thành công', errText, true)
  }
  if (phase !== 'result' || !block || !block.meta || typeof block.meta !== 'object') {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp báo cáo báo chí.'
    return renderStatusCard('Báo cáo Báo chí theo Ngày đăng gốc', fallbackText, false)
  }

  const meta = block.meta as {
    kind?: string
    dateFrom?: unknown
    dateTo?: unknown
    totals?: {
      totalArticles?: unknown
      positive?: unknown
      neutral?: unknown
      negative?: unknown
      tier1Count?: unknown
      tier2Count?: unknown
      tier3Count?: unknown
      metricSources?: unknown[]
    }
    byDate?: Array<{
      publishedDate?: unknown
      totalArticles?: unknown
      positive?: unknown
      neutral?: unknown
      negative?: unknown
      readCountTotal?: unknown
      engagementTotal?: unknown
      tier1Count?: unknown
      tier2Count?: unknown
      tier3Count?: unknown
    }>
    topClusters?: Array<{
      clusterId?: string
      publishedDate?: unknown
      articleCount?: unknown
      title?: unknown
      publisher?: unknown
      url?: unknown
    }>
  }

  if (meta.kind !== 'daily_press_report' || !Array.isArray(meta.byDate)) {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp báo cáo báo chí.'
    return renderStatusCard('Báo cáo Báo chí theo Ngày đăng gốc', fallbackText, false)
  }

  const totals = meta.totals ?? {}
  const sourcesText =
    Array.isArray(totals.metricSources) && totals.metricSources.length > 0
      ? totals.metricSources.map((s) => METRIC_SOURCE_LABEL[String(s)] ?? safeText(s)).join(', ')
      : METRIC_SOURCE_LABEL.unavailable

  return (
    <div
      style={{
        border: '1px solid rgba(128,128,128,0.25)',
        borderRadius: '10px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        fontSize: '13px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <strong>
          {`Báo cáo Báo chí theo Ngày đăng gốc (${formatVnDate(meta.dateFrom)} → ${formatVnDate(meta.dateTo)})`}
        </strong>
        <span style={{ fontSize: '12px', opacity: 0.75 }}>
          {`Tổng: ${formatNumber(totals.totalArticles)} bài`}
        </span>
      </div>

      <div style={{ fontSize: '12px', opacity: 0.82 }}>
        {`Sắc thái: +${formatNumber(totals.positive)} tích cực / ${formatNumber(totals.neutral)} trung tính / -${formatNumber(totals.negative)} tiêu cực · Hạng báo: Tier 1 (${formatNumber(totals.tier1Count)}), Tier 2 (${formatNumber(totals.tier2Count)}), Tier 3 (${formatNumber(totals.tier3Count)}) · Nguồn chỉ số: ${sourcesText}`}
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid rgba(128,128,128,0.25)', textAlign: 'left' }}>
              <th style={{ padding: '6px 8px' }}>Ngày đăng</th>
              <th style={{ padding: '6px 8px' }}>Số bài</th>
              <th style={{ padding: '6px 8px' }}>Sắc thái (+/=/−)</th>
              <th style={{ padding: '6px 8px' }}>Lượt đọc / Tương tác</th>
              <th style={{ padding: '6px 8px' }}>Hạng báo (T1/T2/T3)</th>
            </tr>
          </thead>
          <tbody>
            {meta.byDate.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '8px', opacity: 0.7 }}>
                  Chưa có bài viết đúng chủ đề trong khoảng ngày này.
                </td>
              </tr>
            ) : (
              meta.byDate.map((row, idx) => {
                const hasReadCount =
                  typeof row.readCountTotal === 'number' && Number.isFinite(row.readCountTotal)
                return (
                  <tr
                    key={safeText(row.publishedDate, `row-${idx}`)}
                    style={{ borderBottom: '1px solid rgba(128,128,128,0.12)' }}
                  >
                    <td style={{ padding: '6px 8px', fontWeight: 500 }}>
                      {formatVnDate(row.publishedDate)}
                    </td>
                    <td style={{ padding: '6px 8px' }}>{formatNumber(row.totalArticles)}</td>
                    <td style={{ padding: '6px 8px' }}>
                      {`+${formatNumber(row.positive)} / ${formatNumber(row.neutral)} / -${formatNumber(row.negative)}`}
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      {hasReadCount
                        ? `${formatNumber(row.readCountTotal)} lượt đọc`
                        : `${formatNumber(row.engagementTotal)} tương tác MXH`}
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      {`${formatNumber(row.tier1Count)} / ${formatNumber(row.tier2Count)} / ${formatNumber(row.tier3Count)}`}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {Array.isArray(meta.topClusters) && meta.topClusters.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
          <strong style={{ fontSize: '12px' }}>Cụm sự kiện nổi bật</strong>
          {meta.topClusters.slice(0, 5).map((cluster, idx) => {
            const safeUrl = safeHttpUrl(cluster.url)
            const titleText = safeText(cluster.title, '(Không có tiêu đề)')
            return (
              <div
                key={cluster.clusterId || `cluster-${idx}`}
                style={{ fontSize: '12px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}
              >
                <span className="gaip-sl-muted" style={{ color: 'var(--sl-muted)' }}>
                  {`[${formatVnDate(cluster.publishedDate)} · ${formatNumber(cluster.articleCount)} bài]`}
                </span>
                {safeUrl !== null ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'inherit', textDecoration: 'underline' }}
                  >
                    {titleText}
                  </a>
                ) : (
                  <span>{titleText}</span>
                )}
                <span style={{ opacity: 0.72 }}>{`— ${safeText(cluster.publisher)}`}</span>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function QuickBriefCard({ phase, block }: ToolCardProps): React.ReactElement {
  if (phase === 'preparing' || phase === 'start') {
    return renderStatusCard('Bản tin nhanh Lắng nghe MXH', 'Đang quét tin mới và tổng hợp bản tin nhanh...', false)
  }
  if (block && block.isError) {
    const errText = extractFallbackText(block) || 'Không thể tổng hợp bản tin nhanh trên GenAI Platform.'
    return renderStatusCard('Quét bản tin nhanh không thành công', errText, true)
  }
  if (phase !== 'result' || !block || !block.meta || typeof block.meta !== 'object') {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp bản tin nhanh.'
    return renderStatusCard('Bản tin nhanh Lắng nghe MXH', fallbackText, false)
  }

  const meta = block.meta as {
    kind?: string
    scope?: {
      query?: unknown
      watchlistId?: unknown
      sinceHours?: unknown
      refreshed?: unknown
    }
    scan?: {
      fetched?: unknown
      inserted?: unknown
      deduplicated?: unknown
      warnings?: unknown[]
    }
    stats?: {
      totalMatched?: unknown
      clusterCount?: unknown
      positive?: unknown
      neutral?: unknown
      negative?: unknown
      pending?: unknown
      maxCrisisLevel?: unknown
      highCrisisCount?: unknown
    }
    highlights?: Array<{
      clusterId?: string
      mentionId?: string
      articleCount?: unknown
      title?: unknown
      publisher?: unknown
      publisherTier?: unknown
      publishedDate?: unknown
      url?: unknown
      snippet?: unknown
      sentiment?: unknown
      crisisLevel?: unknown
    }>
  }

  if (meta.kind !== 'quick_brief' || !Array.isArray(meta.highlights)) {
    const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp bản tin nhanh.'
    return renderStatusCard('Bản tin nhanh Lắng nghe MXH', fallbackText, false)
  }

  const stats = meta.stats ?? {}
  const scan = meta.scan ?? {}
  const scope = meta.scope ?? {}
  const maxBadge = getCrisisBadge(stats.maxCrisisLevel)
  const visibleHighlights = meta.highlights.slice(0, 8)
  const remainingCount = meta.highlights.length - visibleHighlights.length
  const scopeTitle =
    typeof scope.query === 'string' && scope.query.trim()
      ? scope.query.trim()
      : typeof scope.watchlistId === 'string' && scope.watchlistId.trim()
        ? scope.watchlistId.trim()
        : 'Sun Group'

  return (
    <div
      style={{
        border: '1px solid rgba(128,128,128,0.25)',
        borderRadius: '10px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        fontSize: '13px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <strong>
          {`Bản tin nhanh Lắng nghe MXH · ${scopeTitle} (${formatNumber(stats.totalMatched)} bài / ${formatNumber(stats.clusterCount)} cụm)`}
        </strong>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 600,
            padding: '2px 8px',
            borderRadius: '999px',
            background: maxBadge.bg,
            color: maxBadge.fg,
            border: `1px solid ${maxBadge.border}`,
          }}
        >
          {maxBadge.label}
        </span>
      </div>

      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '12px', opacity: 0.85 }}>
        {scope.refreshed !== false ? (
          <span>{`Quét mới: ${formatNumber(scan.fetched)} (lưu mới ${formatNumber(scan.inserted)}, trùng ${formatNumber(scan.deduplicated)})`}</span>
        ) : null}
        <span>{`Tích cực: ${formatNumber(stats.positive)}`}</span>
        <span>{`Trung tính: ${formatNumber(stats.neutral)}`}</span>
        <span>{`Tiêu cực: ${formatNumber(stats.negative)}`}</span>
        {typeof stats.pending === 'number' && stats.pending > 0 ? (
          <span>{`Chờ phân tích: ${formatNumber(stats.pending)}`}</span>
        ) : null}
      </div>

      {meta.highlights.length === 0 ? (
        <div style={{ opacity: 0.7 }}>Chưa ghi nhận bài viết mới phù hợp trong khung thời gian quét.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {visibleHighlights.map((item, idx) => {
            const cBadge = getCrisisBadge(item.crisisLevel)
            const sBadge = getSentimentBadge(item.sentiment)
            const safeUrl = safeHttpUrl(item.url)
            const titleText = safeText(item.title, '(Không có tiêu đề)')
            const snippetText = typeof item.snippet === 'string' ? item.snippet.trim() : ''
            const countNum = typeof item.articleCount === 'number' && item.articleCount > 1 ? item.articleCount : null

            return (
              <div
                key={item.mentionId || item.clusterId || `qb-${idx}`}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid rgba(128,128,128,0.18)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    gap: '6px',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    fontSize: '11px',
                  }}
                >
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: cBadge.bg,
                      color: cBadge.fg,
                      border: `1px solid ${cBadge.border}`,
                    }}
                  >
                    {cBadge.label}
                  </span>
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background: sBadge.bg,
                      color: sBadge.fg,
                    }}
                  >
                    {sBadge.label}
                  </span>
                  <span className="gaip-sl-muted" style={{ color: 'var(--sl-muted)' }}>
                    {`${formatVnDate(item.publishedDate)} · ${safeText(item.publisher)} (Tier ${safeText(item.publisherTier)})${countNum ? ` · ${formatNumber(countNum)} bài` : ''}`}
                  </span>
                </div>

                {safeUrl !== null ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontWeight: 600, color: 'inherit', textDecoration: 'underline' }}
                  >
                    {titleText}
                  </a>
                ) : (
                  <span style={{ fontWeight: 600 }}>{titleText}</span>
                )}

                {snippetText ? (
                  <div style={{ fontSize: '12px', opacity: 0.8 }}>{formatIsoDatesInText(snippetText)}</div>
                ) : null}
              </div>
            )
          })}

          {remainingCount > 0 ? (
            <div style={{ fontSize: '12px', opacity: 0.72, fontStyle: 'italic' }}>
              {`+${formatNumber(remainingCount)} cụm tin khác...`}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
