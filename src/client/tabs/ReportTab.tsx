import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { fetchReport, generateAndSaveReport } from '../api.ts'
import { formatIsoDatesInText } from '../../format-date.ts'
import { SpinnerIcon } from '../components/Motion.tsx'
import { CountTiles, Reveal, SlideIndicator } from '../components/Transitions.tsx'
import { DraftSkeleton, ReportSkeleton } from '../components/Skeletons.tsx'
import type { ClientContext, ReportApiData } from '../types.ts'
import {
  copyToClipboard,
  downloadTextFile,
  formatNumber,
  formatVnDate,
  METRIC_SOURCE_LABEL,
  openInChat,
  quarterStartIso,
  safeHttpUrl,
  safeText,
  shiftDaysIso,
  todayIsoVietnam,
} from '../utils.ts'

export interface ReportTabProps {
  ctx?: ClientContext
  initialReport?: ReportApiData | null
  initialError?: string | null
}

function buildFallbackMarkdown(report: ReportApiData): string {
  const sourcesText =
    report.totals.metricSources.length > 0
      ? report.totals.metricSources.map((s) => METRIC_SOURCE_LABEL[s] ?? safeText(s)).join(', ')
      : METRIC_SOURCE_LABEL.unavailable
  const rows = report.byDate.map((r) => {
    const metric =
      typeof r.readCountTotal === 'number' && Number.isFinite(r.readCountTotal)
        ? `${formatNumber(r.readCountTotal)} lượt đọc`
        : `${formatNumber(r.engagementTotal)} tương tác MXH`
    return `| ${formatVnDate(r.publishedDate)} | ${r.totalArticles} | +${r.positive} / ${r.neutral} / -${r.negative} | ${metric} | ${r.tier1Count}/${r.tier2Count}/${r.tier3Count} |`
  })
  return [
    `# Báo cáo Lãnh đạo theo Ngày đăng gốc (+07:00)`,
    `Khoảng ngày: ${formatVnDate(report.dateFrom)} → ${formatVnDate(report.dateTo)}`,
    `Tổng số bài: ${formatNumber(report.totals.totalArticles)} | Nguồn chỉ số: ${sourcesText}`,
    '',
    '| Ngày đăng | Số bài | Sắc thái (+/=/−) | Lượt đọc / Tương tác | Tier 1/2/3 |',
    '|---|---:|---|---|---|',
    ...rows,
  ].join('\n')
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function buildFallbackHtml(report: ReportApiData): string {
  const rows = report.byDate
    .map((r) => {
      const metric =
        typeof r.readCountTotal === 'number' && Number.isFinite(r.readCountTotal)
          ? `${formatNumber(r.readCountTotal)} lượt đọc`
          : `${formatNumber(r.engagementTotal)} tương tác MXH`
      return `<tr><td>${escapeHtml(formatVnDate(r.publishedDate))}</td><td>${r.totalArticles}</td><td>+${r.positive} / ${r.neutral} / -${r.negative}</td><td>${escapeHtml(metric)}</td><td>${r.tier1Count}/${r.tier2Count}/${r.tier3Count}</td></tr>`
    })
    .join('')
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo Lãnh đạo ${escapeHtml(formatVnDate(report.dateFrom))} - ${escapeHtml(formatVnDate(report.dateTo))}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}</style></head><body><h1>Báo cáo Lãnh đạo (${escapeHtml(formatVnDate(report.dateFrom))} → ${escapeHtml(formatVnDate(report.dateTo))})</h1><p>Tổng số bài: ${formatNumber(report.totals.totalArticles)}</p><table><thead><tr><th>Ngày đăng (+07:00)</th><th>Số bài</th><th>Sắc thái (+/=/−)</th><th>Lượt đọc / Tương tác</th><th>Tier 1/2/3</th></tr></thead><tbody>${rows}</tbody></table></body></html>`
}

export function ReportTab({
  ctx,
  initialReport,
  initialError,
}: ReportTabProps): React.ReactElement {
  const today = todayIsoVietnam()
  const [dateFrom, setDateFrom] = useState<string>(initialReport?.dateFrom ?? shiftDaysIso(today, -6))
  const [dateTo, setDateTo] = useState<string>(initialReport?.dateTo ?? today)
  const [channelType, setChannelType] = useState<'press' | 'all'>(
    initialReport?.channelType === 'all' ? 'all' : 'press',
  )
  const [activePreset, setActivePreset] = useState<'24h' | '3d' | '7d' | '30d' | 'quarter' | 'custom'>('7d')
  const [report, setReport] = useState<ReportApiData | null>(initialReport ?? null)
  const [loading, setLoading] = useState<boolean>(initialReport === undefined && !initialError)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const [saving, setSaving] = useState<boolean>(false)
  const [copiedMd, setCopiedMd] = useState<boolean>(false)

  const loadReport = useCallback(
    async (from: string, to: string, ch: 'press' | 'all', signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetchReport({ dateFrom: from, dateTo: to, channelType: ch }, signal)
        setReport(res)
      } catch (err) {
        if (signal?.aborted) return
        setError(err instanceof Error ? err.message : 'Không thể tải báo cáo lãnh đạo.')
      } finally {
        // An aborted request was superseded; the newer one still owns the loading state.
        if (!signal?.aborted) setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (initialReport !== undefined || initialError !== undefined) return undefined
    const ac = new AbortController()
    void loadReport(dateFrom, dateTo, channelType, ac.signal)
    return () => ac.abort()
  }, [initialReport, initialError, dateFrom, dateTo, channelType, loadReport])

  const applyPreset = (preset: '24h' | '3d' | '7d' | '30d' | 'quarter') => {
    const end = todayIsoVietnam()
    const start =
      preset === '24h'
        ? shiftDaysIso(end, -1)
        : preset === '3d'
          ? shiftDaysIso(end, -2)
          : preset === '7d'
            ? shiftDaysIso(end, -6)
            : preset === '30d'
              ? shiftDaysIso(end, -29)
              : quarterStartIso(end)
    setActivePreset(preset)
    setDateFrom(start)
    setDateTo(end)
  }

  const handleSaveDigest = async () => {
    setSaving(true)
    setNotice(null)
    try {
      const res = await generateAndSaveReport({
        dateFrom,
        dateTo,
        channelType,
        saveDigest: true,
      })
      setReport(res)
      setNotice({ tone: 'ok', text: 'Đã tổng hợp và lưu Báo cáo Lãnh đạo vào kho lưu trữ.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Lưu báo cáo thất bại.',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleCopyMarkdown = async () => {
    if (!report) return
    const md = formatIsoDatesInText(report.markdown || buildFallbackMarkdown(report))
    const ok = await copyToClipboard(md)
    if (ok) {
      setCopiedMd(true)
      if (typeof setTimeout === 'function') {
        setTimeout(() => {
          setCopiedMd(false)
        }, 2000)
      }
    }
    setNotice({
      tone: ok ? 'ok' : 'error',
      text: ok ? 'Đã sao chép Báo cáo Markdown vào bộ nhớ tạm.' : 'Không thể sao chép vào bộ nhớ tạm.',
    })
  }

  const handleDownloadMarkdown = () => {
    if (!report) return
    const md = formatIsoDatesInText(report.markdown || buildFallbackMarkdown(report))
    downloadTextFile(`bao-cao-lanh-dao-${report.dateFrom}-${report.dateTo}.md`, md, 'text/markdown;charset=utf-8')
    setNotice({ tone: 'ok', text: 'Đã xuất file báo cáo Markdown (.md).' })
  }

  const handleDownloadHtml = () => {
    if (!report) return
    const html = formatIsoDatesInText(report.html || buildFallbackHtml(report))
    downloadTextFile(`bao-cao-lanh-dao-${report.dateFrom}-${report.dateTo}.html`, html, 'text/html;charset=utf-8')
    setNotice({ tone: 'ok', text: 'Đã xuất file báo cáo HTML (.html).' })
  }

  const totals = report?.totals
  const sourcesText =
    totals && Array.isArray(totals.metricSources) && totals.metricSources.length > 0
      ? totals.metricSources.map((s) => METRIC_SOURCE_LABEL[s] ?? safeText(s)).join(', ')
      : METRIC_SOURCE_LABEL.unavailable

  return (
    <div className="gaip-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div className="gaip-sl-report-toolbar">
        <div className="gaip-sl-pillgroup">
          {(
            [
              ['24h', '24h'],
              ['3d', '3 ngày'],
              ['7d', '7 ngày'],
              ['30d', '30 ngày'],
              ['quarter', 'Quý này'],
            ] as const
          ).map(([presetKey, label]) => (
            <button
              key={presetKey}
              type="button"
              className={`gaip-sl-btn gaip-sl-btn-sm${activePreset === presetKey ? ' gaip-sl-btn-active' : ''}`}
              data-active={activePreset === presetKey}
              aria-pressed={activePreset === presetKey}
              onClick={() => applyPreset(presetKey)}
            >
              {label}
            </button>
          ))}
          <SlideIndicator variant="pill" />
        </div>

        <div className="gaip-sl-report-toolbar-row">
          <input
            type="date"
            aria-label="Từ ngày"
            className="gaip-sl-input"
            value={dateFrom}
            onChange={(e) => {
              setActivePreset('custom')
              setDateFrom(e.target.value)
            }}
          />
          <span className="gaip-sl-muted">→</span>
          <input
            type="date"
            aria-label="Đến ngày"
            className="gaip-sl-input"
            value={dateTo}
            onChange={(e) => {
              setActivePreset('custom')
              setDateTo(e.target.value)
            }}
          />

          <select
            aria-label="Kênh báo cáo"
            className="gaip-sl-select"
            value={channelType}
            onChange={(e) => setChannelType(e.target.value as 'press' | 'all')}
          >
            <option value="press">Chỉ Báo chí</option>
            <option value="all">Tất cả kênh (Báo chí + MXH)</option>
          </select>

          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary"
            disabled={saving || loading}
            onClick={() => {
              void handleSaveDigest()
            }}
          >
            {saving ? <SpinnerIcon /> : null}
            {saving ? 'Đang lưu...' : 'Tổng hợp & Lưu báo cáo'}
          </button>
        </div>
      </div>

      <Reveal open={notice !== null}>
        {notice ? (
          <div key={notice.text} className="gaip-sl-notice" data-tone={notice.tone}>
            <span>{notice.text}</span>
            <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={() => setNotice(null)}>
              Đóng
            </button>
          </div>
        ) : null}
      </Reveal>

      {error ? (
        <div className="gaip-sl-notice" data-tone="error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            onClick={() => {
              void loadReport(dateFrom, dateTo, channelType)
            }}
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {saving ? <DraftSkeleton label="Đang tổng hợp và lưu Báo cáo Lãnh đạo..." /> : null}

      {loading ? (
        <ReportSkeleton />
      ) : report ? (
        <div className="gaip-sl-card gaip-tab-panel">
          <div className="gaip-sl-topbar">
            <div>
              <strong>{`Báo cáo Lãnh đạo theo Ngày đăng gốc (${formatVnDate(report.dateFrom)} → ${formatVnDate(report.dateTo)})`}</strong>
              <div className="gaip-sl-muted" style={{ fontSize: 12, marginTop: 2 }}>
                {`Tổng: ${formatNumber(totals?.totalArticles)} bài (+${formatNumber(totals?.positive)} tích cực / ${formatNumber(totals?.neutral)} trung tính / -${formatNumber(totals?.negative)} tiêu cực) · Hạng báo: T1 (${formatNumber(totals?.tier1Count)}), T2 (${formatNumber(totals?.tier2Count)}), T3 (${formatNumber(totals?.tier3Count)})`}
              </div>
              <div className="gaip-sl-muted" style={{ fontSize: 12, marginTop: 2 }}>
                {`Nguồn chỉ số: ${sourcesText}`}
                {typeof report.dateUncertainExcluded === 'number' && report.dateUncertainExcluded > 0
                  ? ` · Đã loại ${formatNumber(report.dateUncertainExcluded)} bài thiếu ngày đăng xác thực (dateUncertain)`
                  : ''}
              </div>
            </div>

            <div className="gaip-sl-actions-row">
              <button
                type="button"
                className={`gaip-sl-btn gaip-sl-btn-sm${copiedMd ? ' gaip-pop-in' : ''}`}
                onClick={() => void handleCopyMarkdown()}
              >
                {copiedMd ? '✓ Đã sao chép' : 'Sao chép Markdown'}
              </button>
              <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={handleDownloadMarkdown}>
                Tải .md
              </button>
              <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={handleDownloadHtml}>
                Tải .html
              </button>
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-sm"
                onClick={() => {
                  const res = openInChat(
                    ctx,
                    `Tóm tắt điều hành (Executive Summary) gửi Ban Lãnh đạo từ bảng Báo cáo Báo chí ngày ${formatVnDate(report.dateFrom)} đến ${formatVnDate(report.dateTo)}:\n\n${report.markdown || buildFallbackMarkdown(report)}`,
                  )
                  if (!res.ok) setNotice({ tone: 'error', text: res.message })
                }}
              >
                Mở trong Chat
              </button>
            </div>
          </div>

          <CountTiles
            tiles={[
              { label: 'Tổng số bài', value: totals?.totalArticles ?? 0 },
              { label: 'Tích cực', value: totals?.positive ?? 0, color: 'var(--sl-ok)' },
              { label: 'Trung tính', value: totals?.neutral ?? 0 },
              { label: 'Tiêu cực', value: totals?.negative ?? 0, color: 'var(--sl-danger)' },
            ]}
          />

          <div className="gaip-sl-table-wrap">
            <table className="gaip-sl-table">
              <thead>
                <tr>
                  <th>Ngày đăng (+07:00)</th>
                  <th className="gaip-sl-num">Số bài</th>
                  <th>Tích cực / Trung tính / Tiêu cực</th>
                  <th className="gaip-sl-num">Lượt đọc / Tương tác MXH</th>
                  <th className="gaip-sl-num">Hạng báo (Tier 1/2/3)</th>
                </tr>
              </thead>
              <tbody>
                {report.byDate.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="gaip-sl-muted" style={{ textAlign: 'center', padding: 16 }}>
                      Chưa có bài viết đúng chủ đề trong khoảng ngày này.
                    </td>
                  </tr>
                ) : (
                  report.byDate.map((row, idx) => {
                    const hasReadCount =
                      typeof row.readCountTotal === 'number' && Number.isFinite(row.readCountTotal)
                    return (
                      <tr key={safeText(row.publishedDate, `r-${idx}`)}>
                        <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatVnDate(row.publishedDate)}</td>
                        <td className="gaip-sl-num">{formatNumber(row.totalArticles)}</td>
                        <td>{`+${formatNumber(row.positive)} / ${formatNumber(row.neutral)} / -${formatNumber(row.negative)}`}</td>
                        <td className="gaip-sl-num">
                          {hasReadCount
                            ? `${formatNumber(row.readCountTotal)} lượt đọc`
                            : `${formatNumber(row.engagementTotal)} tương tác MXH`}
                        </td>
                        <td className="gaip-sl-num">{`${formatNumber(row.tier1Count)} / ${formatNumber(row.tier2Count)} / ${formatNumber(row.tier3Count)}`}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {Array.isArray(report.topClusters) && report.topClusters.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <strong>Cụm sự kiện nổi bật trong kỳ</strong>
              {report.topClusters.map((cluster, idx) => {
                const safeUrl = safeHttpUrl(cluster.url)
                return (
                  <div key={cluster.clusterId || `cl-${idx}`} className="gaip-sl-meta-row">
                    <span className="gaip-sl-muted">
                      {`[${formatVnDate(cluster.publishedDate)} · ${formatNumber(cluster.articleCount)} bài]`}
                    </span>
                    {safeUrl ? (
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="gaip-sl-link">
                        {safeText(cluster.title, '(Không có tiêu đề)')}
                      </a>
                    ) : (
                      <span>{safeText(cluster.title, '(Không có tiêu đề)')}</span>
                    )}
                    <span className="gaip-sl-muted">{`— ${safeText(cluster.publisher)}`}</span>
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {report?.digests && report.digests.length > 0 ? (
        <div className="gaip-sl-card">
          <strong>{`Lịch sử Báo cáo đã lưu (${formatNumber(report.digests.length)})`}</strong>
          <div className="gaip-sl-list">
            {report.digests.map((d) => (
              <div key={d.id} className="gaip-sl-item">
                <div className="gaip-sl-topbar">
                  <div>
                    <strong>{formatIsoDatesInText(safeText(d.title))}</strong>
                    <div className="gaip-sl-muted" style={{ fontSize: 12 }}>
                      {`${formatVnDate(d.dateFrom)} → ${formatVnDate(d.dateTo)} · ${formatNumber(d.totalArticles)} bài`}
                    </div>
                  </div>
                  <div className="gaip-sl-actions-row">
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() => void copyToClipboard(formatIsoDatesInText(d.markdown))}
                    >
                      Sao chép MD
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() =>
                        downloadTextFile(
                          `bao-cao-${d.dateFrom}-${d.dateTo}.md`,
                          formatIsoDatesInText(d.markdown),
                          'text/markdown;charset=utf-8',
                        )
                      }
                    >
                      Tải .md
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
