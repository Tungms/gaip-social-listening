import type React from 'react'
import { useState } from 'react'
import type { DailyTrendPoint } from '../../types.ts'
import { formatIsoDatesInText } from '../../format-date.ts'
import { formatNumber, safeText } from '../utils.ts'

export interface DailyTrendChartProps {
  series: DailyTrendPoint[]
  spikeMultiplier?: number
}

type TooltipAlign = 'left' | 'center' | 'right'

function resolveHorizontalAnchor(centerPct: number): { align: TooltipAlign; left: string } {
  if (centerPct <= 26) {
    return { align: 'left', left: `${Math.max(1, centerPct - 3).toFixed(1)}%` }
  }
  if (centerPct >= 74) {
    return { align: 'right', left: `${Math.min(99, centerPct + 3).toFixed(1)}%` }
  }
  return { align: 'center', left: `${centerPct.toFixed(1)}%` }
}

export function DailyTrendChart({
  series,
  spikeMultiplier = 2,
}: DailyTrendChartProps): React.ReactElement {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  if (!Array.isArray(series) || series.length === 0) {
    return (
      <div className="gaip-sl-card">
        <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
          <strong>Xu hướng theo ngày đăng gốc (+07:00)</strong>
          <span className="gaip-sl-muted">Báo chí vs Mạng xã hội</span>
        </div>
        <div className="gaip-sl-empty">Chưa có dữ liệu chuỗi ngày để vẽ biểu đồ.</div>
      </div>
    )
  }

  const visible = series.slice(-14)
  const activeIdx = hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < visible.length ? hoveredIdx : null
  const totals = visible.map((d) => Math.max(0, d.press + d.social))
  const maxVal = Math.max(1, ...totals)
  const avgVal = totals.reduce((a, b) => a + b, 0) / Math.max(1, totals.length)
  const spikeThreshold = Math.max(3, avgVal * spikeMultiplier)

  const width = 560
  const height = 196
  const padLeft = 34
  const padRight = 14
  const padTop = 26
  const padBottom = 34
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const slotW = plotW / visible.length
  const barW = Math.max(10, Math.min(28, slotW * 0.56))

  const linePoints = visible
    .map((pt, idx) => {
      const cx = padLeft + idx * slotW + slotW / 2
      const cy = padTop + plotH - ((pt.press + pt.social) / maxVal) * plotH
      return `${cx.toFixed(1)},${cy.toFixed(1)}`
    })
    .join(' ')

  const activePoint = activeIdx !== null ? visible[activeIdx]! : null
  const activeTotal = activePoint ? Math.max(0, activePoint.press + activePoint.social) : 0
  const activeIsSpike = activePoint !== null && activeTotal >= spikeThreshold
  const activeFullDate = activePoint ? formatIsoDatesInText(safeText(activePoint.date, '')) : ''
  const activeCx = activeIdx !== null ? padLeft + activeIdx * slotW + slotW / 2 : 0
  const activeCy = activePoint ? padTop + plotH - (activeTotal / maxVal) * plotH : 0
  const activeCenterPct = (activeCx / width) * 100
  const activeAnchor = resolveHorizontalAnchor(activeCenterPct)
  const tooltipTopPx = activePoint ? (activeCy > 112 ? Math.max(4, Math.round(activeCy - 102)) : 4) : 4

  return (
    <div className="gaip-sl-card">
      <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
        <strong>Xu hướng theo ngày đăng gốc (+07:00)</strong>
        <div className="gaip-sl-meta-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: '#2563eb', display: 'inline-block' }} />
            Báo chí
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: '#14b8a6', display: 'inline-block' }} />
            Mạng xã hội
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 9, height: 9, borderRadius: 99, background: '#ef4444', display: 'inline-block' }} />
            Đột biến
          </span>
        </div>
      </div>

      <div
        className="gaip-chart-stage"
        onMouseLeave={() => setHoveredIdx(null)}
        onPointerLeave={() => setHoveredIdx(null)}
      >
        <svg
          key={linePoints}
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label="Biểu đồ xu hướng bài viết Báo chí và Mạng xã hội theo ngày"
          style={{ display: 'block', overflow: 'visible' }}
        >
          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + plotH - ratio * plotH
            const tickVal = Math.round(maxVal * ratio)
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--sl-border, rgba(128,128,128,0.2))"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 6}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--sl-muted, currentColor)"
                >
                  {tickVal}
                </text>
              </g>
            )
          })}

          {activeIdx !== null ? (
            <g data-testid="daily-trend-active-guide">
              <rect
                x={padLeft + activeIdx * slotW + 2}
                y={padTop}
                width={Math.max(4, slotW - 4)}
                height={plotH}
                rx={4}
                className="gaip-chart-col-highlight"
              />
              <line
                x1={activeCx}
                x2={activeCx}
                y1={padTop}
                y2={padTop + plotH}
                className="gaip-chart-guide"
              />
            </g>
          ) : null}

          {visible.map((pt, idx) => {
            const total = Math.max(0, pt.press + pt.social)
            const pressH = (Math.max(0, pt.press) / maxVal) * plotH
            const socialH = (Math.max(0, pt.social) / maxVal) * plotH
            const x = padLeft + idx * slotW + (slotW - barW) / 2
            const yPress = padTop + plotH - pressH
            const ySocial = yPress - socialH
            const isSpike = total >= spikeThreshold
            const isHovered = activeIdx === idx
            const fullDate = formatIsoDatesInText(safeText(pt.date, ''))
            const shortDate = fullDate.slice(0, 5)

            const barStyle = { '--gaip-i': idx } as React.CSSProperties

            return (
              <g key={pt.date || `day-${idx}`}>
                <g className="gaip-chart-bar" style={barStyle}>
                  <rect
                    x={x}
                    y={yPress}
                    width={barW}
                    height={Math.max(0, pressH)}
                    rx={2}
                    fill="#2563eb"
                    fillOpacity={isHovered ? 1 : 0.86}
                  />
                  <rect
                    x={x}
                    y={ySocial}
                    width={barW}
                    height={Math.max(0, socialH)}
                    rx={2}
                    fill="#14b8a6"
                    fillOpacity={isHovered ? 1 : 0.88}
                  />
                </g>
                {isSpike ? (
                  <g>
                    <circle
                      cx={x + barW / 2}
                      cy={Math.max(12, ySocial - 7)}
                      r={4}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth={1.5}
                      className="gaip-spike-ring"
                    />
                    <circle
                      cx={x + barW / 2}
                      cy={Math.max(12, ySocial - 7)}
                      r={isHovered ? 5 : 4}
                      fill="#ef4444"
                    />
                  </g>
                ) : null}
                <text
                  x={x + barW / 2}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={isHovered ? 700 : 400}
                  fill={isHovered ? 'var(--sl-fg, currentColor)' : 'var(--sl-muted, currentColor)'}
                >
                  {shortDate}
                </text>
              </g>
            )
          })}

          <polyline
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1.75}
            strokeOpacity={0.85}
            pathLength={1}
            className="gaip-chart-line"
            points={linePoints}
          />

          {activeIdx !== null ? (
            <circle
              cx={activeCx}
              cy={activeCy}
              r={4.5}
              fill="#f59e0b"
              stroke="var(--sl-tooltip-bg, #ffffff)"
              strokeWidth={2}
              style={{ pointerEvents: 'none' }}
            />
          ) : null}

          {visible.map((pt, idx) => {
            const total = Math.max(0, pt.press + pt.social)
            const fullDate = formatIsoDatesInText(safeText(pt.date, ''))
            const slotX = padLeft + idx * slotW
            return (
              <rect
                key={`hit-${pt.date || idx}`}
                x={slotX}
                y={Math.max(0, padTop - 16)}
                width={slotW}
                height={height - Math.max(0, padTop - 16)}
                fill="transparent"
                className="gaip-chart-hit"
                tabIndex={0}
                data-chart-day={pt.date}
                data-chart-index={idx}
                aria-label={`${fullDate}: Tổng ${formatNumber(total)} bài, Báo chí ${formatNumber(pt.press)}, MXH ${formatNumber(pt.social)}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onPointerEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
              />
            )
          })}
        </svg>

        {activePoint !== null ? (
          <div
            role="tooltip"
            data-testid="daily-trend-tooltip"
            data-align={activeAnchor.align}
            className="gaip-chart-tooltip"
            style={{
              left: activeAnchor.left,
              top: `${tooltipTopPx}px`,
            }}
          >
            <div className="gaip-chart-tooltip-head">
              <strong>{activeFullDate}</strong>
              {activeIsSpike ? (
                <span className="gaip-chart-tooltip-spike">Đột biến</span>
              ) : null}
            </div>
            <div className="gaip-chart-tooltip-row gaip-chart-tooltip-total">
              <span>Tổng số bài</span>
              <strong>{`${formatNumber(activeTotal)} bài`}</strong>
            </div>
            <div className="gaip-chart-tooltip-row">
              <span className="gaip-chart-tooltip-label">
                <span className="gaip-chart-tooltip-dot" style={{ background: '#2563eb' }} />
                Báo chí
              </span>
              <strong>{`${formatNumber(Math.max(0, activePoint.press))} bài`}</strong>
            </div>
            <div className="gaip-chart-tooltip-row">
              <span className="gaip-chart-tooltip-label">
                <span className="gaip-chart-tooltip-dot" style={{ background: '#14b8a6' }} />
                MXH
              </span>
              <strong>{`${formatNumber(Math.max(0, activePoint.social))} bài`}</strong>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export interface SentimentBreakdownBarProps {
  positive: number
  neutral: number
  negative: number
  crisisCount?: number
  pending?: number
}

export function SentimentBreakdownBar({
  positive,
  neutral,
  negative,
  crisisCount = 0,
  pending = 0,
}: SentimentBreakdownBarProps): React.ReactElement {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)

  const safePos = Math.max(0, positive || 0)
  const safeNeu = Math.max(0, neutral || 0)
  const safeNeg = Math.max(0, negative || 0)
  const safePen = Math.max(0, pending || 0)
  const total = safePos + safeNeu + safeNeg + safePen

  const pct = (v: number): number => (total > 0 ? Math.round((v / total) * 100) : 0)

  const segments = [
    { key: 'positive', label: 'Tích cực', count: safePos, color: '#10b981' },
    { key: 'neutral', label: 'Trung tính', count: safeNeu, color: '#64748b' },
    { key: 'negative', label: 'Tiêu cực', count: safeNeg, color: '#ef4444' },
    { key: 'pending', label: 'Chờ phân tích', count: safePen, color: '#3b82f6' },
  ]

  let cursorPct = 0
  const positionedSegments = segments
    .filter((seg) => seg.count > 0 && total > 0)
    .map((seg) => {
      const widthPct = (seg.count / total) * 100
      const midPct = cursorPct + widthPct / 2
      cursorPct += widthPct
      return { ...seg, widthPct, midPct }
    })

  const activeSegment =
    hoveredKey !== null ? positionedSegments.find((seg) => seg.key === hoveredKey) ?? null : null
  const activeAnchor = activeSegment ? resolveHorizontalAnchor(activeSegment.midPct) : null

  return (
    <div className="gaip-sl-card">
      <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
        <strong>Phân bổ sắc thái &amp; Khủng hoảng</strong>
        <span className="gaip-sl-muted">Tổng {formatNumber(total)} bài</span>
      </div>

      <div
        className="gaip-sentiment-stage"
        onMouseLeave={() => setHoveredKey(null)}
        onPointerLeave={() => setHoveredKey(null)}
      >
        <div
          className="gaip-sl-sentiment-bar"
          role="img"
          aria-label="Thanh tỷ lệ sắc thái bài viết"
        >
          {positionedSegments.map((seg) => (
            <div
              key={seg.key}
              className="gaip-sentiment-seg"
              tabIndex={0}
              data-sentiment-seg={seg.key}
              data-active={hoveredKey === seg.key ? 'true' : undefined}
              aria-label={`${seg.label}: ${formatNumber(seg.count)} bài (${pct(seg.count)}%)`}
              style={{
                width: `${seg.widthPct}%`,
                backgroundColor: seg.color,
              }}
              onMouseEnter={() => setHoveredKey(seg.key)}
              onPointerEnter={() => setHoveredKey(seg.key)}
              onFocus={() => setHoveredKey(seg.key)}
              onBlur={() => setHoveredKey((cur) => (cur === seg.key ? null : cur))}
            />
          ))}
        </div>

        {activeSegment !== null && activeAnchor !== null ? (
          <div
            role="tooltip"
            data-testid="sentiment-tooltip"
            data-align={activeAnchor.align}
            className="gaip-chart-tooltip gaip-chart-tooltip-compact gaip-chart-tooltip-above"
            style={{ left: activeAnchor.left }}
          >
            <div className="gaip-chart-tooltip-row">
              <span className="gaip-chart-tooltip-label">
                <span className="gaip-chart-tooltip-dot" style={{ background: activeSegment.color }} />
                <strong>{activeSegment.label}</strong>
              </span>
              <strong>{`${formatNumber(activeSegment.count)} bài (${pct(activeSegment.count)}%)`}</strong>
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {segments.map((seg) => {
          const isHovered = hoveredKey === seg.key
          return (
            <div
              key={seg.key}
              className="gaip-sentiment-legend-item"
              data-active={isHovered ? 'true' : undefined}
              onMouseEnter={seg.count > 0 ? () => setHoveredKey(seg.key) : undefined}
              onMouseLeave={seg.count > 0 ? () => setHoveredKey((cur) => (cur === seg.key ? null : cur)) : undefined}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '6px 8px',
                borderRadius: 8,
                border: `1px solid ${isHovered ? 'var(--sl-border-strong)' : 'var(--sl-border)'}`,
                background: isHovered ? 'var(--sl-surface-hover)' : undefined,
                fontSize: 12,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    background: seg.color,
                    display: 'inline-block',
                  }}
                />
                {seg.label}
              </span>
              <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(seg.count)} ({pct(seg.count)}%)
              </strong>
            </div>
          )
        })}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingTop: 6,
          borderTop: '1px solid var(--sl-border)',
          fontSize: 12,
        }}
      >
        <span>Bài/Sự vụ mức Cảnh báo sớm – Khẩn cấp (Cấp 2–3)</span>
        <strong
          style={{
            color: crisisCount > 0 ? 'var(--sl-danger)' : 'var(--sl-ok)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formatNumber(crisisCount)}
        </strong>
      </div>
    </div>
  )
}
