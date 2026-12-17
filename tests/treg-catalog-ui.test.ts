// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SocialListeningDashboard } from '../src/client/index.tsx'

it('opens catalog through the sources tab and retries a failed platform', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let threadsAttempts = 0
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const target = String(url)
    if (target.includes('treg-catalog')) {
      const platform = target.includes('facebook') ? 'facebook' : 'threads'
      if (platform === 'threads' && ++threadsAttempts === 1) return Response.json({ ok: false, error: { message: 'unavailable' } }, { status: 502 })
      return Response.json({ ok: true, data: { platform, capability: { description: 'Search posts', endpoints: [{ id: platform, name: 'Keyword search', provider_display: 'Example provider', input: { queryParams: { keyword: { required: true } } } }] } } })
    }
    if (target.includes('overview')) return Response.json({ ok: false, error: { message: 'Unavailable' } }, { status: 503 })
    return Response.json({ ok: true, data: { watchlists: [], enabledSources: [] } })
  })
  vi.stubGlobal('fetch', fetchMock)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(React.createElement(SocialListeningDashboard)))
    const tab = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Từ khóa, Nguồn'))!
    await act(async () => tab.click())
    expect(container.textContent).toContain('Example provider')
    expect(container.textContent).toContain('keyword (bắt buộc)')
    const threads = container.querySelector('[aria-label="Catalog Threads"]')!
    expect(threads.textContent).toContain('Không thể tải')
    await act(async () => threads.querySelector('button')!.click())
    expect(threads.textContent).toContain('Example provider')
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('treg-catalog'))).toHaveLength(3)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
