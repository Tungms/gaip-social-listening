import { platformLogos } from './platformLogos.ts'
import type React from 'react'
import { useEffect, useState } from 'react'
import { fetchTregDetail, fetchTregPlatforms, type TregDetail, type TregEndpoint, type TregPlatform, type TregPrice } from '../api.ts'

function priceLabel(price?: TregPrice | null): string {
  if (!price || price.value == null) return 'Chưa có thông tin giá'
  return `${price.value} ${price.currency ?? ''}${price.per && price.per !== 1 ? ` / ${price.per}` : ' /'} ${price.unit ?? price.type ?? ''}`
}

function Endpoint({ endpoint }: { endpoint: TregEndpoint }): React.ReactElement {
  return <div className="gaip-sl-item"><strong>{endpoint.name}</strong><span>{endpoint.summary}</span><span>Nhà cung cấp: {endpoint.provider_display}</span><span>Giá: {priceLabel(endpoint.cost)}</span><span>Dữ liệu đầu vào: {Object.entries({ ...endpoint.input?.queryParams, ...endpoint.input?.body }).map(([name, field]) => `${name}${field.required ? " (bắt buộc)" : ""}${field.note ? ` — ${field.note}` : ""}`).join("; ") || "Chưa có thông tin"}</span></div>
}

function PlatformLogo({ slug }: { slug: string }): React.ReactElement {
  const [failed, setFailed] = useState(false)
  const src = Object.hasOwn(platformLogos, slug) ? platformLogos[slug] : undefined
  if (src && !failed) return <img className="gaip-sl-catalog-logo" src={src} alt="" onError={() => setFailed(true)} />
  return <svg className="gaip-sl-catalog-logo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M3 12h18M12 3c-4 4-4 14 0 18M12 3c4 4 4 14 0 18" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
}

export function TregCatalog({ onClose }: { onClose: () => void }): React.ReactElement {
  const [platforms, setPlatforms] = useState<TregPlatform[] | null>(null)
  const [group, setGroup] = useState('Social')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<TregPlatform | null>(null)
  const [detail, setDetail] = useState<TregDetail | null>(null)
  const [error, setError] = useState(false)
  const [detailError, setDetailError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [detailAttempt, setDetailAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    fetchTregPlatforms(controller.signal).then((data) => setPlatforms(data.platforms)).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [attempt])
  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    setDetail(null); setDetailError(false)
    fetchTregDetail(selected.slug, controller.signal).then((data) => { if (!controller.signal.aborted) setDetail(data) }).catch(() => { if (!controller.signal.aborted) setDetailError(true) })
    return () => controller.abort()
  }, [selected, detailAttempt])
  const groups = [...new Set(platforms?.map((p) => p.category) ?? [])]
  const filtered = platforms?.filter((p) => (group === 'all' || p.category === group) && `${p.label} ${p.summary ?? ''} ${p.providers.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const groupLabel = (name: string) => name === 'Social' ? 'Mạng xã hội' : name
  return <section className="gaip-sl-catalog" aria-label="Catalog treg">
    <nav aria-label="Đường dẫn"><button type="button" className="gaip-sl-catalog-back" onClick={onClose}>Từ khóa &amp; cảnh báo</button> / <span>Catalog treg</span></nav>
    <h2>Catalog treg</h2><p className="gaip-sl-muted">Danh mục nền tảng và API công khai. Xem catalog không cần tài khoản và không phát sinh phí.</p>
    {selected ? <><button type="button" className="gaip-sl-btn" onClick={() => setSelected(null)}>← Tất cả nền tảng</button><h3>{selected.label}</h3><p>{selected.summary}</p>
      {detailError ? <div role="alert">Không thể tải chi tiết. <button type="button" className="gaip-sl-btn" onClick={() => setDetailAttempt((v) => v + 1)}>Thử lại</button></div> : !detail ? <p>Đang tải chi tiết…</p> : <div className="gaip-sl-list">
        {detail.capabilities.map((capability) => <section key={capability.id}><h4>{capability.description}</h4><div className="gaip-sl-list">{capability.endpoints.map((endpoint) => <Endpoint key={endpoint.id} endpoint={endpoint} />)}</div></section>)}
        {detail.extended.length ? <section><h4>Endpoint khác</h4><div className="gaip-sl-list">{detail.extended.map((endpoint) => <Endpoint key={endpoint.id} endpoint={endpoint} />)}</div></section> : null}
        {!detail.capabilities.length && !detail.extended.length ? <p>Chưa có thông tin endpoint.</p> : null}
      </div>}</> : <>
      <label className="gaip-sl-catalog-search"><span className="gaip-sl-catalog-sr">Tìm nền tảng hoặc nhà cung cấp</span><input className="gaip-sl-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm nền tảng hoặc nhà cung cấp" /></label>
      <div className="gaip-sl-catalog-layout">
        <nav className="gaip-sl-catalog-groups" aria-label="Nhóm catalog">
          {['all', ...groups].map((name) => <button type="button" key={name} className="gaip-sl-catalog-group" aria-pressed={group === name} onClick={() => setGroup(name)}>{name === 'all' ? 'Tất cả' : groupLabel(name)}</button>)}
        </nav>
        <div className="gaip-sl-catalog-results"><h3>{group === 'all' ? 'Tất cả' : groupLabel(group)}</h3>
          {error ? <div role="alert">Không thể tải catalog treg. <button type="button" className="gaip-sl-btn" onClick={() => setAttempt((v) => v + 1)}>Thử lại</button></div> : !platforms ? <p>Đang tải catalog…</p> : <><div className="gaip-sl-catalog-rows">{filtered.map((platform) => <button type="button" className="gaip-sl-catalog-row" key={platform.slug} onClick={() => setSelected(platform)}><PlatformLogo slug={platform.slug} /><span className="gaip-sl-catalog-row-text"><strong>{platform.label}</strong><span className="gaip-sl-muted">{platform.summary}</span></span><span className="gaip-sl-catalog-count">{platform.endpoints} endpoint</span><span aria-hidden="true">›</span></button>)}</div>{!filtered.length ? <p>Không tìm thấy nền tảng phù hợp.</p> : null}</>}
        </div>
      </div>
    </>}
  </section>
}
