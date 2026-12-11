import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimatedNumber } from '../src/client/components/Motion.tsx'
import {
  AiWorking,
  ChangeBadge,
  ProgressBar,
  Reveal,
  slideDirection,
  SlideIndicator,
} from '../src/client/components/Transitions.tsx'
import { MOTION_CSS } from '../src/client/motion-styles.ts'
import { DASHBOARD_CSS } from '../src/client/styles.ts'

const h = React.createElement

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('motion layer', () => {
  it('is appended last so it overrides the base motion rules', () => {
    expect(DASHBOARD_CSS.trimEnd().endsWith(MOTION_CSS.trimEnd())).toBe(true)
  })

  it('never retains an entrance transform that would block hover lift', () => {
    expect(MOTION_CSS).not.toMatch(/animation:[^;]*\bboth\b/)
  })

  it('switches animation off for reduced motion, including the toast outside the dashboard root', () => {
    const reduced = MOTION_CSS.slice(MOTION_CSS.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toContain('.gaip-sl-root *')
    expect(reduced).toContain('.gaip-sl-toast-host *')
    expect(reduced).toContain('animation: none !important')
  })

  it('slides back only when moving to an earlier position', () => {
    expect(slideDirection(2, 0)).toBe('back')
    expect(slideDirection(0, 2)).toBe('forward')
  })
})

describe('count-up', () => {
  it('starts from zero on first display in a browser that can animate', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    expect(renderToStaticMarkup(h(AnimatedNumber, { value: 82 }))).toBe('<span>0</span>')
  })

  it('shows the value at once under reduced motion', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    expect(renderToStaticMarkup(h(AnimatedNumber, { value: 82 }))).toBe('<span>82</span>')
  })
})

describe('motion components', () => {
  it('renders revealed content only while open', () => {
    expect(renderToStaticMarkup(h(Reveal, { open: true }, 'nội dung'))).toContain(
      'data-state="open"',
    )
    expect(renderToStaticMarkup(h(Reveal, { open: false }, 'nội dung'))).toBe('')
  })

  it('exposes checklist progress and clamps the fill', () => {
    const html = renderToStaticMarkup(h(ProgressBar, { done: 1, total: 4, label: 'Tiến độ' }))
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('scaleX(0.25)')
    expect(renderToStaticMarkup(h(ProgressBar, { done: 0, total: 0, label: 'Tiến độ' }))).toBe('')
  })

  it('keeps the sliding indicator invisible until measured', () => {
    expect(renderToStaticMarkup(h(SlideIndicator, { variant: 'pill' }))).toContain('opacity:0')
  })

  it('announces AI work to assistive technology', () => {
    expect(renderToStaticMarkup(h(AiWorking, { label: 'AI đang soạn' }))).toContain('role="status"')
  })
})

describe('status badge', () => {
  it('does not pop on first display', () => {
    const html = renderToStaticMarkup(h(ChangeBadge, { value: 'new', className: 'x' }, 'Mới'))
    expect(html).toBe('<span class="x">Mới</span>')
  })
})
