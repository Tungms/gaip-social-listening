// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ClusterQuickView,
  DASHBOARD_CSS,
  DailyTrendChart,
  SentimentBreakdownBar,
} from '../src/client/index.tsx'
import type { DailyTrendPoint, MentionWithOverride, OverviewClusterSummary } from '../src/types.ts'

const SAMPLE_SERIES: DailyTrendPoint[] = [
  { date: '2026-12-08', total: 8, press: 6, social: 2, positive: 3, neutral: 4, negative: 1 },
  { date: '2026-12-09', total: 12, press: 8, social: 4, positive: 4, neutral: 6, negative: 2 },
  { date: '2026-12-10', total: 10, press: 7, social: 3, positive: 3, neutral: 5, negative: 2 },
  { date: '2026-12-11', total: 60, press: 38, social: 22, positive: 10, neutral: 20, negative: 30 },
  { date: '2026-12-12', total: 14, press: 9, social: 5, positive: 5, neutral: 6, negative: 3 },
  { date: '2026-12-13', total: 10, press: 6, social: 4, positive: 4, neutral: 4, negative: 2 },
  { date: '2026-12-14', total: 8, press: 5, social: 3, positive: 3, neutral: 4, negative: 1 },
]

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('v0.7.3 instant 0ms custom chart tooltips', () => {
  it('DailyTrendChart removes native SVG <title> and renders instant 0ms tooltip with dd/MM/yyyy and smart alignment', async () => {
    await act(async () => {
      root.render(React.createElement(DailyTrendChart, { series: SAMPLE_SERIES }))
    })

    // No native browser <title> elements or title attributes on bars
    expect(container.querySelectorAll('svg title').length).toBe(0)
    expect(container.querySelectorAll('[title]').length).toBe(0)

    const hits = container.querySelectorAll<SVGRectElement>('rect.gaip-chart-hit')
    expect(hits.length).toBe(SAMPLE_SERIES.length)
    expect(container.querySelector('[data-testid="daily-trend-tooltip"]')).toBeNull()

    // Hover first column (low bar 08/12) -> left alignment, no spike badge
    await act(async () => {
      hits[0]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    let tooltip = container.querySelector<HTMLElement>('[data-testid="daily-trend-tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.getAttribute('role')).toBe('tooltip')
    expect(tooltip?.getAttribute('data-align')).toBe('left')
    expect(tooltip?.textContent).toContain('08/12/2026')
    expect(tooltip?.textContent).toContain('Tổng số bài')
    expect(tooltip?.textContent).toContain('8 bài')
    expect(tooltip?.textContent).toContain('Báo chí')
    expect(tooltip?.textContent).toContain('6 bài')
    expect(tooltip?.textContent).toContain('MXH')
    expect(tooltip?.textContent).toContain('2 bài')
    expect(tooltip?.textContent).not.toContain('Đột biến')
    expect(container.querySelector('[data-testid="daily-trend-active-guide"]')).not.toBeNull()

    // Hover middle spike column (11/12) -> center alignment + spike badge
    await act(async () => {
      hits[3]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    tooltip = container.querySelector<HTMLElement>('[data-testid="daily-trend-tooltip"]')
    expect(tooltip?.getAttribute('data-align')).toBe('center')
    expect(tooltip?.textContent).toContain('11/12/2026')
    expect(tooltip?.textContent).toContain('Đột biến')
    expect(tooltip?.textContent).toContain('60 bài')
    expect(tooltip?.textContent).toContain('38 bài')
    expect(tooltip?.textContent).toContain('22 bài')

    // Hover last column (14/12) -> right alignment
    await act(async () => {
      hits[6]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    tooltip = container.querySelector<HTMLElement>('[data-testid="daily-trend-tooltip"]')
    expect(tooltip?.getAttribute('data-align')).toBe('right')
    expect(tooltip?.textContent).toContain('14/12/2026')

    // Mouse leave dismisses tooltip immediately
    const stage = container.querySelector<HTMLElement>('.gaip-chart-stage')!
    await act(async () => {
      stage.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    })
    expect(container.querySelector('[data-testid="daily-trend-tooltip"]')).toBeNull()

    // Keyboard focus also activates and blur dismisses tooltip
    await act(async () => {
      hits[2]!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    })
    expect(container.querySelector('[data-testid="daily-trend-tooltip"]')?.textContent).toContain('10/12/2026')
    await act(async () => {
      hits[2]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(container.querySelector('[data-testid="daily-trend-tooltip"]')).toBeNull()
  })

  it('SentimentBreakdownBar removes native title= and renders instant 0ms custom tooltip', async () => {
    await act(async () => {
      root.render(
        React.createElement(SentimentBreakdownBar, {
          positive: 30,
          neutral: 50,
          negative: 20,
          crisisCount: 4,
          pending: 0,
        }),
      )
    })

    expect(container.querySelectorAll('[title]').length).toBe(0)
    expect(container.querySelector('[data-testid="sentiment-tooltip"]')).toBeNull()

    const negSeg = container.querySelector<HTMLElement>('[data-sentiment-seg="negative"]')!
    expect(negSeg).not.toBeNull()

    await act(async () => {
      negSeg.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    const tooltip = container.querySelector<HTMLElement>('[data-testid="sentiment-tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.getAttribute('role')).toBe('tooltip')
    expect(tooltip?.textContent).toContain('Tiêu cực')
    expect(tooltip?.textContent).toContain('20 bài (20%)')

    const stage = container.querySelector<HTMLElement>('.gaip-sentiment-stage')!
    await act(async () => {
      stage.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    })
    expect(container.querySelector('[data-testid="sentiment-tooltip"]')).toBeNull()
  })

  it('ClusterQuickView DayBars renders instant 0ms custom tooltip with dd/MM/yyyy', async () => {
    const cluster: OverviewClusterSummary = {
      clusterId: 'cl-qv',
      title: 'Cụm kiểm thử tooltip',
      publishedDate: '2026-12-11',
      articleCount: 2,
      channels: ['press'],
      sentiment: 'negative',
      crisisLevel: 2,
      topic: null,
      summary: 'Tóm tắt cụm kiểm thử',
      topUrl: 'https://vnexpress.net/1.html',
      topPublisher: 'VnExpress',
      mentionIds: ['m1', 'm2'],
      engagementTotal: 0,
    }
    const mentions = [
      {
        id: 'm1',
        title: 'Bài 1',
        url: 'https://vnexpress.net/1.html',
        publisher: 'VnExpress',
        publisherTier: 1,
        publishedAt: '2026-12-10T09:00:00+07:00',
        publishedDate: '2026-12-10',
        channelType: 'press',
        sentiment: 'negative',
        crisisLevel: 2,
        summary: 'Tóm tắt 1',
        engagementTotal: 0,
        eventClusterId: 'cl-qv',
      },
      {
        id: 'm2',
        title: 'Bài 2',
        url: 'https://vnexpress.net/2.html',
        publisher: 'Tuổi Trẻ',
        publisherTier: 1,
        publishedAt: '2026-12-11T10:00:00+07:00',
        publishedDate: '2026-12-11',
        channelType: 'press',
        sentiment: 'negative',
        crisisLevel: 2,
        summary: 'Tóm tắt 2',
        engagementTotal: 0,
        eventClusterId: 'cl-qv',
      },
    ] as unknown as MentionWithOverride[]

    await act(async () => {
      root.render(
        React.createElement(ClusterQuickView, {
          cluster,
          mentions,
          onClose: () => {},
        }),
      )
    })

    const bar = container.querySelector<HTMLElement>('[data-qv-day="2026-12-11"]')!
    expect(bar).not.toBeNull()
    expect(container.querySelector('[data-testid="quickview-day-tooltip"]')).toBeNull()

    await act(async () => {
      bar.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    const tooltip = container.querySelector<HTMLElement>('[data-testid="quickview-day-tooltip"]')
    expect(tooltip).not.toBeNull()
    expect(tooltip?.textContent).toContain('11/12/2026')
    expect(tooltip?.textContent).toContain('1 bài')
  })

  it('DASHBOARD_CSS defines 0ms pointer-events-none tooltip styles for both Light and Dark Mode', () => {
    expect(DASHBOARD_CSS).toContain('--sl-tooltip-bg: #ffffff;')
    expect(DASHBOARD_CSS).toContain('--sl-tooltip-bg: #1e1c19;')
    expect(DASHBOARD_CSS).toContain('.gaip-chart-tooltip {')
    expect(DASHBOARD_CSS).toContain('pointer-events: none;')
    expect(DASHBOARD_CSS).toContain('transition: none;')
  })
})
