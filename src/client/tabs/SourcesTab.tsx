import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { BackupBundle, MentionSource, WatchlistRecord } from '../../types.ts'
import { exportBackup, fetchTregCatalog, fetchWatchlists, importBackup, mutateWatchlist, type TregCatalog } from '../api.ts'
import { SpinnerIcon } from '../components/Motion.tsx'
import { ChangeBadge, Reveal } from '../components/Transitions.tsx'
import { SourceGridSkeleton, WatchlistSkeleton } from '../components/Skeletons.tsx'
import { ConfigEditorView } from '../slots/ConfigForm.tsx'
import type { ClientContext } from '../types.ts'
import { downloadTextFile, formatNumber, safeText, SOURCE_LABEL } from '../utils.ts'

export interface SourcesTabProps {
  ctx?: ClientContext
  initialWatchlists?: WatchlistRecord[]
  initialEnabledSources?: MentionSource[]
  initialError?: string | null
}

const ALL_SOURCES: readonly MentionSource[] = ['rss_news', 'apify', 'smcc', 'socialheat']

export function SourcesTab({
  ctx,
  initialWatchlists,
  initialEnabledSources,
  initialError,
}: SourcesTabProps): React.ReactElement {
  const [watchlists, setWatchlists] = useState<WatchlistRecord[]>(initialWatchlists ?? [])
  const [enabledSources, setEnabledSources] = useState<MentionSource[]>(
    initialEnabledSources ?? ['rss_news', 'apify'],
  )
  const [loading, setLoading] = useState<boolean>(initialWatchlists === undefined && !initialError)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [loaded, setLoaded] = useState<boolean>(initialWatchlists !== undefined)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const [catalog, setCatalog] = useState<Partial<Record<'facebook' | 'threads', TregCatalog>>>({})
  const [catalogErrors, setCatalogErrors] = useState<Partial<Record<'facebook' | 'threads', boolean>>>({})
  const [catalogLoading, setCatalogLoading] = useState<Partial<Record<'facebook' | 'threads', boolean>>>({})
  const loadCatalog = useCallback(async (platform: 'facebook' | 'threads', signal?: AbortSignal) => {
    setCatalogLoading((prev) => ({ ...prev, [platform]: true }))
    setCatalogErrors((prev) => ({ ...prev, [platform]: false }))
    try {
      const data = await fetchTregCatalog(platform, signal)
      if (!signal?.aborted) setCatalog((prev) => ({ ...prev, [platform]: data }))
    } catch {
      if (!signal?.aborted) setCatalogErrors((prev) => ({ ...prev, [platform]: true }))
    } finally {
      if (!signal?.aborted) setCatalogLoading((prev) => ({ ...prev, [platform]: false }))
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void loadCatalog('facebook', controller.signal)
    void loadCatalog('threads', controller.signal)
    return () => controller.abort()
  }, [loadCatalog])

  const [wlName, setWlName] = useState('')
  const [wlKeywords, setWlKeywords] = useState('')
  const [wlExcludes, setWlExcludes] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  const loadWatchlists = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchWatchlists(signal)
      setWatchlists(res.watchlists)
      setLoaded(true)
      if (Array.isArray(res.enabledSources) && res.enabledSources.length > 0) {
        setEnabledSources(res.enabledSources)
      }
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách Watchlist & Nguồn tin.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (initialWatchlists !== undefined || initialError !== undefined) return undefined
    const ac = new AbortController()
    void loadWatchlists(ac.signal)
    return () => ac.abort()
  }, [initialWatchlists, initialError, loadWatchlists])

  const resetForm = () => {
    setEditingId(null)
    setWlName('')
    setWlKeywords('')
    setWlExcludes('')
  }

  const handleSaveWatchlist = async () => {
    const keywords = wlKeywords
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
    const excludeKeywords = wlExcludes
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)

    if (!wlName.trim() || keywords.length === 0) {
      setNotice({ tone: 'error', text: 'Vui lòng nhập tên Watchlist và ít nhất 1 từ khóa.' })
      return
    }

    setBusy('save-wl')
    setNotice(null)
    try {
      const existing = editingId ? watchlists.find((w) => w.id === editingId) : undefined
      const record: WatchlistRecord = {
        id: existing?.id ?? `wl-${Date.now()}`,
        name: wlName.trim(),
        keywords,
        excludeKeywords,
        sources: existing?.sources ?? enabledSources,
        enabled: existing?.enabled ?? true,
        crisisNegativeRatio: existing?.crisisNegativeRatio ?? 0.35,
        crisisSpikeMultiplier: existing?.crisisSpikeMultiplier ?? 2,
      }
      const res = await mutateWatchlist({ action: 'upsert', watchlist: record })
      setWatchlists(res.watchlists)
      resetForm()
      setNotice({ tone: 'ok', text: `Đã lưu Watchlist "${record.name}".` })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Lưu Watchlist thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleToggleWatchlist = async (wl: WatchlistRecord) => {
    setBusy(`toggle-${wl.id}`)
    setNotice(null)
    try {
      const res = await mutateWatchlist({
        action: 'upsert',
        watchlist: { ...wl, enabled: !wl.enabled },
      })
      setWatchlists(res.watchlists)
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cập nhật trạng thái Watchlist thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleDeleteWatchlist = async (id: string) => {
    setBusy(`delete-${id}`)
    setNotice(null)
    try {
      const res = await mutateWatchlist({ action: 'delete', id })
      setWatchlists(res.watchlists)
      setNotice({ tone: 'ok', text: 'Đã xóa Watchlist.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Xóa Watchlist thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleToggleSource = async (src: MentionSource) => {
    const next = enabledSources.includes(src)
      ? enabledSources.filter((s) => s !== src)
      : [...enabledSources, src]
    setEnabledSources(next)
    setBusy(`src-${src}`)
    setNotice(null)
    try {
      const res = await mutateWatchlist({ action: 'toggle_source', enabledSources: next })
      if (res.enabledSources) setEnabledSources(res.enabledSources)
      setNotice({ tone: 'ok', text: 'Đã cập nhật cấu hình nguồn thu thập.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể lưu thay đổi nguồn thu thập.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleExportBackup = async () => {
    setBusy('export-backup')
    setNotice(null)
    try {
      const bundle = await exportBackup()
      const filename = `social-listening-backup-${new Date().toISOString().slice(0, 10)}.json`
      downloadTextFile(filename, JSON.stringify(bundle, null, 2), 'application/json;charset=utf-8')
      setNotice({
        tone: 'ok',
        text: `Đã xuất bản sao lưu JSON (${formatNumber(bundle.mentions.length)} bài, ${formatNumber(bundle.watchlists.length)} watchlist).`,
      })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Xuất bản sao lưu JSON thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleImportFile = async (file: File | null) => {
    if (!file) return
    setBusy('import-backup')
    setNotice(null)
    try {
      const raw = await file.text()
      const parsed = JSON.parse(raw) as BackupBundle
      const res = await importBackup(parsed)
      setNotice({
        tone: 'ok',
        text: res.message ?? 'Đã khôi phục bản sao lưu JSON thành công.',
      })
      await loadWatchlists()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Tệp JSON sao lưu không hợp lệ hoặc khôi phục thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const awaiting = loading || (!loaded && !error)

  return (
    <div className="gaip-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
          <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={() => void loadWatchlists()}>
            Thử lại
          </button>
        </div>
      ) : null}

      <div className="gaip-sl-card">
        <strong>Quản lý Bộ từ khóa theo dõi (Watchlists)</strong>

        <div className="gaip-sl-wl-form">
          <div className="gaip-sl-wl-form-row1">
            <input
              type="text"
              className="gaip-sl-input"
              placeholder="Tên Watchlist (VD: Phú Quốc & APEC)"
              value={wlName}
              onChange={(e) => setWlName(e.target.value)}
            />
            <input
              type="text"
              className="gaip-sl-input"
              placeholder="Từ khóa loại trừ (tùy chọn)"
              value={wlExcludes}
              onChange={(e) => setWlExcludes(e.target.value)}
            />
          </div>
          <div className="gaip-sl-wl-form-row2">
            <input
              type="text"
              className="gaip-sl-input"
              placeholder="Từ khóa theo dõi (phân cách dấu phẩy)"
              value={wlKeywords}
              onChange={(e) => setWlKeywords(e.target.value)}
            />
            <button
              type="button"
              className="gaip-sl-btn gaip-sl-btn-primary"
              disabled={busy !== null}
              onClick={() => void handleSaveWatchlist()}
            >
              {busy === 'save-wl' ? <SpinnerIcon /> : null}
              {editingId ? 'Cập nhật Watchlist' : '+ Thêm Watchlist'}
            </button>
            {editingId ? (
              <button type="button" className="gaip-sl-btn" onClick={resetForm}>
                Hủy sửa
              </button>
            ) : null}
          </div>
        </div>

        {awaiting && watchlists.length === 0 ? (
          <WatchlistSkeleton />
        ) : watchlists.length === 0 ? (
          <div className="gaip-sl-empty">Chưa có Watchlist nào được cấu hình.</div>
        ) : (
          <div className="gaip-sl-list">
            {watchlists.map((wl) => (
              <div key={wl.id} className="gaip-sl-item">
                <div className="gaip-sl-wl-row">
                  <div className="gaip-sl-wl-info">
                    <strong>{safeText(wl.name)}</strong>
                    <div className="gaip-sl-muted" style={{ fontSize: 12 }}>
                      {`Từ khóa: ${wl.keywords.join(', ')}`}
                    </div>
                    {wl.excludeKeywords.length > 0 ? (
                      <div className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
                        {`Loại trừ: ${wl.excludeKeywords.join(', ')}`}
                      </div>
                    ) : null}
                  </div>
                  <div className="gaip-sl-wl-actions">
                    <button
                      type="button"
                      className={`gaip-sl-btn gaip-sl-btn-sm${wl.enabled ? ' gaip-sl-btn-active' : ''}`}
                      disabled={busy !== null}
                      onClick={() => void handleToggleWatchlist(wl)}
                    >
                      <ChangeBadge value={wl.enabled}>
                        {wl.enabled ? 'Đang bật' : 'Đang tắt'}
                      </ChangeBadge>
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() => {
                        setEditingId(wl.id)
                        setWlName(wl.name)
                        setWlKeywords(wl.keywords.join(', '))
                        setWlExcludes(wl.excludeKeywords.join(', '))
                      }}
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                      disabled={busy !== null}
                      onClick={() => void handleDeleteWatchlist(wl.id)}
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="gaip-sl-card">
        <strong>Nguồn thu thập dữ liệu</strong>
        {awaiting && !loaded ? (
          <SourceGridSkeleton />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}>
            {ALL_SOURCES.map((src) => {
              const active = enabledSources.includes(src)
              return (
                <label
                  key={src}
                  className="gaip-sl-item"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                  }}
                >
                  <span>{SOURCE_LABEL[src]}</span>
                  <input
                    type="checkbox"
                    checked={active}
                    disabled={busy !== null}
                    onChange={() => void handleToggleSource(src)}
                  />
                </label>
              )
            })}
          </div>
        )}
      </div>

      <div className="gaip-sl-card">
        <strong>Catalog treg: tìm bài theo từ khóa</strong>
        <span className="gaip-sl-muted">Thông tin công khai để tham khảo; không cần tài khoản. Chưa thực hiện tìm bài hoặc thu phí.</span>
        {(['facebook', 'threads'] as const).map((platform) => (
          <section className="gaip-sl-list" key={platform} aria-label={`Catalog ${platform === 'facebook' ? 'Facebook' : 'Threads'}`}>
            <strong>{platform === 'facebook' ? 'Facebook' : 'Threads'}</strong>
            {catalogLoading[platform] ? <div>Đang tải catalog…</div> : null}
            {catalogErrors[platform] ? <div role="alert">Không thể tải catalog treg. <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={() => void loadCatalog(platform)}>Thử lại</button></div> : null}
            {catalog[platform]?.capability.endpoints.length === 0 ? <div>Chưa có nguồn tìm bài.</div> : null}
            {catalog[platform]?.capability.endpoints.map((endpoint) => (
              <div className="gaip-sl-item" key={endpoint.id}>
                <strong>{endpoint.name}</strong>
                <span>Nhà cung cấp: {endpoint.provider_display}</span>
                <span>Tác vụ: {catalog[platform]?.capability.description}</span>
                <span>Dữ liệu đầu vào: {Object.entries({ ...endpoint.input?.queryParams, ...endpoint.input?.body }).map(([name, field]) => `${name}${field.required ? ' (bắt buộc)' : ''}${field.note ? ` — ${field.note}` : ''}`).join('; ') || 'Chưa có thông tin'}</span>
              </div>
            ))}
          </section>
        ))}
      </div>

      <div className="gaip-sl-card">
        <strong>Cảnh báo Webhook &amp; Khóa API</strong>
        <span className="gaip-sl-muted" style={{ fontSize: 12 }}>
          Điền <code>CRISIS_WEBHOOK_URL</code> (Slack / Teams / Zalo) để nút “Gửi cảnh báo Webhook” ở khung Xem nhanh đẩy cảnh báo Cấp 1–3 ra nhóm Marcom; để trống thì cảnh báo chỉ được ghi nhận trong GenAI Platform. Các khóa nguồn tin (Apify, SMCC, SocialHeat) cấu hình cùng chỗ.
        </span>
        <ConfigEditorView ctx={ctx} compact />
      </div>

      <div className="gaip-sl-card">
        <strong>Sao lưu &amp; Khôi phục dữ liệu (JSON)</strong>
        <span className="gaip-sl-muted" style={{ fontSize: 12 }}>
          Xuất toàn bộ Watchlist, nhãn kiểm duyệt, bài viết và Báo cáo đã lưu ra tệp JSON để di chuyển giữa Cloud Run và máy cục bộ.
        </span>
        <div className="gaip-sl-actions-row">
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm"
            disabled={busy !== null}
            onClick={() => void handleExportBackup()}
          >
            {busy === 'export-backup' ? <SpinnerIcon /> : null}
            {busy === 'export-backup' ? 'Đang xuất...' : 'Xuất bản sao lưu JSON'}
          </button>
          <label className="gaip-sl-btn gaip-sl-btn-sm" style={{ cursor: 'pointer' }}>
            {busy === 'import-backup' ? <SpinnerIcon /> : null}
            {busy === 'import-backup' ? 'Đang nhập...' : 'Nhập bản sao lưu JSON'}
            <input
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              disabled={busy !== null}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null
                void handleImportFile(file)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </div>
    </div>
  )
}
