import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ChannelType,
  CrisisLevel,
  HandledStatus,
  MentionWithOverride,
  OverviewClusterSummary,
  OverviewDateRange,
  OverviewQuery,
  OverviewResponse,
  Sentiment,
  SocialCareTag,
} from '../../types.ts'
import {
  ClientApiError,
  deleteMentions,
  fetchOverview,
  runAiAction,
  saveLabelOverride,
  triggerFetchMentions,
} from '../api.ts'
import { formatIsoDatesInText } from '../../format-date.ts'
import { DEFAULT_PAGE_SIZE, Pagination, resolvePage } from '../components/Pagination.tsx'
import { AiWorking, ChangeBadge, Reveal, slideDirection, type SlideDirection } from '../components/Transitions.tsx'
import { DailyTrendChart, SentimentBreakdownBar } from '../components/Charts.tsx'
import { AnimatedNumber, DashboardSkeleton, SpinnerIcon } from '../components/Motion.tsx'
import { ListSkeleton } from '../components/Skeletons.tsx'
import {
  buildClusterQuickView,
  buildQuickViewChatPrompt,
  ClusterQuickView,
} from '../components/ClusterQuickView.tsx'
import type { ClientContext } from '../types.ts'
import {
  CRISIS_BADGE,
  formatNumber,
  formatVnDate,
  formatVnDateTime,
  MENTION_SORT_LABELS,
  openInChat,
  safeHttpUrl,
  safeText,
  SENTIMENT_BADGE,
  shiftDaysIso,
  SOCIAL_CARE_BADGE,
  sortMentions,
  todayIsoVietnam,
  type MentionSortMode,
} from '../utils.ts'

const TRIAGE_ROLLING_BATCH_SIZE = 20
const TRIAGE_MAX_BATCHES = 25

interface TriageProgressState {
  done: number
  total: number
  remaining: number
  batch: number
}

export interface OverviewTabProps {
  ctx?: ClientContext
  initialData?: OverviewResponse | null
  initialError?: string | null
}

interface OverrideDraft {
  isRelevant: boolean
  isOldRecycled: boolean
  sentiment: Sentiment
  crisisLevel: CrisisLevel
  socialCareTag: SocialCareTag
  handledStatus: HandledStatus
  note: string
}

export type QuickGroup = 'all' | 'risk' | 'customer' | 'positive'

export const QUICK_GROUP_LABEL: Record<QuickGroup, string> = {
  all: 'Tất cả',
  risk: 'Rủi ro',
  customer: 'Phản hồi khách',
  positive: 'Tích cực',
}

export type DateRangePreset = 'all' | '24h' | '7d' | '30d' | 'custom'

export const DATE_RANGE_PRESET_LABELS: Record<DateRangePreset, string> = {
  all: 'Toàn bộ',
  '24h': '24 giờ',
  '7d': '7 ngày',
  '30d': '30 ngày',
  custom: 'Tùy chọn',
}

export const SCAN_WINDOW_OPTIONS: ReadonlyArray<{ hours: number; label: string }> = [
  { hours: 48, label: '48 giờ' },
  { hours: 168, label: '7 ngày' },
  { hours: 336, label: '14 ngày' },
  { hours: 720, label: '30 ngày' },
]

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

const VN_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

function formatTimestampToVnDate(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '—'
  if (ISO_DATE_ONLY_RE.test(trimmed)) {
    return formatVnDate(trimmed)
  }
  const ms = Date.parse(trimmed)
  if (Number.isFinite(ms)) {
    return VN_DATE_FORMATTER.format(new Date(ms))
  }
  return formatVnDate(trimmed)
}

export function resolveDatePresetBounds(
  preset: DateRangePreset,
  customFrom: string,
  customTo: string,
  todayIso: string = todayIsoVietnam(),
): { dateFrom?: string; dateTo?: string } {
  if (preset === 'all') return {}
  if (preset === '24h') return { dateFrom: shiftDaysIso(todayIso, -1), dateTo: todayIso }
  if (preset === '7d') return { dateFrom: shiftDaysIso(todayIso, -6), dateTo: todayIso }
  if (preset === '30d') return { dateFrom: shiftDaysIso(todayIso, -29), dateTo: todayIso }
  const validFrom = ISO_DATE_ONLY_RE.test(customFrom) ? customFrom : undefined
  const validTo = ISO_DATE_ONLY_RE.test(customTo) ? customTo : undefined
  return { dateFrom: validFrom, dateTo: validTo }
}

export function formatOverviewDateRange(dateRange?: OverviewDateRange | null): string | null {
  if (!dateRange) return null
  const fromRaw = dateRange.earliestPublishedAt ?? dateRange.filterDateFrom
  const toRaw = dateRange.latestPublishedAt ?? dateRange.filterDateTo
  if (!fromRaw && !toRaw) return null
  const fromLabel = fromRaw ? formatTimestampToVnDate(fromRaw) : '—'
  const toLabel = toRaw ? formatTimestampToVnDate(toRaw) : '—'
  if (fromLabel === '—' && toLabel === '—') return null
  if (fromLabel === toLabel) return fromLabel
  return `${fromLabel} – ${toLabel}`
}

/** Client-side shortcut filter for the detailed feed; no server round trip. */
export function matchesQuickGroup(
  m: Pick<MentionWithOverride, 'sentiment' | 'crisisLevel' | 'socialCareTag'>,
  group: QuickGroup,
): boolean {
  switch (group) {
    case 'risk':
      return m.crisisLevel >= 1 || m.sentiment === 'negative'
    case 'customer':
      return m.socialCareTag === 'real_customer'
    case 'positive':
      return m.sentiment === 'positive'
    default:
      return true
  }
}

export function buildContentExcerpt(
  content: string | undefined | null,
  title: string | undefined | null,
  maxLen = 180,
): string | null {
  if (!content) return null
  const cleaned = content
    .replace(/&nbsp;/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return null
  const normalizedTitle = (title ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (normalizedTitle && cleaned.toLowerCase() === normalizedTitle) return null
  if (cleaned.length <= maxLen) return cleaned
  const sliced = cleaned.slice(0, maxLen)
  const lastSpace = sliced.lastIndexOf(' ')
  const cut = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced
  return `${cut.trimEnd()}…`
}

function buildMentionChatPrompt(m: MentionWithOverride): string {
  const safeUrl = safeHttpUrl(m.url)
  return [
    `Phân tích bài viết từ kho Lắng nghe dư luận: "${safeText(m.title)}"`,
    `- Kênh: ${m.channelType === 'press' ? 'Báo chí' : 'Mạng xã hội'} | Nguồn: ${safeText(m.publisher)} (Tier ${m.publisherTier}) | Ngày đăng: ${safeText(m.publishedDate)}`,
    `- Cấp độ: ${CRISIS_BADGE[m.crisisLevel].label} | Sắc thái: ${SENTIMENT_BADGE[m.sentiment ?? 'pending'].label}`,
    safeUrl ? `- Liên kết gốc: ${safeUrl}` : '',
    m.summary ? `- Tóm tắt: ${m.summary}` : '',
    'Hãy đề xuất phương án xử lý truyền thông / phản hồi phù hợp trên GenAI Platform.',
  ]
    .filter(Boolean)
    .join('\n')
}

function healthColor(score: number | null | undefined): string {
  if (typeof score !== 'number') return 'var(--sl-muted)'
  if (score >= 70) return 'var(--sl-ok)'
  return score >= 45 ? 'var(--sl-warn)' : 'var(--sl-danger)'
}

export function OverviewTab({
  ctx,
  initialData,
  initialError,
}: OverviewTabProps): React.ReactElement {
  const [data, setData] = useState<OverviewResponse | null>(initialData ?? null)
  const [loading, setLoading] = useState<boolean>(initialData === undefined && !initialError)
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [triageProgress, setTriageProgress] = useState<TriageProgressState | null>(null)
  const triageAbortRef = useRef<AbortController | null>(null)

  const [datePreset, setDatePreset] = useState<DateRangePreset>('all')
  const [customDateFrom, setCustomDateFrom] = useState<string>(() => shiftDaysIso(todayIsoVietnam(), -6))
  const [customDateTo, setCustomDateTo] = useState<string>(() => todayIsoVietnam())
  const [scanSinceHours, setScanSinceHours] = useState<number>(48)

  const [channelFilter, setChannelFilter] = useState<ChannelType | 'all'>('all')
  const [sentimentFilter, setSentimentFilter] = useState<Sentiment | 'all'>('all')
  const [minCrisisLevel, setMinCrisisLevel] = useState<CrisisLevel>(0)
  const [excludeOldRecycled, setExcludeOldRecycled] = useState<boolean>(true)
  const [onlyRelevant, setOnlyRelevant] = useState<boolean>(false)
  const [search, setSearch] = useState<string>('')
  const [sortBy, setSortBy] = useState<MentionSortMode>('newest')

  const [editingMentionId, setEditingMentionId] = useState<string | null>(null)
  const [overrideDraft, setOverrideDraft] = useState<OverrideDraft | null>(null)
  const [confirmDeleteMentionId, setConfirmDeleteMentionId] = useState<string | null>(null)
  const [hotspotsCollapsed, setHotspotsCollapsed] = useState<boolean>(false)
  const [showAllClusters, setShowAllClusters] = useState<boolean>(false)
  const [quickViewClusterId, setQuickViewClusterId] = useState<string | null>(null)
  const [quickGroup, setQuickGroup] = useState<QuickGroup>('all')
  const detailFeedRef = useRef<HTMLDivElement | null>(null)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)

  const effectiveDateBounds = useMemo(
    () => resolveDatePresetBounds(datePreset, customDateFrom, customDateTo),
    [datePreset, customDateFrom, customDateTo],
  )

  const feedKey = JSON.stringify([
    effectiveDateBounds.dateFrom ?? '',
    effectiveDateBounds.dateTo ?? '',
    channelFilter,
    sentimentFilter,
    minCrisisLevel,
    excludeOldRecycled,
    onlyRelevant,
    search,
    sortBy,
    quickGroup,
    pageSize,
  ])
  const [pageState, setPageState] = useState({ feedKey, page: 1 })
  const [pageDirection, setPageDirection] = useState<SlideDirection>('forward')

  const currentQuery = useMemo<OverviewQuery>(
    () => ({
      dateFrom: effectiveDateBounds.dateFrom,
      dateTo: effectiveDateBounds.dateTo,
      channelType: channelFilter,
      sentiment: sentimentFilter,
      minCrisisLevel: minCrisisLevel > 0 ? minCrisisLevel : undefined,
      excludeOldRecycled,
      onlyRelevant,
      search: search.trim() || undefined,
      limit: 200,
    }),
    [
      effectiveDateBounds.dateFrom,
      effectiveDateBounds.dateTo,
      channelFilter,
      sentimentFilter,
      minCrisisLevel,
      excludeOldRecycled,
      onlyRelevant,
      search,
    ],
  )

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetchOverview(currentQuery, signal)
        setData(res)
      } catch (err) {
        if (signal?.aborted) return
        setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu tổng quan.')
      } finally {
        // An aborted request was superseded; the newer one still owns the loading state.
        if (!signal?.aborted) setLoading(false)
      }
    },
    [currentQuery],
  )

  useEffect(() => {
    if (initialData !== undefined || initialError !== undefined) return undefined
    const ac = new AbortController()
    void loadData(ac.signal)
    return () => ac.abort()
  }, [initialData, initialError, loadData])

  useEffect(() => {
    return () => {
      triageAbortRef.current?.abort()
    }
  }, [])

  const handleScanNow = async () => {
    setBusyAction('fetch')
    setNotice(null)
    try {
      const res = await triggerFetchMentions({ sinceHours: scanSinceHours, runTriage: true })
      const analyzedCount = res.analyzed ?? 0
      const remainingCount = res.remainingPending ?? 0
      setNotice({
        tone: 'ok',
        text:
          res.message ??
          `Đã quét tin thành công: thu thập ${formatNumber(res.fetched ?? 0)} bài, lưu mới ${formatNumber(res.inserted ?? 0)} bài, AI đã phân tích ${formatNumber(analyzedCount)} bài${remainingCount > 0 ? ` (còn ${formatNumber(remainingCount)} bài chờ)` : ''}.`,
      })
      await loadData()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Quét tin thất bại.',
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handleStopTriage = () => {
    triageAbortRef.current?.abort()
  }

  const handleTriageBatch = async () => {
    const initialPending = data?.kpis.pending ?? 0
    const ac = new AbortController()
    triageAbortRef.current = ac
    setBusyAction('triage')
    setNotice(null)
    setTriageProgress({
      done: 0,
      total: initialPending,
      remaining: initialPending,
      batch: 1,
    })

    let totalAnalyzed = 0
    let totalSkipped = 0
    let prevRemaining: number | null = initialPending > 0 ? initialPending : null
    let lastRemaining = initialPending
    let stoppedByUser = false

    try {
      for (let batchIdx = 1; batchIdx <= TRIAGE_MAX_BATCHES; batchIdx += 1) {
        if (ac.signal.aborted) {
          stoppedByUser = true
          break
        }

        setTriageProgress({
          done: totalAnalyzed,
          total: Math.max(initialPending, totalAnalyzed + lastRemaining),
          remaining: lastRemaining,
          batch: batchIdx,
        })

        const res = await runAiAction(
          { action: 'triage_batch', maxBatchSize: TRIAGE_ROLLING_BATCH_SIZE },
          ac.signal,
        )
        const batchAnalyzed = res.triageBatch?.analyzed ?? 0
        const batchSkipped = res.triageBatch?.skippedUserOverridden ?? 0
        const nextRemaining =
          res.triageBatch?.remainingPending ?? Math.max(0, lastRemaining - batchAnalyzed)

        totalAnalyzed += batchAnalyzed
        totalSkipped += batchSkipped
        lastRemaining = nextRemaining

        setTriageProgress({
          done: totalAnalyzed,
          total: Math.max(initialPending, totalAnalyzed + nextRemaining),
          remaining: nextRemaining,
          batch: batchIdx,
        })

        if (!ac.signal.aborted) {
          await loadData()
        }

        if (ac.signal.aborted) {
          stoppedByUser = true
          break
        }
        if (nextRemaining === 0 || batchAnalyzed === 0) {
          break
        }
        if (prevRemaining !== null && nextRemaining >= prevRemaining) {
          break
        }
        prevRemaining = nextRemaining
      }

      if (stoppedByUser) {
        await loadData()
        setNotice({
          tone: 'info',
          text: `Đã dừng phân tích AI: đã chấm ${formatNumber(totalAnalyzed)} bài (còn ${formatNumber(lastRemaining)} bài chờ).`,
        })
      } else {
        setNotice({
          tone: 'ok',
          text: `Hoàn tất phân tích AI: đã chấm ${formatNumber(totalAnalyzed)} bài (còn ${formatNumber(lastRemaining)} bài chờ)${totalSkipped > 0 ? ` · bảo toàn ${formatNumber(totalSkipped)} bài đã chỉnh tay` : ''}.`,
        })
      }
    } catch (err) {
      const isAbort =
        ac.signal.aborted ||
        (err instanceof ClientApiError && err.code === 'ABORTED') ||
        (err instanceof Error && err.name === 'AbortError')
      if (isAbort) {
        await loadData()
        setNotice({
          tone: 'info',
          text: `Đã dừng phân tích AI: đã chấm ${formatNumber(totalAnalyzed)} bài (còn ${formatNumber(lastRemaining)} bài chờ).`,
        })
      } else {
        if (totalAnalyzed > 0) {
          await loadData()
        }
        const detail = err instanceof Error ? err.message : 'Phân tích AI thất bại.'
        setNotice({
          tone: 'error',
          text:
            totalAnalyzed > 0
              ? `Phân tích AI tạm dừng sau khi đã chấm ${formatNumber(totalAnalyzed)} bài (còn ${formatNumber(lastRemaining)} bài chờ): ${detail}`
              : detail,
        })
      }
    } finally {
      triageAbortRef.current = null
      setTriageProgress(null)
      setBusyAction(null)
    }
  }

  const handleOpenChat = (prompt: string) => {
    const res = openInChat(ctx, prompt)
    if (!res.ok) {
      setNotice({ tone: 'error', text: res.message })
    }
  }

  const openInlineEditor = (m: MentionWithOverride) => {
    setEditingMentionId(m.id)
    setConfirmDeleteMentionId(null)
    setOverrideDraft({
      isRelevant: m.isRelevant !== false,
      isOldRecycled: Boolean(m.isOldRecycled),
      sentiment: m.sentiment ?? 'neutral',
      crisisLevel: m.crisisLevel,
      socialCareTag: m.socialCareTag ?? 'normal',
      handledStatus: m.handledStatus ?? 'new',
      note: m.overrideNote ?? '',
    })
  }

  const handleSaveOverride = async (mentionId: string) => {
    if (!overrideDraft) return
    setBusyAction(`override-${mentionId}`)
    setNotice(null)
    try {
      await saveLabelOverride({
        mentionId,
        isRelevant: overrideDraft.isRelevant,
        isOldRecycled: overrideDraft.isOldRecycled,
        sentiment: overrideDraft.sentiment,
        crisisLevel: overrideDraft.crisisLevel,
        socialCareTag: overrideDraft.socialCareTag,
        handledStatus: overrideDraft.handledStatus,
        note: overrideDraft.note.trim() || undefined,
        userOverridden: true,
      })
      setEditingMentionId(null)
      setOverrideDraft(null)
      setConfirmDeleteMentionId(null)
      setNotice({ tone: 'ok', text: 'Đã lưu nhãn kiểm duyệt và cập nhật KPI tức thì.' })
      await loadData()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Lưu nhãn chỉnh tay thất bại.',
      })
    } finally {
      setBusyAction(null)
    }
  }

  const handleDeleteMention = async (mentionId: string) => {
    setBusyAction(`delete-${mentionId}`)
    setNotice(null)
    try {
      await deleteMentions([mentionId])
      setEditingMentionId(null)
      setOverrideDraft(null)
      setConfirmDeleteMentionId(null)
      setNotice({ tone: 'ok', text: 'Đã xóa bài viết không liên quan khỏi kho dữ liệu.' })
      await loadData()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Xóa bài viết thất bại.',
      })
    } finally {
      setBusyAction(null)
    }
  }

  const storageLabel =
    data?.storageStatus.mode === 'gcp'
      ? data.storageStatus.workflowBackend === 'bigquery'
        ? 'Cloud Run · BigQuery'
        : 'Cloud Run · BigQuery + Firestore'
      : 'Lưu cục bộ SQLite'

  const kpis = data?.kpis
  const mentions = data?.mentions ?? []
  const clusters = data?.clusters ?? []
  const dateRangeLabel = formatOverviewDateRange(data?.dateRange)
  const highCrisisMentions = mentions.filter((m) => m.crisisLevel >= 2).length
  const sortedMentions = useMemo(
    () => sortMentions(mentions.filter((m) => matchesQuickGroup(m, quickGroup)), sortBy),
    [mentions, sortBy, quickGroup],
  )
  const riskSpotlight = useMemo(
    () =>
      sortMentions(
        mentions.filter((m) => m.crisisLevel >= 1 || m.sentiment === 'negative'),
        'crisis',
      ),
    [mentions],
  )
  const page = resolvePage(pageState, feedKey, data ? sortedMentions.length : null, pageSize)
  // Persist resets and clamps so that a list that grows again does not jump back to an old page.
  if (page !== pageState.page || feedKey !== pageState.feedKey) {
    setPageState({ feedKey, page })
  }
  const pageStart = (page - 1) * pageSize
  const pageMentions = sortedMentions.slice(pageStart, pageStart + pageSize)

  const handlePageChange = (next: number) => {
    setPageDirection(slideDirection(page, next))
    setPageState({ feedKey, page: next })
    if (typeof detailFeedRef.current?.scrollIntoView === 'function') {
      detailFeedRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const { unifiedClusters, riskCount, hasHighRisk, latestPublishedAtByClusterId } = useMemo(() => {
    const mentionById = new Map<string, MentionWithOverride>()
    for (const m of mentions) {
      mentionById.set(m.id, m)
    }

    const resolveLatestMs = (cl: OverviewClusterSummary): { ms: number; iso?: string } => {
      let latestMs = Number.NEGATIVE_INFINITY
      let latestIso: string | undefined
      for (const mid of cl.mentionIds) {
        const m = mentionById.get(mid)
        if (!m?.publishedAt) continue
        const ms = Date.parse(m.publishedAt)
        if (Number.isFinite(ms) && ms > latestMs) {
          latestMs = ms
          latestIso = m.publishedAt
        }
      }
      if (!Number.isFinite(latestMs) && cl.publishedDate) {
        const fallbackMs = Date.parse(`${cl.publishedDate}T00:00:00+07:00`)
        if (Number.isFinite(fallbackMs)) latestMs = fallbackMs
      }
      return { ms: latestMs, iso: latestIso }
    }

    const seenClusterIds = new Set<string>()
    const seenMentionIds = new Set<string>()
    const dedupedRisk: OverviewClusterSummary[] = []
    const dedupedNormal: OverviewClusterSummary[] = []

    for (const cl of clusters) {
      if (seenClusterIds.has(cl.clusterId)) continue
      if (cl.mentionIds.length > 0 && cl.mentionIds.every((mid) => seenMentionIds.has(mid))) continue
      seenClusterIds.add(cl.clusterId)
      for (const mid of cl.mentionIds) {
        seenMentionIds.add(mid)
      }
      if (cl.crisisLevel >= 1 || cl.sentiment === 'negative') {
        dedupedRisk.push(cl)
      } else {
        dedupedNormal.push(cl)
      }
    }

    const syntheticByClusterId = new Map<string, OverviewClusterSummary>()
    for (const m of riskSpotlight) {
      if (seenMentionIds.has(m.id)) continue
      if (m.eventClusterId && seenClusterIds.has(m.eventClusterId)) {
        const synthetic = syntheticByClusterId.get(m.eventClusterId)
        if (synthetic) {
          synthetic.articleCount += 1
          synthetic.mentionIds.push(m.id)
          synthetic.engagementTotal += m.engagementTotal
          if (m.crisisLevel > synthetic.crisisLevel) synthetic.crisisLevel = m.crisisLevel
          if (!synthetic.channels.includes(m.channelType)) synthetic.channels.push(m.channelType)
          seenMentionIds.add(m.id)
        }
        continue
      }
      const syntheticClusterId = m.eventClusterId ?? `mention-${m.id}`
      seenClusterIds.add(syntheticClusterId)
      seenMentionIds.add(m.id)
      const created: OverviewClusterSummary = {
        clusterId: syntheticClusterId,
        title: m.title,
        publishedDate: m.publishedDate,
        articleCount: 1,
        channels: [m.channelType],
        sentiment: m.sentiment,
        crisisLevel: m.crisisLevel,
        topic: m.topic,
        summary: m.summary,
        topUrl: m.url,
        topPublisher: m.publisher,
        mentionIds: [m.id],
        engagementTotal: m.engagementTotal,
      }
      syntheticByClusterId.set(syntheticClusterId, created)
      dedupedRisk.push(created)
    }

    dedupedRisk.sort((a, b) => {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel
      const aTime = resolveLatestMs(a).ms
      const bTime = resolveLatestMs(b).ms
      if (aTime !== bTime) return bTime - aTime
      return b.articleCount - a.articleCount
    })

    const combined = [...dedupedRisk, ...dedupedNormal]
    const latestMap = new Map<string, string>()
    for (const cl of combined) {
      const { iso } = resolveLatestMs(cl)
      if (iso) latestMap.set(cl.clusterId, iso)
    }

    return {
      unifiedClusters: combined,
      riskCount: riskSpotlight.length > 0 ? riskSpotlight.length : dedupedRisk.length,
      hasHighRisk: dedupedRisk.some((cl) => cl.crisisLevel >= 2),
      latestPublishedAtByClusterId: latestMap,
    }
  }, [clusters, mentions, riskSpotlight])

  const quickViewCluster = quickViewClusterId
    ? (unifiedClusters.find((cl) => cl.clusterId === quickViewClusterId) ?? null)
    : null
  const hotspotCount = unifiedClusters.filter((cl) => cl.crisisLevel >= 2).length

  const handleFilterAllRisks = () => {
    const hasCrisisLevel = riskSpotlight.some((m) => m.crisisLevel >= 1)
    if (hasCrisisLevel) {
      setMinCrisisLevel(1)
      setSentimentFilter('all')
    } else {
      setMinCrisisLevel(0)
      setSentimentFilter('negative')
    }
    if (typeof detailFeedRef.current?.scrollIntoView === 'function') {
      detailFeedRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  return (
    <div className="gaip-view gaip-sl-overview" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div className="gaip-sl-topbar">
        <div className="gaip-sl-actions-row">
          <span className="gaip-sl-storage-pill" data-storage-mode={data?.storageStatus.mode ?? 'local'}>
            <span
              className="gaip-live-dot"
              data-mode={data?.storageStatus.mode === 'gcp' ? 'gcp' : 'local'}
              aria-hidden="true"
            />
            {storageLabel}
          </span>
          {data?.generatedAt ? (
            <span className="gaip-sl-muted" style={{ fontSize: '11.5px' }}>
              {`Cập nhật: ${formatVnDateTime(data.generatedAt)}`}
            </span>
          ) : null}
        </div>

        <div className="gaip-sl-actions-row">
          <div className="gaip-sl-scan-group">
            <select
              aria-label="Chọn tầm quét tin"
              className="gaip-sl-select gaip-sl-scan-select"
              value={String(scanSinceHours)}
              disabled={busyAction !== null}
              onChange={(e) => setScanSinceHours(Number(e.target.value))}
            >
              {SCAN_WINDOW_OPTIONS.map((opt) => (
                <option key={opt.hours} value={String(opt.hours)}>
                  {`Quét ${opt.label}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="gaip-sl-btn gaip-sl-btn-primary"
              disabled={busyAction !== null}
              onClick={() => {
                void handleScanNow()
              }}
            >
              {busyAction === 'fetch' ? <SpinnerIcon /> : null}
              {busyAction === 'fetch' ? 'Đang quét & phân tích AI...' : 'Quét tin ngay'}
            </button>
          </div>
          <div className="gaip-sl-triage-group">
            <button
              type="button"
              className="gaip-sl-btn"
              data-testid="triage-batch-btn"
              disabled={busyAction !== null || (data !== null && (kpis?.pending ?? 0) === 0)}
              title={
                data !== null && (kpis?.pending ?? 0) === 0
                  ? 'Tất cả bài viết trong kỳ đã được AI phân tích'
                  : 'Tự động phân tích AI cuốn chiếu toàn bộ bài đang chờ'
              }
              onClick={() => {
                void handleTriageBatch()
              }}
            >
              {busyAction === 'triage' ? <SpinnerIcon /> : null}
              {busyAction === 'triage'
                ? 'Đang phân tích AI...'
                : (kpis?.pending ?? 0) > 0
                  ? `Phân tích AI (${formatNumber(kpis?.pending ?? 0)} bài chờ)`
                  : data !== null
                    ? 'Đã phân tích đủ'
                    : 'Phân tích AI bài mới'}
            </button>
            {busyAction === 'triage' ? (
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                data-testid="triage-stop-btn"
                onClick={handleStopTriage}
              >
                Dừng
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="gaip-sl-btn"
            disabled={loading || busyAction !== null}
            onClick={() => {
              void loadData()
            }}
          >
            {loading && data ? <SpinnerIcon /> : null}
            Làm mới
          </button>
        </div>
      </div>

      <Reveal open={notice !== null}>
        {notice ? (
          <div key={notice.text} className="gaip-sl-notice" data-tone={notice.tone}>
            <span>{notice.text}</span>
            <button
              type="button"
              className="gaip-sl-btn gaip-sl-btn-sm"
              onClick={() => setNotice(null)}
            >
              Đóng
            </button>
          </div>
        ) : null}
      </Reveal>

      <Reveal open={busyAction === 'triage'}>
        {busyAction === 'triage' ? (
          <div className="gaip-sl-triage-banner" data-testid="triage-progress-banner">
            <div className="gaip-sl-triage-banner-row">
              <AiWorking
                label={
                  triageProgress && triageProgress.total > 0
                    ? `Đang phân tích AI: đã chấm ${formatNumber(triageProgress.done)} / ${formatNumber(triageProgress.total)} bài (còn ${formatNumber(triageProgress.remaining)} bài chờ)...`
                    : 'Đang phân tích AI các bài chờ...'
                }
              />
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                onClick={handleStopTriage}
              >
                Dừng
              </button>
            </div>
            {triageProgress && triageProgress.total > 0 ? (
              <div className="gaip-sl-triage-progress-track" aria-hidden="true">
                <div
                  className="gaip-sl-triage-progress-fill"
                  style={{
                    width: `${Math.min(100, Math.round((triageProgress.done / Math.max(1, triageProgress.total)) * 100))}%`,
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </Reveal>

      {error ? (
        <div className="gaip-sl-notice" data-tone="error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            onClick={() => {
              void loadData()
            }}
          >
            Thử lại
          </button>
        </div>
      ) : null}

      {highCrisisMentions > 0 ? (
        <div className="gaip-sl-critical-summary" role="status">
          <strong>{`${formatNumber(highCrisisMentions)} bài Cấp 2–3 trong bộ lọc hiện tại`}</strong>
          <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={() => { setMinCrisisLevel(2); setQuickGroup("all"); detailFeedRef.current?.scrollIntoView({ behavior: "smooth" }) }}>Xem luồng tin</button>
        </div>
      ) : null}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : (
        <details className="gaip-sl-analytics">
          <summary>Tổng quan phân tích</summary>
          <div className="gaip-sl-kpi-grid">
            <div className="gaip-sl-card">
              <div className="gaip-sl-kpi-label">Tổng tin đề cập trong kỳ</div>
              <div className="gaip-sl-kpi-value">
                <AnimatedNumber value={kpis?.totalMentions ?? 0} />
              </div>
              {dateRangeLabel || (kpis?.totalMentions ?? 0) > mentions.length ? (
                <div className="gaip-sl-kpi-range" data-testid="kpi-date-range">
                  {[
                    dateRangeLabel ? `Khoảng ngày: ${dateRangeLabel}` : null,
                    (kpis?.totalMentions ?? 0) > mentions.length
                      ? `Đang hiển thị ${formatNumber(mentions.length)} bài mới nhất`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              ) : null}
              <div className="gaip-sl-kpi-hint">
                {`+${formatNumber(kpis?.positive ?? 0)} tích cực · ${formatNumber(kpis?.neutral ?? 0)} trung tính · -${formatNumber(kpis?.negative ?? 0)} tiêu cực`}
              </div>
            </div>

            <div className="gaip-sl-card">
              <div className="gaip-sl-kpi-label">Điểm sức khỏe thương hiệu</div>
              <div className="gaip-sl-kpi-value" style={{ color: healthColor(kpis?.healthScore) }}>
                {typeof kpis?.healthScore === 'number' ? (
                  <AnimatedNumber value={kpis.healthScore} suffix="/100" flashOnChange />
                ) : kpis ? (
                  'Chưa đủ dữ liệu'
                ) : (
                  '—'
                )}
              </div>
              {kpis ? (
                <div className="gaip-sl-kpi-hint">
                  {`Dựa trên ${formatNumber(kpis.healthAnalyzed)}/${formatNumber(kpis.healthTotal)} bài đã phân tích (7 ngày)`}
                </div>
              ) : null}
            </div>

            <div className="gaip-sl-card">
              <div className="gaip-sl-kpi-label">Điểm nóng cần lưu ý</div>
              <div
                className="gaip-sl-kpi-value"
                style={{ color: hotspotCount > 0 ? 'var(--sl-danger)' : 'var(--sl-ok)' }}
              >
                <AnimatedNumber value={hotspotCount} />
              </div>
              <div className="gaip-sl-kpi-hint">Cụm/tin rủi ro Cấp 2–3 trong kỳ</div>
            </div>

            <div className="gaip-sl-card">
              <div className="gaip-sl-kpi-label">Tỷ lệ đột biến 24h vs nền</div>
              <div className="gaip-sl-kpi-value">
                {typeof kpis?.spikeRatio24h === 'number' && Number.isFinite(kpis.spikeRatio24h) ? (
                  <AnimatedNumber value={kpis.spikeRatio24h} decimals={1} suffix="x" />
                ) : (
                  '—'
                )}
              </div>
              <div className="gaip-sl-kpi-hint">
                {`${formatNumber(kpis?.pending ?? 0)} bài đang chờ AI phân tích`}
              </div>
            </div>
          </div>

          <div className="gaip-sl-charts-grid">
            <DailyTrendChart series={data?.dailySeries ?? []} />
            <SentimentBreakdownBar
              positive={kpis?.positive ?? 0}
              neutral={kpis?.neutral ?? 0}
              negative={kpis?.negative ?? 0}
              pending={kpis?.pending ?? 0}
              crisisCount={highCrisisMentions}
            />
          </div>
        </details>
      )}

      <div className="gaip-sl-filter-bar">
        <div className="gaip-sl-date-bar" role="group" aria-label="Bộ lọc khoảng ngày">
          <div className="gaip-sl-date-pills">
            {(['all', '24h', '7d', '30d', 'custom'] as DateRangePreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                className="gaip-sl-date-pill"
                data-active={datePreset === preset}
                aria-pressed={datePreset === preset}
                onClick={() => setDatePreset(preset)}
              >
                {DATE_RANGE_PRESET_LABELS[preset]}
              </button>
            ))}
          </div>
          {datePreset === 'custom' ? (
            <div className="gaip-sl-date-custom">
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span>Từ ngày</span>
                <input
                  type="date"
                  aria-label="Từ ngày"
                  className="gaip-sl-input gaip-sl-date-input"
                  value={customDateFrom}
                  max={customDateTo || undefined}
                  onChange={(e) => setCustomDateFrom(e.target.value)}
                />
              </label>
              <span aria-hidden="true">–</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span>Đến ngày</span>
                <input
                  type="date"
                  aria-label="Đến ngày"
                  className="gaip-sl-input gaip-sl-date-input"
                  value={customDateTo}
                  min={customDateFrom || undefined}
                  onChange={(e) => setCustomDateTo(e.target.value)}
                />
              </label>
            </div>
          ) : null}
        </div>

        <select
          aria-label="Lọc theo kênh"
          className="gaip-sl-select"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as ChannelType | 'all')}
        >
          <option value="all">Tất cả kênh</option>
          <option value="press">Báo chí</option>
          <option value="social">Mạng xã hội</option>
        </select>

        <select
          aria-label="Lọc theo sắc thái"
          className="gaip-sl-select"
          value={sentimentFilter}
          onChange={(e) => setSentimentFilter(e.target.value as Sentiment | 'all')}
        >
          <option value="all">Tất cả sắc thái</option>
          <option value="positive">Tích cực</option>
          <option value="neutral">Trung tính</option>
          <option value="negative">Tiêu cực</option>
        </select>

        <select
          aria-label="Lọc theo cấp độ khủng hoảng"
          className="gaip-sl-select"
          value={String(minCrisisLevel)}
          onChange={(e) => setMinCrisisLevel(Number(e.target.value) as CrisisLevel)}
        >
          <option value="0">Mọi cấp độ (0–3)</option>
          <option value="1">Từ Cấp 1 · Lưu ý</option>
          <option value="2">Từ Cấp 2 · Cảnh báo sớm</option>
          <option value="3">Chỉ Cấp 3 · Khẩn cấp</option>
        </select>

        <label className="gaip-sl-checkbox-label">
          <input
            type="checkbox"
            checked={excludeOldRecycled}
            onChange={(e) => setExcludeOldRecycled(e.target.checked)}
          />
          Ẩn tin cũ đào lại
        </label>

        <label className="gaip-sl-checkbox-label">
          <input
            type="checkbox"
            checked={onlyRelevant}
            onChange={(e) => setOnlyRelevant(e.target.checked)}
          />
          Ẩn bài lan man
        </label>

        <select
          aria-label="Sắp xếp luồng tin"
          className="gaip-sl-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as MentionSortMode)}
        >
          {(Object.keys(MENTION_SORT_LABELS) as MentionSortMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {MENTION_SORT_LABELS[mode]}
            </option>
          ))}
        </select>

        <input
          type="search"
          aria-label="Tìm kiếm từ khóa tiếng Việt"
          className="gaip-sl-input"
          placeholder="Tìm từ khóa (Phú Quốc, APEC, cáp treo...)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: 1, minWidth: 200 }}
        />
      </div>

      {unifiedClusters.length > 0 ? (
        <div
          className="gaip-sl-card"
          style={
            riskCount > 0
              ? {
                  borderColor: hasHighRisk
                    ? 'var(--sl-danger-border)'
                    : 'var(--sl-warn-border)',
                }
              : undefined
          }
        >
          <div className="gaip-sl-accordion-header-row">
            <button
              type="button"
              className="gaip-sl-accordion-trigger"
              aria-expanded={!hotspotsCollapsed}
              onClick={() => setHotspotsCollapsed((prev) => !prev)}
            >
              <span
                className="gaip-sl-accordion-chevron"
                data-collapsed={hotspotsCollapsed}
                aria-hidden="true"
              >
                {hotspotsCollapsed ? '▸' : '▾'}
              </span>
              <strong>Điểm nóng &amp; Cụm sự vụ nổi bật</strong>
              {riskCount > 0 ? (
                <span
                  className={`gaip-sl-badge${hasHighRisk ? ' gaip-crisis-beacon' : ''}`}
                  style={
                    hasHighRisk
                      ? {
                          background: 'var(--sl-danger-bg)',
                          color: 'var(--sl-danger)',
                          borderColor: 'var(--sl-danger-border)',
                        }
                      : {
                          background: 'var(--sl-warn-bg)',
                          color: 'var(--sl-warn)',
                          borderColor: 'var(--sl-warn-border)',
                        }
                  }
                >
                  {`${formatNumber(riskCount)} tin rủi ro`}
                </span>
              ) : null}
              <span
                className="gaip-sl-badge"
                style={{
                  background: 'var(--sl-neutral-bg)',
                  color: 'var(--sl-neutral)',
                  borderColor: 'var(--sl-neutral-border)',
                }}
              >
                {`${formatNumber(unifiedClusters.length)} cụm`}
              </span>
            </button>

            {riskCount > 3 ? (
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-sm"
                onClick={handleFilterAllRisks}
              >
                {`Xem đủ ${formatNumber(riskCount)} tin rủi ro`}
              </button>
            ) : null}
          </div>

          <Reveal open={!hotspotsCollapsed} className="gaip-collapsible">
              {!hotspotsCollapsed ? (
                <div className="gaip-sl-list">
                  {(showAllClusters ? unifiedClusters : unifiedClusters.slice(0, 3)).map((cluster, idx) => {
                    const cBadge = CRISIS_BADGE[cluster.crisisLevel] ?? CRISIS_BADGE[0]
                    const sBadge = SENTIMENT_BADGE[cluster.sentiment ?? 'pending']
                    const safeUrl = safeHttpUrl(cluster.topUrl)
                    const isRiskItem = cluster.crisisLevel >= 1 || cluster.sentiment === 'negative'
                    return (
                      <div
                        key={cluster.clusterId}
                        className="gaip-sl-item gaip-stagger-item"
                        style={
                          {
                            '--gaip-i': idx,
                            ...(isRiskItem
                              ? {
                                  borderLeft:
                                    cluster.crisisLevel >= 2
                                      ? '3px solid var(--sl-danger)'
                                      : '3px solid var(--sl-warn)',
                                }
                              : {}),
                          } as React.CSSProperties
                        }
                      >
                    <div className="gaip-sl-meta-row">
                      <span
                        className="gaip-sl-badge"
                        style={{ background: cBadge.bg, color: cBadge.fg, borderColor: cBadge.border }}
                      >
                        {cBadge.label}
                      </span>
                      <span
                        className="gaip-sl-badge"
                        style={{ background: sBadge.bg, color: sBadge.fg, borderColor: sBadge.border }}
                      >
                        {sBadge.label}
                      </span>
                      <span className="gaip-sl-muted">
                        {`${formatVnDateTime(latestPublishedAtByClusterId.get(cluster.clusterId), cluster.publishedDate)} · ${formatNumber(cluster.articleCount)} bài · ${safeText(cluster.topPublisher)}`}
                      </span>
                    </div>

                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gaip-sl-link"
                      >
                        {safeText(cluster.title, '(Không có tiêu đề)')}
                      </a>
                    ) : (
                      <strong>{safeText(cluster.title, '(Không có tiêu đề)')}</strong>
                    )}

                    {cluster.summary ? (
                      <div style={{ fontSize: '12.5px', opacity: 0.85 }}>{formatIsoDatesInText(cluster.summary)}</div>
                    ) : null}

                    <div className="gaip-sl-actions-row">
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-sm gaip-sl-btn-primary"
                        onClick={() => setQuickViewClusterId(cluster.clusterId)}
                      >
                        Xem nhanh
                      </button>
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-sm"
                        onClick={() => handleOpenChat(buildQuickViewChatPrompt(buildClusterQuickView(cluster, mentions)))}
                      >
                        Mở trong Chat
                      </button>
                    </div>
                  </div>
                )
              })}

              {unifiedClusters.length > 3 ? (
                <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '2px' }}>
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-sm"
                    onClick={() => setShowAllClusters((prev) => !prev)}
                  >
                    {showAllClusters
                      ? 'Thu gọn bớt'
                      : `Xem thêm ${formatNumber(unifiedClusters.length - 3)} cụm khác`}
                  </button>
                </div>
              ) : null}
                </div>
              ) : null}
          </Reveal>
        </div>
      ) : null}

      {!(loading && !data) ? (
      <div ref={detailFeedRef} className="gaip-sl-card">
        <div className="gaip-sl-meta-row" style={{ justifyContent: 'space-between' }}>
          <div className="gaip-sl-meta-row">
            <strong>{`Luồng tin bài chi tiết (${formatNumber(sortedMentions.length)})`}</strong>
            <span
              className="gaip-sl-badge"
              style={{
                background: 'var(--sl-accent-bg)',
                color: 'var(--sl-accent)',
                borderColor: 'var(--sl-accent-border)',
              }}
            >
              {`Đang xếp: ${MENTION_SORT_LABELS[sortBy]}`}
            </span>
          </div>
          <span className="gaip-sl-muted">Chỉnh nhãn AI trực tiếp tại chỗ (Human-in-the-loop)</span>
        </div>

        <div className="gaip-sl-actions-row" role="group" aria-label="Lọc nhanh nhóm tin">
          {(Object.keys(QUICK_GROUP_LABEL) as QuickGroup[]).map((g) => (
            <button
              key={g}
              type="button"
              className={`gaip-sl-btn gaip-sl-btn-sm${quickGroup === g ? ' gaip-sl-btn-primary' : ''}`}
              aria-pressed={quickGroup === g}
              onClick={() => setQuickGroup(g)}
            >
              {QUICK_GROUP_LABEL[g]}
            </button>
          ))}
        </div>

        {sortedMentions.length === 0 && loading ? (
          <ListSkeleton label="Đang tải bài viết theo bộ lọc" />
        ) : sortedMentions.length === 0 ? (
          <div className="gaip-sl-empty">
            Chưa có bài viết nào khớp điều kiện lọc hiện tại. Hãy bấm &ldquo;Quét tin ngay&rdquo; hoặc nới lỏng bộ lọc.
          </div>
        ) : (
          <div
            key={`${sortBy}-${channelFilter}-${sentimentFilter}-${minCrisisLevel}-${page}`}
            className="gaip-sl-list gaip-slide"
            data-dir={pageDirection}
          >
            {pageMentions.map((m, idx) => {
              const cBadge = CRISIS_BADGE[m.crisisLevel] ?? CRISIS_BADGE[0]
              const sBadge = SENTIMENT_BADGE[m.sentiment ?? 'pending']
              const scBadge = m.socialCareTag ? SOCIAL_CARE_BADGE[m.socialCareTag] : null
              const safeUrl = safeHttpUrl(m.url)
              const isEditing = editingMentionId === m.id && overrideDraft !== null

              return (
                <div
                  key={m.id}
                  className={idx < 10 ? 'gaip-sl-item gaip-stagger-item' : 'gaip-sl-item'}
                  style={idx < 10 ? ({ '--gaip-i': idx } as React.CSSProperties) : undefined}
                >
                  <div className="gaip-sl-meta-row">
                    <ChangeBadge
                      value={cBadge.label}
                      className="gaip-sl-badge"
                      style={{ background: cBadge.bg, color: cBadge.fg, borderColor: cBadge.border }}
                    >
                      {cBadge.label}
                    </ChangeBadge>
                    <ChangeBadge
                      value={sBadge.label}
                      className="gaip-sl-badge"
                      style={{ background: sBadge.bg, color: sBadge.fg, borderColor: sBadge.border }}
                    >
                      {sBadge.label}
                    </ChangeBadge>
                    <span className="gaip-sl-badge" style={{ borderColor: 'var(--sl-border)' }}>
                      {`Tier ${safeText(m.publisherTier)}`}
                    </span>
                    {scBadge && m.socialCareTag !== 'normal' ? (
                      <span
                        className="gaip-sl-badge"
                        style={{
                          background: scBadge.bg,
                          color: scBadge.fg,
                          borderColor: scBadge.border,
                        }}
                      >
                        {scBadge.label}
                      </span>
                    ) : null}
                    {m.userOverridden ? (
                      <span
                        className="gaip-sl-badge"
                        style={{
                          background: 'var(--sl-info-bg)',
                          color: 'var(--sl-info)',
                          borderColor: 'var(--sl-info-border)',
                        }}
                      >
                        Đã kiểm duyệt
                      </span>
                    ) : null}
                    {m.isOldRecycled ? (
                      <span className="gaip-sl-badge" style={{ borderColor: 'var(--sl-border)' }}>
                        Tin cũ đào lại
                      </span>
                    ) : null}
                    <span className="gaip-sl-muted">
                      {`${formatVnDateTime(m.publishedAt, m.publishedDate)} · ${safeText(m.publisher)} · ${m.channelType === 'press' ? 'Báo chí' : 'MXH'}`}
                    </span>
                  </div>

                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gaip-sl-link"
                    >
                      {safeText(m.title, '(Không có tiêu đề)')}
                    </a>
                  ) : (
                    <strong>{safeText(m.title, '(Không có tiêu đề)')}</strong>
                  )}

                  {m.summary ? (
                    <div style={{ fontSize: '12.5px', opacity: 0.85 }}>{formatIsoDatesInText(m.summary)}</div>
                  ) : (() => {
                    const excerpt = buildContentExcerpt(m.content, m.title)
                    return excerpt ? (
                      <div
                        style={{
                          fontSize: '12px',
                          opacity: 0.78,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {excerpt}
                      </div>
                    ) : null
                  })()}

                  <div className="gaip-sl-actions-row">
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() => {
                        if (isEditing) {
                          setEditingMentionId(null)
                          setConfirmDeleteMentionId(null)
                        } else {
                          openInlineEditor(m)
                        }
                      }}
                    >
                      {isEditing ? 'Đóng chỉnh nhãn' : 'Chỉnh nhãn AI'}
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() => handleOpenChat(buildMentionChatPrompt(m))}
                    >
                      Mở trong Chat
                    </button>
                  </div>

                  <Reveal open={isEditing}>
                  {isEditing && overrideDraft ? (
                    <div className="gaip-sl-draft-box" style={{ marginTop: 4 }}>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <select
                          aria-label="Sắc thái bài viết"
                          className="gaip-sl-select gaip-sl-select-sm"
                          value={overrideDraft.sentiment}
                          onChange={(e) =>
                            setOverrideDraft({
                              ...overrideDraft,
                              sentiment: e.target.value as Sentiment,
                            })
                          }
                        >
                          <option value="positive">Tích cực</option>
                          <option value="neutral">Trung tính</option>
                          <option value="negative">Tiêu cực</option>
                        </select>

                        <select
                          aria-label="Cấp độ khủng hoảng"
                          className="gaip-sl-select gaip-sl-select-sm"
                          value={String(overrideDraft.crisisLevel)}
                          onChange={(e) =>
                            setOverrideDraft({
                              ...overrideDraft,
                              crisisLevel: Number(e.target.value) as CrisisLevel,
                            })
                          }
                        >
                          <option value="0">Cấp 0 · Bình thường</option>
                          <option value="1">Cấp 1 · Lưu ý</option>
                          <option value="2">Cấp 2 · Cảnh báo sớm</option>
                          <option value="3">Cấp 3 · Khẩn cấp</option>
                        </select>

                        <select
                          aria-label="Phân loại nguồn MXH"
                          className="gaip-sl-select gaip-sl-select-sm"
                          value={overrideDraft.socialCareTag}
                          onChange={(e) =>
                            setOverrideDraft({
                              ...overrideDraft,
                              socialCareTag: e.target.value as SocialCareTag,
                            })
                          }
                        >
                          <option value="normal">Thông thường</option>
                          <option value="real_customer">Khách thật</option>
                          <option value="seeding_suspect">Nghi Seeding</option>
                          <option value="rumor">Tin đồn / Chưa kiểm chứng</option>
                        </select>

                        <label className="gaip-sl-checkbox-label">
                          <input
                            type="checkbox"
                            checked={overrideDraft.isRelevant}
                            onChange={(e) =>
                              setOverrideDraft({ ...overrideDraft, isRelevant: e.target.checked })
                            }
                          />
                          Đúng chủ đề
                        </label>

                        <label className="gaip-sl-checkbox-label">
                          <input
                            type="checkbox"
                            checked={overrideDraft.isOldRecycled}
                            onChange={(e) =>
                              setOverrideDraft({
                                ...overrideDraft,
                                isOldRecycled: e.target.checked,
                              })
                            }
                          />
                          Tin cũ đào lại
                        </label>
                      </div>

                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="gaip-sl-input gaip-sl-input-sm"
                          placeholder="Ghi chú kiểm duyệt (tùy chọn)..."
                          value={overrideDraft.note}
                          onChange={(e) =>
                            setOverrideDraft({ ...overrideDraft, note: e.target.value })
                          }
                          style={{ flex: 1, minWidth: 200 }}
                        />
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm"
                          disabled={busyAction !== null}
                          onClick={() => {
                            void handleSaveOverride(m.id)
                          }}
                        >
                          {busyAction === `override-${m.id}` ? 'Đang lưu...' : 'Lưu nhãn'}
                        </button>
                        {confirmDeleteMentionId === m.id ? (
                          <span
                            className="gaip-drawer"
                            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
                          >
                            <button
                              type="button"
                              className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                              disabled={busyAction !== null}
                              onClick={() => {
                                void handleDeleteMention(m.id)
                              }}
                            >
                              {busyAction === `delete-${m.id}` ? 'Đang xóa...' : 'Xác nhận xóa'}
                            </button>
                            <button
                              type="button"
                              className="gaip-sl-btn gaip-sl-btn-sm"
                              disabled={busyAction !== null}
                              onClick={() => setConfirmDeleteMentionId(null)}
                            >
                              Hủy
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                            disabled={busyAction !== null}
                            onClick={() => setConfirmDeleteMentionId(m.id)}
                          >
                            Xóa bài không liên quan
                          </button>
                        )}
                      </div>
                    </div>
                  ) : null}
                  </Reveal>
                </div>
              )
            })}
          </div>
        )}
        {sortedMentions.length > 0 ? (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={sortedMentions.length}
            onPageChange={handlePageChange}
            onPageSizeChange={setPageSize}
          />
        ) : null}
      </div>
      ) : null}

      {quickViewCluster ? (
        <ClusterQuickView
          cluster={quickViewCluster}
          mentions={mentions}
          ctx={ctx}
          onClose={() => setQuickViewClusterId(null)}
        />
      ) : null}
    </div>
  )
}
