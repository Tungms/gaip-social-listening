import { describe, expect, it } from 'vitest'
import {
  addTask,
  adviseClose,
  assignVerifier,
  closeCase,
  confirmIssue,
  CaseFlowError,
  countByDay,
  createFlow,
  decideResponse,
  decideTriage,
  describeArticleCount,
  nextAction,
  isOpened,
  recordIssue,
  reopenCase,
  resolveFlow,
  setTaskDone,
  sortTimeline,
  validateStatements,
  type FlowArticle,
} from '../src/case-flow.ts'
import { incidentCaseSchema } from '../src/types.ts'

const NOW = '2026-12-12T03:00:00.000Z'

function article(id: string, over: Partial<FlowArticle> = {}): FlowArticle {
  return {
    id,
    title: `Tiêu đề ${id}`,
    publisher: 'VnExpress',
    url: `https://vnexpress.net/${id}`,
    publishedAt: '2026-12-09T09:00:00+07:00',
    publishedDate: '2026-12-09',
    content: '',
    fullText: '',
    ...over,
  }
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(CaseFlowError)
    expect((err as CaseFlowError).code).toBe(code)
    return
  }
  throw new Error(`expected CaseFlowError ${code}`)
}

function openedFlow() {
  return decideTriage(createFlow('An', 2, NOW), { decision: 'open', actor: 'An', nowIso: NOW }).flow
}

describe('case flow transitions', () => {
  it('starts at screening and logs creation', () => {
    const flow = createFlow('An', 3, NOW)
    expect(flow.step).toBe('triage')
    expect(flow.log[0]?.text).toContain('3 bài')
    expect(isOpened(flow)).toBe(false)
  })

  it('opening moves to step 2 with status verifying', () => {
    const result = decideTriage(createFlow('An', 1, NOW), { decision: 'open', actor: 'An', nowIso: NOW })
    expect(result.flow.step).toBe('issue')
    expect(result.status).toBe('verifying')
    expect(isOpened(result.flow)).toBe(true)
  })

  it('watch-only keeps the case at screening without a status change', () => {
    const result = decideTriage(createFlow('An', 1, NOW), { decision: 'watch', actor: 'An', nowIso: NOW })
    expect(result.flow.step).toBe('triage')
    expect(result.status).toBeUndefined()
  })

  it('dismissing needs a reason and then closes the case', () => {
    const flow = createFlow('An', 1, NOW)
    expectCode(() => decideTriage(flow, { decision: 'dismiss', actor: 'An', nowIso: NOW }), 'REASON_REQUIRED')
    expectCode(() => decideTriage(flow, { decision: 'dismiss', reason: ' ', actor: 'An', nowIso: NOW }), 'REASON_REQUIRED')
    const result = decideTriage(flow, { decision: 'dismiss', reason: 'Không liên quan', actor: 'An', nowIso: NOW })
    expect(result.status).toBe('resolved')
    expect(result.flow.closedAt).toBe(NOW)
    expect(result.flow.triage?.dismissReason).toBe('Không liên quan')
  })

  it('refuses decisions before the case is opened', () => {
    const flow = createFlow('An', 1, NOW)
    expectCode(() => decideResponse(flow, 2, { option: 'respond', actor: 'An', nowIso: NOW }), 'NOT_OPENED')
    expectCode(() => closeCase(flow, { actor: 'An', nowIso: NOW, summary: 's' }), 'NOT_OPENED')
  })

  it('cannot confirm a summary that has no sourced statement', () => {
    expectCode(() => confirmIssue(openedFlow(), 'An', NOW), 'NO_STATEMENTS')
  })

  it('confirming a summary moves to step 3', () => {
    const issued = recordIssue(openedFlow(), {
      statements: [{ id: 'stmt-1', text: 'Ý 1', sources: [{ mentionId: 'm1', quote: 'trích dẫn dài' }] }],
      unsupported: [],
      unknowns: ['Chưa rõ nguyên nhân'],
      basis: 'titles',
      actor: 'An',
      nowIso: NOW,
    })
    const confirmed = confirmIssue(issued, 'An', NOW)
    expect(confirmed.step).toBe('press')
    expect(confirmed.issue?.confirmedBy).toBe('An')
  })

  it('a regenerated summary drops the earlier confirmation but keeps the verifier', () => {
    const input = {
      statements: [{ id: 'stmt-1', text: 'Ý', sources: [{ mentionId: 'm1', quote: 'trích dẫn dài' }] }],
      unsupported: [],
      unknowns: [],
      basis: 'titles' as const,
      actor: 'An',
      nowIso: NOW,
    }
    let flow = recordIssue(openedFlow(), input)
    flow = assignVerifier(flow, 'Bình', 'An', NOW)
    flow = confirmIssue(flow, 'An', NOW)
    flow = recordIssue(flow, input)
    expect(flow.issue?.confirmedAt).toBeUndefined()
    expect(flow.issue?.verifier).toBe('Bình')
    expectCode(() => assignVerifier(flow, '  ', 'An', NOW), 'REASON_REQUIRED')
  })

  it('records the decision, the suggestion it differs from, and moves to step 5', () => {
    const result = decideResponse(openedFlow(), 2, { option: 'watch', actor: 'An', nowIso: NOW })
    expect(result.flow.step).toBe('close')
    expect(result.flow.decision?.option).toBe('watch')
    expect(result.flow.decision?.decidedBy).toBe('An')
    expect(result.flow.log.at(-1)?.text).toContain('Quyết định')
  })

  it('closing refuses open tasks unless acknowledged, then reopening restores step 2', () => {
    let flow = addTask(openedFlow(), { title: 'Gọi báo', assignee: 'Bình', due: '2026-12-13', actor: 'An', nowIso: NOW })
    expectCode(() => closeCase(flow, { actor: 'An', nowIso: NOW, summary: 's' }), 'TASKS_OPEN')
    const closed = closeCase(flow, { actor: 'An', nowIso: NOW, summary: 'Tóm tắt', acknowledgeOpenTasks: true })
    expect(closed.status).toBe('resolved')
    expect(closed.flow.closeSummary).toBe('Tóm tắt')
    expectCode(() => closeCase(closed.flow, { actor: 'An', nowIso: NOW, summary: 's' }), 'ALREADY_CLOSED')
    const reopened = reopenCase(closed.flow, 'An', NOW)
    expect(reopened.flow.closedAt).toBeUndefined()
    expect(reopened.flow.step).toBe('issue')
    expect(reopened.status).toBe('verifying')
    flow = reopened.flow
    expectCode(() => reopenCase(flow, 'An', NOW), 'NOT_CLOSED')
  })

  it('rejects empty tasks and tracks completion in the log', () => {
    const flow = openedFlow()
    expectCode(() => addTask(flow, { title: '  ', actor: 'An', nowIso: NOW }), 'EMPTY_TITLE')
    const withTask = addTask(flow, { title: 'Soạn thông cáo', actor: 'An', nowIso: NOW })
    const done = setTaskDone(withTask, withTask.tasks[0]!.id, true, 'Bình', NOW)
    expect(done.tasks[0]?.done).toBe(true)
    expect(done.log.at(-1)?.actor).toBe('Bình')
  })

  it('suggests closing only after 72 hours of silence with no open task', () => {
    const flow = openedFlow()
    const old = [article('a', { publishedAt: '2026-12-08T09:00:00+07:00' })]
    const fresh = [article('b', { publishedAt: '2026-12-12T09:00:00+07:00' })]
    expect(adviseClose(flow, old, NOW).suggest).toBe(true)
    expect(adviseClose(flow, fresh, NOW).suggest).toBe(false)
    const busy = addTask(flow, { title: 'Việc', actor: 'An', nowIso: NOW })
    expect(adviseClose(busy, old, NOW).suggest).toBe(false)
    expect(adviseClose(createFlow('An', 1, NOW), old, NOW).suggest).toBe(false)
  })

  it('counts articles per day and sorts the timeline by publish time', () => {
    const list = [
      article('c', { publishedAt: '2026-12-10T10:00:00+07:00', publishedDate: '2026-12-10' }),
      article('a', { publishedAt: '2026-12-09T08:00:00+07:00' }),
      article('b', { publishedAt: '2026-12-09T09:00:00+07:00' }),
    ]
    expect(sortTimeline(list).map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(countByDay(list).map((d) => d.count)).toEqual([2, 1])
  })
})

describe('statement validation', () => {
  const articles = [
    article('m1', { title: 'Sự cố tại nhà ga', fullText: 'Hành khách phản ánh phải chờ hơn hai giờ tại nhà ga.' }),
    article('m2', { title: 'Hãng bay xin lỗi' }),
  ]

  it('keeps a statement whose quote is in the full text or title', () => {
    const result = validateStatements(
      [
        { text: 'Khách chờ lâu', sources: [{ n: 1, quote: 'phải chờ hơn hai giờ' }] },
        { text: 'Hãng xin lỗi', sources: [{ n: 2, quote: 'Hãng bay xin lỗi' }] },
      ],
      articles,
    )
    expect(result.statements).toHaveLength(2)
    expect(result.unsupported).toEqual([])
    expect(result.basis).toBe('mixed')
  })

  it('moves statements with invented quotes, missing articles or no sources to unsupported', () => {
    const result = validateStatements(
      [
        { text: 'Bịa trích dẫn', sources: [{ n: 1, quote: 'câu này không có trong bài' }] },
        { text: 'Bài không tồn tại', sources: [{ n: 9, quote: 'phải chờ hơn hai giờ' }] },
        { text: 'Không nguồn', sources: [] },
        { text: 'Trích quá ngắn', sources: [{ n: 1, quote: 'nhà ga' }] },
      ],
      articles,
    )
    expect(result.statements).toEqual([])
    expect(result.unsupported).toHaveLength(4)
  })

  it('does not accept a quote from a title as full-text evidence', () => {
    const result = validateStatements([{ text: 'Xin lỗi', sources: [{ n: 2, quote: 'Hãng bay xin lỗi' }] }], articles)
    expect(result.basis).toBe('titles')
  })
})

describe('old stored cases', () => {
  const base = {
    id: 'case-old',
    title: 'Hồ sơ cũ',
    summary: 'Tóm tắt',
    severity: 2,
    mentionIds: ['m1'],
    checklist: [],
    drafts: [],
    alertIds: [],
    createdAt: '2026-12-01T08:00:00+07:00',
    updatedAt: '2026-12-02T08:00:00+07:00',
  }

  it('parses a case that has no flow and the legacy pending_approval status', () => {
    const parsed = incidentCaseSchema.parse({ ...base, status: 'pending_approval' })
    expect(parsed.flow).toBeUndefined()
    expect(resolveFlow(parsed).step).toBe('issue')
  })

  it('maps legacy statuses to a flow step', () => {
    expect(resolveFlow(incidentCaseSchema.parse({ ...base, status: 'new' })).step).toBe('triage')
    expect(resolveFlow(incidentCaseSchema.parse({ ...base, status: 'mitigating' })).step).toBe('issue')
    const resolved = resolveFlow(incidentCaseSchema.parse({ ...base, status: 'resolved' }))
    expect(resolved.step).toBe('close')
    expect(resolved.closedAt).toBe(base.updatedAt)
  })
})

describe('article count in the case header', () => {
  it('matches the list count and names articles missing from the store', () => {
    expect(describeArticleCount(13, 13)).toBe('13 bài')
    expect(describeArticleCount(13, 12)).toBe('13 bài liên kết (1 bài không còn trong kho)')
    expect(describeArticleCount(0, 0)).toBe('0 bài')
  })
})

describe('next action follows the step being viewed', () => {
  const view = { pendingSuggestions: 10, advice: { openTasks: 0, suggest: false, quietHours: 0 } as never }

  it('shows decision guidance while viewing step 4 even if the case is still at step 3', () => {
    const flow = { ...createFlow('An', 2, NOW), step: 'press' as const }
    expect(nextAction(flow, view)).toContain('Duyệt 10 bài')
    expect(nextAction(flow, view, 'decision')).toContain('Chốt quyết định')
  })

  it('points to step 5 once a decision is locked', () => {
    const flow = { ...createFlow('An', 2, NOW), step: 'decision' as const, decision: { choice: 'watch' } as never }
    expect(nextAction(flow, view, 'decision')).toContain('Thực hiện & đóng')
  })
})
