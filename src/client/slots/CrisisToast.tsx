import { formatIsoDatesInText } from '../../format-date.ts'
import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { AlertHistoryRecord } from '../../types.ts'
import { fetchAlerts, postAlertAction } from '../api.ts'
import { prefersReducedMotion } from '../components/Transitions.tsx'
import type { ClientContext } from '../types.ts'
import { CRISIS_BADGE, getLayoutService, PANEL_ID, safeText } from '../utils.ts'

export interface CrisisAlertToastProps {
  ctx?: ClientContext
  initialAlerts?: AlertHistoryRecord[]
  pollIntervalMs?: number
}

const TOAST_EXIT_MS = 260

export function CrisisAlertToast({
  ctx,
  initialAlerts,
  pollIntervalMs = 45000,
}: CrisisAlertToastProps): React.ReactElement | null {
  const [alerts, setAlerts] = useState<AlertHistoryRecord[]>(initialAlerts ?? [])
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({})

  const [leavingId, setLeavingId] = useState<string | null>(null)

  useEffect(() => {
    if (leavingId === null) return undefined
    const timer = setTimeout(
      () => setDismissedIds((prev) => ({ ...prev, [leavingId]: true })),
      prefersReducedMotion() ? 0 : TOAST_EXIT_MS,
    )
    return () => clearTimeout(timer)
  }, [leavingId])

  const loadUnread = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await fetchAlerts(signal)
      const highUnread = list.filter((a) => !a.readAt && a.level >= 2)
      setAlerts(highUnread)
    } catch (_err) {
      // Silent ignore for background polling toast
    }
  }, [])

  useEffect(() => {
    if (initialAlerts) return undefined
    const ac = new AbortController()
    void loadUnread(ac.signal)
    const timer =
      typeof setInterval === 'function'
        ? setInterval(() => {
            void loadUnread()
          }, pollIntervalMs)
        : undefined
    return () => {
      ac.abort()
      if (timer !== undefined) clearInterval(timer)
    }
  }, [initialAlerts, loadUnread, pollIntervalMs])

  const activeAlert = alerts.find((a) => !a.readAt && a.level >= 2 && !dismissedIds[a.alertId])
  if (!activeAlert) return null

  const badge = CRISIS_BADGE[activeAlert.level] ?? CRISIS_BADGE[2]

  const dismissAlert = (alertId: string) => {
    setLeavingId(alertId)
    void postAlertAction({ action: 'mark_read', alertId }).catch(() => {
      // Ignore network error when marking read
    })
  }

  const handleOpenDashboard = () => {
    dismissAlert(activeAlert.alertId)
    const layout = getLayoutService(ctx)
    layout?.selectPanel?.(PANEL_ID)
  }

  return (
    <div
      className="gaip-sl-toast-host"
      style={{ pointerEvents: 'none' }}
      data-gaip-sl-toast="host"
    >
      <div
        key={activeAlert.alertId}
        data-leaving={leavingId === activeAlert.alertId}
        className="gaip-sl-toast-box gaip-toast-card"
        style={{ pointerEvents: 'auto' }}
        role="alert"
        data-gaip-sl-toast="box"
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span
            className="gaip-sl-badge gaip-crisis-beacon"
            style={{ background: badge.bg, color: badge.fg, borderColor: badge.border }}
          >
            {badge.label}
          </span>
          <span className="gaip-sl-muted" style={{ fontSize: '11px' }}>Cảnh báo khủng hoảng mới</span>
        </div>

        <strong style={{ fontSize: '13px' }}>{safeText(activeAlert.title, 'Sự vụ cần xử lý ngay')}</strong>
        <div style={{ fontSize: '12px' }}>
          {formatIsoDatesInText(safeText(activeAlert.summary, 'Phát hiện cụm bài tiêu cực bất thường cần đội Marcom xác minh.'))}
        </div>

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '2px' }}>
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-sm"
            onClick={() => dismissAlert(activeAlert.alertId)}
          >
            Đóng
          </button>
          <button
            type="button"
            className="gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm"
            onClick={handleOpenDashboard}
          >
            Mở Hồ sơ sự vụ
          </button>
        </div>
      </div>
    </div>
  )
}
