// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionsTab } from '../src/client/tabs/ActionsTab.tsx'
import type { CrisisPackOutput, IncidentCase } from '../src/types.ts'

// Every request goes to a stubbed fetch, so no webhook can leave this process.

const PREVIEW_BUTTON = 'Xem trước Webhook'
const SEND_BUTTON = 'Gửi cảnh báo Webhook'
const PACK_BUTTON = 'AI soạn nháp từ bước 2 và 3'
const SCAN_BUTTON = 'Quét độ lan truyền'
const SAVE_OWNER_BUTTON = 'Lưu phụ trách'
const CHECKLIST_BUTTON = 'Soạn tin nhanh 30s'

interface Pending {
  url: string
  body: Record<string, unknown>
  respond: (data: unknown) => Promise<void>
  fail: (message: string) => Promise<void>
}

let pending: Pending[] = []
let container: HTMLDivElement
let root: Root

function makeCase(id: string, name: string): IncidentCase {
  return {
    id,
    title: `Sự vụ ${name}`,
    mentionIds: [],
    status: 'mitigating',
    severity: 2,
    summary: `Tóm tắt ${name}`,
    checklist: [
      { id: 'chk-1', window: '0-2h', department: 'Ban lãnh đạo', action: 'Báo cáo', done: false },
    ],
    drafts: [],
    alertIds: [],
    flow: {
      step: 'decision',
      rejectedMentionIds: [],
      tasks: [],
      log: [],
      decision: {
        option: 'respond',
        suggested: 'respond',
        suggestedReason: 'Thử nghiệm',
        decidedAt: '2026-12-10T09:00:00+07:00',
        decidedBy: 'Người dùng',
      },
    },
    createdAt: '2026-12-10T08:00:00+07:00',
    updatedAt: '2026-12-10T08:00:00+07:00',
  }
}

/** Case as the server returns it after drafting: the draft is stored on the case. */
function withPack(item: IncidentCase, name: string): IncidentCase {
  return {
    ...item,
    drafts: [{ id: `draft-${name}`, kind: 'crisis_pack', createdAt: '2026-12-10T10:00:00+07:00', data: makePack(name) }],
  }
}

async function openStep(title: string): Promise<void> {
  const tab = [...container.querySelectorAll('[role="tab"].gaip-flow-step')].find((el) =>
    el.textContent?.includes(title),
  )
  if (!tab) throw new Error(`No step "${title}"`)
  await click(tab)
}

const CASES = [makeCase('case-a', 'Alpha'), makeCase('case-b', 'Bravo')]

function makePack(name: string): CrisisPackOutput {
  return {
    incidentSummary: `Bản chất ${name}`,
    severityJustification: 'Lý do',
    holdingStatement: `Thông cáo ${name}`,
    qna: [],
    checklist: [],
    spokespersonNotes: { say: [], avoid: [] },
  }
}

beforeEach(async () => {
  pending = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    return new Promise<Response>((resolve) => {
      const reply = async (payload: unknown, status: number) => {
        await act(async () => {
          resolve(Response.json(payload, { status }))
          await new Promise((r) => setTimeout(r, 0))
        })
      }
      pending.push({
        url,
        body: init?.body ? JSON.parse(String(init.body)) : {},
        respond: (data) => reply({ ok: true, data }, 200),
        fail: (message) => reply({ ok: false, error: { code: 'X', message } }, 500),
      })
    })
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(ActionsTab, { initialCases: CASES, initialMentions: [] }))
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent === label)
  if (!found) throw new Error(`No button "${label}"`)
  return found
}

async function click(el: Element): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

async function selectCase(name: string): Promise<void> {
  const item = [...container.querySelectorAll('.gaip-sl-list > .gaip-sl-item')].find(
    (el) => el.querySelector(':scope > strong')?.textContent === `Sự vụ ${name}`,
  )
  if (!item) throw new Error(`No case "${name}"`)
  await click(item)
}

const text = () => container.textContent ?? ''

function lastRequest(): Pending {
  const request = pending.at(-1)
  if (!request) throw new Error('No request')
  return request
}

async function typeOwner(value: string): Promise<void> {
  const input = ownerInput()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function ownerInput(): HTMLInputElement {
  return container.querySelector<HTMLInputElement>('input[placeholder^="Người phụ trách"]')!
}

describe('webhook preview and send', () => {
  it('does not keep a preview on screen under another case', async () => {
    await click(button(PREVIEW_BUTTON))
    await lastRequest().respond({ preview: 'PREVIEW-ALPHA' })
    expect(text()).toContain('PREVIEW-ALPHA')

    await selectCase('Bravo')
    expect(text()).not.toContain('PREVIEW-ALPHA')
    expect(text()).not.toContain('bản xem trước')

    await selectCase('Alpha')
    expect(text()).toContain('PREVIEW-ALPHA')
  })

  it('does not show a slow preview, or its busy state, under the case selected meanwhile', async () => {
    await click(button(PREVIEW_BUTTON))
    const slow = lastRequest()

    await selectCase('Bravo')
    expect(text()).not.toContain('Đang tạo bản xem trước')
    expect(button(SEND_BUTTON).disabled).toBe(false)

    await slow.respond({ preview: 'PREVIEW-ALPHA' })
    expect(text()).not.toContain('PREVIEW-ALPHA')
    expect(text()).not.toContain('bản xem trước')

    await selectCase('Alpha')
    expect(text()).toContain('PREVIEW-ALPHA')
  })

  it('shows a send failure and a send result only under the case that was sent', async () => {
    await click(button(SEND_BUTTON))
    const failing = lastRequest()
    await selectCase('Bravo')
    await failing.fail('LỖI-GỬI-ALPHA')
    expect(text()).not.toContain('LỖI-GỬI-ALPHA')

    await selectCase('Alpha')
    expect(text()).toContain('LỖI-GỬI-ALPHA')

    await click(button(SEND_BUTTON))
    await lastRequest().respond({ message: 'ĐÃ-GỬI-ALPHA' })
    await selectCase('Bravo')
    expect(text()).not.toContain('ĐÃ-GỬI-ALPHA')
  })

  it('sends the selected case, never the holding statement drafted late for another one', async () => {
    await click(button(PACK_BUTTON))
    const slow = lastRequest()
    await selectCase('Bravo')
    await slow.respond({ case: withPack(CASES[0]!, 'Alpha'), articles: [] })

    expect(text()).not.toContain('Thông cáo Alpha')

    await click(button(SEND_BUTTON))
    expect(lastRequest().body).toMatchObject({
      caseId: 'case-b',
      title: 'Sự vụ Bravo',
      summary: 'Tóm tắt Bravo',
    })
  })

  it('drops a preview once the content that would be sent has changed', async () => {
    await click(button(PREVIEW_BUTTON))
    await lastRequest().respond({ preview: 'PREVIEW-CŨ' })
    await click(button(PACK_BUTTON))
    await lastRequest().respond({ case: withPack(CASES[0]!, 'Alpha'), articles: [] })

    // Let the closing animation finish (zero-length under reduced motion).
    await act(() => new Promise<void>((r) => setTimeout(r, 5)))
    expect(text()).toContain('Thông cáo Alpha')
    expect(text()).not.toContain('PREVIEW-CŨ')
  })
})

describe('other per-case actions', () => {
  it('keeps the spread scan busy state and error on the scanned case, and lets another case scan', async () => {
    await openStep('Báo chí')
    await click(button(SCAN_BUTTON))
    const scanA = lastRequest()

    await selectCase('Bravo')
    await openStep('Báo chí')
    expect(text()).not.toContain('Đang quét')
    await click(button(SCAN_BUTTON))
    expect(lastRequest().body).toMatchObject({ caseId: 'case-b' })

    await scanA.fail('LỖI-QUÉT-ALPHA')
    expect(text()).not.toContain('LỖI-QUÉT-ALPHA')
    expect(text()).toContain('Đang quét độ lan truyền')

    await selectCase('Alpha')
    await openStep('Báo chí')
    expect(text()).toContain('LỖI-QUÉT-ALPHA')
    expect(text()).not.toContain('Đang quét')
  })

  it('keeps a checklist action on its own case even when item ids repeat', async () => {
    await openStep('Thực hiện')
    await click(button(CHECKLIST_BUTTON))
    const slow = lastRequest()

    await selectCase('Bravo')
    await openStep('Thực hiện')
    expect(text()).not.toContain('Đang chạy...')
    expect(button(CHECKLIST_BUTTON).disabled).toBe(false)

    await slow.fail('LỖI-CHECKLIST-ALPHA')
    expect(text()).not.toContain('LỖI-CHECKLIST-ALPHA')
  })

  it('does not report a status edit under another case', async () => {
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Vòng đời sự vụ"]')!
    await act(async () => {
      select.value = 'verifying'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const slow = lastRequest()
    expect(slow.body).toMatchObject({ id: 'case-a', status: 'verifying' })

    await selectCase('Bravo')
    await slow.fail('LỖI-TRẠNG-THÁI-ALPHA')
    expect(text()).not.toContain('LỖI-TRẠNG-THÁI-ALPHA')
  })

  it('does not carry a typed owner to another case, nor lose it when that case gets new data', async () => {
    await typeOwner('Người của Alpha')
    await selectCase('Bravo')
    expect(ownerInput().value).toBe('')
    await click(button(SAVE_OWNER_BUTTON))
    expect(lastRequest().body).toMatchObject({ id: 'case-b' })
    expect(lastRequest().body).toMatchObject({ assignee: '' })
    await lastRequest().respond({ case: CASES[1] })

    await typeOwner('Đang gõ dở')
    await click(button(PACK_BUTTON))
    await lastRequest().respond({ case: withPack(CASES[1]!, 'Bravo'), articles: [] })
    expect(ownerInput().value).toBe('Đang gõ dở')
  })

  it('does not move the selection when a slow delete of another case finishes', async () => {
    const cases = [...CASES, makeCase('case-c', 'Charlie')]
    await act(async () => root.unmount())
    root = createRoot(container)
    await act(async () => {
      root.render(React.createElement(ActionsTab, { initialCases: cases, initialMentions: [] }))
    })

    await click(button('Xóa hồ sơ'))
    await click(button('Xác nhận xóa'))
    const slow = lastRequest()
    await selectCase('Charlie')
    await slow.respond({ deleted: true, id: 'case-a', cases: cases.slice(1) })

    expect(container.querySelector('[data-selected="true"] > strong')?.textContent).toBe('Sự vụ Charlie')
  })
})
