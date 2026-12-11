/**
 * Motion layer appended after the base dashboard stylesheet, so its rules override the base ones.
 * Entrance animations use `backwards` fill: a retained transform would block hover lift and press.
 */
export const MOTION_CSS = `
/* ===== MOTION LAYER BEGIN ===== */
.gaip-sl-root {
  overflow-x: hidden;
}

/* Stagger position, read as --gaip-n by the entrance animations below. */
.gaip-sl-root :nth-child(1) { --gaip-n: 0; }
.gaip-sl-root :nth-child(2) { --gaip-n: 1; }
.gaip-sl-root :nth-child(3) { --gaip-n: 2; }
.gaip-sl-root :nth-child(4) { --gaip-n: 3; }
.gaip-sl-root :nth-child(5) { --gaip-n: 4; }
.gaip-sl-root :nth-child(6) { --gaip-n: 5; }
.gaip-sl-root :nth-child(7) { --gaip-n: 6; }
.gaip-sl-root :nth-child(8) { --gaip-n: 7; }
.gaip-sl-root :nth-child(9) { --gaip-n: 8; }
.gaip-sl-root :nth-child(n+10) { --gaip-n: 9; }

@keyframes gaip-rise {
  from { opacity: 0; transform: translateY(22px) scale(0.975); }
}

.gaip-view > *,
.gaip-sl-kpi-grid > *,
.gaip-sl-charts-grid > *,
.gaip-sl-two-col > *,
.gaip-sl-list > *,
.gaip-sl-table tbody tr,
.gaip-stagger-item {
  animation: gaip-rise 520ms var(--gaip-ease-out) backwards;
  animation-delay: calc(var(--gaip-n, 0) * 65ms);
}

/* Directional content transitions for tabs, sub-tabs, selection and paging. */
@keyframes gaip-slide-forward {
  from { opacity: 0; transform: translateX(48px); }
}

@keyframes gaip-slide-back {
  from { opacity: 0; transform: translateX(-48px); }
}

.gaip-tab-panel,
.gaip-slide {
  animation: gaip-slide-forward 420ms var(--gaip-ease-out) backwards;
}

.gaip-tab-panel[data-dir='back'],
.gaip-slide[data-dir='back'] {
  animation-name: gaip-slide-back;
}

/* Placeholders never run an entrance or lift: only the content that replaces them moves. */
.gaip-sl-root [data-gaip-skeleton],
.gaip-sl-root [data-gaip-skeleton] :is(.gaip-sl-list, .gaip-sl-kpi-grid, .gaip-sl-charts-grid) > *,
.gaip-sl-root .gaip-sl-list[data-gaip-skeleton] > *,
.gaip-sl-root [data-gaip-skeleton] tr {
  animation: none;
}

.gaip-sl-root [data-gaip-skeleton] .gaip-sl-card:hover,
.gaip-sl-root [data-gaip-skeleton] .gaip-sl-item:hover {
  transform: none;
  box-shadow: none;
}

.gaip-sl-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Sliding indicators. */
.gaip-tab-indicator {
  height: 3px;
  transition:
    transform 420ms var(--gaip-ease-spring),
    width 420ms var(--gaip-ease-spring);
}

.gaip-sl-subtabs,
.gaip-sl-pillgroup {
  position: relative;
}

.gaip-sl-pillgroup {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.gaip-pill-indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 7px;
  pointer-events: none;
  background: var(--sl-accent-solid);
  transition:
    transform 400ms var(--gaip-ease-spring),
    width 400ms var(--gaip-ease-spring);
}

.gaip-sl-pillgroup > .gaip-pill-indicator {
  border-radius: var(--sl-radius-sm);
  background: var(--sl-accent-bg);
  border: 1px solid var(--sl-accent);
}

.gaip-sl-subtab,
.gaip-sl-pillgroup > button {
  position: relative;
  z-index: 1;
}

.gaip-sl-subtabs[data-has-indicator='true'] > .gaip-sl-subtab[data-active='true'],
.gaip-sl-pillgroup[data-has-indicator='true'] > .gaip-sl-btn-active {
  background: transparent;
  border-color: transparent;
}

/* Hover lift and press feedback. */
.gaip-sl-kpi-grid > .gaip-sl-card:hover {
  transform: translateY(-5px);
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.14);
  border-color: var(--sl-accent-border);
}

.gaip-sl-charts-grid > .gaip-sl-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.11);
}

.gaip-sl-item {
  transition:
    transform 200ms var(--gaip-ease-out),
    border-color 200ms ease,
    background-color 200ms ease,
    box-shadow 200ms ease;
}

.gaip-sl-item:hover {
  transform: translateY(-3px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.11);
}

.gaip-sl-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 5px 12px rgba(0, 0, 0, 0.13);
}

.gaip-sl-btn:active:not(:disabled),
.gaip-sl-subtab:active,
.gaip-sl-tab:active {
  transform: scale(0.93);
  box-shadow: none;
  transition-duration: 60ms;
}

.gaip-sl-item[data-selected] {
  cursor: pointer;
}

.gaip-sl-item[data-selected]:active {
  transform: scale(0.98);
}

/* Charts: stacked bars grow from the baseline, then the trend line draws across. */
.gaip-chart-bar {
  animation: gaip-bar-grow 750ms var(--gaip-ease-spring) backwards;
  animation-delay: calc(150ms + var(--gaip-i, 0) * 55ms);
}

.gaip-chart-line {
  stroke-width: 2.5px;
  animation: gaip-line-draw 1200ms cubic-bezier(0.45, 0, 0.25, 1) 450ms backwards;
}

@keyframes gaip-spike-scale {
  from { opacity: 0.85; transform: scale(1); }
  to { opacity: 0; transform: scale(3); }
}

.gaip-spike-ring {
  transform-box: fill-box;
  transform-origin: center;
  animation: gaip-spike-scale 1.6s var(--gaip-ease-out) infinite;
}

@keyframes gaip-wipe-in {
  from { clip-path: inset(0 100% 0 0); }
  to { clip-path: inset(0 0 0 0); }
}

.gaip-sl-sentiment-bar {
  height: 12px;
  animation: gaip-wipe-in 1100ms var(--gaip-ease-out) 200ms backwards;
}

.gaip-sentiment-seg {
  transition: width 700ms var(--gaip-ease-out);
}

/* Checklist progress. */
.gaip-progress {
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--sl-surface-hover);
  border: 1px solid var(--sl-border);
  margin-top: 4px;
  flex-shrink: 0;
}

.gaip-progress-fill {
  height: 100%;
  background: var(--sl-accent-solid);
  transform-origin: left;
  transition: transform 600ms var(--gaip-ease-out), background-color 300ms ease;
  animation: gaip-progress-in 900ms var(--gaip-ease-out) 250ms backwards;
}

.gaip-progress[data-complete='true'] .gaip-progress-fill {
  background: #10b981;
}

@keyframes gaip-progress-in {
  from { transform: scaleX(0); }
}

.gaip-check-box[data-checked='true'] {
  animation: gaip-badge-pop 420ms var(--gaip-ease-spring);
}

/* Expand and collapse. */
@keyframes gaip-reveal-in {
  from { grid-template-rows: 0fr; opacity: 0; }
  to { grid-template-rows: 1fr; opacity: 1; }
}

@keyframes gaip-reveal-out {
  from { grid-template-rows: 1fr; opacity: 1; }
  to { grid-template-rows: 0fr; opacity: 0; }
}

.gaip-reveal {
  display: grid;
  grid-template-rows: 1fr;
  flex-shrink: 0;
}

.gaip-reveal[data-state='open'] {
  animation: gaip-reveal-in 380ms var(--gaip-ease-out) backwards;
}

.gaip-reveal[data-state='closing'] {
  pointer-events: none;
  animation: gaip-reveal-out 260ms ease-in forwards;
}

.gaip-reveal-inner {
  min-height: 0;
  overflow: clip;
  overflow-clip-margin: 8px;
}

.gaip-reveal[data-state='closing'] > .gaip-reveal-inner {
  overflow: hidden;
}

@keyframes gaip-drawer-in {
  from { opacity: 0; transform: translateY(-14px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.gaip-drawer {
  animation: gaip-drawer-in 380ms var(--gaip-ease-out) backwards;
}

@keyframes gaip-pop-in {
  from { opacity: 0; transform: scale(0.8); }
  to { opacity: 1; transform: scale(1); }
}

.gaip-pop-in {
  animation: gaip-pop-in 440ms var(--gaip-ease-spring) backwards;
}

/* Toasts, notices and status badges. */
@keyframes gaip-toast-in {
  from { opacity: 0; transform: translateY(-14px) scale(0.96); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.gaip-sl-notice {
  animation: gaip-toast-in 380ms var(--gaip-ease-spring) backwards;
}

@keyframes gaip-toast-slide-in {
  from { opacity: 0; transform: translateX(110%); }
  to { opacity: 1; transform: translateX(0); }
}

@keyframes gaip-toast-slide-out {
  to { opacity: 0; transform: translateX(110%); }
}

.gaip-toast-card {
  animation: gaip-toast-slide-in 560ms var(--gaip-ease-spring) backwards;
}

.gaip-toast-card[data-leaving='true'] {
  pointer-events: none !important;
  animation: gaip-toast-slide-out 260ms ease-in forwards;
}

@keyframes gaip-badge-pop {
  0% { transform: scale(0.6); }
  60% { transform: scale(1.18); }
  100% { transform: scale(1); }
}

.gaip-badge-swap {
  display: inline-flex;
  animation: gaip-badge-pop 480ms var(--gaip-ease-out) backwards;
}

/* AI at work: sheen on every busy button and a labelled status strip. */
.gaip-sl-btn:has(> .gaip-spinner) {
  position: relative;
  overflow: hidden;
  opacity: 1;
}

.gaip-sl-btn:has(> .gaip-spinner)::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(105deg, transparent 30%, rgba(125, 180, 255, 0.45) 50%, transparent 70%);
  animation: gaip-sheen 1.1s linear infinite;
}

@keyframes gaip-sheen {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}

.gaip-ai-working {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--sl-radius-sm);
  border: 1px solid var(--sl-accent-border);
  background: var(--sl-accent-bg);
  color: var(--sl-accent);
  font-size: 12.5px;
}

.gaip-ai-working::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(105deg, transparent 25%, rgba(125, 180, 255, 0.3) 50%, transparent 75%);
  animation: gaip-sheen 1.5s linear infinite;
}

@keyframes gaip-spark {
  0%, 100% { transform: scale(0.8) rotate(0deg); opacity: 0.6; }
  50% { transform: scale(1.35) rotate(90deg); opacity: 1; }
}

.gaip-ai-spark {
  display: inline-block;
  font-size: 16px;
  animation: gaip-spark 1.4s ease-in-out infinite;
}

.gaip-ai-dots {
  display: inline-flex;
  gap: 4px;
}

.gaip-ai-dots > span {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  animation: gaip-dot 1s ease-in-out infinite;
}

.gaip-ai-dots > span:nth-child(2) { animation-delay: 140ms; }
.gaip-ai-dots > span:nth-child(3) { animation-delay: 280ms; }

@keyframes gaip-dot {
  0%, 60%, 100% { transform: translateY(0); opacity: 0.45; }
  30% { transform: translateY(-5px); opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .gaip-sl-root *,
  .gaip-sl-root *::before,
  .gaip-sl-root *::after,
  .gaip-sl-toast-host *,
  .gaip-sl-toast-host *::after {
    animation: none !important;
    transition-duration: 0.01ms !important;
  }

  .gaip-sl-root .gaip-sl-card:hover,
  .gaip-sl-root .gaip-sl-item:hover,
  .gaip-sl-root .gaip-sl-item:active,
  .gaip-sl-root .gaip-sl-btn:hover,
  .gaip-sl-root .gaip-sl-btn:active,
  .gaip-sl-root .gaip-sl-tab:active,
  .gaip-sl-root .gaip-sl-subtab:active,
  .gaip-sl-toast-host .gaip-sl-btn:hover,
  .gaip-sl-toast-host .gaip-sl-btn:active {
    transform: none !important;
  }
}
/* ===== MOTION LAYER END ===== */
`
