export const STYLE_ELEMENT_ID = 'gaip-social-listening-styles'

export const DASHBOARD_CSS = `
.gaip-sl-root {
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
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--sl-border);
  padding-bottom: 0;
  overflow-x: auto;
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
  transition: opacity 0.15s ease, border-color 0.15s ease;
}

.gaip-sl-tab:hover {
  opacity: 0.96;
}

.gaip-sl-tab[data-active='true'] {
  opacity: 1;
  border-bottom-color: var(--sl-accent);
  color: var(--sl-accent);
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

.gaip-sl-card {
  border: 1px solid var(--sl-border);
  border-radius: var(--sl-radius);
  background: var(--sl-surface);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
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

.gaip-sl-btn {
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
}

.gaip-sl-btn:hover:not(:disabled) {
  background: var(--sl-surface-hover);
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

.gaip-sl-accordion-chevron {
  display: inline-block;
  width: 12px;
  text-align: center;
  font-size: 11px;
  line-height: 1;
  opacity: 0.72;
  flex-shrink: 0;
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
