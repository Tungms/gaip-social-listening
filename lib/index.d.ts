import Schema from "@deepseek-ai/schemastery";
import { z } from "zod";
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
  readAt?: string;
}
type StorageMode = 'auto' | 'gcp' | 'local';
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
  apifyManualEnabled?: boolean;
  apifyMaxChargeUsd?: number;
  apifyTimeoutSecs?: number;
  apifyMaxItems?: number;
  smccBaseUrl: string;
  socialheatBaseUrl: string;
  dataDir: string;
  storageMode?: StorageMode;
  gcpProjectId?: string;
  gcpBigQueryDataset?: string;
  gcpLocation?: string;
  /** Brand names whose presence in an article makes a case directly relevant. */
  brandKeywords?: string[];
  /** Places tied to the brand; a match without a brand name is indirect relevance. */
  brandLocations?: string[];
}
interface StorageBackendStatus {
  mode: 'gcp' | 'local';
  mentionsBackend: 'bigquery' | 'sqlite';
  workflowBackend: 'firestore' | 'bigquery' | 'local';
  gcpProjectId?: string;
  bigQueryDataset?: string;
  fallbackReason?: string;
}
type SocialCareTag = 'normal' | 'real_customer' | 'seeding_suspect' | 'rumor';
type HandledStatus = 'new' | 'in_progress' | 'handled' | 'ignored';
interface LabelOverride {
  mentionId: string;
  isRelevant?: boolean;
  isOldRecycled?: boolean;
  sentiment?: Sentiment;
  crisisLevel?: CrisisLevel;
  topic?: string;
  summary?: string;
  socialCareTag?: SocialCareTag;
  handledStatus?: HandledStatus;
  userOverridden: boolean;
  updatedAt: string;
  note?: string;
}
interface MentionWithOverride extends MentionRecord {
  socialCareTag?: SocialCareTag;
  handledStatus?: HandledStatus;
  userOverridden?: boolean;
  overrideNote?: string;
  overrideUpdatedAt?: string;
}
type CaseStatus = 'new' | 'verifying' | 'pending_approval' | 'mitigating' | 'resolved';
interface CaseChecklistItem {
  id: string;
  window: string;
  department: string;
  action: string;
  done: boolean;
  updatedAt?: string;
}
interface CrisisPackOutput {
  incidentSummary: string;
  severityJustification: string;
  holdingStatement: string;
  qna: Array<{
    question: string;
    answer: string;
  }>;
  checklist: Array<{
    window: string;
    department: string;
    action: string;
    done: boolean;
  }>;
  spokespersonNotes: {
    say: string[];
    avoid: string[];
  };
}
type SocialCareChannel = 'facebook' | 'tiktok' | 'youtube' | 'press';
type SocialCareReplyStyle = 'public_concise' | 'empathetic_inbox' | 'neutral_fact';
interface SocialCareReplyOutput {
  sourceAssessment: {
    tag: SocialCareTag;
    confidence: number;
    rationale: string;
    recommendedHandling: string;
  };
  replies: Array<{
    style: SocialCareReplyStyle;
    label: string;
    text: string;
  }>;
}
interface OpportunityBriefOutput {
  facebookPostDraft: string;
  prAngles: Array<{
    headline: string;
    angle: string;
    targetOutletTier: string;
  }>;
  videoBrief: {
    title: string;
    durationSec: number;
    hook3s: string;
    scenes: Array<{
      beat: string;
      visual: string;
      voiceover: string;
    }>;
    keyMessage: string;
    cta: string;
  };
}
type ChecklistActionKind = 'create_watchlist' | 'exec_brief' | 'verify_email' | 'cskh_faq' | 'generic_task';
interface ChecklistActionFaqItem {
  question: string;
  answer: string;
}
interface ChecklistActionWatchlistCreated {
  id: string;
  name: string;
  keywords: string[];
  fetchedCount: number;
  insertedCount: number;
}
interface ChecklistActionOutput {
  kind: ChecklistActionKind;
  checklistItemId: string;
  dept: string;
  title: string;
  summary: string;
  contentMarkdown: string;
  copyText: string;
  emailSubject?: string;
  faqItems?: ChecklistActionFaqItem[];
  watchlistCreated?: ChecklistActionWatchlistCreated;
  generatedAt: string;
}
type SpreadRadarTrend = 'calm' | 'rising' | 'surging';
interface SpreadRadarMention {
  id: string;
  title: string;
  url: string;
  sourceName: string;
  channel: ChannelType;
  tier: PublisherTier;
  sentiment: Sentiment | null;
  publishedDate: string;
  alreadyLinked: boolean;
  snippet?: string;
}
interface SpreadRadarResult {
  caseId: string;
  scannedAt: string;
  keywordsUsed: string[];
  totalRelated: number;
  alreadyLinkedCount: number;
  newlyDiscoveredCount: number;
  tierBreakdown: {
    tier1: number;
    tier2: number;
    tier3: number;
  };
  channelBreakdown: {
    press: number;
    social: number;
  };
  trend: SpreadRadarTrend;
  trendReason: string;
  matchedMentions: SpreadRadarMention[];
}
type CaseDraft = {
  id: string;
  kind: 'crisis_pack';
  channel?: SocialCareChannel;
  createdAt: string;
  model?: string;
  data: CrisisPackOutput;
} | {
  id: string;
  kind: 'social_care_reply';
  channel?: SocialCareChannel;
  createdAt: string;
  model?: string;
  data: SocialCareReplyOutput;
} | {
  id: string;
  kind: 'opportunity_brief';
  channel?: SocialCareChannel;
  createdAt: string;
  model?: string;
  data: OpportunityBriefOutput;
} | {
  id: string;
  kind: 'checklist_action';
  checklistItemId?: string;
  channel?: SocialCareChannel;
  createdAt: string;
  model?: string;
  data: ChecklistActionOutput;
} | {
  id: string;
  kind: 'spread_radar';
  channel?: SocialCareChannel;
  createdAt: string;
  model?: string;
  data: SpreadRadarResult;
};
type CaseStep = 'triage' | 'issue' | 'press' | 'decision' | 'close';
type BrandRelevance = 'direct' | 'indirect' | 'none';
type TriageDecision = 'open' | 'watch' | 'dismiss';
/** Whether a conclusion was drawn from full article text, titles only, or both. */
type CaseTextBasis = 'full_text' | 'titles' | 'mixed';
type CaseResponseOption = 'watch' | 'prepare' | 'respond';
interface CaseTriage {
  relevance: BrandRelevance;
  reasons: string[];
  unknowns: string[];
  basis: CaseTextBasis;
  assessedAt: string;
  decision?: TriageDecision;
  dismissReason?: string;
  decidedAt?: string;
  decidedBy?: string;
}
interface CaseStatementSource {
  mentionId: string;
  /** Exact passage of the cited article that supports the statement. */
  quote: string;
}
interface CaseStatement {
  id: string;
  text: string;
  sources: CaseStatementSource[];
}
interface CaseIssue {
  statements: CaseStatement[];
  /** Model sentences whose citation could not be matched to an article; never shown as fact. */
  unsupported: string[];
  unknowns: string[];
  basis: CaseTextBasis;
  generatedAt: string;
  model?: string;
  confirmedAt?: string;
  confirmedBy?: string;
  verifier?: string;
  verifierRequestedAt?: string;
}
interface CaseDecision {
  option: CaseResponseOption;
  suggested: CaseResponseOption;
  suggestedReason: string;
  note?: string;
  decidedAt: string;
  decidedBy: string;
  /** Draft (crisis_pack) written from steps 2 and 3 for the chosen option, when requested. */
  draftId?: string;
}
interface CaseTask {
  id: string;
  title: string;
  assignee?: string;
  /** Due date, YYYY-MM-DD (Vietnam time). */
  due?: string;
  done: boolean;
  createdAt: string;
  doneAt?: string;
}
type CaseLogKind = 'created' | 'triage' | 'issue' | 'press' | 'decision' | 'task' | 'alert' | 'close' | 'reopen';
interface CaseLogEntry {
  id: string;
  at: string;
  actor: string;
  kind: CaseLogKind;
  text: string;
}
interface CaseFlow {
  /** Furthest step the case has reached; the "next action" panel describes this step. */
  step: CaseStep;
  triage?: CaseTriage;
  issue?: CaseIssue;
  /** Suggested articles the user rejected, so they are not suggested again. */
  rejectedMentionIds: string[];
  decision?: CaseDecision;
  tasks: CaseTask[];
  log: CaseLogEntry[];
  closedAt?: string;
  closedBy?: string;
  closeReason?: 'closed' | 'dismissed';
  closeSummary?: string;
}
interface IncidentCase {
  id: string;
  title: string;
  clusterId?: string;
  mentionIds: string[];
  status: CaseStatus;
  severity: CrisisLevel;
  assignee?: string;
  summary: string;
  notes?: string;
  checklist: CaseChecklistItem[];
  drafts: CaseDraft[];
  alertIds: string[];
  flow?: CaseFlow;
  createdAt: string;
  updatedAt: string;
}
interface PressDigestRecord {
  id: string;
  title: string;
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  totalArticles: number;
  markdown: string;
  html?: string;
  reportMeta: Record<string, unknown>;
}
interface BackupBundle {
  version: 2;
  exportedAt: string;
  sourceBackend: 'gcp' | 'local';
  watchlists: WatchlistRecord[];
  cases: IncidentCase[];
  overrides: LabelOverride[];
  mentions: MentionRecord[];
  digests: PressDigestRecord[];
}
interface DailyTrendPoint {
  date: string;
  total: number;
  press: number;
  social: number;
  positive: number;
  neutral: number;
  negative: number;
}
interface OverviewDateRange {
  earliestPublishedAt: string | null;
  latestPublishedAt: string | null;
  filterDateFrom: string | null;
  filterDateTo: string | null;
}
interface OverviewKpis {
  totalMentions: number;
  /** Number of mentions included in the `mentions` array of this response. */
  displayedMentions?: number;
  /** Last 7 days, independent of feed filters; `null` when too few articles are analyzed. */
  healthScore: number | null;
  healthAnalyzed: number;
  healthTotal: number;
  openHighCrisisCases: number;
  spikeRatio24h: number;
  positive: number;
  neutral: number;
  negative: number;
  pending: number;
}
interface OverviewClusterSummary {
  clusterId: string;
  title: string;
  publishedDate: string;
  articleCount: number;
  channels: ChannelType[];
  sentiment: Sentiment | null;
  crisisLevel: CrisisLevel;
  topic: string | null;
  summary: string | null;
  topUrl: string;
  topPublisher: string;
  mentionIds: string[];
  engagementTotal: number;
  caseId?: string;
}
interface OverviewResponse {
  kpis: OverviewKpis;
  dateRange?: OverviewDateRange;
  dailySeries: DailyTrendPoint[];
  clusters: OverviewClusterSummary[];
  mentions: MentionWithOverride[];
  openCasesCount: number;
  storageStatus: StorageBackendStatus;
  generatedAt: string;
}
type AiActionKind = 'crisis_pack' | 'social_care_reply' | 'opportunity_brief' | 'triage_batch' | 'checklist_action';
interface TriageBatchItemResult {
  id: string;
  isRelevant: boolean;
  isOldRecycled: boolean;
  sentiment: Sentiment;
  crisisLevel: CrisisLevel;
  topic: string;
  summary: string;
  socialCareTag?: SocialCareTag;
}
interface TriageBatchOutput {
  analyzed: number;
  skippedUserOverridden: number;
  items: TriageBatchItemResult[];
  remainingPending?: number;
}
interface AiActionRequest {
  action: AiActionKind;
  caseId?: string;
  clusterId?: string;
  mentionIds?: string[];
  channel?: SocialCareChannel;
  saveToCase?: boolean;
  maxBatchSize?: number;
  customContext?: string;
  checklistItemId?: string;
  kind?: ChecklistActionKind;
}
interface AiActionResponse {
  action: AiActionKind;
  model?: string;
  draft?: CaseDraft;
  crisisPack?: CrisisPackOutput;
  socialCareReply?: SocialCareReplyOutput;
  opportunityBrief?: OpportunityBriefOutput;
  triageBatch?: TriageBatchOutput;
  checklistOutput?: ChecklistActionOutput;
  case?: IncidentCase;
  savedToCaseId?: string;
}
//#endregion
//#region src/index.d.ts
type Config = PluginConfig;
declare const name = "gaip-social-listening";
declare const inject: readonly ["tools"];
declare const Config: Schema<Schemastery.ObjectS<NoInfer<{
  apifyTokenEnv: Schema<string, string, "defined">;
  smccKeyEnv: Schema<string, string, "defined">;
  socialheatKeyEnv: Schema<string, string, "defined">;
  webhookUrlEnv: Schema<string, string, "defined">;
  pollIntervalMinutes: Schema<number, number, "volatile-defined">;
  enableBackgroundPoller: Schema<boolean, boolean, "volatile-defined">;
  crisisNegativeThreshold: Schema<number, number, "defined">;
  crisisSpikeMultiplier: Schema<number, number, "defined">;
  enabledSources: Schema<MentionSource[], MentionSource[], "defined">;
  apifyActorIds: Schema<string[], string[], "defined">;
  apifyManualEnabled: Schema<boolean, boolean, "defined">;
  apifyMaxChargeUsd: Schema<number, number, "defined">;
  apifyTimeoutSecs: Schema<number, number, "defined">;
  apifyMaxItems: Schema<number, number, "defined">;
  smccBaseUrl: Schema<string, string, "defined">;
  socialheatBaseUrl: Schema<string, string, "defined">;
  dataDir: Schema<string, string, "defined">;
  storageMode: Schema<StorageMode, StorageMode, "defined">;
  gcpProjectId: Schema<string, string, "defined">;
  gcpBigQueryDataset: Schema<string, string, "defined">;
  gcpLocation: Schema<string, string, "defined">;
  brandKeywords: Schema<string[], string[], "defined">;
  brandLocations: Schema<string[], string[], "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  apifyTokenEnv: Schema<string, string, "defined">;
  smccKeyEnv: Schema<string, string, "defined">;
  socialheatKeyEnv: Schema<string, string, "defined">;
  webhookUrlEnv: Schema<string, string, "defined">;
  pollIntervalMinutes: Schema<number, number, "volatile-defined">;
  enableBackgroundPoller: Schema<boolean, boolean, "volatile-defined">;
  crisisNegativeThreshold: Schema<number, number, "defined">;
  crisisSpikeMultiplier: Schema<number, number, "defined">;
  enabledSources: Schema<MentionSource[], MentionSource[], "defined">;
  apifyActorIds: Schema<string[], string[], "defined">;
  apifyManualEnabled: Schema<boolean, boolean, "defined">;
  apifyMaxChargeUsd: Schema<number, number, "defined">;
  apifyTimeoutSecs: Schema<number, number, "defined">;
  apifyMaxItems: Schema<number, number, "defined">;
  smccBaseUrl: Schema<string, string, "defined">;
  socialheatBaseUrl: Schema<string, string, "defined">;
  dataDir: Schema<string, string, "defined">;
  storageMode: Schema<StorageMode, StorageMode, "defined">;
  gcpProjectId: Schema<string, string, "defined">;
  gcpBigQueryDataset: Schema<string, string, "defined">;
  gcpLocation: Schema<string, string, "defined">;
  brandKeywords: Schema<string[], string[], "defined">;
  brandLocations: Schema<string[], string[], "defined">;
}>>, "plain">;
declare function apply(ctx: Context, config: PluginConfig): Promise<void>;
//#endregion
export { type AiActionKind, type AiActionRequest, type AiActionResponse, type AlertHistoryRecord, type BackupBundle, type CaseChecklistItem, type CaseDraft, type CaseFlow, type CaseStatus, type CaseStep, type ChannelType, type ChecklistActionKind, type ChecklistActionOutput, Config, type CrisisLevel, type CrisisPackOutput, type IncidentCase, type LabelOverride, type MentionRecord, type MentionSource, type MentionWithOverride, type MetricSource, type OpportunityBriefOutput, type OverviewResponse, type PressDigestRecord, type PublisherTier, type RawMentionInput, type Sentiment, type SocialCareChannel, type SocialCareReplyOutput, type SocialCareTag, type SpreadRadarMention, type SpreadRadarResult, type SpreadRadarTrend, type StorageBackendStatus, type StorageMode, type WatchlistRecord, apply, inject, name };