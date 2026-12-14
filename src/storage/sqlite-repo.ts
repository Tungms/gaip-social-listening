import type { HealthSignalGroup } from '../pipeline/health-score.ts'
import { consolidateMentionClusters } from '../pipeline/normalize.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type {
  AnalysisStatus,
  ChannelType,
  CrisisLevel,
  MediaType,
  MentionRecord,
  MentionSource,
  MetricSource,
  PublisherTier,
  Sentiment,
} from '../types.ts'
import type {
  AnalysisUpdate,
  DailyPressReport,
  DailyPressReportOptions,
  DailyPressReportRow,
  EventClusterSummary,
  MentionQueryFilter,
  MentionQueryResult,
  MentionRepository,
  RecentClusterCandidate,
  UpsertSummary,
} from './repository.ts'

interface MentionDbRow {
  id: string
  source: string
  channel_type: string
  publisher: string
  publisher_tier: number
  url: string
  canonical_url: string
  title: string
  content: string
  media_type: string
  media_text: string
  published_at: string
  published_date: string
  date_uncertain: number
  collected_at: string
  read_count: number | null
  engagement_total: number
  metric_source: string
  analysis_status: string
  is_relevant: number | null
  is_old_recycled: number
  sentiment: string | null
  crisis_level: number
  topic: string | null
  event_cluster_id: string | null
  summary: string | null
}

function mapRow(row: MentionDbRow): MentionRecord {
  return {
    id: row.id,
    source: row.source as MentionSource,
    channelType: row.channel_type as ChannelType,
    publisher: row.publisher,
    publisherTier: (row.publisher_tier === 1 || row.publisher_tier === 2 ? row.publisher_tier : 3) as PublisherTier,
    url: row.url,
    canonicalUrl: row.canonical_url,
    title: row.title,
    content: row.content,
    mediaType: row.media_type as MediaType,
    mediaText: row.media_text,
    publishedAt: row.published_at,
    publishedDate: row.published_date,
    dateUncertain: row.date_uncertain === 1,
    collectedAt: row.collected_at,
    readCount: row.read_count === null ? null : Number(row.read_count),
    engagementTotal: Number(row.engagement_total ?? 0),
    metricSource: row.metric_source as MetricSource,
    analysisStatus: row.analysis_status as AnalysisStatus,
    isRelevant: row.is_relevant === null ? null : row.is_relevant === 1,
    isOldRecycled: row.is_old_recycled === 1,
    sentiment: (row.sentiment ?? null) as Sentiment | null,
    crisisLevel: Math.max(0, Math.min(3, Number(row.crisis_level ?? 0))) as CrisisLevel,
    topic: row.topic ?? null,
    eventClusterId: row.event_cluster_id ?? null,
    summary: row.summary ?? null,
  }
}

function buildFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .normalize('NFC')
    .split(/\s+/)
    .map(t => t.replace(/["'*^()[\]{}:]/g, '').trim())
    .filter(Boolean)
  if (tokens.length === 0) return ''
  // 1-word and 2-word brand/entity queries (e.g. "Sun Group", "Phú Quốc") use exact contiguous
  // FTS5 phrase matching so "Sun Group" never falsely matches "Sun Art ... Vingroup".
  if (tokens.length <= 2) {
    return `"${tokens.join(' ')}"`
  }
  return tokens.map(t => `"${t}"`).join(' AND ')
}

export class SqliteMentionRepository implements MentionRepository {
  private readonly db: DatabaseSync

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.initSchema()
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS mentions (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        channel_type TEXT NOT NULL,
        publisher TEXT NOT NULL,
        publisher_tier INTEGER NOT NULL DEFAULT 3,
        url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        media_type TEXT NOT NULL DEFAULT 'none',
        media_text TEXT NOT NULL DEFAULT '',
        published_at TEXT NOT NULL,
        published_date TEXT NOT NULL,
        date_uncertain INTEGER NOT NULL DEFAULT 0,
        collected_at TEXT NOT NULL,
        read_count INTEGER,
        engagement_total INTEGER NOT NULL DEFAULT 0,
        metric_source TEXT NOT NULL DEFAULT 'unavailable',
        analysis_status TEXT NOT NULL DEFAULT 'pending',
        is_relevant INTEGER,
        is_old_recycled INTEGER NOT NULL DEFAULT 0,
        sentiment TEXT,
        crisis_level INTEGER NOT NULL DEFAULT 0,
        topic TEXT,
        event_cluster_id TEXT,
        summary TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_mentions_published_date ON mentions(published_date);
      CREATE INDEX IF NOT EXISTS idx_mentions_canonical_url ON mentions(canonical_url);
      CREATE INDEX IF NOT EXISTS idx_mentions_is_relevant ON mentions(is_relevant);
      CREATE INDEX IF NOT EXISTS idx_mentions_crisis_level ON mentions(crisis_level);
      CREATE INDEX IF NOT EXISTS idx_mentions_published_at ON mentions(published_at);

      CREATE VIRTUAL TABLE IF NOT EXISTS mentions_fts USING fts5(
        mention_id UNINDEXED,
        title,
        content,
        media_text,
        publisher,
        topic,
        summary,
        tokenize = 'unicode61'
      );

      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
      CREATE INDEX IF NOT EXISTS idx_cases_severity ON cases(severity);
      CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at);

      CREATE TABLE IF NOT EXISTS overrides (
        mention_id TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_overrides_updated_at ON overrides(updated_at);

      CREATE TABLE IF NOT EXISTS digests (
        id TEXT PRIMARY KEY,
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_digests_generated_at ON digests(generated_at);

      CREATE TABLE IF NOT EXISTS alert_reads (
        alert_id TEXT PRIMARY KEY,
        read_at TEXT NOT NULL
      );
    `)
  }

  /** Exposes the underlying SQLite connection for co-located local workflow tables. */
  getDatabase(): DatabaseSync {
    return this.db
  }

  private syncFts(id: string): void {
    this.db.prepare('DELETE FROM mentions_fts WHERE mention_id = ?').run(id)
    this.db.prepare(`
      INSERT INTO mentions_fts (mention_id, title, content, media_text, publisher, topic, summary)
      SELECT id, title, content, media_text, publisher, COALESCE(topic, ''), COALESCE(summary, '')
      FROM mentions
      WHERE id = ?
    `).run(id)
  }

  upsertMany(mentions: readonly MentionRecord[]): UpsertSummary {
    let inserted = 0
    let updated = 0
    let deduplicated = 0
    const pendingIds: string[] = []
    const pendingSet = new Set<string>()

    const findById = this.db.prepare('SELECT id, engagement_total, read_count, analysis_status, media_text FROM mentions WHERE id = ?')
    const findByCanonical = this.db.prepare('SELECT id, engagement_total, read_count, analysis_status, media_text FROM mentions WHERE canonical_url = ? LIMIT 1')

    const insertStmt = this.db.prepare(`
      INSERT INTO mentions (
        id, source, channel_type, publisher, publisher_tier,
        url, canonical_url, title, content, media_type, media_text,
        published_at, published_date, date_uncertain, collected_at,
        read_count, engagement_total, metric_source,
        analysis_status, is_relevant, is_old_recycled, sentiment,
        crisis_level, topic, event_cluster_id, summary
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?
      )
    `)

    const updateMetricsStmt = this.db.prepare(`
      UPDATE mentions
      SET
        engagement_total = MAX(engagement_total, ?),
        read_count = CASE
          WHEN ? IS NULL THEN read_count
          WHEN read_count IS NULL THEN ?
          ELSE MAX(read_count, ?)
        END,
        metric_source = CASE WHEN ? != 'unavailable' THEN ? ELSE metric_source END,
        media_text = CASE WHEN ? = 1 THEN ? ELSE media_text END,
        collected_at = ?
      WHERE id = ?
    `)

    this.db.exec('BEGIN')
    try {
      for (const m of mentions) {
        const existing = (findById.get(m.id) ?? findByCanonical.get(m.canonicalUrl)) as
          | {
            id: string
            engagement_total: number
            read_count: number | null
            analysis_status: string
            media_text: string
          }
          | undefined

        if (existing) {
          const readCountIncreased =
            m.readCount !== null && (existing.read_count === null || m.readCount > existing.read_count)
          const mediaTextUpdated = m.mediaText.length > existing.media_text.length
          const changed =
            m.engagementTotal > existing.engagement_total ||
            readCountIncreased ||
            mediaTextUpdated

          updateMetricsStmt.run(
            m.engagementTotal,
            m.readCount,
            m.readCount,
            m.readCount,
            m.metricSource,
            m.metricSource,
            mediaTextUpdated ? 1 : 0,
            m.mediaText,
            m.collectedAt,
            existing.id,
          )
          if (mediaTextUpdated) {
            this.syncFts(existing.id)
          }
          if (changed) {
            updated += 1
          } else {
            deduplicated += 1
          }
          if (existing.analysis_status === 'pending' && !pendingSet.has(existing.id)) {
            pendingSet.add(existing.id)
            pendingIds.push(existing.id)
          }
          continue
        }

        insertStmt.run(
          m.id,
          m.source,
          m.channelType,
          m.publisher,
          m.publisherTier,
          m.url,
          m.canonicalUrl,
          m.title,
          m.content,
          m.mediaType,
          m.mediaText,
          m.publishedAt,
          m.publishedDate,
          m.dateUncertain ? 1 : 0,
          m.collectedAt,
          m.readCount,
          m.engagementTotal,
          m.metricSource,
          m.analysisStatus,
          m.isRelevant === null ? null : (m.isRelevant ? 1 : 0),
          m.isOldRecycled ? 1 : 0,
          m.sentiment,
          m.crisisLevel,
          m.topic,
          m.eventClusterId,
          m.summary,
        )
        this.syncFts(m.id)
        inserted += 1
        if (m.analysisStatus === 'pending' && !pendingSet.has(m.id)) {
          pendingSet.add(m.id)
          pendingIds.push(m.id)
        }
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    return { inserted, updated, deduplicated, pendingIds }
  }

  getByIds(ids: readonly string[]): MentionRecord[] {
    if (ids.length === 0) return []
    const placeholders = ids.map(() => '?').join(', ')
    const rows = this.db
      .prepare(`SELECT * FROM mentions WHERE id IN (${placeholders})`)
      .all(...ids) as unknown as MentionDbRow[]
    return rows.map(mapRow)
  }

  deleteByIds(ids: readonly string[]): number {
    const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
    if (cleanIds.length === 0) return 0
    const placeholders = cleanIds.map(() => '?').join(', ')

    this.db.exec('BEGIN')
    try {
      this.db
        .prepare(`DELETE FROM mentions_fts WHERE mention_id IN (${placeholders})`)
        .run(...cleanIds)
      const res = this.db
        .prepare(`DELETE FROM mentions WHERE id IN (${placeholders})`)
        .run(...cleanIds)
      this.db.exec('COMMIT')
      return Number(res.changes ?? 0)
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  updateMediaText(id: string, mediaText: string, contentIfEmpty?: string): boolean {
    const stmt = this.db.prepare(`
      UPDATE mentions
      SET
        media_text = ?,
        content = CASE WHEN length(trim(content)) < 40 AND ? IS NOT NULL AND length(?) > length(content) THEN ? ELSE content END
      WHERE id = ?
    `)
    const res = stmt.run(mediaText, contentIfEmpty ?? null, contentIfEmpty ?? '', contentIfEmpty ?? '', id)
    if (res.changes > 0) {
      this.syncFts(id)
      return true
    }
    return false
  }

  saveAnalysis(items: readonly AnalysisUpdate[]): { updated: number; highCrisisIds: string[] } {
    let updated = 0
    const highCrisisIds: string[] = []
    const stmt = this.db.prepare(`
      UPDATE mentions
      SET
        analysis_status = 'analyzed',
        is_relevant = ?,
        is_old_recycled = ?,
        sentiment = ?,
        crisis_level = ?,
        topic = ?,
        event_cluster_id = COALESCE(?, event_cluster_id),
        summary = ?
      WHERE id = ?
    `)

    this.db.exec('BEGIN')
    try {
      for (const item of items) {
        const res = stmt.run(
          item.isRelevant ? 1 : 0,
          item.isOldRecycled ? 1 : 0,
          item.sentiment,
          item.crisisLevel,
          item.topic,
          item.eventClusterId ?? null,
          item.summary,
          item.id,
        )
        if (res.changes > 0) {
          this.syncFts(item.id)
          updated += 1
          if (item.isRelevant && !item.isOldRecycled && item.crisisLevel >= 2) {
            highCrisisIds.push(item.id)
          }
        }
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    return { updated, highCrisisIds }
  }

  query(filter: MentionQueryFilter): MentionQueryResult {
    const conditions: string[] = []
    const params: SQLInputValue[] = []

    if (filter.dateFrom) {
      conditions.push('m.published_date >= ?')
      params.push(filter.dateFrom)
    }
    if (filter.dateTo) {
      conditions.push('m.published_date <= ?')
      params.push(filter.dateTo)
    }
    if (filter.channelType) {
      conditions.push('m.channel_type = ?')
      params.push(filter.channelType)
    }
    if (filter.sentiment) {
      conditions.push('m.sentiment = ?')
      params.push(filter.sentiment)
    }
    if (filter.minCrisisLevel !== undefined) {
      conditions.push('m.crisis_level >= ?')
      params.push(filter.minCrisisLevel)
    }
    if (filter.onlyRelevant === true) {
      conditions.push('m.is_relevant = 1')
    }
    if (filter.excludeOldRecycled === true) {
      conditions.push('m.is_old_recycled = 0')
    }
    if (filter.analysisStatus) {
      conditions.push('m.analysis_status = ?')
      params.push(filter.analysisStatus)
    }
    if (filter.topic) {
      conditions.push('LOWER(COALESCE(m.topic, \'\')) LIKE ?')
      params.push(`%${filter.topic.toLowerCase()}%`)
    }

    let joinClause = ''
    if (filter.search && filter.search.trim().length > 0) {
      const ftsQuery = buildFtsQuery(filter.search)
      if (!ftsQuery) {
        return {
          items: [],
          stats: {
            totalMatched: 0,
            positive: 0,
            neutral: 0,
            negative: 0,
            pending: 0,
            maxCrisisLevel: 0,
          },
        }
      }
      joinClause = 'JOIN mentions_fts fts ON fts.mention_id = m.id'
      conditions.push('mentions_fts MATCH ?')
      params.push(ftsQuery)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const limit = Math.max(1, Math.min(5000, filter.limit ?? 50))

    const statsRow = this.db.prepare(`
      SELECT
        COUNT(*) AS total_matched,
        SUM(CASE WHEN m.sentiment = 'positive' THEN 1 ELSE 0 END) AS positive,
        SUM(CASE WHEN m.sentiment = 'neutral' THEN 1 ELSE 0 END) AS neutral,
        SUM(CASE WHEN m.sentiment = 'negative' THEN 1 ELSE 0 END) AS negative,
        SUM(CASE WHEN m.analysis_status = 'pending' THEN 1 ELSE 0 END) AS pending,
        COALESCE(MAX(m.crisis_level), 0) AS max_crisis_level
      FROM mentions m
      ${joinClause}
      ${whereClause}
    `).get(...params) as {
      total_matched: number
      positive: number | null
      neutral: number | null
      negative: number | null
      pending: number | null
      max_crisis_level: number | null
    }

    const rows = this.db.prepare(`
      SELECT m.*
      FROM mentions m
      ${joinClause}
      ${whereClause}
      ORDER BY m.crisis_level DESC, m.published_at DESC
      LIMIT ?
    `).all(...params, limit) as unknown as MentionDbRow[]

    return {
      items: rows.map(mapRow),
      stats: {
        totalMatched: Number(statsRow?.total_matched ?? 0),
        positive: Number(statsRow?.positive ?? 0),
        neutral: Number(statsRow?.neutral ?? 0),
        negative: Number(statsRow?.negative ?? 0),
        pending: Number(statsRow?.pending ?? 0),
        maxCrisisLevel: Math.max(0, Math.min(3, Number(statsRow?.max_crisis_level ?? 0))) as CrisisLevel,
      },
    }
  }

  dailyPressReport(options: DailyPressReportOptions): DailyPressReport {
    const includeUnanalyzed = options.includeUnanalyzed === true
    const excludeDateUncertain = options.excludeDateUncertain !== false
    const conditions: string[] = [
      'published_date >= ?',
      'published_date <= ?',
      'is_old_recycled = 0',
    ]
    const params: SQLInputValue[] = [options.dateFrom, options.dateTo]

    if (includeUnanalyzed) {
      conditions.push("(is_relevant = 1 OR analysis_status = 'pending')")
    } else {
      conditions.push('is_relevant = 1')
    }

    if (options.channelType === 'press' || options.channelType === 'social') {
      conditions.push('channel_type = ?')
      params.push(options.channelType)
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`

    const candidateRows = this.db.prepare(`
      SELECT *
      FROM mentions
      ${whereClause}
      ORDER BY crisis_level DESC, publisher_tier ASC, engagement_total DESC, published_at DESC
    `).all(...params) as unknown as MentionDbRow[]

    const normalizedKeywords = (options.keywords ?? [])
      .map(kw => kw.trim().normalize('NFC').toLowerCase())
      .filter(Boolean)

    const includedMentions: MentionRecord[] = []
    let dateUncertainExcluded = 0

    for (const raw of candidateRows) {
      if (normalizedKeywords.length > 0) {
        const haystack = `${raw.title}\n${raw.content}\n${raw.topic ?? ''}`.normalize('NFC').toLowerCase()
        if (!normalizedKeywords.some(kw => haystack.includes(kw))) {
          continue
        }
      }
      if (excludeDateUncertain && raw.date_uncertain === 1) {
        dateUncertainExcluded += 1
        continue
      }
      includedMentions.push(mapRow(raw))
    }

    const allMetricSources = new Set<MetricSource>()
    let totalReadCount: number | null = null
    let totalEngagement = 0
    let totalArticles = 0
    let pressArticles = 0
    let socialMentions = 0
    let positive = 0
    let neutral = 0
    let negative = 0
    let tier1Count = 0
    let tier2Count = 0
    let tier3Count = 0

    const byDateMap = new Map<string, {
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
      metricSources: Set<MetricSource>
    }>()

    const clusterMap = new Map<string, { count: number; rep: MentionRecord; engagement: number; readCount: number | null; maxCrisis: CrisisLevel }>()

    for (const m of includedMentions) {
      let bucket = byDateMap.get(m.publishedDate)
      if (!bucket) {
        bucket = {
          publishedDate: m.publishedDate,
          totalArticles: 0,
          pressArticles: 0,
          socialMentions: 0,
          positive: 0,
          neutral: 0,
          negative: 0,
          unanalyzed: 0,
          readCountTotal: null,
          engagementTotal: 0,
          tier1Count: 0,
          tier2Count: 0,
          tier3Count: 0,
          metricSources: new Set<MetricSource>(),
        }
        byDateMap.set(m.publishedDate, bucket)
      }

      bucket.totalArticles += 1
      totalArticles += 1

      if (m.channelType === 'press') {
        bucket.pressArticles += 1
        pressArticles += 1
      } else if (m.channelType === 'social') {
        bucket.socialMentions += 1
        socialMentions += 1
      }

      if (m.sentiment === 'positive') {
        bucket.positive += 1
        positive += 1
      } else if (m.sentiment === 'neutral') {
        bucket.neutral += 1
        neutral += 1
      } else if (m.sentiment === 'negative') {
        bucket.negative += 1
        negative += 1
      }

      if (m.analysisStatus === 'pending') {
        bucket.unanalyzed += 1
      }

      if (m.readCount !== null) {
        bucket.readCountTotal = (bucket.readCountTotal ?? 0) + m.readCount
        totalReadCount = (totalReadCount ?? 0) + m.readCount
      }

      bucket.engagementTotal += m.engagementTotal
      totalEngagement += m.engagementTotal

      if (m.publisherTier === 1) {
        bucket.tier1Count += 1
        tier1Count += 1
      } else if (m.publisherTier === 2) {
        bucket.tier2Count += 1
        tier2Count += 1
      } else {
        bucket.tier3Count += 1
        tier3Count += 1
      }

      if (m.metricSource) {
        bucket.metricSources.add(m.metricSource)
        allMetricSources.add(m.metricSource)
      }
    }

    const consolidated = consolidateMentionClusters(includedMentions)
    for (const [clusterKey, items] of consolidated.entries()) {
      const first = items[0]!
      let rep = first
      let engagement = 0
      let readCount: number | null = null
      let maxCrisis: CrisisLevel = first.crisisLevel
      for (const m of items) {
        engagement += m.engagementTotal
        if (m.readCount !== null) {
          readCount = (readCount ?? 0) + m.readCount
        }
        if (m.crisisLevel > maxCrisis) {
          maxCrisis = m.crisisLevel
        }
        if (m.publisherTier < rep.publisherTier) {
          rep = m
        }
      }
      clusterMap.set(clusterKey, {
        count: items.length,
        rep,
        engagement,
        readCount,
        maxCrisis,
      })
    }

    const byDate: DailyPressReportRow[] = [...byDateMap.values()]
      .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate))
      .map(bucket => ({
        publishedDate: bucket.publishedDate,
        totalArticles: bucket.totalArticles,
        pressArticles: bucket.pressArticles,
        socialMentions: bucket.socialMentions,
        positive: bucket.positive,
        neutral: bucket.neutral,
        negative: bucket.negative,
        unanalyzed: bucket.unanalyzed,
        readCountTotal: bucket.readCountTotal,
        engagementTotal: bucket.engagementTotal,
        tier1Count: bucket.tier1Count,
        tier2Count: bucket.tier2Count,
        tier3Count: bucket.tier3Count,
        metricSources: [...bucket.metricSources],
      }))

    const topClusters: EventClusterSummary[] = [...clusterMap.entries()]
      .sort((a, b) => {
        if (b[1].maxCrisis !== a[1].maxCrisis) return b[1].maxCrisis - a[1].maxCrisis
        if (b[1].count !== a[1].count) return b[1].count - a[1].count
        return b[1].engagement - a[1].engagement
      })
      .slice(0, 10)
      .map(([clusterId, entry]) => ({
        clusterId,
        articleCount: entry.count,
        publishedDate: entry.rep.publishedDate,
        title: entry.rep.title,
        publisher: entry.rep.publisher,
        publisherTier: entry.rep.publisherTier,
        url: entry.rep.url,
        sentiment: entry.rep.sentiment,
        crisisLevel: entry.maxCrisis,
        topic: entry.rep.topic,
        summary: entry.rep.summary,
        engagementTotal: entry.engagement,
        readCount: entry.readCount,
      }))

    return {
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
      includeUnanalyzed,
      totals: {
        totalArticles,
        pressArticles,
        socialMentions,
        positive,
        neutral,
        negative,
        readCountTotal: totalReadCount,
        engagementTotal: totalEngagement,
        tier1Count,
        tier2Count,
        tier3Count,
        metricSources: [...allMetricSources],
        dateUncertainExcluded,
      },
      byDate,
      topClusters,
    }
  }

  countByPublishedWindow(fromIso: string, toIso: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM mentions WHERE published_at >= ? AND published_at <= ?')
      .get(fromIso, toIso) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  healthSignals(fromIso: string, toIso: string, separateIds: readonly string[]): HealthSignalGroup[] {
    const rows = this.db.prepare(`
      SELECT
        CASE WHEN id IN (SELECT value FROM json_each(?)) THEN id END AS separate_id,
        sentiment,
        crisis_level,
        COUNT(*) AS cnt
      FROM mentions
      WHERE published_at >= ? AND published_at <= ?
      GROUP BY 1, 2, 3
    `).all(JSON.stringify(separateIds), fromIso, toIso) as Array<{
      separate_id: string | null
      sentiment: Sentiment | null
      crisis_level: number | null
      cnt: number
    }>
    return rows.map((r) => ({
      id: r.separate_id,
      sentiment: r.sentiment,
      crisisLevel: Math.max(0, Math.min(3, Number(r.crisis_level ?? 0))) as CrisisLevel,
      count: Number(r.cnt),
    }))
  }

  findRecentForClustering(windowStartIso: string, limit = 200): RecentClusterCandidate[] {
    const rows = this.db.prepare(`
      SELECT id, title, published_at, event_cluster_id, summary, content
      FROM mentions
      WHERE published_at >= ?
      ORDER BY published_at DESC
      LIMIT ?
    `).all(windowStartIso, limit) as Array<{
      id: string
      title: string
      published_at: string
      event_cluster_id: string | null
      summary: string | null
      content: string | null
    }>
    return rows.map(r => ({
      id: r.id,
      title: r.title,
      publishedAt: r.published_at,
      eventClusterId: r.event_cluster_id ?? null,
      summary: r.summary ?? null,
      content: r.content ?? null,
    }))
  }

  close(): void {
    this.db.close()
  }
}
