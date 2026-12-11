import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { formatNumber } from '../utils.ts'

function canCountUp(durationMs: number): boolean {
  return (
    durationMs > 0 &&
    typeof window !== 'undefined' &&
    typeof requestAnimationFrame === 'function' &&
    !(
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
  )
}

/**
 * SSR-safe count-up hook that renders the exact target value on SSR and
 * counts up from zero on mount and between later values via requestAnimationFrame.
 */
export function useCountUp(target: number, durationMs = 1100): number {
  const safeTarget = Number.isFinite(target) ? target : 0
  // A browser that can animate starts at zero so the first display counts up too.
  const [initial] = useState<number>(() => (canCountUp(durationMs) ? 0 : safeTarget))
  const [display, setDisplay] = useState<number>(initial)
  const displayRef = useRef<number>(initial)

  useEffect(() => {
    const from = displayRef.current
    if (from === safeTarget) return undefined

    if (!canCountUp(durationMs)) {
      displayRef.current = safeTarget
      setDisplay(safeTarget)
      return undefined
    }

    let rafId = 0
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now()

    const step = (now: number) => {
      const elapsed = Math.max(0, now - startTime)
      const progress = Math.min(1, elapsed / durationMs)
      const eased = 1 - (1 - progress) ** 3
      const next = from + (safeTarget - from) * eased
      displayRef.current = next
      setDisplay(next)
      if (progress < 1) {
        rafId = requestAnimationFrame(step)
      } else {
        displayRef.current = safeTarget
        setDisplay(safeTarget)
      }
    }

    rafId = requestAnimationFrame(step)
    return () => {
      if (typeof cancelAnimationFrame === 'function' && rafId) {
        cancelAnimationFrame(rafId)
      }
    }
  }, [safeTarget, durationMs])

  return display
}

export interface AnimatedNumberProps {
  value: number
  decimals?: number
  suffix?: string
  className?: string
  flashOnChange?: boolean
  durationMs?: number
}

export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
  className,
  flashOnChange = false,
  durationMs = 1100,
}: AnimatedNumberProps): React.ReactElement {
  const animated = useCountUp(value, durationMs)
  const prevValueRef = useRef<number>(value)
  const [flashTone, setFlashTone] = useState<'up' | 'down' | null>(null)

  useEffect(() => {
    const prev = prevValueRef.current
    prevValueRef.current = value
    if (!flashOnChange || value === prev) return undefined
    setFlashTone(value > prev ? 'up' : 'down')
    const timer =
      typeof setTimeout === 'function'
        ? setTimeout(() => {
            setFlashTone(null)
          }, 700)
        : undefined
    return () => {
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [value, flashOnChange])

  const formatted =
    decimals > 0 ? animated.toFixed(decimals) : formatNumber(Math.round(animated))

  const flashClass =
    flashTone === 'up' ? 'gaip-flash-up' : flashTone === 'down' ? 'gaip-flash-down' : ''
  const combinedClass = [className, flashClass].filter(Boolean).join(' ') || undefined

  return <span className={combinedClass}>{`${formatted}${suffix}`}</span>
}

export function DashboardSkeleton(): React.ReactElement {
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      role="status"
      aria-label="Đang tải dữ liệu Lắng nghe MXH & Báo chí"
      data-gaip-skeleton="dashboard"
    >
      <div className="gaip-sl-kpi-grid">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="gaip-sl-card">
            <div className="gaip-skeleton" style={{ width: '58%', height: 12 }} />
            <div className="gaip-skeleton" style={{ width: '42%', height: 28 }} />
            <div className="gaip-skeleton" style={{ width: '82%', height: 11 }} />
          </div>
        ))}
      </div>

      <div className="gaip-sl-charts-grid">
        <div className="gaip-sl-card">
          <div className="gaip-skeleton" style={{ width: '48%', height: 14 }} />
          <div className="gaip-skeleton" style={{ width: '100%', height: 170 }} />
        </div>
        <div className="gaip-sl-card">
          <div className="gaip-skeleton" style={{ width: '56%', height: 14 }} />
          <div className="gaip-skeleton" style={{ width: '100%', height: 22, borderRadius: 999 }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="gaip-skeleton" style={{ width: '100%', height: 32 }} />
            ))}
          </div>
        </div>
      </div>

      <div className="gaip-sl-card">
        <div className="gaip-skeleton" style={{ width: '36%', height: 14 }} />
        <div className="gaip-sl-list">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="gaip-sl-item">
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="gaip-skeleton" style={{ width: 72, height: 18, borderRadius: 999 }} />
                <div className="gaip-skeleton" style={{ width: 64, height: 18, borderRadius: 999 }} />
                <div className="gaip-skeleton" style={{ width: 120, height: 18 }} />
              </div>
              <div className="gaip-skeleton" style={{ width: '78%', height: 16 }} />
              <div className="gaip-skeleton" style={{ width: '92%', height: 12 }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface RadarSweepSpinnerProps {
  label?: string
  size?: number
}

export function RadarSweepSpinner({
  label = 'Đang quét độ lan truyền đa kênh...',
  size = 56,
}: RadarSweepSpinnerProps): React.ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      data-gaip-radar-spinner="true"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '10px 4px',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        style={{ flexShrink: 0, overflow: 'visible' }}
      >
        <defs>
          <linearGradient id="gaip-radar-grad" x1="32" y1="32" x2="58" y2="12" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--sl-accent, #2563eb)" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="28" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.2" />
        <circle cx="32" cy="32" r="19" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="3 3" />
        <circle cx="32" cy="32" r="10" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
        <line x1="32" y1="4" x2="32" y2="60" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
        <line x1="4" y1="32" x2="60" y2="32" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
        <circle
          cx="32"
          cy="32"
          r="24"
          stroke="var(--sl-accent, #2563eb)"
          strokeWidth="1.5"
          className="gaip-radar-ping"
        />
        <g className="gaip-radar-sweep">
          <path d="M32 32 L32 4 A28 28 0 0 1 56.25 18 Z" fill="url(#gaip-radar-grad)" />
          <line
            x1="32"
            y1="32"
            x2="32"
            y2="4"
            stroke="var(--sl-accent, #2563eb)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>
        <circle cx="32" cy="32" r="3" fill="var(--sl-accent, #2563eb)" />
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <strong style={{ fontSize: 13 }}>{label}</strong>
        <span style={{ fontSize: 12, opacity: 0.74 }}>
          Đang đối chiếu báo chí Tier 1–3 và mạng xã hội theo thời gian thực...
        </span>
      </div>
    </div>
  )
}

export interface SpinnerIconProps {
  size?: number
}

export function SpinnerIcon({ size = 13 }: SpinnerIconProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="gaip-spinner"
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.24" strokeWidth="2" />
      <path
        d="M8 2 A6 6 0 0 1 14 8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}
