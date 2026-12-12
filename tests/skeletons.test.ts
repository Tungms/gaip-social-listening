import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ReportTab, SocialListeningDashboard, SourcesTab } from '../src/client/index.tsx'

/**
 * Drives the built tab components with a minimal hook runtime and a fetch that
 * stays pending until the test answers it, so in-flight states can be observed.
 */

interface El {
  type: unknown
  props: Record<string, unknown>
}

interface Request {
  url: string
  body: Record<string, unknown>
  signal?: AbortSignal
  reply: (data: unknown) => Promise<void>
}

const tick = () => new Promise((r) => setTimeout(r, 0))

function mount(name: string, props: Record<string, unknown> = {}) {
  type Slot = { value?: unknown; deps?: unknown[]; cleanup?: unknown }
  let slots: Slot[] = []
  const childSlots = new Map<string, Slot[]>()
  let cursor = 0
  let dirty = false
  let effects: (() => void)[] = []
  const changed = (a: unknown[] | undefined, b: unknown[] | undefined) =>
    !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))
  const slot = () => (slots[cursor] ??= {}) as (typeof slots)[number]
  const memo = (fn: () => unknown, deps?: unknown[]) => {
    const s = slot()
    cursor++
    if (changed(s.deps, deps)) {
      s.value = fn()
      s.deps = deps
    }
    return s.value
  }
  const hooks = {
    useState(init: unknown) {
      const s = slot()
      cursor++
      if (!('value' in s)) s.value = typeof init === 'function' ? (init as () => unknown)() : init
      const set = (next: unknown) => {
        const value = typeof next === 'function' ? (next as (p: unknown) => unknown)(s.value) : next
        if (!Object.is(value, s.value)) dirty = true
        s.value = value
      }
      return [s.value, set]
    },
    useRef: (init: unknown) => memo(() => ({ current: init }), []),
    useMemo: memo,
    useCallback: (fn: unknown, deps: unknown[]) => memo(() => fn, deps),
    useEffect(fn: () => unknown, deps?: unknown[]) {
      const s = slot()
      cursor++
      if (!changed(s.deps, deps)) return
      s.deps = deps
      effects.push(() => {
        if (typeof s.cleanup === 'function') s.cleanup()
        s.cleanup = fn()
      })
    },
    useLayoutEffect: (fn: () => unknown, deps?: unknown[]) => hooks.useEffect(fn, deps),
    createElement: (type: unknown, p: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: { ...p, children },
    }),
  }
  const jsx = (type: unknown, p: Record<string, unknown>) => ({ type, props: p })

  const requests: Request[] = []
  const fetch = (url: string, init: { body?: string; signal?: AbortSignal }) =>
    new Promise((done, fail) => {
      init.signal?.addEventListener('abort', () => {
        fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      })
      requests.push({
        url,
        body: init.body ? JSON.parse(init.body) : {},
        signal: init.signal,
        reply: async (data) => {
          done({ ok: true, status: 200, json: async () => ({ ok: true, data }) })
          await tick()
        },
      })
    })

  let load: ((req: (id: string) => unknown) => Record<string, unknown>) | undefined
  vm.runInNewContext(readFileSync(resolve(import.meta.dirname, '../lib/client.js'), 'utf8'), {
    URL,
    URLSearchParams,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
    fetch,
    window: {
      __ModuleLoader__: {
        load(entry: { factory: typeof load }) {
          load = entry.factory
        },
      },
    },
  })
  const bundle = load!((id) => (id === 'react' ? hooks : { jsx, jsxs: jsx, Fragment: 'fragment' }))
  const Component = bundle[name] as (p: Record<string, unknown>) => unknown

  let tree: unknown
  const render = () => {
    for (let pass = 0; pass < 10; pass++) {
      cursor = 0
      dirty = false
      effects = []
      tree = Component(props)
      for (const run of effects) run()
      if (!dirty) break
    }
  }
  /** Function components other than skeletons are rendered inline with their own hook slots. */
  const walk = (node: unknown, out: El[], path = 'r'): El[] => {
    if (Array.isArray(node)) node.forEach((child, i) => walk(child, out, `${path}.${i}`))
    else if (node && typeof node === 'object') {
      const el = node as El
      out.push(el)
      if (typeof el.type === 'function' && !el.type.name.endsWith('Skeleton')) {
        const saved = { slots, cursor }
        slots = childSlots.get(path) ?? []
        childSlots.set(path, slots)
        cursor = 0
        const rendered = (el.type as (p: unknown) => unknown)(el.props)
        slots = saved.slots
        cursor = saved.cursor
        walk(rendered, out, `${path}.c`)
      } else walk(el.props?.children, out, `${path}.k`)
    }
    return out
  }
  const all = () => walk(tree, [])
  const textOf = (node: unknown): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    return node && typeof node === 'object' ? textOf((node as El).props?.children) : ''
  }

  render()
  return {
    requests,
    render,
    text: () => (render(), textOf(tree)),
    skeletons: () => {
      render()
      return all()
        .map((el) => (typeof el.type === 'function' ? el.type.name : ''))
        .filter((n) => n.endsWith('Skeleton'))
    },
    has: (attr: string) => (render(), all().some((el) => el.props?.[attr] !== undefined)),
    click: (label: string) => {
      render()
      const button = all().find((el) => el.type === 'button' && textOf(el) === label)
      if (!button) throw new Error(`No button "${label}"`)
      ;(button.props.onClick as () => void)()
      render()
    },
    /** Click the list row that shows `title`. */
    select: (title: string) => {
      render()
      const row = all().find((el) => el.props?.['data-selected'] !== undefined && textOf(el).includes(title))
      ;(row!.props.onClick as () => void)()
      render()
    },
    /** Answer the newest request whose URL starts with `path`. */
    reply: async (path: string, data: unknown) => {
      const found = [...requests].reverse().find((r) => r.url.startsWith(`api/social-listening/${path}`))
      if (!found) throw new Error(`No request for ${path}`)
      await found.reply(data)
      render()
    },
  }
}

const REPORT = {
  dateFrom: '2026-12-03',
  dateTo: '2026-12-09',
  channelType: 'press',
  totals: { totalArticles: 0, metricSources: [] },
  byDate: [],
  topClusters: [],
}

describe('loading placeholders', () => {
  it('ReportTab shows a report skeleton on first load and on every range change', async () => {
    const tab = mount('ReportTab')
    expect(tab.skeletons()).toEqual(['ReportSkeleton'])
    await tab.reply('report', REPORT)
    expect(tab.skeletons()).toEqual([])
    expect(tab.text()).toContain('Chưa có bài viết đúng chủ đề')

    tab.click('30 ngày')
    expect(tab.skeletons()).toEqual(['ReportSkeleton'])
    expect(tab.text()).not.toContain('Chưa có bài viết đúng chủ đề')

    // A second change supersedes the first request: still loading, and no "cancelled" error.
    tab.click('3 ngày')
    await tick()
    expect(tab.requests.at(-2)!.signal!.aborted).toBe(true)
    expect(tab.skeletons()).toEqual(['ReportSkeleton'])
    expect(tab.text()).not.toContain('Yêu cầu đã bị hủy')

    await tab.reply('report', REPORT)
    expect(tab.skeletons()).toEqual([])

    tab.click('Tổng hợp & Lưu báo cáo')
    expect(tab.skeletons()).toEqual(['DraftSkeleton'])
    await tab.reply('report', REPORT)
    expect(tab.skeletons()).toEqual([])
  })

  it('SourcesTab shows watchlist and source skeletons until the configuration arrives', async () => {
    const tab = mount('SourcesTab')
    expect(tab.skeletons()).toEqual(['WatchlistSkeleton', 'SourceGridSkeleton'])
    expect(tab.text()).not.toContain('Chưa có Watchlist nào')
    await tab.reply('watchlists', { watchlists: [] })
    expect(tab.skeletons()).toEqual([])
    expect(tab.text()).toContain('Chưa có Watchlist nào')
  })

  it('OverviewTab shows a feed skeleton, not "no matches", while an empty feed reloads', async () => {
    const tab = mount('OverviewTab')
    await tab.reply('overview', { mentions: [], clusters: [], dailySeries: [], kpis: {}, storageStatus: { mode: 'local' } })
    expect(tab.text()).toContain('Chưa có bài viết nào khớp')
    tab.click('Làm mới')
    expect(tab.skeletons()).toContain('ListSkeleton')
    expect(tab.text()).not.toContain('Chưa có bài viết nào khớp')
  })

  it('server-renders each tab with shimmer placeholders and does not report API keys early', () => {
    const h = React.createElement
    const credentials = { describe: async () => ({ ok: true, value: {} }) }
    const sources = renderToStaticMarkup(h(SourcesTab, { ctx: { remote: { credentials } } as never }))
    for (const kind of ['watchlists', 'sources', 'badge']) {
      expect(sources).toContain(`data-gaip-skeleton="${kind}"`)
    }
    expect(sources).not.toContain('Chưa cấu hình')
    expect(renderToStaticMarkup(h(ReportTab))).toContain('data-gaip-skeleton="report"')
    expect(renderToStaticMarkup(h(SocialListeningDashboard, { initialTab: 'report' }))).toContain(
      'data-gaip-skeleton="report"',
    )
  })
})
