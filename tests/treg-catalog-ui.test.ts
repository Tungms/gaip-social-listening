// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SocialListeningDashboard } from '../src/client/index.tsx'

it('opens the catalog, filters platforms, loads details and retries errors', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let attempts = 0
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const target = String(url)
    if (target.includes('platform=tiktok')) {
      if (++attempts === 1) return Response.json({ ok: false, error: { message: 'unavailable' } }, { status: 502 })
      return Response.json({ ok: true, data: { platform: { slug: 'tiktok', label: 'TikTok', category: 'Social' }, capabilities: [{ id: 'search', description: 'Search posts', endpoints: [{ id: 'one', name: 'Keyword search', provider_display: 'Example provider', cost: { value: 0.01, currency: 'USD', unit: 'call' }, input: { queryParams: { keyword: { required: true } } } }] }], extended: [] } })
    }
    if (target.includes('treg-catalog')) return Response.json({ ok: true, data: { platforms: [{ slug: 'tiktok', label: 'TikTok', category: 'Social', endpoints: 1, capabilities: 1, providers: ['example'] }, { slug: 'web', label: 'Web search', category: 'SEO', endpoints: 1, capabilities: 1, providers: [] }] } })
    return Response.json({ ok: false, error: { message: 'Unavailable' } }, { status: 503 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const button = (name: string) => Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.includes(name))!
  try {
    await act(async () => root.render(React.createElement(SocialListeningDashboard)))
    await act(async () => button('Catalog treg').click())
    expect(container.textContent).toContain('TikTok')
    expect(container.textContent).not.toContain('Web search')
    const select = container.querySelector('select')!
    await act(async () => { select.value = 'all'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(container.textContent).toContain('Web search')
    const input = container.querySelector('input')!
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(input, 'web'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(container.textContent).not.toContain('TikTok')
    expect(container.textContent).toContain('Web search')
    await act(async () => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; setter.call(input, 'tiktok'); input.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => button('TikTok').click())
    expect(container.textContent).toContain('Không thể tải chi tiết')
    await act(async () => button('Thử lại').click())
    expect(container.textContent).toContain('Example provider')
    expect(container.textContent).toContain('keyword (bắt buộc)')
    expect(container.textContent).toContain('0.01 USD')
  } finally {
    await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals()
  }
})
