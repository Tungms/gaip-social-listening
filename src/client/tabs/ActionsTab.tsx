import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CaseArticleDto,
  CaseChecklistItem,
  CaseDetailResponse,
  CaseDraft,
  CaseStatus,
  ChecklistActionKind,
  CaseStep,
  ChecklistActionOutput,
  CrisisLevel,
  CrisisPackOutput,
  IncidentCase,
  MentionRecord,
  MentionWithOverride,
  OpportunityBriefOutput,
  SocialCareChannel,
  SocialCareReplyOutput,
  SocialCareTag,
  SpreadRadarResult,
  SpreadRadarTrend,
} from '../../types.ts'
import {
  attachMentionsToCase,
  deleteCase,
  fetchCaseDetail,
  fetchCases,
  fetchOverview,
  mutateCase,
  postAlertAction,
  runAiAction,
  runCaseFlow,
  runChecklistAction,
  runSpreadRadar,
  saveLabelOverride,
  updateCase,
  type AttachMentionPayload,
} from '../api.ts'
import { formatIsoDatesDeep, formatIsoDatesInText } from '../../format-date.ts'
import { AnimatedNumber, RadarSweepSpinner, SpinnerIcon } from '../components/Motion.tsx'
import {
  ChangeBadge,
  ProgressBar,
  Reveal,
  slideDirection,
  SlideIndicator,
  type SlideDirection,
} from '../components/Transitions.tsx'
import { DetailSkeleton, DraftSkeleton, ListSkeleton } from '../components/Skeletons.tsx'
import { CaseFlowPane, type FlowOpRequest } from './CaseFlowPane.tsx'
import { resolveFlow } from '../../case-flow.ts'
import type { ActionBranchId, ActionNavigationTarget, ClientContext } from '../types.ts'
import {
  CASE_STATUS_LABEL,
  CHANNEL_LABEL,
  copyToClipboard,
  CRISIS_BADGE,
  formatNumber,
  formatVnDate,
  formatVnDateTime,
  notifyOpenCasesCount,
  openInChat,
  safeHttpUrl,
  safeText,
  SENTIMENT_BADGE,
  SOCIAL_CARE_BADGE,
} from '../utils.ts'

export interface ActionsTabProps {
  ctx?: ClientContext
  navigationTarget?: ActionNavigationTarget | null
  initialBranch?: ActionBranchId
  /** Step shown first for the selected case; defaults to the case's current step. */
  initialStep?: CaseStep
  initialCases?: IncidentCase[]
  initialMentions?: MentionWithOverride[]
  initialError?: string | null
  onOpenCasesChange?: (count: number) => void
  onChanged?: () => void
}

const CASE_STATUS_ORDER: readonly CaseStatus[] = [
  'new',
  'verifying',
  'pending_approval',
  'mitigating',
  'resolved',
]

const BRANCH_ORDER: readonly ActionBranchId[] = ['crisis', 'social_care', 'opportunity']

function listStatusLabel(item: IncidentCase): string {
  const flow = resolveFlow(item)
  if (flow.closedAt) return flow.closeReason === 'dismissed' ? 'Đã bỏ qua' : 'Đã đóng'
  if (flow.step === 'triage') return flow.triage?.decision === 'watch' ? 'Đang theo dõi' : 'Chờ sàng lọc'
  return CASE_STATUS_LABEL[item.status]
}

const CHECKLIST_DEBOUNCE_MS = 400
const CHECKLIST_SAVED_BADGE_MS = 2000

type ChecklistSyncState = 'idle' | 'saving' | 'saved' | 'error'

/** Social care and opportunity output being generated; case actions are tracked per case. */
type PendingOutputKind = 'social-reply' | 'opportunity-brief'

type Notice = { tone: 'ok' | 'error' | 'info'; text: string }

type CaseActionKey =
  | 'spread-radar'
  | 'webhook-preview'
  | 'webhook-send'
  | 'attach-mentions'
  | 'update-case'
  | 'delete-case'
  | `flow:${string}`
  | `checklist:${string}`

const RADAR_TREND_BADGE: Record<
  SpreadRadarTrend,
  { label: string; bg: string; fg: string; border: string }
> = {
  calm: {
    label: 'Yên ắng',
    bg: 'var(--sl-ok-bg)',
    fg: 'var(--sl-ok)',
    border: 'var(--sl-ok-border)',
  },
  rising: {
    label: 'Đang tăng',
    bg: 'var(--sl-orange-bg)',
    fg: 'var(--sl-orange)',
    border: 'var(--sl-orange-border)',
  },
  surging: {
    label: 'Đang bùng phát',
    bg: 'var(--sl-danger-bg)',
    fg: 'var(--sl-danger)',
    border: 'var(--sl-danger-border)',
  },
}

/**
 * Map a checklist item's department & action text to a role-matched 1-click AI action.
 */
export function resolveChecklistAction(
  item: Pick<CaseChecklistItem, 'department' | 'action'>,
): { kind: ChecklistActionKind; label: string } {
  const dept = (item.department || '').normalize('NFC').toLowerCase()
  const task = (item.action || '').normalize('NFC').toLowerCase()

  // 1. Department-first deterministic matching
  if (/\bpr\b|truyền thông|báo chí/.test(dept)) {
    return { kind: 'create_watchlist', label: '+ Bám từ khóa vụ này' }
  }
  if (/ban lãnh đạo|bgđ|lãnh đạo|ban giám đốc/.test(dept)) {
    return { kind: 'exec_brief', label: 'Soạn tin nhanh 30s' }
  }
  if (/pháp chế|vận hành|hiện trường|lưu trú|an ninh/.test(dept)) {
    return { kind: 'verify_email', label: 'Soạn Email xác minh' }
  }
  if (/cskh|social care|tổng đài|chăm sóc khách|fanpage/.test(dept)) {
    return { kind: 'cskh_faq', label: 'Sinh FAQ tổng đài' }
  }

  // 2. Task-text fallback matching for custom department names
  if (/theo dõi từ khóa|bám từ khóa|watchlist|quét từ khóa/.test(task)) {
    return { kind: 'create_watchlist', label: '+ Bám từ khóa vụ này' }
  }
  if (/phê duyệt|báo cáo lãnh đạo|trình duyệt|tin nhanh/.test(task)) {
    return { kind: 'exec_brief', label: 'Soạn tin nhanh 30s' }
  }
  if (/xác minh|hiện trường|lưu trú|an ninh|pháp lý/.test(task)) {
    return { kind: 'verify_email', label: 'Soạn Email xác minh' }
  }
  if (/tổng đài|fanpage|cskh|social care|khách hàng|faq/.test(task)) {
    return { kind: 'cskh_faq', label: 'Sinh FAQ tổng đài' }
  }

  return { kind: 'generic_task', label: 'AI làm giúp' }
}

function formatCrisisPackMarkdown(pack: CrisisPackOutput, title: string): string {
  const lines = [
    `# Bộ Ứng phó Khủng hoảng: ${title}`,
    '',
    '## 1. Tóm tắt bản chất sự vụ & Lý do xếp cấp',
    pack.incidentSummary,
    '',
    `Lý do xếp cấp: ${pack.severityJustification}`,
    '',
    '## 2. Thông cáo tạm thời (Holding Statement)',
    pack.holdingStatement,
    '',
    '## 3. Bộ Câu hỏi & Trả lời (Q&A)',
    ...pack.qna.map((qa, i) => `${i + 1}. **Hỏi:** ${qa.question}\n   **Đáp:** ${qa.answer}`),
    '',
    '## 4. Checklist hành động 0–24 giờ',
    ...pack.checklist.map(
      (c) => `- [${c.done ? 'x' : ' '}] (${c.window} · ${c.department}) ${c.action}`,
    ),
    '',
    '## 5. Lưu ý Người phát ngôn',
    '- **Nên nói:** ' + pack.spokespersonNotes.say.join('; '),
    '- **Tránh nói:** ' + pack.spokespersonNotes.avoid.join('; '),
  ]
  return lines.join('\n')
}

function formatOpportunityMarkdown(brief: OpportunityBriefOutput, title: string): string {
  return [
    `# Gói Cơ hội Truyền thông & Brief Video: ${title}`,
    '',
    '## Nháp bài Facebook nối sóng',
    brief.facebookPostDraft,
    '',
    '## Góc khai thác PR',
    ...brief.prAngles.map(
      (a, i) => `${i + 1}. **${a.headline}** (${a.targetOutletTier}) — ${a.angle}`,
    ),
    '',
    `## Brief Video ngắn: ${brief.videoBrief.title} (${brief.videoBrief.durationSec}s)`,
    `- Hook 3s đầu: ${brief.videoBrief.hook3s}`,
    ...brief.videoBrief.scenes.map(
      (s, i) => `- Cảnh ${i + 1} (${s.beat}): Hình ảnh: ${s.visual} | Lời bình: ${s.voiceover}`,
    ),
    `- Thông điệp chính: ${brief.videoBrief.keyMessage}`,
    `- CTA: ${brief.videoBrief.cta}`,
  ].join('\n')
}

export function ActionsTab({
  ctx,
  navigationTarget,
  initialBranch,
  initialStep,
  initialCases,
  initialMentions,
  initialError,
  onOpenCasesChange,
  onChanged,
}: ActionsTabProps): React.ReactElement {
  const [branch, setBranch] = useState<ActionBranchId>(
    navigationTarget?.branch ?? initialBranch ?? 'crisis',
  )
  const [direction, setDirection] = useState<SlideDirection>('forward')
  const selectBranch = (next: ActionBranchId) => {
    setDirection(slideDirection(BRANCH_ORDER.indexOf(branch), BRANCH_ORDER.indexOf(next)))
    setBranch(next)
  }
  const [cases, setCases] = useState<IncidentCase[]>(initialCases ?? [])
  const [mentions, setMentions] = useState<MentionWithOverride[]>(initialMentions ?? [])
  const [loading, setLoading] = useState<boolean>(
    initialCases === undefined && initialMentions === undefined && !initialError,
  )
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [loaded, setLoaded] = useState<boolean>(
    initialCases !== undefined || initialMentions !== undefined,
  )
  // Output being generated, and the article it belongs to.
  const [pendingOutput, setPendingOutput] = useState<{
    kind: PendingOutputKind
    targetId: string
  } | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // A case request can finish after another case is selected, so its state is keyed by case id.
  const [caseNotices, setCaseNotices] = useState<Record<string, Notice | null>>({})
  const [caseBusy, setCaseBusy] = useState<Record<string, CaseActionKey[]>>({})
  const setCaseNotice = useCallback((caseId: string, next: Notice | null) => {
    setCaseNotices((prev) => ({ ...prev, [caseId]: next }))
  }, [])
  const startCaseAction = (caseId: string, key: CaseActionKey) => {
    setCaseBusy((prev) => ({ ...prev, [caseId]: [...(prev[caseId] ?? []), key] }))
    setCaseNotice(caseId, null)
    setNotice(null)
  }
  const endCaseAction = (caseId: string, key: CaseActionKey) => {
    setCaseBusy((prev) => ({ ...prev, [caseId]: (prev[caseId] ?? []).filter((k) => k !== key) }))
  }

  // Branch A state
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(
    navigationTarget?.caseId ?? initialCases?.[0]?.id ?? null,
  )
  const [newCaseTitle, setNewCaseTitle] = useState('')
  const [newCaseSeverity, setNewCaseSeverity] = useState<CrisisLevel>(2)
  const [articleQuery, setArticleQuery] = useState('')
  const [pickedArticleIds, setPickedArticleIds] = useState<string[]>([])
  // Articles of each case, keyed by case id so a late answer never shows under another case.
  const [articlesByCase, setArticlesByCase] = useState<Record<string, CaseArticleDto[]>>({})
  const [articleErrors, setArticleErrors] = useState<Record<string, string>>({})
  const [ownerEdit, setOwnerEdit] = useState<{ caseId: string; value: string } | null>(null)
  const [spreadRadarByCase, setSpreadRadarByCase] = useState<Record<string, SpreadRadarResult>>({})
  const [discoveredByCase, setDiscoveredByCase] = useState<Record<string, MentionRecord[]>>({})
  const [checklistOutputsByCase, setChecklistOutputsByCase] = useState<
    Record<string, Record<string, ChecklistActionOutput>>
  >({})
  const [collapsedOutputs, setCollapsedOutputs] = useState<Record<string, boolean>>({})
  const [copiedChecklistKey, setCopiedChecklistKey] = useState<string | null>(null)
  // `request` is the alert the preview was built from; a preview of any other alert is not shown.
  const [webhookPreviews, setWebhookPreviews] = useState<
    Record<string, { request: string; text: string } | null>
  >({})
  const [confirmDeleteCaseId, setConfirmDeleteCaseId] = useState<string | null>(null)
  const [checklistSyncStatus, setChecklistSyncStatus] = useState<Record<string, ChecklistSyncState>>({})

  // Per-case optimistic checklist sync refs (zero lost ticks, zero stale overwrites)
  const mountedRef = useRef(true)
  const checklistRevRef = useRef<Map<string, number>>(new Map())
  const pendingChecklistRef = useRef<Map<string, CaseChecklistItem[]>>(new Map())
  const debounceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const confirmedChecklistRef = useRef<Map<string, CaseChecklistItem[]>>(new Map())
  const inFlightCaseIdsRef = useRef<Set<string>>(new Set())
  const savedTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  // Branch B state
  const [scTagFilter, setScTagFilter] = useState<SocialCareTag | 'all'>('all')
  const [selectedScMentionId, setSelectedScMentionId] = useState<string | null>(
    navigationTarget?.mentionId ?? null,
  )
  const [scChannel, setScChannel] = useState<SocialCareChannel>('facebook')
  const [scOutputs, setScOutputs] = useState<Record<string, SocialCareReplyOutput>>({})

  // Branch C state
  const [selectedOppMentionId, setSelectedOppMentionId] = useState<string | null>(
    navigationTarget?.mentionId ?? null,
  )
  const [oppOutputs, setOppOutputs] = useState<Record<string, OpportunityBriefOutput>>({})

  useEffect(() => {
    if (!navigationTarget) return
    setBranch(navigationTarget.branch)
    if (navigationTarget.caseId) setSelectedCaseId(navigationTarget.caseId)
    if (navigationTarget.branch === 'social_care' && navigationTarget.mentionId) {
      setSelectedScMentionId(navigationTarget.mentionId)
    }
    if (navigationTarget.branch === 'opportunity' && navigationTarget.mentionId) {
      setSelectedOppMentionId(navigationTarget.mentionId)
    }
  }, [navigationTarget])

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const [caseList, overview] = await Promise.all([
          fetchCases(signal),
          fetchOverview({ limit: 80 }, signal),
        ])
        for (const c of caseList) {
          if (!pendingChecklistRef.current.has(c.id)) {
            confirmedChecklistRef.current.set(c.id, c.checklist)
          }
        }
        setCases(
          caseList.map((c) => {
            const pending = pendingChecklistRef.current.get(c.id)
            return pending ? { ...c, checklist: pending } : c
          }),
        )
        setMentions(overview.mentions)
        setLoaded(true)
        const openHigh = caseList.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
        onOpenCasesChange?.(openHigh)
        if (!selectedCaseId && caseList.length > 0) {
          setSelectedCaseId(caseList[0]!.id)
        }
      } catch (err) {
        if (signal?.aborted) return
        setError(err instanceof Error ? err.message : 'Không thể tải không gian xử lý sự vụ.')
      } finally {
        // An aborted request was superseded; the newer one still owns the loading state.
        if (!signal?.aborted) setLoading(false)
      }
    },
    [onOpenCasesChange, selectedCaseId],
  )

  useEffect(() => {
    if (initialCases !== undefined || initialMentions !== undefined || initialError !== undefined) {
      return undefined
    }
    const ac = new AbortController()
    void loadAll(ac.signal)
    return () => ac.abort()
  }, [initialCases, initialMentions, initialError, loadAll])

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? cases[0] ?? null,
    [cases, selectedCaseId],
  )

  const selectedCaseId_ = selectedCase?.id
  useEffect(() => {
    if (!selectedCaseId_) return undefined
    const caseId = selectedCaseId_
    const ac = new AbortController()
    fetchCaseDetail(caseId, ac.signal)
      .then((detail) => {
        setArticlesByCase((prev) => ({ ...prev, [caseId]: detail.articles }))
        setArticleErrors((prev) => ({ ...prev, [caseId]: '' }))
      })
      .catch((err: unknown) => {
        if (ac.signal.aborted) return
        setArticleErrors((prev) => ({
          ...prev,
          [caseId]: err instanceof Error ? err.message : 'Không tải được bài của hồ sơ.',
        }))
      })
    return () => ac.abort()
  }, [selectedCaseId_])

  const spreadRadar = useMemo<SpreadRadarResult | null>(() => {
    if (!selectedCase) return null
    const local = spreadRadarByCase[selectedCase.id]
    if (local) return local
    const latestRadarDraft = [...selectedCase.drafts]
      .reverse()
      .find((d) => d.kind === 'spread_radar')
    return latestRadarDraft && latestRadarDraft.kind === 'spread_radar'
      ? latestRadarDraft.data
      : null
  }, [selectedCase, spreadRadarByCase])

  const checklistOutputs = useMemo<Record<string, ChecklistActionOutput>>(() => {
    if (!selectedCase) return {}
    const hydrated: Record<string, ChecklistActionOutput> = {}
    for (const draft of selectedCase.drafts) {
      if (draft.kind === 'checklist_action') {
        const key = draft.checklistItemId || draft.data.checklistItemId
        if (key) hydrated[key] = draft.data
      }
    }
    const local = checklistOutputsByCase[selectedCase.id]
    return formatIsoDatesDeep(local ? { ...hydrated, ...local } : hydrated)
  }, [selectedCase, checklistOutputsByCase])

  // Drafts saved before v0.4.3 contain ISO dates; render, copy, chat and alerts use this view.
  const crisisPack = useMemo<CrisisPackOutput | null>(() => {
    const latest = [...(selectedCase?.drafts ?? [])].reverse().find((d) => d.kind === 'crisis_pack')
    return latest?.kind === 'crisis_pack' ? formatIsoDatesDeep(latest.data) : null
  }, [selectedCase?.drafts])

  const alertContent = selectedCase
    ? {
        caseId: selectedCase.id,
        clusterId: selectedCase.clusterId ?? selectedCase.id,
        level: selectedCase.severity,
        title: selectedCase.title,
        summary: crisisPack?.incidentSummary ?? selectedCase.summary,
      }
    : null
  const alertRequest = JSON.stringify(alertContent)
  const storedPreview = selectedCase ? webhookPreviews[selectedCase.id] : null
  const webhookPreview = storedPreview?.request === alertRequest ? storedPreview.text : null

  const assigneeDraft =
    ownerEdit && ownerEdit.caseId === selectedCase?.id
      ? ownerEdit.value
      : (selectedCase?.assignee ?? '')

  useEffect(() => {
    setConfirmDeleteCaseId(null)
    setOwnerEdit(null)
  }, [selectedCase?.id])

  // Flush any pending debounced checklist saves on unmount so switching tabs never drops ticks
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      for (const timer of savedTimersRef.current.values()) {
        clearTimeout(timer)
      }
      savedTimersRef.current.clear()

      for (const timer of debounceTimersRef.current.values()) {
        clearTimeout(timer)
      }
      debounceTimersRef.current.clear()

      for (const [caseId, checklist] of pendingChecklistRef.current.entries()) {
        void updateCase(caseId, { checklist }, { keepalive: true }).catch(() => {
          // Best-effort flush on unmount
        })
      }
      pendingChecklistRef.current.clear()
    }
  }, [])

  const socialCareMentions = useMemo(() => {
    return mentions.filter((m) => {
      const isCandidate =
        m.channelType === 'social' ||
        m.sentiment === 'negative' ||
        m.socialCareTag === 'real_customer' ||
        m.socialCareTag === 'seeding_suspect' ||
        m.socialCareTag === 'rumor'
      if (!isCandidate) return false
      if (scTagFilter !== 'all' && (m.socialCareTag ?? 'normal') !== scTagFilter) return false
      return true
    })
  }, [mentions, scTagFilter])

  const selectedScMention = useMemo(
    () =>
      socialCareMentions.find((m) => m.id === selectedScMentionId) ??
      socialCareMentions[0] ??
      null,
    [socialCareMentions, selectedScMentionId],
  )

  const opportunityMentions = useMemo(
    () => mentions.filter((m) => m.sentiment === 'positive'),
    [mentions],
  )

  const selectedOppMention = useMemo(
    () =>
      opportunityMentions.find((m) => m.id === selectedOppMentionId) ??
      opportunityMentions[0] ??
      null,
    [opportunityMentions, selectedOppMentionId],
  )

  const storedScOutput = (selectedScMention && scOutputs[selectedScMention.id]) || null
  const storedOppOutput = (selectedOppMention && oppOutputs[selectedOppMention.id]) || null
  const scOutput = useMemo(() => formatIsoDatesDeep(storedScOutput), [storedScOutput])
  const oppOutput = useMemo(() => formatIsoDatesDeep(storedOppOutput), [storedOppOutput])

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text)
    setNotice({
      tone: ok ? 'ok' : 'error',
      text: ok ? `Đã sao chép ${label} vào bộ nhớ tạm.` : 'Không thể truy cập bộ nhớ tạm.',
    })
  }

  const handleOpenChat = (prompt: string) => {
    const res = openInChat(ctx, prompt)
    if (!res.ok) setNotice({ tone: 'error', text: res.message })
  }

  const handleCreateCase = async () => {
    if (pickedArticleIds.length === 0) {
      setNotice({ tone: 'error', text: 'Chọn ít nhất một bài đã lưu để tạo Hồ sơ sự vụ.' })
      return
    }
    setBusy('create-case')
    setNotice(null)
    try {
      const res = await mutateCase({
        action: 'create',
        ...(newCaseTitle.trim() ? { title: newCaseTitle.trim() } : {}),
        severity: Math.max(1, newCaseSeverity || 1) as CrisisLevel,
        mentionIds: pickedArticleIds,
      })
      setNewCaseTitle('')
      setPickedArticleIds([])
      setArticleQuery('')
      if (res.case?.id) setSelectedCaseId(res.case.id)
      setNotice({ tone: 'ok', text: 'Đã tạo Hồ sơ sự vụ từ các bài đã chọn.' })
      await loadAll()
      onChanged?.()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Tạo Hồ sơ sự vụ thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleDeleteCase = async (caseToDelete: IncidentCase) => {
    startCaseAction(caseToDelete.id, 'delete-case')
    // Cancel any pending debounced checklist save for this case
    const pendingTimer = debounceTimersRef.current.get(caseToDelete.id)
    if (pendingTimer !== undefined) {
      clearTimeout(pendingTimer)
      debounceTimersRef.current.delete(caseToDelete.id)
    }
    const savedTimer = savedTimersRef.current.get(caseToDelete.id)
    if (savedTimer !== undefined) {
      clearTimeout(savedTimer)
      savedTimersRef.current.delete(caseToDelete.id)
    }
    pendingChecklistRef.current.delete(caseToDelete.id)
    confirmedChecklistRef.current.delete(caseToDelete.id)
    checklistRevRef.current.delete(caseToDelete.id)
    try {
      const res = await deleteCase(caseToDelete.id)
      const remaining = Array.isArray(res.cases)
        ? res.cases
        : cases.filter((c) => c.id !== caseToDelete.id)
      setCases(remaining)
      setConfirmDeleteCaseId((prev) => (prev === caseToDelete.id ? null : prev))
      setSelectedCaseId((prev) =>
        prev === null || prev === caseToDelete.id ? (remaining[0]?.id ?? null) : prev,
      )
      const openHigh = remaining.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
      onOpenCasesChange?.(openHigh)
      notifyOpenCasesCount(openHigh)
      onChanged?.()
      setNotice({ tone: 'ok', text: `Đã xóa hồ sơ "${caseToDelete.title}".` })
    } catch (err) {
      setCaseNotice(caseToDelete.id, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Xóa Hồ sơ sự vụ thất bại.',
      })
    } finally {
      endCaseAction(caseToDelete.id, 'delete-case')
    }
  }

  const handleUpdateCaseField = async (patch: Partial<IncidentCase>) => {
    if (!selectedCase) return
    const caseId = selectedCase.id
    startCaseAction(caseId, 'update-case')
    try {
      const res = await updateCase(caseId, patch)
      if (res.case) {
        const savedCase = res.case
        setCases((prev) => {
          const next = prev.map((c) => (c.id === savedCase.id ? savedCase : c))
          const openHigh = next.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
          onOpenCasesChange?.(openHigh)
          notifyOpenCasesCount(openHigh)
          return next
        })
      } else {
        await loadAll()
      }
      if (patch.status !== undefined || patch.severity !== undefined) {
        onChanged?.()
      }
      if ('assignee' in patch) {
        // Keep text typed after this save was sent.
        setOwnerEdit((prev) =>
          prev?.caseId === caseId && prev.value.trim() === (patch.assignee ?? '') ? null : prev,
        )
      }
      setCaseNotice(caseId, { tone: 'ok', text: 'Đã cập nhật Hồ sơ sự vụ.' })
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cập nhật Hồ sơ sự vụ thất bại.',
      })
    } finally {
      endCaseAction(caseId, 'update-case')
    }
  }

  const flushChecklist = useCallback(async (caseId: string): Promise<void> => {
    const checklistToSave = pendingChecklistRef.current.get(caseId)
    if (!checklistToSave) return
    if (inFlightCaseIdsRef.current.has(caseId)) return

    const flushRev = checklistRevRef.current.get(caseId) ?? 0
    inFlightCaseIdsRef.current.add(caseId)

    try {
      const res = await updateCase(caseId, { checklist: checklistToSave })
      inFlightCaseIdsRef.current.delete(caseId)

      const confirmed = res.case?.checklist ?? checklistToSave
      confirmedChecklistRef.current.set(caseId, confirmed)

      const latestRev = checklistRevRef.current.get(caseId) ?? 0
      if (latestRev > flushRev) {
        // Newer clicks arrived while in-flight: flush latest immediately without overwriting local UI
        const pendingTimer = debounceTimersRef.current.get(caseId)
        if (pendingTimer !== undefined) {
          clearTimeout(pendingTimer)
          debounceTimersRef.current.delete(caseId)
        }
        void flushChecklist(caseId)
        return
      }

      pendingChecklistRef.current.delete(caseId)
      if (!mountedRef.current) return

      if (res.case) {
        const serverCase = res.case
        setCases((prev) => prev.map((c) => (c.id === caseId ? serverCase : c)))
      }

      setChecklistSyncStatus((prev) => ({ ...prev, [caseId]: 'saved' }))
      const prevSavedTimer = savedTimersRef.current.get(caseId)
      if (prevSavedTimer !== undefined) clearTimeout(prevSavedTimer)
      const savedTimer = setTimeout(() => {
        savedTimersRef.current.delete(caseId)
        if (!mountedRef.current) return
        setChecklistSyncStatus((prev) =>
          prev[caseId] === 'saved' ? { ...prev, [caseId]: 'idle' } : prev,
        )
      }, CHECKLIST_SAVED_BADGE_MS)
      savedTimersRef.current.set(caseId, savedTimer)
    } catch (err) {
      inFlightCaseIdsRef.current.delete(caseId)
      const latestRev = checklistRevRef.current.get(caseId) ?? 0
      if (latestRev > flushRev) {
        // Newer clicks superseded the failed batch: retry with latest state
        const pendingTimer = debounceTimersRef.current.get(caseId)
        if (pendingTimer !== undefined) {
          clearTimeout(pendingTimer)
          debounceTimersRef.current.delete(caseId)
        }
        void flushChecklist(caseId)
        return
      }

      pendingChecklistRef.current.delete(caseId)
      if (!mountedRef.current) return

      const rollbackChecklist = confirmedChecklistRef.current.get(caseId)
      if (rollbackChecklist) {
        setCases((prev) =>
          prev.map((c) => (c.id === caseId ? { ...c, checklist: rollbackChecklist } : c)),
        )
      }
      setChecklistSyncStatus((prev) => ({ ...prev, [caseId]: 'error' }))
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Lưu checklist thất bại. Đã hoàn tác thay đổi.',
      })
    }
  }, [setCaseNotice])

  const handleToggleChecklist = (item: CaseChecklistItem) => {
    if (!selectedCase) return
    const caseId = selectedCase.id

    if (!confirmedChecklistRef.current.has(caseId)) {
      confirmedChecklistRef.current.set(caseId, selectedCase.checklist)
    }

    const nextRev = (checklistRevRef.current.get(caseId) ?? 0) + 1
    checklistRevRef.current.set(caseId, nextRev)

    const nowIso = new Date().toISOString()
    const baseChecklist = pendingChecklistRef.current.get(caseId) ?? selectedCase.checklist
    const nextChecklist = baseChecklist.map((c) =>
      c.id === item.id ? { ...c, done: !c.done, updatedAt: nowIso } : c,
    )
    pendingChecklistRef.current.set(caseId, nextChecklist)

    // 0ms optimistic state update
    setCases((prev) =>
      prev.map((c) => (c.id === caseId ? { ...c, checklist: nextChecklist } : c)),
    )

    const prevSavedTimer = savedTimersRef.current.get(caseId)
    if (prevSavedTimer !== undefined) {
      clearTimeout(prevSavedTimer)
      savedTimersRef.current.delete(caseId)
    }
    setChecklistSyncStatus((prev) =>
      prev[caseId] === 'saving' ? prev : { ...prev, [caseId]: 'saving' },
    )

    const prevDebounce = debounceTimersRef.current.get(caseId)
    if (prevDebounce !== undefined) {
      clearTimeout(prevDebounce)
    }
    const timer = setTimeout(() => {
      debounceTimersRef.current.delete(caseId)
      void flushChecklist(caseId)
    }, CHECKLIST_DEBOUNCE_MS)
    debounceTimersRef.current.set(caseId, timer)
  }

  const mergeServerCasePreservingPendingChecklist = useCallback((serverCase: IncidentCase) => {
    const pending = pendingChecklistRef.current.get(serverCase.id)
    if (!pending) {
      confirmedChecklistRef.current.set(serverCase.id, serverCase.checklist)
    }
    const merged = pending ? { ...serverCase, checklist: pending } : serverCase
    setCases((prev) => {
      const next = prev.map((c) => (c.id === merged.id ? merged : c))
      const openHigh = next.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
      onOpenCasesChange?.(openHigh)
      notifyOpenCasesCount(openHigh)
      return next
    })
  }, [onOpenCasesChange])

  /** Runs a flow operation for `caseId`; every result and notice is stored under that case's id. */
  const runFlowOp = async (
    caseId: string,
    op: FlowOpRequest,
    successText?: string,
  ): Promise<CaseDetailResponse | undefined> => {
    startCaseAction(caseId, `flow:${op.op}`)
    try {
      const res = await runCaseFlow(caseId, op)
      mergeServerCasePreservingPendingChecklist(res.case)
      setArticlesByCase((prev) => ({ ...prev, [caseId]: res.articles }))
      if (op.op === 'review_suggestion' || op.op === 'add_link') {
        setSpreadRadarByCase((prev) => {
          const draft = [...res.case.drafts].reverse().find((d) => d.kind === 'spread_radar')
          return draft && draft.kind === 'spread_radar' ? { ...prev, [caseId]: draft.data } : prev
        })
      }
      if (successText) setCaseNotice(caseId, { tone: 'ok', text: successText })
      onChanged?.()
      return res
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Thao tác trên Hồ sơ sự vụ thất bại.',
      })
      return undefined
    } finally {
      endCaseAction(caseId, `flow:${op.op}`)
    }
  }

  const handleRunSpreadRadar = async () => {
    if (!selectedCase) return
    const caseId = selectedCase.id
    startCaseAction(caseId, 'spread-radar')
    try {
      const res = await runSpreadRadar(caseId)
      setSpreadRadarByCase((prev) => ({
        ...prev,
        [caseId]: res.radar,
      }))
      setDiscoveredByCase((prev) => ({
        ...prev,
        [caseId]: res.discoveredMentions,
      }))
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case)
      }
      setCaseNotice(caseId, {
        tone: 'ok',
        text: `Đã quét độ lan truyền: phát hiện ${formatNumber(res.radar.totalRelated)} bài liên quan (${formatNumber(res.radar.newlyDiscoveredCount)} bài mới).`,
      })
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Quét độ lan truyền thất bại.',
      })
    } finally {
      endCaseAction(caseId, 'spread-radar')
    }
  }

  const handleAttachDiscoveredMentions = async () => {
    if (!selectedCase || !spreadRadar) return
    const newlyDiscovered = spreadRadar.matchedMentions.filter((m) => !m.alreadyLinked)
    if (newlyDiscovered.length === 0) return
    const caseId = selectedCase.id

    startCaseAction(caseId, 'attach-mentions')
    try {
      const cachedFull = discoveredByCase[caseId] ?? []
      const cachedMap = new Map(cachedFull.map((m) => [m.id, m]))
      const payloadMentions: AttachMentionPayload[] = newlyDiscovered.map((m) => {
        const full = cachedMap.get(m.id)
        if (full) {
          return {
            id: full.id,
            source: full.source,
            channelType: full.channelType,
            publisher: full.publisher,
            publisherTier: full.publisherTier,
            url: full.url,
            title: full.title,
            content: full.content,
            publishedAt: full.publishedAt,
            publishedDate: full.publishedDate,
          }
        }
        return {
          id: m.id,
          url: m.url,
          title: m.title,
          sourceName: m.sourceName,
          channel: m.channel,
          tier: m.tier,
          snippet: m.snippet,
          publishedDate: m.publishedDate,
        }
      })

      const res = await attachMentionsToCase(caseId, payloadMentions)
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case)
        const latestRadar = [...res.case.drafts]
          .reverse()
          .find((d) => d.kind === 'spread_radar')
        if (latestRadar && latestRadar.kind === 'spread_radar') {
          setSpreadRadarByCase((prev) => ({
            ...prev,
            [caseId]: latestRadar.data,
          }))
        }
      } else {
        setSpreadRadarByCase((prev) => {
          const current = prev[caseId] ?? spreadRadar
          if (!current) return prev
          return {
            ...prev,
            [caseId]: {
              ...current,
              alreadyLinkedCount: current.totalRelated,
              newlyDiscoveredCount: 0,
              matchedMentions: current.matchedMentions.map((m) => ({ ...m, alreadyLinked: true })),
            },
          }
        })
      }
      setCaseNotice(caseId, {
        tone: 'ok',
        text: `Đã gắn thêm ${formatNumber(res.attachedCount || newlyDiscovered.length)} bài mới vào Hồ sơ sự vụ.`,
      })
      onChanged?.()
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gắn bài mới vào Hồ sơ thất bại.',
      })
    } finally {
      endCaseAction(caseId, 'attach-mentions')
    }
  }

  const handleRunChecklistAction = async (item: CaseChecklistItem) => {
    if (!selectedCase) return
    const caseId = selectedCase.id
    const actionSpec = resolveChecklistAction(item)
    startCaseAction(caseId, `checklist:${item.id}`)
    try {
      const res = await runChecklistAction({
        caseId: caseId,
        checklistItemId: item.id,
        kind: actionSpec.kind,
      })
      if (res.checklistOutput) {
        const output = res.checklistOutput
        setChecklistOutputsByCase((prev) => ({
          ...prev,
          [caseId]: {
            ...(prev[caseId] ?? {}),
            [item.id]: output,
          },
        }))
        setCollapsedOutputs((prev) => ({ ...prev, [`${caseId}/${item.id}`]: false }))
      }
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case)
      }
      setCaseNotice(caseId, {
        tone: 'ok',
        text:
          actionSpec.kind === 'create_watchlist'
            ? 'Đã tạo Watchlist bám sát từ khóa sự vụ và lưu kết quả vào Hồ sơ.'
            : `Đã hoàn tất "${actionSpec.label}" cho bộ phận ${item.department}.`,
      })
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể thực thi trợ lý AI cho hạng mục checklist.',
      })
    } finally {
      endCaseAction(caseId, `checklist:${item.id}`)
    }
  }

  const handleCopyChecklistOutput = async (key: string, text: string, label: string) => {
    const ok = await copyToClipboard(text)
    if (ok) {
      setCopiedChecklistKey(key)
      setTimeout(() => {
        if (mountedRef.current) {
          setCopiedChecklistKey((prev) => (prev === key ? null : prev))
        }
      }, 2000)
    }
    setNotice({
      tone: ok ? 'ok' : 'error',
      text: ok ? `Đã sao chép ${label} vào bộ nhớ tạm.` : 'Không thể truy cập bộ nhớ tạm.',
    })
  }

  const handleWebhookAlert = async (dryRun: boolean) => {
    if (!selectedCase || !alertContent) return
    const caseId = selectedCase.id
    const key = dryRun ? 'webhook-preview' : 'webhook-send'
    startCaseAction(caseId, key)
    try {
      const res = await postAlertAction({ action: 'send_webhook', ...alertContent, dryRun })
      if (dryRun) {
        const text =
          res.preview ??
          `[${CRISIS_BADGE[selectedCase.severity].label}] ${selectedCase.title}\n${selectedCase.summary}`
        setWebhookPreviews((prev) => ({ ...prev, [caseId]: { request: alertRequest, text } }))
        setCaseNotice(caseId, {
          tone: 'info',
          text: 'Đã tạo bản xem trước cảnh báo Webhook (chưa gửi thật).',
        })
      } else {
        setWebhookPreviews((prev) => ({ ...prev, [caseId]: null }))
        setCaseNotice(caseId, {
          tone: 'ok',
          text: res.message ?? 'Đã gửi cảnh báo khủng hoảng ra Webhook thành công.',
        })
      }
    } catch (err) {
      setCaseNotice(caseId, {
        tone: 'error',
        text: err instanceof Error ? err.message : 'Thao tác cảnh báo Webhook thất bại.',
      })
    } finally {
      endCaseAction(caseId, key)
    }
  }

  const handleGenerateSocialReply = async () => {
    if (!selectedScMention) return
    const targetId = selectedScMention.id
    setBusy('social-reply')
    setPendingOutput({ kind: 'social-reply', targetId })
    setNotice(null)
    try {
      const res = await runAiAction({
        action: 'social_care_reply',
        mentionIds: [targetId],
        channel: scChannel,
      })
      const output = res.socialCareReply
      if (output) {
        setScOutputs((prev) => ({ ...prev, [targetId]: output }))
      }
      setNotice({ tone: 'ok', text: 'Đã phân loại nguồn và sinh 3 phương án phản hồi MXH.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể sinh câu trả lời Social Care.',
      })
    } finally {
      setPendingOutput(null)
      setBusy(null)
    }
  }

  const handleQuickScOverride = async (
    mentionId: string,
    patch: { socialCareTag?: SocialCareTag; handledStatus?: 'handled' },
  ) => {
    setBusy(`sc-override-${mentionId}`)
    setNotice(null)
    try {
      await saveLabelOverride({ mentionId, ...patch, userOverridden: true })
      setNotice({ tone: 'ok', text: 'Đã cập nhật trạng thái Social Care.' })
      await loadAll()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleGenerateOpportunity = async () => {
    if (!selectedOppMention) return
    const targetId = selectedOppMention.id
    setBusy('opportunity-brief')
    setPendingOutput({ kind: 'opportunity-brief', targetId })
    setNotice(null)
    try {
      const res = await runAiAction({
        action: 'opportunity_brief',
        clusterId: selectedOppMention.eventClusterId ?? undefined,
        mentionIds: [targetId],
      })
      const output = res.opportunityBrief
      if (output) {
        setOppOutputs((prev) => ({ ...prev, [targetId]: output }))
      }
      setNotice({ tone: 'ok', text: 'Đã sinh gói Cơ hội PR & Brief Video ngắn.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể sinh gói cơ hội truyền thông.',
      })
    } finally {
      setPendingOutput(null)
      setBusy(null)
    }
  }

  // True until data arrives: empty-state messages must not show in this window.
  const awaiting = loading || (!loaded && !error)
  const branchCount = (count: number) => (!loaded && awaiting ? '…' : formatNumber(count))
  const isPending = (kind: PendingOutputKind, targetId: string | undefined) =>
    pendingOutput?.kind === kind && pendingOutput.targetId === targetId

  const pickableMentions = useMemo(() => {
    const query = articleQuery.trim().toLowerCase()
    const taken = new Set(pickedArticleIds)
    const matches = mentions.filter(
      (m) => taken.has(m.id) || !query || `${m.title} ${m.publisher}`.toLowerCase().includes(query),
    )
    return matches.slice(0, 40)
  }, [mentions, articleQuery, pickedArticleIds])

  const caseActions = (selectedCase && caseBusy[selectedCase.id]) || []
  const caseRunning = (key: CaseActionKey) => caseActions.includes(key)
  // Checklist actions only block each other; every other action blocks the case's buttons.
  const checklistRunning = caseActions.some((key) => key.startsWith('checklist:'))
  const caseLocked = caseActions.some((key) => !key.startsWith('checklist:'))
  const caseNotice =
    branch === 'crisis' && selectedCase ? (caseNotices[selectedCase.id] ?? null) : null
  const renderNotice = (shown: Notice, dismiss: () => void) => (
    <div key={shown.text} className="gaip-sl-notice" data-tone={shown.tone}>
      <span>{shown.text}</span>
      <button type="button" className="gaip-sl-btn gaip-sl-btn-sm" onClick={dismiss}>
        Đóng
      </button>
    </div>
  )


  const caseHeaderActions = selectedCase ? (
    <>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      onClick={() =>
                        handleOpenChat(
                          `Hỗ trợ xử lý Hồ sơ sự vụ "${selectedCase.title}" (${CRISIS_BADGE[selectedCase.severity].label}, trạng thái ${CASE_STATUS_LABEL[selectedCase.status]}).\nTóm tắt: ${selectedCase.summary}`,
                        )
                      }
                    >
                      Mở trong Chat
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                      disabled={caseLocked}
                      onClick={() =>
                        setConfirmDeleteCaseId((prev) =>
                          prev === selectedCase.id ? null : selectedCase.id,
                        )
                      }
                    >
                      Xóa hồ sơ
                    </button>
    </>
  ) : null

  const deleteConfirm = selectedCase ? (
    <>
                <Reveal open={confirmDeleteCaseId === selectedCase.id}>
                {confirmDeleteCaseId === selectedCase.id ? (
                  <div className="gaip-sl-notice" data-tone="error" role="alert">
                    <span>
                      {`Xác nhận xóa vĩnh viễn hồ sơ "${safeText(selectedCase.title)}"? Thao tác này không thể hoàn tác.`}
                    </span>
                    <div className="gaip-sl-actions-row">
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                        disabled={caseLocked}
                        onClick={() => {
                          void handleDeleteCase(selectedCase)
                        }}
                      >
                        {caseRunning('delete-case') ? 'Đang xóa...' : 'Xác nhận xóa'}
                      </button>
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-sm"
                        disabled={caseLocked}
                        onClick={() => setConfirmDeleteCaseId(null)}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : null}
                </Reveal>

    </>
  ) : null

  const ownerRow = selectedCase ? (
    <>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="Vòng đời sự vụ"
                    className="gaip-sl-select"
                    value={selectedCase.status}
                    onChange={(e) => {
                      void handleUpdateCaseField({ status: e.target.value as CaseStatus })
                    }}
                  >
                    {CASE_STATUS_ORDER.filter((st) => st !== 'pending_approval' || selectedCase.status === st).map((st) => (
                      <option key={st} value={st}>
                        {CASE_STATUS_LABEL[st]}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    className="gaip-sl-input"
                    placeholder="Người phụ trách (VD: Marcom Phú Quốc)"
                    value={assigneeDraft}
                    onChange={(e) =>
                      setOwnerEdit({ caseId: selectedCase.id, value: e.target.value })
                    }
                    style={{ minWidth: 200 }}
                  />
                  <button
                    type="button"
                    className="gaip-sl-btn"
                    disabled={caseLocked}
                    onClick={() => {
                      void handleUpdateCaseField({ assignee: assigneeDraft.trim() })
                    }}
                  >
                    Lưu phụ trách
                  </button>
                </div>

    </>
  ) : null

  const radarPanel = selectedCase ? (
    <>
                {caseRunning('spread-radar') ? (
                  <div className="gaip-sl-draft-box gaip-drawer gaip-ai-bar" data-spread-radar-loading="true">
                    <RadarSweepSpinner label="Đang quét độ lan truyền vụ việc..." />
                  </div>
                ) : null}

                {spreadRadar ? (
                  <div className="gaip-sl-draft-box gaip-drawer" data-spread-radar="true">
                    <div className="gaip-sl-topbar">
                      <div className="gaip-sl-meta-row">
                        <strong>Radar Độ lan truyền vụ việc</strong>
                        <ChangeBadge
                          value={spreadRadar.trend}
                          className={`gaip-sl-badge${spreadRadar.trend === 'surging' ? ' gaip-crisis-beacon' : ''}`}
                          style={{
                            background: RADAR_TREND_BADGE[spreadRadar.trend].bg,
                            color: RADAR_TREND_BADGE[spreadRadar.trend].fg,
                            borderColor: RADAR_TREND_BADGE[spreadRadar.trend].border,
                          }}
                        >
                          {RADAR_TREND_BADGE[spreadRadar.trend].label}
                        </ChangeBadge>
                        <span className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
                          {`Quét lúc ${formatVnDateTime(spreadRadar.scannedAt)}`}
                        </span>
                      </div>
                      {spreadRadar.newlyDiscoveredCount > 0 ? (
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm"
                          disabled={caseLocked}
                          onClick={() => {
                            void handleAttachDiscoveredMentions()
                          }}
                        >
                          {caseRunning('attach-mentions') ? <SpinnerIcon /> : null}
                          {caseRunning('attach-mentions')
                            ? 'Đang gắn bài...'
                            : `+ Gắn ${formatNumber(spreadRadar.newlyDiscoveredCount)} bài mới vào Hồ sơ này`}
                        </button>
                      ) : null}
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                        gap: 8,
                      }}
                    >
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2 }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Tổng bài liên quan</span>
                        <strong style={{ fontSize: 16 }}><AnimatedNumber value={spreadRadar.totalRelated} /></strong>
                      </div>
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2, animationDelay: '35ms' }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Tier 1</span>
                        <strong style={{ fontSize: 16 }}><AnimatedNumber value={spreadRadar.tierBreakdown.tier1} /></strong>
                      </div>
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2, animationDelay: '70ms' }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Tier 2</span>
                        <strong style={{ fontSize: 16 }}><AnimatedNumber value={spreadRadar.tierBreakdown.tier2} /></strong>
                      </div>
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2, animationDelay: '105ms' }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Tier 3</span>
                        <strong style={{ fontSize: 16 }}><AnimatedNumber value={spreadRadar.tierBreakdown.tier3} /></strong>
                      </div>
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2, animationDelay: '140ms' }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Báo chí / MXH</span>
                        <strong style={{ fontSize: 16 }}>
                          <AnimatedNumber value={spreadRadar.channelBreakdown.press} />
                          {' / '}
                          <AnimatedNumber value={spreadRadar.channelBreakdown.social} />
                        </strong>
                      </div>
                      <div className="gaip-sl-item gaip-pop-in" style={{ padding: '8px 10px', gap: 2, animationDelay: '175ms' }}>
                        <span className="gaip-sl-muted" style={{ fontSize: 11 }}>Bài mới phát hiện</span>
                        <strong style={{ fontSize: 16, color: spreadRadar.newlyDiscoveredCount > 0 ? 'var(--sl-orange)' : undefined }}>
                          <AnimatedNumber value={spreadRadar.newlyDiscoveredCount} />
                        </strong>
                      </div>
                    </div>

                    <div style={{ fontSize: 12.5 }}>{formatIsoDatesInText(spreadRadar.trendReason)}</div>

                    {spreadRadar.keywordsUsed.length > 0 ? (
                      <div className="gaip-sl-meta-row">
                        <span className="gaip-sl-muted">Từ khóa quét:</span>
                        {spreadRadar.keywordsUsed.map((kw, idx) => (
                          <span
                            key={`${kw}-${idx}`}
                            className="gaip-sl-badge"
                            style={{ borderColor: 'var(--sl-border)' }}
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {spreadRadar.matchedMentions.length > 0 ? (
                      <div className="gaip-sl-list" style={{ gap: 6 }}>
                        {spreadRadar.matchedMentions.slice(0, 12).map((m) => {
                          const safeUrl = safeHttpUrl(m.url)
                          return (
                            <div
                              key={m.id}
                              className="gaip-sl-item"
                              style={{ padding: '8px 10px', gap: 4 }}
                            >
                              <div className="gaip-sl-meta-row">
                                <span
                                  className="gaip-sl-badge"
                                  style={
                                    m.alreadyLinked
                                      ? {
                                          background: 'var(--sl-neutral-bg)',
                                          color: 'var(--sl-neutral)',
                                          borderColor: 'var(--sl-neutral-border)',
                                        }
                                      : {
                                          background: 'var(--sl-orange-bg)',
                                          color: 'var(--sl-orange)',
                                          borderColor: 'var(--sl-orange-border)',
                                        }
                                  }
                                >
                                  {m.alreadyLinked ? 'Đã gắn' : 'Mới'}
                                </span>
                                <span
                                  className="gaip-sl-badge"
                                  style={{ borderColor: 'var(--sl-border)' }}
                                >
                                  {`Tier ${m.tier}`}
                                </span>
                                <span className="gaip-sl-muted">
                                  {`${safeText(m.sourceName)} · ${formatVnDate(m.publishedDate)}`}
                                </span>
                              </div>
                              {safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="gaip-sl-link"
                                  style={{ fontSize: 12.5 }}
                                >
                                  {safeText(m.title)}
                                </a>
                              ) : (
                                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                                  {safeText(m.title)}
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}

    </>
  ) : null

  const alertPanel = selectedCase ? (
    <div className="gaip-sl-card gaip-flow-card">
      <h3 className="gaip-flow-h">Cảnh báo nội bộ và Webhook</h3>
      <div className="gaip-sl-actions-row">
                  <button
                    type="button"
                    className="gaip-sl-btn"
                    disabled={caseLocked}
                    onClick={() => {
                      void handleWebhookAlert(true)
                    }}
                  >
                    Xem trước Webhook
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-danger"
                    disabled={caseLocked}
                    onClick={() => {
                      void handleWebhookAlert(false)
                    }}
                  >
                    Gửi cảnh báo Webhook
                  </button>
      </div>
                {caseRunning('webhook-preview') ? (
                  <DraftSkeleton label="Đang tạo bản xem trước Webhook..." />
                ) : null}
                <Reveal open={Boolean(webhookPreview) && !caseRunning('webhook-preview')}>
                {webhookPreview ? (
                  <div className="gaip-sl-draft-box">
                    <strong>Xem trước nội dung cảnh báo Webhook (Chạy thử)</strong>
                    <pre className="gaip-sl-pre">{formatIsoDatesInText(webhookPreview)}</pre>
                  </div>
                ) : null}
                </Reveal>

    </div>
  ) : null

  const checklistPanel = selectedCase ? (
    <div className="gaip-sl-card gaip-flow-card">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <strong>Checklist hành động 0–24 giờ theo phòng ban</strong>
                    {checklistSyncStatus[selectedCase.id] === 'saving' ? (
                      <span
                        key="saving"
                        data-checklist-sync="saving"
                        className="gaip-sl-muted"
                        style={{ fontSize: 11.5 }}
                      >
                        Đang lưu...
                      </span>
                    ) : checklistSyncStatus[selectedCase.id] === 'saved' ? (
                      <span
                        key="saved"
                        className="gaip-badge-swap"
                        data-checklist-sync="saved"
                        style={{ fontSize: 11.5, color: 'var(--sl-ok)' }}
                      >
                        Đã lưu
                      </span>
                    ) : null}
                  </div>
                  <ProgressBar
                    done={selectedCase.checklist.filter((i) => i.done).length}
                    total={selectedCase.checklist.length}
                    label="Tiến độ checklist hành động"
                  />
                  {selectedCase.checklist.length === 0 ? (
                    <div className="gaip-sl-muted" style={{ fontSize: 12, marginTop: 4 }}>
                      Chưa có hạng mục checklist. Nhấn &ldquo;Soạn Holding Statement &amp; Q&amp;A&rdquo; để AI khởi tạo checklist 0–24h.
                    </div>
                  ) : (
                    <div className="gaip-sl-list" style={{ marginTop: 6 }}>
                      {selectedCase.checklist.map((item) => {
                        const actionSpec = resolveChecklistAction(item)
                        const rowOutput = checklistOutputs[item.id]
                        const rowKey = `${selectedCase.id}/${item.id}`
                        const isCollapsed = collapsedOutputs[rowKey] === true
                        const isRowBusy = caseRunning(`checklist:${item.id}`)
                        const isRowCopied = copiedChecklistKey === rowKey
                        return (
                          <div
                            key={item.id}
                            className={`gaip-checklist-item${isRowBusy ? ' gaip-ai-bar' : ''}`}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                gap: 10,
                                flexWrap: 'wrap',
                              }}
                            >
                              <label className="gaip-check-label">
                                <input
                                  type="checkbox"
                                  className="gaip-check-input"
                                  checked={item.done}
                                  onChange={() => {
                                    handleToggleChecklist(item)
                                  }}
                                />
                                <span
                                  className="gaip-check-box"
                                  data-checked={item.done}
                                  aria-hidden="true"
                                >
                                  <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                                    <path
                                      d="M2.2 6.3 L4.8 8.9 L9.8 3.4"
                                      stroke="#ffffff"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="gaip-check-tick"
                                    />
                                  </svg>
                                </span>
                                <span className="gaip-check-text" data-done={item.done}>
                                  <strong>{`[${safeText(item.window)} · ${safeText(item.department)}] `}</strong>
                                  {formatIsoDatesInText(safeText(item.action))}
                                </span>
                              </label>
                              <button
                                type="button"
                                className="gaip-sl-btn gaip-sl-btn-sm"
                                data-checklist-action={actionSpec.kind}
                                disabled={checklistRunning}
                                onClick={() => {
                                  void handleRunChecklistAction(item)
                                }}
                              >
                                {isRowBusy ? <SpinnerIcon /> : null}
                                {isRowBusy ? 'Đang chạy...' : actionSpec.label}
                              </button>
                            </div>

                            {isRowBusy ? (
                              <div style={{ marginLeft: 22 }}>
                                <DraftSkeleton label="AI đang thực hiện hạng mục này..." />
                              </div>
                            ) : rowOutput ? (
                              <div
                                className="gaip-sl-draft-box gaip-drawer"
                                data-checklist-output={item.id}
                                style={{ marginLeft: 22 }}
                              >
                                <div className="gaip-sl-topbar">
                                  <div>
                                    <strong style={{ fontSize: 12.5 }}>{safeText(rowOutput.title)}</strong>
                                    {rowOutput.summary ? (
                                      <div className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
                                        {rowOutput.summary}
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="gaip-sl-actions-row">
                                    <button
                                      type="button"
                                      className={`gaip-sl-btn gaip-sl-btn-sm${isRowCopied ? ' gaip-pop-in' : ''}`}
                                      onClick={() => {
                                        void handleCopyChecklistOutput(
                                          rowKey,
                                          rowOutput.copyText || rowOutput.contentMarkdown,
                                          rowOutput.title,
                                        )
                                      }}
                                    >
                                      {isRowCopied ? '✓ Đã sao chép' : 'Sao chép'}
                                    </button>
                                    {!item.done ? (
                                      <button
                                        type="button"
                                        className="gaip-sl-btn gaip-sl-btn-sm"
                                        onClick={() => {
                                          handleToggleChecklist(item)
                                        }}
                                      >
                                        Đánh dấu xong dòng này
                                      </button>
                                    ) : null}
                                    <button
                                      type="button"
                                      className="gaip-sl-btn gaip-sl-btn-sm"
                                      onClick={() => {
                                        setCollapsedOutputs((prev) => ({
                                          ...prev,
                                          [rowKey]: !isCollapsed,
                                        }))
                                      }}
                                    >
                                      {isCollapsed ? 'Hiện' : 'Ẩn'}
                                    </button>
                                  </div>
                                </div>

                                <Reveal open={!isCollapsed}>
                                {!isCollapsed ? (
                                  <>
                                    {rowOutput.watchlistCreated ? (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                        <div className="gaip-sl-meta-row">
                                          <span
                                            className="gaip-sl-badge"
                                            style={{
                                              background: 'var(--sl-ok-bg)',
                                              color: 'var(--sl-ok)',
                                              borderColor: 'var(--sl-ok-border)',
                                            }}
                                          >
                                            {`Watchlist: ${rowOutput.watchlistCreated.name}`}
                                          </span>
                                          <span className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
                                            {`Đã quét ${formatNumber(rowOutput.watchlistCreated.fetchedCount)} bài · lưu mới ${formatNumber(rowOutput.watchlistCreated.insertedCount)} bài`}
                                          </span>
                                        </div>
                                        <div className="gaip-sl-meta-row">
                                          {rowOutput.watchlistCreated.keywords.map((kw, idx) => (
                                            <span
                                              key={`${kw}-${idx}`}
                                              className="gaip-sl-badge"
                                              style={{ borderColor: 'var(--sl-border)' }}
                                            >
                                              {kw}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    ) : rowOutput.faqItems && rowOutput.faqItems.length > 0 ? (
                                      <div className="gaip-sl-list" style={{ gap: 6 }}>
                                        {rowOutput.faqItems.map((faq, idx) => (
                                          <div
                                            key={idx}
                                            className="gaip-sl-item"
                                            style={{ padding: '8px 10px', gap: 4 }}
                                          >
                                            <strong>{`Q${idx + 1}: ${faq.question}`}</strong>
                                            <div style={{ fontSize: 12.5 }}>{faq.answer}</div>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <>
                                        {rowOutput.emailSubject ? (
                                          <div style={{ fontSize: 12.5 }}>
                                            <strong>Tiêu đề Email: </strong>
                                            {rowOutput.emailSubject}
                                          </div>
                                        ) : null}
                                        <pre className="gaip-sl-pre">
                                          {rowOutput.copyText || rowOutput.contentMarkdown}
                                        </pre>
                                      </>
                                    )}
                                  </>
                                ) : null}
                                </Reveal>
                              </div>
                            ) : null}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

    </div>
  ) : null

  const draftPanel = selectedCase ? (
    <>
                {caseRunning('flow:draft_response') ? (
                  <DraftSkeleton label="AI đang soạn Bộ Tài liệu Ứng phó Khủng hoảng (5 phần)..." />
                ) : crisisPack ? (
                  <div className="gaip-sl-draft-box gaip-drawer">
                    <div className="gaip-sl-topbar">
                      <strong>Bộ Tài liệu Ứng phó Khủng hoảng (5 phần)</strong>
                      <div className="gaip-sl-actions-row">
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-sm"
                          onClick={() => {
                            void handleCopy(
                              formatCrisisPackMarkdown(crisisPack, selectedCase.title),
                              'Bộ Holding Statement & Q&A',
                            )
                          }}
                        >
                          Sao chép toàn bộ
                        </button>
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-sm"
                          onClick={() =>
                            handleOpenChat(
                              `Rà soát và hoàn thiện Bộ Ứng phó Khủng hoảng sau:\n\n${formatCrisisPackMarkdown(crisisPack, selectedCase.title)}`,
                            )
                          }
                        >
                          Mở trong Chat
                        </button>
                      </div>
                    </div>

                    <div>
                      <strong>1. Tóm tắt bản chất sự vụ &amp; Lý do xếp cấp</strong>
                      <p style={{ margin: '4px 0' }}>{crisisPack.incidentSummary}</p>
                      <div className="gaip-sl-muted" style={{ fontSize: 12 }}>{crisisPack.severityJustification}</div>
                    </div>

                    <div>
                      <strong>2. Thông cáo tạm thời (Holding Statement)</strong>
                      <pre className="gaip-sl-pre" style={{ marginTop: 4 }}>
                        {crisisPack.holdingStatement}
                      </pre>
                    </div>

                    <div>
                      <strong>3. Bộ Câu hỏi &amp; Trả lời (Q&amp;A)</strong>
                      <div className="gaip-sl-list" style={{ marginTop: 4 }}>
                        {crisisPack.qna.map((qa, idx) => (
                          <div key={idx} className="gaip-sl-item">
                            <strong>{`Q${idx + 1}: ${qa.question}`}</strong>
                            <div>{qa.answer}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <strong>4. Checklist 0–24 giờ đề xuất</strong>
                      <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                        {crisisPack.checklist.map((c, idx) => (
                          <li key={idx}>
                            <strong>{`${c.window} · ${c.department}: `}</strong>
                            {c.action}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <strong>5. Lưu ý Người phát ngôn</strong>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
                        <div>
                          <strong style={{ color: 'var(--sl-ok)' }}>Nên nói</strong>
                          <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                            {crisisPack.spokespersonNotes.say.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <strong style={{ color: 'var(--sl-danger)' }}>Tránh nói</strong>
                          <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                            {crisisPack.spokespersonNotes.avoid.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
    </>
  ) : null

  return (
    <div className="gaip-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div className="gaip-sl-topbar">
        <div className="gaip-sl-subtabs" role="tablist" aria-label="3 nhánh xử lý bài MXH">
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'crisis'}
            onClick={() => selectBranch('crisis')}
          >
            {`Nhánh A · Hồ sơ Khủng hoảng (${branchCount(cases.length)})`}
          </button>
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'social_care'}
            onClick={() => selectBranch('social_care')}
          >
            {`Nhánh B · Social Care MXH (${branchCount(socialCareMentions.length)})`}
          </button>
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'opportunity'}
            onClick={() => selectBranch('opportunity')}
          >
            {`Nhánh C · Cơ hội PR & Video (${branchCount(opportunityMentions.length)})`}
          </button>
          <SlideIndicator variant="pill" />
        </div>

        <button
          type="button"
          className="gaip-sl-btn gaip-sl-btn-sm"
          disabled={loading}
          onClick={() => {
            void loadAll()
          }}
        >
          {loading ? <SpinnerIcon /> : null}
          Làm mới
        </button>
      </div>

      <Reveal open={notice !== null}>
        {notice ? renderNotice(notice, () => setNotice(null)) : null}
      </Reveal>

      {/* Keyed by case so a closing notice is never carried over to the next case. */}
      <Reveal key={selectedCase?.id} open={caseNotice !== null}>
        {caseNotice && selectedCase
          ? renderNotice(caseNotice, () => setCaseNotice(selectedCase.id, null))
          : null}
      </Reveal>

      {error ? (
        <div className="gaip-sl-notice" data-tone="error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            onClick={() => {
              void loadAll()
            }}
          >
            Thử lại
          </button>
        </div>
      ) : null}

      <div key={branch} className="gaip-tab-panel" data-dir={direction}>
      {branch === 'crisis' ? (
        <div className="gaip-sl-two-col">
          <div className="gaip-sl-card">
            <strong>Danh sách Hồ sơ sự vụ</strong>
            <div className="gaip-flow-create">
              <strong className="gaip-flow-sub">Tạo hồ sơ từ bài đã lưu</strong>
              <input
                type="text"
                className="gaip-sl-input"
                aria-label="Tìm bài đã lưu"
                placeholder="Tìm bài theo tiêu đề hoặc tên báo..."
                value={articleQuery}
                onChange={(e) => setArticleQuery(e.target.value)}
              />
              <div className="gaip-flow-picker" role="group" aria-label="Chọn bài để tạo hồ sơ">
                {pickableMentions.length === 0 ? (
                  <div className="gaip-sl-muted gaip-flow-small">
                    {awaiting ? 'Đang tải bài đã lưu...' : 'Không có bài nào khớp.'}
                  </div>
                ) : (
                  pickableMentions.map((m) => (
                    <label key={m.id} className="gaip-flow-pick">
                      <input
                        type="checkbox"
                        checked={pickedArticleIds.includes(m.id)}
                        onChange={() =>
                          setPickedArticleIds((prev) =>
                            prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                          )
                        }
                      />
                      <span>
                        {safeText(m.title)}
                        <span className="gaip-sl-muted gaip-flow-small gaip-flow-block">
                          {`${safeText(m.publisher)} · ${formatVnDate(m.publishedDate)}`}
                        </span>
                      </span>
                    </label>
                  ))
                )}
              </div>
              <input
                type="text"
                className="gaip-sl-input"
                aria-label="Tiêu đề hồ sơ"
                placeholder="Tiêu đề hồ sơ (mặc định lấy bài đầu tiên)"
                value={newCaseTitle}
                onChange={(e) => setNewCaseTitle(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  aria-label="Mức độ sự vụ mới"
                  className="gaip-sl-select"
                  value={String(newCaseSeverity)}
                  onChange={(e) => setNewCaseSeverity(Number(e.target.value) as CrisisLevel)}
                >
                  <option value="1">Cấp 1 · Lưu ý</option>
                  <option value="2">Cấp 2 · Cảnh báo sớm</option>
                  <option value="3">Cấp 3 · Khẩn cấp</option>
                </select>
                <button
                  type="button"
                  className="gaip-sl-btn gaip-sl-btn-primary"
                  disabled={busy !== null || pickedArticleIds.length === 0}
                  onClick={() => {
                    void handleCreateCase()
                  }}
                >
                  {`+ Tạo hồ sơ${pickedArticleIds.length > 0 ? ` từ ${pickedArticleIds.length} bài` : ''}`}
                </button>
              </div>
            </div>

            {cases.length === 0 && awaiting ? (
              <ListSkeleton label="Đang tải danh sách Hồ sơ sự vụ" />
            ) : cases.length === 0 ? (
              <div className="gaip-sl-empty">Chưa có Hồ sơ sự vụ nào.</div>
            ) : (
              <div className="gaip-sl-list">
                {cases.map((c) => {
                  const badge = CRISIS_BADGE[c.severity] ?? CRISIS_BADGE[0]
                  const doneCount = c.checklist.filter((i) => i.done).length
                  return (
                    <div
                      key={c.id}
                      className="gaip-sl-item"
                      data-selected={selectedCase?.id === c.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedCaseId(c.id)}
                    >
                      <div className="gaip-sl-meta-row">
                        <span
                          className="gaip-sl-badge"
                          style={{
                            background: badge.bg,
                            color: badge.fg,
                            borderColor: badge.border,
                          }}
                        >
                          {badge.label}
                        </span>
                        <ChangeBadge
                          value={c.status}
                          className="gaip-sl-badge"
                          style={{ borderColor: 'var(--sl-border)' }}
                        >
                          {listStatusLabel(c)}
                        </ChangeBadge>
                      </div>
                      <strong>{safeText(c.title)}</strong>
                      <div className="gaip-sl-muted" style={{ fontSize: 11.5 }}>
                        {`${formatNumber(c.mentionIds.length)} bài liên kết · Checklist ${doneCount}/${c.checklist.length}`}
                      </div>
                      <ProgressBar
                        done={doneCount}
                        total={c.checklist.length}
                        label={`Tiến độ checklist ${safeText(c.title)}`}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="gaip-sl-card">
            {!selectedCase && awaiting ? (
              <DetailSkeleton label="Đang tải chi tiết Hồ sơ sự vụ" />
            ) : !selectedCase ? (
              <div className="gaip-sl-empty">
                Chọn một Hồ sơ sự vụ bên trái hoặc tạo mới từ tab Tổng quan để bắt đầu xử lý.
              </div>
            ) : (
              <div key={selectedCase.id} className="gaip-sl-pane gaip-slide">
                {deleteConfirm}
                <CaseFlowPane
                  key={selectedCase.id}
                  initialStep={initialStep}
                  caseItem={selectedCase}
                  articles={articlesByCase[selectedCase.id] ?? null}
                  articlesError={articleErrors[selectedCase.id] ?? null}
                  busy={caseActions}
                  locked={caseLocked}
                  onFlowOp={runFlowOp}
                  onRunRadar={() => {
                    void handleRunSpreadRadar()
                  }}
                  onCopy={(text, label) => {
                    void handleCopy(text, label)
                  }}
                  headerActions={caseHeaderActions}
                  ownerRow={ownerRow}
                  radarPanel={radarPanel}
                  alertPanel={alertPanel}
                  draftPanel={draftPanel}
                  checklistPanel={checklistPanel}
                />
              </div>
            )}
          </div>
        </div>
      ) : null}

      {branch === 'social_care' ? (
        <div className="gaip-sl-two-col">
          <div className="gaip-sl-card">
            <div className="gaip-sl-topbar">
              <strong>Bài phản ánh / Tiêu cực / Seeding</strong>
              <select
                aria-label="Lọc nhãn Social Care"
                className="gaip-sl-select"
                value={scTagFilter}
                onChange={(e) => setScTagFilter(e.target.value as SocialCareTag | 'all')}
              >
                <option value="all">Tất cả</option>
                <option value="real_customer">Khách thật</option>
                <option value="seeding_suspect">Nghi Seeding</option>
                <option value="rumor">Tin đồn</option>
                <option value="normal">Thông thường</option>
              </select>
            </div>

            {socialCareMentions.length === 0 && awaiting ? (
              <ListSkeleton label="Đang tải bài phản ánh MXH" />
            ) : socialCareMentions.length === 0 ? (
              <div className="gaip-sl-empty">Chưa có bài phản ánh MXH hoặc tiêu cực nào khớp bộ lọc.</div>
            ) : (
              <div className="gaip-sl-list">
                {socialCareMentions.map((m) => {
                  const tagBadge = SOCIAL_CARE_BADGE[m.socialCareTag ?? 'normal']
                  return (
                    <div
                      key={m.id}
                      className="gaip-sl-item"
                      data-selected={selectedScMention?.id === m.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setSelectedScMentionId(m.id)
                      }}
                    >
                      <div className="gaip-sl-meta-row">
                        <span
                          className="gaip-sl-badge"
                          style={{
                            background: tagBadge.bg,
                            color: tagBadge.fg,
                            borderColor: tagBadge.border,
                          }}
                        >
                          {tagBadge.label}
                        </span>
                        <span className="gaip-sl-muted">
                          {`${formatVnDate(m.publishedDate)} · ${safeText(m.publisher)}`}
                        </span>
                      </div>
                      <strong>{safeText(m.title)}</strong>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="gaip-sl-card">
            {!selectedScMention && awaiting ? (
              <DetailSkeleton label="Đang tải chi tiết bài phản ánh" />
            ) : !selectedScMention ? (
              <div className="gaip-sl-empty">Chọn một bài viết bên trái để phân loại nguồn và soạn 3 phương án phản hồi MXH.</div>
            ) : (
              <div key={selectedScMention.id} className="gaip-sl-pane gaip-slide">
                <div className="gaip-sl-topbar">
                  <div>
                    <strong>{safeText(selectedScMention.title)}</strong>
                    <div className="gaip-sl-muted" style={{ fontSize: 12 }}>
                      {`${safeText(selectedScMention.publisher)} · ${formatVnDateTime(selectedScMention.publishedAt, selectedScMention.publishedDate)}`}
                    </div>
                  </div>
                  {safeHttpUrl(selectedScMention.url) ? (
                    <a
                      href={safeHttpUrl(selectedScMention.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                    >
                      Mở nguồn gốc
                    </a>
                  ) : null}
                </div>

                <div style={{ fontSize: 12.5 }}>
                  {formatIsoDatesInText(safeText(selectedScMention.summary || selectedScMention.content))}
                </div>

                <div className="gaip-sl-actions-row">
                  <select
                    aria-label="Chọn nền tảng phản hồi"
                    className="gaip-sl-select"
                    value={scChannel}
                    onChange={(e) => setScChannel(e.target.value as SocialCareChannel)}
                  >
                    {(Object.keys(CHANNEL_LABEL) as SocialCareChannel[]).map((ch) => (
                      <option key={ch} value={ch}>
                        {CHANNEL_LABEL[ch]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-primary"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleGenerateSocialReply()
                    }}
                  >
                    {isPending('social-reply', selectedScMention.id) ? <SpinnerIcon /> : null}
                    {isPending('social-reply', selectedScMention.id)
                      ? 'Đang phân loại & soạn 3 Reply...'
                      : 'Phân loại & Soạn 3 Reply MXH'}
                  </button>

                  <button
                    type="button"
                    className="gaip-sl-btn"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleQuickScOverride(selectedScMention.id, {
                        socialCareTag: 'seeding_suspect',
                      })
                    }}
                  >
                    Gắn cờ Nghi Seeding
                  </button>

                  <button
                    type="button"
                    className="gaip-sl-btn"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleQuickScOverride(selectedScMention.id, {
                        handledStatus: 'handled',
                      })
                    }}
                  >
                    Đánh dấu đã xử lý
                  </button>

                  <button
                    type="button"
                    className="gaip-sl-btn"
                    onClick={() =>
                      handleOpenChat(
                        `Hỗ trợ xử lý Social Care cho bài trên ${CHANNEL_LABEL[scChannel]}: "${selectedScMention.title}"\nNội dung: ${safeText(selectedScMention.summary || selectedScMention.content)}`,
                      )
                    }
                  >
                    Mở trong Chat
                  </button>
                </div>

                {isPending('social-reply', selectedScMention.id) ? (
                  <DraftSkeleton label="AI đang phân loại nguồn và soạn 3 phương án phản hồi..." />
                ) : scOutput ? (
                  <div className="gaip-sl-draft-box gaip-drawer">
                    <div className="gaip-sl-meta-row">
                      <strong>Đánh giá nguồn tin:</strong>
                      <span
                        className="gaip-sl-badge"
                        style={{
                          background: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].bg,
                          color: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].fg,
                          borderColor: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].border,
                        }}
                      >
                        {`${SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].label} (${Math.round(scOutput.sourceAssessment.confidence * 100)}%)`}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5 }}>{scOutput.sourceAssessment.rationale}</div>
                    <div style={{ fontSize: 12 }}>
                      <strong>Hướng xử lý đề xuất: </strong>
                      {scOutput.sourceAssessment.recommendedHandling}
                    </div>

                    <div className="gaip-sl-list">
                      {scOutput.replies.map((rep, idx) => (
                        <div key={idx} className="gaip-sl-item">
                          <div className="gaip-sl-topbar">
                            <strong>{rep.label}</strong>
                            <button
                              type="button"
                              className="gaip-sl-btn gaip-sl-btn-sm"
                              onClick={() => {
                                void handleCopy(rep.text, rep.label)
                              }}
                            >
                              Sao chép
                            </button>
                          </div>
                          <pre className="gaip-sl-pre">{rep.text}</pre>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {branch === 'opportunity' ? (
        <div className="gaip-sl-two-col">
          <div className="gaip-sl-card">
            <strong>Tin tích cực nổi bật (Phú Quốc &amp; APEC)</strong>
            {opportunityMentions.length === 0 && awaiting ? (
              <ListSkeleton label="Đang tải tin tích cực" />
            ) : opportunityMentions.length === 0 ? (
              <div className="gaip-sl-empty">Chưa có bài viết tích cực nào trong kỳ hiện tại.</div>
            ) : (
              <div className="gaip-sl-list">
                {opportunityMentions.map((m) => {
                  const pos = SENTIMENT_BADGE.positive
                  return (
                    <div
                      key={m.id}
                      className="gaip-sl-item"
                      data-selected={selectedOppMention?.id === m.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => {
                        setSelectedOppMentionId(m.id)
                      }}
                    >
                      <div className="gaip-sl-meta-row">
                        <span
                          className="gaip-sl-badge"
                          style={{ background: pos.bg, color: pos.fg, borderColor: pos.border }}
                        >
                          {pos.label}
                        </span>
                        <span className="gaip-sl-muted">
                          {`${formatVnDate(m.publishedDate)} · ${safeText(m.publisher)}`}
                        </span>
                      </div>
                      <strong>{safeText(m.title)}</strong>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="gaip-sl-card">
            {!selectedOppMention && awaiting ? (
              <DetailSkeleton label="Đang tải chi tiết tin tích cực" />
            ) : !selectedOppMention ? (
              <div className="gaip-sl-empty">Chọn một bài tích cực bên trái để sinh gói Cơ hội PR &amp; Brief Video ngắn.</div>
            ) : (
              <div key={selectedOppMention.id} className="gaip-sl-pane gaip-slide">
                <div className="gaip-sl-topbar">
                  <div>
                    <strong>{safeText(selectedOppMention.title)}</strong>
                    <div className="gaip-sl-muted" style={{ fontSize: 12 }}>
                      {`${safeText(selectedOppMention.publisher)} · ${formatVnDateTime(selectedOppMention.publishedAt, selectedOppMention.publishedDate)}`}
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: 12.5 }}>
                  {formatIsoDatesInText(safeText(selectedOppMention.summary || selectedOppMention.content))}
                </div>

                <div className="gaip-sl-actions-row">
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-primary"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleGenerateOpportunity()
                    }}
                  >
                    {isPending('opportunity-brief', selectedOppMention.id) ? <SpinnerIcon /> : null}
                    {isPending('opportunity-brief', selectedOppMention.id)
                      ? 'Đang sinh gói Cơ hội PR & Brief Video...'
                      : 'Sinh gói Cơ hội PR & Brief Video'}
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn"
                    onClick={() =>
                      handleOpenChat(
                        `Khai thác tin tích cực sau thành bài truyền thông & kịch bản video cho Phú Quốc / APEC: "${selectedOppMention.title}"\nTóm tắt: ${safeText(selectedOppMention.summary || selectedOppMention.content)}`,
                      )
                    }
                  >
                    Mở trong Chat
                  </button>
                </div>

                {isPending('opportunity-brief', selectedOppMention.id) ? (
                  <DraftSkeleton label="AI đang sinh gói Cơ hội PR & Brief Video..." />
                ) : oppOutput ? (
                  <div className="gaip-sl-draft-box gaip-drawer">
                    <div className="gaip-sl-topbar">
                      <strong>Gói Cơ hội Truyền thông &amp; Brief Video</strong>
                      <div className="gaip-sl-actions-row">
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-sm"
                          onClick={() => {
                            void handleCopy(
                              formatOpportunityMarkdown(oppOutput, selectedOppMention.title),
                              'Gói Cơ hội PR & Brief Video',
                            )
                          }}
                        >
                          Sao chép toàn bộ
                        </button>
                        <button
                          type="button"
                          className="gaip-sl-btn gaip-sl-btn-sm"
                          onClick={() =>
                            handleOpenChat(
                              `Dựng hoàn chỉnh nội dung từ gói đề xuất sau:\n\n${formatOpportunityMarkdown(oppOutput, selectedOppMention.title)}`,
                            )
                          }
                        >
                          Mở trong Chat
                        </button>
                      </div>
                    </div>

                    <div>
                      <strong>1. Nháp bài Facebook nối sóng</strong>
                      <pre className="gaip-sl-pre" style={{ marginTop: 4 }}>
                        {oppOutput.facebookPostDraft}
                      </pre>
                    </div>

                    <div>
                      <strong>2. Hai góc khai thác bài PR</strong>
                      <div className="gaip-sl-list" style={{ marginTop: 4 }}>
                        {oppOutput.prAngles.map((angle, idx) => (
                          <div key={idx} className="gaip-sl-item">
                            <strong>{`${angle.headline} (${angle.targetOutletTier})`}</strong>
                            <div>{angle.angle}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <strong>
                        {`3. Brief Kịch bản Video ngắn: ${oppOutput.videoBrief.title} (${oppOutput.videoBrief.durationSec}s)`}
                      </strong>
                      <div style={{ marginTop: 4 }}>
                        <strong>Hook 3 giây đầu: </strong>
                        {oppOutput.videoBrief.hook3s}
                      </div>
                      <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                        {oppOutput.videoBrief.scenes.map((scene, idx) => (
                          <li key={idx}>
                            <strong>{`${scene.beat}: `}</strong>
                            {`Hình ảnh: ${scene.visual} | Lời bình: ${scene.voiceover}`}
                          </li>
                        ))}
                      </ul>
                      <div>
                        <strong>Thông điệp chính: </strong>
                        {oppOutput.videoBrief.keyMessage}
                      </div>
                      <div>
                        <strong>CTA: </strong>
                        {oppOutput.videoBrief.cta}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
      </div>
    </div>
  )
}
