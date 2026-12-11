import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatedNumber } from './Motion.tsx'

export const REVEAL_EXIT_MS = 260

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export type SlideDirection = 'forward' | 'back'

/** Direction of travel between two positions of an ordered set (tabs, branches, pages). */
export function slideDirection(from: number, to: number): SlideDirection {
  return to < from ? 'back' : 'forward'
}

export interface RevealProps {
  open: boolean
  className?: string
  children?: React.ReactNode
}

/**
 * Expands its content on mount and keeps the last content on screen while it collapses.
 * The collapsing copy ignores pointer input, so closing never delays the next click.
 */
export function Reveal({ open, className, children }: RevealProps): React.ReactElement | null {
  const lastChildren = useRef<React.ReactNode>(children)
  if (open) lastChildren.current = children
  const [mounted, setMounted] = useState(open)

  useEffect(() => {
    if (open) {
      setMounted(true)
      return undefined
    }
    const timer = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : REVEAL_EXIT_MS)
    return () => clearTimeout(timer)
  }, [open])

  if (!open && !mounted) return null

  return (
    <div
      className={className ? `gaip-reveal ${className}` : 'gaip-reveal'}
      data-state={open ? 'open' : 'closing'}
      aria-hidden={open ? undefined : true}
    >
      <div className="gaip-reveal-inner">{open ? children : lastChildren.current}</div>
    </div>
  )
}

interface IndicatorBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Highlight that slides to the sibling marked `data-active="true"`.
 * `line` underlines it, `pill` sits behind it. Renders invisibly until measured.
 */
export function SlideIndicator({ variant }: { variant: 'line' | 'pill' }): React.ReactElement {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [box, setBox] = useState<IndicatorBox | null>(null)

  // No dependency list: the active sibling, its label or its badge can change on any parent render.
  useLayoutEffect(() => {
    const host = ref.current?.parentElement
    if (!host) return undefined
    const measure = () => {
      const active = host.querySelector<HTMLElement>(':scope > [data-active="true"]')
      if (!active) {
        delete host.dataset.hasIndicator
        setBox(null)
        return
      }
      host.dataset.hasIndicator = 'true'
      const next = {
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      }
      setBox((prev) =>
        prev &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next,
      )
    }
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  })

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={variant === 'line' ? 'gaip-tab-indicator' : 'gaip-pill-indicator'}
      style={
        box
          ? variant === 'line'
            ? { width: box.width, transform: `translateX(${box.x}px)` }
            : { width: box.width, height: box.height, transform: `translate(${box.x}px, ${box.y}px)` }
          : { opacity: 0 }
      }
    />
  )
}

export function ProgressBar({
  done,
  total,
  label,
}: {
  done: number
  total: number
  label: string
}): React.ReactElement | null {
  if (total <= 0) return null
  const ratio = Math.min(1, Math.max(0, done / total))
  return (
    <div
      className="gaip-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      data-complete={done >= total}
    >
      <div className="gaip-progress-fill" style={{ transform: `scaleX(${ratio})` }} />
    </div>
  )
}

export function AiWorking({ label }: { label: string }): React.ReactElement {
  return (
    <div className="gaip-ai-working" role="status" aria-live="polite">
      <span className="gaip-ai-spark" aria-hidden="true">✦</span>
      <strong>{label}</strong>
      <span className="gaip-ai-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
    </div>
  )
}

export interface CountTile {
  label: string
  value: number
  color?: string
}

export function CountTiles({ tiles }: { tiles: CountTile[] }): React.ReactElement {
  return (
    <div className="gaip-sl-kpi-grid">
      {tiles.map((tile) => (
        <div key={tile.label} className="gaip-sl-card">
          <div className="gaip-sl-kpi-label">{tile.label}</div>
          <div className="gaip-sl-kpi-value" style={tile.color ? { color: tile.color } : undefined}>
            <AnimatedNumber value={tile.value} durationMs={1000} />
          </div>
        </div>
      ))}
    </div>
  )
}

export interface ChangeBadgeProps {
  value: string | number | boolean
  className?: string
  style?: React.CSSProperties
  children?: React.ReactNode
}

/** Span that pops when `value` differs from the one it first showed, not on first display. */
export function ChangeBadge({
  value,
  className,
  style,
  children,
}: ChangeBadgeProps): React.ReactElement {
  const first = useRef(value)
  const changed = useRef(false)
  if (value !== first.current) changed.current = true
  const classes = [className, changed.current ? 'gaip-badge-swap' : ''].filter(Boolean).join(' ')
  return (
    <span key={String(value)} className={classes || undefined} style={style}>
      {children}
    </span>
  )
}
