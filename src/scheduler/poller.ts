import { createHash, randomUUID } from 'node:crypto'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { countHighRiskHits, evaluateCrisisMetrics } from '../pipeline/crisis-math.ts'
import {
  assignEventClusters,
  computeClusterWindowStartIso,
  normalizeMention,
  toVietnamIso,
} from '../pipeline/normalize.ts'
import type { ListeningRuntime } from '../runtime.ts'
import { buildAlertDedupKey } from '../tools/send-alert.ts'
import type { AlertChannel, AlertHistoryRecord, MentionSource } from '../types.ts'

declare module '@deepseek-ai/cordis' {
  interface Events {
    'loader/volatile-update'(paths: readonly (readonly string[])[]): void
  }
}

export interface PollerRunResult {
  fetched: number
  inserted: number
  preliminaryLevel: number
  alertSent: boolean
  failedSources: MentionSource[]
  skippedSources: MentionSource[]
  warningSources: MentionSource[]
}

/**
 * Execute one deterministic background polling cycle (0 LLM tokens).
 * Only dispatches an alert when crisis math breaches configured thresholds.
 */
export async function runPollerCycle(
  runtime: ListeningRuntime,
  signal: AbortSignal,
): Promise<PollerRunResult> {
  const watchlists = (await (runtime.workflow ?? runtime.watchlists).listWatchlists()).filter(w => w.enabled)
  if (watchlists.length === 0) {
    return { fetched: 0, inserted: 0, preliminaryLevel: 0, alertSent: false, failedSources: [], skippedSources: [], warningSources: [] }
  }

  const kwSet = new Set<string>()
  const exSet = new Set<string>()
  const srcSet = new Set<MentionSource>()
  for (const wl of watchlists) {
    for (const k of wl.keywords) kwSet.add(k)
    for (const e of wl.excludeKeywords) exSet.add(e)
    for (const s of wl.sources) srcSet.add(s)
  }

  const rawItems = []
  const failedSources: MentionSource[] = []
  const skippedSources: MentionSource[] = []
  const warningSources: MentionSource[] = []
  for (const source of srcSet) {
    if (signal.aborted) break
    const adapter = runtime.adapters[source]
    if (!adapter) continue
    try {
      const res = await adapter.fetch({
        keywords: [...kwSet],
        excludeKeywords: [...exSet],
        sinceHours: 6,
        limit: 50,
        signal,
      })
      if (res.skipped) skippedSources.push(source)
      if (res.warning) {
        warningSources.push(source)
        runtime.ctx.logger.warn(`gaip-social-listening automatic poll source ${source}: ${res.warning}`)
      }
      rawItems.push(...res.items)
    } catch (error) {
      if (signal.aborted) throw error
      failedSources.push(source)
      runtime.ctx.logger.warn(`gaip-social-listening poller adapter '${source}' failed:`, error)
    }
  }

  const now = new Date()
  const normalized = rawItems.map(item => normalizeMention(item, now))
  const window48h = computeClusterWindowStartIso(normalized, now)
  signal.throwIfAborted()
  const mentionRepo = runtime.mentionsAsync ?? runtime.repo
  assignEventClusters(normalized, await mentionRepo.findRecentForClustering(window48h, 200))
  const summary = await mentionRepo.upsertMany(normalized)

  // Evaluate spike & high-risk terms purely in code
  const currentFrom = toVietnamIso(new Date(now.getTime() - 6 * 3600 * 1000)).iso
  const currentTo = toVietnamIso(now).iso
  const baselineFrom = toVietnamIso(new Date(now.getTime() - 78 * 3600 * 1000)).iso
  const currentCount = await mentionRepo.countByPublishedWindow(currentFrom, currentTo)
  const baselineTotal = await mentionRepo.countByPublishedWindow(baselineFrom, currentFrom)
  const baselineWindowAvg = baselineTotal / 12

  const recentQuery = await mentionRepo.query({
    dateFrom: toVietnamIso(new Date(now.getTime() - 24 * 3600 * 1000)).date,
    dateTo: toVietnamIso(now).date,
    limit: 100,
  })
  const highRiskHits = countHighRiskHits(normalized.map(m => `${m.title} ${m.content}`))

  const negativeThresholds = watchlists
    .map(w => w.crisisNegativeRatio)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const spikeMultipliers = watchlists
    .map(w => w.crisisSpikeMultiplier)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))

  const effectiveNegativeThreshold = negativeThresholds.length > 0
    ? Math.min(...negativeThresholds)
    : runtime.config.crisisNegativeThreshold
  const effectiveSpikeMultiplier = spikeMultipliers.length > 0
    ? Math.min(...spikeMultipliers)
    : runtime.config.crisisSpikeMultiplier

  const metrics = evaluateCrisisMetrics({
    totalCount: recentQuery.stats.totalMatched,
    negativeCount: recentQuery.stats.negative,
    currentWindowCount: currentCount,
    baselineWindowAvg,
    negativeThreshold: effectiveNegativeThreshold,
    spikeMultiplier: effectiveSpikeMultiplier,
    highRiskKeywordHits: highRiskHits,
  })

  let alertSent = false
  if (metrics.shouldAlert && normalized.length > 0) {
    const vn = toVietnamIso(now)
    const clusterId = `poller-${createHash('sha256').update(`${vn.date}:${metrics.preliminaryLevel}`).digest('hex').slice(0, 8)}`
    const dedupKey = buildAlertDedupKey(clusterId, metrics.preliminaryLevel, vn.date)
    if (!await (runtime.workflow ?? runtime.watchlists).findAlertByDedupKey(dedupKey)) {
      const title = `Phát hiện biến động dư luận bất thường (Cấp ${metrics.preliminaryLevel})`
      const summaryText = metrics.reasons.join(' ')
      const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv))
      let delivered = false
      if (webhookUrl) {
        const timeoutController = new AbortController()
        const timer = setTimeout(() => timeoutController.abort(), 10_000)
        const combinedSignal = AbortSignal.any([signal, timeoutController.signal])
        try {
          const res = await runtime.fetchImpl(webhookUrl, {
            method: 'POST',
            signal: combinedSignal,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              text: `[CẢNH BÁO TỰ ĐỘNG - CẤP ${metrics.preliminaryLevel}] ${title}\n${summaryText}`,
              title,
              level: metrics.preliminaryLevel,
              summary: summaryText,
              sentAt: vn.iso,
            }),
          })
          delivered = res.ok
        } catch {
          delivered = false
        } finally {
          clearTimeout(timer)
        }
      }
      const channel: AlertChannel = delivered ? 'in_app+webhook' : 'in_app'
      const alert: AlertHistoryRecord = {
        alertId: `alt-${randomUUID().slice(0, 8)}`,
        clusterId,
        level: metrics.preliminaryLevel,
        title,
        summary: summaryText,
        sentAt: vn.iso,
        channel,
        dedupKey,
        mentionIds: normalized.slice(0, 5).map(m => m.id),
      }
      await (runtime.workflow ?? runtime.watchlists).recordAlert(alert)
      alertSent = true
    }
  }

  return {
    fetched: rawItems.length,
    inserted: summary.inserted,
    preliminaryLevel: metrics.preliminaryLevel,
    alertSent,
    failedSources,
    skippedSources,
    warningSources,
  }
}

/**
 * Start a lightweight background polling loop inside `ctx.effect()` that cleanly
 * aborts and clears its interval when the plugin unloads.
 */
export function startBackgroundPoller(runtime: ListeningRuntime): void {
  const value = <T>(field: T | { get(): T }): T =>
    typeof field === 'object' && field !== null && 'get' in field ? field.get() : field

  let reconfigure = (): void => {}
  runtime.ctx.on('loader/volatile-update', () => reconfigure())
  runtime.ctx.effect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    let controller = new AbortController()
    let running = false
    let enabled: boolean | undefined
    let minutes: number | undefined

    const configure = (): void => {
      const nextEnabled = value(runtime.config.enableBackgroundPoller)
      const nextMinutes = value(runtime.config.pollIntervalMinutes)
      if (nextEnabled === enabled && nextMinutes === minutes) return
      if (timer) clearInterval(timer)
      controller.abort()
      controller = new AbortController()
      enabled = nextEnabled
      minutes = nextMinutes
      if (!enabled) return
      const activeController = controller
      const tick = (): void => {
        if (running || activeController.signal.aborted) return
        running = true
        runtime.ctx.logger.info(`gaip-social-listening automatic poll started intervalMinutes=${nextMinutes}`)
        void runPollerCycle(runtime, activeController.signal)
          .then(result => {
            if (!activeController.signal.aborted) {
              runtime.ctx.logger.info(`gaip-social-listening automatic poll completed fetched=${result.fetched} inserted=${result.inserted} preliminaryLevel=${result.preliminaryLevel} alertSent=${result.alertSent} failedSources=${result.failedSources.join(',') || 'none'} skippedSources=${result.skippedSources.join(',') || 'none'} warningSources=${result.warningSources.join(',') || 'none'}`)
            }
          })
          .catch(error => {
            if (!activeController.signal.aborted) runtime.ctx.logger.warn('gaip-social-listening automatic poll failed:', error)
          })
          .finally(() => { running = false })
      }
      timer = setInterval(tick, nextMinutes * 60 * 1000)
      if (typeof timer.unref === 'function') timer.unref()
    }

    reconfigure = configure
    configure()
    return () => {
      reconfigure = () => {}
      controller.abort()
      if (timer) clearInterval(timer)
    }
  }, 'gaip-social-listening: background poller')
}
