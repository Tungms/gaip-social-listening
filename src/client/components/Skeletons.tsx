import type React from 'react'
import { SpinnerIcon } from './Motion.tsx'

/** Loading placeholders shaped like the tab content they stand in for. Hook-free. */

function Bar({
  w,
  h = 12,
  r,
}: {
  w: number | string
  h?: number
  r?: number
}): React.ReactElement {
  return (
    <span
      className="gaip-skeleton"
      style={{ display: 'block', maxWidth: '100%', width: w, height: h, borderRadius: r }}
    />
  )
}

function Pills({ widths, h = 18 }: { widths: number[]; h?: number }): React.ReactElement {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {widths.map((w, i) => (
        <Bar key={i} w={w} h={h} r={999} />
      ))}
    </div>
  )
}

const rows = (count: number): number[] => Array.from({ length: count }, (_, i) => i)

/** Left-column cards of the three action branches and the overview article feed. */
export function ListSkeleton({
  label,
  count = 3,
}: {
  label: string
  count?: number
}): React.ReactElement {
  return (
    <div className="gaip-sl-list" role="status" aria-label={label} data-gaip-skeleton="list">
      {rows(count).map((i) => (
        <div key={i} className="gaip-sl-item">
          <Pills widths={[72, 96]} />
          <Bar w="86%" h={15} />
          <Bar w="54%" h={11} />
        </div>
      ))}
    </div>
  )
}

/** Right-column detail pane: title, meta line, controls and body text. */
export function DetailSkeleton({ label }: { label: string }): React.ReactElement {
  return (
    <div
      role="status"
      aria-label={label}
      data-gaip-skeleton="detail"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      <Bar w="62%" h={18} />
      <Bar w="38%" />
      <Pills widths={[150, 130, 110]} h={30} />
      <Bar w="100%" />
      <Bar w="94%" />
      <Bar w="72%" />
      <Bar w="100%" h={96} />
    </div>
  )
}

/** Leadership report card: heading, export buttons, 5-column table and clusters. */
export function ReportSkeleton(): React.ReactElement {
  return (
    <div
      className="gaip-sl-card"
      role="status"
      aria-label="Đang tổng hợp báo cáo theo ngày đăng gốc (+07:00)"
      data-gaip-skeleton="report"
    >
      <div className="gaip-sl-topbar">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 280px' }}>
          <Bar w="70%" h={15} />
          <Bar w="92%" />
          <Bar w="46%" />
        </div>
        <Pills widths={[124, 66, 70, 96]} h={28} />
      </div>
      <div className="gaip-sl-kpi-grid">
        {rows(4).map((i) => (
          <div key={i} className="gaip-sl-card">
            <Bar w="52%" />
            <Bar w="34%" h={26} />
          </div>
        ))}
      </div>
      <div className="gaip-sl-table-wrap">
        <table className="gaip-sl-table">
          <thead>
            <tr>
              {[96, 48, 140, 120, 90].map((w, i) => (
                <th key={i}>
                  <Bar w={w} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows(5).map((row) => (
              <tr key={row}>
                {[76, 28, 90, 104, 56].map((w, i) => (
                  <td key={i}>
                    <Bar w={w} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Bar w="34%" h={14} />
      <Bar w="88%" />
      <Bar w="80%" />
    </div>
  )
}

export function WatchlistSkeleton(): React.ReactElement {
  return (
    <div
      className="gaip-sl-list"
      role="status"
      aria-label="Đang tải danh sách Watchlist"
      data-gaip-skeleton="watchlists"
    >
      {rows(2).map((i) => (
        <div key={i} className="gaip-sl-item">
          <div className="gaip-sl-wl-row">
            <div className="gaip-sl-wl-info" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Bar w={180} h={15} />
              <Bar w="72%" />
            </div>
            <div className="gaip-sl-wl-actions">
              <Pills widths={[74, 44, 44]} h={28} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** The four data-source toggles. */
export function SourceGridSkeleton(): React.ReactElement {
  return (
    <div
      role="status"
      aria-label="Đang tải cấu hình nguồn thu thập"
      data-gaip-skeleton="sources"
      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}
    >
      {rows(4).map((i) => (
        <div
          key={i}
          className="gaip-sl-item"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Bar w="62%" h={14} />
          <Bar w={14} h={14} r={3} />
        </div>
      ))}
    </div>
  )
}

/** Status badge of one API key while its state is being read. */
export function BadgeSkeleton(): React.ReactElement {
  return (
    <span role="status" aria-label="Đang kiểm tra khóa" data-gaip-skeleton="badge">
      <Bar w={96} h={18} r={999} />
    </span>
  )
}

/** Placeholder in the spot where an AI draft, preview or saved report will appear. */
export function DraftSkeleton({ label }: { label: string }): React.ReactElement {
  return (
    <div
      className="gaip-sl-draft-box gaip-ai-bar"
      role="status"
      aria-live="polite"
      data-gaip-skeleton="draft"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
        <SpinnerIcon />
        <strong>{label}</strong>
        <span className="gaip-ai-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </div>
      <Bar w="58%" h={14} />
      <Bar w="100%" />
      <Bar w="92%" />
      <Bar w="76%" />
    </div>
  )
}
