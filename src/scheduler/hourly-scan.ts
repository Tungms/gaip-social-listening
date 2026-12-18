import { createFetchHandler } from '../api/routes.ts'
import type { ListeningRuntime } from '../runtime.ts'

/** Start hourly scans against the same handler used by the dashboard. */
export function startHourlyScan(runtime: ListeningRuntime, options: { now?: () => Date; intervalMs?: number } = {}): void {
  if (!runtime.scanCoordinator) return
  runtime.ctx.effect(() => {
    const controller = new AbortController()
    let running = false
    let lastHour = ''
    const tick = async (): Promise<void> => {
      if (running || controller.signal.aborted) return
      running = true
      try {
        const hour = (options.now?.() ?? new Date()).toISOString().slice(0, 13)
        if (hour === lastHour) return
        const request = new Request('http://localhost/api/social-listening/fetch', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sinceHours: 6, runTriage: true }), signal: controller.signal,
        })
        const response = await createFetchHandler(runtime)(request, hour)
        if (!response.ok) runtime.ctx.logger.warn(`Quét tin tự động chưa chạy: HTTP ${response.status}`)
        else {
          lastHour = hour
          runtime.ctx.logger.info(`Quét tin tự động giờ ${hour}: ${await response.text()}`)
        }
      } catch (error) {
        if (!controller.signal.aborted) runtime.ctx.logger.warn('Quét tin tự động thất bại:', error)
      } finally { running = false }
    }
    void tick()
    const timer = setInterval(() => { void tick() }, options.intervalMs ?? 60_000)
    timer.unref()
    return () => { controller.abort(); clearInterval(timer) }
  }, 'gaip-social-listening: hourly scan')
}
