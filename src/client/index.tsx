import React, { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCases } from './api.ts'
import { createConfigComponent } from './slots/ConfigForm.tsx'
import { CrisisAlertToast } from './slots/CrisisToast.tsx'
import { DailyPressReportCard, QueryMentionsCard } from './slots/ToolCards.tsx'
import { mountDashboardStyles } from './styles.ts'
import { ActionsTab } from './tabs/ActionsTab.tsx'
import { OverviewTab } from './tabs/OverviewTab.tsx'
import { ReportTab } from './tabs/ReportTab.tsx'
import { SourcesTab } from './tabs/SourcesTab.tsx'
import type { ActionNavigationTarget, ClientContext, DashboardTabId } from './types.ts'
import {
  isEnglishLocale,
  notifyOpenCasesCount,
  PANEL_ID,
  PKG_NAME,
  subscribeOpenCasesCount,
} from './utils.ts'

export const inject = ['slots', 'remote', 'remote.credentials'] as const

export { DailyTrendChart, SentimentBreakdownBar } from './components/Charts.tsx'
export {
  AnimatedNumber,
  DashboardSkeleton,
  RadarSweepSpinner,
  SpinnerIcon,
  useCountUp,
} from './components/Motion.tsx'
export {
  DetailSkeleton,
  DraftSkeleton,
  ListSkeleton,
  ReportSkeleton,
  SourceGridSkeleton,
  WatchlistSkeleton,
} from './components/Skeletons.tsx'
export { DASHBOARD_CSS } from './styles.ts'
export { ConfigEditorView, ConfigSummaryView, createConfigComponent } from './slots/ConfigForm.tsx'
export { CrisisAlertToast } from './slots/CrisisToast.tsx'
export { DailyPressReportCard, QueryMentionsCard } from './slots/ToolCards.tsx'
export { ActionsTab, resolveChecklistAction } from './tabs/ActionsTab.tsx'
export { OverviewTab } from './tabs/OverviewTab.tsx'
export { ReportTab } from './tabs/ReportTab.tsx'
export { SourcesTab } from './tabs/SourcesTab.tsx'
export {
  formatVnDate,
  formatVnDateTime,
  MENTION_SORT_LABELS,
  openInChat,
  safeHttpUrl,
  safeText,
  sortMentions,
  unwrapRemoteResult,
} from './utils.ts'
export type { MentionSortMode } from './utils.ts'

export function RadarNavIcon({
  size = 18,
  active = false,
}: {
  size?: number
  active?: boolean
}): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.1 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" strokeOpacity={active ? 0.95 : 0.72} />
      <circle cx="12" cy="12" r="5" strokeOpacity={0.65} />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <path d="M12 12L18.4 5.6" />
    </svg>
  )
}

export interface OpenCasesBadgeProps {
  wide?: boolean
  active?: boolean
  initialCount?: number
}

export function OpenCasesBadge({ initialCount }: OpenCasesBadgeProps): React.ReactElement | null {
  const [count, setCount] = useState<number>(initialCount ?? 0)

  useEffect(() => {
    if (initialCount !== undefined) return undefined
    const unsubscribe = subscribeOpenCasesCount(setCount)
    const ac = new AbortController()
    const load = async () => {
      try {
        const list = await fetchCases(ac.signal)
        const openHigh = list.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
        setCount(openHigh)
      } catch (_err) {
        // Silent ignore when sidebar badge polls before backend is ready
      }
    }
    void load()
    const timer =
      typeof setInterval === 'function'
        ? setInterval(() => {
            void load()
          }, 60000)
        : undefined
    return () => {
      unsubscribe()
      ac.abort()
      if (timer !== undefined) clearInterval(timer)
    }
  }, [initialCount])

  if (count <= 0) return null

  return (
    <span
      className="gaip-sl-sidebar-badge gaip-crisis-beacon"
      title={`${count} sự vụ cấp cao đang mở`}
      aria-label={`${count} sự vụ cấp cao đang mở`}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

export interface SocialListeningDashboardProps {
  ctx?: ClientContext
  initialTab?: DashboardTabId
}

export function SocialListeningDashboard({
  ctx,
  initialTab = 'overview',
}: SocialListeningDashboardProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<DashboardTabId>(initialTab)
  const [actionTarget, setActionTarget] = useState<ActionNavigationTarget | null>(null)
  const [openCasesCount, setOpenCasesCount] = useState<number>(0)
  const tabRefs = useRef<Partial<Record<DashboardTabId, HTMLButtonElement | null>>>({})
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null)

  useEffect(() => {
    const updateIndicator = () => {
      const btn = tabRefs.current[activeTab]
      if (!btn) return
      setIndicator({ left: btn.offsetLeft, width: btn.offsetWidth })
    }
    updateIndicator()
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', updateIndicator)
      return () => window.removeEventListener('resize', updateIndicator)
    }
    return undefined
  }, [activeTab, openCasesCount])

  const handleOpenCasesChange = useCallback((count: number) => {
    setOpenCasesCount(count)
    notifyOpenCasesCount(count)
  }, [])

  const handleNavigateAction = useCallback((target: ActionNavigationTarget) => {
    setActionTarget(target)
    setActiveTab('actions')
  }, [])

  const tabs: Array<{ id: DashboardTabId; label: string; badge?: number }> = [
    { id: 'overview', label: 'Tổng quan & Luồng tin' },
    {
      id: 'actions',
      label: 'Xử lý Sự vụ & Tương tác MXH',
      badge: openCasesCount > 0 ? openCasesCount : undefined,
    },
    { id: 'report', label: 'Báo cáo Lãnh đạo & Quý' },
    { id: 'sources', label: 'Từ khóa, Nguồn & Khóa API' },
  ]

  return (
    <div className="gaip-sl-root" data-gaip-sl-dashboard="root">
      <div className="gaip-sl-container">
        <div className="gaip-sl-topbar">
          <div className="gaip-sl-title-group">
            <h1 className="gaip-sl-title">Trung tâm Lắng nghe Mạng xã hội &amp; Báo chí</h1>
            <span className="gaip-sl-subtitle">
              Theo dõi dư luận Phú Quốc &amp; APEC theo thời gian thực · Xử lý khủng hoảng, Social Care &amp; Cơ hội PR trên GenAI Platform
            </span>
          </div>
        </div>

        <div
          className="gaip-sl-tabs"
          role="tablist"
          aria-label="Điều hướng Trung tâm Lắng nghe MXH"
          data-has-indicator={indicator !== null}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el
              }}
              type="button"
              role="tab"
              className="gaip-sl-tab"
              aria-selected={activeTab === tab.id}
              data-active={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="gaip-sl-sidebar-badge gaip-crisis-beacon">{tab.badge}</span>
              ) : null}
            </button>
          ))}
          {indicator ? (
            <span
              className="gaip-tab-indicator"
              aria-hidden="true"
              style={{
                width: `${indicator.width}px`,
                transform: `translateX(${indicator.left}px)`,
              }}
            />
          ) : null}
        </div>

        <div key={activeTab} className="gaip-tab-panel">
          {activeTab === 'overview' ? (
            <OverviewTab
              ctx={ctx}
              onNavigateAction={handleNavigateAction}
              onOpenCasesChange={handleOpenCasesChange}
            />
          ) : null}

          {activeTab === 'actions' ? (
            <ActionsTab
              ctx={ctx}
              navigationTarget={actionTarget}
              onOpenCasesChange={handleOpenCasesChange}
            />
          ) : null}

          {activeTab === 'report' ? <ReportTab ctx={ctx} /> : null}

          {activeTab === 'sources' ? <SourcesTab ctx={ctx} /> : null}
        </div>
      </div>
    </div>
  )
}

export function apply(ctx: ClientContext): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => mountDashboardStyles(), 'social-listening: dashboard styles')
  } else {
    mountDashboardStyles()
  }

  const DashboardPage = () => React.createElement(SocialListeningDashboard, { ctx })
  const ConfigPage = createConfigComponent(ctx)
  const ToastOverlay = () => React.createElement(CrisisAlertToast, { ctx })

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: PANEL_ID,
      },
      DashboardPage,
    ),
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 26,
        label: () => (isEnglishLocale(ctx) ? 'Social Listening' : 'Lắng nghe MXH'),
      },
      RadarNavIcon,
    ),
  )

  ctx.slots.inject('sidebar.panellist.trailing', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist.trailing',
        id: PANEL_ID,
      },
      OpenCasesBadge,
    ),
  )

  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register(
      {
        name: 'shell.overlay',
        id: 'social-listening.crisis-toast',
      },
      ToastOverlay,
    ),
  )

  ctx.slots.inject('plugins.bundle.config', () =>
    ctx.slots.register(
      {
        name: 'plugins.bundle.config',
        key: PKG_NAME,
      },
      ConfigPage,
    ),
  )

  ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register(
      {
        name: 'tool.call.toolview',
        key: 'listening_query_mentions',
      },
      QueryMentionsCard,
    )
    yield ctx.slots.register(
      {
        name: 'tool.call.toolview',
        key: 'listening_daily_press_report',
      },
      DailyPressReportCard,
    )
  })
}
