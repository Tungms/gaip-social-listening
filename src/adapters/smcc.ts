import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type { PluginConfig, RawMentionInput } from '../types.ts'
import type { AdapterFetchRequest, AdapterFetchResult, MentionSourceAdapter } from './types.ts'

const SMCC_REQUEST_TIMEOUT_MS = 15_000

/**
 * SMCC.vn adapter scaffold (Phase 2 ready).
 * Reads `SMCC_API_KEY` via `resolveCredentialRef` and `smccBaseUrl` from plugin config.
 */
export class SmccAdapter implements MentionSourceAdapter {
  readonly source = 'smcc' as const

  constructor(
    private readonly ctx: Context,
    private readonly config: Pick<PluginConfig, 'smccKeyEnv' | 'smccBaseUrl'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetch(req: AdapterFetchRequest): Promise<AdapterFetchResult> {
    const apiKey = await resolveCredentialRef(this.ctx, credentialRef(this.config.smccKeyEnv))
    if (!apiKey) {
      return {
        source: this.source,
        items: [],
        skipped: true,
        warning: `Chưa cấu hình ${this.config.smccKeyEnv}; nguồn SMCC.vn đang ở trạng thái chờ kích hoạt.`,
      }
    }
    if (!this.config.smccBaseUrl?.trim()) {
      return {
        source: this.source,
        items: [],
        skipped: true,
        warning: 'Chưa cấu hình smccBaseUrl trong cấu hình plugin; bỏ qua SMCC.vn.',
      }
    }

    const timeoutController = new AbortController()
    const timer = setTimeout(() => timeoutController.abort(), SMCC_REQUEST_TIMEOUT_MS)
    const signal = req.signal
      ? AbortSignal.any([req.signal, timeoutController.signal])
      : timeoutController.signal

    try {
      const base = this.config.smccBaseUrl.trim().replace(/\/+$/, '')
      const url = new URL(`${base}/v1/mentions/search`)
      const res = await this.fetchImpl(url.toString(), {
        method: 'POST',
        signal,
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          keywords: req.keywords,
          excludeKeywords: req.excludeKeywords ?? [],
          sinceHours: req.sinceHours,
          limit: req.limit,
        }),
      })

      if (!res.ok) {
        return {
          source: this.source,
          items: [],
          skipped: false,
          warning: `SMCC.vn API trả về HTTP ${res.status}.`,
        }
      }

      const payload = await res.json() as { items?: Array<Record<string, unknown>> } | null
      const rows = payload && Array.isArray(payload.items) ? payload.items : []
      const items: RawMentionInput[] = []

      for (const row of rows) {
        if (!row || typeof row !== 'object') continue
        const link = typeof row.url === 'string' ? row.url : ''
        if (!link) continue
        const readCount = typeof row.readCount === 'number' ? row.readCount : (typeof row.views === 'number' ? row.views : null)
        const engagement = typeof row.engagementTotal === 'number' ? row.engagementTotal : 0
        items.push({
          nativeId: typeof row.id === 'string' ? row.id : undefined,
          source: this.source,
          channelType: row.channelType === 'social' ? 'social' : 'press',
          publisher: typeof row.publisher === 'string' ? row.publisher : 'SMCC.vn',
          url: link,
          title: typeof row.title === 'string' ? row.title : '(Không có tiêu đề)',
          content: typeof row.content === 'string' ? row.content : '',
          publishedAtRaw: typeof row.publishedAt === 'string' ? row.publishedAt : null,
          readCount,
          engagementTotal: engagement,
          metricSource: readCount !== null ? 'smcc_views' : (engagement > 0 ? 'social_engagement_proxy' : 'unavailable'),
        })
      }

      return { source: this.source, items: items.slice(0, req.limit) }
    } catch (error) {
      if (req.signal?.aborted) throw error
      return {
        source: this.source,
        items: [],
        skipped: false,
        warning: `SMCC.vn lỗi kết nối/phản hồi: ${error instanceof Error ? error.message : String(error)}`,
      }
    } finally {
      clearTimeout(timer)
    }
  }
}
