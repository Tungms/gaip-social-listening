export type MentionSource = 'rss_news' | 'apify' | 'smcc' | 'socialheat'

export type ChannelType = 'press' | 'social'

export type PublisherTier = 1 | 2 | 3

export type MediaType = 'none' | 'image' | 'video' | 'mixed'

export type MetricSource =
  | 'smcc_views'
  | 'socialheat_reach'
  | 'social_engagement_proxy'
  | 'unavailable'

export type AnalysisStatus = 'pending' | 'analyzed' | 'skipped'

export type Sentiment = 'positive' | 'neutral' | 'negative'

export type CrisisLevel = 0 | 1 | 2 | 3

export interface MentionRecord {
  id: string
  source: MentionSource
  channelType: ChannelType
  publisher: string
  publisherTier: PublisherTier
  url: string
  canonicalUrl: string
  title: string
  content: string
  mediaType: MediaType
  mediaText: string
  publishedAt: string
  publishedDate: string
  dateUncertain: boolean
  collectedAt: string
  readCount: number | null
  engagementTotal: number
  metricSource: MetricSource
  analysisStatus: AnalysisStatus
  isRelevant: boolean | null
  isOldRecycled: boolean
  sentiment: Sentiment | null
  crisisLevel: CrisisLevel
  topic: string | null
  eventClusterId: string | null
  summary: string | null
}

export interface RawMentionInput {
  nativeId?: string
  source: MentionSource
  channelType: ChannelType
  publisher: string
  publisherTier?: PublisherTier
  url: string
  title: string
  content: string
  mediaType?: MediaType
  mediaText?: string
  publishedAtRaw?: string | null
  collectedAt?: string
  readCount?: number | null
  engagementTotal?: number
  metricSource?: MetricSource
}

export interface WatchlistRecord {
  id: string
  name: string
  keywords: string[]
  excludeKeywords: string[]
  sources: MentionSource[]
  enabled: boolean
  crisisNegativeRatio: number
  crisisSpikeMultiplier: number
}

export type AlertChannel = 'in_app' | 'webhook' | 'in_app+webhook'

export interface AlertHistoryRecord {
  alertId: string
  clusterId: string
  level: CrisisLevel
  title: string
  summary: string
  sentAt: string
  channel: AlertChannel
  dedupKey: string
  mentionIds: string[]
}

export interface PluginConfig {
  apifyTokenEnv: string
  smccKeyEnv: string
  socialheatKeyEnv: string
  webhookUrlEnv: string
  pollIntervalMinutes: number
  enableBackgroundPoller: boolean
  crisisNegativeThreshold: number
  crisisSpikeMultiplier: number
  enabledSources: MentionSource[]
  apifyActorIds: string[]
  smccBaseUrl: string
  socialheatBaseUrl: string
  dataDir: string
}
