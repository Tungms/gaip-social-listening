import React, { useCallback, useEffect, useState } from 'react'
import type { ClientContext, CredentialDescriptor } from '../types.ts'
import { unwrapRemoteResult } from '../utils.ts'

export interface CredentialFieldDef {
  ref: string
  label: string
  placeholder: string
  hint: string
}

export const CREDENTIAL_FIELDS: readonly CredentialFieldDef[] = [
  {
    ref: 'APIFY_API_TOKEN',
    label: 'Apify API Token (MXH công khai & Báo chí)',
    placeholder: 'apify_api_...',
    hint: 'Dùng để thu thập bài đăng Facebook, TikTok, YouTube và tin tức qua Apify.',
  },
  {
    ref: 'SMCC_API_KEY',
    label: 'SMCC.vn API Key (Tùy chọn — Giai đoạn 2)',
    placeholder: 'Nhập khóa API SMCC.vn...',
    hint: 'Cung cấp lượt đọc thực tế của báo chí khi được cấp quyền kết nối.',
  },
  {
    ref: 'SOCIALHEAT_API_KEY',
    label: 'SocialHeat API Key (Tùy chọn — Giai đoạn 2)',
    placeholder: 'Nhập khóa API SocialHeat...',
    hint: 'Cung cấp chỉ số tiếp cận và phân tích MXH chuyên sâu.',
  },
  {
    ref: 'CRISIS_WEBHOOK_URL',
    label: 'Webhook Cảnh báo Khủng hoảng (Slack / Teams / Zalo)',
    placeholder: 'https://hooks.slack.com/services/...',
    hint: 'Tùy chọn: gửi cảnh báo Cấp 2–3 ra nhóm Marcom bên cạnh thông báo trong GenAI Platform.',
  },
]

export function ConfigSummaryView(): React.ReactElement {
  return (
    <span>
      Cấu hình khóa API (Apify, SMCC, SocialHeat) và Webhook cảnh báo khủng hoảng.
    </span>
  )
}

export interface ConfigEditorProps {
  ctx?: ClientContext
  compact?: boolean
}

export function ConfigEditorView({ ctx, compact = false }: ConfigEditorProps): React.ReactElement {
  const [infoMap, setInfoMap] = useState<Record<string, CredentialDescriptor>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busyRef, setBusyRef] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)

  const credentialsApi = ctx?.remote?.credentials

  const refresh = useCallback(async () => {
    if (!credentialsApi || typeof credentialsApi.describe !== 'function') return
    try {
      const refs = CREDENTIAL_FIELDS.map((f) => f.ref)
      const res = await credentialsApi.describe(refs)
      const unwrapped = unwrapRemoteResult(res)
      if (!unwrapped.ok) {
        setNotice({
          type: 'error',
          text: `Không đọc được trạng thái khóa bảo mật: ${unwrapped.errorMessage}`,
        })
        return
      }
      if (unwrapped.value && typeof unwrapped.value === 'object') {
        setInfoMap(unwrapped.value)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setNotice({
        type: 'error',
        text: `Không đọc được trạng thái khóa bảo mật: ${msg}`,
      })
    }
  }, [credentialsApi])

  useEffect(() => {
    void refresh()
    if (ctx?.remote && typeof ctx.remote.$on === 'function') {
      return ctx.remote.$on('credentials/reference-updated', () => {
        void refresh()
      })
    }
    return undefined
  }, [ctx, refresh])

  const handleSave = async (ref: string) => {
    const val = (drafts[ref] ?? '').trim()
    if (!val) {
      setNotice({ type: 'error', text: `Vui lòng nhập giá trị trước khi lưu cho ${ref}.` })
      return
    }
    if (!credentialsApi || typeof credentialsApi.set !== 'function') {
      setNotice({
        type: 'error',
        text: `Không thể lưu khóa ${ref}: kho bảo mật chưa sẵn sàng trên GenAI Platform.`,
      })
      return
    }
    setBusyRef(ref)
    setNotice(null)
    try {
      const res = await credentialsApi.set(ref, val)
      const unwrapped = unwrapRemoteResult(res)
      if (!unwrapped.ok) {
        setNotice({ type: 'error', text: `Lưu thất bại (${ref}): ${unwrapped.errorMessage}` })
        return
      }
      setDrafts((prev) => ({ ...prev, [ref]: '' }))
      await refresh()
      setNotice({
        type: 'ok',
        text: `Đã lưu an toàn khóa ${ref} vào kho bảo mật của GenAI Platform.`,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setNotice({ type: 'error', text: `Lưu thất bại (${ref}): ${msg}` })
    } finally {
      setBusyRef(null)
    }
  }

  const handleUnset = async (ref: string) => {
    if (!credentialsApi || typeof credentialsApi.unset !== 'function') {
      setNotice({
        type: 'error',
        text: `Không thể xóa khóa ${ref}: kho bảo mật chưa sẵn sàng trên GenAI Platform.`,
      })
      return
    }
    setBusyRef(ref)
    setNotice(null)
    try {
      const res = await credentialsApi.unset(ref)
      const unwrapped = unwrapRemoteResult(res)
      if (!unwrapped.ok) {
        setNotice({ type: 'error', text: `Xóa thất bại (${ref}): ${unwrapped.errorMessage}` })
        return
      }
      await refresh()
      setNotice({ type: 'ok', text: `Đã xóa khóa ${ref}.` })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setNotice({ type: 'error', text: `Xóa thất bại (${ref}): ${msg}` })
    } finally {
      setBusyRef(null)
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '10px' : '14px',
        padding: compact ? '4px 0' : '12px 0',
        fontSize: '13px',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <strong style={{ fontSize: '14px' }}>Kết nối nguồn dữ liệu &amp; Kênh cảnh báo</strong>
        <span style={{ opacity: 0.78 }}>
          Nguồn RSS báo chí Việt Nam và Google News hoạt động ngay không cần khóa. Nhập thêm các khóa
          dưới đây để mở rộng mạng xã hội và gửi cảnh báo tự động trên GenAI Platform.
        </span>
      </div>

      {notice ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            border: notice.type === 'error' ? '1px solid #fecaca' : '1px solid #a7f3d0',
            background: notice.type === 'error' ? '#fef2f2' : '#ecfdf5',
            color: notice.type === 'error' ? '#991b1b' : '#065f46',
          }}
        >
          {notice.text}
        </div>
      ) : null}

      {CREDENTIAL_FIELDS.map((field) => {
        const info = infoMap[field.ref] ?? {}
        const configured = Boolean(info.configured)
        const writable = info.writable !== false
        const isBusy = busyRef === field.ref

        return (
          <div
            key={field.ref}
            style={{
              border: '1px solid rgba(128,128,128,0.22)',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <strong>{field.label}</strong>
              <span
                style={{
                  fontSize: '11px',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: configured ? '#ecfdf5' : '#f3f4f6',
                  color: configured ? '#047857' : '#4b5563',
                  border: configured ? '1px solid #a7f3d0' : '1px solid #e5e7eb',
                }}
              >
                {configured ? `Đã cấu hình${info.source ? ` · ${info.source}` : ''}` : 'Chưa cấu hình'}
              </span>
            </div>

            <div style={{ opacity: 0.72, fontSize: '12px' }}>{field.hint}</div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '2px' }}>
              <input
                type="password"
                value={drafts[field.ref] ?? ''}
                placeholder={configured && info.masked ? `Hiện tại: ${info.masked}` : field.placeholder}
                disabled={!writable || isBusy}
                onChange={(e) => {
                  const nextVal = e.target.value
                  setDrafts((prev) => ({ ...prev, [field.ref]: nextVal }))
                }}
                style={{
                  flex: 1,
                  minWidth: '180px',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid rgba(128,128,128,0.32)',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '12px',
                }}
              />
              <button
                type="button"
                disabled={!writable || isBusy}
                onClick={() => {
                  void handleSave(field.ref)
                }}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: '1px solid rgba(128,128,128,0.35)',
                  cursor: isBusy ? 'wait' : 'pointer',
                  fontSize: '12px',
                  fontWeight: 500,
                }}
              >
                {isBusy ? 'Đang lưu...' : 'Lưu'}
              </button>
              {configured && writable ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    void handleUnset(field.ref)
                  }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#b91c1c',
                    cursor: isBusy ? 'wait' : 'pointer',
                    fontSize: '12px',
                  }}
                >
                  Xóa
                </button>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function createConfigComponent(ctx: ClientContext) {
  return function SocialListeningConfigPage(props?: { view?: string }): React.ReactElement {
    if (props && props.view === 'summary') {
      return React.createElement(ConfigSummaryView, null)
    }
    return React.createElement(ConfigEditorView, { ctx })
  }
}
