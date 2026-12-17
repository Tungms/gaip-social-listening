import { TregCatalog } from './tabs/TregCatalog.tsx'
import React, { useState } from 'react'
import { createConfigComponent } from './slots/ConfigForm.tsx'
import { slideDirection, SlideIndicator, type SlideDirection } from './components/Transitions.tsx'
import { CrisisAlertToast } from './slots/CrisisToast.tsx'
import { DailyPressReportCard, QueryMentionsCard, QuickBriefCard } from './slots/ToolCards.tsx'
import { mountDashboardStyles } from './styles.ts'
import { OverviewTab } from './tabs/OverviewTab.tsx'
import { ReportTab } from './tabs/ReportTab.tsx'
import { SourcesTab } from './tabs/SourcesTab.tsx'
import type { ClientContext, DashboardTabId } from './types.ts'
import { isEnglishLocale, PANEL_ID, PKG_NAME } from './utils.ts'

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
export { DailyPressReportCard, QueryMentionsCard, QuickBriefCard } from './slots/ToolCards.tsx'
export {
  buildClusterQuickView,
  buildQuickViewChatPrompt,
  buildQuickViewDigest,
  ClusterQuickView,
} from './components/ClusterQuickView.tsx'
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

export interface SocialListeningDashboardProps {
  ctx?: ClientContext
  initialTab?: DashboardTabId
}

export function SocialListeningDashboard({
  ctx,
  initialTab = 'overview',
}: SocialListeningDashboardProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<DashboardTabId>(initialTab)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [direction, setDirection] = useState<SlideDirection>('forward')

  const tabs: Array<{ id: DashboardTabId; label: string }> = [
    { id: 'overview', label: 'Tổng quan & Luồng tin' },
    { id: 'report', label: 'Báo cáo Lãnh đạo & Định kỳ' },
    { id: 'sources', label: 'Từ khóa, Nguồn & Cảnh báo' },
  ]

  const selectTab = (next: DashboardTabId) => {
    setDirection(
      slideDirection(
        tabs.findIndex((t) => t.id === activeTab),
        tabs.findIndex((t) => t.id === next),
      ),
    )
    setCatalogOpen(false)
    setActiveTab(next)
  }

  return (
    <div className="gaip-sl-root" data-gaip-sl-dashboard="root">
      <div className="gaip-sl-container">
        <div className="gaip-sl-topbar">
          <div className="gaip-sl-title-group">
            <h1 className="gaip-sl-title">Trung tâm Lắng nghe Mạng xã hội &amp; Báo chí</h1>
            <span className="gaip-sl-subtitle">
              Tổng hợp, lọc nhiễu, báo cáo &amp; cảnh báo dư luận Sun Group (toàn Tập đoàn, Phú Quốc &amp; APEC) trên báo chí và mạng xã hội
            </span>
          </div>
          <button type="button" className="gaip-sl-btn gaip-sl-btn-primary" onClick={() => setCatalogOpen(true)}>Catalog treg</button>
        </div>

        <div
          className="gaip-sl-tabs"
          role="tablist"
          aria-label="Điều hướng Trung tâm Lắng nghe MXH"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="gaip-sl-tab"
              aria-selected={activeTab === tab.id}
              data-active={activeTab === tab.id}
              onClick={() => selectTab(tab.id)}
            >
              <span>{tab.label}</span>
            </button>
          ))}
          <SlideIndicator variant="line" />
        </div>

        {catalogOpen ? <TregCatalog onClose={() => setCatalogOpen(false)} /> : <div key={activeTab} className="gaip-tab-panel" data-dir={direction}>
          {activeTab === 'overview' ? <OverviewTab ctx={ctx} /> : null}

          {activeTab === 'report' ? <ReportTab ctx={ctx} /> : null}

          {activeTab === 'sources' ? <SourcesTab ctx={ctx} /> : null}
        </div>}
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
        key: 'listening_quick_brief',
      },
      QuickBriefCard,
    )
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
