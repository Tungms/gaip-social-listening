import { createFlow } from '../case-flow.ts'
import { formatIsoDatesInText } from '../format-date.ts'
import { updateCaseAtomically } from '../storage/case-update.ts'
import { randomUUID } from 'node:crypto'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { toVietnamIso } from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import type {
  CaseChecklistItem,
  CaseStatus,
  CrisisLevel,
  IncidentCase,
  MentionRecord,
} from '../types.ts'

const STATUS_LABELS: Record<CaseStatus, string> = {
  new: 'Mới tiếp nhận',
  verifying: 'Đang xác minh',
  pending_approval: 'Chờ phê duyệt',
  mitigating: 'Đang xử lý',
  resolved: 'Đã đóng',
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const trimmed = raw.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function resolveMentionsForCase(
  runtime: ListeningRuntime,
  clusterId: string | undefined,
  mentionIds: readonly string[] | undefined,
): MentionRecord[] {
  const byId = new Map<string, MentionRecord>()
  const ids = mentionIds ? dedupeStrings(mentionIds) : []
  if (ids.length > 0) {
    for (const m of runtime.repo.getByIds(ids)) {
      byId.set(m.id, m)
    }
  }
  if (clusterId) {
    const queried = runtime.repo.query({ limit: 500 })
    for (const m of queried.items) {
      if (m.eventClusterId === clusterId) {
        byId.set(m.id, m)
      }
    }
  }
  return [...byId.values()]
}

function highestCrisisLevel(mentions: readonly MentionRecord[]): CrisisLevel {
  let max: CrisisLevel = 0
  for (const m of mentions) {
    if (m.crisisLevel > max) {
      max = m.crisisLevel
    }
  }
  return max
}

function summarizeCase(record: IncidentCase) {
  const checklistDone = record.checklist.filter((item) => item.done).length
  return {
    id: record.id,
    title: record.title,
    clusterId: record.clusterId ?? null,
    status: record.status,
    severity: record.severity,
    assignee: record.assignee ?? null,
    summary: record.summary,
    notes: record.notes ?? null,
    mentionCount: record.mentionIds.length,
    checklistTotal: record.checklist.length,
    checklistDone,
    draftCount: record.drafts.length,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function createManageCaseTool(runtime: ListeningRuntime): ToolDefinition {
  return defineTool({
    name: 'listening_manage_case',
    description:
      'Quản trị Hồ sơ sự vụ truyền thông theo cụm bài viết: liệt kê, tạo mới từ clusterId/mentionIds (kế thừa mức nghiêm trọng cao nhất), cập nhật vòng đời (new/verifying/mitigating/resolved), người phụ trách, ghi chú, đánh dấu checklist hoặc xóa hồ sơ.',
    environment: 'independent',
    parameters: {
      action: {
        type: 'string',
        enum: ['list', 'create', 'update', 'toggle_checklist', 'delete'],
        required: true,
        description:
          'Thao tác cần thực hiện: list (xem danh sách), create (tạo mới), update (cập nhật trạng thái/thông tin), toggle_checklist (đánh dấu hạng mục checklist), delete (xóa hồ sơ).',
      },
      caseId: {
        type: 'string',
        description: 'Mã Hồ sơ sự vụ (bắt buộc với action = update, toggle_checklist, delete).',
      },
      title: {
        type: 'string',
        description: 'Tiêu đề Hồ sơ sự vụ (khi create hoặc update).',
      },
      clusterId: {
        type: 'string',
        description: 'Mã cụm sự kiện để gom các bài viết liên quan khi tạo Hồ sơ sự vụ.',
      },
      mentionIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Danh sách ID bài viết nguồn gắn với Hồ sơ sự vụ.',
      },
      status: {
        type: 'string',
        enum: ['new', 'verifying', 'mitigating', 'resolved'],
        description: 'Trạng thái vòng đời của Hồ sơ sự vụ (dùng để lọc khi list hoặc cập nhật khi update).',
      },
      minSeverity: {
        type: 'integer',
        enum: [0, 1, 2, 3],
        description: 'Lọc mức độ nghiêm trọng tối thiểu khi action = list.',
      },
      severity: {
        type: 'integer',
        enum: [0, 1, 2, 3],
        description: 'Mức độ nghiêm trọng (0–3). Khi create, hệ thống tự kế thừa mức cao nhất từ cụm bài nếu không truyền hoặc thấp hơn.',
      },
      assignee: {
        type: 'string',
        description: 'Người hoặc bộ phận phụ trách xử lý sự vụ.',
      },
      summary: {
        type: 'string',
        description: 'Tóm tắt diễn biến sự vụ.',
      },
      notes: {
        type: 'string',
        description: 'Ghi chú tiến độ xử lý nội bộ.',
      },
      checklist: {
        type: 'array',
        description: 'Danh sách hạng mục checklist công việc theo phòng ban (khi create hoặc update).',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string' },
            window: { type: 'string', required: true },
            department: { type: 'string', required: true },
            action: { type: 'string', required: true },
            done: { type: 'boolean' },
          },
        },
      },
      checklistItemId: {
        type: 'string',
        description: 'Mã hạng mục checklist cần đánh dấu khi action = toggle_checklist.',
      },
      done: {
        type: 'boolean',
        description: 'Trạng thái hoàn thành mới khi action = toggle_checklist (mặc định đảo trạng thái hiện tại).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', required: true },
          caseId: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
          deleted: { type: 'boolean', required: true },
          cases: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                title: { type: 'string', required: true },
                clusterId: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
                status: {
                  type: 'string',
                  enum: ['new', 'verifying', 'pending_approval', 'mitigating', 'resolved'],
                  required: true,
                },
                severity: { type: 'integer', enum: [0, 1, 2, 3], required: true },
                assignee: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
                summary: { type: 'string', required: true },
                notes: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
                mentionCount: { type: 'integer', required: true },
                checklistTotal: { type: 'integer', required: true },
                checklistDone: { type: 'integer', required: true },
                draftCount: { type: 'integer', required: true },
                createdAt: { type: 'string', required: true },
                updatedAt: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render(_args, value) {
        const header =
          value.action === 'create'
            ? `Đã tạo Hồ sơ sự vụ ${value.caseId ?? ''}.`
            : value.action === 'update'
              ? `Đã cập nhật Hồ sơ sự vụ ${value.caseId ?? ''}.`
              : value.action === 'toggle_checklist'
                ? `Đã cập nhật trạng thái checklist cho Hồ sơ sự vụ ${value.caseId ?? ''}.`
                : value.action === 'delete'
                  ? value.deleted
                    ? `Đã xóa Hồ sơ sự vụ ${value.caseId ?? ''}.`
                    : `Không tìm thấy Hồ sơ sự vụ ${value.caseId ?? ''} để xóa.`
                  : `Danh sách Hồ sơ sự vụ hiện có (${value.cases.length} hồ sơ):`

        const lines = [header]
        for (const item of value.cases) {
          const statusLabel = STATUS_LABELS[item.status] ?? item.status
          const checklistText =
            item.checklistTotal > 0
              ? `Checklist: ${item.checklistDone}/${item.checklistTotal}`
              : 'Checklist: 0'
          lines.push(
            `- [${item.id}] Cấp ${item.severity} | ${statusLabel} | ${item.title} (${item.mentionCount} bài nguồn, ${checklistText}, ${item.draftCount} bản nháp${item.assignee ? `, Phụ trách: ${item.assignee}` : ''})`,
          )
        }
        return [{ type: 'text', text: formatIsoDatesInText(lines.join('\n')) }]
      },
      presentationMeta(_args, value) {
        const openCount = value.cases.filter((c) => c.status !== 'resolved').length
        return {
          kind: 'manage_case',
          action: value.action,
          caseId: value.caseId,
          count: value.cases.length,
          openCount,
        }
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()

      const workflow = runtime.workflow
      if (!workflow) {
        throw new Error(
          'Kho trạng thái Hồ sơ sự vụ (workflow) chưa được khởi tạo. Vui lòng kiểm tra cấu hình lưu trữ của plugin.',
        )
      }

      const nowIso = toVietnamIso(new Date()).iso
      let targetCaseId: string | null = null
      let deleted = false

      if (args.action === 'create') {
        const clusterId = args.clusterId?.trim() || undefined
        const explicitMentionIds = args.mentionIds ? dedupeStrings(args.mentionIds) : []
        const resolvedMentions = resolveMentionsForCase(runtime, clusterId, explicitMentionIds)
        const combinedMentionIds = dedupeStrings(resolvedMentions.map((m) => m.id))

        const title =
          args.title?.trim() ||
          resolvedMentions[0]?.title ||
          (clusterId ? `Hồ sơ sự vụ ${clusterId}` : '')

        if (resolvedMentions.length === 0) {
          throw new Error(
            'Hồ sơ sự vụ phải được tạo từ bài đã lưu: truyền mentionIds hoặc clusterId có bài trong kho.',
          )
        }
        if (!title) {
          throw new Error('Cần truyền tiêu đề (title) hoặc bài nguồn có tiêu đề khi tạo Hồ sơ sự vụ.')
        }

        const inheritedSeverity = highestCrisisLevel(resolvedMentions)
        const requestedSeverity = (args.severity ?? 1) as CrisisLevel
        const severity = Math.max(
          1,
          inheritedSeverity > requestedSeverity ? inheritedSeverity : requestedSeverity,
        ) as 1 | 2 | 3

        const checklist: CaseChecklistItem[] = (args.checklist ?? []).map((item, idx) => ({
          id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
          window: item.window.trim(),
          department: item.department.trim(),
          action: item.action.trim(),
          done: item.done ?? false,
        }))

        const newCase: IncidentCase = {
          id: `case-${randomUUID().slice(0, 8)}`,
          title,
          ...(clusterId ? { clusterId } : {}),
          mentionIds: combinedMentionIds,
          status: 'new',
          severity,
          ...(args.assignee?.trim() ? { assignee: args.assignee.trim() } : {}),
          summary: args.summary?.trim() || resolvedMentions[0]?.summary || title,
          ...(args.notes?.trim() ? { notes: args.notes.trim() } : {}),
          checklist,
          drafts: [],
          alertIds: [],
          flow: createFlow('Khung Chat', combinedMentionIds.length, nowIso),
          createdAt: nowIso,
          updatedAt: nowIso,
        }

        exec.signal.throwIfAborted()
        await workflow.upsertCase(newCase)
        targetCaseId = newCase.id
      } else if (args.action === 'update') {
        const id = args.caseId?.trim()
        if (!id) {
          throw new Error('Cần truyền caseId khi action = update.')
        }
        exec.signal.throwIfAborted()
        const saved = await updateCaseAtomically(workflow, id, (existing) => {
          const updatedChecklist: CaseChecklistItem[] =
            args.checklist !== undefined
              ? args.checklist.map((item, idx) => ({
                  id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
                  window: item.window.trim(),
                  department: item.department.trim(),
                  action: item.action.trim(),
                  done: item.done ?? false,
                  updatedAt: nowIso,
                }))
              : existing.checklist
          const { assignee: _assignee, notes: _notes, ...base } = existing
          const assignee = args.assignee !== undefined ? args.assignee.trim() || undefined : existing.assignee
          const notes = args.notes !== undefined ? args.notes.trim() || undefined : existing.notes
          return {
            ...base,
            ...(assignee ? { assignee } : {}),
            ...(notes ? { notes } : {}),
            title: args.title?.trim() || existing.title,
            status: (args.status ?? existing.status) as CaseStatus,
            severity: (args.severity ?? existing.severity) as CrisisLevel,
            summary: args.summary !== undefined ? args.summary.trim() : existing.summary,
            mentionIds: args.mentionIds !== undefined ? dedupeStrings(args.mentionIds) : existing.mentionIds,
            checklist: updatedChecklist,
            updatedAt: nowIso,
          }
        })
        if (!saved) throw new Error(`Không tìm thấy Hồ sơ sự vụ: ${id}`)
        targetCaseId = saved.id
      } else if (args.action === 'toggle_checklist') {
        const id = args.caseId?.trim()
        const itemId = args.checklistItemId?.trim()
        if (!id) {
          throw new Error('Cần truyền caseId khi action = toggle_checklist.')
        }
        if (!itemId) {
          throw new Error('Cần truyền checklistItemId khi action = toggle_checklist.')
        }
        const existing = await workflow.getCase(id)
        if (!existing) {
          throw new Error(`Không tìm thấy Hồ sơ sự vụ: ${id}`)
        }

        let found = false
        const nextChecklist = existing.checklist.map((item) => {
          if (item.id !== itemId) return item
          found = true
          return {
            ...item,
            done: args.done !== undefined ? args.done : !item.done,
            updatedAt: nowIso,
          }
        })

        if (!found) {
          throw new Error(`Không tìm thấy hạng mục checklist "${itemId}" trong Hồ sơ sự vụ ${id}.`)
        }

        exec.signal.throwIfAborted()
        await workflow.upsertCase({
          ...existing,
          checklist: nextChecklist,
          updatedAt: nowIso,
        })
        targetCaseId = existing.id
      } else if (args.action === 'delete') {
        const id = args.caseId?.trim()
        if (!id) {
          throw new Error('Cần truyền caseId khi action = delete.')
        }
        exec.signal.throwIfAborted()
        deleted = await workflow.deleteCase(id)
        targetCaseId = id
      }

      exec.signal.throwIfAborted()
      const listed = await workflow.listCases(
        args.action === 'list'
          ? {
              ...(args.status ? { status: args.status as CaseStatus } : {}),
              ...(args.minSeverity !== undefined
                ? { minSeverity: args.minSeverity as CrisisLevel }
                : {}),
            }
          : undefined,
      )

      return {
        action: args.action,
        caseId: targetCaseId,
        deleted,
        cases: listed.map(summarizeCase),
      }
    },
  })
}
