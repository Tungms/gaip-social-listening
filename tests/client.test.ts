import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as jsxRuntime from 'react/jsx-runtime'
import { describe, expect, it, vi } from 'vitest'
import {
  ActionsTab,
  AnimatedNumber,
  CrisisAlertToast,
  DASHBOARD_CSS,
  DashboardSkeleton,
  MENTION_SORT_LABELS,
  OpenCasesBadge,
  OverviewTab,
  RadarSweepSpinner,
  ReportTab,
  SocialListeningDashboard,
  SourcesTab,
  SpinnerIcon,
  formatVnDateTime,
  openInChat,
  resolveChecklistAction,
  sortMentions,
} from '../src/client/index.tsx'
import type {
  AlertHistoryRecord,
  IncidentCase,
  MentionWithOverride,
  OverviewResponse,
  WatchlistRecord,
} from '../src/types.ts'
import type { ClientContext, ReportApiData } from '../src/client/types.ts'

interface VNode {
  type: unknown
  props: Record<string, unknown> | null
  children: unknown[]
}

interface RegisteredSlot {
  name: string
  key?: string
  id?: string
  order?: number
  label?: string | (() => string)
  component: (props?: Record<string, unknown>) => unknown
}

function collectNodes(node: unknown, predicate: (v: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (!node) return out
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, predicate, out)
    return out
  }
  if (typeof node === 'object' && 'type' in node && 'props' in node) {
    const raw = node as { type: unknown; props: Record<string, unknown> | null; children?: unknown[] }
    const children = Array.isArray(raw.children)
      ? raw.children
      : raw.props && 'children' in raw.props
        ? Array.isArray(raw.props.children)
          ? raw.props.children
          : [raw.props.children]
        : []
    const vnode: VNode = { type: raw.type, props: raw.props, children }
    if (predicate(vnode)) out.push(vnode)
    collectNodes(children, predicate, out)
  }
  return out
}

function flattenText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join('')
  if (typeof node === 'object') {
    if ('children' in node) return flattenText((node as { children: unknown }).children)
    if ('props' in node && (node as { props?: { children?: unknown } }).props) {
      return flattenText((node as { props: { children?: unknown } }).props.children)
    }
  }
  return ''
}

function loadBuiltClientBundle(
  mockReact: unknown = React,
  mockJsxRuntime: unknown = jsxRuntime,
) {
  const bundlePath = resolve(import.meta.dirname, '../lib/client.js')
  const clientSource = readFileSync(bundlePath, 'utf8')
  let loadedModule: {
    id: string
    factory: (req: (id: string) => unknown) => {
      inject: readonly string[]
      apply: (ctx: unknown) => void
      OverviewTab: (props: Record<string, unknown>) => unknown
    }
  } | null = null

  const sandbox = {
    URL,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    window: {
      __ModuleLoader__: {
        load(entry: typeof loadedModule) {
          loadedModule = entry
        },
      },
    },
  }

  vm.runInNewContext(clientSource, sandbox, { filename: 'lib/client.js' })
  expect(loadedModule).not.toBeNull()
  expect(loadedModule!.id).toBe('@sungroup/gaip-social-listening')

  const plugin = loadedModule!.factory((id: string) => {
    if (id === 'react') return mockReact
    if (id === 'react/jsx-runtime') return mockJsxRuntime
    throw new Error(`Unexpected require(${id})`)
  })
  return { plugin, clientSource }
}

function makeMockCtxAndApply(
  plugin: { apply: (ctx: unknown) => void },
  credentials: {
    describe: (refs: string[]) => Promise<unknown>
    set: (ref: string, value: string) => Promise<unknown>
    unset: (ref: string) => Promise<unknown>
  },
) {
  const registered: RegisteredSlot[] = []
  const selectPanel = vi.fn()
  const startSession = vi.fn()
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
      register(
        meta: { name: string; key?: string; id?: string; order?: number; label?: string | (() => string) },
        component: RegisteredSlot['component'],
      ) {
        registered.push({ ...meta, component })
        return () => {}
      },
    },
    remote: {
      credentials,
      $on: () => () => {},
    },
    layout: { selectPanel },
    locale: { getLanguage: () => 'vi' },
    uiWorkspace: { startSession },
    effect: (fn: () => (() => void) | void) => {
      fn()
    },
  }
  plugin.apply(mockCtx)
  return { registered, mockCtx, selectPanel, startSession }
}

const SAMPLE_MENTION: MentionWithOverride = {
  id: 'm1',
  source: 'rss_news',
  channelType: 'press',
  publisher: 'VnExpress',
  publisherTier: 1,
  url: 'https://vnexpress.net/phu-quoc-apec-2027',
  canonicalUrl: 'https://vnexpress.net/phu-quoc-apec-2027',
  title: 'Phú Quốc đẩy nhanh hạ tầng đón APEC 2027',
  content: 'Nhiều dự án hạ tầng trọng điểm tại Phú Quốc đang tăng tốc phục vụ APEC.',
  mediaType: 'image',
  mediaText: '',
  publishedAt: '2026-12-09T09:00:00+07:00',
  publishedDate: '2026-12-09',
  dateUncertain: false,
  collectedAt: '2026-12-09T09:10:00+07:00',
  readCount: null,
  engagementTotal: 420,
  metricSource: 'social_engagement_proxy',
  analysisStatus: 'analyzed',
  isRelevant: true,
  isOldRecycled: false,
  sentiment: 'positive',
  crisisLevel: 0,
  topic: 'Hạ tầng APEC Phú Quốc',
  eventClusterId: 'cl-1',
  summary: 'Tiến độ các công trình trọng điểm tại Phú Quốc nhận phản hồi tích cực.',
  userOverridden: true,
  socialCareTag: 'normal',
}

const SAMPLE_OVERVIEW: OverviewResponse = {
  kpis: {
    totalMentions: 12,
    healthScore: 82,
    healthAnalyzed: 24,
    healthTotal: 30,
    openHighCrisisCases: 1,
    spikeRatio24h: 1.8,
    positive: 8,
    neutral: 2,
    negative: 2,
    pending: 0,
  },
  dailySeries: [
    { date: '2026-12-08', total: 4, press: 3, social: 1, positive: 3, neutral: 1, negative: 0 },
    { date: '2026-12-09', total: 8, press: 5, social: 3, positive: 5, neutral: 1, negative: 2 },
  ],
  clusters: [
    {
      clusterId: 'cl-1',
      title: 'Phú Quốc đẩy nhanh hạ tầng đón APEC 2027',
      publishedDate: '2026-12-09',
      articleCount: 4,
      channels: ['press', 'social'],
      sentiment: 'positive',
      crisisLevel: 0,
      topic: 'Hạ tầng APEC',
      summary: 'Nhiều đầu báo Tier 1 đưa tin tích cực về tiến độ chuẩn bị APEC.',
      topUrl: 'https://vnexpress.net/phu-quoc-apec-2027',
      topPublisher: 'VnExpress',
      mentionIds: ['m1'],
      engagementTotal: 1250,
    },
  ],
  mentions: [SAMPLE_MENTION],
  openCasesCount: 1,
  storageStatus: {
    mode: 'gcp',
    mentionsBackend: 'bigquery',
    workflowBackend: 'firestore',
    gcpProjectId: 'sgr-hack-agentcore',
    bigQueryDataset: 'marcom_social_listening',
  },
  generatedAt: '2026-12-09T10:00:00+07:00',
}

const SAMPLE_CASE: IncidentCase = {
  id: 'case-1',
  title: 'Phản ánh giá dịch vụ dịp cao điểm Phú Quốc',
  clusterId: 'cl-crisis',
  mentionIds: ['m2'],
  status: 'verifying',
  severity: 2,
  assignee: 'Đội Marcom Phú Quốc',
  summary: 'Xuất hiện 3 bài phản ánh trên mạng xã hội về thời gian chờ cáp treo.',
  checklist: [
    {
      id: 'chk-1',
      window: '0–2h',
      department: 'Vận hành',
      action: 'Xác minh thời gian chờ thực tế tại nhà ga',
      done: true,
    },
  ],
  drafts: [],
  alertIds: [],
  createdAt: '2026-12-09T08:00:00+07:00',
  updatedAt: '2026-12-09T09:00:00+07:00',
}

const SAMPLE_REPORT: ReportApiData = {
  dateFrom: '2026-12-03',
  dateTo: '2026-12-09',
  channelType: 'press',
  totals: {
    totalArticles: 10,
    positive: 7,
    neutral: 2,
    negative: 1,
    tier1Count: 5,
    tier2Count: 3,
    tier3Count: 2,
    metricSources: ['unavailable', 'social_engagement_proxy'],
  },
  byDate: [
    {
      publishedDate: '2026-12-09',
      totalArticles: 6,
      positive: 4,
      neutral: 1,
      negative: 1,
      readCountTotal: null,
      engagementTotal: 890,
      tier1Count: 3,
      tier2Count: 2,
      tier3Count: 1,
    },
  ],
  topClusters: [
    {
      clusterId: 'cl-1',
      publishedDate: '2026-12-09',
      articleCount: 4,
      title: 'Phú Quốc đẩy nhanh hạ tầng đón APEC 2027',
      publisher: 'VnExpress',
      url: 'https://vnexpress.net/phu-quoc-apec-2027',
    },
  ],
  dateUncertainExcluded: 1,
}

const SAMPLE_WATCHLIST: WatchlistRecord = {
  id: 'wl-1',
  name: 'Phú Quốc & APEC 2027',
  keywords: ['Phú Quốc', 'APEC 2027', 'Sun Group'],
  excludeKeywords: ['bóng đá'],
  sources: ['rss_news', 'apify'],
  enabled: true,
  crisisNegativeRatio: 0.35,
  crisisSpikeMultiplier: 2,
}

describe('lib/client.js bundle & slot registration tests', () => {
  it('loads cleanly via window.__ModuleLoader__.load without bundling React, registers all 6 slot types, and injects remote.credentials', () => {
    const { plugin, clientSource } = loadBuiltClientBundle()

    // Ensure React is externalized and NOT bundled inline
    expect(clientSource).not.toContain('__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE')
    expect(clientSource).not.toContain('__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED')
    expect(clientSource).toContain('require("react")')

    // Cordis v4 inject array: required core services only (optional UI services accessed safely)
    expect(plugin.inject).toContain('slots')
    expect(plugin.inject).toContain('remote')
    expect(plugin.inject).toContain('remote.credentials')

    const { registered } = makeMockCtxAndApply(plugin, {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true, value: undefined }),
      unset: async () => ({ ok: true, value: undefined }),
    })

    // 7 registrations across 6 slot names
    expect(registered).toHaveLength(7)
    expect(registered.find((r) => r.name === 'main' && r.key === 'social-listening')).toBeDefined()
    const navSlot = registered.find((r) => r.name === 'sidebar.panellist' && r.id === 'social-listening')
    expect(navSlot).toBeDefined()
    expect(navSlot!.order).toBe(26)
    expect(typeof navSlot!.label).toBe('function')
    expect((navSlot!.label as () => string)()).toBe('Lắng nghe MXH')
    expect(
      registered.find((r) => r.name === 'sidebar.panellist.trailing' && r.id === 'social-listening'),
    ).toBeDefined()
    expect(
      registered.find((r) => r.name === 'shell.overlay' && r.id === 'social-listening.crisis-toast'),
    ).toBeDefined()
    expect(
      registered.find((r) => r.name === 'plugins.bundle.config' && r.key === '@sungroup/gaip-social-listening'),
    ).toBeDefined()
    expect(
      registered.find((r) => r.name === 'tool.call.toolview' && r.key === 'listening_query_mentions'),
    ).toBeDefined()
    expect(
      registered.find((r) => r.name === 'tool.call.toolview' && r.key === 'listening_daily_press_report'),
    ).toBeDefined()

    // Verify non-null tool cards on preparing / start / isError / missing meta
    const querySlot = registered.find((r) => r.key === 'listening_query_mentions')!
    const reportSlot = registered.find((r) => r.key === 'listening_daily_press_report')!

    for (const props of [
      { phase: 'start', block: {} },
      { phase: 'preparing', block: {} },
      { phase: 'result', block: { isError: true, content: 'Lỗi SQL' } },
      { phase: 'result', block: {} },
    ]) {
      const qHtml = renderToStaticMarkup(querySlot.component(props) as React.ReactElement)
      const rHtml = renderToStaticMarkup(reportSlot.component(props) as React.ReactElement)
      expect(qHtml.length).toBeGreaterThan(20)
      expect(rHtml.length).toBeGreaterThan(20)
    }
  })

  it('handles RemoteResult { ok: true, value } and { ok: false, error } for describe/set/unset', async () => {
    const states: unknown[] = []
    let hookCursor = 0
    let effectFn: (() => void) | null = null

    const makeEl = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode => ({
      type,
      props,
      children,
    })

    const mockReact = {
      createElement: makeEl,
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
      useMemo: (fn: () => unknown) => fn(),
    }

    const mockJsx = {
      jsx: (type: unknown, props: Record<string, unknown> | null) => ({
        type,
        props,
        children: props && 'children' in props ? [props.children] : [],
      }),
      jsxs: (type: unknown, props: Record<string, unknown> | null) => ({
        type,
        props,
        children: props && Array.isArray(props.children) ? props.children : [],
      }),
      Fragment: Symbol('Fragment'),
    }

    let failSet = false
    let failUnset = false
    let configuredState = true

    const { plugin } = loadBuiltClientBundle(mockReact, mockJsx)
    const { registered } = makeMockCtxAndApply(plugin, {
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

    const configSlot = registered.find((r) => r.name === 'plugins.bundle.config')!

    const renderEditor = (): VNode => {
      hookCursor = 0
      const pageNode = configSlot.component({ view: 'page' }) as VNode
      const EditorFn = pageNode.type as (p: Record<string, unknown>) => VNode
      return EditorFn(pageNode.props ?? {})
    }

    renderEditor()
    expect(effectFn).not.toBeNull()
    effectFn!()
    await new Promise((r) => setTimeout(r, 10))

    const treeAfterDescribe = renderEditor()
    expect(flattenText(treeAfterDescribe)).toContain('Đã cấu hình · keychain')
    expect(flattenText(treeAfterDescribe)).toContain('Xóa')
    const inputs = collectNodes(treeAfterDescribe, (n) => n.type === 'input')
    expect(inputs[0]?.props?.placeholder).toBe('Hiện tại: apify_***99')

    const onChange = inputs[0]?.props?.onChange as (e: { target: { value: string } }) => void
    onChange({ target: { value: 'apify_secret_draft' } })
    failSet = true

    const treeWithDraft = renderEditor()
    const saveButtons = collectNodes(treeWithDraft, (n) => n.type === 'button' && flattenText(n) === 'Lưu')
    ;(saveButtons[0]!.props!.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 10))

    const treeAfterFailSet = renderEditor()
    expect(flattenText(treeAfterFailSet)).toContain('Lưu thất bại (APIFY_API_TOKEN): Keychain bị khóa')
    expect(collectNodes(treeAfterFailSet, (n) => n.type === 'input')[0]?.props?.value).toBe('apify_secret_draft')

    failUnset = true
    const delButtons = collectNodes(treeAfterFailSet, (n) => n.type === 'button' && flattenText(n) === 'Xóa')
    ;(delButtons[0]!.props!.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 10))
    expect(flattenText(renderEditor())).toContain('Xóa thất bại (APIFY_API_TOKEN): Không thể xóa khóa')

    failUnset = false
    const delButtons2 = collectNodes(renderEditor(), (n) => n.type === 'button' && flattenText(n) === 'Xóa')
    ;(delButtons2[0]!.props!.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 10))

    const treeAfterUnset = renderEditor()
    expect(flattenText(treeAfterUnset)).toContain('Đã xóa khóa APIFY_API_TOKEN.')
    expect(collectNodes(treeAfterUnset, (n) => n.type === 'button' && flattenText(n) === 'Xóa')).toHaveLength(0)

    failSet = false
    const saveButtons2 = collectNodes(treeAfterUnset, (n) => n.type === 'button' && flattenText(n) === 'Lưu')
    ;(saveButtons2[0]!.props!.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 10))

    const treeAfterSave = renderEditor()
    expect(flattenText(treeAfterSave)).toContain('Đã lưu an toàn khóa APIFY_API_TOKEN')
    expect(collectNodes(treeAfterSave, (n) => n.type === 'input')[0]?.props?.value).toBe('')
  })

  it('prevents XSS in javascript:/data: URLs, obeys Rules of Hooks across summary->page, and avoids null/undefined leaks', () => {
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
      useMemo: (fn: () => unknown) => {
        hookCallsOnWrapper += 1
        return fn()
      },
    }

    const { plugin } = loadBuiltClientBundle(mockReact, jsxRuntime)
    const { registered } = makeMockCtxAndApply(plugin, {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true, value: undefined }),
      unset: async () => ({ ok: true, value: undefined }),
    })

    const configSlot = registered.find((r) => r.name === 'plugins.bundle.config')!
    hookCallsOnWrapper = 0
    const summaryNode = configSlot.component({ view: 'summary' }) as VNode
    const pageNode = configSlot.component({ view: 'page' }) as VNode
    expect(hookCallsOnWrapper).toBe(0)
    expect(typeof summaryNode.type).toBe('function')
    expect(typeof pageNode.type).toBe('function')
    expect(summaryNode.type).not.toBe(pageNode.type)

    // Real React render of tool cards with XSS URLs and missing fields
    const { plugin: realPlugin } = loadBuiltClientBundle(React, jsxRuntime)
    const { registered: realSlots } = makeMockCtxAndApply(realPlugin, {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true, value: undefined }),
      unset: async () => ({ ok: true, value: undefined }),
    })
    const querySlot = realSlots.find((r) => r.key === 'listening_query_mentions')!
    const reportSlot = realSlots.find((r) => r.key === 'listening_daily_press_report')!

    const qHtml = renderToStaticMarkup(
      querySlot.component({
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
      }) as React.ReactElement,
    )
    expect(qHtml).not.toContain('<a ')
    expect(qHtml).not.toContain('javascript:')
    expect(qHtml).not.toContain('undefined')
    expect(qHtml).not.toContain('null')

    const rHtml = renderToStaticMarkup(
      reportSlot.component({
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
      }) as React.ReactElement,
    )
    expect(rHtml).not.toContain('<a ')
    expect(rHtml).not.toContain('javascript:')
    expect(rHtml).not.toContain('undefined')
    expect(rHtml).not.toContain('null')
  })

  it('renders all 4 Dashboard tabs across populated, empty, and error states plus CrisisAlertToast with pointer-events:auto', () => {
    const h = React.createElement

    // 1. OverviewTab: populated, empty, error
    const ovDataHtml = renderToStaticMarkup(h(OverviewTab, { initialData: SAMPLE_OVERVIEW }))
    expect(ovDataHtml).toContain('Cloud Run · BigQuery + Firestore')
    expect(ovDataHtml).toContain('Phú Quốc đẩy nhanh hạ tầng đón APEC 2027')
    expect(ovDataHtml).toContain('Đã kiểm duyệt')
    expect(ovDataHtml).toContain('<svg')

    const ovBqOnlyHtml = renderToStaticMarkup(
      h(OverviewTab, {
        initialData: {
          ...SAMPLE_OVERVIEW,
          storageStatus: {
            mode: 'gcp',
            mentionsBackend: 'bigquery',
            workflowBackend: 'bigquery',
            gcpProjectId: 'sgr-hack-agentcore',
            bigQueryDataset: 'marcom_social_listening',
            fallbackReason: 'Firestore disabled',
          },
        },
      }),
    )
    expect(ovBqOnlyHtml).toContain('Cloud Run · BigQuery')
    expect(ovBqOnlyHtml).not.toContain('Cloud Run · BigQuery + Firestore')

    const ovEmptyHtml = renderToStaticMarkup(
      h(OverviewTab, {
        initialData: {
          ...SAMPLE_OVERVIEW,
          dailySeries: [],
          clusters: [],
          mentions: [],
          storageStatus: { mode: 'local', mentionsBackend: 'sqlite', workflowBackend: 'local' },
        },
      }),
    )
    expect(ovEmptyHtml).toContain('Lưu cục bộ SQLite')
    expect(ovEmptyHtml).toContain('Chưa có bài viết nào khớp điều kiện lọc')

    const ovErrHtml = renderToStaticMarkup(
      h(OverviewTab, { initialData: null, initialError: 'Không kết nối được BigQuery' }),
    )
    expect(ovErrHtml).toContain('Không kết nối được BigQuery')

    // 2. ActionsTab: populated (3 branches), empty, error
    const actCrisisHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'decision',
        initialCases: [SAMPLE_CASE],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(actCrisisHtml).toContain('Phản ánh giá dịch vụ dịp cao điểm Phú Quốc')
    expect(actCrisisHtml).toContain('AI soạn nháp từ bước 2 và 3')

    const actScHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'social_care',
        initialCases: [],
        initialMentions: [
          {
            ...SAMPLE_MENTION,
            id: 'm-sc',
            channelType: 'social',
            sentiment: 'negative',
            socialCareTag: 'real_customer',
          },
        ],
      }),
    )
    expect(actScHtml).toContain('Phân loại &amp; Soạn 3 Reply MXH')
    expect(actScHtml).toContain('Khách thật')

    const actOppHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'opportunity',
        initialCases: [],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(actOppHtml).toContain('Sinh gói Cơ hội PR &amp; Brief Video')

    const actEmptyHtml = renderToStaticMarkup(
      h(ActionsTab, { initialBranch: 'crisis', initialCases: [], initialMentions: [] }),
    )
    expect(actEmptyHtml).toContain('Chưa có Hồ sơ sự vụ nào')

    const actErrHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialCases: [],
        initialMentions: [],
        initialError: 'Dịch vụ AI tạm gián đoạn',
      }),
    )
    expect(actErrHtml).toContain('Dịch vụ AI tạm gián đoạn')

    // 3. ReportTab: populated, empty, error
    const repDataHtml = renderToStaticMarkup(h(ReportTab, { initialReport: SAMPLE_REPORT }))
    expect(repDataHtml).toContain('03/12/2026 → 09/12/2026')
    expect(repDataHtml).toContain('dateUncertain')
    expect(repDataHtml).toContain('Sao chép Markdown')

    const repEmptyHtml = renderToStaticMarkup(
      h(ReportTab, {
        initialReport: {
          ...SAMPLE_REPORT,
          totals: { ...SAMPLE_REPORT.totals, totalArticles: 0 },
          byDate: [],
          topClusters: [],
        },
      }),
    )
    expect(repEmptyHtml).toContain('Chưa có bài viết đúng chủ đề trong khoảng ngày này')

    const repErrHtml = renderToStaticMarkup(
      h(ReportTab, { initialReport: null, initialError: 'Lỗi tải báo cáo quý' }),
    )
    expect(repErrHtml).toContain('Lỗi tải báo cáo quý')

    // 4. SourcesTab: populated, empty, error
    const srcDataHtml = renderToStaticMarkup(
      h(SourcesTab, {
        initialWatchlists: [SAMPLE_WATCHLIST],
        initialEnabledSources: ['rss_news', 'apify'],
      }),
    )
    expect(srcDataHtml).toContain('Phú Quốc &amp; APEC 2027')
    expect(srcDataHtml).toContain('Sao lưu &amp; Khôi phục dữ liệu (JSON)')

    const srcEmptyHtml = renderToStaticMarkup(h(SourcesTab, { initialWatchlists: [] }))
    expect(srcEmptyHtml).toContain('Chưa có Watchlist nào được cấu hình')

    const srcErrHtml = renderToStaticMarkup(
      h(SourcesTab, {
        initialWatchlists: [],
        initialError: 'Không đọc được cấu hình nguồn',
      }),
    )
    expect(srcErrHtml).toContain('Không đọc được cấu hình nguồn')

    // 5. CrisisAlertToast: pointer-events:none on outer host, pointer-events:auto on box
    const sampleAlert: AlertHistoryRecord = {
      alertId: 'al-1',
      clusterId: 'cl-crisis',
      level: 3,
      title: 'Cảnh báo khẩn cấp sự vụ Phú Quốc',
      summary: 'Lượng bài tiêu cực tăng đột biến 3.2x trong 2 giờ qua.',
      sentAt: '2026-12-09T10:00:00+07:00',
      channel: 'in_app',
      dedupKey: 'cl-crisis:3',
      mentionIds: ['m2'],
    }
    const toastHtml = renderToStaticMarkup(h(CrisisAlertToast, { initialAlerts: [sampleAlert] }))
    expect(toastHtml).toContain('pointer-events:none')
    expect(toastHtml).toContain('pointer-events:auto')
    expect(toastHtml).toContain('Mở Hồ sơ sự vụ')
    expect(toastHtml).toContain('Cảnh báo khẩn cấp sự vụ Phú Quốc')
  })

  it('calls ctx.uiWorkspace.startSession in openInChat and returns friendly Vietnamese fallback when unavailable', () => {
    const startSession = vi.fn()
    const ctxWithWorkspace = {
      slots: { inject: () => {}, register: () => () => {} },
      uiWorkspace: { startSession },
    } as unknown as ClientContext

    const okRes = openInChat(ctxWithWorkspace, 'Phân tích sự vụ Phú Quốc')
    expect(okRes).toEqual({ ok: true })
    expect(startSession).toHaveBeenCalledWith(undefined, {
      prompt: expect.stringMatching(/^Phân tích sự vụ Phú Quốc\n- Ghi mọi ngày tháng .*dd\/MM\/yyyy/),
      whenDraftExists: 'replace',
    })

    const missingRes = openInChat(undefined, 'Test')
    expect(missingRes.ok).toBe(false)
    if (!missingRes.ok) {
      expect(missingRes.message).toContain('GenAI Platform')
    }
  })

  it('routes Tab 1 actions smartly by sentiment/crisis/channel and renders Xóa hồ sơ button in ActionsTab Nhánh A', () => {
    const h = React.createElement

    // Positive Cấp 0 press mention & cluster -> shows "Sinh gói PR & Video", does NOT show "Tạo Hồ sơ Khủng hoảng"
    const positiveOverview: OverviewResponse = {
      ...SAMPLE_OVERVIEW,
      clusters: [
        {
          ...SAMPLE_OVERVIEW.clusters[0]!,
          channels: ['press'],
          sentiment: 'positive',
          crisisLevel: 0,
        },
      ],
      mentions: [
        {
          ...SAMPLE_MENTION,
          channelType: 'press',
          sentiment: 'positive',
          crisisLevel: 0,
          socialCareTag: 'normal',
        },
      ],
    }
    const posHtml = renderToStaticMarkup(h(OverviewTab, { initialData: positiveOverview }))
    expect(posHtml).toContain('Sinh gói PR &amp; Video')
    expect(posHtml).not.toContain('Tạo Hồ sơ Khủng hoảng')

    // Neutral Cấp 0 press mention -> shows "Chỉnh nhãn AI" & "Mở trong Chat", no crisis/PR/reply buttons
    const neutralOverview: OverviewResponse = {
      ...SAMPLE_OVERVIEW,
      clusters: [],
      mentions: [
        {
          ...SAMPLE_MENTION,
          id: 'm-neutral',
          channelType: 'press',
          sentiment: 'neutral',
          crisisLevel: 0,
          socialCareTag: 'normal',
        },
      ],
    }
    const neuHtml = renderToStaticMarkup(h(OverviewTab, { initialData: neutralOverview }))
    expect(neuHtml).toContain('Chỉnh nhãn AI')
    expect(neuHtml).toContain('Mở trong Chat')
    expect(neuHtml).not.toContain('Tạo Hồ sơ Khủng hoảng')
    expect(neuHtml).not.toContain('Sinh gói PR &amp; Video')
    expect(neuHtml).not.toContain('Soạn Reply MXH')

    // Negative / Cấp 2 mention & cluster -> shows "Tạo Hồ sơ Khủng hoảng"
    const crisisOverview: OverviewResponse = {
      ...SAMPLE_OVERVIEW,
      clusters: [
        {
          ...SAMPLE_OVERVIEW.clusters[0]!,
          clusterId: 'cl-crisis',
          channels: ['press', 'social'],
          sentiment: 'negative',
          crisisLevel: 2,
        },
      ],
      mentions: [
        {
          ...SAMPLE_MENTION,
          id: 'm-crisis',
          channelType: 'social',
          sentiment: 'negative',
          crisisLevel: 2,
          socialCareTag: 'rumor',
        },
      ],
    }
    const crisisHtml = renderToStaticMarkup(h(OverviewTab, { initialData: crisisOverview }))
    expect(crisisHtml).toContain('Tạo Hồ sơ Khủng hoảng')
    expect(crisisHtml).toContain('Soạn Reply MXH')
    expect(crisisHtml).not.toContain('Sinh gói PR &amp; Video')

    // Linked existing case -> shows "Xem Hồ sơ"
    const linkedOverview: OverviewResponse = {
      ...crisisOverview,
      clusters: [{ ...crisisOverview.clusters[0]!, caseId: 'case-1', mentionIds: ['m-crisis'] }],
    }
    const linkedHtml = renderToStaticMarkup(h(OverviewTab, { initialData: linkedOverview }))
    expect(linkedHtml).toContain('Xem Hồ sơ')
    expect(linkedHtml).not.toContain('Tạo Hồ sơ Khủng hoảng')

    // ActionsTab Nhánh A -> renders "Xóa hồ sơ", enabled checklist checkboxes, and "Checklist X/Y"
    const multiChecklistCase: IncidentCase = {
      ...SAMPLE_CASE,
      checklist: [
        ...SAMPLE_CASE.checklist,
        {
          id: 'chk-2',
          window: '2–6h',
          department: 'Marcom',
          action: 'Chuẩn bị thông cáo phản hồi ngắn',
          done: false,
        },
      ],
    }
    const actCrisisHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'close',
        initialCases: [multiChecklistCase],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(actCrisisHtml).toContain('Xóa hồ sơ')
    expect(actCrisisHtml).toContain('Checklist 1/2')
    const checkboxMatches = actCrisisHtml.match(/<input[^>]*type="checkbox"[^>]*gaip-check-input[^>]*>|<input[^>]*gaip-check-input[^>]*type="checkbox"[^>]*>/g) ?? []
    expect(checkboxMatches).toHaveLength(2)
    for (const inputTag of checkboxMatches) {
      expect(inputTag).not.toContain('disabled')
    }
  })

  it('resolves role-matched checklist actions and renders Spread Radar + Executable Checklist cards safely', () => {
    expect(resolveChecklistAction({ department: 'Truyền thông PR', action: 'Theo dõi báo chí' })).toEqual({
      kind: 'create_watchlist',
      label: '+ Bám từ khóa vụ này',
    })
    expect(resolveChecklistAction({ department: 'Ban Lãnh đạo', action: 'Phê duyệt phương án' })).toEqual({
      kind: 'exec_brief',
      label: 'Soạn tin nhanh 30s',
    })
    expect(resolveChecklistAction({ department: 'Pháp chế', action: 'Rà soát pháp lý' })).toEqual({
      kind: 'verify_email',
      label: 'Soạn Email xác minh',
    })
    expect(resolveChecklistAction({ department: 'Vận hành', action: 'Kiểm tra hiện trường' })).toEqual({
      kind: 'verify_email',
      label: 'Soạn Email xác minh',
    })
    expect(resolveChecklistAction({ department: 'CSKH / Social Care', action: 'Hỗ trợ khách hàng' })).toEqual({
      kind: 'cskh_faq',
      label: 'Sinh FAQ tổng đài',
    })
    expect(resolveChecklistAction({ department: 'Bộ phận khác', action: 'Tổng hợp hồ sơ lưu trữ' })).toEqual({
      kind: 'generic_task',
      label: 'AI làm giúp',
    })

    const h = React.createElement
    const hydratedCase: IncidentCase = {
      ...SAMPLE_CASE,
      checklist: [
        {
          id: 'chk-pr',
          window: '0–1 giờ',
          department: 'Truyền thông PR',
          action: 'Bám sát từ khóa vụ việc',
          done: false,
        },
        {
          id: 'chk-cs',
          window: '1–4 giờ',
          department: 'CSKH / Social Care',
          action: 'Chuẩn bị FAQ tổng đài',
          done: false,
        },
      ],
      drafts: [
        {
          id: 'draft-radar-1',
          kind: 'spread_radar',
          createdAt: '2026-12-10T09:30:00+07:00',
          data: {
            caseId: SAMPLE_CASE.id,
            scannedAt: '2026-12-10T09:30:00+07:00',
            keywordsUsed: ['Cáp treo', 'Hòn Thơm', 'Phú Quốc'],
            totalRelated: 3,
            alreadyLinkedCount: 1,
            newlyDiscoveredCount: 2,
            tierBreakdown: { tier1: 2, tier2: 1, tier3: 0 },
            channelBreakdown: { press: 2, social: 1 },
            trend: 'surging',
            trendReason: 'Phát hiện 3 bài liên quan (Tier 1: 2) — đang bùng phát.',
            matchedMentions: [
              {
                id: 'm2',
                title: 'Bài đã gắn',
                url: 'https://vnexpress.net/bai-da-gan.html',
                sourceName: 'VnExpress',
                channel: 'press',
                tier: 1,
                sentiment: 'negative',
                publishedDate: '2026-12-10',
                alreadyLinked: true,
              },
              {
                id: 'm-new-safe',
                title: 'Bài mới an toàn',
                url: 'https://tuoitre.vn/bai-moi-an-toan.htm',
                sourceName: 'Tuổi Trẻ',
                channel: 'press',
                tier: 1,
                sentiment: 'negative',
                publishedDate: '2026-12-10',
                alreadyLinked: false,
              },
              {
                id: 'm-new-xss',
                title: 'Bài chứa URL độc hại',
                url: 'javascript:alert(1)',
                sourceName: 'Unknown',
                channel: 'social',
                tier: 2,
                sentiment: null,
                publishedDate: '2026-12-10',
                alreadyLinked: false,
              },
            ],
          },
        },
        {
          id: 'draft-chk-pr',
          kind: 'checklist_action',
          checklistItemId: 'chk-pr',
          createdAt: '2026-12-10T09:31:00+07:00',
          data: {
            kind: 'create_watchlist',
            checklistItemId: 'chk-pr',
            dept: 'Truyền thông PR',
            title: 'Đã kích hoạt Watchlist: Bám sát Cáp treo',
            summary: 'Đã tạo bộ từ khóa bám sát.',
            contentMarkdown: 'Watchlist active',
            copyText: 'Watchlist active',
            watchlistCreated: {
              id: 'case-wl-1',
              name: 'Bám sát: Cáp treo',
              keywords: ['Cáp treo', 'Hòn Thơm'],
              fetchedCount: 5,
              insertedCount: 2,
            },
            generatedAt: '2026-12-10T09:31:00+07:00',
          },
        },
        {
          id: 'draft-chk-cs',
          kind: 'checklist_action',
          checklistItemId: 'chk-cs',
          createdAt: '2026-12-10T09:32:00+07:00',
          data: {
            kind: 'cskh_faq',
            checklistItemId: 'chk-cs',
            dept: 'CSKH / Social Care',
            title: 'Bộ FAQ tổng đài',
            summary: '5 câu hỏi nhanh cho tổng đài.',
            contentMarkdown: 'Q1: Hỏi?\nA1: Đáp.',
            copyText: 'Q1: Hỏi?\nA1: Đáp.',
            faqItems: [{ question: 'Thời gian chờ bao lâu?', answer: 'Đang tối ưu điều phối tại nhà ga.' }],
            generatedAt: '2026-12-10T09:32:00+07:00',
          },
        },
      ],
    }

    const html = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'press',
        initialCases: [hydratedCase],
        initialMentions: [SAMPLE_MENTION],
      }),
    )

    expect(html).toContain('Quét độ lan truyền')
    expect(html).toContain('Radar Độ lan truyền vụ việc')
    expect(html).toContain('Đang bùng phát')
    expect(html).toContain('+ Gắn 2 bài mới vào Hồ sơ này')
    expect(html).toContain('https://tuoitre.vn/bai-moi-an-toan.htm')
    // Must never render javascript: hrefs
    expect(html).not.toContain('javascript:alert(1)')

    // The checklist actions (watchlist, FAQ) live in step 5.
    const closeHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'close',
        initialCases: [hydratedCase],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(closeHtml).toContain('+ Bám từ khóa vụ này')
    expect(closeHtml).toContain('Sinh FAQ tổng đài')
  })

  it('formats Vietnam date+time deterministically under TZ=UTC and sorts mentions cleanly across all 4 modes', () => {
    // formatVnDateTime deterministic +07:00 formatting
    expect(formatVnDateTime('2026-12-11T01:45:00.000Z')).toBe('11/12/2026 · 08:45')
    expect(formatVnDateTime('2026-12-10T17:00:00.000Z')).toBe('11/12/2026 · 00:00')
    expect(formatVnDateTime('2026-12-09T09:05:00+07:00')).toBe('09/12/2026 · 09:05')
    expect(formatVnDateTime(undefined, '2026-12-08')).toBe('08/12/2026')
    expect(formatVnDateTime('invalid-date', '2026-12-07')).toBe('07/12/2026')
    expect(formatVnDateTime(undefined, undefined)).toBe('—')

    // sortMentions across all 4 modes
    const olderCrisis: MentionWithOverride = {
      ...SAMPLE_MENTION,
      id: 'm-older-crisis',
      title: 'Sự vụ cũ Cấp 1 ngày 08/12',
      publishedAt: '2026-12-08T03:00:00.000Z', // 08/12/2026 · 10:00 VN
      publishedDate: '2026-12-08',
      crisisLevel: 1,
      sentiment: 'negative',
      publisherTier: 2,
      engagementTotal: 120,
    }
    const newerNormal: MentionWithOverride = {
      ...SAMPLE_MENTION,
      id: 'm-newer-normal',
      title: 'Tin mới Cấp 0 ngày 11/12',
      publishedAt: '2026-12-11T01:45:00.000Z', // 11/12/2026 · 08:45 VN
      publishedDate: '2026-12-11',
      crisisLevel: 0,
      sentiment: 'positive',
      publisherTier: 3,
      engagementTotal: 50,
    }
    const tier1HighEng: MentionWithOverride = {
      ...SAMPLE_MENTION,
      id: 'm-tier1-eng',
      title: 'Báo lớn Tier 1 tương tác cao',
      publishedAt: '2026-12-10T02:00:00.000Z', // 10/12/2026 · 09:00 VN
      publishedDate: '2026-12-10',
      crisisLevel: 0,
      sentiment: 'neutral',
      publisherTier: 1,
      engagementTotal: 9500,
    }

    const input = [olderCrisis, tier1HighEng, newerNormal]
    const newest = sortMentions(input, 'newest')
    expect(newest.map((m) => m.id)).toEqual(['m-newer-normal', 'm-tier1-eng', 'm-older-crisis'])
    // Pure: input order preserved
    expect(input.map((m) => m.id)).toEqual(['m-older-crisis', 'm-tier1-eng', 'm-newer-normal'])

    expect(sortMentions(input, 'crisis').map((m) => m.id)).toEqual([
      'm-older-crisis',
      'm-newer-normal',
      'm-tier1-eng',
    ])
    expect(sortMentions(input, 'tier').map((m) => m.id)).toEqual([
      'm-tier1-eng',
      'm-older-crisis',
      'm-newer-normal',
    ])
    expect(sortMentions(input, 'engagement').map((m) => m.id)).toEqual([
      'm-tier1-eng',
      'm-older-crisis',
      'm-newer-normal',
    ])

    expect(MENTION_SORT_LABELS.newest).toBe('Mới nhất trước')
    expect(MENTION_SORT_LABELS.crisis).toBe('Ưu tiên Rủi ro (Cấp 3 → 0)')
    expect(MENTION_SORT_LABELS.tier).toBe('Báo lớn trước (Tier 1 → 3)')
    expect(MENTION_SORT_LABELS.engagement).toBe('Tương tác cao nhất')

    // OverviewTab UI verification
    const h = React.createElement
    const html = renderToStaticMarkup(
      h(OverviewTab, {
        initialData: {
          ...SAMPLE_OVERVIEW,
          clusters: [],
          mentions: [olderCrisis, newerNormal],
        },
      }),
    )

    expect(html).toContain('aria-label="Sắp xếp luồng tin"')
    expect(html).toContain('<option value="newest" selected="">Mới nhất trước</option>')
    expect(html).toContain('Đang xếp: Mới nhất trước')
    expect(html).toContain('Điểm nóng &amp; Cụm sự vụ nổi bật')
    expect(html).toContain('1 tin rủi ro')
    expect(html).toContain('1 cụm')
    expect(html).toMatch(
      /<button[^>]*class="gaip-sl-accordion-trigger"[^>]*aria-expanded="true"[^>]*><span[^>]*class="gaip-sl-accordion-chevron"[^>]*>▾<\/span><strong>Điểm nóng &amp; Cụm sự vụ nổi bật<\/strong>/,
    )
    expect(html).not.toContain('Thu gọn ▴')
    expect(html).not.toContain('Mở rộng ▾')
    // With only 1 risk item (<= 3), all items are already visible so the filter button is hidden
    expect(html).not.toContain('Xem đủ')
    expect(html).not.toContain('Lọc toàn bộ tin rủi ro')
    expect(html).toContain('11/12/2026 · 08:45')
    expect(html).toContain('08/12/2026 · 10:00')

    // With 4 risk items (> 3), "Xem đủ 4 tin rủi ro" and "Xem thêm 1 cụm khác" buttons MUST render
    const fourRiskMentions: MentionWithOverride[] = [1, 2, 3, 4].map((idx) => ({
      ...olderCrisis,
      id: `m-risk-${idx}`,
      eventClusterId: `cl-risk-${idx}`,
      title: `Sự vụ rủi ro số ${idx}`,
      crisisLevel: 2,
      sentiment: 'negative',
    }))
    const htmlFourRisks = renderToStaticMarkup(
      h(OverviewTab, {
        initialData: {
          ...SAMPLE_OVERVIEW,
          clusters: [],
          mentions: [...fourRiskMentions, newerNormal],
        },
      }),
    )
    expect(htmlFourRisks).toContain('Điểm nóng &amp; Cụm sự vụ nổi bật')
    expect(htmlFourRisks).toContain('4 tin rủi ro')
    expect(htmlFourRisks).toContain('4 cụm')
    expect(htmlFourRisks).toContain('Xem đủ 4 tin rủi ro')
    expect(htmlFourRisks).toContain('Xem thêm 1 cụm khác')

    // Inside "Luồng tin bài chi tiết", the newer Cấp 0 article appears strictly before the older Cấp 1 article
    const feedSection = html.slice(html.indexOf('Luồng tin bài chi tiết'))
    expect(feedSection.indexOf('Tin mới Cấp 0 ngày 11/12')).toBeGreaterThan(-1)
    expect(feedSection.indexOf('Sự vụ cũ Cấp 1 ngày 08/12')).toBeGreaterThan(-1)
    expect(feedSection.indexOf('Tin mới Cấp 0 ngày 11/12')).toBeLessThan(
      feedSection.indexOf('Sự vụ cũ Cấp 1 ngày 08/12'),
    )
  })

  it('renders unified collapsible Hotspots/Clusters card with zero duplicates, progressive disclosure, and unanalyzed excerpts', () => {
    const h = React.createElement
    const cap1Title = 'Phản ánh Cấp 1 xuất hiện đồng thời ở mentions và clusters'
    const cap1Mention: MentionWithOverride = {
      ...SAMPLE_MENTION,
      id: 'm-cap1-dup',
      title: cap1Title,
      crisisLevel: 1,
      sentiment: 'negative',
      eventClusterId: 'cl-cap1-dup',
      summary: 'Bài viết Cấp 1 cần theo dõi sát.',
    }
    const pendingMention: MentionWithOverride = {
      ...SAMPLE_MENTION,
      id: 'm-pending-snippet',
      title: 'Tin mới chưa phân tích AI',
      content: 'Đoạn trích&nbsp;&nbsp;nội dung chứa từ khóa   Sun Group tại Phú Quốc để người dùng thấy ngay ngữ cảnh khớp từ khóa.',
      analysisStatus: 'pending',
      sentiment: null,
      crisisLevel: 0,
      summary: null,
    }
    const extraClusters = [1, 2, 3, 4].map((idx) => ({
      ...SAMPLE_OVERVIEW.clusters[0]!,
      clusterId: `cl-normal-${idx}`,
      title: `Cụm tin bình thường số ${idx}`,
      crisisLevel: 0 as const,
      sentiment: 'positive' as const,
      mentionIds: [`m-norm-${idx}`],
    }))

    const html = renderToStaticMarkup(
      h(OverviewTab, {
        initialData: {
          ...SAMPLE_OVERVIEW,
          clusters: [
            {
              ...SAMPLE_OVERVIEW.clusters[0]!,
              clusterId: 'cl-cap1-dup',
              title: cap1Title,
              crisisLevel: 1,
              sentiment: 'negative',
              mentionIds: ['m-cap1-dup'],
            },
            ...extraClusters,
          ],
          mentions: [cap1Mention, pendingMention],
        },
      }),
    )

    // Single unified card header with clean accordion trigger button, inline chevron, and pills
    expect(html).toContain('Điểm nóng &amp; Cụm sự vụ nổi bật')
    expect(html).not.toContain('Tin cần chú ý / Rủi ro')
    expect(html).not.toContain('Cụm sự vụ nổi bật (')
    expect(html).toMatch(
      /<button[^>]*class="gaip-sl-accordion-trigger"[^>]*aria-expanded="true"[^>]*><span[^>]*class="gaip-sl-accordion-chevron"[^>]*>▾<\/span><strong>Điểm nóng &amp; Cụm sự vụ nổi bật<\/strong>/,
    )
    expect(html).not.toContain('Thu gọn ▴')
    expect(html).not.toContain('Mở rộng ▾')
    expect(html).toContain('1 tin rủi ro')
    expect(html).toContain('5 cụm')
    expect(html).toContain('Xem thêm 2 cụm khác')

    // Zero duplicate cards inside the unified hotspots section (before detail feed)
    const hotspotsStart = html.indexOf('Điểm nóng &amp; Cụm sự vụ nổi bật')
    const feedStart = html.indexOf('Luồng tin bài chi tiết')
    expect(hotspotsStart).toBeGreaterThan(-1)
    expect(feedStart).toBeGreaterThan(hotspotsStart)
    const hotspotsSection = html.slice(hotspotsStart, feedStart)
    const cap1Occurrences = hotspotsSection.split(cap1Title).length - 1
    expect(cap1Occurrences).toBe(1)

    // Progressive disclosure: top 3 shown, 4th and 5th hidden until expanded
    expect(hotspotsSection).toContain('Cụm tin bình thường số 1')
    expect(hotspotsSection).toContain('Cụm tin bình thường số 2')
    expect(hotspotsSection).not.toContain('Cụm tin bình thường số 3')
    expect(hotspotsSection).not.toContain('Cụm tin bình thường số 4')

    // Context snippet rendered on unanalyzed mention card with &nbsp; & extra whitespace cleaned
    const feedSection = html.slice(feedStart)
    expect(feedSection).toContain('Đoạn trích nội dung chứa từ khóa Sun Group tại Phú Quốc')
    expect(feedSection).not.toContain('&nbsp;')

    // Interactive toggle: clicking the accordion header button toggles aria-expanded and inline chevron (▾ <-> ▸)
    const states: unknown[] = []
    let hookCursor = 0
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
      useEffect: () => {},
      useCallback: (fn: unknown) => fn,
      useMemo: (fn: () => unknown) => fn(),
      useRef: (init: unknown) => ({ current: init }),
    }
    const mockJsx = {
      jsx: (type: unknown, props: Record<string, unknown> | null) => ({
        type,
        props,
        children: props && 'children' in props ? [props.children] : [],
      }),
      jsxs: (type: unknown, props: Record<string, unknown> | null) => ({
        type,
        props,
        children: props && Array.isArray(props.children) ? props.children : [],
      }),
      Fragment: Symbol('Fragment'),
    }

    const { plugin } = loadBuiltClientBundle(mockReact, mockJsx)
    const overviewProps = {
      initialData: {
        ...SAMPLE_OVERVIEW,
        clusters: [
          {
            ...SAMPLE_OVERVIEW.clusters[0]!,
            clusterId: 'cl-cap1-dup',
            title: cap1Title,
            crisisLevel: 1,
            sentiment: 'negative',
            mentionIds: ['m-cap1-dup'],
          },
          ...extraClusters,
        ],
        mentions: [cap1Mention, pendingMention],
      },
    }

    const renderOverview = (): VNode => {
      hookCursor = 0
      return plugin.OverviewTab(overviewProps) as VNode
    }

    const expandedTree = renderOverview()
    const expandedTriggers = collectNodes(
      expandedTree,
      (n) => n.type === 'button' && n.props?.className === 'gaip-sl-accordion-trigger',
    )
    expect(expandedTriggers).toHaveLength(1)
    expect(expandedTriggers[0]!.props?.['aria-expanded']).toBe(true)
    expect(flattenText(expandedTriggers[0]!)).toContain('▾Điểm nóng & Cụm sự vụ nổi bật')
    expect(flattenText(expandedTree)).toContain('Xem thêm 2 cụm khác')
    expect(flattenText(expandedTree)).not.toContain('Thu gọn ▴')
    expect(flattenText(expandedTree)).not.toContain('Mở rộng ▾')

    // Click to collapse
    ;(expandedTriggers[0]!.props!.onClick as () => void)()
    const collapsedTree = renderOverview()
    const collapsedTriggers = collectNodes(
      collapsedTree,
      (n) => n.type === 'button' && n.props?.className === 'gaip-sl-accordion-trigger',
    )
    expect(collapsedTriggers).toHaveLength(1)
    expect(collapsedTriggers[0]!.props?.['aria-expanded']).toBe(false)
    expect(flattenText(collapsedTriggers[0]!)).toContain('▸Điểm nóng & Cụm sự vụ nổi bật')
    expect(flattenText(collapsedTree)).not.toContain('Xem thêm 2 cụm khác')
    expect(flattenText(collapsedTree)).not.toContain('Thu gọn ▴')
    expect(flattenText(collapsedTree)).not.toContain('Mở rộng ▾')

    // Click to expand again
    ;(collapsedTriggers[0]!.props!.onClick as () => void)()
    const reExpandedTree = renderOverview()
    const reExpandedTriggers = collectNodes(
      reExpandedTree,
      (n) => n.type === 'button' && n.props?.className === 'gaip-sl-accordion-trigger',
    )
    expect(reExpandedTriggers[0]!.props?.['aria-expanded']).toBe(true)
    expect(flattenText(reExpandedTriggers[0]!)).toContain('▾Điểm nóng & Cụm sự vụ nổi bật')
    expect(flattenText(reExpandedTree)).toContain('Xem thêm 2 cụm khác')
  })

  it('ships v0.4.0 Motion Design System CSS keyframes, prefers-reduced-motion, and SSR-safe motion components across all tabs and slots', () => {
    // 1. Verify core motion keyframes & reduced-motion accessibility rule in styles.ts
    for (const token of [
      '@keyframes gaip-pulse-ring',
      '@keyframes gaip-crisis-beacon',
      '@keyframes gaip-tab-enter',
      '@keyframes gaip-stagger-in',
      '@keyframes gaip-shimmer',
      '@keyframes gaip-radar-sweep',
      '@keyframes gaip-radar-ping',
      '@keyframes gaip-ai-bar',
      '@keyframes gaip-bar-grow',
      '@keyframes gaip-line-draw',
      '@keyframes gaip-pop-in',
      '@keyframes gaip-flash-up',
      '@keyframes gaip-flash-down',
      '@keyframes gaip-drawer-in',
      '@keyframes gaip-toast-in',
      '@media (prefers-reduced-motion: reduce)',
    ]) {
      expect(DASHBOARD_CSS).toContain(token)
    }

    const h = React.createElement

    // 2. SSR-safe Motion primitives
    const skeletonHtml = renderToStaticMarkup(h(DashboardSkeleton))
    expect(skeletonHtml).toContain('data-gaip-skeleton="dashboard"')
    expect(skeletonHtml).toContain('gaip-skeleton')

    const radarHtml = renderToStaticMarkup(
      h(RadarSweepSpinner, { label: 'Đang quét độ lan truyền vụ việc...' }),
    )
    expect(radarHtml).toContain('data-gaip-radar-spinner="true"')
    expect(radarHtml).toContain('gaip-radar-sweep')
    expect(radarHtml).toContain('gaip-radar-ping')
    expect(radarHtml).toContain('Đang quét độ lan truyền vụ việc...')

    const healthNumHtml = renderToStaticMarkup(
      h(AnimatedNumber, { value: 82, suffix: '/100', flashOnChange: true }),
    )
    expect(healthNumHtml).toContain('82/100')

    const spikeNumHtml = renderToStaticMarkup(
      h(AnimatedNumber, { value: 2.4, decimals: 1, suffix: 'x' }),
    )
    expect(spikeNumHtml).toContain('2.4x')

    const spinnerHtml = renderToStaticMarkup(h(SpinnerIcon))
    expect(spinnerHtml).toContain('gaip-spinner')

    // 3. OverviewTab loading skeleton + populated motion classes
    const ovLoadingHtml = renderToStaticMarkup(h(OverviewTab))
    expect(ovLoadingHtml).toContain('data-gaip-skeleton="dashboard"')

    const ovPopulatedHtml = renderToStaticMarkup(h(OverviewTab, { initialData: SAMPLE_OVERVIEW }))
    expect(ovPopulatedHtml).toContain('gaip-live-dot')
    expect(ovPopulatedHtml).toContain('gaip-chart-bar')
    expect(ovPopulatedHtml).toContain('gaip-chart-line')
    expect(ovPopulatedHtml).toContain('gaip-sentiment-seg')
    expect(ovPopulatedHtml).toContain('gaip-collapsible')
    expect(ovPopulatedHtml).toContain('gaip-stagger-item')
    expect(ovPopulatedHtml).toContain('82/100')

    // 4. ActionsTab animated checklist, branch transition, and CrisisAlertToast / OpenCasesBadge
    const actHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'close',
        initialCases: [SAMPLE_CASE],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(actHtml).toContain('gaip-tab-panel')
    expect(actHtml).toContain('gaip-checklist-item')
    expect(actHtml).toContain('gaip-check-box')
    expect(actHtml).toContain('gaip-check-tick')
    expect(actHtml).toContain('gaip-check-text')

    const repHtml = renderToStaticMarkup(h(ReportTab, { initialReport: SAMPLE_REPORT }))
    expect(repHtml).toContain('gaip-tab-panel')

    const srcHtml = renderToStaticMarkup(
      h(SourcesTab, { initialWatchlists: [SAMPLE_WATCHLIST] }),
    )
    expect(srcHtml).toContain('Phú Quốc &amp; APEC 2027')

    const badgeHtml = renderToStaticMarkup(h(OpenCasesBadge, { initialCount: 3 }))
    expect(badgeHtml).toContain('gaip-crisis-beacon')
    expect(badgeHtml).toContain('3')

    const dashboardHtml = renderToStaticMarkup(h(SocialListeningDashboard, { initialTab: 'overview' }))
    expect(dashboardHtml).toContain('gaip-tab-panel')
    expect(dashboardHtml).toContain('gaip-sl-tabs')

    const sampleAlert: AlertHistoryRecord = {
      alertId: 'al-motion',
      clusterId: 'cl-crisis',
      level: 3,
      title: 'Cảnh báo khẩn cấp motion',
      summary: 'Kiểm tra hiệu ứng spring toast.',
      sentAt: '2026-12-11T09:00:00+07:00',
      channel: 'in_app',
      dedupKey: 'cl-crisis:3',
      mentionIds: ['m2'],
    }
    const toastHtml = renderToStaticMarkup(h(CrisisAlertToast, { initialAlerts: [sampleAlert] }))
    expect(toastHtml).toContain('gaip-toast-card')
    expect(toastHtml).toContain('gaip-crisis-beacon')
  })

  it('ships v0.4.1 dual-theme tokens, custom selects, hidden tab scrollbar, full-width sentiment bar, formatted Spread Radar timestamps, and unified form/row layouts', () => {
    // 1. CSS tokens & controls in styles.ts
    expect(DASHBOARD_CSS).toContain('body[data-ds-dark-theme]')
    expect(DASHBOARD_CSS).toContain('html[data-sg-style-dark]')
    expect(DASHBOARD_CSS).toContain('--sl-select-chevron:')
    expect(DASHBOARD_CSS).toContain('appearance: none;')
    expect(DASHBOARD_CSS).toContain('padding: 0 32px 0 11px;')
    expect(DASHBOARD_CSS).toContain('.gaip-sl-select option')
    expect(DASHBOARD_CSS).toContain('scrollbar-width: none;')
    expect(DASHBOARD_CSS).toContain('grid-template-columns: repeat(4, minmax(0, 1fr));')

    const h = React.createElement

    // 2. SentimentBreakdownBar uses full-width .gaip-sl-sentiment-bar flex bar, not fixed-viewBox SVG
    const ovHtml = renderToStaticMarkup(h(OverviewTab, { initialData: SAMPLE_OVERVIEW }))
    expect(ovHtml).toContain('gaip-sl-sentiment-bar')
    expect(ovHtml).toContain('gaip-sentiment-seg')

    // 3. ActionsTab Spread Radar formats scannedAt via formatVnDateTime and avoids hardcoded Light-only hex colors
    const radarCase: IncidentCase = {
      ...SAMPLE_CASE,
      drafts: [
        {
          id: 'draft-radar-v041',
          kind: 'spread_radar',
          createdAt: '2026-12-11T08:27:00.000Z',
          data: {
            caseId: SAMPLE_CASE.id,
            scannedAt: '2026-12-11T08:27:00.000Z',
            keywordsUsed: ['Phú Quốc'],
            totalRelated: 2,
            alreadyLinkedCount: 1,
            newlyDiscoveredCount: 1,
            tierBreakdown: { tier1: 1, tier2: 1, tier3: 0 },
            channelBreakdown: { press: 2, social: 0 },
            trend: 'rising',
            trendReason: 'Tăng nhẹ trên báo chí.',
            matchedMentions: [],
          },
        },
      ],
    }
    const actRadarHtml = renderToStaticMarkup(
      h(ActionsTab, {
        initialBranch: 'crisis',
        initialStep: 'press',
        initialCases: [radarCase],
        initialMentions: [SAMPLE_MENTION],
      }),
    )
    expect(actRadarHtml).toContain('Quét lúc 11/12/2026 · 15:27')
    expect(actRadarHtml).not.toContain('2026-12-11T08:27')

    const actionsSrc = readFileSync(resolve(import.meta.dirname, '../src/client/tabs/ActionsTab.tsx'), 'utf8')
    const configSrc = readFileSync(resolve(import.meta.dirname, '../src/client/slots/ConfigForm.tsx'), 'utf8')
    for (const hex of ['#b45309', '#b91c1c', '#047857', '#c2410c', '#475569']) {
      expect(actionsSrc).not.toContain(hex)
      expect(configSrc).not.toContain(hex)
    }

    // 4. SourcesTab renders .gaip-sl-wl-form & .gaip-sl-wl-row, and ConfigForm uses .gaip-sl-input
    const srcHtml = renderToStaticMarkup(
      h(SourcesTab, {
        initialWatchlists: [SAMPLE_WATCHLIST],
        initialEnabledSources: ['rss_news', 'apify'],
      }),
    )
    expect(srcHtml).toContain('gaip-sl-wl-form')
    expect(srcHtml).toContain('gaip-sl-wl-row')
    expect(srcHtml).toContain('gaip-sl-wl-actions')
    expect(srcHtml).toContain('gaip-sl-input')

    // 5. ReportTab uses two-row toolbar, active preset pill, and right-aligned numeric cells
    const repHtml = renderToStaticMarkup(h(ReportTab, { initialReport: SAMPLE_REPORT }))
    expect(repHtml).toContain('gaip-sl-report-toolbar')
    expect(repHtml).toContain('gaip-sl-report-toolbar-row')
    expect(repHtml).toContain('gaip-sl-btn-active')
    expect(repHtml).toContain('gaip-sl-num')
  })

  it('keeps small coloured text at WCAG AA 4.5:1 on tinted light and dark surfaces', () => {
    type Rgba = [number, number, number, number]
    const parse = (value: string): Rgba => {
      if (value.startsWith('#')) {
        const hex = value.slice(1)
        return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(1) as Rgba
      }
      return value.slice(value.indexOf('(') + 1, -1).split(',').map(Number) as Rgba
    }
    const over = (top: Rgba, base: Rgba): Rgba =>
      [0, 1, 2].map((i) => top[i]! * top[3] + base[i]! * (1 - top[3])).concat(1) as Rgba
    const luminance = (c: Rgba): number => {
      const [r, g, b] = [0, 1, 2].map((i) => {
        const v = c[i]! / 255
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ratio = (a: Rgba, b: Rgba): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi! + 0.05) / (lo! + 0.05)
    }
    const darkStart = DASHBOARD_CSS.indexOf('body[data-ds-dark-theme],')
    const themes = [
      // Light page base is deliberately darker than any shipped light theme.
      { css: DASHBOARD_CSS.slice(0, darkStart), base: '#e8e6e1' },
      { css: DASHBOARD_CSS.slice(darkStart, DASHBOARD_CSS.indexOf('.gaip-sl-root {\n  box-sizing')), base: '#191714' },
    ]
    for (const theme of themes) {
      const token = (name: string): Rgba => {
        const found = new RegExp(`--sl-${name}: (#[0-9a-f]{6}|rgba\\([^)]*\\));`).exec(theme.css)
        expect(found, name).not.toBeNull()
        return parse(found![1]!)
      }
      // card surface, then a hovered nested row
      const surface = over(token('surface-hover'), over(token('surface'), parse(theme.base)))
      for (const tone of ['ok', 'warn', 'orange', 'danger', 'info', 'sky', 'purple', 'neutral', 'accent']) {
        const tint = over(token(`${tone}-bg`), surface)
        expect(ratio(token(tone), tint), `${theme.base} ${tone}`).toBeGreaterThanOrEqual(4.5)
      }
      const selected = over(token('accent-bg'), surface)
      expect(ratio(token('link'), selected), `${theme.base} link`).toBeGreaterThanOrEqual(4.5)
    }
    expect(DASHBOARD_CSS).toContain('color: var(--sl-link) !important;')
  })

  it('shows dd/MM/yyyy for stored report titles and dd/MM on the trend axis, with a wrapping report table', () => {
    const h = React.createElement
    const html = renderToStaticMarkup(
      h(ReportTab, {
        initialReport: {
          ...SAMPLE_REPORT,
          digests: [
            {
              id: 'digest-old',
              title: 'Báo cáo Lãnh đạo (2026-12-04 → 2026-12-10)',
              dateFrom: '2026-12-04',
              dateTo: '2026-12-10',
              generatedAt: '2026-12-10T09:00:00+07:00',
              totalArticles: 3,
              markdown: '# stored',
              html: '',
              reportMeta: {},
            },
          ],
        },
      }),
    )
    expect(html).toContain('Báo cáo Lãnh đạo (04/12/2026 → 10/12/2026)')
    expect(html).not.toContain('(2026-12-04')

    const ovHtml = renderToStaticMarkup(h(OverviewTab, { initialData: SAMPLE_OVERVIEW }))
    expect(ovHtml).not.toMatch(/>\d{2}-\d{2}</)
    expect(ovHtml).toMatch(/>\d{2}\/\d{2}</)

    const headerRule = /\.gaip-sl-table th \{[^}]*\}/.exec(DASHBOARD_CSS)![0]
    expect(headerRule).not.toContain('nowrap')
  })
})
