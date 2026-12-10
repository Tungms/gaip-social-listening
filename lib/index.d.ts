import Schema from "@deepseek-ai/schemastery";
import { Context } from "@deepseek-ai/cordis";

//#region src/types.d.ts
type MentionSource = 'rss_news' | 'apify' | 'smcc' | 'socialheat';
type ChannelType = 'press' | 'social';
type PublisherTier = 1 | 2 | 3;
type MediaType = 'none' | 'image' | 'video' | 'mixed';
type MetricSource = 'smcc_views' | 'socialheat_reach' | 'social_engagement_proxy' | 'unavailable';
type AnalysisStatus = 'pending' | 'analyzed' | 'skipped';
type Sentiment = 'positive' | 'neutral' | 'negative';
type CrisisLevel = 0 | 1 | 2 | 3;
interface MentionRecord {
  id: string;
  source: MentionSource;
  channelType: ChannelType;
  publisher: string;
  publisherTier: PublisherTier;
  url: string;
  canonicalUrl: string;
  title: string;
  content: string;
  mediaType: MediaType;
  mediaText: string;
  publishedAt: string;
  publishedDate: string;
  dateUncertain: boolean;
  collectedAt: string;
  readCount: number | null;
  engagementTotal: number;
  metricSource: MetricSource;
  analysisStatus: AnalysisStatus;
  isRelevant: boolean | null;
  isOldRecycled: boolean;
  sentiment: Sentiment | null;
  crisisLevel: CrisisLevel;
  topic: string | null;
  eventClusterId: string | null;
  summary: string | null;
}
interface RawMentionInput {
  nativeId?: string;
  source: MentionSource;
  channelType: ChannelType;
  publisher: string;
  publisherTier?: PublisherTier;
  url: string;
  title: string;
  content: string;
  mediaType?: MediaType;
  mediaText?: string;
  publishedAtRaw?: string | null;
  collectedAt?: string;
  readCount?: number | null;
  engagementTotal?: number;
  metricSource?: MetricSource;
}
interface WatchlistRecord {
  id: string;
  name: string;
  keywords: string[];
  excludeKeywords: string[];
  sources: MentionSource[];
  enabled: boolean;
  crisisNegativeRatio: number;
  crisisSpikeMultiplier: number;
}
type AlertChannel = 'in_app' | 'webhook' | 'in_app+webhook';
interface AlertHistoryRecord {
  alertId: string;
  clusterId: string;
  level: CrisisLevel;
  title: string;
  summary: string;
  sentAt: string;
  channel: AlertChannel;
  dedupKey: string;
  mentionIds: string[];
}
interface PluginConfig {
  apifyTokenEnv: string;
  smccKeyEnv: string;
  socialheatKeyEnv: string;
  webhookUrlEnv: string;
  pollIntervalMinutes: number;
  enableBackgroundPoller: boolean;
  crisisNegativeThreshold: number;
  crisisSpikeMultiplier: number;
  enabledSources: MentionSource[];
  apifyActorIds: string[];
  smccBaseUrl: string;
  socialheatBaseUrl: string;
  dataDir: string;
}
//#endregion
//#region src/index.d.ts
type Config = PluginConfig;
declare const name = "gaip-social-listening";
declare const inject: readonly ["tools"];
declare const Config: Schema<PluginConfig>;
declare function apply(ctx: Context, config: PluginConfig): Promise<void>;
//#endregion
export { type AlertHistoryRecord, type ChannelType, Config, type CrisisLevel, type MentionRecord, type MentionSource, type MetricSource, type PublisherTier, type RawMentionInput, type Sentiment, type WatchlistRecord, apply, inject, name };