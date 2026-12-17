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
  return <section className="gaip-sl-card" aria-label="Catalog treg">
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}><div><h2>Catalog treg</h2><span className="gaip-sl-muted">Dữ liệu công khai chỉ để tham khảo. Xem catalog không cần tài khoản và không phát sinh phí.</span></div><button type="button" className="gaip-sl-btn" onClick={onClose}>Đóng</button></div>
    {selected ? <><button type="button" className="gaip-sl-btn" onClick={() => setSelected(null)}>← Tất cả nền tảng</button><h3>{selected.label}</h3><p>{selected.summary}</p>
      {detailError ? <div role="alert">Không thể tải chi tiết. <button type="button" className="gaip-sl-btn" onClick={() => setDetailAttempt((v) => v + 1)}>Thử lại</button></div> : !detail ? <p>Đang tải chi tiết…</p> : <div className="gaip-sl-list">
        {detail.capabilities.map((capability) => <section key={capability.id}><h4>{capability.description}</h4><div className="gaip-sl-list">{capability.endpoints.map((endpoint) => <Endpoint key={endpoint.id} endpoint={endpoint} />)}</div></section>)}
        {detail.extended.length ? <section><h4>Endpoint khác</h4><div className="gaip-sl-list">{detail.extended.map((endpoint) => <Endpoint key={endpoint.id} endpoint={endpoint} />)}</div></section> : null}
        {!detail.capabilities.length && !detail.extended.length ? <p>Chưa có thông tin endpoint.</p> : null}
      </div>}</> : <>
      <label>Tìm nền tảng hoặc nhà cung cấp<input className="gaip-sl-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ví dụ: TikTok" /></label>
      <label>Nhóm <select className="gaip-sl-input" value={group} onChange={(event) => setGroup(event.target.value)}><option value="all">Tất cả nhóm</option>{groups.map((name) => <option value={name} key={name}>{name === 'Social' ? 'Mạng xã hội' : name}</option>)}</select></label>
      {error ? <div role="alert">Không thể tải catalog treg. <button type="button" className="gaip-sl-btn" onClick={() => setAttempt((v) => v + 1)}>Thử lại</button></div> : !platforms ? <p>Đang tải catalog…</p> : <><p>{filtered.length} nền tảng</p><div className="gaip-sl-list">{filtered.map((platform) => <button type="button" className="gaip-sl-item" style={{ textAlign: 'left', cursor: 'pointer' }} key={platform.slug} onClick={() => setSelected(platform)}><strong>{platform.label}</strong><span>{platform.summary}</span><span>{platform.endpoints} endpoint · {platform.capabilities} năng lực · {platform.providers.length} nhà cung cấp</span><span>Từ {priceLabel(platform.price_from)}</span></button>)}</div>{!filtered.length ? <p>Không tìm thấy nền tảng phù hợp.</p> : null}</>}
    </>}
  </section>
}
