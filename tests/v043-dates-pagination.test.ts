import type { Context } from '@deepseek-ai/cordis'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ActionEngine } from '../src/ai/action-engine.ts'
import { pageItems, resolvePage } from '../src/client/components/Pagination.tsx'
import { OverviewTab } from '../src/client/index.tsx'
import { formatIsoDatesDeep, formatIsoDatesInText } from '../src/format-date.ts'
import type { IncidentCase, MentionRecord, MentionWithOverride, OverviewResponse } from '../src/types.ts'

const URL_WITH_DATE = 'https://example.vn/tin/2026-12-08/bai.html?d=2026-12-08'

const mention = (i: number): MentionWithOverride =>
  ({
    id: `m${i}`,
    source: 'rss_news',
    channelType: 'press',
    publisher: 'VnExpress',
    publisherTier: 1,
    url: URL_WITH_DATE,
    title: `Bài số ${i}.`,
    content: 'Nội dung ngày 2026-12-08.',
    publishedAt: '2026-12-08T09:00:00+07:00',
    publishedDate: '2026-12-08',
    sentiment: 'negative',
    crisisLevel: 0,
    engagementTotal: 0,
    readCount: null,
    summary: null,
  }) as MentionWithOverride

describe('v0.4.3 Vietnamese dates', () => {
  it('rewrites ISO dates and timestamps in prose', () => {
    expect(formatIsoDatesInText('Ngày đăng: 2026-12-08. Ngày 2026-12-09, trang tin (2026-12-01 → 2026-12-02)')).toBe(
      'Ngày đăng: 08/12/2026. Ngày 09/12/2026, trang tin (01/12/2026 → 02/12/2026)',
    )
    expect(formatIsoDatesInText('lúc 2026-12-08T09:05:00+07:00;')).toBe('lúc 08/12/2026 09:05;')
    expect(formatIsoDatesInText('lúc 2026-12-08T20:30:00.000Z')).toBe('lúc 09/12/2026 03:30')
  })

  it('keeps URLs, link targets, HTML attributes, ids and file names', () => {
    for (const text of [
      URL_WITH_DATE,
      '[bài](/tin/2026-12-08)',
      '<a href="x" data-d="2026-12-08">',
      'bao-cao-2026-12-08.md',
      'draft-2026-12-08',
      '2026-12-08.json',
      '2026-13-08',
    ]) {
      expect(formatIsoDatesInText(text)).toBe(text)
    }
    expect(formatIsoDatesInText('<td>2026-12-08</td>')).toBe('<td>08/12/2026</td>')
  })

  it('leaves machine fields untouched in deep formatting', () => {
    const iso = '2026-12-08'
    expect(formatIsoDatesDeep({ text: iso, publishedDate: iso, generatedAt: iso, url: iso, list: [iso] })).toEqual({
      text: '08/12/2026',
      publishedDate: iso,
      generatedAt: iso,
      url: iso,
      list: ['08/12/2026'],
    })
  })

  it('sends dd/MM/yyyy and the date instruction to the model, and normalizes its reply', async () => {
    const requests: Array<{ system?: string; messages: Array<{ content: Array<{ text: string }> }> }> = []
    const llm = {
      async *stream(options: (typeof requests)[number]) {
        requests.push(options)
        yield {
          type: 'text-delta',
          text: JSON.stringify({
            title: 'Tin 2026-12-08',
            summary: 'Ngày 2026-12-08',
            contentMarkdown: `Ngày 2026-12-08 ${URL_WITH_DATE}`,
            copyText: 'Ngày đăng: 2026-12-08',
          }),
        }
      },
    }
    const services: Record<string, unknown> = {
      llm,
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
    }
    const engine = new ActionEngine({ ctx: { get: (name: string) => services[name] } as unknown as Context })
    const input = {
      kind: 'exec_brief' as const,
      incidentCase: {
        title: 'Sự vụ',
        summary: 'Phát hiện ngày 2026-12-07',
        severity: 2,
        status: 'new',
        checklist: [],
      } as unknown as IncidentCase,
      checklistItem: { id: 'c1', department: 'Ban Lãnh đạo', window: '0-1 giờ', action: 'Báo cáo', done: false },
      linkedMentions: [mention(1) as MentionRecord],
    }

    const out = await engine.generateChecklistAction(input)
    const prompt = requests[0]!.messages[0]!.content[0]!.text
    expect(requests[0]!.system).toContain('dd/MM/yyyy')
    expect(prompt).toContain('Ngày đăng=08/12/2026')
    expect(prompt).toContain('ngày 07/12/2026')
    expect(prompt).toContain(`URL: ${URL_WITH_DATE}`)
    expect(out.copyText).toBe('Ngày đăng: 08/12/2026')
    expect(out.contentMarkdown).toBe(`Ngày 08/12/2026 ${URL_WITH_DATE}`)

    // Template fallback used when the model service is unavailable.
    delete services.llm
    const fallback = await engine.generateChecklistAction({ ...input, kind: 'verify_email' })
    expect(fallback.copyText).toContain('VnExpress · 08/12/2026')
    expect(fallback.copyText).toContain('ngày 07/12/2026')
    expect(fallback.copyText).toContain(URL_WITH_DATE)
    expect(fallback.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})

describe('v0.4.3 feed pagination', () => {
  it('truncates page numbers around the current page', () => {
    expect(pageItems(1, 1)).toEqual([1])
    expect(pageItems(1, 8)).toEqual([1, 2, 'gap', 8])
    expect(pageItems(4, 8)).toEqual([1, 2, 3, 4, 5, 'gap', 8])
    expect(pageItems(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
  })

  it('resets on a changed feed, keeps the page on reload and clamps a vanished one', () => {
    const stored = { feedKey: 'a', page: 8 }
    expect(resolvePage(stored, 'b', 80, 10)).toBe(1)
    expect(resolvePage(stored, 'a', 80, 10)).toBe(8)
    expect(resolvePage(stored, 'a', null, 10)).toBe(8)
    expect(resolvePage(stored, 'a', 70, 10)).toBe(7)
    expect(resolvePage(stored, 'a', 0, 10)).toBe(1)
  })

  it('renders 10 of 80 articles with the range and page-size choices', () => {
    const data = {
      generatedAt: '2026-12-08T10:00:00+07:00',
      storageStatus: { mode: 'local' },
      kpis: {},
      mentions: Array.from({ length: 80 }, (_, i) => mention(i)),
      clusters: [],
      dailySeries: [],
      openCasesCount: 0,
    } as unknown as OverviewResponse
    const html = renderToStaticMarkup(React.createElement(OverviewTab, { initialData: data }))
    const feed = html.slice(html.indexOf('Luồng tin bài chi tiết'))
    expect(feed.match(/Chỉnh nhãn AI<\/button>/g)).toHaveLength(10)
    expect(feed).toContain('1–10 / 80')
    expect(feed).toContain('20 bài / trang')
    expect(feed).toContain('50 bài / trang')
    expect(feed).toContain('aria-current="page"')
    expect(feed).toContain('aria-label="Trang 8"')
  })
})
