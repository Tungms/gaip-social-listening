import { MOTION_CSS } from './motion-styles.ts'

export const STYLE_ELEMENT_ID = 'gaip-social-listening-styles'

export const DASHBOARD_CSS = `
:root,
.gaip-sl-root {
  --gaip-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --gaip-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --sl-ease-out: var(--gaip-ease-out);

  /* Light-mode defaults (WCAG AA >= 4.5:1) */
  --sl-bg: transparent;
  --sl-surface: rgba(15, 23, 42, 0.025);
  --sl-surface-hover: rgba(15, 23, 42, 0.045);
  --sl-control-bg: #ffffff;
  --sl-control-hover-bg: #f8fafc;
  --sl-option-bg: #ffffff;
  --sl-border: rgba(15, 23, 42, 0.12);
  --sl-border-strong: rgba(15, 23, 42, 0.2);
  --sl-border-hover: rgba(15, 23, 42, 0.34);
  --sl-text: inherit;
  --sl-fg: var(--sl-text);
  --sl-muted: rgba(15, 23, 42, 0.64);
  --sl-fg-muted: var(--sl-muted);
  --sl-accent: #1e40af;
  --sl-link: #1e3a8a;
  --sl-accent-solid: #2563eb;
  --sl-accent-bg: rgba(37, 99, 235, 0.1);
  --sl-accent-soft: var(--sl-accent-bg);
  --sl-accent-border: rgba(37, 99, 235, 0.28);
  --sl-focus-ring: rgba(37, 99, 235, 0.22);

  /* Semantic badge & status tokens — Light */
  --sl-ok: #065f46;
  --sl-ok-bg: rgba(16, 185, 129, 0.12);
  --sl-ok-border: rgba(16, 185, 129, 0.3);

  --sl-warn: #7c4a03;
  --sl-warn-bg: rgba(245, 158, 11, 0.14);
  --sl-warn-border: rgba(245, 158, 11, 0.32);

  --sl-orange: #9a3412;
  --sl-orange-bg: rgba(249, 115, 22, 0.14);
  --sl-orange-border: rgba(249, 115, 22, 0.32);

  --sl-danger: #991b1b;
  --sl-danger-bg: rgba(239, 68, 68, 0.12);
  --sl-danger-border: rgba(239, 68, 68, 0.32);

  --sl-info: #1e40af;
  --sl-info-bg: rgba(59, 130, 246, 0.12);
  --sl-info-border: rgba(59, 130, 246, 0.3);

  --sl-sky: #075985;
  --sl-sky-bg: rgba(14, 165, 233, 0.12);
  --sl-sky-border: rgba(14, 165, 233, 0.3);

  --sl-purple: #6b21a8;
  --sl-purple-bg: rgba(168, 85, 247, 0.14);
  --sl-purple-border: rgba(168, 85, 247, 0.34);

  --sl-neutral: #334155;
  --sl-neutral-bg: rgba(100, 116, 139, 0.12);
  --sl-neutral-border: rgba(100, 116, 139, 0.28);

  --sl-toast-bg: #ffffff;
  --sl-toast-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
  --sl-tooltip-bg: #ffffff;
  --sl-tooltip-fg: #0f172a;
  --sl-tooltip-muted: #475569;
  --sl-tooltip-border: rgba(15, 23, 42, 0.16);
  --sl-tooltip-shadow: 0 10px 26px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
  --sl-chart-hover-band: rgba(37, 99, 235, 0.08);
  --sl-chart-guide: rgba(37, 99, 235, 0.42);
  --sl-select-chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 16 16' fill='none'%3E%3Cpath d='M4 6l4 4 4-4' stroke='%2352525b' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");

  --sl-radius: 12px;
  --sl-radius-sm: 8px;
}

body[data-ds-dark-theme],
html[data-sg-style-dark],
.dark,
body[data-ds-dark-theme] .gaip-sl-root,
html[data-sg-style-dark] .gaip-sl-root,
.dark .gaip-sl-root {
  --sl-bg: transparent;
  --sl-surface: rgba(255, 255, 255, 0.035);
  --sl-surface-hover: rgba(255, 255, 255, 0.06);
  --sl-control-bg: #24221f;
  --sl-control-hover-bg: #2c2925;
  --sl-option-bg: #24221f;
  --sl-border: rgba(255, 255, 255, 0.13);
  --sl-border-strong: rgba(255, 255, 255, 0.22);
  --sl-border-hover: rgba(255, 255, 255, 0.36);
  --sl-text: inherit;
  --sl-fg: var(--sl-text);
  --sl-muted: rgba(255, 252, 245, 0.68);
  --sl-fg-muted: var(--sl-muted);
  --sl-accent: #93c5fd;
  --sl-link: #93c5fd;
  --sl-accent-solid: #2563eb;
  --sl-accent-bg: rgba(96, 165, 250, 0.16);
  --sl-accent-soft: var(--sl-accent-bg);
  --sl-accent-border: rgba(96, 165, 250, 0.36);
  --sl-focus-ring: rgba(96, 165, 250, 0.32);

  /* Semantic badge & status tokens — Dark (WCAG AA >= 4.5:1 on #191714) */
  --sl-ok: #34d399;
  --sl-ok-bg: rgba(16, 185, 129, 0.16);
  --sl-ok-border: rgba(52, 211, 153, 0.35);

  --sl-warn: #fbbf24;
  --sl-warn-bg: rgba(245, 158, 11, 0.18);
  --sl-warn-border: rgba(251, 191, 36, 0.38);

  --sl-orange: #fb923c;
  --sl-orange-bg: rgba(249, 115, 22, 0.18);
  --sl-orange-border: rgba(251, 146, 60, 0.38);

  --sl-danger: #fca5a5;
  --sl-danger-bg: rgba(239, 68, 68, 0.18);
  --sl-danger-border: rgba(248, 113, 113, 0.4);

  --sl-info: #93c5fd;
  --sl-info-bg: rgba(59, 130, 246, 0.18);
  --sl-info-border: rgba(147, 197, 253, 0.36);

  --sl-sky: #38bdf8;
  --sl-sky-bg: rgba(14, 165, 233, 0.18);
  --sl-sky-border: rgba(56, 189, 248, 0.36);

  --sl-purple: #d8b4fe;
  --sl-purple-bg: rgba(168, 85, 247, 0.2);
  --sl-purple-border: rgba(192, 132, 252, 0.4);

  --sl-neutral: #cbd5e1;
  --sl-neutral-bg: rgba(148, 163, 184, 0.18);
  --sl-neutral-border: rgba(148, 163, 184, 0.34);

  --sl-toast-bg: #24221f;
  --sl-toast-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  --sl-tooltip-bg: #1e1c19;
  --sl-tooltip-fg: #f8fafc;
  --sl-tooltip-muted: #cbd5e1;
  --sl-tooltip-border: rgba(255, 255, 255, 0.18);
  --sl-tooltip-shadow: 0 12px 28px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32);
  --sl-chart-hover-band: rgba(96, 165, 250, 0.14);
  --sl-chart-guide: rgba(147, 197, 253, 0.55);
  --sl-select-chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 16 16' fill='none'%3E%3Cpath d='M4 6l4 4 4-4' stroke='%23d4d4d8' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
}

.gaip-sl-root {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  color: var(--sl-text);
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

.gaip-sl-root input[type='checkbox']:not(.gaip-check-input) {
  accent-color: var(--sl-accent-solid);
  width: 15px;
  height: 15px;
  cursor: pointer;
  margin: 0;
  flex-shrink: 0;
}

.gaip-sl-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  cursor: pointer;
  user-select: none;
  min-height: 28px;
}

.gaip-sl-container {
  max-width: 1360px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  container-type: inline-size;
  container-name: sl-panel;
}

.gaip-sl-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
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
  color: var(--sl-muted);
}

.gaip-sl-muted {
  color: var(--sl-muted);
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
  gap: 2px;
  border-bottom: 1px solid var(--sl-border);
  padding-bottom: 0;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.gaip-sl-tabs::-webkit-scrollbar {
  display: none;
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
    transform 220ms var(--gaip-ease-out),
    width 220ms var(--gaip-ease-out),
    opacity 160ms ease;
}

.gaip-sl-tab {
  appearance: none;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--sl-muted);
  padding: 10px 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  transition: border-color 150ms ease, color 150ms ease;
}

.gaip-sl-tab:hover {
  color: var(--sl-text);
}

.gaip-sl-tab:focus-visible {
  outline: 2px solid var(--sl-accent);
  outline-offset: -2px;
  color: var(--sl-accent);
}

.gaip-sl-tab[data-active='true'] {
  border-bottom-color: var(--sl-accent);
  color: var(--sl-accent);
}

.gaip-sl-tabs[data-has-indicator='true'] .gaip-sl-tab[data-active='true'] {
  border-bottom-color: transparent;
}

@media (max-width: 640px) {
  .gaip-sl-tabs { flex-wrap: wrap; overflow: visible; }
  .gaip-sl-tabs .gaip-tab-indicator { display: none; }
  .gaip-sl-tabs[data-has-indicator='true'] .gaip-sl-tab[data-active='true'] { border-bottom-color: var(--sl-accent); }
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
  color: var(--sl-muted);
  padding: 6px 12px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background 160ms var(--gaip-ease-out),
    color 160ms ease,
    transform 120ms var(--gaip-ease-out);
}

.gaip-sl-subtab:hover {
  color: var(--sl-text);
  background: var(--sl-surface-hover);
}

.gaip-sl-subtab:active {
  transform: scale(0.98);
}

.gaip-sl-subtab[data-active='true'] {
  background: var(--sl-accent-solid);
  color: #ffffff;
}

.gaip-sl-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

@container sl-panel (max-width: 680px) {
  .gaip-sl-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container sl-panel (max-width: 400px) {
  .gaip-sl-kpi-grid {
    grid-template-columns: 1fr;
  }
}

@supports not (container-type: inline-size) {
  @media (max-width: 960px) {
    .gaip-sl-kpi-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 520px) {
    .gaip-sl-kpi-grid {
      grid-template-columns: 1fr;
    }
  }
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

.gaip-sl-kpi-grid .gaip-sl-card {
  padding: 13px 14px;
  gap: 6px;
}

.gaip-sl-kpi-grid .gaip-sl-card:hover,
.gaip-card:hover {
  transform: translateY(-1px);
  border-color: var(--sl-border-strong);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.07);
}

.gaip-sl-kpi-label {
  font-size: 12px;
  color: var(--sl-muted);
  font-weight: 500;
}

.gaip-sl-kpi-value {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.gaip-sl-kpi-hint {
  font-size: 11.5px;
  color: var(--sl-muted);
}

.gaip-sl-kpi-range {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--sl-text);
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}

.gaip-sl-scan-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}

.gaip-sl-scan-select {
  min-width: 118px;
}

.gaip-sl-triage-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}

.gaip-sl-triage-banner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--sl-accent-border);
  background-color: var(--sl-accent-bg);
}

.gaip-sl-triage-banner-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.gaip-sl-triage-progress-track {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background-color: var(--sl-border-subtle);
  overflow: hidden;
}

.gaip-sl-triage-progress-fill {
  height: 100%;
  border-radius: 999px;
  background-color: var(--sl-accent-solid);
  transition: width 240ms ease;
}

.gaip-sl-charts-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
  gap: 12px;
}

@container sl-panel (max-width: 720px) {
  .gaip-sl-charts-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 900px) {
  .gaip-sl-charts-grid {
    grid-template-columns: 1fr;
  }
}

.gaip-sl-two-col {
  display: grid;
  grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

@container sl-panel (max-width: 740px) {
  .gaip-sl-two-col {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 960px) {
  .gaip-sl-two-col {
    grid-template-columns: 1fr;
  }
}

.gaip-sl-critical-summary { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border: 1px solid var(--sl-danger-border); border-radius: var(--sl-radius-sm); background: var(--sl-danger-bg); color: var(--sl-danger); }
.gaip-sl-analytics > summary { cursor: pointer; padding: 10px 12px; border: 1px solid var(--sl-border); border-radius: var(--sl-radius-sm); font-weight: 500; }
.gaip-sl-analytics > summary:focus-visible { outline: 2px solid var(--sl-accent); outline-offset: 2px; }
.gaip-sl-analytics[open] > summary { margin-bottom: 12px; }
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

.gaip-sl-date-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--sl-border);
}

.gaip-sl-date-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: var(--sl-radius-sm);
  border: 1px solid var(--sl-border);
  background: var(--sl-control-bg);
  flex-wrap: wrap;
}

.gaip-sl-date-pill {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--sl-muted);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 150ms ease, color 150ms ease;
}

.gaip-sl-date-pill:hover {
  color: var(--sl-text);
  background: var(--sl-surface-hover);
}

.gaip-sl-date-pill:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--sl-focus-ring);
}

.gaip-sl-date-pill[data-active='true'] {
  background: var(--sl-accent-solid);
  color: #ffffff;
}

.gaip-sl-date-custom {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--sl-muted);
}

.gaip-sl-date-input {
  height: 30px;
  padding: 0 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.gaip-sl-report-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--sl-radius);
  border: 1px solid var(--sl-border);
  background: var(--sl-surface);
}

.gaip-sl-report-toolbar-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.gaip-sl-input {
  height: 34px;
  box-sizing: border-box;
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background-color: var(--sl-control-bg);
  color: var(--sl-text);
  color-scheme: inherit;
  padding: 0 11px;
  font-size: 13px;
  line-height: 1.25;
  font-family: inherit;
  transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
}

.gaip-sl-input::placeholder {
  color: var(--sl-muted);
  opacity: 0.9;
}

.gaip-sl-input:hover:not(:disabled) {
  border-color: var(--sl-border-hover);
}

.gaip-sl-input:focus-visible {
  outline: none;
  border-color: var(--sl-accent);
  box-shadow: 0 0 0 2px var(--sl-focus-ring);
}

.gaip-sl-input:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.gaip-sl-input-sm {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
}

.gaip-sl-select {
  appearance: none;
  -webkit-appearance: none;
  -moz-appearance: none;
  height: 34px;
  box-sizing: border-box;
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background-color: var(--sl-control-bg);
  background-image: var(--sl-select-chevron);
  background-repeat: no-repeat;
  background-position: right 10px center;
  background-size: 14px 14px;
  color: var(--sl-text);
  padding: 0 32px 0 11px;
  font-size: 13px;
  line-height: 1.25;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease;
}

.gaip-sl-select:hover:not(:disabled) {
  border-color: var(--sl-border-hover);
  background-color: var(--sl-control-hover-bg);
}

.gaip-sl-select:focus-visible {
  outline: none;
  border-color: var(--sl-accent);
  box-shadow: 0 0 0 2px var(--sl-focus-ring);
}

.gaip-sl-select:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.gaip-sl-select option {
  background-color: var(--sl-option-bg);
  color: var(--sl-text);
}

.gaip-sl-select-sm {
  height: 28px;
  font-size: 12px;
  padding: 0 28px 0 9px;
  background-position: right 8px center;
  background-size: 13px 13px;
}

.gaip-sl-textarea {
  width: 100%;
  min-height: 72px;
  resize: vertical;
  box-sizing: border-box;
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background-color: var(--sl-control-bg);
  color: var(--sl-text);
  padding: 8px 11px;
  font-size: 13px;
  line-height: 1.45;
  font-family: inherit;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.gaip-sl-textarea:hover:not(:disabled) {
  border-color: var(--sl-border-hover);
}

.gaip-sl-textarea:focus-visible {
  outline: none;
  border-color: var(--sl-accent);
  box-shadow: 0 0 0 2px var(--sl-focus-ring);
}

.gaip-sl-btn,
.gaip-btn {
  appearance: none;
  height: 34px;
  box-sizing: border-box;
  border: 1px solid var(--sl-border-strong);
  border-radius: var(--sl-radius-sm);
  background-color: var(--sl-control-bg);
  color: var(--sl-text);
  padding: 0 12px;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  line-height: 1.2;
  text-decoration: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  transition:
    transform 120ms var(--gaip-ease-out),
    background-color 150ms ease,
    border-color 150ms ease,
    color 150ms ease,
    box-shadow 150ms ease,
    filter 150ms ease;
}

.gaip-sl-btn:hover:not(:disabled),
.gaip-btn:hover:not(:disabled) {
  border-color: var(--sl-border-hover);
  background-color: var(--sl-control-hover-bg);
}

.gaip-sl-btn:focus-visible,
.gaip-btn:focus-visible {
  outline: none;
  border-color: var(--sl-accent);
  box-shadow: 0 0 0 2px var(--sl-focus-ring);
}

.gaip-sl-btn:active:not(:disabled),
.gaip-btn:active:not(:disabled) {
  transform: scale(0.98);
}

.gaip-sl-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.gaip-sl-pagination-gap {
  color: var(--sl-muted);
  padding: 0 2px;
}

.gaip-sl-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.gaip-sl-btn-primary {
  background-color: var(--sl-accent-solid);
  border-color: var(--sl-accent-solid);
  color: #ffffff;
}

.gaip-sl-btn-primary:hover:not(:disabled) {
  filter: brightness(1.07);
  background-color: var(--sl-accent-solid);
  border-color: var(--sl-accent-solid);
}

.gaip-sl-btn-danger {
  border-color: var(--sl-danger-border);
  color: var(--sl-danger);
  background-color: var(--sl-danger-bg);
}

.gaip-sl-btn-danger:hover:not(:disabled) {
  filter: brightness(1.05);
  border-color: var(--sl-danger);
  background-color: var(--sl-danger-bg);
}

.gaip-sl-btn-active {
  border-color: var(--sl-accent-border);
  background-color: var(--sl-accent-bg);
  color: var(--sl-accent);
}

.gaip-sl-btn-active:hover:not(:disabled) {
  border-color: var(--sl-accent);
  background-color: var(--sl-accent-bg);
}

.gaip-sl-btn-sm {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
}

.gaip-sl-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.35;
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
  animation: gaip-toast-in 200ms var(--gaip-ease-out) both;
}

.gaip-sl-notice[data-tone='error'] {
  border-color: var(--sl-danger-border);
  background: var(--sl-danger-bg);
  color: var(--sl-danger);
}

.gaip-sl-notice[data-tone='ok'] {
  border-color: var(--sl-ok-border);
  background: var(--sl-ok-bg);
  color: var(--sl-ok);
}

.gaip-sl-notice[data-tone='info'] {
  border-color: var(--sl-info-border);
  background: var(--sl-info-bg);
  color: var(--sl-info);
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
  overflow-wrap: anywhere;
  transition:
    transform 150ms var(--gaip-ease-out),
    border-color 150ms ease,
    background-color 150ms ease,
    box-shadow 150ms ease;
}

.gaip-sl-overview .gaip-sl-list { gap: 0; }
.gaip-sl-overview .gaip-sl-item {
  border: 0;
  border-bottom: 1px solid var(--sl-border);
  border-radius: 0;
  padding: 10px 2px;
  gap: 5px;
}

.gaip-sl-item:hover {
  border-color: var(--sl-border-strong);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
}

.gaip-sl-item[data-selected='true'] {
  border-color: var(--sl-accent);
  background-color: var(--sl-accent-bg);
}

.gaip-sl-meta-row {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  font-size: 11.5px;
}

.gaip-sl-wl-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gaip-sl-wl-form-row1 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.gaip-sl-wl-form-row2 {
  display: flex;
  gap: 8px;
  align-items: center;
}

.gaip-sl-wl-form-row2 .gaip-sl-input {
  flex: 1;
  min-width: 0;
}

@container sl-panel (max-width: 560px) {
  .gaip-sl-wl-form-row1 {
    grid-template-columns: 1fr;
  }
  .gaip-sl-wl-form-row2 {
    flex-wrap: wrap;
  }
}

.gaip-sl-wl-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 14px;
}

.gaip-sl-wl-info {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.gaip-sl-wl-actions {
  flex-shrink: 0;
  display: flex;
  gap: 6px;
  align-items: center;
}

.gaip-sl-sentiment-bar {
  width: 100%;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  display: flex;
  background: var(--sl-surface-hover);
  gap: 2px;
}

.gaip-sentiment-seg {
  height: 100%;
  min-width: 3px;
  cursor: pointer;
  outline: none;
  transition: width 420ms var(--sl-ease-out);
}

.gaip-sentiment-seg[data-active='true'],
.gaip-sentiment-seg:focus-visible {
  filter: brightness(1.1);
}

.gaip-chart-stage,
.gaip-sentiment-stage,
.gaip-qv-bars-stage {
  position: relative;
}

.gaip-chart-hit {
  cursor: pointer;
  outline: none;
}

.gaip-chart-hit:focus-visible {
  stroke: var(--sl-accent);
  stroke-width: 1.5;
  stroke-dasharray: 3 2;
}

.gaip-chart-col-highlight {
  fill: var(--sl-chart-hover-band);
  pointer-events: none;
}

.gaip-chart-guide {
  stroke: var(--sl-chart-guide);
  stroke-width: 1.25;
  stroke-dasharray: 3 3;
  pointer-events: none;
}

.gaip-chart-tooltip {
  position: absolute;
  z-index: 40;
  pointer-events: none;
  min-width: 180px;
  max-width: 240px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--sl-tooltip-bg, var(--sl-toast-bg, #ffffff));
  color: var(--sl-tooltip-fg, var(--sl-text, inherit));
  border: 1px solid var(--sl-tooltip-border, var(--sl-border-strong));
  box-shadow: var(--sl-tooltip-shadow, var(--sl-toast-shadow));
  font-size: 12px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: none;
  animation: none;
}

.gaip-chart-tooltip[data-align='left'] {
  transform: translateX(0);
}

.gaip-chart-tooltip[data-align='center'] {
  transform: translateX(-50%);
}

.gaip-chart-tooltip[data-align='right'] {
  transform: translateX(-100%);
}

.gaip-chart-tooltip-compact {
  min-width: 148px;
  padding: 6px 9px;
}

.gaip-chart-tooltip-above {
  bottom: calc(100% + 8px);
}

.gaip-chart-tooltip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--sl-border);
  font-size: 12px;
}

.gaip-chart-tooltip-spike {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  background: var(--sl-danger-bg);
  color: var(--sl-danger);
  border: 1px solid var(--sl-danger-border);
}

.gaip-chart-tooltip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--sl-tooltip-muted, var(--sl-muted));
}

.gaip-chart-tooltip-row strong {
  color: var(--sl-tooltip-fg, var(--sl-text, inherit));
  font-weight: 600;
}

.gaip-chart-tooltip-total {
  color: var(--sl-tooltip-fg, var(--sl-text, inherit));
  font-weight: 600;
}

.gaip-chart-tooltip-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.gaip-chart-tooltip-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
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
  transition: background 150ms ease;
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
  color: var(--sl-muted);
  flex-shrink: 0;
  transition: transform 200ms var(--gaip-ease-out), color 160ms ease;
}

.gaip-accordion-chevron[data-open='true'] {
  transform: rotate(90deg);
}

.gaip-sl-accordion-chevron[data-collapsed='true'] {
  transform: translateX(1px);
}

.gaip-collapsible {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition:
    grid-template-rows 220ms var(--gaip-ease-out),
    opacity 180ms ease;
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
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  overflow-wrap: anywhere;
}

/* Host themes colour anchors themselves, below AA on light surfaces. */
.gaip-sl-root a.gaip-sl-link,
.gaip-sl-root a.gaip-sl-link:visited {
  color: var(--sl-link) !important;
}

.gaip-sl-root a.gaip-sl-link:hover {
  color: var(--sl-accent) !important;
}

.gaip-sl-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--sl-border);
  border-radius: 10px;
}

.gaip-sl-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.gaip-sl-table th,
.gaip-sl-table td {
  padding: 9px 8px;
  text-align: left;
  border-bottom: 1px solid var(--sl-border);
}

.gaip-sl-table tbody tr:last-child td {
  border-bottom: none;
}

.gaip-sl-table th {
  font-weight: 600;
  color: var(--sl-muted);
  background: var(--sl-surface);
  vertical-align: bottom;
}

.gaip-sl-table tbody tr:hover {
  background: var(--sl-surface-hover);
}

.gaip-sl-table .gaip-sl-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.gaip-sl-empty {
  border: 1px dashed var(--sl-border-strong);
  border-radius: var(--sl-radius);
  padding: 24px 16px;
  text-align: center;
  color: var(--sl-muted);
  font-size: 13px;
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
  border: 1px solid var(--sl-danger-border);
  background: var(--sl-toast-bg);
  color: var(--sl-text);
  box-shadow: var(--sl-toast-shadow);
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
  overflow-wrap: anywhere;
  margin: 0;
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.55;
}

/* === Motion Design System === */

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
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-tab-panel {
  animation: gaip-tab-enter 180ms var(--gaip-ease-out) both;
}

@keyframes gaip-stagger-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-stagger-item {
  animation: gaip-stagger-in 200ms var(--gaip-ease-out) both;
  animation-delay: calc(min(var(--gaip-i, 0), 6) * 24ms);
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
  animation: gaip-bar-grow 360ms var(--gaip-ease-out) both;
  animation-delay: calc(min(var(--gaip-i, 0), 8) * 20ms);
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
  animation: gaip-line-draw 560ms var(--gaip-ease-out) both;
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

@keyframes gaip-pop-in {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.gaip-pop-in {
  animation: gaip-pop-in 200ms var(--gaip-ease-out) both;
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
  background: var(--sl-control-bg);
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
  background: var(--sl-ok);
  border-color: var(--sl-ok);
  transform: scale(1.04);
}

.gaip-check-tick {
  stroke-dasharray: 20;
  stroke-dashoffset: 20;
  transition: stroke-dashoffset 200ms var(--gaip-ease-out);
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
    background-size 200ms var(--gaip-ease-out),
    color 160ms ease;
}

.gaip-check-text[data-done='true'] {
  background-size: 100% 1.25px;
  color: var(--sl-muted);
}

@keyframes gaip-drawer-in {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.gaip-drawer {
  animation: gaip-drawer-in 180ms var(--gaip-ease-out) both;
}

@keyframes gaip-toast-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.gaip-toast-card {
  animation: gaip-toast-in 220ms var(--gaip-ease-out) both;
}

 .gaip-sl-catalog-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.gaip-sl-catalog { min-width: 0; padding: 16px 0; }
.gaip-sl-catalog h2, .gaip-sl-catalog h3 { margin: 12px 0 4px; }
.gaip-sl-catalog-back { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 0; text-decoration: underline; }
.gaip-sl-catalog-search { display: block; margin: 20px 0 16px; }
.gaip-sl-catalog-search input { width: 100%; box-sizing: border-box; }
.gaip-sl-catalog-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
.gaip-sl-catalog-layout { display: grid; grid-template-columns: minmax(160px, 220px) minmax(0, 1fr); gap: 20px; }
.gaip-sl-catalog-groups { display: flex; flex-direction: column; gap: 4px; align-self: start; }
.gaip-sl-catalog-group { border: 0; border-radius: 6px; background: transparent; color: inherit; text-align: left; padding: 10px; cursor: pointer; }
.gaip-sl-catalog-group[aria-pressed="true"] { background: var(--sl-surface-hover); color: var(--sl-accent); }
.gaip-sl-catalog-results { min-width: 0; }
.gaip-sl-catalog-rows { border: 1px solid var(--sl-border-strong); border-radius: 8px; overflow: hidden; }
.gaip-sl-catalog-row { display: flex; width: 100%; align-items: center; gap: 12px; padding: 12px; border: 0; border-bottom: 1px solid var(--sl-border-strong); background: transparent; color: inherit; text-align: left; cursor: pointer; }
.gaip-sl-catalog-row:last-child { border-bottom: 0; }
.gaip-sl-catalog-row:hover { background: var(--sl-surface-hover); }
.gaip-sl-catalog-logo { width: 24px; height: 24px; flex: none; box-sizing: border-box; padding: 2px; border-radius: 5px; background: #fbfaf7; }
svg.gaip-sl-catalog-logo { color: #303030; }
.gaip-sl-catalog-row-text { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4px; overflow-wrap: anywhere; }
.gaip-sl-catalog-count { white-space: nowrap; }
@media (max-width: 640px) { .gaip-sl-catalog-layout { grid-template-columns: minmax(0, 1fr); gap: 12px; } .gaip-sl-catalog-groups { flex-direction: row; flex-wrap: wrap; } .gaip-sl-catalog-row { flex-wrap: wrap; } }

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
  .gaip-sl-input,
  .gaip-sl-select,
  .gaip-sl-textarea,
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


/* ---- v0.6 read-only cluster quick view ---- */
.gaip-qv-backdrop { position: fixed; inset: 0; z-index: 9000; background: rgba(15, 23, 42, 0.42); display: flex; justify-content: flex-end; }
.gaip-qv-panel { width: min(560px, 100%); height: 100%; overflow-y: auto; background: var(--sl-control-bg, #fff); color: var(--sl-fg); border-left: 1px solid var(--sl-border-strong); box-shadow: -12px 0 32px rgba(15, 23, 42, 0.18); padding: 16px 18px 20px; display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; }
.gaip-qv-head { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; }
.gaip-qv-head-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gaip-qv-title { margin: 0; font-size: 16px; line-height: 1.35; overflow-wrap: anywhere; }
.gaip-qv-section { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.gaip-qv-summary { margin: 0; font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; }
.gaip-qv-bars { display: flex; gap: 10px; align-items: flex-end; min-height: 96px; overflow-x: auto; padding-bottom: 2px; }
.gaip-qv-bar { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; font-size: 11.5px; color: var(--sl-muted); cursor: pointer; padding: 4px 5px; border-radius: 6px; outline: none; }
.gaip-qv-bar[data-active='true'],
.gaip-qv-bar:focus-visible { background: var(--sl-chart-hover-band); }
.gaip-qv-bar i { display: block; width: 28px; background: var(--sl-accent-solid); border-radius: 4px 4px 0 0; }
.gaip-qv-bar-count { color: var(--sl-fg); font-weight: 600; font-variant-numeric: tabular-nums; }
.gaip-qv-timeline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.gaip-qv-timeline li { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 10px; font-size: 12.5px; border-left: 2px solid var(--sl-border-strong); padding-left: 10px; }
.gaip-qv-time { color: var(--sl-muted); font-variant-numeric: tabular-nums; }
.gaip-qv-article { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.gaip-qv-actions { display: flex; flex-wrap: wrap; gap: 8px; position: sticky; bottom: -20px; background: inherit; padding: 10px 0 4px; border-top: 1px solid var(--sl-border); }
@media (max-width: 640px) {
  .gaip-qv-timeline li { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
${MOTION_CSS}`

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
