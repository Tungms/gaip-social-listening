import { createFetchHandler } from '../api/routes.ts'
import type { ListeningRuntime } from '../runtime.ts'

/** Start hourly scans against the same handler used by the dashboard. */
export function startHourlyScan(runtime: ListeningRuntime, options: { now?: () => Date; intervalMs?: number } = {}): void {
  if (!runtime.scanCoordinator) return
  let reconfigure = (): void => {}
  runtime.ctx.on('loader/volatile-update', () => reconfigure())
  runtime.ctx.effect(() => {
    let controller = new AbortController()
    let timer: ReturnType<typeof setInterval> | undefined
    let enabled: boolean | undefined
    let minutes: number | undefined
    let running = false
    let lastHour = ''
    const tick = async (active: AbortController): Promise<void> => {
      if (running || active.signal.aborted) return
      running = true
      try {
        const hour = (options.now?.() ?? new Date()).toISOString().slice(0, 13)
        if (hour === lastHour) return
        console.info(`Quét tin tự động bắt đầu: giờ ${hour}, chu kỳ ${minutes} phút`)
        const request = new Request('http://localhost/api/social-listening/fetch', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sinceHours: 6, runTriage: false }), signal: active.signal,
        })
        const response = await createFetchHandler(runtime)(request, hour)
        if (!response.ok) console.warn(`Quét tin tự động thất bại: HTTP ${response.status} ${await response.text()}`)
        else {
          lastHour = hour
          console.info(`Quét tin tự động giờ ${hour}: ${await response.text()}`)
        }
      } catch (error) {
        if (!active.signal.aborted) console.error('Quét tin tự động thất bại:', error)
      } finally { running = false }
    }
    const configure = (): void => {
      const pollEnabled = runtime.config.enableBackgroundPoller
      const pollMinutes = runtime.config.pollIntervalMinutes
      const nextEnabled = typeof pollEnabled === 'boolean' ? pollEnabled : pollEnabled.get()
      const nextMinutes = typeof pollMinutes === 'number' ? pollMinutes : pollMinutes.get()
      if (nextEnabled === enabled && nextMinutes === minutes) return
      if (timer) clearInterval(timer)
      controller.abort()
      controller = new AbortController()
      enabled = nextEnabled
      minutes = nextMinutes
      if (!enabled) return
      const active = controller
      console.info(`Quét tin tự động đã bật: chu kỳ ${minutes} phút`)
      timer = setInterval(() => { void tick(active) }, options.intervalMs ?? minutes * 60_000)
      timer.unref()
    }
    reconfigure = configure
    configure()
    return () => { reconfigure = () => {}; controller.abort(); if (timer) clearInterval(timer) }
  }, 'gaip-social-listening: hourly scan')
}
