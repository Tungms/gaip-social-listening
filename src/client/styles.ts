export const STYLE_ELEMENT_ID = 'gaip-social-listening-styles'

export const DASHBOARD_CSS = `
:root {
  --gaip-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --gaip-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
}

.gaip-sl-root {
  --gaip-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --gaip-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --sl-bg: var(--dsw-bg-primary, var(--dsw-surface-base, transparent));
  --sl-surface: var(--dsw-bg-secondary, var(--dsw-surface-raised, rgba(128, 128, 128, 0.06)));
  --sl-surface-hover: var(--dsw-bg-tertiary, rgba(128, 128, 128, 0.1));
  --sl-border: var(--dsw-border-subtle, var(--dsw-border-default, rgba(128, 128, 128, 0.22)));
  --sl-border-strong: var(--dsw-border-strong, rgba(128, 128, 128, 0.36));
  --sl-fg: var(--dsw-text-primary, inherit);
  --sl-fg-muted: var(--dsw-text-secondary, rgba(128, 128, 128, 0.85));
  --sl-accent: var(--dsw-accent-primary, #2563eb);
  --sl-accent-soft: rgba(37, 99, 235, 0.12);
  --sl-danger: #dc2626;
  --sl-warn: #d97706;
  --sl-ok: #059669;
  --sl-radius: 12px;
  --sl-radius-sm: 8px;

  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  color: var(--sl-fg);
  background: var(--sl-bg);
  font-size: 13px;
  line-height: 1.5;
  padding: 16px 24px 32px calc(max(24px, var(--dsh-frame-leading-clearance, 24px)));
}

.gaip-sl-root *,
.gaip-sl-root *::before,
.gaip-sl-root *::after {
  box-sizing: border-box;
}

.gaip-sl-container {
  max-width: 1360px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.gaip-sl-topbar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.gaip-sl-title-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gaip-sl-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.gaip-sl-subtitle {
  font-size: 12.5px;
  opacity: 0.78;
}

.gaip-sl-actions-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gaip-sl-tabs {
  position: relative;
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--sl-border);
  padding-bottom: 0;
  overflow-x: auto;
}

.gaip-tab-indicator {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  border-radius: 999px;
  background: var(--sl-accent);
  pointer-events: none;
  transition:
    transform 240ms var(--gaip-ease-out),
    width 240ms var(--gaip-ease-out),
    opacity 180ms ease;
}

.gaip-sl-tab {
  appearance: none;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--sl-fg);
  opacity: 0.72;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: opacity 150ms ease, border-color 150ms ease, color 150ms ease;
}

.gaip-sl-tab:hover {
  opacity: 0.96;
}

.gaip-sl-tab[data-active='true'] {
  opacity: 1;
  border-bottom-color: var(--sl-accent);
  color: var(--sl-accent);
}

.gaip-sl-tabs[data-has-indicator='true'] .gaip-sl-tab[data-active='true'] {
  border-bottom-color: transparent;
}

.gaip-sl-subtabs {
  display: inline-flex;
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--sl-border);
  background: var(--sl-surface);
  flex-wrap: wrap;
}

.gaip-sl-subtab {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--sl-fg);
  padding: 6px 12px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  opacity: 0.76;
  transition:
    background 180ms var(--gaip-ease-out),
    color 180ms ease,
    opacity 150ms ease,
    transform 120ms var(--gaip-ease-out);
}

.gaip-sl-subtab:hover {
  opacity: 0.96;
}

.gaip-sl-subtab:active {
  transform: scale(0.98);
}

.gaip-sl-subtab[data-active='true'] {
  opacity: 1;
  background: var(--sl-accent);
  color: #ffffff;
}

.gaip-sl-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 12px;
}

.gaip-sl-card,
.gaip-card {
  border: 1px solid var(--sl-border);
  border-radius: var(--sl-radius);
  background: var(--sl-surface);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition:
    transform 160ms var(--gaip-ease-out),
    border-color 160ms ease,
    box-shadow 160ms ease;
}

.gaip-sl-kpi-grid .gaip-sl-card:hover,
.gaip-card:hover {
  transform: translateY(-1px);
  border-color: var(--sl-border-strong);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.07);
}

.gaip-sl-kpi-label {
  font-size: 12px;
  opacity: 0.75;
  font-weight: 500;
}

.gaip-sl-kpi-value {
  font-size: 26px;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;
}

.gaip-sl-kpi-hint {
  font-size: 11.5px;
  opacity: 0.72;
}

.gaip-sl-charts-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
  gap: 12px;
}

@media (max-width: 900px) {
  .gaip-sl-charts-grid {
    grid-template-columns: 1fr;
  }
}

.gaip-sl-two-col {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

@media (max-width: 960px) {
  .gaip-sl-two-col {
    grid-template-columns: 1fr;
  }
}

.gaip-sl-filter-bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  padding: 10px 12px;
  border-radius: var(--sl-radius);
  border: 1px solid var(--sl-border);
  background: var(--sl-surface);
}

.gaip-sl-input,
.gaip-sl-select,
.gaip-sl-textarea {
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background: transparent;
  color: inherit;
  padding: 6px 10px;
  font-size: 12.5px;
  font-family: inherit;
}

.gaip-sl-textarea {
  width: 100%;
  min-height: 72px;
  resize: vertical;
}

.gaip-sl-btn,
.gaip-btn {
  appearance: none;
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background: transparent;
  color: inherit;
  padding: 6px 12px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  transition:
    transform 120ms var(--gaip-ease-out),
    background 150ms ease,
    border-color 150ms ease,
    filter 150ms ease;
}

.gaip-sl-btn:hover:not(:disabled),
.gaip-btn:hover:not(:disabled) {
  background: var(--sl-surface-hover);
}

.gaip-sl-btn:active:not(:disabled),
.gaip-btn:active:not(:disabled) {
  transform: scale(0.98);
}

.gaip-sl-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.gaip-sl-btn-primary {
  background: var(--sl-accent);
  border-color: var(--sl-accent);
  color: #ffffff;
}

.gaip-sl-btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  background: var(--sl-accent);
}

.gaip-sl-btn-danger {
  border-color: rgba(220, 38, 38, 0.45);
  color: #dc2626;
  background: rgba(220, 38, 38, 0.08);
}

.gaip-sl-btn-sm {
  padding: 4px 9px;
  font-size: 11.5px;
}

.gaip-sl-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid transparent;
  white-space: nowrap;
}

.gaip-sl-storage-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  border: 1px solid var(--sl-border);
  background: var(--sl-surface);
}

.gaip-sl-notice {
  padding: 9px 12px;
  border-radius: var(--sl-radius-sm);
  font-size: 12.5px;
  border: 1px solid var(--sl-border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  animation: gaip-toast-in 240ms var(--gaip-ease-spring) both;
}

.gaip-sl-notice[data-tone='error'] {
  border-color: rgba(220, 38, 38, 0.45);
  background: rgba(239, 68, 68, 0.1);
  color: #b91c1c;
}

.gaip-sl-notice[data-tone='ok'] {
  border-color: rgba(5, 150, 105, 0.4);
  background: rgba(16, 185, 129, 0.1);
  color: #047857;
}

.gaip-sl-notice[data-tone='info'] {
  border-color: rgba(37, 99, 235, 0.35);
  background: rgba(37, 99, 235, 0.08);
}

.gaip-sl-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gaip-sl-item {
  border: 1px solid var(--sl-border);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: transparent;
  transition:
    transform 160ms var(--gaip-ease-out),
    border-color 160ms ease,
    background 160ms ease,
    box-shadow 160ms ease;
}

.gaip-sl-item:hover {
  border-color: var(--sl-border-strong);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
}

.gaip-sl-item[data-selected='true'] {
  border-color: var(--sl-accent);
  background: var(--sl-accent-soft);
}

.gaip-sl-meta-row {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  font-size: 11.5px;
}

.gaip-sl-accordion-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.gaip-sl-accordion-trigger {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 4px 6px;
  margin: -4px -6px;
  border-radius: var(--sl-radius-sm);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  flex: 1;
  text-align: left;
  font: inherit;
  font-size: 13px;
  user-select: none;
  transition: background 0.15s ease;
}

.gaip-sl-accordion-trigger:hover {
  background: var(--sl-surface-hover);
}

.gaip-sl-accordion-trigger:focus-visible {
  outline: 2px solid var(--sl-accent);
  outline-offset: 2px;
}

.gaip-sl-accordion-chevron,
.gaip-accordion-chevron {
  display: inline-block;
  width: 12px;
  text-align: center;
  font-size: 11px;
  line-height: 1;
  opacity: 0.72;
  flex-shrink: 0;
  transition: transform 220ms var(--gaip-ease-out), opacity 180ms ease;
}

.gaip-accordion-chevron[data-open='true'] {
  transform: rotate(90deg);
}

.gaip-sl-accordion-chevron[data-collapsed='true'] {
  transform: translateX(1px);
  opacity: 0.88;
}

.gaip-collapsible {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition:
    grid-template-rows 260ms var(--gaip-ease-out),
    opacity 220ms ease;
}

.gaip-collapsible[data-open='false'] {
  grid-template-rows: 0fr;
  opacity: 0;
}

.gaip-collapsible-inner {
  overflow: hidden;
  min-height: 0;
}

.gaip-sl-link {
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.gaip-sl-table-wrap {
  width: 100%;
  overflow-x: auto;
}

.gaip-sl-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.gaip-sl-table th,
.gaip-sl-table td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--sl-border);
}

.gaip-sl-table th {
  font-weight: 600;
  opacity: 0.82;
  white-space: nowrap;
}

.gaip-sl-empty {
  border: 1px dashed var(--sl-border-strong);
  border-radius: var(--sl-radius);
  padding: 24px 16px;
  text-align: center;
  opacity: 0.78;
  font-size: 13px;
}

.gaip-sl-sidebar-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: #dc2626;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

.gaip-sl-toast-host {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 9999;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 380px;
}

.gaip-sl-toast-box {
  pointer-events: auto;
  border-radius: 12px;
  border: 1px solid rgba(220, 38, 38, 0.45);
  background: var(--dsw-bg-elevated, var(--dsw-bg-primary, #1f2937));
  color: var(--dsw-text-primary, #f9fafb);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12.5px;
}

.gaip-sl-draft-box {
  border: 1px solid var(--sl-border);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--sl-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gaip-sl-pre {
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.55;
}

/* === v0.4.0 Motion Design System === */

@keyframes gaip-pulse-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.52);
  }
  70% {
    box-shadow: 0 0 0 6px rgba(16, 185, 129, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(16, 185, 129, 0);
  }
}

.gaip-live-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #10b981;
  animation: gaip-pulse-ring 2.2s var(--gaip-ease-out) infinite;
  flex-shrink: 0;
}

.gaip-live-dot[data-mode='local'] {
  background: #3b82f6;
  animation: none;
}

@keyframes gaip-crisis-beacon {
  0% {
    box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.5);
  }
  70% {
    box-shadow: 0 0 0 7px rgba(220, 38, 38, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(220, 38, 38, 0);
  }
}

.gaip-crisis-beacon {
  animation: gaip-crisis-beacon 2s var(--gaip-ease-out) infinite;
}

@keyframes gaip-tab-enter {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-tab-panel {
  animation: gaip-tab-enter 220ms var(--gaip-ease-out) both;
}

@keyframes gaip-stagger-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-stagger-item {
  animation: gaip-stagger-in 240ms var(--gaip-ease-out) both;
  animation-delay: calc(min(var(--gaip-i, 0), 10) * 32ms);
}

@keyframes gaip-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.gaip-skeleton {
  border-radius: var(--sl-radius-sm, 8px);
  background: linear-gradient(
    90deg,
    rgba(128, 128, 128, 0.11) 25%,
    rgba(128, 128, 128, 0.24) 50%,
    rgba(128, 128, 128, 0.11) 75%
  );
  background-size: 200% 100%;
  animation: gaip-shimmer 1.5s linear infinite;
}

@keyframes gaip-radar-sweep {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes gaip-radar-ping {
  0% {
    transform: scale(0.35);
    opacity: 0.75;
  }
  100% {
    transform: scale(1.15);
    opacity: 0;
  }
}

.gaip-radar-sweep {
  transform-origin: center;
  transform-box: view-box;
  animation: gaip-radar-sweep 1.8s linear infinite;
}

.gaip-radar-ping {
  transform-origin: center;
  transform-box: view-box;
  animation: gaip-radar-ping 1.8s var(--gaip-ease-out) infinite;
}

@keyframes gaip-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.gaip-spinner {
  display: inline-block;
  animation: gaip-spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes gaip-ai-bar {
  0% {
    background-position: 0% 50%;
  }
  100% {
    background-position: 200% 50%;
  }
}

.gaip-ai-bar {
  position: relative;
  overflow: hidden;
}

.gaip-ai-bar::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2.5px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--sl-accent, #2563eb) 35%,
    #14b8a6 65%,
    transparent 100%
  );
  background-size: 200% 100%;
  animation: gaip-ai-bar 1.2s linear infinite;
}

@keyframes gaip-bar-grow {
  from {
    transform: scaleY(0);
  }
  to {
    transform: scaleY(1);
  }
}

.gaip-chart-bar {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: gaip-bar-grow 420ms var(--gaip-ease-out) both;
  animation-delay: calc(min(var(--gaip-i, 0), 14) * 26ms);
}

@keyframes gaip-line-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}

.gaip-chart-line {
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
  animation: gaip-line-draw 680ms var(--gaip-ease-out) both;
}

@keyframes gaip-spike-pulse {
  0% {
    r: 4;
    opacity: 0.72;
  }
  100% {
    r: 10;
    opacity: 0;
  }
}

.gaip-spike-ring {
  animation: gaip-spike-pulse 1.8s var(--gaip-ease-out) infinite;
}

.gaip-sentiment-seg {
  transition:
    width 450ms var(--gaip-ease-out),
    x 450ms var(--gaip-ease-out);
}

@keyframes gaip-pop-in {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.gaip-pop-in {
  animation: gaip-pop-in 240ms var(--gaip-ease-spring) both;
}

@keyframes gaip-flash-up {
  0% {
    text-shadow: 0 0 0 rgba(16, 185, 129, 0);
    background-color: rgba(16, 185, 129, 0.22);
  }
  100% {
    text-shadow: 0 0 0 rgba(16, 185, 129, 0);
    background-color: transparent;
  }
}

@keyframes gaip-flash-down {
  0% {
    text-shadow: 0 0 0 rgba(239, 68, 68, 0);
    background-color: rgba(239, 68, 68, 0.22);
  }
  100% {
    text-shadow: 0 0 0 rgba(239, 68, 68, 0);
    background-color: transparent;
  }
}

.gaip-flash-up {
  border-radius: 6px;
  animation: gaip-flash-up 700ms var(--gaip-ease-out) both;
}

.gaip-flash-down {
  border-radius: 6px;
  animation: gaip-flash-down 700ms var(--gaip-ease-out) both;
}

.gaip-checklist-item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 0 8px;
  border-bottom: 1px solid var(--sl-border);
  transition: background 160ms ease;
}

.gaip-check-label {
  position: relative;
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 12.5px;
  cursor: pointer;
  flex: 1 1 240px;
}

.gaip-check-input {
  position: absolute;
  opacity: 0;
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  cursor: pointer;
}

.gaip-check-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  border-radius: 4px;
  border: 1.5px solid var(--sl-border-strong);
  background: transparent;
  flex-shrink: 0;
  transition:
    background 160ms var(--gaip-ease-out),
    border-color 160ms var(--gaip-ease-out),
    transform 140ms var(--gaip-ease-spring);
}

.gaip-check-input:focus-visible + .gaip-check-box {
  outline: 2px solid var(--sl-accent);
  outline-offset: 2px;
}

.gaip-check-box[data-checked='true'] {
  background: var(--sl-ok, #059669);
  border-color: var(--sl-ok, #059669);
  transform: scale(1.04);
}

.gaip-check-tick {
  stroke-dasharray: 20;
  stroke-dashoffset: 20;
  transition: stroke-dashoffset 220ms var(--gaip-ease-out);
}

.gaip-check-box[data-checked='true'] .gaip-check-tick {
  stroke-dashoffset: 0;
}

.gaip-check-text {
  background-image: linear-gradient(currentColor, currentColor);
  background-repeat: no-repeat;
  background-position: 0 55%;
  background-size: 0% 1.25px;
  transition:
    background-size 220ms var(--gaip-ease-out),
    opacity 180ms ease;
}

.gaip-check-text[data-done='true'] {
  background-size: 100% 1.25px;
  opacity: 0.68;
}

@keyframes gaip-drawer-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-drawer {
  animation: gaip-drawer-in 210ms var(--gaip-ease-out) both;
}

@keyframes gaip-toast-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.97);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.gaip-toast-card {
  animation: gaip-toast-in 280ms var(--gaip-ease-spring) both;
}

@media (prefers-reduced-motion: reduce) {
  .gaip-live-dot,
  .gaip-crisis-beacon,
  .gaip-tab-panel,
  .gaip-stagger-item,
  .gaip-skeleton,
  .gaip-radar-sweep,
  .gaip-radar-ping,
  .gaip-spinner,
  .gaip-ai-bar::before,
  .gaip-chart-bar,
  .gaip-chart-line,
  .gaip-spike-ring,
  .gaip-pop-in,
  .gaip-flash-up,
  .gaip-flash-down,
  .gaip-drawer,
  .gaip-toast-card,
  .gaip-sl-notice {
    animation: none !important;
  }

  .gaip-tab-indicator,
  .gaip-sl-tab,
  .gaip-sl-subtab,
  .gaip-sl-card,
  .gaip-card,
  .gaip-sl-item,
  .gaip-sl-btn,
  .gaip-btn,
  .gaip-sl-accordion-chevron,
  .gaip-accordion-chevron,
  .gaip-collapsible,
  .gaip-sentiment-seg,
  .gaip-check-box,
  .gaip-check-tick,
  .gaip-check-text {
    transition-duration: 0.01ms !important;
  }
}
`

export function mountDashboardStyles(): () => void {
  if (typeof document === 'undefined' || !document.head) {
    return () => {}
  }
  const existing = document.getElementById(STYLE_ELEMENT_ID)
  if (existing) {
    existing.textContent = DASHBOARD_CSS
    return () => {
      existing.remove()
    }
  }
  const el = document.createElement('style')
  el.id = STYLE_ELEMENT_ID
  el.textContent = DASHBOARD_CSS
  document.head.appendChild(el)
  return () => {
    el.remove()
  }
}
