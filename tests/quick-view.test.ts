// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OverviewTab } from '../src/client/tabs/OverviewTab.tsx'
import type { MentionWithOverride, OverviewResponse } from '../src/types.ts'

// Every request goes to a stubbed fetch, so no webhook can leave this process.

const mention = (id: string, publishedAt: string): MentionWithOverride =>
  ({
    id,
    title: `Bài ${id}`,
    url: `https://vnexpress.net/${id}.html`,
    publisher: 'VnExpress',
    publisherTier: 1,
    publishedAt,
    publishedDate: publishedAt.slice(0, 10),
    channelType: 'press',
    sentiment: 'negative',
    crisisLevel: 2,
    summary: `Tóm tắt ${id}`,
    engagementTotal: 0,
    eventClusterId: 'cl-1',
  }) as unknown as MentionWithOverride

const OVERVIEW = {
  kpis: { totalMentions: 2, positive: 0, neutral: 0, negative: 2, pending: 0, healthScore: null, healthAnalyzed: 0, healthTotal: 0 },
  dailySeries: [],
  clusters: [
    {
      clusterId: 'cl-1',
      title: 'Cụm thử nghiệm',
      publishedDate: '2026-12-09',
      articleCount: 2,
      channels: ['press'],
      sentiment: 'negative',
      crisisLevel: 2,
      topic: null,
      summary: 'Diễn biến thử nghiệm',
      topUrl: 'https://vnexpress.net/a.html',
      topPublisher: 'VnExpress',
      mentionIds: ['a', 'b'],
      engagementTotal: 0,
    },
  ],
  mentions: [mention('a', '2026-12-08T09:00:00+07:00'), mention('b', '2026-12-09T10:00:00+07:00')],
  openCasesCount: 0,
  storageStatus: { mode: 'local', mentionsBackend: 'sqlite', workflowBackend: 'local' },
  generatedAt: '2026-12-09T10:00:00+07:00',
} as unknown as OverviewResponse

let container: HTMLDivElement
let root: Root
let requests: Array<{ url: string; body: Record<string, unknown> }>
const startSession = vi.fn()
const writeText = vi.fn(async () => {})

beforeEach(async () => {
  requests = []
  startSession.mockClear()
  writeText.mockClear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} })
    return Response.json({
      ok: true,
      data: { preview: 'BẢN XEM TRƯỚC', webhookConfigured: false, webhookSent: false, message: 'Đã ghi nhận.' },
    })
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      React.createElement(OverviewTab, {
        initialData: OVERVIEW,
        ctx: { slots: {}, uiWorkspace: { startSession } } as never,
      }),
    )
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const button = (label: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent === label)
  if (!found) throw new Error(`No button "${label}"`)
  return found
}

const click = async (el: Element): Promise<void> => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('read-only cluster quick view', () => {
  it('opens from "Xem nhanh", closes with Đóng and Escape', async () => {
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await click(button('Xem nhanh'))
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Cụm thử nghiệm')
    await click(button('Đóng'))
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    await click(button('Xem nhanh'))
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('hands the cluster to Chat and copies the digest', async () => {
    await click(button('Xem nhanh'))
    const panel = document.querySelector('[role="dialog"]')!
    const chat = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Mở trong Chat')!
    await click(chat)
    expect(startSession).toHaveBeenCalledTimes(1)
    const prompt = (startSession.mock.calls[0] as unknown as [unknown, { prompt: string }])[1].prompt
    expect(prompt).toContain('Cụm thử nghiệm')
    expect(prompt).toContain('Bài b')

    await click([...panel.querySelectorAll('button')].find((b) => b.textContent === 'Sao chép tóm tắt')!)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toContain('CỤM SỰ VỤ: Cụm thử nghiệm')
  })

  it('previews the webhook as a dry run, flags a missing CRISIS_WEBHOOK_URL, and asks to confirm before sending', async () => {
    await click(button('Xem nhanh'))
    await click(button('Xem trước Webhook'))
    expect(requests).toHaveLength(1)
    expect(requests[0]!.body).toMatchObject({ action: 'send_webhook', dryRun: true, level: 2, clusterId: 'cl-1' })
    const text = document.querySelector('[role="dialog"]')!.textContent ?? ''
    expect(text).toContain('BẢN XEM TRƯỚC')
    expect(text).toContain('CRISIS_WEBHOOK_URL')

    // The first click on "Gửi cảnh báo Webhook" only asks for confirmation.
    await click(button('Gửi cảnh báo Webhook'))
    expect(requests).toHaveLength(1)
    await click(button('Hủy'))
    expect(requests).toHaveLength(1)

    await click(button('Gửi cảnh báo Webhook'))
    await click(button('Xác nhận gửi'))
    expect(requests).toHaveLength(2)
    expect(requests[1]!.body.dryRun).toBe(false)
  })
})
