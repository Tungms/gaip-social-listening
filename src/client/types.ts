import type {
  AlertHistoryRecord,
  BackupBundle,
  CrisisLevel,
  IncidentCase,
  MentionRecord,
  MentionSource,
  PressDigestRecord,
  Sentiment,
  SocialCareTag,
  SpreadRadarResult,
  WatchlistRecord,
} from '../types.ts'

export interface RemoteResultOk<T> {
  ok: true
  value: T
}

export interface RemoteResultErr {
  ok: false
  error?: { message?: string } | string
}

export type RemoteResult<T> = RemoteResultOk<T> | RemoteResultErr | T

export interface CredentialDescriptor {
  configured?: boolean
  writable?: boolean
  masked?: string
  source?: string
}

export interface RemoteCredentialsApi {
  describe: (refs: string[]) => Promise<RemoteResult<Record<string, CredentialDescriptor>>>
  set: (ref: string, value: string) => Promise<RemoteResult<void>>
  unset: (ref: string) => Promise<RemoteResult<void>>
}

export interface ClientLayoutService {
  selectPanel?: (panelId: string | null) => void
}

export interface ClientLocaleService {
  getLanguage?: () => string
  language?: string
  t?: (key: string) => string
}

export interface ClientUiWorkspaceService {
  startSession?: (
    workspaceId: string | undefined,
    options?: {
      prompt?: string
      clearPreviousDraft?: boolean
      whenDraftExists?: 'replace' | 'append' | 'keep'
      agentPreset?: string
    },
  ) => void
}

export interface ClientSlotsService {
  inject: (slotName: string, fn: () => unknown) => void
  register: (
    meta: {
      name: string
      key?: string
      id?: string
      order?: number
      label?: string | (() => string)
      locale?: string
    },
    component: unknown,
  ) => () => void
}

export interface ClientContext {
  slots: ClientSlotsService
  remote?: {
    credentials?: RemoteCredentialsApi
    $on?: (event: string, listener: () => void) => () => void
  }
  layout?: ClientLayoutService
  locale?: ClientLocaleService
  uiWorkspace?: ClientUiWorkspaceService
  get?: (name: string) => unknown
  effect?: (fn: () => (() => void) | void, label?: string) => void
}

export interface DailyReportRow {
  publishedDate: string
  totalArticles: number
  positive: number
  neutral: number
  negative: number
  readCountTotal: number | null
  engagementTotal: number
  tier1Count: number
  tier2Count: number
  tier3Count: number
}

export interface ReportTotals {
  totalArticles: number
  positive: number
  neutral: number
  negative: number
  tier1Count: number
  tier2Count: number
  tier3Count: number
  readCountTotal?: number | null
  engagementTotal?: number
  metricSources: string[]
}

export interface ReportTopCluster {
  clusterId: string
  publishedDate: string
  articleCount: number
  title: string
  publisher: string
  url: string
  sentiment?: Sentiment | null
  crisisLevel?: CrisisLevel
}

export interface ReportApiData {
  dateFrom: string
  dateTo: string
  channelType?: 'press' | 'social' | 'all'
  totals: ReportTotals
  byDate: DailyReportRow[]
  topClusters: ReportTopCluster[]
  dateUncertainExcluded?: number
  markdown?: string
  html?: string
  digests?: PressDigestRecord[]
  savedDigest?: PressDigestRecord
}

export interface FetchApiData {
  fetched?: number
  inserted?: number
  updated?: number
  analyzed?: number
  errors?: string[]
  message?: string
}

export interface WatchlistsApiData {
  watchlists: WatchlistRecord[]
  enabledSources?: MentionSource[]
}

export interface AlertsApiData {
  alerts: AlertHistoryRecord[]
  unreadCount?: number
  preview?: string
  webhookSent?: boolean
  message?: string
}

export interface CasesApiData {
  cases?: IncidentCase[]
  case?: IncidentCase
  deleted?: boolean
  id?: string
  radar?: SpreadRadarResult
  discoveredMentions?: MentionRecord[]
  attachedCount?: number
}

export interface BackupImportResult {
  imported?: {
    watchlists?: number
    cases?: number
    overrides?: number
    mentions?: number
    digests?: number
  }
  message?: string
}

export type DashboardTabId = 'overview' | 'actions' | 'report' | 'sources'

export type ActionBranchId = 'crisis' | 'social_care' | 'opportunity'

export interface ActionNavigationTarget {
  branch: ActionBranchId
  caseId?: string
  clusterId?: string
  mentionId?: string
}

export interface BadgeTone {
  label: string
  className: string
  bg: string
  fg: string
  border: string
}

export type SocialCareTagMap = Record<SocialCareTag, BadgeTone>

export type BackupPayload = BackupBundle
