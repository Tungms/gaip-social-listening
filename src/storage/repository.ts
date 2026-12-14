import type { HealthSignalGroup } from '../pipeline/health-score.ts'
import type {
  AnalysisStatus,
  CaseListFilter,
  ChannelType,
  CrisisLevel,
  MentionRecord,
  MetricSource,
  PublisherTier,
  Sentiment,
  WorkflowStateStore,
} from '../types.ts'

export type { CaseListFilter, WorkflowStateStore }

export interface UpsertSummary {
  inserted: number
  updated: number
  deduplicated: number
  pendingIds: string[]
}

export interface AnalysisUpdate {
  id: string
  isRelevant: boolean
  isOldRecycled: boolean
  sentiment: Sentiment
  crisisLevel: CrisisLevel
  topic: string
  eventClusterId?: string | null
  summary: string
}

export interface MentionQueryFilter {
  dateFrom?: string
  dateTo?: string
  channelType?: ChannelType
  sentiment?: Sentiment
  minCrisisLevel?: CrisisLevel
  onlyRelevant?: boolean
  excludeOldRecycled?: boolean
  analysisStatus?: AnalysisStatus
  topic?: string
  search?: string
  limit?: number
}

export interface MentionQueryStats {
  totalMatched: number
  positive: number
  neutral: number
  negative: number
  pending: number
  maxCrisisLevel: CrisisLevel
}

export interface MentionQueryResult {
  items: MentionRecord[]
  stats: MentionQueryStats
}

export interface DailyPressReportOptions {
  dateFrom: string
  dateTo: string
  keywords?: string[]
  includeUnanalyzed?: boolean
  excludeDateUncertain?: boolean
  channelType?: 'press' | 'social' | 'all'
}

export interface DailyPressReportRow {
  publishedDate: string
  totalArticles: number
  pressArticles: number
  socialMentions: number
  positive: number
  neutral: number
  negative: number
  unanalyzed: number
  readCountTotal: number | null
  engagementTotal: number
  tier1Count: number
  tier2Count: number
  tier3Count: number
  metricSources: MetricSource[]
}

export interface EventClusterSummary {
  clusterId: string
  articleCount: number
  publishedDate: string
  title: string
  publisher: string
  publisherTier: PublisherTier
  url: string
  sentiment: Sentiment | null
  crisisLevel: CrisisLevel
  topic: string | null
  summary: string | null
  engagementTotal: number
  readCount: number | null
}

export interface DailyPressReport {
  dateFrom: string
  dateTo: string
  includeUnanalyzed: boolean
  totals: {
    totalArticles: number
    pressArticles: number
    socialMentions: number
    positive: number
    neutral: number
    negative: number
    readCountTotal: number | null
    engagementTotal: number
    tier1Count: number
    tier2Count: number
    tier3Count: number
    metricSources: MetricSource[]
    dateUncertainExcluded?: number
  }
  byDate: DailyPressReportRow[]
  topClusters: EventClusterSummary[]
}

export interface RecentClusterCandidate {
  id: string
  title: string
  publishedAt: string
  eventClusterId: string | null
  summary?: string | null
  content?: string | null
}

export interface MentionRepository {
  upsertMany(mentions: readonly MentionRecord[]): UpsertSummary
  getByIds(ids: readonly string[]): MentionRecord[]
  deleteByIds?(ids: readonly string[]): number
  updateMediaText(id: string, mediaText: string, contentIfEmpty?: string): boolean
  saveAnalysis(items: readonly AnalysisUpdate[]): { updated: number; highCrisisIds: string[] }
  query(filter: MentionQueryFilter): MentionQueryResult
  dailyPressReport(options: DailyPressReportOptions): DailyPressReport
  countByPublishedWindow(fromIso: string, toIso: string): number
  /** Counts every article in the window by label, without a row limit. */
  healthSignals(fromIso: string, toIso: string, separateIds: readonly string[]): HealthSignalGroup[]
  findRecentForClustering(windowStartIso: string, limit?: number): RecentClusterCandidate[]
  close(): void
}

export interface AsyncMentionRepository {
  upsertMany(mentions: readonly MentionRecord[]): Promise<UpsertSummary> | UpsertSummary
  getByIds(ids: readonly string[]): Promise<MentionRecord[]> | MentionRecord[]
  deleteByIds?(ids: readonly string[]): Promise<number> | number
  updateMediaText(id: string, mediaText: string, contentIfEmpty?: string): Promise<boolean> | boolean
  saveAnalysis(
    items: readonly AnalysisUpdate[],
  ): Promise<{ updated: number; highCrisisIds: string[] }> | { updated: number; highCrisisIds: string[] }
  query(filter: MentionQueryFilter): Promise<MentionQueryResult> | MentionQueryResult
  dailyPressReport(options: DailyPressReportOptions): Promise<DailyPressReport> | DailyPressReport
  countByPublishedWindow(fromIso: string, toIso: string): Promise<number> | number
  /** Counts every article in the window by label, without a row limit. */
  healthSignals(
    fromIso: string,
    toIso: string,
    separateIds: readonly string[],
  ): Promise<HealthSignalGroup[]> | HealthSignalGroup[]
  findRecentForClustering(
    windowStartIso: string,
    limit?: number,
  ): Promise<RecentClusterCandidate[]> | RecentClusterCandidate[]
  close(): Promise<void> | void
}
