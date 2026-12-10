import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CaseChecklistItem,
  CaseStatus,
  CrisisLevel,
  CrisisPackOutput,
  IncidentCase,
  MentionWithOverride,
  OpportunityBriefOutput,
  SocialCareChannel,
  SocialCareReplyOutput,
  SocialCareTag,
} from '../../types.ts'
import {
  deleteCase,
  fetchCases,
  fetchOverview,
  mutateCase,
  postAlertAction,
  runAiAction,
  saveLabelOverride,
  updateCase,
} from '../api.ts'
import type { ActionBranchId, ActionNavigationTarget, ClientContext } from '../types.ts'
import {
  CASE_STATUS_LABEL,
  CHANNEL_LABEL,
  copyToClipboard,
  CRISIS_BADGE,
  formatNumber,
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

const CHECKLIST_DEBOUNCE_MS = 400
const CHECKLIST_SAVED_BADGE_MS = 2000

type ChecklistSyncState = 'idle' | 'saving' | 'saved' | 'error'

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
  initialCases,
  initialMentions,
  initialError,
  onOpenCasesChange,
  onChanged,
}: ActionsTabProps): React.ReactElement {
  const [branch, setBranch] = useState<ActionBranchId>(
    navigationTarget?.branch ?? initialBranch ?? 'crisis',
  )
  const [cases, setCases] = useState<IncidentCase[]>(initialCases ?? [])
  const [mentions, setMentions] = useState<MentionWithOverride[]>(initialMentions ?? [])
  const [loading, setLoading] = useState<boolean>(
    initialCases === undefined && initialMentions === undefined && !initialError,
  )
  const [error, setError] = useState<string | null>(initialError ?? null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // Branch A state
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(
    navigationTarget?.caseId ?? initialCases?.[0]?.id ?? null,
  )
  const [newCaseTitle, setNewCaseTitle] = useState('')
  const [newCaseSeverity, setNewCaseSeverity] = useState<CrisisLevel>(2)
  const [newCaseSummary, setNewCaseSummary] = useState('')
  const [assigneeDraft, setAssigneeDraft] = useState('')
  const [crisisPack, setCrisisPack] = useState<CrisisPackOutput | null>(null)
  const [webhookPreview, setWebhookPreview] = useState<string | null>(null)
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
  const [scOutput, setScOutput] = useState<SocialCareReplyOutput | null>(null)

  // Branch C state
  const [selectedOppMentionId, setSelectedOppMentionId] = useState<string | null>(
    navigationTarget?.mentionId ?? null,
  )
  const [oppOutput, setOppOutput] = useState<OpportunityBriefOutput | null>(null)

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
        const openHigh = caseList.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
        onOpenCasesChange?.(openHigh)
        if (!selectedCaseId && caseList.length > 0) {
          setSelectedCaseId(caseList[0]!.id)
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : 'Không thể tải không gian xử lý sự vụ.')
      } finally {
        setLoading(false)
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

  useEffect(() => {
    setConfirmDeleteCaseId(null)
    if (!selectedCase) return
    setAssigneeDraft(selectedCase.assignee ?? '')
    const latestCrisisDraft = [...selectedCase.drafts]
      .reverse()
      .find((d) => d.kind === 'crisis_pack')
    if (latestCrisisDraft && latestCrisisDraft.kind === 'crisis_pack') {
      setCrisisPack(latestCrisisDraft.data)
    } else {
      setCrisisPack(null)
    }
  }, [selectedCase?.id, selectedCase?.assignee, selectedCase?.drafts])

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
    if (!newCaseTitle.trim()) {
      setNotice({ tone: 'error', text: 'Vui lòng nhập tiêu đề Hồ sơ sự vụ.' })
      return
    }
    setBusy('create-case')
    setNotice(null)
    try {
      const res = await mutateCase({
        action: 'create',
        title: newCaseTitle.trim(),
        severity: Math.max(1, newCaseSeverity || 1) as CrisisLevel,
        summary: newCaseSummary.trim() || newCaseTitle.trim(),
        mentionIds: [],
      })
      setNewCaseTitle('')
      setNewCaseSummary('')
      if (res.case?.id) setSelectedCaseId(res.case.id)
      setNotice({ tone: 'ok', text: 'Đã tạo Hồ sơ sự vụ mới.' })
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
    setBusy('delete-case')
    setNotice(null)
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
      setConfirmDeleteCaseId(null)
      setWebhookPreview(null)
      setSelectedCaseId(remaining[0]?.id ?? null)
      const openHigh = remaining.filter((c) => c.status !== 'resolved' && c.severity >= 2).length
      onOpenCasesChange?.(openHigh)
      notifyOpenCasesCount(openHigh)
      onChanged?.()
      setNotice({ tone: 'ok', text: `Đã xóa hồ sơ "${caseToDelete.title}".` })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Xóa Hồ sơ sự vụ thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleUpdateCaseField = async (patch: Partial<IncidentCase>) => {
    if (!selectedCase) return
    setBusy('update-case')
    setNotice(null)
    try {
      const res = await updateCase(selectedCase.id, patch)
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
      setNotice({ tone: 'ok', text: 'Đã cập nhật Hồ sơ sự vụ.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cập nhật Hồ sơ sự vụ thất bại.',
      })
    } finally {
      setBusy(null)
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
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Lưu checklist thất bại. Đã hoàn tác thay đổi.',
      })
    }
  }, [])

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

  const handleGenerateCrisisPack = async () => {
    if (!selectedCase) return
    setBusy('crisis-pack')
    setNotice(null)
    try {
      const res = await runAiAction({
        action: 'crisis_pack',
        caseId: selectedCase.id,
        clusterId: selectedCase.clusterId,
        mentionIds: selectedCase.mentionIds.length > 0 ? selectedCase.mentionIds : undefined,
        saveToCase: true,
        customContext: `${selectedCase.title}\n${selectedCase.summary}`,
      })
      if (res.crisisPack) {
        setCrisisPack(res.crisisPack)
      }
      setNotice({
        tone: 'ok',
        text: 'Đã sinh Bộ Holding Statement & Q&A 5 phần và lưu vào Hồ sơ sự vụ.',
      })
      await loadAll()
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể sinh bộ phản ứng khủng hoảng.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleWebhookAlert = async (dryRun: boolean) => {
    if (!selectedCase) return
    setBusy(dryRun ? 'webhook-preview' : 'webhook-send')
    setNotice(null)
    try {
      const res = await postAlertAction({
        action: 'send_webhook',
        caseId: selectedCase.id,
        clusterId: selectedCase.clusterId ?? selectedCase.id,
        level: selectedCase.severity,
        title: selectedCase.title,
        summary: crisisPack?.incidentSummary ?? selectedCase.summary,
        dryRun,
      })
      if (dryRun) {
        setWebhookPreview(
          res.preview ??
            `[${CRISIS_BADGE[selectedCase.severity].label}] ${selectedCase.title}\n${selectedCase.summary}`,
        )
        setNotice({ tone: 'info', text: 'Đã tạo bản xem trước cảnh báo Webhook (chưa gửi thật).' })
      } else {
        setWebhookPreview(null)
        setNotice({
          tone: 'ok',
          text: res.message ?? 'Đã gửi cảnh báo khủng hoảng ra Webhook thành công.',
        })
      }
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Thao tác cảnh báo Webhook thất bại.',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleGenerateSocialReply = async () => {
    if (!selectedScMention) return
    setBusy('social-reply')
    setNotice(null)
    try {
      const res = await runAiAction({
        action: 'social_care_reply',
        mentionIds: [selectedScMention.id],
        channel: scChannel,
      })
      if (res.socialCareReply) {
        setScOutput(res.socialCareReply)
      }
      setNotice({ tone: 'ok', text: 'Đã phân loại nguồn và sinh 3 phương án phản hồi MXH.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể sinh câu trả lời Social Care.',
      })
    } finally {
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
    setBusy('opportunity-brief')
    setNotice(null)
    try {
      const res = await runAiAction({
        action: 'opportunity_brief',
        clusterId: selectedOppMention.eventClusterId ?? undefined,
        mentionIds: [selectedOppMention.id],
      })
      if (res.opportunityBrief) {
        setOppOutput(res.opportunityBrief)
      }
      setNotice({ tone: 'ok', text: 'Đã sinh gói Cơ hội PR & Brief Video ngắn.' })
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Không thể sinh gói cơ hội truyền thông.',
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div className="gaip-sl-topbar">
        <div className="gaip-sl-subtabs" role="tablist" aria-label="3 nhánh xử lý bài MXH">
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'crisis'}
            onClick={() => setBranch('crisis')}
          >
            {`Nhánh A · Hồ sơ Khủng hoảng (${formatNumber(cases.length)})`}
          </button>
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'social_care'}
            onClick={() => setBranch('social_care')}
          >
            {`Nhánh B · Social Care MXH (${formatNumber(socialCareMentions.length)})`}
          </button>
          <button
            type="button"
            role="tab"
            className="gaip-sl-subtab"
            data-active={branch === 'opportunity'}
            onClick={() => setBranch('opportunity')}
          >
            {`Nhánh C · Cơ hội PR & Video (${formatNumber(opportunityMentions.length)})`}
          </button>
        </div>

        <button
          type="button"
          className="gaip-sl-btn gaip-sl-btn-sm"
          disabled={loading}
          onClick={() => {
            void loadAll()
          }}
        >
          Làm mới
        </button>
      </div>

      {notice ? (
        <div className="gaip-sl-notice" data-tone={notice.tone}>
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

      {branch === 'crisis' ? (
        <div className="gaip-sl-two-col">
          <div className="gaip-sl-card">
            <strong>Danh sách Hồ sơ sự vụ</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                type="text"
                className="gaip-sl-input"
                placeholder="Tiêu đề Hồ sơ sự vụ mới..."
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
                  className="gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm"
                  disabled={busy !== null}
                  onClick={() => {
                    void handleCreateCase()
                  }}
                >
                  + Tạo hồ sơ
                </button>
              </div>
              <input
                type="text"
                className="gaip-sl-input"
                placeholder="Tóm tắt ngắn (tùy chọn)..."
                value={newCaseSummary}
                onChange={(e) => setNewCaseSummary(e.target.value)}
              />
            </div>

            {cases.length === 0 ? (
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
                        <span className="gaip-sl-badge" style={{ borderColor: 'var(--sl-border)' }}>
                          {CASE_STATUS_LABEL[c.status]}
                        </span>
                      </div>
                      <strong>{safeText(c.title)}</strong>
                      <div style={{ fontSize: 11.5, opacity: 0.72 }}>
                        {`${formatNumber(c.mentionIds.length)} bài liên kết · Checklist ${doneCount}/${c.checklist.length}`}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="gaip-sl-card">
            {!selectedCase ? (
              <div className="gaip-sl-empty">
                Chọn một Hồ sơ sự vụ bên trái hoặc tạo mới từ tab Tổng quan để bắt đầu xử lý.
              </div>
            ) : (
              <>
                <div className="gaip-sl-topbar">
                  <div>
                    <strong style={{ fontSize: 16 }}>{safeText(selectedCase.title)}</strong>
                    <div style={{ fontSize: 12, opacity: 0.78 }}>{safeText(selectedCase.summary)}</div>
                  </div>
                  <div className="gaip-sl-actions-row">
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
                      disabled={busy !== null}
                      onClick={() =>
                        setConfirmDeleteCaseId((prev) =>
                          prev === selectedCase.id ? null : selectedCase.id,
                        )
                      }
                    >
                      Xóa hồ sơ
                    </button>
                  </div>
                </div>

                {confirmDeleteCaseId === selectedCase.id ? (
                  <div className="gaip-sl-notice" data-tone="error" role="alert">
                    <span>
                      {`Xác nhận xóa vĩnh viễn hồ sơ "${safeText(selectedCase.title)}"? Thao tác này không thể hoàn tác.`}
                    </span>
                    <div className="gaip-sl-actions-row">
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                        disabled={busy !== null}
                        onClick={() => {
                          void handleDeleteCase(selectedCase)
                        }}
                      >
                        {busy === 'delete-case' ? 'Đang xóa...' : 'Xác nhận xóa'}
                      </button>
                      <button
                        type="button"
                        className="gaip-sl-btn gaip-sl-btn-sm"
                        disabled={busy !== null}
                        onClick={() => setConfirmDeleteCaseId(null)}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : null}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="Vòng đời sự vụ"
                    className="gaip-sl-select"
                    value={selectedCase.status}
                    onChange={(e) => {
                      void handleUpdateCaseField({ status: e.target.value as CaseStatus })
                    }}
                  >
                    {CASE_STATUS_ORDER.map((st) => (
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
                    onChange={(e) => setAssigneeDraft(e.target.value)}
                    style={{ minWidth: 200 }}
                  />
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleUpdateCaseField({ assignee: assigneeDraft.trim() || undefined })
                    }}
                  >
                    Lưu phụ trách
                  </button>
                </div>

                <div className="gaip-sl-actions-row">
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-primary"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleGenerateCrisisPack()
                    }}
                  >
                    {busy === 'crisis-pack'
                      ? 'Đang soạn Holding Statement & Q&A...'
                      : 'Soạn Holding Statement & Q&A'}
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleWebhookAlert(true)
                    }}
                  >
                    Xem trước Webhook
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm"
                    disabled={busy !== null}
                    onClick={() => {
                      void handleWebhookAlert(false)
                    }}
                  >
                    Gửi cảnh báo Webhook
                  </button>
                </div>

                {webhookPreview ? (
                  <div className="gaip-sl-draft-box">
                    <strong>Xem trước nội dung cảnh báo Webhook (Chạy thử)</strong>
                    <pre className="gaip-sl-pre">{webhookPreview}</pre>
                  </div>
                ) : null}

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
                        data-checklist-sync="saving"
                        style={{ fontSize: 11.5, opacity: 0.72 }}
                      >
                        Đang lưu...
                      </span>
                    ) : checklistSyncStatus[selectedCase.id] === 'saved' ? (
                      <span
                        data-checklist-sync="saved"
                        style={{ fontSize: 11.5, color: '#059669' }}
                      >
                        Đã lưu
                      </span>
                    ) : null}
                  </div>
                  {selectedCase.checklist.length === 0 ? (
                    <div style={{ fontSize: 12, opacity: 0.72, marginTop: 4 }}>
                      Chưa có hạng mục checklist. Nhấn &ldquo;Soạn Holding Statement &amp; Q&amp;A&rdquo; để AI khởi tạo checklist 0–24h.
                    </div>
                  ) : (
                    <div className="gaip-sl-list" style={{ marginTop: 6 }}>
                      {selectedCase.checklist.map((item) => (
                        <label
                          key={item.id}
                          style={{
                            display: 'flex',
                            gap: 8,
                            alignItems: 'flex-start',
                            fontSize: 12.5,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={() => {
                              handleToggleChecklist(item)
                            }}
                          />
                          <span style={{ textDecoration: item.done ? 'line-through' : 'none' }}>
                            <strong>{`[${safeText(item.window)} · ${safeText(item.department)}] `}</strong>
                            {safeText(item.action)}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {crisisPack ? (
                  <div className="gaip-sl-draft-box">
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
                      <div style={{ fontSize: 12, opacity: 0.8 }}>{crisisPack.severityJustification}</div>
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
                          <strong style={{ color: '#059669' }}>Nên nói</strong>
                          <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                            {crisisPack.spokespersonNotes.say.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <strong style={{ color: '#dc2626' }}>Tránh nói</strong>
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

            {socialCareMentions.length === 0 ? (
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
                        setScOutput(null)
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
                        <span style={{ opacity: 0.72 }}>
                          {`${safeText(m.publishedDate)} · ${safeText(m.publisher)}`}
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
            {!selectedScMention ? (
              <div className="gaip-sl-empty">Chọn một bài viết bên trái để phân loại nguồn và soạn 3 phương án phản hồi MXH.</div>
            ) : (
              <>
                <div className="gaip-sl-topbar">
                  <div>
                    <strong>{safeText(selectedScMention.title)}</strong>
                    <div style={{ fontSize: 12, opacity: 0.78 }}>
                      {`${safeText(selectedScMention.publisher)} · ${safeText(selectedScMention.publishedDate)}`}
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

                <div style={{ fontSize: 12.5, opacity: 0.88 }}>
                  {safeText(selectedScMention.summary || selectedScMention.content)}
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
                    {busy === 'social-reply'
                      ? 'Đang phân loại & soạn 3 Reply...'
                      : 'Phân loại & Soạn 3 Reply MXH'}
                  </button>

                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-sm"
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
                    className="gaip-sl-btn gaip-sl-btn-sm"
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
                    className="gaip-sl-btn gaip-sl-btn-sm"
                    onClick={() =>
                      handleOpenChat(
                        `Hỗ trợ xử lý Social Care cho bài trên ${CHANNEL_LABEL[scChannel]}: "${selectedScMention.title}"\nNội dung: ${safeText(selectedScMention.summary || selectedScMention.content)}`,
                      )
                    }
                  >
                    Mở trong Chat
                  </button>
                </div>

                {scOutput ? (
                  <div className="gaip-sl-draft-box">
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
                    <div style={{ fontSize: 12, opacity: 0.85 }}>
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
              </>
            )}
          </div>
        </div>
      ) : null}

      {branch === 'opportunity' ? (
        <div className="gaip-sl-two-col">
          <div className="gaip-sl-card">
            <strong>Tin tích cực nổi bật (Phú Quốc &amp; APEC)</strong>
            {opportunityMentions.length === 0 ? (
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
                        setOppOutput(null)
                      }}
                    >
                      <div className="gaip-sl-meta-row">
                        <span
                          className="gaip-sl-badge"
                          style={{ background: pos.bg, color: pos.fg, borderColor: pos.border }}
                        >
                          {pos.label}
                        </span>
                        <span style={{ opacity: 0.72 }}>
                          {`${safeText(m.publishedDate)} · ${safeText(m.publisher)}`}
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
            {!selectedOppMention ? (
              <div className="gaip-sl-empty">Chọn một bài tích cực bên trái để sinh gói Cơ hội PR &amp; Brief Video ngắn.</div>
            ) : (
              <>
                <div className="gaip-sl-topbar">
                  <div>
                    <strong>{safeText(selectedOppMention.title)}</strong>
                    <div style={{ fontSize: 12, opacity: 0.78 }}>
                      {`${safeText(selectedOppMention.publisher)} · ${safeText(selectedOppMention.publishedDate)}`}
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: 12.5, opacity: 0.88 }}>
                  {safeText(selectedOppMention.summary || selectedOppMention.content)}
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
                    {busy === 'opportunity-brief'
                      ? 'Đang sinh gói Cơ hội PR & Brief Video...'
                      : 'Sinh gói Cơ hội PR & Brief Video'}
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-sm"
                    onClick={() =>
                      handleOpenChat(
                        `Khai thác tin tích cực sau thành bài truyền thông & kịch bản video cho Phú Quốc / APEC: "${selectedOppMention.title}"\nTóm tắt: ${safeText(selectedOppMention.summary || selectedOppMention.content)}`,
                      )
                    }
                  >
                    Mở trong Chat
                  </button>
                </div>

                {oppOutput ? (
                  <div className="gaip-sl-draft-box">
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
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
