import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CASE_STEPS,
  CASE_STEP_LABEL,
  RELEVANCE_LABEL,
  RESPONSE_OPTION_LABEL,
  adviseClose,
  countByDay,
  formatDay,
  formatVietnamDateTime,
  isOpened,
  nextAction,
  describeArticleCount,
  pendingSuggestions,
  resolveFlow,
  sortTimeline,
  stepIndex,
  suggestDecision,
} from '../../case-flow.ts'
import type {
  BrandRelevance,
  CaseArticleDto,
  CaseDetailResponse,
  CaseResponseOption,
  CaseStep,
  CaseTask,
  IncidentCase,
} from '../../types.ts'
import { SpinnerIcon } from '../components/Motion.tsx'
import { DraftSkeleton } from '../components/Skeletons.tsx'
import { CASE_STATUS_LABEL, CRISIS_BADGE, downloadTextFile, formatNumber, safeHttpUrl, safeText } from '../utils.ts'

export type FlowOpRequest = { op: string } & Record<string, unknown>

export interface CaseFlowPaneProps {
  caseItem: IncidentCase
  /** Step shown on first render; defaults to the case's current step. */
  initialStep?: CaseStep
  /** `null` while the case's articles are loading. */
  articles: CaseArticleDto[] | null
  articlesError?: string | null
  /** Keys of the actions running for this case (`flow:<op>`, `spread-radar`, ...). */
  busy: readonly string[]
  /** True while any non-checklist action of this case runs. */
  locked: boolean
  /** Runs a flow operation for `caseId`; resolves to the server answer, or undefined when it failed. */
  onFlowOp: (caseId: string, op: FlowOpRequest, successText?: string) => Promise<CaseDetailResponse | undefined>
  onRunRadar: () => void
  onCopy: (text: string, label: string) => void
  /** Existing case controls, kept inside the steps they belong to. */
  headerActions: React.ReactNode
  ownerRow: React.ReactNode
  radarPanel: React.ReactNode
  alertPanel: React.ReactNode
  draftPanel: React.ReactNode
  checklistPanel: React.ReactNode
}

const RELEVANCE_TONE: Record<BrandRelevance, string> = {
  direct: 'danger',
  indirect: 'warn',
  none: 'neutral',
}

function statusChip(item: IncidentCase): { label: string; tone: string } {
  const flow = resolveFlow(item)
  if (flow.closedAt) {
    return flow.closeReason === 'dismissed' ? { label: 'Đã bỏ qua', tone: 'neutral' } : { label: 'Đã đóng', tone: 'ok' }
  }
  if (flow.step === 'triage' && flow.triage?.decision === 'watch') return { label: 'Đang theo dõi', tone: 'info' }
  if (flow.step === 'triage') return { label: 'Chờ sàng lọc', tone: 'info' }
  return { label: CASE_STATUS_LABEL[item.status], tone: 'info' }
}

function todayVietnam(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
}

function Chip({ tone, children }: { tone: string; children: React.ReactNode }): React.ReactElement {
  return (
    <span className="gaip-sl-badge gaip-flow-chip" data-tone={tone}>
      {children}
    </span>
  )
}

export function CaseFlowPane(props: CaseFlowPaneProps): React.ReactElement {
  const { caseItem, articles, busy, locked, onFlowOp } = props
  const flow = useMemo(() => resolveFlow(caseItem), [caseItem])
  const [viewStep, setViewStep] = useState<CaseStep>(props.initialStep ?? flow.step)
  const flowKey = `${flow.step}|${flow.closedAt ?? ''}`
  const shownKey = useRef(flowKey)
  useEffect(() => {
    if (shownKey.current === flowKey) return
    shownKey.current = flowKey
    setViewStep(flow.step)
  }, [flowKey, flow.step])

  const nowIso = new Date().toISOString()
  const timeline = useMemo(() => sortTimeline(articles ?? []), [articles])
  const first = timeline[0]
  const latest = timeline[timeline.length - 1]
  const suggestions = useMemo(() => pendingSuggestions(caseItem, flow), [caseItem, flow])
  const advice = useMemo(() => adviseClose(flow, timeline, nowIso), [flow, timeline, nowIso])
  const withText = (articles ?? []).filter((a) => a.hasFullText).length
  const total = articles?.length ?? caseItem.mentionIds.length
  const severity = CRISIS_BADGE[caseItem.severity] ?? CRISIS_BADGE[0]
  const status = statusChip(caseItem)
  const isBusy = (op: string) => busy.includes(`flow:${op}`)
  const anyFlowBusy = busy.some((key) => key.startsWith('flow:'))
  const run = (op: FlowOpRequest, successText?: string) => onFlowOp(caseItem.id, op, successText)
  const closed = Boolean(flow.closedAt)
  const opened = isOpened(flow)

  // ----- step 1 -------------------------------------------------------------------------------
  const [dismissOpen, setDismissOpen] = useState(false)
  const [dismissReason, setDismissReason] = useState('')

  const triageView = (
    <>
      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Liên quan thương hiệu</h3>
        {flow.triage ? (
          <>
            <p>
              <Chip tone={RELEVANCE_TONE[flow.triage.relevance]}>{RELEVANCE_LABEL[flow.triage.relevance]}</Chip>
              <span className="gaip-sl-muted"> {`Đánh giá lúc ${formatVietnamDateTime(flow.triage.assessedAt)}`}</span>
            </p>
            <ul className="gaip-flow-list">
              {flow.triage.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            {flow.triage.unknowns.length > 0 ? (
              <>
                <strong className="gaip-flow-sub">Chưa rõ</strong>
                <ul className="gaip-flow-list">
                  {flow.triage.unknowns.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : (
          <p className="gaip-sl-muted">Chưa đánh giá. Hệ thống sẽ xét tiêu đề và nội dung các bài của hồ sơ.</p>
        )}
        {flow.triage?.decision ? (
          <p className="gaip-sl-muted gaip-flow-decided">
            {`Đã chọn: ${
              flow.triage.decision === 'open' ? 'Mở hồ sơ' : flow.triage.decision === 'watch' ? 'Chỉ theo dõi' : 'Bỏ qua'
            }${flow.triage.decidedBy ? ` · ${flow.triage.decidedBy}` : ''}${
              flow.triage.dismissReason ? ` · Lý do: ${flow.triage.dismissReason}` : ''
            }`}
          </p>
        ) : null}
        <div className="gaip-sl-actions-row">
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            disabled={locked || closed}
            onClick={() => void run({ op: 'assess_triage' }, 'Đã đánh giá mức độ liên quan thương hiệu.')}
          >
            {isBusy('assess_triage') ? <SpinnerIcon /> : null}
            {flow.triage ? 'Đánh giá lại' : 'Đánh giá liên quan'}
          </button>
        </div>
        {closed ? (
          <div className="gaip-sl-actions-row">
            <button
              type="button"
              className="gaip-sl-btn gaip-sl-btn-primary"
              disabled={locked}
              onClick={() => void run({ op: 'reopen' }, 'Đã mở lại hồ sơ.')}
            >
              Mở lại hồ sơ
            </button>
          </div>
        ) : (
          <>
            <div className="gaip-sl-actions-row">
              <button
                type="button"
                className="gaip-sl-btn gaip-sl-btn-primary"
                disabled={locked}
                onClick={() => void run({ op: 'decide_triage', decision: 'open' }, 'Đã mở hồ sơ để xử lý.')}
              >
                Mở hồ sơ
              </button>
              <button
                type="button"
                className="gaip-sl-btn"
                disabled={locked}
                onClick={() => void run({ op: 'decide_triage', decision: 'watch' }, 'Hồ sơ ở chế độ chỉ theo dõi.')}
              >
                Chỉ theo dõi
              </button>
              <button type="button" className="gaip-sl-btn" disabled={locked} onClick={() => setDismissOpen((v) => !v)}>
                Bỏ qua (ghi lý do)
              </button>
            </div>
            {dismissOpen ? (
              <div className="gaip-flow-form">
                <input
                  type="text"
                  className="gaip-sl-input"
                  aria-label="Lý do bỏ qua"
                  placeholder="Lý do bỏ qua hồ sơ (bắt buộc)"
                  value={dismissReason}
                  onChange={(e) => setDismissReason(e.target.value)}
                />
                <button
                  type="button"
                  className="gaip-sl-btn gaip-sl-btn-danger"
                  disabled={locked || dismissReason.trim().length < 3}
                  onClick={() =>
                    void run({ op: 'decide_triage', decision: 'dismiss', reason: dismissReason.trim() }, 'Đã bỏ qua hồ sơ.').then(
                      (res) => {
                        if (res) {
                          setDismissOpen(false)
                          setDismissReason('')
                        }
                      },
                    )
                  }
                >
                  Xác nhận bỏ qua
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </>
  )

  // ----- step 2 -------------------------------------------------------------------------------
  const [verifier, setVerifier] = useState(flow.issue?.verifier ?? '')
  const [textNote, setTextNote] = useState<string | null>(null)

  const loadTexts = async (): Promise<void> => {
    const res = await run({ op: 'load_texts' })
    if (!res?.textResults) return
    const ok = res.textResults.filter((r) => r.ok).length
    const failed = res.textResults.filter((r) => !r.ok)
    const reasons = new Map<string, number>()
    for (const f of failed) reasons.set(f.error ?? 'Không rõ nguyên nhân', (reasons.get(f.error ?? 'Không rõ nguyên nhân') ?? 0) + 1)
    const why = [...reasons].map(([reason, count]) => `${count} bài: ${reason}`).join(' · ')
    setTextNote(`Đã tải toàn văn ${ok}/${res.textResults.length} bài.${failed.length > 0 ? ` Không đọc được ${why}` : ''}`)
  }

  const generateIssue = async (): Promise<void> => {
    if (articles && withText < total) await loadTexts()
    await run({ op: 'generate_issue' }, 'Đã tạo tóm tắt. Hãy mở bài nguồn kiểm tra từng ý.')
  }

  const articleById = useMemo(() => new Map((articles ?? []).map((a) => [a.id, a])), [articles])
  const citeNumbers = useMemo(() => {
    const order: string[] = []
    for (const statement of flow.issue?.statements ?? []) {
      for (const source of statement.sources) if (!order.includes(source.mentionId)) order.push(source.mentionId)
    }
    return order
  }, [flow.issue])

  const issueView = (
    <>
      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Chuyện gì đang xảy ra</h3>
        {articles && total > 0 && withText < total ? (
          <div className="gaip-flow-note" role="note">
            {withText === 0
              ? `Hệ thống mới lưu tiêu đề và tên báo của ${total} bài, chưa có toàn văn. Tóm tắt chỉ dựa trên tiêu đề.`
              : `Đã có toàn văn ${withText}/${total} bài; ${total - withText} bài còn lại chỉ dựa trên tiêu đề.`}
          </div>
        ) : null}
        {textNote ? <p className="gaip-sl-muted gaip-flow-small">{textNote}</p> : null}
        <div className="gaip-sl-actions-row">
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary"
            disabled={locked || closed || articles === null}
            onClick={() => void generateIssue()}
          >
            {isBusy('generate_issue') || isBusy('load_texts') ? <SpinnerIcon /> : null}
            {isBusy('load_texts') ? 'Đang tải toàn văn...' : isBusy('generate_issue') ? 'Đang tạo tóm tắt...' : flow.issue ? 'Tạo lại tóm tắt' : 'Tạo tóm tắt'}
          </button>
          {articles && withText < total ? (
            <button type="button" className="gaip-sl-btn" disabled={locked || closed} onClick={() => void loadTexts()}>
              Tải toàn văn
            </button>
          ) : null}
        </div>
        {isBusy('generate_issue') ? <DraftSkeleton label="AI đang đọc các bài và tóm tắt có nguồn..." /> : null}
        {flow.issue ? (
          flow.issue.statements.length > 0 ? (
            <>
              <ol className="gaip-flow-statements">
                {flow.issue.statements.map((s) => (
                  <li key={s.id}>
                    <span>{s.text}</span>
                    {s.sources.map((src) => (
                      <sup key={src.mentionId} className="gaip-flow-cite">{`[${citeNumbers.indexOf(src.mentionId) + 1}]`}</sup>
                    ))}
                    <details className="gaip-flow-quote">
                      <summary>Xem đoạn trích</summary>
                      {s.sources.map((src) => (
                        <blockquote key={src.mentionId}>
                          {`“${src.quote}” — ${safeText(articleById.get(src.mentionId)?.publisher, 'bài đã xóa')}`}
                        </blockquote>
                      ))}
                    </details>
                  </li>
                ))}
              </ol>
              <ul className="gaip-flow-sources">
                {citeNumbers.map((id, i) => {
                  const a = articleById.get(id)
                  const url = a ? safeHttpUrl(a.url) : null
                  return (
                    <li key={id}>
                      {`[${i + 1}] `}
                      {a ? `${a.publisher} · ${formatVietnamDateTime(a.publishedAt)} · ` : 'Bài đã bị xóa khỏi kho · '}
                      {a && url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="gaip-sl-link">
                          Mở bài
                        </a>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
              <p className="gaip-sl-muted gaip-flow-small">
                {`Tạo lúc ${formatVietnamDateTime(flow.issue.generatedAt)} · ${
                  flow.issue.basis === 'full_text' ? 'đọc toàn văn' : flow.issue.basis === 'mixed' ? 'toàn văn một phần' : 'chỉ theo tiêu đề'
                }`}
              </p>
            </>
          ) : (
            <p className="gaip-flow-note">Không ý nào có bài nguồn xác thực, nên chưa có dữ kiện nào để hiển thị.</p>
          )
        ) : (
          <p className="gaip-sl-muted">Chưa có tóm tắt. Mỗi ý trong tóm tắt phải có bài nguồn kèm đoạn trích.</p>
        )}
        {flow.issue && flow.issue.unsupported.length > 0 ? (
          <div className="gaip-flow-note" role="note">
            <strong>Ý chưa có nguồn xác thực (không dùng như dữ kiện)</strong>
            <ul className="gaip-flow-list">
              {flow.issue.unsupported.map((u, i) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Điều chưa rõ</h3>
        {flow.issue && flow.issue.unknowns.length > 0 ? (
          <ul className="gaip-flow-list">
            {flow.issue.unknowns.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        ) : (
          <p className="gaip-sl-muted">{flow.issue ? 'Không có điều gì được ghi nhận là chưa rõ.' : 'Hiện ra sau khi tạo tóm tắt.'}</p>
        )}
        {flow.issue?.verifier ? (
          <p className="gaip-sl-muted gaip-flow-small">
            {`Đã giao ${flow.issue.verifier} xác minh${flow.issue.verifierRequestedAt ? ` lúc ${formatVietnamDateTime(flow.issue.verifierRequestedAt)}` : ''}.`}
          </p>
        ) : null}
        <div className="gaip-flow-form">
          <input
            type="text"
            className="gaip-sl-input"
            aria-label="Người xác minh"
            placeholder="Người xác minh"
            value={verifier}
            onChange={(e) => setVerifier(e.target.value)}
          />
          <button
            type="button"
            className="gaip-sl-btn"
            disabled={locked || closed || !flow.issue || verifier.trim().length === 0}
            onClick={() => void run({ op: 'assign_verifier', verifier: verifier.trim() }, 'Đã giao người xác minh và thêm việc vào bước 5.')}
          >
            Giao người xác minh
          </button>
        </div>
        <div className="gaip-sl-actions-row">
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary"
            disabled={locked || closed || !opened || !flow.issue || flow.issue.statements.length === 0 || Boolean(flow.issue.confirmedAt)}
            onClick={() => void run({ op: 'confirm_issue' }, 'Đã xác nhận tóm tắt.')}
          >
            {flow.issue?.confirmedAt ? 'Đã xác nhận' : 'Xác nhận tóm tắt'}
          </button>
        </div>
        {flow.issue?.confirmedAt ? (
          <p className="gaip-sl-muted gaip-flow-small">{`${flow.issue.confirmedBy ?? ''} xác nhận lúc ${formatVietnamDateTime(flow.issue.confirmedAt)}`}</p>
        ) : !opened && !closed ? (
          <p className="gaip-sl-muted gaip-flow-small">Cần bấm &ldquo;Mở hồ sơ&rdquo; ở bước 1 trước khi xác nhận.</p>
        ) : null}
      </div>
    </>
  )

  // ----- step 3 -------------------------------------------------------------------------------
  const [linkUrl, setLinkUrl] = useState('')
  const [linkNote, setLinkNote] = useState<string | null>(null)
  const days = useMemo(() => countByDay(timeline), [timeline])
  const maxDay = Math.max(1, ...days.map((d) => d.count))

  const addLink = async (): Promise<void> => {
    setLinkNote(null)
    const res = await run({ op: 'add_link', url: linkUrl.trim() })
    if (!res?.addedArticle) return
    setLinkUrl('')
    setLinkNote(
      res.addedArticle.alreadyInCase
        ? 'Bài này đã có trong hồ sơ.'
        : `Đã thêm: ${res.addedArticle.title}${res.addedArticle.hasFullText ? ' (đã lưu toàn văn)' : ''}.`,
    )
  }

  const pressView = (
    <>
      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Số bài theo ngày</h3>
        {articles === null ? (
          <DraftSkeleton label="Đang tải danh sách bài..." />
        ) : days.length === 0 ? (
          <p className="gaip-sl-muted">Hồ sơ chưa có bài nào.</p>
        ) : (
          <div
            className="gaip-flow-bars"
            role="img"
            aria-label={days.map((d) => `${formatDay(d.date).slice(0, 5)}: ${d.count} bài`).join(', ')}
          >
            {days.map((d) => (
              <div key={d.date} className="gaip-flow-bar">
                <span>{formatNumber(d.count)}</span>
                <i style={{ height: `${Math.max(4, Math.round((d.count / maxDay) * 64))}px` }} />
                <span>{formatDay(d.date).slice(0, 5)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Dòng thời gian bài báo</h3>
        {timeline.length > 0 ? (
          <div className="gaip-flow-table-wrap">
            <table className="gaip-flow-table">
              <thead>
                <tr>
                  <th>Giờ đăng</th>
                  <th>Báo</th>
                  <th>Tiêu đề</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((a, idx) => {
                  const url = safeHttpUrl(a.url)
                  return (
                    <tr key={a.id}>
                      <td className="gaip-flow-nowrap">{formatVietnamDateTime(a.publishedAt)}</td>
                      <td>
                        {safeText(a.publisher)}
                        {idx === 0 ? <Chip tone="info">đầu tiên</Chip> : null}
                      </td>
                      <td>
                        {url ? (
                          <a href={url} target="_blank" rel="noopener noreferrer" className="gaip-sl-link">
                            {safeText(a.title)}
                          </a>
                        ) : (
                          safeText(a.title)
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        <h4 className="gaip-flow-sub">Bài mới được gợi ý</h4>
        {suggestions.length === 0 ? (
          <p className="gaip-sl-muted">Chưa có bài gợi ý chờ duyệt. Bấm &ldquo;Quét độ lan truyền&rdquo; để tìm thêm bài.</p>
        ) : (
          <ul className="gaip-flow-suggest">
            {suggestions.map((m) => {
              const url = safeHttpUrl(m.url)
              return (
                <li key={m.id}>
                  <div>
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="gaip-sl-link">
                        {safeText(m.title)}
                      </a>
                    ) : (
                      safeText(m.title)
                    )}
                    <div className="gaip-sl-muted gaip-flow-small">{`${safeText(m.sourceName)} · ${formatDay(m.publishedDate)}`}</div>
                  </div>
                  <div className="gaip-sl-actions-row">
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm gaip-sl-btn-primary"
                      disabled={locked || closed}
                      onClick={() => void run({ op: 'review_suggestion', mentionId: m.id, accept: true }, 'Đã nhận bài vào hồ sơ.')}
                    >
                      Nhận
                    </button>
                    <button
                      type="button"
                      className="gaip-sl-btn gaip-sl-btn-sm"
                      disabled={locked || closed}
                      onClick={() => void run({ op: 'review_suggestion', mentionId: m.id, accept: false }, 'Đã loại bài gợi ý.')}
                    >
                      Loại
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <div className="gaip-sl-actions-row">
          <button type="button" className="gaip-sl-btn" disabled={locked} onClick={props.onRunRadar}>
            {busy.includes('spread-radar') ? <SpinnerIcon /> : null}
            {busy.includes('spread-radar') ? 'Đang quét độ lan truyền...' : 'Quét độ lan truyền'}
          </button>
        </div>

        <h4 className="gaip-flow-sub">Thêm bài bằng link</h4>
        <div className="gaip-flow-form">
          <input
            type="url"
            className="gaip-sl-input"
            aria-label="Link bài báo"
            placeholder="Dán link bài báo (https://...)"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
          />
          <button
            type="button"
            className="gaip-sl-btn"
            disabled={locked || closed || linkUrl.trim().length === 0}
            onClick={() => void addLink()}
          >
            {isBusy('add_link') ? <SpinnerIcon /> : null}
            Thêm bài
          </button>
        </div>
        {linkNote ? <p className="gaip-sl-muted gaip-flow-small">{linkNote}</p> : null}
      </div>
      {props.radarPanel}
    </>
  )

  // ----- step 4 -------------------------------------------------------------------------------
  const suggestion = useMemo(() => suggestDecision(flow, caseItem.severity), [flow, caseItem.severity])
  const [option, setOption] = useState<CaseResponseOption>(flow.decision?.option ?? suggestion.option)
  const [decisionNote, setDecisionNote] = useState(flow.decision?.note ?? '')
  useEffect(() => {
    if (flow.decision) setOption(flow.decision.option)
  }, [flow.decision])
  const optionReason: Record<CaseResponseOption, string> = {
    watch: 'Chưa phát ngôn; tiếp tục theo dõi bài mới.',
    prepare: 'Soạn sẵn phát ngôn phòng khi xác minh thấy có liên quan.',
    respond: 'AI soạn nháp từ bước 2 và 3; người phụ trách tự quyết định nội dung gửi đi.',
  }

  const decisionView = (
    <>
      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Chọn cách xử lý</h3>
        {(['watch', 'prepare', 'respond'] as const).map((value) => (
          <label key={value} className="gaip-flow-option" data-selected={option === value}>
            <input
              type="radio"
              name={`decision-${caseItem.id}`}
              checked={option === value}
              disabled={closed}
              onChange={() => setOption(value)}
            />
            <span>
              <strong>{RESPONSE_OPTION_LABEL[value]}</strong>
              {suggestion.option === value ? <Chip tone="ok">Gợi ý</Chip> : null}
              <span className="gaip-sl-muted gaip-flow-small gaip-flow-block">
                {suggestion.option === value ? suggestion.reason : optionReason[value]}
              </span>
            </span>
          </label>
        ))}
        <textarea
          className="gaip-sl-input gaip-flow-textarea"
          aria-label="Ghi chú quyết định"
          placeholder="Ghi chú (tùy chọn)"
          rows={2}
          value={decisionNote}
          onChange={(e) => setDecisionNote(e.target.value)}
        />
        <div className="gaip-sl-actions-row">
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary"
            disabled={locked || closed || !opened}
            onClick={() => void run({ op: 'decide_response', option, note: decisionNote.trim() || undefined }, 'Đã chốt quyết định.')}
          >
            {isBusy('decide_response') ? <SpinnerIcon /> : null}
            Chốt quyết định
          </button>
          {flow.decision && flow.decision.option !== 'watch' ? (
            <button
              type="button"
              className="gaip-sl-btn"
              disabled={locked || closed}
              onClick={() => void run({ op: 'draft_response' }, 'Đã soạn nháp từ tóm tắt và dòng thời gian báo chí.')}
            >
              {isBusy('draft_response') ? <SpinnerIcon /> : null}
              {isBusy('draft_response') ? 'AI đang soạn nháp...' : flow.decision.draftId ? 'Soạn lại nháp bằng AI' : 'AI soạn nháp từ bước 2 và 3'}
            </button>
          ) : null}
        </div>
        {!opened && !closed ? <p className="gaip-sl-muted gaip-flow-small">Cần mở hồ sơ ở bước 1 trước khi chốt quyết định.</p> : null}
        {flow.decision ? (
          <p className="gaip-sl-muted gaip-flow-small">
            {`Đã chốt: ${RESPONSE_OPTION_LABEL[flow.decision.option]} · ${flow.decision.decidedBy} · ${formatVietnamDateTime(flow.decision.decidedAt)}`}
          </p>
        ) : null}
        {flow.decision && flow.decision.option !== 'watch' && !flow.issue?.confirmedAt ? (
          <p className="gaip-flow-note">Tóm tắt ở bước 2 chưa được xác nhận; bản nháp dựa trên các ý có nguồn nhưng chưa được người xác nhận.</p>
        ) : null}
      </div>
      {props.draftPanel}
      {props.alertPanel}
    </>
  )

  // ----- step 5 -------------------------------------------------------------------------------
  const [taskTitle, setTaskTitle] = useState('')
  const [taskAssignee, setTaskAssignee] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [confirmClose, setConfirmClose] = useState(false)
  const today = todayVietnam()
  const logNewest = useMemo(() => [...flow.log].reverse(), [flow.log])

  const addTask = async (): Promise<void> => {
    const res = await run({ op: 'add_task', title: taskTitle.trim(), assignee: taskAssignee.trim() || undefined, due: taskDue || undefined }, 'Đã thêm việc.')
    if (res) {
      setTaskTitle('')
      setTaskAssignee('')
      setTaskDue('')
    }
  }

  const taskRow = (task: CaseTask): React.ReactElement => (
    <li key={task.id} className="gaip-flow-task" data-done={task.done}>
      <label className="gaip-flow-task-main">
        <input
          type="checkbox"
          checked={task.done}
          disabled={locked}
          onChange={() => void run({ op: 'set_task', taskId: task.id, done: !task.done })}
        />
        <span>
          <span className="gaip-flow-task-title">{task.title}</span>
          <span className="gaip-sl-muted gaip-flow-small gaip-flow-block">
            {`${task.assignee ?? 'Chưa giao người'}${task.due ? ` · hạn ${formatDay(task.due)}` : ''}`}
            {!task.done && task.due && task.due < today ? <Chip tone="danger">Quá hạn</Chip> : null}
          </span>
        </span>
      </label>
      <button
        type="button"
        className="gaip-sl-btn gaip-sl-btn-sm"
        disabled={locked}
        aria-label={`Xóa việc ${task.title}`}
        onClick={() => void run({ op: 'remove_task', taskId: task.id })}
      >
        Xóa
      </button>
    </li>
  )

  const closeView = (
    <>
      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Việc cần làm</h3>
        {flow.tasks.length === 0 ? (
          <p className="gaip-sl-muted">Chưa có việc nào.</p>
        ) : (
          <ul className="gaip-flow-tasks">{flow.tasks.map(taskRow)}</ul>
        )}
        <div className="gaip-flow-form gaip-flow-task-form">
          <input
            type="text"
            className="gaip-sl-input"
            aria-label="Việc cần làm"
            placeholder="Việc cần làm"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
          />
          <input
            type="text"
            className="gaip-sl-input"
            aria-label="Người phụ trách việc"
            placeholder="Người phụ trách"
            value={taskAssignee}
            onChange={(e) => setTaskAssignee(e.target.value)}
          />
          <input
            type="date"
            className="gaip-sl-input"
            aria-label="Hạn hoàn thành"
            value={taskDue}
            onChange={(e) => setTaskDue(e.target.value)}
          />
          <button type="button" className="gaip-sl-btn" disabled={locked || taskTitle.trim().length === 0} onClick={() => void addTask()}>
            Thêm việc
          </button>
        </div>
      </div>

      {props.checklistPanel}

      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Nhật ký xử lý</h3>
        <p className="gaip-sl-muted gaip-flow-small">Tự ghi ai quyết định gì, lúc nào, đã gửi cảnh báo nào.</p>
        {logNewest.length === 0 ? (
          <p className="gaip-sl-muted">Chưa có ghi nhận.</p>
        ) : (
          <ul className="gaip-flow-log">
            {logNewest.map((entry) => (
              <li key={entry.id}>
                <span className="gaip-flow-nowrap gaip-sl-muted">{formatVietnamDateTime(entry.at)}</span>
                <span>
                  <strong>{entry.actor}</strong>
                  {` · ${entry.text}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="gaip-sl-card gaip-flow-card">
        <h3 className="gaip-flow-h">Đóng hồ sơ</h3>
        {closed ? (
          <>
            <p>
              <Chip tone="ok">{flow.closeReason === 'dismissed' ? 'Đã bỏ qua' : 'Đã đóng'}</Chip>
              <span className="gaip-sl-muted"> {`${flow.closedBy ?? ''} · ${formatVietnamDateTime(flow.closedAt ?? '')}`}</span>
            </p>
            {flow.closeSummary ? (
              <>
                <pre className="gaip-sl-pre gaip-flow-summary">{flow.closeSummary}</pre>
                <div className="gaip-sl-actions-row">
                  <button type="button" className="gaip-sl-btn" onClick={() => props.onCopy(flow.closeSummary ?? '', 'bản tổng kết')}>
                    Sao chép tổng kết
                  </button>
                  <button
                    type="button"
                    className="gaip-sl-btn"
                    onClick={() => downloadTextFile(`tong-ket-${caseItem.id}.md`, flow.closeSummary ?? '', 'text/markdown;charset=utf-8')}
                  >
                    Tải tổng kết (.md)
                  </button>
                </div>
              </>
            ) : null}
            <div className="gaip-sl-actions-row">
              <button type="button" className="gaip-sl-btn" disabled={locked} onClick={() => void run({ op: 'reopen' }, 'Đã mở lại hồ sơ.')}>
                Mở lại hồ sơ
              </button>
            </div>
          </>
        ) : (
          <>
            <p className={advice.suggest ? 'gaip-flow-note' : 'gaip-sl-muted'}>
              {advice.suggest
                ? `Gợi ý đóng: ${advice.quietHours} giờ không có bài mới và không còn việc dở.`
                : `Gợi ý đóng khi 72 giờ không có bài mới và không còn việc dở.${
                    advice.quietHours !== null ? ` Hiện: ${advice.quietHours} giờ từ bài mới nhất, ${advice.openTasks} việc dở.` : ''
                  }`}
            </p>
            {confirmClose ? (
              <div className="gaip-flow-note" role="alert">
                {`Còn ${advice.openTasks} việc chưa xong. Đóng hồ sơ vẫn giữ các việc này trong tổng kết.`}
                <div className="gaip-sl-actions-row">
                  <button
                    type="button"
                    className="gaip-sl-btn gaip-sl-btn-danger"
                    disabled={locked}
                    onClick={() => void run({ op: 'close', acknowledgeOpenTasks: true }, 'Đã đóng hồ sơ và tạo bản tổng kết.').then(() => setConfirmClose(false))}
                  >
                    Vẫn đóng hồ sơ
                  </button>
                  <button type="button" className="gaip-sl-btn" onClick={() => setConfirmClose(false)}>
                    Hủy
                  </button>
                </div>
              </div>
            ) : (
              <div className="gaip-sl-actions-row">
                <button
                  type="button"
                  className="gaip-sl-btn gaip-sl-btn-primary"
                  disabled={locked || !opened}
                  onClick={() => (advice.openTasks > 0 ? setConfirmClose(true) : void run({ op: 'close' }, 'Đã đóng hồ sơ và tạo bản tổng kết.'))}
                >
                  {isBusy('close') ? <SpinnerIcon /> : null}
                  Đóng hồ sơ
                </button>
              </div>
            )}
            {!opened ? <p className="gaip-sl-muted gaip-flow-small">Hồ sơ chưa mở xử lý; dùng &ldquo;Bỏ qua&rdquo; ở bước 1 nếu không cần xử lý.</p> : null}
          </>
        )}
      </div>
    </>
  )

  const views: Record<CaseStep, React.ReactNode> = {
    triage: triageView,
    issue: issueView,
    press: pressView,
    decision: decisionView,
    close: closeView,
  }

  return (
    <div className="gaip-flow" data-busy={anyFlowBusy}>
      <div className="gaip-flow-head">
        <div className="gaip-sl-meta-row">
          <span
            className="gaip-sl-badge"
            style={{ background: severity.bg, color: severity.fg, borderColor: severity.border }}
          >
            {severity.label}
          </span>
          <Chip tone={status.tone}>{status.label}</Chip>
        </div>
        <div className="gaip-sl-topbar">
          <strong className="gaip-flow-title">{safeText(caseItem.title)}</strong>
          <div className="gaip-sl-actions-row">{props.headerActions}</div>
        </div>
        <div className="gaip-sl-muted gaip-flow-small">
          {first && latest
            ? `Bài đầu tiên ${formatVietnamDateTime(first.publishedAt)} (${safeText(first.publisher)}) · bài mới nhất ${formatVietnamDateTime(latest.publishedAt)} (${safeText(latest.publisher)}) · ${describeArticleCount(caseItem.mentionIds.length, total)}`
            : props.articlesError
              ? props.articlesError
              : articles === null
                ? 'Đang tải bài của hồ sơ...'
                : 'Hồ sơ chưa có bài nào.'}
        </div>
        {props.ownerRow}
      </div>

      <div className="gaip-flow-steps" role="tablist" aria-label="5 bước xử lý hồ sơ">
        {CASE_STEPS.map((step, idx) => (
          <button
            key={step}
            type="button"
            role="tab"
            className="gaip-flow-step"
            aria-selected={viewStep === step}
            data-reached={stepIndex(step) <= stepIndex(flow.step)}
            data-current={flow.step === step}
            onClick={() => setViewStep(step)}
          >
            <b>{`${idx + 1}. ${CASE_STEP_LABEL[step].title}`}</b>
            <span>{CASE_STEP_LABEL[step].question}</span>
          </button>
        ))}
      </div>

      <div className="gaip-flow-gridbox">
      <div className="gaip-flow-grid">
        <div className="gaip-flow-main" role="tabpanel">
          {views[viewStep]}
        </div>
        <aside className="gaip-flow-side">
          <div className="gaip-sl-card gaip-flow-card">
            <h3 className="gaip-flow-h">Việc tiếp theo</h3>
            <p>{nextAction(flow, { pendingSuggestions: suggestions.length, advice }, viewStep)}</p>
          </div>
          {articles && total > 0 && withText < total ? (
            <div className="gaip-sl-card gaip-flow-card">
              <h3 className="gaip-flow-h">Lưu ý dữ liệu</h3>
              <p className="gaip-sl-muted">
                {withText === 0
                  ? `Hệ thống mới lưu tiêu đề và tên báo của ${total} bài. Muốn có tóm tắt đáng tin phải đọc được toàn văn: bấm "Tải toàn văn" ở bước 2.`
                  : `Đã có toàn văn ${withText}/${total} bài. ${total - withText} bài còn lại chỉ có tiêu đề và tên báo.`}
              </p>
            </div>
          ) : null}
        </aside>
      </div>
      </div>
    </div>
  )
}
