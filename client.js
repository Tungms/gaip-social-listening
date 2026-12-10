window.__ModuleLoader__.load({
  id: '@sungroup/gaip-social-listening',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState, useCallback } = React;

    const PKG_NAME = '@sungroup/gaip-social-listening';

    const CREDENTIAL_FIELDS = [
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
    ];

    const CRISIS_BADGE = {
      0: { label: 'Cấp 0 · Bình thường', bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' },
      1: { label: 'Cấp 1 · Lưu ý', bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
      2: { label: 'Cấp 2 · Cảnh báo sớm', bg: '#fff7ed', fg: '#c2410c', border: '#fdba74' },
      3: { label: 'Cấp 3 · Khẩn cấp', bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca' },
    };

    const SENTIMENT_BADGE = {
      positive: { label: 'Tích cực', bg: '#ecfdf5', fg: '#047857' },
      neutral: { label: 'Trung lập', bg: '#f3f4f6', fg: '#374151' },
      negative: { label: 'Tiêu cực', bg: '#fef2f2', fg: '#b91c1c' },
      pending: { label: 'Chờ phân tích', bg: '#eff6ff', fg: '#1d4ed8' },
    };

    const METRIC_SOURCE_LABEL = {
      smcc_views: 'Lượt đọc SMCC.vn',
      socialheat_reach: 'Tiếp cận SocialHeat',
      social_engagement_proxy: 'Tương tác MXH',
      unavailable: 'Báo chí không công khai lượt đọc',
    };

    function formatNumber(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
      return n.toLocaleString('vi-VN');
    }

    function safeText(v, fallback) {
      const fb = fallback === undefined ? '—' : fallback;
      if (v === null || v === undefined) return fb;
      const text = String(v).trim();
      return text.length > 0 ? text : fb;
    }

    function safeHttpUrl(raw) {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (typeof URL === 'function') {
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.href;
          }
          return null;
        } catch (_err) {
          return null;
        }
      }
      return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null;
    }

    function unwrapRemoteResult(res) {
      if (res && typeof res === 'object' && 'ok' in res) {
        if (res.ok === true) {
          return { ok: true, value: res.value };
        }
        const errorMessage =
          res.error && typeof res.error === 'object' && typeof res.error.message === 'string' && res.error.message.trim()
            ? res.error.message.trim()
            : typeof res.error === 'string' && res.error.trim()
              ? res.error.trim()
              : 'Thao tác thất bại';
        return { ok: false, errorMessage };
      }
      return { ok: true, value: res };
    }

    function extractFallbackText(block) {
      if (!block || typeof block !== 'object') return '';
      const content = block.content;
      let text = '';
      if (typeof content === 'string') {
        text = content.trim();
      } else if (Array.isArray(content)) {
        text = content
          .map((part) => {
            if (typeof part === 'string') return part;
            if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
            return '';
          })
          .filter(Boolean)
          .join(' ')
          .trim();
      } else if (content && typeof content === 'object' && typeof content.message === 'string') {
        text = content.message.trim();
      }
      if (text.length > 320) {
        return text.slice(0, 317) + '...';
      }
      return text;
    }

    function renderStatusCard(title, message, isError) {
      return h(
        'div',
        {
          style: {
            border: isError ? '1px solid #fecaca' : '1px solid rgba(128,128,128,0.25)',
            borderRadius: '10px',
            padding: '10px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            fontSize: '13px',
            background: isError ? '#fef2f2' : 'transparent',
            color: isError ? '#991b1b' : 'inherit',
          },
        },
        h('strong', null, title),
        message ? h('div', { style: { fontSize: '12px', opacity: isError ? 0.95 : 0.78 } }, message) : null,
      );
    }

    function ConfigSummaryView() {
      return h('span', null, 'Cấu hình khóa API (Apify, SMCC, SocialHeat) và Webhook cảnh báo khủng hoảng.');
    }

    function createConfigComponent(ctx) {
      function ConfigEditorView() {
        const [infoMap, setInfoMap] = useState({});
        const [drafts, setDrafts] = useState({});
        const [busyRef, setBusyRef] = useState(null);
        const [notice, setNotice] = useState(null);

        const credentialsApi = ctx && ctx.remote && ctx.remote.credentials;

        const refresh = useCallback(async () => {
          if (!credentialsApi || typeof credentialsApi.describe !== 'function') return;
          try {
            const refs = CREDENTIAL_FIELDS.map((f) => f.ref);
            const res = await credentialsApi.describe(refs);
            const unwrapped = unwrapRemoteResult(res);
            if (!unwrapped.ok) {
              setNotice({ type: 'error', text: 'Không đọc được trạng thái khóa bảo mật: ' + unwrapped.errorMessage });
              return;
            }
            if (unwrapped.value && typeof unwrapped.value === 'object') {
              setInfoMap(unwrapped.value);
            }
          } catch (err) {
            setNotice({ type: 'error', text: 'Không đọc được trạng thái khóa bảo mật: ' + String((err && err.message) || err) });
          }
        }, [credentialsApi]);

        useEffect(() => {
          void refresh();
          if (ctx && ctx.remote && typeof ctx.remote.$on === 'function') {
            return ctx.remote.$on('credentials/reference-updated', () => {
              void refresh();
            });
          }
          return undefined;
        }, [refresh]);

        const handleSave = async (ref) => {
          const val = (drafts[ref] || '').trim();
          if (!val) {
            setNotice({ type: 'error', text: 'Vui lòng nhập giá trị trước khi lưu cho ' + ref + '.' });
            return;
          }
          if (!credentialsApi || typeof credentialsApi.set !== 'function') {
            setNotice({
              type: 'error',
              text: 'Không thể lưu khóa ' + ref + ': kho bảo mật chưa sẵn sàng trên GenAI Platform.',
            });
            return;
          }
          setBusyRef(ref);
          setNotice(null);
          try {
            const res = await credentialsApi.set(ref, val);
            const unwrapped = unwrapRemoteResult(res);
            if (!unwrapped.ok) {
              setNotice({ type: 'error', text: 'Lưu thất bại (' + ref + '): ' + unwrapped.errorMessage });
              return;
            }
            setDrafts((prev) => ({ ...prev, [ref]: '' }));
            await refresh();
            setNotice({ type: 'ok', text: 'Đã lưu an toàn khóa ' + ref + ' vào kho bảo mật của GenAI Platform.' });
          } catch (err) {
            setNotice({ type: 'error', text: 'Lưu thất bại (' + ref + '): ' + String((err && err.message) || err) });
          } finally {
            setBusyRef(null);
          }
        };

        const handleUnset = async (ref) => {
          if (!credentialsApi || typeof credentialsApi.unset !== 'function') {
            setNotice({
              type: 'error',
              text: 'Không thể xóa khóa ' + ref + ': kho bảo mật chưa sẵn sàng trên GenAI Platform.',
            });
            return;
          }
          setBusyRef(ref);
          setNotice(null);
          try {
            const res = await credentialsApi.unset(ref);
            const unwrapped = unwrapRemoteResult(res);
            if (!unwrapped.ok) {
              setNotice({ type: 'error', text: 'Xóa thất bại (' + ref + '): ' + unwrapped.errorMessage });
              return;
            }
            await refresh();
            setNotice({ type: 'ok', text: 'Đã xóa khóa ' + ref + '.' });
          } catch (err) {
            setNotice({ type: 'error', text: 'Xóa thất bại (' + ref + '): ' + String((err && err.message) || err) });
          } finally {
            setBusyRef(null);
          }
        };

        return h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              padding: '12px 0',
              fontSize: '13px',
            },
          },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('strong', { style: { fontSize: '14px' } }, 'Kết nối nguồn dữ liệu & Kênh cảnh báo'),
            h(
              'span',
              { style: { opacity: 0.78 } },
              'Nguồn RSS báo chí Việt Nam và Google News hoạt động ngay không cần khóa. Nhập thêm các khóa dưới đây để mở rộng mạng xã hội và gửi cảnh báo tự động.',
            ),
          ),
          notice
            ? h(
                'div',
                {
                  style: {
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: notice.type === 'error' ? '1px solid #fecaca' : '1px solid #a7f3d0',
                    background: notice.type === 'error' ? '#fef2f2' : '#ecfdf5',
                    color: notice.type === 'error' ? '#991b1b' : '#065f46',
                  },
                },
                notice.text,
              )
            : null,
          CREDENTIAL_FIELDS.map((field) => {
            const info = infoMap[field.ref] || {};
            const configured = Boolean(info.configured);
            const writable = info.writable !== false;
            const isBusy = busyRef === field.ref;

            return h(
              'div',
              {
                key: field.ref,
                style: {
                  border: '1px solid rgba(128,128,128,0.22)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                h('strong', null, field.label),
                h(
                  'span',
                  {
                    style: {
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: configured ? '#ecfdf5' : '#f3f4f6',
                      color: configured ? '#047857' : '#4b5563',
                      border: configured ? '1px solid #a7f3d0' : '1px solid #e5e7eb',
                    },
                  },
                  configured
                    ? 'Đã cấu hình' + (info.source ? ' · ' + info.source : '')
                    : 'Chưa cấu hình',
                ),
              ),
              h('div', { style: { opacity: 0.72, fontSize: '12px' } }, field.hint),
              h(
                'div',
                { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '2px' } },
                h('input', {
                  type: 'password',
                  value: drafts[field.ref] || '',
                  placeholder: configured && info.masked ? 'Hiện tại: ' + info.masked : field.placeholder,
                  disabled: !writable || isBusy,
                  onChange: (e) => {
                    const nextVal = e.target.value;
                    setDrafts((prev) => ({ ...prev, [field.ref]: nextVal }));
                  },
                  style: {
                    flex: 1,
                    minWidth: '180px',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid rgba(128,128,128,0.32)',
                    background: 'transparent',
                    color: 'inherit',
                    fontSize: '12px',
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    disabled: !writable || isBusy,
                    onClick: () => { void handleSave(field.ref); },
                    style: {
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid rgba(128,128,128,0.35)',
                      cursor: isBusy ? 'wait' : 'pointer',
                      fontSize: '12px',
                      fontWeight: 500,
                    },
                  },
                  isBusy ? 'Đang lưu...' : 'Lưu',
                ),
                configured && writable
                  ? h(
                      'button',
                      {
                        type: 'button',
                        disabled: isBusy,
                        onClick: () => { void handleUnset(field.ref); },
                        style: {
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          cursor: isBusy ? 'wait' : 'pointer',
                          fontSize: '12px',
                        },
                      },
                      'Xóa',
                    )
                  : null,
              ),
            );
          }),
        );
      }

      return function SocialListeningConfigPage(props) {
        if (props && props.view === 'summary') {
          return h(ConfigSummaryView, null);
        }
        return h(ConfigEditorView, props);
      };
    }

    function QueryMentionsCard({ phase, block }) {
      if (phase === 'preparing' || phase === 'start') {
        return renderStatusCard('Lắng nghe MXH & Báo chí', 'Đang truy vấn kho tin...', false);
      }
      if (block && block.isError) {
        const errText = extractFallbackText(block) || 'Không thể truy vấn kho tin trên GenAI Platform.';
        return renderStatusCard('Truy vấn kho tin không thành công', errText, true);
      }
      if (phase !== 'result' || !block || !block.meta || typeof block.meta !== 'object') {
        const fallbackText = extractFallbackText(block) || 'Đã hoàn tất truy vấn kho tin.';
        return renderStatusCard('Kết quả Lắng nghe MXH & Báo chí', fallbackText, false);
      }
      const meta = block.meta;
      if (meta.kind !== 'query_mentions' || !Array.isArray(meta.items)) {
        const fallbackText = extractFallbackText(block) || 'Đã hoàn tất truy vấn kho tin.';
        return renderStatusCard('Kết quả Lắng nghe MXH & Báo chí', fallbackText, false);
      }
      const stats = meta.stats || {};
      const maxBadge = CRISIS_BADGE[stats.maxCrisisLevel] || CRISIS_BADGE[0];
      const visibleItems = meta.items.slice(0, 10);
      const remainingCount = meta.items.length - visibleItems.length;

      return h(
        'div',
        {
          style: {
            border: '1px solid rgba(128,128,128,0.25)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            fontSize: '13px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('strong', null, 'Kết quả Lắng nghe MXH & Báo chí (' + formatNumber(stats.totalMatched) + ' bài)'),
          h(
            'span',
            {
              style: {
                fontSize: '11px',
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '999px',
                background: maxBadge.bg,
                color: maxBadge.fg,
                border: '1px solid ' + maxBadge.border,
              },
            },
            maxBadge.label,
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '12px', opacity: 0.85 } },
          h('span', null, 'Tích cực: ' + formatNumber(stats.positive)),
          h('span', null, 'Trung lập: ' + formatNumber(stats.neutral)),
          h('span', null, 'Tiêu cực: ' + formatNumber(stats.negative)),
          stats.pending > 0 ? h('span', null, 'Chờ phân tích: ' + formatNumber(stats.pending)) : null,
        ),
        meta.items.length === 0
          ? h('div', { style: { opacity: 0.7 } }, 'Không tìm thấy bài viết nào khớp điều kiện.')
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              visibleItems.map((item, idx) => {
                const cBadge = CRISIS_BADGE[item.crisisLevel] || CRISIS_BADGE[0];
                const sBadge = SENTIMENT_BADGE[item.sentiment] || SENTIMENT_BADGE.pending;
                const safeUrl = safeHttpUrl(item.url);
                const titleText = safeText(item.title, '(Không có tiêu đề)');
                const summaryText = typeof item.summary === 'string' ? item.summary.trim() : '';

                return h(
                  'div',
                  {
                    key: item.id || ('item-' + idx),
                    style: {
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid rgba(128,128,128,0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    },
                  },
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', fontSize: '11px' } },
                    h(
                      'span',
                      { style: { padding: '1px 6px', borderRadius: '4px', background: cBadge.bg, color: cBadge.fg, border: '1px solid ' + cBadge.border } },
                      cBadge.label,
                    ),
                    h(
                      'span',
                      { style: { padding: '1px 6px', borderRadius: '4px', background: sBadge.bg, color: sBadge.fg } },
                      sBadge.label,
                    ),
                    h(
                      'span',
                      { style: { opacity: 0.72 } },
                      safeText(item.publishedDate) + ' · ' + safeText(item.publisher) + ' (Tier ' + safeText(item.publisherTier) + ')',
                    ),
                  ),
                  safeUrl !== null
                    ? h(
                        'a',
                        {
                          href: safeUrl,
                          target: '_blank',
                          rel: 'noopener noreferrer',
                          style: { fontWeight: 600, color: 'inherit', textDecoration: 'underline' },
                        },
                        titleText,
                      )
                    : h('span', { style: { fontWeight: 600 } }, titleText),
                  summaryText ? h('div', { style: { fontSize: '12px', opacity: 0.8 } }, summaryText) : null,
                );
              }),
              remainingCount > 0
                ? h(
                    'div',
                    { style: { fontSize: '12px', opacity: 0.72, fontStyle: 'italic' } },
                    '+' + formatNumber(remainingCount) + ' bài viết khác...',
                  )
                : null,
            ),
      );
    }

    function DailyPressReportCard({ phase, block }) {
      if (phase === 'preparing' || phase === 'start') {
        return renderStatusCard('Báo cáo Báo chí theo Ngày', 'Đang tổng hợp báo cáo báo chí theo ngày...', false);
      }
      if (block && block.isError) {
        const errText = extractFallbackText(block) || 'Không thể tổng hợp báo cáo báo chí trên GenAI Platform.';
        return renderStatusCard('Tổng hợp báo cáo báo chí không thành công', errText, true);
      }
      if (phase !== 'result' || !block || !block.meta || typeof block.meta !== 'object') {
        const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp báo cáo báo chí.';
        return renderStatusCard('Báo cáo Báo chí theo Ngày đăng gốc', fallbackText, false);
      }
      const meta = block.meta;
      if (meta.kind !== 'daily_press_report' || !Array.isArray(meta.byDate)) {
        const fallbackText = extractFallbackText(block) || 'Đã hoàn tất tổng hợp báo cáo báo chí.';
        return renderStatusCard('Báo cáo Báo chí theo Ngày đăng gốc', fallbackText, false);
      }
      const totals = meta.totals || {};
      const sourcesText = Array.isArray(totals.metricSources) && totals.metricSources.length > 0
        ? totals.metricSources.map((s) => METRIC_SOURCE_LABEL[s] || safeText(s)).join(', ')
        : METRIC_SOURCE_LABEL.unavailable;

      return h(
        'div',
        {
          style: {
            border: '1px solid rgba(128,128,128,0.25)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            fontSize: '13px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' } },
          h('strong', null, 'Báo cáo Báo chí theo Ngày đăng gốc (' + safeText(meta.dateFrom) + ' → ' + safeText(meta.dateTo) + ')'),
          h('span', { style: { fontSize: '12px', opacity: 0.75 } }, 'Tổng: ' + formatNumber(totals.totalArticles) + ' bài'),
        ),
        h(
          'div',
          { style: { fontSize: '12px', opacity: 0.82 } },
          'Sắc thái: +' + formatNumber(totals.positive) + ' tích cực / ' + formatNumber(totals.neutral) + ' trung lập / -' + formatNumber(totals.negative) + ' tiêu cực · ' +
          'Hạng báo: Tier 1 (' + formatNumber(totals.tier1Count) + '), Tier 2 (' + formatNumber(totals.tier2Count) + '), Tier 3 (' + formatNumber(totals.tier3Count) + ') · ' +
          'Nguồn chỉ số: ' + sourcesText,
        ),
        h(
          'div',
          { style: { overflowX: 'auto' } },
          h(
            'table',
            { style: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' } },
            h(
              'thead',
              null,
              h(
                'tr',
                { style: { borderBottom: '1px solid rgba(128,128,128,0.25)', textAlign: 'left' } },
                h('th', { style: { padding: '6px 8px' } }, 'Ngày đăng'),
                h('th', { style: { padding: '6px 8px' } }, 'Số bài'),
                h('th', { style: { padding: '6px 8px' } }, 'Sắc thái (+/=/−)'),
                h('th', { style: { padding: '6px 8px' } }, 'Lượt đọc / Tương tác'),
                h('th', { style: { padding: '6px 8px' } }, 'Hạng báo (T1/T2/T3)'),
              ),
            ),
            h(
              'tbody',
              null,
              meta.byDate.length === 0
                ? h(
                    'tr',
                    null,
                    h('td', { colSpan: 5, style: { padding: '8px', opacity: 0.7 } }, 'Chưa có bài viết đúng chủ đề trong khoảng ngày này.'),
                  )
                : meta.byDate.map((row, idx) => {
                    const hasReadCount = typeof row.readCountTotal === 'number' && Number.isFinite(row.readCountTotal);
                    return h(
                      'tr',
                      { key: row.publishedDate || ('row-' + idx), style: { borderBottom: '1px solid rgba(128,128,128,0.12)' } },
                      h('td', { style: { padding: '6px 8px', fontWeight: 500 } }, safeText(row.publishedDate)),
                      h('td', { style: { padding: '6px 8px' } }, formatNumber(row.totalArticles)),
                      h(
                        'td',
                        { style: { padding: '6px 8px' } },
                        '+' + formatNumber(row.positive) + ' / ' + formatNumber(row.neutral) + ' / -' + formatNumber(row.negative),
                      ),
                      h(
                        'td',
                        { style: { padding: '6px 8px' } },
                        hasReadCount
                          ? formatNumber(row.readCountTotal) + ' lượt đọc'
                          : formatNumber(row.engagementTotal) + ' tương tác MXH',
                      ),
                      h(
                        'td',
                        { style: { padding: '6px 8px' } },
                        formatNumber(row.tier1Count) + ' / ' + formatNumber(row.tier2Count) + ' / ' + formatNumber(row.tier3Count),
                      ),
                    );
                  }),
            ),
          ),
        ),
        Array.isArray(meta.topClusters) && meta.topClusters.length > 0
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' } },
              h('strong', { style: { fontSize: '12px' } }, 'Cụm sự kiện nổi bật'),
              meta.topClusters.slice(0, 5).map((cluster, idx) => {
                const safeUrl = safeHttpUrl(cluster.url);
                const titleText = safeText(cluster.title, '(Không có tiêu đề)');
                return h(
                  'div',
                  { key: cluster.clusterId || ('cluster-' + idx), style: { fontSize: '12px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                  h(
                    'span',
                    { style: { opacity: 0.72 } },
                    '[' + safeText(cluster.publishedDate) + ' · ' + formatNumber(cluster.articleCount) + ' bài]',
                  ),
                  safeUrl !== null
                    ? h(
                        'a',
                        {
                          href: safeUrl,
                          target: '_blank',
                          rel: 'noopener noreferrer',
                          style: { color: 'inherit', textDecoration: 'underline' },
                        },
                        titleText,
                      )
                    : h('span', null, titleText),
                  h('span', { style: { opacity: 0.72 } }, '— ' + safeText(cluster.publisher)),
                );
              }),
            )
          : null,
      );
    }

    return {
      inject: ['slots', 'remote', 'remote.credentials'],
      apply(ctx) {
        const ConfigPage = createConfigComponent(ctx);
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: PKG_NAME,
            },
            ConfigPage,
          ),
        );

        ctx.slots.inject('tool.call.toolview', function* () {
          yield ctx.slots.register(
            {
              name: 'tool.call.toolview',
              key: 'listening_query_mentions',
            },
            QueryMentionsCard,
          );
          yield ctx.slots.register(
            {
              name: 'tool.call.toolview',
              key: 'listening_daily_press_report',
            },
            DailyPressReportCard,
          );
        });
      },
    };
  },
});
