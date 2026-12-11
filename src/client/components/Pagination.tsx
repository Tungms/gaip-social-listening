import type React from 'react'
import { formatNumber } from '../utils.ts'

export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const
export const DEFAULT_PAGE_SIZE: number = PAGE_SIZE_OPTIONS[0]

/**
 * Page to show: 1 when the filters, sort, search or page size changed, otherwise the
 * stored page clamped to the last existing one. `total` is `null` until data has loaded.
 */
export function resolvePage(
  stored: { feedKey: string; page: number },
  feedKey: string,
  total: number | null,
  pageSize: number,
): number {
  if (stored.feedKey !== feedKey) return 1
  if (total === null) return stored.page
  return Math.min(stored.page, Math.max(1, Math.ceil(total / pageSize)))
}

/** First, last and the neighbours of `page`; `'gap'` stands for two or more omitted pages. */
export function pageItems(page: number, pageCount: number): Array<number | 'gap'> {
  const wanted = new Set([1, pageCount, page - 1, page, page + 1])
  const items: Array<number | 'gap'> = []
  let previous = 0
  for (const n of [...wanted].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b)) {
    if (n - previous === 2) items.push(n - 1)
    else if (n - previous > 2) items.push('gap')
    items.push(n)
    previous = n
  }
  return items
}

export interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: PaginationProps): React.ReactElement {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const first = (page - 1) * pageSize + 1
  const last = Math.min(total, page * pageSize)

  return (
    <nav className="gaip-sl-pagination" aria-label="Phân trang luồng tin">
      <div className="gaip-sl-actions-row">
        <span className="gaip-sl-muted" aria-live="polite">
          {`${formatNumber(first)}–${formatNumber(last)} / ${formatNumber(total)}`}
        </span>
        <select
          aria-label="Số bài mỗi trang"
          className="gaip-sl-select gaip-sl-select-sm"
          value={String(pageSize)}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>{`${size} bài / trang`}</option>
          ))}
        </select>
      </div>
      <div className="gaip-sl-actions-row">
        <button
          type="button"
          className="gaip-sl-btn gaip-sl-btn-sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ‹ Trước
        </button>
        {pageItems(page, pageCount).map((item, idx) =>
          item === 'gap' ? (
            <span key={`gap-${idx}`} className="gaip-sl-pagination-gap" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              className={`gaip-sl-btn gaip-sl-btn-sm${item === page ? ' gaip-sl-btn-active' : ''}`}
              aria-label={`Trang ${item}`}
              aria-current={item === page ? 'page' : undefined}
              onClick={() => onPageChange(item)}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          className="gaip-sl-btn gaip-sl-btn-sm"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          Sau ›
        </button>
      </div>
    </nav>
  )
}
