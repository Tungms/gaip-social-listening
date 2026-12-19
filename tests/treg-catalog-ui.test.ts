// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SocialListeningDashboard } from '../src/client/index.tsx'

it('opens the catalog, filters platforms, loads details and retries errors', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let attempts = 0
  const fetchMock = vi.fn<typeof fetch>(async (url, options) => {
    const target = String(url)
    if (target.includes('platform=tiktok')) {
      if (++attempts === 1) return Response.json({ ok: false, error: { message: 'unavailable' } }, { status: 502 })
      return Response.json({ ok: true, data: { platform: { slug: 'tiktok', label: 'TikTok', category: 'Social' }, capabilities: [{ id: 'search', description: 'Search posts', endpoints: [{ id: 'one', name: 'Keyword search', provider_display: 'Example provider', cost: { value: 0.01, currency: 'USD', unit: 'call' }, input: { queryParams: { keyword: { required: true } } } }] }], extended: [] } })
    }
    if (target.includes('treg-catalog')) return Response.json({ ok: true, data: { platforms: [{ slug: 'douyin', label: 'Douyin', category: 'Social', endpoints: 1, capabilities: 1, providers: [] }, { slug: 'tiktok', label: 'TikTok', category: 'Social', endpoints: 1, capabilities: 1, providers: ['example'] }, { slug: 'web', label: 'Web search', category: 'SEO', endpoints: 1, capabilities: 1, providers: [] }, { slug: 'unknown-platform', label: 'Unknown platform', category: 'SEO', endpoints: 1, capabilities: 1, providers: [] }, { slug: 'constructor', label: 'Constructor platform', category: 'SEO', endpoints: 1, capabilities: 1, providers: [] }] } })
    if (target.includes('watchlists')) {
      const enabledSources = options?.method === 'POST' ? JSON.parse(String(options.body)).enabledSources : ['rss_news', 'apify']
      return Response.json({ ok: true, data: { watchlists: [], enabledSources } })
    }
    return Response.json({ ok: false, error: { message: 'Unavailable' } }, { status: 503 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const button = (name: string) => Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.includes(name))!
  try {
    await act(async () => root.render(React.createElement(SocialListeningDashboard)))
    expect(container.querySelector('.gaip-sl-tabs')?.textContent).not.toContain('Catalog treg')
    await act(async () => button('Từ khóa & cảnh báo').click())
    expect(container.querySelector('.gaip-sl-tabs [aria-current="page"]')?.textContent).toContain('Từ khóa & cảnh báo')
    const sourceOptions = container.querySelectorAll('.gaip-sl-item input[type="checkbox"]')
    expect(sourceOptions).toHaveLength(4)
    await act(async () => (sourceOptions[1] as HTMLInputElement).click())
    expect(fetchMock).toHaveBeenCalledWith('api/social-listening/watchlists', expect.objectContaining({ method: 'POST', body: JSON.stringify({ action: 'toggle_source', enabledSources: ['rss_news'] }) }))
    expect((sourceOptions[1] as HTMLInputElement).checked).toBe(false)
    await act(async () => button('Xem catalog treg').click())
    expect(container.querySelector('.gaip-sl-tabs [aria-current="page"]')?.textContent).toContain('Từ khóa & cảnh báo')
    expect(container.querySelector('.gaip-tab-panel')?.hasAttribute('hidden')).toBe(true)
    expect(container.textContent).toContain('TikTok')
    await act(async () => container.querySelector<HTMLButtonElement>('.gaip-sl-catalog-back')!.click())
    expect(container.querySelector('.gaip-sl-catalog')).toBeNull()
    expect(container.querySelector('.gaip-tab-panel')?.hasAttribute('hidden')).toBe(false)
    expect((sourceOptions[1] as HTMLInputElement).checked).toBe(false)
    await act(async () => (sourceOptions[1] as HTMLInputElement).click())
    expect((sourceOptions[1] as HTMLInputElement).checked).toBe(true)
    await act(async () => button('Xem catalog treg').click())
    expect(button('TikTok').querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)
    const douyin = button('Douyin')
    expect(douyin.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)
    await act(async () => douyin.querySelector('img')!.dispatchEvent(new Event('error')))
    expect(douyin.querySelector('svg circle')).not.toBeNull()
    expect(container.textContent).not.toContain('Web search')
    await act(async () => button('Tất cả').click())
    expect(container.textContent).toContain('Web search')
    expect(button('Web search').querySelector('img')).not.toBeNull()
    expect(button('Unknown platform').querySelector('svg circle')).not.toBeNull()
    expect(button('Constructor platform').querySelector('svg circle')).not.toBeNull()
    const input = container.querySelector('.gaip-sl-catalog-search input')!
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(input, 'web'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(container.querySelector('.gaip-sl-catalog')?.textContent).not.toContain('TikTok')
    expect(container.textContent).toContain('Web search')
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(input, 'tiktok'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => button('TikTok').click())
    expect(container.textContent).toContain('Không thể tải chi tiết')
    await act(async () => button('Thử lại').click())
    expect(container.textContent).toContain('Example provider')
    expect(container.textContent).toContain('keyword (bắt buộc)')
    expect(container.textContent).toContain('0.01 USD')
    await act(async () => button('← Tất cả nền tảng').click())
    expect(container.textContent).toContain('TikTok')
    await act(async () => container.querySelector<HTMLButtonElement>('.gaip-sl-catalog-back')!.click())
    expect(container.querySelector('.gaip-sl-catalog')).toBeNull()
  } finally {
    await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals()
  }
})
