import { z } from 'zod'

// ---------------------------------------------------------------------------
// Core v0.1.0 domain types (preserved 100% backward compatible)
// ---------------------------------------------------------------------------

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
  readAt?: string
}

// ---------------------------------------------------------------------------
// v2 Storage & Plugin Config types
// ---------------------------------------------------------------------------

export type StorageMode = 'auto' | 'gcp' | 'local'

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
  storageMode?: StorageMode
  gcpProjectId?: string
  gcpBigQueryDataset?: string
  gcpLocation?: string
}

export interface StorageBackendStatus {
  mode: 'gcp' | 'local'
  mentionsBackend: 'bigquery' | 'sqlite'
  workflowBackend: 'firestore' | 'bigquery' | 'local'
  gcpProjectId?: string
  bigQueryDataset?: string
  fallbackReason?: string
}

// ---------------------------------------------------------------------------
// v2 Human-in-the-loop Labels & Social Care types
// ---------------------------------------------------------------------------

export type SocialCareTag = 'normal' | 'real_customer' | 'seeding_suspect' | 'rumor'

export type HandledStatus = 'new' | 'in_progress' | 'handled' | 'ignored'

export interface LabelOverride {
  mentionId: string
  isRelevant?: boolean
  isOldRecycled?: boolean
  sentiment?: Sentiment
  crisisLevel?: CrisisLevel
  topic?: string
  summary?: string
  socialCareTag?: SocialCareTag
  handledStatus?: HandledStatus
  userOverridden: boolean
  updatedAt: string
  note?: string
}

export interface MentionWithOverride extends MentionRecord {
  socialCareTag?: SocialCareTag
  handledStatus?: HandledStatus
  userOverridden?: boolean
  overrideNote?: string
  overrideUpdatedAt?: string
}

// ---------------------------------------------------------------------------
// v2 Incident Cases & 3-Branch AI Action Outputs
// ---------------------------------------------------------------------------

export type CaseStatus =
  | 'new'
  | 'verifying'
  | 'pending_approval'
  | 'mitigating'
  | 'resolved'

export interface CaseChecklistItem {
  id: string
  window: string
  department: string
  action: string
  done: boolean
  updatedAt?: string
}

export interface CrisisPackOutput {
  incidentSummary: string
  severityJustification: string
  holdingStatement: string
  qna: Array<{ question: string; answer: string }>
  checklist: Array<{
    window: string
    department: string
    action: string
    done: boolean
  }>
  spokespersonNotes: {
    say: string[]
    avoid: string[]
  }
}

export type SocialCareChannel = 'facebook' | 'tiktok' | 'youtube' | 'press'

export type SocialCareReplyStyle = 'public_concise' | 'empathetic_inbox' | 'neutral_fact'

export interface SocialCareReplyOutput {
  sourceAssessment: {
    tag: SocialCareTag
    confidence: number
    rationale: string
    recommendedHandling: string
  }
  replies: Array<{
    style: SocialCareReplyStyle
    label: string
    text: string
  }>
}

export interface OpportunityBriefOutput {
  facebookPostDraft: string
  prAngles: Array<{
    headline: string
    angle: string
    targetOutletTier: string
  }>
  videoBrief: {
    title: string
    durationSec: number
    hook3s: string
    scenes: Array<{
      beat: string
      visual: string
      voiceover: string
    }>
    keyMessage: string
    cta: string
  }
}

export type ChecklistActionKind =
  | 'create_watchlist'
  | 'exec_brief'
  | 'verify_email'
  | 'cskh_faq'
  | 'generic_task'

export interface ChecklistActionFaqItem {
  question: string
  answer: string
}

export interface ChecklistActionWatchlistCreated {
  id: string
  name: string
  keywords: string[]
  fetchedCount: number
  insertedCount: number
}

export interface ChecklistActionOutput {
  kind: ChecklistActionKind
  checklistItemId: string
  dept: string
  title: string
  summary: string
  contentMarkdown: string
  copyText: string
  emailSubject?: string
  faqItems?: ChecklistActionFaqItem[]
  watchlistCreated?: ChecklistActionWatchlistCreated
  generatedAt: string
}

export type SpreadRadarTrend = 'calm' | 'rising' | 'surging'

export interface SpreadRadarMention {
  id: string
  title: string
  url: string
  sourceName: string
  channel: ChannelType
  tier: PublisherTier
  sentiment: Sentiment | null
  publishedDate: string
  alreadyLinked: boolean
  snippet?: string
}

export interface SpreadRadarResult {
  caseId: string
  scannedAt: string
  keywordsUsed: string[]
  totalRelated: number
  alreadyLinkedCount: number
  newlyDiscoveredCount: number
  tierBreakdown: {
    tier1: number
    tier2: number
    tier3: number
  }
  channelBreakdown: {
    press: number
    social: number
  }
  trend: SpreadRadarTrend
  trendReason: string
  matchedMentions: SpreadRadarMention[]
}

export type CaseDraftKind =
  | 'crisis_pack'
  | 'social_care_reply'
  | 'opportunity_brief'
  | 'checklist_action'
  | 'spread_radar'

export type CaseDraft =
  | {
      id: string
      kind: 'crisis_pack'
      channel?: SocialCareChannel
      createdAt: string
      model?: string
      data: CrisisPackOutput
    }
  | {
      id: string
      kind: 'social_care_reply'
      channel?: SocialCareChannel
      createdAt: string
      model?: string
      data: SocialCareReplyOutput
    }
  | {
      id: string
      kind: 'opportunity_brief'
      channel?: SocialCareChannel
      createdAt: string
      model?: string
      data: OpportunityBriefOutput
    }
  | {
      id: string
      kind: 'checklist_action'
      checklistItemId?: string
      channel?: SocialCareChannel
      createdAt: string
      model?: string
      data: ChecklistActionOutput
    }
  | {
      id: string
      kind: 'spread_radar'
      channel?: SocialCareChannel
      createdAt: string
      model?: string
      data: SpreadRadarResult
    }

export interface IncidentCase {
  id: string
  title: string
  clusterId?: string
  mentionIds: string[]
  status: CaseStatus
  severity: CrisisLevel
  assignee?: string
  summary: string
  notes?: string
  checklist: CaseChecklistItem[]
  drafts: CaseDraft[]
  alertIds: string[]
  createdAt: string
  updatedAt: string
}

export interface PressDigestRecord {
  id: string
  title: string
  dateFrom: string
  dateTo: string
  generatedAt: string
  totalArticles: number
  markdown: string
  html?: string
  reportMeta: Record<string, unknown>
}

export interface BackupBundle {
  version: 2
  exportedAt: string
  sourceBackend: 'gcp' | 'local'
  watchlists: WatchlistRecord[]
  cases: IncidentCase[]
  overrides: LabelOverride[]
  mentions: MentionRecord[]
  digests: PressDigestRecord[]
}

// ---------------------------------------------------------------------------
// v2 Workflow State Store Interface (Firestore / Local SQLite+StorageDomain)
// ---------------------------------------------------------------------------

export interface CaseListFilter {
  status?: CaseStatus
  minSeverity?: CrisisLevel
}

export interface WorkflowStateStore {
  listCases(filter?: CaseListFilter): Promise<IncidentCase[]> | IncidentCase[]
  getCase(id: string): Promise<IncidentCase | undefined> | IncidentCase | undefined
  upsertCase(record: IncidentCase): Promise<IncidentCase>
  deleteCase(id: string): Promise<boolean>

  getOverride(mentionId: string): Promise<LabelOverride | undefined> | LabelOverride | undefined
  listOverrides(mentionIds?: readonly string[]): Promise<LabelOverride[]> | LabelOverride[]
  upsertOverride(override: LabelOverride): Promise<LabelOverride>
  deleteOverrides?(mentionIds: readonly string[]): Promise<number> | number

  listDigests(limit?: number): Promise<PressDigestRecord[]> | PressDigestRecord[]
  saveDigest(digest: PressDigestRecord): Promise<PressDigestRecord>

  listWatchlists(): Promise<WatchlistRecord[]> | WatchlistRecord[]
  getWatchlist(id: string): Promise<WatchlistRecord | undefined> | WatchlistRecord | undefined
  upsertWatchlist(record: WatchlistRecord): Promise<WatchlistRecord>
  deleteWatchlist(id: string): Promise<boolean>

  listAlerts(): Promise<AlertHistoryRecord[]> | AlertHistoryRecord[]
  listUnreadAlerts(): Promise<AlertHistoryRecord[]> | AlertHistoryRecord[]
  findAlertByDedupKey(dedupKey: string): Promise<AlertHistoryRecord | undefined> | AlertHistoryRecord | undefined
  recordAlert(alert: AlertHistoryRecord): Promise<AlertHistoryRecord>
  markAlertRead(alertId: string): Promise<boolean>

  close(): Promise<void> | void
}

// ---------------------------------------------------------------------------
// v2 Host API DTOs (/api/social-listening/*)
// ---------------------------------------------------------------------------

export interface ApiSuccess<T> {
  ok: true
  data: T
}

export interface ApiErrorDetail {
  code: string
  message: string
  details?: unknown
}

export interface ApiFailure {
  ok: false
  error: ApiErrorDetail
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure

export interface OverviewQuery {
  dateFrom?: string
  dateTo?: string
  channelType?: ChannelType | 'all'
  sentiment?: Sentiment | 'all'
  minCrisisLevel?: CrisisLevel
  socialCareTag?: SocialCareTag | 'all'
  handledStatus?: HandledStatus | 'all'
  onlyRelevant?: boolean
  excludeOldRecycled?: boolean
  search?: string
  limit?: number
}

export interface DailyTrendPoint {
  date: string
  total: number
  press: number
  social: number
  positive: number
  neutral: number
  negative: number
}

export interface OverviewKpis {
  totalMentions: number
  /** Last 7 days, independent of feed filters; `null` when too few articles are analyzed. */
  healthScore: number | null
  healthAnalyzed: number
  healthTotal: number
  openHighCrisisCases: number
  spikeRatio24h: number
  positive: number
  neutral: number
  negative: number
  pending: number
}

export interface OverviewClusterSummary {
  clusterId: string
  title: string
  publishedDate: string
  articleCount: number
  channels: ChannelType[]
  sentiment: Sentiment | null
  crisisLevel: CrisisLevel
  topic: string | null
  summary: string | null
  topUrl: string
  topPublisher: string
  mentionIds: string[]
  engagementTotal: number
  caseId?: string
}

export interface OverviewResponse {
  kpis: OverviewKpis
  dailySeries: DailyTrendPoint[]
  clusters: OverviewClusterSummary[]
  mentions: MentionWithOverride[]
  openCasesCount: number
  storageStatus: StorageBackendStatus
  generatedAt: string
}

export type AiActionKind =
  | 'crisis_pack'
  | 'social_care_reply'
  | 'opportunity_brief'
  | 'triage_batch'
  | 'checklist_action'

export interface TriageBatchItemResult {
  id: string
  isRelevant: boolean
  isOldRecycled: boolean
  sentiment: Sentiment
  crisisLevel: CrisisLevel
  topic: string
  summary: string
  socialCareTag?: SocialCareTag
}

export interface TriageBatchOutput {
  analyzed: number
  skippedUserOverridden: number
  items: TriageBatchItemResult[]
}

export interface AiActionRequest {
  action: AiActionKind
  caseId?: string
  clusterId?: string
  mentionIds?: string[]
  channel?: SocialCareChannel
  saveToCase?: boolean
  maxBatchSize?: number
  customContext?: string
  checklistItemId?: string
  kind?: ChecklistActionKind
}

export interface AiActionResponse {
  action: AiActionKind
  model?: string
  draft?: CaseDraft
  crisisPack?: CrisisPackOutput
  socialCareReply?: SocialCareReplyOutput
  opportunityBrief?: OpportunityBriefOutput
  triageBatch?: TriageBatchOutput
  checklistOutput?: ChecklistActionOutput
  case?: IncidentCase
  savedToCaseId?: string
}

// ---------------------------------------------------------------------------
// Zod Schemas (strict runtime validation at Host API, LLM & Storage boundaries)
// ---------------------------------------------------------------------------

export const mentionSourceSchema = z.enum(['rss_news', 'apify', 'smcc', 'socialheat'])

export const channelTypeSchema = z.enum(['press', 'social'])

export const publisherTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)])

export const mediaTypeSchema = z.enum(['none', 'image', 'video', 'mixed'])

export const metricSourceSchema = z.enum([
  'smcc_views',
  'socialheat_reach',
  'social_engagement_proxy',
  'unavailable',
])

export const analysisStatusSchema = z.enum(['pending', 'analyzed', 'skipped'])

export const sentimentSchema = z.enum(['positive', 'neutral', 'negative'])

export const crisisLevelSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
])

export const storageModeSchema = z.enum(['auto', 'gcp', 'local'])

export const storageBackendStatusSchema: z.ZodType<StorageBackendStatus> = z.object({
  mode: z.enum(['gcp', 'local']),
  mentionsBackend: z.enum(['bigquery', 'sqlite']),
  workflowBackend: z.enum(['firestore', 'bigquery', 'local']),
  gcpProjectId: z.string().optional(),
  bigQueryDataset: z.string().optional(),
  fallbackReason: z.string().optional(),
})

export const socialCareTagSchema = z.enum([
  'normal',
  'real_customer',
  'seeding_suspect',
  'rumor',
])

export const handledStatusSchema = z.enum(['new', 'in_progress', 'handled', 'ignored'])

export const caseStatusSchema = z.enum([
  'new',
  'verifying',
  'pending_approval',
  'mitigating',
  'resolved',
])

export const socialCareChannelSchema = z.enum(['facebook', 'tiktok', 'youtube', 'press'])

export const socialCareReplyStyleSchema = z.enum([
  'public_concise',
  'empathetic_inbox',
  'neutral_fact',
])

export const ChecklistActionKindSchema = z.enum([
  'create_watchlist',
  'exec_brief',
  'verify_email',
  'cskh_faq',
  'generic_task',
])

export const ChecklistActionOutputSchema: z.ZodType<ChecklistActionOutput> = z.object({
  kind: ChecklistActionKindSchema,
  checklistItemId: z.string().min(1),
  dept: z.string(),
  title: z.string().min(1),
  summary: z.string(),
  contentMarkdown: z.string(),
  copyText: z.string(),
  emailSubject: z.string().optional(),
  faqItems: z
    .array(
      z.object({
        question: z.string().min(1),
        answer: z.string().min(1),
      }),
    )
    .optional(),
  watchlistCreated: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      keywords: z.array(z.string()),
      fetchedCount: z.number().int().min(0),
      insertedCount: z.number().int().min(0),
    })
    .optional(),
  generatedAt: z.string().min(1),
})

export const SpreadRadarTrendSchema = z.enum(['calm', 'rising', 'surging'])

export const SpreadRadarMentionSchema: z.ZodType<SpreadRadarMention> = z.object({
  id: z.string().min(1),
  title: z.string(),
  url: z.string(),
  sourceName: z.string(),
  channel: channelTypeSchema,
  tier: publisherTierSchema,
  sentiment: sentimentSchema.nullable(),
  publishedDate: z.string(),
  alreadyLinked: z.boolean(),
  snippet: z.string().optional(),
})

export const SpreadRadarResultSchema: z.ZodType<SpreadRadarResult> = z.object({
  caseId: z.string().min(1),
  scannedAt: z.string().min(1),
  keywordsUsed: z.array(z.string()),
  totalRelated: z.number().int().min(0),
  alreadyLinkedCount: z.number().int().min(0),
  newlyDiscoveredCount: z.number().int().min(0),
  tierBreakdown: z.object({
    tier1: z.number().int().min(0),
    tier2: z.number().int().min(0),
    tier3: z.number().int().min(0),
  }),
  channelBreakdown: z.object({
    press: z.number().int().min(0),
    social: z.number().int().min(0),
  }),
  trend: SpreadRadarTrendSchema,
  trendReason: z.string(),
  matchedMentions: z.array(SpreadRadarMentionSchema),
})

export const aiActionKindSchema = z.enum([
  'crisis_pack',
  'social_care_reply',
  'opportunity_brief',
  'triage_batch',
  'checklist_action',
])

export const mentionRecordSchema: z.ZodType<MentionRecord> = z.object({
  id: z.string().min(1),
  source: mentionSourceSchema,
  channelType: channelTypeSchema,
  publisher: z.string(),
  publisherTier: publisherTierSchema,
  url: z.string(),
  canonicalUrl: z.string(),
  title: z.string(),
  content: z.string(),
  mediaType: mediaTypeSchema,
  mediaText: z.string(),
  publishedAt: z.string(),
  publishedDate: z.string(),
  dateUncertain: z.boolean(),
  collectedAt: z.string(),
  readCount: z.number().nullable(),
  engagementTotal: z.number(),
  metricSource: metricSourceSchema,
  analysisStatus: analysisStatusSchema,
  isRelevant: z.boolean().nullable(),
  isOldRecycled: z.boolean(),
  sentiment: sentimentSchema.nullable(),
  crisisLevel: crisisLevelSchema,
  topic: z.string().nullable(),
  eventClusterId: z.string().nullable(),
  summary: z.string().nullable(),
})

export const watchlistRecordSchema: z.ZodType<WatchlistRecord> = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
  excludeKeywords: z.array(z.string()),
  sources: z.array(mentionSourceSchema),
  enabled: z.boolean(),
  crisisNegativeRatio: z.number().min(0).max(1),
  crisisSpikeMultiplier: z.number().min(1),
})

export const alertHistoryRecordSchema: z.ZodType<AlertHistoryRecord> = z.object({
  alertId: z.string().min(1),
  clusterId: z.string().min(1),
  level: crisisLevelSchema,
  title: z.string().min(1),
  summary: z.string(),
  sentAt: z.string().min(1),
  channel: z.enum(['in_app', 'webhook', 'in_app+webhook']),
  dedupKey: z.string().min(1),
  mentionIds: z.array(z.string()),
  readAt: z.string().optional(),
})

export const labelOverrideSchema: z.ZodType<LabelOverride> = z.object({
  mentionId: z.string().min(1),
  isRelevant: z.boolean().optional(),
  isOldRecycled: z.boolean().optional(),
  sentiment: sentimentSchema.optional(),
  crisisLevel: crisisLevelSchema.optional(),
  topic: z.string().optional(),
  summary: z.string().optional(),
  socialCareTag: socialCareTagSchema.optional(),
  handledStatus: handledStatusSchema.optional(),
  userOverridden: z.boolean(),
  updatedAt: z.string().min(1),
  note: z.string().optional(),
})

export const caseChecklistItemSchema: z.ZodType<CaseChecklistItem> = z.object({
  id: z.string().min(1),
  window: z.string().min(1),
  department: z.string().min(1),
  action: z.string().min(1),
  done: z.boolean(),
  updatedAt: z.string().optional(),
})

export const crisisPackOutputSchema: z.ZodType<CrisisPackOutput> = z.object({
  incidentSummary: z.string().min(1),
  severityJustification: z.string().min(1),
  holdingStatement: z.string().min(1),
  qna: z.array(
    z.object({
      question: z.string().min(1),
      answer: z.string().min(1),
    }),
  ),
  checklist: z.array(
    z.object({
      window: z.string().min(1),
      department: z.string().min(1),
      action: z.string().min(1),
      done: z.boolean().default(false),
    }),
  ),
  spokespersonNotes: z.object({
    say: z.array(z.string()),
    avoid: z.array(z.string()),
  }),
})

export const socialCareReplyOutputSchema: z.ZodType<SocialCareReplyOutput> = z.object({
  sourceAssessment: z.object({
    tag: socialCareTagSchema,
    confidence: z.number().min(0).max(1),
    rationale: z.string().min(1),
    recommendedHandling: z.string().min(1),
  }),
  replies: z.array(
    z.object({
      style: socialCareReplyStyleSchema,
      label: z.string().min(1),
      text: z.string().min(1),
    }),
  ),
})

export const opportunityBriefOutputSchema: z.ZodType<OpportunityBriefOutput> = z.object({
  facebookPostDraft: z.string().min(1),
  prAngles: z.array(
    z.object({
      headline: z.string().min(1),
      angle: z.string().min(1),
      targetOutletTier: z.string().min(1),
    }),
  ),
  videoBrief: z.object({
    title: z.string().min(1),
    durationSec: z.number().positive(),
    hook3s: z.string().min(1),
    scenes: z.array(
      z.object({
        beat: z.string().min(1),
        visual: z.string().min(1),
        voiceover: z.string().min(1),
      }),
    ),
    keyMessage: z.string().min(1),
    cta: z.string().min(1),
  }),
})

export const caseDraftSchema: z.ZodType<CaseDraft> = z.discriminatedUnion('kind', [
  z.object({
    id: z.string().min(1),
    kind: z.literal('crisis_pack'),
    channel: socialCareChannelSchema.optional(),
    createdAt: z.string().min(1),
    model: z.string().optional(),
    data: crisisPackOutputSchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('social_care_reply'),
    channel: socialCareChannelSchema.optional(),
    createdAt: z.string().min(1),
    model: z.string().optional(),
    data: socialCareReplyOutputSchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('opportunity_brief'),
    channel: socialCareChannelSchema.optional(),
    createdAt: z.string().min(1),
    model: z.string().optional(),
    data: opportunityBriefOutputSchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('checklist_action'),
    checklistItemId: z.string().min(1).optional(),
    channel: socialCareChannelSchema.optional(),
    createdAt: z.string().min(1),
    model: z.string().optional(),
    data: ChecklistActionOutputSchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('spread_radar'),
    channel: socialCareChannelSchema.optional(),
    createdAt: z.string().min(1),
    model: z.string().optional(),
    data: SpreadRadarResultSchema,
  }),
])

export const incidentCaseSchema: z.ZodType<IncidentCase> = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  clusterId: z.string().optional(),
  mentionIds: z.array(z.string()),
  status: caseStatusSchema,
  severity: crisisLevelSchema,
  assignee: z.string().optional(),
  summary: z.string(),
  notes: z.string().optional(),
  checklist: z.array(caseChecklistItemSchema),
  drafts: z.array(caseDraftSchema),
  alertIds: z.array(z.string()),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

export const pressDigestRecordSchema: z.ZodType<PressDigestRecord> = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  dateFrom: z.string().min(1),
  dateTo: z.string().min(1),
  generatedAt: z.string().min(1),
  totalArticles: z.number().int().min(0),
  markdown: z.string(),
  html: z.string().optional(),
  reportMeta: z.record(z.string(), z.unknown()),
})

export const backupBundleSchema: z.ZodType<BackupBundle> = z.object({
  version: z.literal(2),
  exportedAt: z.string().min(1),
  sourceBackend: z.enum(['gcp', 'local']),
  watchlists: z.array(watchlistRecordSchema),
  cases: z.array(incidentCaseSchema),
  overrides: z.array(labelOverrideSchema),
  mentions: z.array(mentionRecordSchema),
  digests: z.array(pressDigestRecordSchema),
})

export const overviewQuerySchema: z.ZodType<OverviewQuery> = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  channelType: z.union([channelTypeSchema, z.literal('all')]).optional(),
  sentiment: z.union([sentimentSchema, z.literal('all')]).optional(),
  minCrisisLevel: crisisLevelSchema.optional(),
  socialCareTag: z.union([socialCareTagSchema, z.literal('all')]).optional(),
  handledStatus: z.union([handledStatusSchema, z.literal('all')]).optional(),
  onlyRelevant: z.boolean().optional(),
  excludeOldRecycled: z.boolean().optional(),
  search: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
})

export const triageBatchItemResultSchema: z.ZodType<TriageBatchItemResult> = z.object({
  id: z.string().min(1),
  isRelevant: z.boolean(),
  isOldRecycled: z.boolean(),
  sentiment: sentimentSchema,
  crisisLevel: crisisLevelSchema,
  topic: z.string().min(1),
  summary: z.string().min(1),
  socialCareTag: socialCareTagSchema.optional(),
})

export const aiActionRequestSchema: z.ZodType<AiActionRequest> = z.object({
  action: aiActionKindSchema,
  caseId: z.string().optional(),
  clusterId: z.string().optional(),
  mentionIds: z.array(z.string().min(1)).optional(),
  channel: socialCareChannelSchema.optional(),
  saveToCase: z.boolean().optional(),
  maxBatchSize: z.number().int().min(1).max(15).optional(),
  customContext: z.string().optional(),
  checklistItemId: z.string().min(1).optional(),
  kind: ChecklistActionKindSchema.optional(),
})
