import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

interface VNode {
  type: unknown
  props: Record<string, unknown> | null
  children: unknown[]
}

interface RegisteredSlot {
  name: string
  key: string
  component: (props: Record<string, unknown>) => unknown
}

function collectNodes(node: unknown, predicate: (v: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (!node) return out
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, predicate, out)
    return out
  }
  if (typeof node === 'object' && 'type' in node && 'children' in node) {
    const vnode = node as VNode
    if (predicate(vnode)) out.push(vnode)
    collectNodes(vnode.children, predicate, out)
  }
  return out
}

function flattenText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join('')
  if (typeof node === 'object' && 'children' in node) {
    return flattenText((node as VNode).children)
  }
  return ''
}

function loadClientPlugin(mockReact: Record<string, unknown>) {
  const clientSource = readFileSync(resolve(import.meta.dirname, '../client.js'), 'utf8')
  let loadedModule: {
    id: string
    factory: (req: (id: string) => unknown) => {
      inject: string[]
      apply: (ctx: unknown) => void
    }
  } | null = null

  const sandbox = {
    URL,
    window: {
      __ModuleLoader__: {
        load(entry: typeof loadedModule) {
          loadedModule = entry
        },
      },
    },
  }

  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })
  expect(loadedModule).not.toBeNull()
  expect(loadedModule!.id).toBe('@sungroup/gaip-social-listening')

  const plugin = loadedModule!.factory((id: string) => {
    if (id === 'react') return mockReact
    throw new Error(`Unexpected require(${id})`)
  })
  return plugin
}

function makeMockSlotsAndApply(
  plugin: { apply: (ctx: unknown) => void },
  credentials: {
    describe: (refs: string[]) => Promise<unknown>
    set: (ref: string, value: string) => Promise<unknown>
    unset: (ref: string) => Promise<unknown>
  },
) {
  const registered: RegisteredSlot[] = []
  const mockCtx = {
    slots: {
      inject(_slotName: string, fn: () => unknown) {
        const res = fn()
        if (res && typeof (res as Iterator<unknown>).next === 'function') {
          for (const _ of res as Iterable<unknown>) {
            // consume generator
          }
        }
      },
      register(meta: { name: string; key: string }, component: RegisteredSlot['component']) {
        registered.push({ name: meta.name, key: meta.key, component })
        return () => {}
      },
    },
    remote: {
      credentials,
      $on: () => () => {},
    },
  }
  plugin.apply(mockCtx)
  return registered
}

describe('client.js smoke & regression tests', () => {
  it('registers plugins.bundle.config and both tool.call.toolview slots with non-null status/fallback cards and remote.credentials inject', () => {
    const mockReact = {
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode => ({
        type,
        props,
        children,
      }),
      useState: (init: unknown) => [init, () => {}],
      useEffect: () => {},
      useCallback: (fn: unknown) => fn,
    }

    const plugin = loadClientPlugin(mockReact)

    expect(plugin.inject).toContain('slots')
    expect(plugin.inject).toContain('remote')
    expect(plugin.inject).toContain('remote.credentials')

    const registered = makeMockSlotsAndApply(plugin, {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true, value: undefined }),
      unset: async () => ({ ok: true, value: undefined }),
    })

    expect(registered).toHaveLength(3)
    const configSlot = registered.find(r => r.name === 'plugins.bundle.config' && r.key === '@sungroup/gaip-social-listening')
    const querySlot = registered.find(r => r.name === 'tool.call.toolview' && r.key === 'listening_query_mentions')
    const reportSlot = registered.find(r => r.name === 'tool.call.toolview' && r.key === 'listening_daily_press_report')

    expect(configSlot).toBeDefined()
    expect(querySlot).toBeDefined()
    expect(reportSlot).toBeDefined()

    // Non-null status/fallback cards for preparing / start / isError / missing meta
    const qStart = querySlot!.component({ phase: 'start', block: {} })
    const qPreparing = querySlot!.component({ phase: 'preparing', block: {} })
    const qError = querySlot!.component({ phase: 'result', block: { isError: true, content: 'Lỗi SQL' } })
    const qNoMeta = querySlot!.component({ phase: 'result', block: {} })
    expect(qStart).not.toBeNull()
    expect(qPreparing).not.toBeNull()
    expect(qError).not.toBeNull()
    expect(flattenText(qError)).toContain('Lỗi SQL')
    expect(qNoMeta).not.toBeNull()

    const rPreparing = reportSlot!.component({ phase: 'preparing', block: {} })
    const rStart = reportSlot!.component({ phase: 'start', block: {} })
    const rError = reportSlot!.component({ phase: 'result', block: { isError: true, content: 'Lỗi báo cáo' } })
    const rNullMeta = reportSlot!.component({ phase: 'result', block: { meta: null } })
    expect(rPreparing).not.toBeNull()
    expect(rStart).not.toBeNull()
    expect(rError).not.toBeNull()
    expect(flattenText(rError)).toContain('Lỗi báo cáo')
    expect(rNullMeta).not.toBeNull()

    // Valid result renders element tree
    const renderedQuery = querySlot!.component({
      phase: 'result',
      block: {
        meta: {
          kind: 'query_mentions',
          stats: { totalMatched: 1, positive: 0, neutral: 0, negative: 1, pending: 0, maxCrisisLevel: 2 },
          items: [
            {
              id: 'm1',
              title: 'Bài test Phú Quốc',
              publisher: 'VnExpress',
              publisherTier: 1,
              publishedDate: '2026-12-09',
              url: 'https://vnexpress.net/test',
              sentiment: 'negative',
              crisisLevel: 2,
              summary: 'Tóm tắt test.',
            },
          ],
        },
      },
    })
    expect(renderedQuery).not.toBeNull()

    const renderedReport = reportSlot!.component({
      phase: 'result',
      block: {
        meta: {
          kind: 'daily_press_report',
          dateFrom: '2026-12-08',
          dateTo: '2026-12-09',
          totals: { totalArticles: 1, positive: 1, neutral: 0, negative: 0, tier1Count: 1, tier2Count: 0, tier3Count: 0, metricSources: ['unavailable'] },
          byDate: [
            { publishedDate: '2026-12-09', totalArticles: 1, positive: 1, neutral: 0, negative: 0, readCountTotal: null, engagementTotal: 0, tier1Count: 1, tier2Count: 0, tier3Count: 0 },
          ],
          topClusters: [],
        },
      },
    })
    expect(renderedReport).not.toBeNull()
  })

  it('handles RemoteResult { ok: true, value } and { ok: false, error } for describe/set/unset', async () => {
    const states: unknown[] = []
    let hookCursor = 0
    let effectFn: (() => void) | null = null

    const mockReact = {
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode => ({
        type,
        props,
        children,
      }),
      useState: (init: unknown) => {
        const idx = hookCursor++
        if (idx >= states.length) states.push(init)
        const setter = (next: unknown) => {
          states[idx] = typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[idx]) : next
        }
        return [states[idx], setter]
      },
      useEffect: (fn: () => void) => {
        effectFn = fn
      },
      useCallback: (fn: unknown) => fn,
    }

    let failSet = false
    let failUnset = false
    let configuredState = true

    const plugin = loadClientPlugin(mockReact)
    const registered = makeMockSlotsAndApply(plugin, {
      describe: async () => ({
        ok: true,
        value: {
          APIFY_API_TOKEN: configuredState
            ? { configured: true, writable: true, masked: 'apify_***99', source: 'keychain' }
            : { configured: false, writable: true },
        },
      }),
      set: async () => {
        if (failSet) return { ok: false, error: { message: 'Keychain bị khóa' } }
        configuredState = true
        return { ok: true, value: undefined }
      },
      unset: async () => {
        if (failUnset) return { ok: false, error: { message: 'Không thể xóa khóa' } }
        configuredState = false
        return { ok: true, value: undefined }
      },
    })

    const configSlot = registered.find(r => r.name === 'plugins.bundle.config')!

    const renderEditor = (): VNode => {
      hookCursor = 0
      const pageNode = configSlot.component({ view: 'page' }) as VNode
      // ConfigPage returns h(ConfigEditorView, props)
      const EditorFn = pageNode.type as (p: Record<string, unknown>) => VNode
      return EditorFn(pageNode.props ?? {})
    }

    // Initial render + run useEffect -> describe() succeeds with { ok: true, value }
    renderEditor()
    expect(effectFn).not.toBeNull()
    effectFn!()
    await new Promise(r => setTimeout(r, 10))

    const treeAfterDescribe = renderEditor()
    const fullText = flattenText(treeAfterDescribe)
    expect(fullText).toContain('Đã cấu hình · keychain')
    expect(fullText).toContain('Xóa')
    const inputs = collectNodes(treeAfterDescribe, n => n.type === 'input')
    expect(inputs[0]?.props?.placeholder).toBe('Hiện tại: apify_***99')

    // Type draft into APIFY_API_TOKEN input, then fail set() -> red error & draft preserved
    const onChange = inputs[0]?.props?.onChange as (e: { target: { value: string } }) => void
    onChange({ target: { value: 'apify_secret_draft' } })
    failSet = true

    const treeWithDraft = renderEditor()
    const saveButtons = collectNodes(treeWithDraft, n => n.type === 'button' && flattenText(n) === 'Lưu')
    expect(saveButtons.length).toBeGreaterThan(0)
    ;(saveButtons[0]!.props!.onClick as () => void)()
    await new Promise(r => setTimeout(r, 10))

    const treeAfterFailSet = renderEditor()
    expect(flattenText(treeAfterFailSet)).toContain('Lưu thất bại (APIFY_API_TOKEN): Keychain bị khóa')
    const inputsAfterFail = collectNodes(treeAfterFailSet, n => n.type === 'input')
    expect(inputsAfterFail[0]?.props?.value).toBe('apify_secret_draft')

    // Fail unset() -> shows red error
    failUnset = true
    const delButtons = collectNodes(treeAfterFailSet, n => n.type === 'button' && flattenText(n) === 'Xóa')
    expect(delButtons).toHaveLength(1)
    ;(delButtons[0]!.props!.onClick as () => void)()
    await new Promise(r => setTimeout(r, 10))

    const treeAfterFailUnset = renderEditor()
    expect(flattenText(treeAfterFailUnset)).toContain('Xóa thất bại (APIFY_API_TOKEN): Không thể xóa khóa')

    // Succeed unset() -> hides Xóa button
    failUnset = false
    const delButtons2 = collectNodes(treeAfterFailUnset, n => n.type === 'button' && flattenText(n) === 'Xóa')
    ;(delButtons2[0]!.props!.onClick as () => void)()
    await new Promise(r => setTimeout(r, 10))

    const treeAfterUnset = renderEditor()
    expect(flattenText(treeAfterUnset)).toContain('Đã xóa khóa APIFY_API_TOKEN.')
    expect(collectNodes(treeAfterUnset, n => n.type === 'button' && flattenText(n) === 'Xóa')).toHaveLength(0)

    // Succeed set() -> clears draft
    failSet = false
    const saveButtons2 = collectNodes(treeAfterUnset, n => n.type === 'button' && flattenText(n) === 'Lưu')
    ;(saveButtons2[0]!.props!.onClick as () => void)()
    await new Promise(r => setTimeout(r, 10))

    const treeAfterSave = renderEditor()
    expect(flattenText(treeAfterSave)).toContain('Đã lưu an toàn khóa APIFY_API_TOKEN')
    const inputsAfterSave = collectNodes(treeAfterSave, n => n.type === 'input')
    expect(inputsAfterSave[0]?.props?.value).toBe('')
  })

  it('prevents XSS in javascript:/data: URLs, respects Rules of Hooks across summary->page, and avoids null/undefined leaks', () => {
    let hookCallsOnWrapper = 0
    const mockReact = {
      createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode => ({
        type,
        props,
        children,
      }),
      useState: (init: unknown) => {
        hookCallsOnWrapper += 1
        return [init, () => {}]
      },
      useEffect: () => {
        hookCallsOnWrapper += 1
      },
      useCallback: (fn: unknown) => {
        hookCallsOnWrapper += 1
        return fn
      },
    }

    const plugin = loadClientPlugin(mockReact)
    const registered = makeMockSlotsAndApply(plugin, {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true, value: undefined }),
      unset: async () => ({ ok: true, value: undefined }),
    })

    const configSlot = registered.find(r => r.name === 'plugins.bundle.config')!
    const querySlot = registered.find(r => r.key === 'listening_query_mentions')!
    const reportSlot = registered.find(r => r.key === 'listening_daily_press_report')!

    // Rules of Hooks: transitioning summary -> page invokes 0 hooks in the wrapper component itself
    hookCallsOnWrapper = 0
    const summaryNode = configSlot.component({ view: 'summary' }) as VNode
    const pageNode = configSlot.component({ view: 'page' }) as VNode
    expect(hookCallsOnWrapper).toBe(0)
    expect(typeof summaryNode.type).toBe('function')
    expect(typeof pageNode.type).toBe('function')
    expect(summaryNode.type).not.toBe(pageNode.type)

    // XSS prevention in QueryMentionsCard & DailyPressReportCard
    const queryTree = querySlot.component({
      phase: 'result',
      block: {
        meta: {
          kind: 'query_mentions',
          stats: { totalMatched: 2, positive: 0, neutral: 0, negative: 0, pending: 0, maxCrisisLevel: 0 },
          items: [
            {
              id: 'xss-1',
              title: 'XSS JS Link',
              publisher: undefined,
              publisherTier: undefined,
              publishedDate: undefined,
              url: 'javascript:alert(1)',
              sentiment: 'neutral',
              crisisLevel: 0,
              summary: null,
            },
            {
              id: 'xss-2',
              title: 'XSS Data Link',
              publisher: 'VnExpress',
              publisherTier: 1,
              publishedDate: '2026-12-09',
              url: 'data:text/html,<script>alert(1)</script>',
              sentiment: 'neutral',
              crisisLevel: 0,
            },
          ],
        },
      },
    })
    const queryLinks = collectNodes(queryTree, n => n.type === 'a')
    expect(queryLinks).toHaveLength(0)
    const queryText = flattenText(queryTree)
    expect(queryText).not.toContain('undefined')
    expect(queryText).not.toContain('null')

    // Missing/undefined fields & XSS in DailyPressReportCard
    const reportTree = reportSlot.component({
      phase: 'result',
      block: {
        meta: {
          kind: 'daily_press_report',
          dateFrom: undefined,
          dateTo: null,
          totals: {
            totalArticles: undefined,
            positive: undefined,
            neutral: undefined,
            negative: undefined,
            tier1Count: undefined,
            tier2Count: undefined,
            tier3Count: undefined,
            metricSources: [],
          },
          byDate: [
            {
              publishedDate: '2026-12-09',
              totalArticles: 1,
              positive: 0,
              neutral: 1,
              negative: 0,
              readCountTotal: undefined,
              engagementTotal: undefined,
              tier1Count: 1,
              tier2Count: 0,
              tier3Count: 0,
            },
          ],
          topClusters: [
            {
              clusterId: 'c1',
              publishedDate: undefined,
              articleCount: 1,
              title: 'Cluster XSS',
              publisher: undefined,
              url: 'javascript:alert(2)',
            },
          ],
        },
      },
    })
    const reportLinks = collectNodes(reportTree, n => n.type === 'a')
    expect(reportLinks).toHaveLength(0)
    const reportText = flattenText(reportTree)
    expect(reportText).not.toContain('undefined')
    expect(reportText).not.toContain('null')
  })
})
