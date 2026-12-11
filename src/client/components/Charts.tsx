import type React from 'react'
import type { DailyTrendPoint } from '../../types.ts'
import { formatNumber, safeText } from '../utils.ts'

export interface DailyTrendChartProps {
  series: DailyTrendPoint[]
  spikeMultiplier?: number
}

export function DailyTrendChart({
  series,
  spikeMultiplier = 2,
}: DailyTrendChartProps): React.ReactElement {
  if (!Array.isArray(series) || series.length === 0) {
    return (
      <div className="gaip-sl-card">
        <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
          <strong>Xu hướng theo ngày đăng gốc (+07:00)</strong>
          <span style={{ opacity: 0.72 }}>Báo chí vs Mạng xã hội</span>
        </div>
        <div className="gaip-sl-empty">Chưa có dữ liệu chuỗi ngày để vẽ biểu đồ.</div>
      </div>
    )
  }

  const visible = series.slice(-14)
  const totals = visible.map((d) => Math.max(0, d.press + d.social))
  const maxVal = Math.max(1, ...totals)
  const avgVal = totals.reduce((a, b) => a + b, 0) / Math.max(1, totals.length)
  const spikeThreshold = Math.max(3, avgVal * spikeMultiplier)

  const width = 560
  const height = 188
  const padLeft = 34
  const padRight = 14
  const padTop = 18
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

      <svg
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
                stroke="currentColor"
                strokeOpacity={0.14}
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 6}
                y={y + 4}
                textAnchor="end"
                fontSize={10}
                fill="currentColor"
                opacity={0.65}
              >
                {tickVal}
              </text>
            </g>
          )
        })}

        {visible.map((pt, idx) => {
          const total = Math.max(0, pt.press + pt.social)
          const pressH = (Math.max(0, pt.press) / maxVal) * plotH
          const socialH = (Math.max(0, pt.social) / maxVal) * plotH
          const x = padLeft + idx * slotW + (slotW - barW) / 2
          const yPress = padTop + plotH - pressH
          const ySocial = yPress - socialH
          const isSpike = total >= spikeThreshold
          const shortDate = safeText(pt.date, '').slice(5)

          const barStyle = { '--gaip-i': idx } as React.CSSProperties

          return (
            <g key={pt.date || `day-${idx}`}>
              <rect
                x={x}
                y={yPress}
                width={barW}
                height={Math.max(0, pressH)}
                rx={2}
                fill="#2563eb"
                fillOpacity={0.86}
                className="gaip-chart-bar"
                style={barStyle}
              >
                <title>{`${pt.date}: Báo chí ${pt.press} bài, MXH ${pt.social} bài`}</title>
              </rect>
              <rect
                x={x}
                y={ySocial}
                width={barW}
                height={Math.max(0, socialH)}
                rx={2}
                fill="#14b8a6"
                fillOpacity={0.88}
                className="gaip-chart-bar"
                style={barStyle}
              >
                <title>{`${pt.date}: MXH ${pt.social} bài (Tổng ${total})`}</title>
              </rect>
              {isSpike ? (
                <g>
                  <circle
                    cx={x + barW / 2}
                    cy={Math.max(8, ySocial - 6)}
                    r={4}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth={1.5}
                    className="gaip-spike-ring"
                  />
                  <circle
                    cx={x + barW / 2}
                    cy={Math.max(8, ySocial - 6)}
                    r={4}
                    fill="#ef4444"
                  >
                    <title>{`Đột biến ngày ${pt.date}: ${total} bài`}</title>
                  </circle>
                </g>
              ) : null}
              <text
                x={x + barW / 2}
                y={height - 10}
                textAnchor="middle"
                fontSize={10}
                fill="currentColor"
                opacity={0.72}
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
      </svg>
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

  let accX = 0
  const barWidth = 300

  return (
    <div className="gaip-sl-card">
      <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
        <strong>Phân bổ sắc thái & Khủng hoảng</strong>
        <span style={{ opacity: 0.72 }}>Tổng {formatNumber(total)} bài</span>
      </div>

      <svg
        viewBox={`0 0 ${barWidth} 22`}
        width="100%"
        height={22}
        role="img"
        aria-label="Thanh tỷ lệ sắc thái bài viết"
        style={{ display: 'block', borderRadius: 999, overflow: 'hidden' }}
      >
        <rect x={0} y={0} width={barWidth} height={22} fill="currentColor" fillOpacity={0.1} />
        {total > 0
          ? segments.map((seg) => {
              const segW = (seg.count / total) * barWidth
              const x = accX
              accX += segW
              if (segW <= 0) return null
              return (
                <rect
                  key={seg.key}
                  x={x}
                  y={0}
                  width={segW}
                  height={22}
                  fill={seg.color}
                  className="gaip-sentiment-seg"
                >
                  <title>{`${seg.label}: ${seg.count} bài (${pct(seg.count)}%)`}</title>
                </rect>
              )
            })
          : null}
      </svg>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {segments.map((seg) => (
          <div
            key={seg.key}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '6px 8px',
              borderRadius: 8,
              border: '1px solid var(--sl-border, rgba(128,128,128,0.2))',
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
            <strong>
              {formatNumber(seg.count)} ({pct(seg.count)}%)
            </strong>
          </div>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingTop: 6,
          borderTop: '1px solid var(--sl-border, rgba(128,128,128,0.2))',
          fontSize: 12,
        }}
      >
        <span>Bài/Sự vụ mức Cảnh báo sớm – Khẩn cấp (Cấp 2–3)</span>
        <strong style={{ color: crisisCount > 0 ? '#dc2626' : '#059669' }}>
          {formatNumber(crisisCount)}
        </strong>
      </div>
    </div>
  )
}
