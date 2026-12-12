window.__ModuleLoader__.load({id:"@sungroup/gaip-social-listening",factory:function(require){var module={exports:{}};var exports=module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  ActionsTab: () => ActionsTab,
  AnimatedNumber: () => AnimatedNumber,
  ConfigEditorView: () => ConfigEditorView,
  ConfigSummaryView: () => ConfigSummaryView,
  CrisisAlertToast: () => CrisisAlertToast,
  DASHBOARD_CSS: () => DASHBOARD_CSS,
  DailyPressReportCard: () => DailyPressReportCard,
  DailyTrendChart: () => DailyTrendChart,
  DashboardSkeleton: () => DashboardSkeleton,
  DetailSkeleton: () => DetailSkeleton,
  DraftSkeleton: () => DraftSkeleton,
  ListSkeleton: () => ListSkeleton,
  MENTION_SORT_LABELS: () => MENTION_SORT_LABELS,
  OpenCasesBadge: () => OpenCasesBadge,
  OverviewTab: () => OverviewTab,
  QueryMentionsCard: () => QueryMentionsCard,
  RadarNavIcon: () => RadarNavIcon,
  RadarSweepSpinner: () => RadarSweepSpinner,
  ReportSkeleton: () => ReportSkeleton,
  ReportTab: () => ReportTab,
  SentimentBreakdownBar: () => SentimentBreakdownBar,
  SocialListeningDashboard: () => SocialListeningDashboard,
  SourceGridSkeleton: () => SourceGridSkeleton,
  SourcesTab: () => SourcesTab,
  SpinnerIcon: () => SpinnerIcon,
  WatchlistSkeleton: () => WatchlistSkeleton,
  apply: () => apply,
  createConfigComponent: () => createConfigComponent,
  formatVnDate: () => formatVnDate,
  formatVnDateTime: () => formatVnDateTime,
  inject: () => inject,
  openInChat: () => openInChat,
  resolveChecklistAction: () => resolveChecklistAction,
  safeHttpUrl: () => safeHttpUrl,
  safeText: () => safeText,
  sortMentions: () => sortMentions,
  unwrapRemoteResult: () => unwrapRemoteResult,
  useCountUp: () => useCountUp
});
module.exports = __toCommonJS(index_exports);
var import_react10 = __toESM(require("react"), 1);

// src/client/api.ts
var API_BASE = "api/social-listening";
var ClientApiError = class extends Error {
  code;
  status;
  constructor(message, code = "API_ERROR", status) {
    super(message);
    this.name = "ClientApiError";
    this.code = code;
    this.status = status;
  }
};
function unwrapApiResponse(payload, httpStatus) {
  if (payload && typeof payload === "object" && "ok" in payload) {
    const typed = payload;
    if (typed.ok === true) {
      return typed.data;
    }
    const msg = typed.error && typeof typed.error.message === "string" && typed.error.message.trim() ? typed.error.message.trim() : "Y\xEAu c\u1EA7u t\u1EDBi m\xE1y ch\u1EE7 GenAI Platform kh\xF4ng th\xE0nh c\xF4ng.";
    const code = typed.error && typeof typed.error.code === "string" ? typed.error.code : "API_ERROR";
    throw new ClientApiError(msg, code, httpStatus);
  }
  if (httpStatus && httpStatus >= 400) {
    throw new ClientApiError(`M\xE1y ch\u1EE7 ph\u1EA3n h\u1ED3i l\u1ED7i HTTP ${httpStatus}.`, "HTTP_ERROR", httpStatus);
  }
  return payload;
}
function buildQueryString(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === void 0 || v === "" || v === "all") continue;
    sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}
async function requestJson(endpoint, options = {}) {
  const url = `${API_BASE}/${endpoint}`;
  const method = options.method ?? "GET";
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: method === "POST" ? { "content-type": "application/json" } : void 0,
      body: method === "POST" ? JSON.stringify(options.body ?? {}) : void 0,
      signal: options.signal,
      ...options.keepalive ? { keepalive: true } : {}
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ClientApiError("Y\xEAu c\u1EA7u \u0111\xE3 b\u1ECB h\u1EE7y.", "ABORTED");
    }
    const detail = err instanceof Error && err.message ? err.message : String(err);
    throw new ClientApiError(`Kh\xF4ng th\u1EC3 k\u1EBFt n\u1ED1i t\u1EDBi d\u1ECBch v\u1EE5 L\u1EAFng nghe MXH (${detail}).`, "NETWORK_ERROR");
  }
  let parsed = null;
  try {
    parsed = await res.json();
  } catch (_err) {
    if (!res.ok) {
      throw new ClientApiError(`M\xE1y ch\u1EE7 ph\u1EA3n h\u1ED3i l\u1ED7i HTTP ${res.status}.`, "HTTP_ERROR", res.status);
    }
    throw new ClientApiError("Ph\u1EA3n h\u1ED3i t\u1EEB m\xE1y ch\u1EE7 kh\xF4ng \u0111\xFAng \u0111\u1ECBnh d\u1EA1ng JSON.", "INVALID_JSON", res.status);
  }
  return unwrapApiResponse(parsed, res.status);
}
async function fetchOverview(query = {}, signal) {
  const qs = buildQueryString({
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    channelType: query.channelType,
    sentiment: query.sentiment,
    minCrisisLevel: query.minCrisisLevel,
    socialCareTag: query.socialCareTag,
    handledStatus: query.handledStatus,
    onlyRelevant: query.onlyRelevant,
    excludeOldRecycled: query.excludeOldRecycled,
    search: query.search,
    limit: query.limit
  });
  return requestJson(`overview${qs}`, { method: "GET", signal });
}
async function triggerFetchMentions(payload = {}, signal) {
  return requestJson("fetch", { method: "POST", body: payload, signal });
}
async function saveLabelOverride(payload, signal) {
  const data = await requestJson("override", {
    method: "POST",
    body: { ...payload, userOverridden: payload.userOverridden ?? true },
    signal
  });
  if (data && typeof data === "object" && "override" in data && data.override) {
    return data.override;
  }
  return data;
}
async function deleteMentions(mentionIds, signal) {
  return requestJson("override", {
    method: "POST",
    body: { action: "delete_mentions", mentionIds: [...mentionIds] },
    signal
  });
}
async function fetchCases(signal) {
  const data = await requestJson("cases", { method: "GET", signal });
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.cases) ? data.cases : [];
}
async function mutateCase(payload, signal) {
  const data = await requestJson("cases", {
    method: "POST",
    body: payload,
    signal
  });
  if (data && typeof data === "object" && "id" in data && !("cases" in data) && !("case" in data)) {
    return { cases: [], case: data };
  }
  return data;
}
async function updateCase(caseId, patch, options) {
  const data = await requestJson("cases", {
    method: "POST",
    body: { action: "update", id: caseId, ...patch },
    signal: options?.signal,
    keepalive: options?.keepalive
  });
  if (data && typeof data === "object" && "id" in data && !("cases" in data) && !("case" in data)) {
    return { case: data };
  }
  return data;
}
async function deleteCase(caseId, signal) {
  const data = await requestJson("cases", {
    method: "POST",
    body: { action: "delete", caseId, id: caseId },
    signal
  });
  return {
    deleted: Boolean(data?.deleted),
    id: data?.id ?? caseId,
    ...Array.isArray(data?.cases) ? { cases: data.cases } : {}
  };
}
async function runAiAction(payload, signal) {
  return requestJson("ai-action", { method: "POST", body: payload, signal });
}
async function runChecklistAction(payload, signal) {
  return requestJson("ai-action", {
    method: "POST",
    body: {
      action: "checklist_action",
      caseId: payload.caseId,
      checklistItemId: payload.checklistItemId,
      kind: payload.kind
    },
    signal
  });
}
async function runSpreadRadar(caseId, signal) {
  const data = await requestJson("cases", {
    method: "POST",
    body: { action: "spread_radar", caseId, id: caseId },
    signal
  });
  if (!data?.radar) {
    throw new ClientApiError("M\xE1y ch\u1EE7 kh\xF4ng tr\u1EA3 v\u1EC1 k\u1EBFt qu\u1EA3 Radar \u0111\u1ED9 lan truy\u1EC1n.", "INVALID_RESPONSE");
  }
  return {
    radar: data.radar,
    discoveredMentions: Array.isArray(data.discoveredMentions) ? data.discoveredMentions : [],
    ...data.case ? { case: data.case } : {}
  };
}
async function attachMentionsToCase(caseId, mentions, mentionIds, signal) {
  const data = await requestJson("cases", {
    method: "POST",
    body: {
      action: "attach_mentions",
      caseId,
      id: caseId,
      mentions,
      ...mentionIds && mentionIds.length > 0 ? { mentionIds } : {}
    },
    signal
  });
  return {
    ...data?.case ? { case: data.case } : {},
    attachedCount: typeof data?.attachedCount === "number" ? data.attachedCount : 0
  };
}
async function fetchReport(params, signal) {
  const qs = buildQueryString({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    channelType: params.channelType
  });
  return requestJson(`report${qs}`, { method: "GET", signal });
}
async function generateAndSaveReport(payload, signal) {
  return requestJson("report", { method: "POST", body: payload, signal });
}
async function fetchWatchlists(signal) {
  const data = await requestJson("watchlists", {
    method: "GET",
    signal
  });
  if (Array.isArray(data)) {
    return { watchlists: data };
  }
  return {
    watchlists: Array.isArray(data?.watchlists) ? data.watchlists : [],
    enabledSources: data?.enabledSources
  };
}
async function mutateWatchlist(payload, signal) {
  return requestJson("watchlists", { method: "POST", body: payload, signal });
}
async function fetchAlerts(signal) {
  const data = await requestJson("alert", {
    method: "GET",
    signal
  });
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.alerts) ? data.alerts : [];
}
async function postAlertAction(payload, signal) {
  return requestJson("alert", { method: "POST", body: payload, signal });
}
async function exportBackup(signal) {
  return requestJson("backup", { method: "GET", signal });
}
async function importBackup(bundle, signal) {
  return requestJson("backup", { method: "POST", body: bundle, signal });
}
async function fetchCaseDetail(caseId, signal) {
  return requestJson(`cases?caseId=${encodeURIComponent(caseId)}`, { method: "GET", signal });
}
async function runCaseFlow(caseId, flow, signal) {
  return requestJson("cases", {
    method: "POST",
    body: { action: "flow", caseId, flow },
    signal
  });
}

// src/client/slots/ConfigForm.tsx
var import_react2 = __toESM(require("react"), 1);

// src/client/components/Motion.tsx
var import_react = require("react");

// src/format-date.ts
var AI_DATE_INSTRUCTION = "- Ghi m\u1ECDi ng\xE0y th\xE1ng theo \u0111\u1ECBnh d\u1EA1ng Vi\u1EC7t Nam dd/MM/yyyy (v\xED d\u1EE5 08/12/2026); tuy\u1EC7t \u0111\u1ED1i kh\xF4ng d\xF9ng d\u1EA1ng YYYY-MM-DD trong v\u0103n b\u1EA3n. Gi\u1EEF nguy\xEAn c\xE1c URL.";
var ISO_DATE_OR_PROTECTED = /((?:https?:\/\/|www\.)[^\s<>"']+|\]\([^)\s]*\)|<\/?[a-zA-Z!][^<>]*>)|(?<![\w\-/\\.%#?&])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\w\-/]|\.\w)/g;
var VIETNAM_OFFSET_MS = 7 * 36e5;
function formatIsoDatesInText(text) {
  return text.replace(
    ISO_DATE_OR_PROTECTED,
    (match, kept, year, month, day, hour, minute, zone) => {
      if (kept !== void 0) return kept;
      if (hour === void 0) return `${day}/${month}/${year}`;
      if (zone === void 0 || zone === "+07:00" || zone === "+0700") return `${day}/${month}/${year} ${hour}:${minute}`;
      const ms = Date.parse(match);
      if (!Number.isFinite(ms)) return match;
      const vn = new Date(ms + VIETNAM_OFFSET_MS).toISOString();
      return `${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)} ${vn.slice(11, 16)}`;
    }
  );
}
var MACHINE_KEY = /^(?:id|kind|url)$|(?:Id|Ids|Url|At|Date)$/;
function formatIsoDatesDeep(value) {
  if (typeof value === "string") return formatIsoDatesInText(value);
  if (Array.isArray(value)) return value.map((item) => formatIsoDatesDeep(item));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, MACHINE_KEY.test(key) ? item : formatIsoDatesDeep(item)])
  );
}

// src/client/utils.ts
var PKG_NAME = "@sungroup/gaip-social-listening";
var PANEL_ID = "social-listening";
var openCasesListeners = /* @__PURE__ */ new Set();
function subscribeOpenCasesCount(listener) {
  openCasesListeners.add(listener);
  return () => {
    openCasesListeners.delete(listener);
  };
}
function notifyOpenCasesCount(count) {
  for (const listener of openCasesListeners) {
    try {
      listener(count);
    } catch (_err) {
    }
  }
}
var CRISIS_BADGE = {
  0: {
    label: "C\u1EA5p 0 \xB7 B\xECnh th\u01B0\u1EDDng",
    className: "gaip-sl-badge-c0",
    bg: "var(--sl-ok-bg)",
    fg: "var(--sl-ok)",
    border: "var(--sl-ok-border)"
  },
  1: {
    label: "C\u1EA5p 1 \xB7 L\u01B0u \xFD",
    className: "gaip-sl-badge-c1",
    bg: "var(--sl-warn-bg)",
    fg: "var(--sl-warn)",
    border: "var(--sl-warn-border)"
  },
  2: {
    label: "C\u1EA5p 2 \xB7 C\u1EA3nh b\xE1o s\u1EDBm",
    className: "gaip-sl-badge-c2",
    bg: "var(--sl-orange-bg)",
    fg: "var(--sl-orange)",
    border: "var(--sl-orange-border)"
  },
  3: {
    label: "C\u1EA5p 3 \xB7 Kh\u1EA9n c\u1EA5p",
    className: "gaip-sl-badge-c3",
    bg: "var(--sl-danger-bg)",
    fg: "var(--sl-danger)",
    border: "var(--sl-danger-border)"
  }
};
var SENTIMENT_BADGE = {
  positive: {
    label: "T\xEDch c\u1EF1c",
    className: "gaip-sl-badge-pos",
    bg: "var(--sl-ok-bg)",
    fg: "var(--sl-ok)",
    border: "var(--sl-ok-border)"
  },
  neutral: {
    label: "Trung t\xEDnh",
    className: "gaip-sl-badge-neu",
    bg: "var(--sl-neutral-bg)",
    fg: "var(--sl-neutral)",
    border: "var(--sl-neutral-border)"
  },
  negative: {
    label: "Ti\xEAu c\u1EF1c",
    className: "gaip-sl-badge-neg",
    bg: "var(--sl-danger-bg)",
    fg: "var(--sl-danger)",
    border: "var(--sl-danger-border)"
  },
  pending: {
    label: "Ch\u1EDD ph\xE2n t\xEDch",
    className: "gaip-sl-badge-pen",
    bg: "var(--sl-info-bg)",
    fg: "var(--sl-info)",
    border: "var(--sl-info-border)"
  }
};
var SOCIAL_CARE_BADGE = {
  normal: {
    label: "Th\xF4ng th\u01B0\u1EDDng",
    className: "gaip-sl-badge-neu",
    bg: "var(--sl-neutral-bg)",
    fg: "var(--sl-neutral)",
    border: "var(--sl-neutral-border)"
  },
  real_customer: {
    label: "Kh\xE1ch th\u1EADt",
    className: "gaip-sl-badge-customer",
    bg: "var(--sl-sky-bg)",
    fg: "var(--sl-sky)",
    border: "var(--sl-sky-border)"
  },
  seeding_suspect: {
    label: "Nghi Seeding",
    className: "gaip-sl-badge-seeding",
    bg: "var(--sl-purple-bg)",
    fg: "var(--sl-purple)",
    border: "var(--sl-purple-border)"
  },
  rumor: {
    label: "Tin \u0111\u1ED3n / Ch\u01B0a ki\u1EC3m ch\u1EE9ng",
    className: "gaip-sl-badge-c2",
    bg: "var(--sl-orange-bg)",
    fg: "var(--sl-orange)",
    border: "var(--sl-orange-border)"
  }
};
var CASE_STATUS_LABEL = {
  new: "M\u1EDBi",
  verifying: "X\xE1c minh",
  // Kept so cases stored with this status still open; the flow no longer sets it.
  pending_approval: "\u0110ang x\xE1c minh",
  mitigating: "\u0110ang x\u1EED l\xFD",
  resolved: "\u0110\xE3 xong"
};
var HANDLED_STATUS_LABEL = {
  new: "Ch\u01B0a x\u1EED l\xFD",
  in_progress: "\u0110ang theo d\xF5i",
  handled: "\u0110\xE3 x\u1EED l\xFD",
  ignored: "B\u1ECF qua"
};
var CHANNEL_LABEL = {
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  press: "B\xE1o ch\xED"
};
var SOURCE_LABEL = {
  rss_news: "RSS B\xE1o ch\xED VN + Google News",
  apify: "Apify (Facebook / TikTok / YouTube)",
  smcc: "SMCC.vn (Giai \u0111o\u1EA1n 2)",
  socialheat: "SocialHeat (Giai \u0111o\u1EA1n 2)"
};
var METRIC_SOURCE_LABEL = {
  smcc_views: "L\u01B0\u1EE3t \u0111\u1ECDc SMCC.vn",
  socialheat_reach: "Ti\u1EBFp c\u1EADn SocialHeat",
  social_engagement_proxy: "T\u01B0\u01A1ng t\xE1c MXH",
  unavailable: "B\xE1o ch\xED kh\xF4ng c\xF4ng khai l\u01B0\u1EE3t \u0111\u1ECDc"
};
function formatNumber(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "\u2014";
  return n.toLocaleString("vi-VN");
}
function safeText(v, fallback = "\u2014") {
  if (v === null || v === void 0) return fallback;
  const text = String(v).trim();
  if (!text || text === "null" || text === "undefined") return fallback;
  return text;
}
function safeHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (typeof URL === "function") {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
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
  if (res && typeof res === "object" && "ok" in res) {
    const record = res;
    if (record.ok === true) {
      return { ok: true, value: record.value };
    }
    const err = record.error;
    const errorMessage = err && typeof err === "object" && "message" in err && typeof err.message === "string" && err.message.trim() ? err.message.trim() : typeof err === "string" && err.trim() ? err.trim() : "Thao t\xE1c th\u1EA5t b\u1EA1i";
    return { ok: false, errorMessage };
  }
  return { ok: true, value: res };
}
function getOptionalService(ctx, name) {
  if (!ctx) return void 0;
  if (typeof ctx.get === "function") {
    try {
      const resolved = ctx.get(name);
      if (resolved) return resolved;
    } catch (_err) {
    }
  }
  return ctx[name];
}
function getLayoutService(ctx) {
  return getOptionalService(ctx, "layout");
}
function getLocaleService(ctx) {
  return getOptionalService(ctx, "locale");
}
function getUiWorkspaceService(ctx) {
  return getOptionalService(ctx, "uiWorkspace");
}
function openInChat(ctx, prompt) {
  const uiWorkspace = getUiWorkspaceService(ctx);
  if (!uiWorkspace || typeof uiWorkspace.startSession !== "function") {
    return {
      ok: false,
      message: "Kh\xF4ng th\u1EC3 m\u1EDF khung Chat t\u1EF1 \u0111\u1ED9ng l\xFAc n\xE0y. Vui l\xF2ng ch\u1ECDn m\u1ED9t kh\xF4ng gian l\xE0m vi\u1EC7c (Workspace) tr\xEAn GenAI Platform r\u1ED3i th\u1EED l\u1EA1i."
    };
  }
  try {
    uiWorkspace.startSession(void 0, {
      prompt: `${formatIsoDatesInText(prompt)}
${AI_DATE_INSTRUCTION}`,
      whenDraftExists: "replace"
    });
    return { ok: true };
  } catch (err) {
    const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
    return {
      ok: false,
      message: `Kh\xF4ng th\u1EC3 chuy\u1EC3n ng\u1EEF c\u1EA3nh sang khung Chat${detail}. Vui l\xF2ng ch\u1ECDn kh\xF4ng gian l\xE0m vi\u1EC7c h\u1EE3p l\u1EC7 tr\u01B0\u1EDBc khi th\u1EED l\u1EA1i.`
    };
  }
}
function isEnglishLocale(ctx) {
  const locale = getLocaleService(ctx);
  const lang = (typeof locale?.getLanguage === "function" ? locale.getLanguage() : locale?.language) ?? "";
  return lang.toLowerCase().startsWith("en");
}
async function copyToClipboard(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_err) {
  }
  try {
    if (typeof document !== "undefined" && document.body) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    }
  } catch (_err) {
  }
  return false;
}
function downloadTextFile(filename, content, mimeType) {
  try {
    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
      return false;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return true;
  } catch (_err) {
    return false;
  }
}
function todayIsoVietnam() {
  const now = /* @__PURE__ */ new Date();
  const vnMs = now.getTime() + 7 * 60 * 60 * 1e3;
  const d = new Date(vnMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
function shiftDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
function quarterStartIso(isoDate) {
  const [y, m] = isoDate.split("-").map(Number);
  if (!y || !m) return isoDate;
  const qMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(qMonth).padStart(2, "0")}-01`;
}
var VN_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});
function formatIsoDateFallback(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return trimmed;
}
function formatVnDate(raw) {
  if (typeof raw !== "string") return "\u2014";
  return formatIsoDateFallback(raw) ?? "\u2014";
}
function formatVnDateTime(publishedAt, fallbackDate) {
  if (publishedAt) {
    const trimmed = publishedAt.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const formattedDateOnly = formatIsoDateFallback(trimmed);
      if (formattedDateOnly) return formattedDateOnly;
    }
    if (trimmed && trimmed !== "null" && trimmed !== "undefined") {
      const ms = Date.parse(trimmed);
      if (Number.isFinite(ms)) {
        const parts = VN_DATE_TIME_FORMATTER.formatToParts(new Date(ms));
        let day = "";
        let month = "";
        let year = "";
        let hour = "";
        let minute = "";
        for (const p of parts) {
          if (p.type === "day") day = p.value;
          else if (p.type === "month") month = p.value;
          else if (p.type === "year") year = p.value;
          else if (p.type === "hour") hour = p.value === "24" ? "00" : p.value;
          else if (p.type === "minute") minute = p.value;
        }
        if (day && month && year && hour && minute) {
          return `${day}/${month}/${year} \xB7 ${hour}:${minute}`;
        }
      }
    }
  }
  return formatIsoDateFallback(fallbackDate) ?? "\u2014";
}
var MENTION_SORT_LABELS = {
  newest: "M\u1EDBi nh\u1EA5t tr\u01B0\u1EDBc",
  crisis: "\u01AFu ti\xEAn R\u1EE7i ro (C\u1EA5p 3 \u2192 0)",
  tier: "B\xE1o l\u1EDBn tr\u01B0\u1EDBc (Tier 1 \u2192 3)",
  engagement: "T\u01B0\u01A1ng t\xE1c cao nh\u1EA5t"
};
function parseMentionTimestampMs(m) {
  if (m.publishedAt) {
    const ms = Date.parse(m.publishedAt);
    if (Number.isFinite(ms)) return ms;
  }
  if (m.publishedDate) {
    const ms = Date.parse(`${m.publishedDate}T00:00:00+07:00`);
    if (Number.isFinite(ms)) return ms;
  }
  return Number.NEGATIVE_INFINITY;
}
function compareNewestDesc(a, b) {
  const aMs = parseMentionTimestampMs(a);
  const bMs = parseMentionTimestampMs(b);
  if (aMs !== bMs) return bMs - aMs;
  const dateCmp = (b.publishedDate ?? "").localeCompare(a.publishedDate ?? "");
  if (dateCmp !== 0) return dateCmp;
  return (b.crisisLevel ?? 0) - (a.crisisLevel ?? 0);
}
function sortMentions(mentions, mode = "newest") {
  return [...mentions].sort((a, b) => {
    if (mode === "crisis") {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
      return compareNewestDesc(a, b);
    }
    if (mode === "tier") {
      if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier;
      return compareNewestDesc(a, b);
    }
    if (mode === "engagement") {
      const aEng = Number.isFinite(a.engagementTotal) ? a.engagementTotal : 0;
      const bEng = Number.isFinite(b.engagementTotal) ? b.engagementTotal : 0;
      if (bEng !== aEng) return bEng - aEng;
      return compareNewestDesc(a, b);
    }
    return compareNewestDesc(a, b);
  });
}

// src/client/components/Motion.tsx
var import_jsx_runtime = require("react/jsx-runtime");
function canCountUp(durationMs) {
  return durationMs > 0 && typeof window !== "undefined" && typeof requestAnimationFrame === "function" && !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function useCountUp(target, durationMs = 1100) {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [initial] = (0, import_react.useState)(() => canCountUp(durationMs) ? 0 : safeTarget);
  const [display, setDisplay] = (0, import_react.useState)(initial);
  const displayRef = (0, import_react.useRef)(initial);
  (0, import_react.useEffect)(() => {
    const from = displayRef.current;
    if (from === safeTarget) return void 0;
    if (!canCountUp(durationMs)) {
      displayRef.current = safeTarget;
      setDisplay(safeTarget);
      return void 0;
    }
    let rafId = 0;
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    const step = (now) => {
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (safeTarget - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        displayRef.current = safeTarget;
        setDisplay(safeTarget);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [safeTarget, durationMs]);
  return display;
}
function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
  className,
  flashOnChange = false,
  durationMs = 1100
}) {
  const animated = useCountUp(value, durationMs);
  const prevValueRef = (0, import_react.useRef)(value);
  const [flashTone, setFlashTone] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    const prev = prevValueRef.current;
    prevValueRef.current = value;
    if (!flashOnChange || value === prev) return void 0;
    setFlashTone(value > prev ? "up" : "down");
    const timer = typeof setTimeout === "function" ? setTimeout(() => {
      setFlashTone(null);
    }, 700) : void 0;
    return () => {
      if (timer !== void 0) clearTimeout(timer);
    };
  }, [value, flashOnChange]);
  const formatted = decimals > 0 ? animated.toFixed(decimals) : formatNumber(Math.round(animated));
  const flashClass = flashTone === "up" ? "gaip-flash-up" : flashTone === "down" ? "gaip-flash-down" : "";
  const combinedClass = [className, flashClass].filter(Boolean).join(" ") || void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: combinedClass, children: `${formatted}${suffix}` });
}
function DashboardSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      style: { display: "flex", flexDirection: "column", gap: "14px" },
      role: "status",
      "aria-label": "\u0110ang t\u1EA3i d\u1EEF li\u1EC7u L\u1EAFng nghe MXH & B\xE1o ch\xED",
      "data-gaip-skeleton": "dashboard",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-sl-kpi-grid", children: [0, 1, 2, 3].map((idx) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "58%", height: 12 } }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "42%", height: 28 } }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "82%", height: 11 } })
        ] }, idx)) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-charts-grid", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "48%", height: 14 } }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "100%", height: 170 } })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-card", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "56%", height: 14 } }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "100%", height: 22, borderRadius: 999 } }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }, children: [0, 1, 2, 3].map((i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "100%", height: 32 } }, i)) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "36%", height: 14 } }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-sl-list", children: [0, 1, 2].map((idx) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "gaip-sl-item", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: 72, height: 18, borderRadius: 999 } }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: 64, height: 18, borderRadius: 999 } }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: 120, height: 18 } })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "78%", height: 16 } }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "gaip-skeleton", style: { width: "92%", height: 12 } })
          ] }, idx)) })
        ] })
      ]
    }
  );
}
function RadarSweepSpinner({
  label = "\u0110ang qu\xE9t \u0111\u1ED9 lan truy\u1EC1n \u0111a k\xEAnh...",
  size = 56
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      role: "status",
      "aria-live": "polite",
      "data-gaip-radar-spinner": "true",
      style: {
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "10px 4px"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "svg",
          {
            width: size,
            height: size,
            viewBox: "0 0 64 64",
            fill: "none",
            "aria-hidden": "true",
            style: { flexShrink: 0, overflow: "visible" },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("defs", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("linearGradient", { id: "gaip-radar-grad", x1: "32", y1: "32", x2: "58", y2: "12", gradientUnits: "userSpaceOnUse", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { offset: "0%", stopColor: "var(--sl-accent, #2563eb)", stopOpacity: "0.48" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("stop", { offset: "100%", stopColor: "#14b8a6", stopOpacity: "0.04" })
              ] }) }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "32", cy: "32", r: "28", stroke: "currentColor", strokeOpacity: "0.18", strokeWidth: "1.2" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "32", cy: "32", r: "19", stroke: "currentColor", strokeOpacity: "0.14", strokeWidth: "1", strokeDasharray: "3 3" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "32", cy: "32", r: "10", stroke: "currentColor", strokeOpacity: "0.16", strokeWidth: "1" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { x1: "32", y1: "4", x2: "32", y2: "60", stroke: "currentColor", strokeOpacity: "0.12", strokeWidth: "1" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { x1: "4", y1: "32", x2: "60", y2: "32", stroke: "currentColor", strokeOpacity: "0.12", strokeWidth: "1" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "circle",
                {
                  cx: "32",
                  cy: "32",
                  r: "24",
                  stroke: "var(--sl-accent, #2563eb)",
                  strokeWidth: "1.5",
                  className: "gaip-radar-ping"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { className: "gaip-radar-sweep", children: [
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M32 32 L32 4 A28 28 0 0 1 56.25 18 Z", fill: "url(#gaip-radar-grad)" }),
                /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                  "line",
                  {
                    x1: "32",
                    y1: "32",
                    x2: "32",
                    y2: "4",
                    stroke: "var(--sl-accent, #2563eb)",
                    strokeWidth: "1.8",
                    strokeLinecap: "round"
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "32", cy: "32", r: "3", fill: "var(--sl-accent, #2563eb)" })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 3 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { style: { fontSize: 13 }, children: label }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { fontSize: 12, opacity: 0.74 }, children: "\u0110ang \u0111\u1ED1i chi\u1EBFu b\xE1o ch\xED Tier 1\u20133 v\xE0 m\u1EA1ng x\xE3 h\u1ED9i theo th\u1EDDi gian th\u1EF1c..." })
        ] })
      ]
    }
  );
}
function SpinnerIcon({ size = 13 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 16 16",
      fill: "none",
      "aria-hidden": "true",
      className: "gaip-spinner",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "8", cy: "8", r: "6", stroke: "currentColor", strokeOpacity: "0.24", strokeWidth: "2" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "path",
          {
            d: "M8 2 A6 6 0 0 1 14 8",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round"
          }
        )
      ]
    }
  );
}

// src/client/components/Skeletons.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
function Bar({
  w,
  h = 12,
  r
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "span",
    {
      className: "gaip-skeleton",
      style: { display: "block", maxWidth: "100%", width: w, height: h, borderRadius: r }
    }
  );
}
function Pills({ widths, h = 18 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" }, children: widths.map((w, i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w, h, r: 999 }, i)) });
}
var rows = (count) => Array.from({ length: count }, (_, i) => i);
function ListSkeleton({
  label,
  count = 3
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "gaip-sl-list", role: "status", "aria-label": label, "data-gaip-skeleton": "list", children: rows(count).map((i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "gaip-sl-item", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Pills, { widths: [72, 96] }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "86%", h: 15 }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "54%", h: 11 })
  ] }, i)) });
}
function DetailSkeleton({ label }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      role: "status",
      "aria-label": label,
      "data-gaip-skeleton": "detail",
      style: { display: "flex", flexDirection: "column", gap: 12 },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "62%", h: 18 }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "38%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Pills, { widths: [150, 130, 110], h: 30 }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "100%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "94%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "72%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "100%", h: 96 })
      ]
    }
  );
}
function ReportSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      className: "gaip-sl-card",
      role: "status",
      "aria-label": "\u0110ang t\u1ED5ng h\u1EE3p b\xE1o c\xE1o theo ng\xE0y \u0111\u0103ng g\u1ED1c (+07:00)",
      "data-gaip-skeleton": "report",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "gaip-sl-topbar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6, flex: "1 1 280px" }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "70%", h: 15 }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "92%" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "46%" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Pills, { widths: [124, 66, 70, 96], h: 28 })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "gaip-sl-kpi-grid", children: rows(4).map((i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "52%" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "34%", h: 26 })
        ] }, i)) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "gaip-sl-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("table", { className: "gaip-sl-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: [96, 48, 140, 120, 90].map((w, i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("th", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w }) }, i)) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tbody", { children: rows(5).map((row) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: [76, 28, 90, 104, 56].map((w, i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w }) }, i)) }, row)) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "34%", h: 14 }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "88%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "80%" })
      ]
    }
  );
}
function WatchlistSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "div",
    {
      className: "gaip-sl-list",
      role: "status",
      "aria-label": "\u0110ang t\u1EA3i danh s\xE1ch Watchlist",
      "data-gaip-skeleton": "watchlists",
      children: rows(2).map((i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "gaip-sl-item", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "gaip-sl-wl-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "gaip-sl-wl-info", style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: 180, h: 15 }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "72%" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "gaip-sl-wl-actions", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Pills, { widths: [74, 44, 44], h: 28 }) })
      ] }) }, i))
    }
  );
}
function SourceGridSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "div",
    {
      role: "status",
      "aria-label": "\u0110ang t\u1EA3i c\u1EA5u h\xECnh ngu\u1ED3n thu th\u1EADp",
      "data-gaip-skeleton": "sources",
      style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 },
      children: rows(4).map((i) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
        "div",
        {
          className: "gaip-sl-item",
          style: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "62%", h: 14 }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: 14, h: 14, r: 3 })
          ]
        },
        i
      ))
    }
  );
}
function BadgeSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { role: "status", "aria-label": "\u0110ang ki\u1EC3m tra kh\xF3a", "data-gaip-skeleton": "badge", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: 96, h: 18, r: 999 }) });
}
function DraftSkeleton({ label }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      className: "gaip-sl-draft-box gaip-ai-bar",
      role: "status",
      "aria-live": "polite",
      "data-gaip-skeleton": "draft",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SpinnerIcon, {}),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: label }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "gaip-ai-dots", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", {}),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", {}),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", {})
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "58%", h: 14 }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "100%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "92%" }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Bar, { w: "76%" })
      ]
    }
  );
}

// src/client/motion-styles.ts
var MOTION_CSS = `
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
`;

// src/client/styles.ts
var STYLE_ELEMENT_ID = "gaip-social-listening-styles";
var DASHBOARD_CSS = `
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

  /* Semantic badge & status tokens \u2014 Light */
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

  /* Semantic badge & status tokens \u2014 Dark (WCAG AA >= 4.5:1 on #191714) */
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
  outline: none;
  color: var(--sl-accent);
}

.gaip-sl-tab[data-active='true'] {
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
  transition: width 420ms var(--sl-ease-out);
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

/* ---- v0.5 case handling flow ---- */
.gaip-flow { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.gaip-flow-head { display: flex; flex-direction: column; gap: 8px; }
.gaip-flow-title { font-size: 16px; line-height: 1.35; overflow-wrap: anywhere; }
.gaip-flow-small { font-size: 12px; }
.gaip-flow-block { display: block; }
.gaip-flow-nowrap { white-space: nowrap; font-variant-numeric: tabular-nums; }
.gaip-flow-chip { border-color: var(--sl-border); }
.gaip-flow-chip[data-tone='info'] { background: var(--sl-info-bg); color: var(--sl-info); border-color: var(--sl-info-border); }
.gaip-flow-chip[data-tone='ok'] { background: var(--sl-ok-bg); color: var(--sl-ok); border-color: var(--sl-ok-border); }
.gaip-flow-chip[data-tone='warn'] { background: var(--sl-warn-bg); color: var(--sl-warn); border-color: var(--sl-warn-border); }
.gaip-flow-chip[data-tone='danger'] { background: var(--sl-danger-bg); color: var(--sl-danger); border-color: var(--sl-danger-border); }
.gaip-flow-chip[data-tone='neutral'] { background: var(--sl-neutral-bg); color: var(--sl-neutral); border-color: var(--sl-neutral-border); }
.gaip-flow-chip + *, * + .gaip-flow-chip { margin-left: 4px; }

.gaip-flow-steps { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.gaip-flow-step {
  display: flex; flex-direction: column; gap: 2px; text-align: left; cursor: pointer;
  padding: 8px 10px; font: inherit; font-size: 12px; color: var(--sl-muted);
  background: var(--sl-control-bg); border: 1px solid var(--sl-border); border-top: 3px solid var(--sl-border);
  border-radius: var(--sl-radius-sm); min-width: 0;
}
.gaip-flow-step b { color: inherit; font-size: 12.5px; overflow-wrap: anywhere; }
.gaip-flow-step[data-reached='true'] { border-top-color: var(--sl-accent-solid); color: var(--sl-fg-muted); }
.gaip-flow-step[aria-selected='true'] { background: var(--sl-accent-bg); border-color: var(--sl-accent-border); border-top-color: var(--sl-accent-solid); color: var(--sl-accent); }
.gaip-flow-step:focus-visible { outline: 2px solid var(--sl-accent-solid); outline-offset: 2px; }

.gaip-flow-gridbox { container: gaip-flow / inline-size; min-width: 0; }
.gaip-flow-grid { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 12px; align-items: start; }
.gaip-flow-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.gaip-flow-side { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.gaip-flow-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.gaip-flow-card p { margin: 0; }
.gaip-flow-h { margin: 0; font-size: 14px; }
.gaip-flow-sub { margin: 6px 0 0; font-size: 12.5px; }
.gaip-flow-list, .gaip-flow-statements, .gaip-flow-sources, .gaip-flow-suggest, .gaip-flow-tasks, .gaip-flow-log { margin: 0; padding-left: 20px; }
.gaip-flow-list li, .gaip-flow-statements li { margin-bottom: 6px; overflow-wrap: anywhere; }
.gaip-flow-sources { font-size: 12px; color: var(--sl-fg-muted); }
.gaip-flow-cite { color: var(--sl-accent); font-weight: 700; margin-left: 2px; }
.gaip-flow-quote { font-size: 12px; color: var(--sl-fg-muted); }
.gaip-flow-quote summary { cursor: pointer; }
.gaip-flow-quote blockquote { margin: 4px 0 0; padding-left: 8px; border-left: 2px solid var(--sl-border-strong); overflow-wrap: anywhere; }
.gaip-flow-note { border: 1px dashed var(--sl-warn-border); background: var(--sl-warn-bg); color: var(--sl-fg); border-radius: var(--sl-radius-sm); padding: 8px 12px; font-size: 12.5px; }
.gaip-flow-form { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.gaip-flow-form .gaip-sl-input { flex: 1 1 180px; min-width: 0; }
.gaip-flow-textarea { width: 100%; resize: vertical; font: inherit; }
.gaip-flow-option { display: flex; gap: 10px; align-items: flex-start; border: 1px solid var(--sl-border); border-radius: var(--sl-radius-sm); padding: 10px 12px; cursor: pointer; }
.gaip-flow-option[data-selected='true'] { border-color: var(--sl-accent-border); background: var(--sl-accent-bg); }
.gaip-flow-option input { margin-top: 3px; }

.gaip-flow-bars { display: flex; gap: 14px; align-items: flex-end; min-height: 96px; overflow-x: auto; padding-bottom: 2px; }
.gaip-flow-bar { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 12px; color: var(--sl-fg-muted); }
.gaip-flow-bar i { display: block; width: 44px; background: var(--sl-accent-solid); border-radius: 4px 4px 0 0; }
.gaip-flow-table-wrap { overflow-x: auto; }
.gaip-flow-table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.gaip-flow-table th, .gaip-flow-table td { border-bottom: 1px solid var(--sl-border); padding: 6px 8px 6px 0; text-align: left; vertical-align: top; }
.gaip-flow-table td:last-child { min-width: 200px; overflow-wrap: anywhere; }
.gaip-flow-suggest { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.gaip-flow-suggest li { display: flex; gap: 10px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; border: 1px solid var(--sl-border); border-radius: var(--sl-radius-sm); padding: 8px 10px; }
.gaip-flow-suggest li > div:first-child { min-width: 0; flex: 1 1 220px; overflow-wrap: anywhere; }

.gaip-flow-tasks, .gaip-flow-log { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.gaip-flow-task { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; border: 1px solid var(--sl-border); border-radius: var(--sl-radius-sm); padding: 8px 10px; }
.gaip-flow-task-main { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; min-width: 0; }
.gaip-flow-task[data-done='true'] .gaip-flow-task-title { text-decoration: line-through; color: var(--sl-fg-muted); }
.gaip-flow-log li { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 8px; font-size: 12.5px; }
.gaip-flow-summary { max-height: 360px; overflow: auto; white-space: pre-wrap; }

.gaip-flow-create { display: flex; flex-direction: column; gap: 6px; }
.gaip-flow-picker { max-height: 170px; overflow-y: auto; border: 1px solid var(--sl-border); border-radius: var(--sl-radius-sm); padding: 4px 8px; display: flex; flex-direction: column; gap: 4px; }
.gaip-flow-pick { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; cursor: pointer; overflow-wrap: anywhere; }

@container gaip-flow (max-width: 640px) {
  .gaip-flow-grid { grid-template-columns: minmax(0, 1fr); }
}
@container sl-panel (max-width: 740px) {
  .gaip-flow-grid { grid-template-columns: minmax(0, 1fr); }
  .gaip-flow-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .gaip-flow-log li { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
@media (max-width: 760px) {
  .gaip-flow-grid { grid-template-columns: minmax(0, 1fr); }
  .gaip-flow-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .gaip-flow-log li { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
${MOTION_CSS}`;
function mountDashboardStyles() {
  if (typeof document === "undefined" || !document.head) {
    return () => {
    };
  }
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    existing.textContent = DASHBOARD_CSS;
    return () => {
      existing.remove();
    };
  }
  const el = document.createElement("style");
  el.id = STYLE_ELEMENT_ID;
  el.textContent = DASHBOARD_CSS;
  document.head.appendChild(el);
  return () => {
    el.remove();
  };
}

// src/client/slots/ConfigForm.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
var CREDENTIAL_FIELDS = [
  {
    ref: "APIFY_API_TOKEN",
    label: "Apify API Token (MXH c\xF4ng khai & B\xE1o ch\xED)",
    placeholder: "apify_api_...",
    hint: "D\xF9ng \u0111\u1EC3 thu th\u1EADp b\xE0i \u0111\u0103ng Facebook, TikTok, YouTube v\xE0 tin t\u1EE9c qua Apify."
  },
  {
    ref: "SMCC_API_KEY",
    label: "SMCC.vn API Key (T\xF9y ch\u1ECDn \u2014 Giai \u0111o\u1EA1n 2)",
    placeholder: "Nh\u1EADp kh\xF3a API SMCC.vn...",
    hint: "Cung c\u1EA5p l\u01B0\u1EE3t \u0111\u1ECDc th\u1EF1c t\u1EBF c\u1EE7a b\xE1o ch\xED khi \u0111\u01B0\u1EE3c c\u1EA5p quy\u1EC1n k\u1EBFt n\u1ED1i."
  },
  {
    ref: "SOCIALHEAT_API_KEY",
    label: "SocialHeat API Key (T\xF9y ch\u1ECDn \u2014 Giai \u0111o\u1EA1n 2)",
    placeholder: "Nh\u1EADp kh\xF3a API SocialHeat...",
    hint: "Cung c\u1EA5p ch\u1EC9 s\u1ED1 ti\u1EBFp c\u1EADn v\xE0 ph\xE2n t\xEDch MXH chuy\xEAn s\xE2u."
  },
  {
    ref: "CRISIS_WEBHOOK_URL",
    label: "Webhook C\u1EA3nh b\xE1o Kh\u1EE7ng ho\u1EA3ng (Slack / Teams / Zalo)",
    placeholder: "https://hooks.slack.com/services/...",
    hint: "T\xF9y ch\u1ECDn: g\u1EEDi c\u1EA3nh b\xE1o C\u1EA5p 2\u20133 ra nh\xF3m Marcom b\xEAn c\u1EA1nh th\xF4ng b\xE1o trong GenAI Platform."
  }
];
function ConfigSummaryView() {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: "C\u1EA5u h\xECnh kh\xF3a API (Apify, SMCC, SocialHeat) v\xE0 Webhook c\u1EA3nh b\xE1o kh\u1EE7ng ho\u1EA3ng." });
}
function ConfigEditorView({ ctx, compact = false }) {
  const [infoMap, setInfoMap] = (0, import_react2.useState)({});
  const [drafts, setDrafts] = (0, import_react2.useState)({});
  const [busyRef, setBusyRef] = (0, import_react2.useState)(null);
  const [notice, setNotice] = (0, import_react2.useState)(null);
  const credentialsApi = ctx?.remote?.credentials;
  const [checking, setChecking] = (0, import_react2.useState)(typeof credentialsApi?.describe === "function");
  const refresh = (0, import_react2.useCallback)(async () => {
    if (!credentialsApi || typeof credentialsApi.describe !== "function") return;
    try {
      const refs = CREDENTIAL_FIELDS.map((f) => f.ref);
      const res = await credentialsApi.describe(refs);
      const unwrapped = unwrapRemoteResult(res);
      if (!unwrapped.ok) {
        setNotice({
          type: "error",
          text: `Kh\xF4ng \u0111\u1ECDc \u0111\u01B0\u1EE3c tr\u1EA1ng th\xE1i kh\xF3a b\u1EA3o m\u1EADt: ${unwrapped.errorMessage}`
        });
        return;
      }
      if (unwrapped.value && typeof unwrapped.value === "object") {
        setInfoMap(unwrapped.value);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setNotice({
        type: "error",
        text: `Kh\xF4ng \u0111\u1ECDc \u0111\u01B0\u1EE3c tr\u1EA1ng th\xE1i kh\xF3a b\u1EA3o m\u1EADt: ${msg}`
      });
    } finally {
      setChecking(false);
    }
  }, [credentialsApi]);
  (0, import_react2.useEffect)(() => {
    if (typeof document !== "undefined" && document.head && !document.getElementById(STYLE_ELEMENT_ID)) {
      mountDashboardStyles();
    }
    void refresh();
    if (ctx?.remote && typeof ctx.remote.$on === "function") {
      return ctx.remote.$on("credentials/reference-updated", () => {
        void refresh();
      });
    }
    return void 0;
  }, [ctx, refresh]);
  const handleSave = async (ref) => {
    const val = (drafts[ref] ?? "").trim();
    if (!val) {
      setNotice({ type: "error", text: `Vui l\xF2ng nh\u1EADp gi\xE1 tr\u1ECB tr\u01B0\u1EDBc khi l\u01B0u cho ${ref}.` });
      return;
    }
    if (!credentialsApi || typeof credentialsApi.set !== "function") {
      setNotice({
        type: "error",
        text: `Kh\xF4ng th\u1EC3 l\u01B0u kh\xF3a ${ref}: kho b\u1EA3o m\u1EADt ch\u01B0a s\u1EB5n s\xE0ng tr\xEAn GenAI Platform.`
      });
      return;
    }
    setBusyRef(ref);
    setNotice(null);
    try {
      const res = await credentialsApi.set(ref, val);
      const unwrapped = unwrapRemoteResult(res);
      if (!unwrapped.ok) {
        setNotice({ type: "error", text: `L\u01B0u th\u1EA5t b\u1EA1i (${ref}): ${unwrapped.errorMessage}` });
        return;
      }
      setDrafts((prev) => ({ ...prev, [ref]: "" }));
      await refresh();
      setNotice({
        type: "ok",
        text: `\u0110\xE3 l\u01B0u an to\xE0n kh\xF3a ${ref} v\xE0o kho b\u1EA3o m\u1EADt c\u1EE7a GenAI Platform.`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setNotice({ type: "error", text: `L\u01B0u th\u1EA5t b\u1EA1i (${ref}): ${msg}` });
    } finally {
      setBusyRef(null);
    }
  };
  const handleUnset = async (ref) => {
    if (!credentialsApi || typeof credentialsApi.unset !== "function") {
      setNotice({
        type: "error",
        text: `Kh\xF4ng th\u1EC3 x\xF3a kh\xF3a ${ref}: kho b\u1EA3o m\u1EADt ch\u01B0a s\u1EB5n s\xE0ng tr\xEAn GenAI Platform.`
      });
      return;
    }
    setBusyRef(ref);
    setNotice(null);
    try {
      const res = await credentialsApi.unset(ref);
      const unwrapped = unwrapRemoteResult(res);
      if (!unwrapped.ok) {
        setNotice({ type: "error", text: `X\xF3a th\u1EA5t b\u1EA1i (${ref}): ${unwrapped.errorMessage}` });
        return;
      }
      await refresh();
      setNotice({ type: "ok", text: `\u0110\xE3 x\xF3a kh\xF3a ${ref}.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setNotice({ type: "error", text: `X\xF3a th\u1EA5t b\u1EA1i (${ref}): ${msg}` });
    } finally {
      setBusyRef(null);
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        gap: compact ? "10px" : "14px",
        padding: compact ? "4px 0" : "12px 0",
        fontSize: "13px"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: "4px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { style: { fontSize: "14px" }, children: "K\u1EBFt n\u1ED1i ngu\u1ED3n d\u1EEF li\u1EC7u & K\xEAnh c\u1EA3nh b\xE1o" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "gaip-sl-muted", style: { color: "var(--sl-muted)" }, children: "Ngu\u1ED3n RSS b\xE1o ch\xED Vi\u1EC7t Nam v\xE0 Google News ho\u1EA1t \u0111\u1ED9ng ngay kh\xF4ng c\u1EA7n kh\xF3a. Nh\u1EADp th\xEAm c\xE1c kh\xF3a d\u01B0\u1EDBi \u0111\xE2y \u0111\u1EC3 m\u1EDF r\u1ED9ng m\u1EA1ng x\xE3 h\u1ED9i v\xE0 g\u1EEDi c\u1EA3nh b\xE1o t\u1EF1 \u0111\u1ED9ng tr\xEAn GenAI Platform." })
        ] }),
        notice ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
          "div",
          {
            className: "gaip-sl-notice",
            "data-tone": notice.type === "error" ? "error" : "ok",
            children: notice.text
          }
        ) : null,
        CREDENTIAL_FIELDS.map((field) => {
          const info = infoMap[field.ref] ?? {};
          const configured = Boolean(info.configured);
          const writable = info.writable !== false;
          const isBusy = busyRef === field.ref;
          return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
            "div",
            {
              style: {
                border: "1px solid var(--sl-border, rgba(128,128,128,0.22))",
                borderRadius: "var(--sl-radius-sm, 8px)",
                background: "var(--sl-surface, transparent)",
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: "6px"
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
                  "div",
                  {
                    style: {
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap"
                    },
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: field.label }),
                      checking ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(BadgeSkeleton, {}) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                        "span",
                        {
                          className: "gaip-sl-badge",
                          style: configured ? {
                            background: "var(--sl-ok-bg)",
                            color: "var(--sl-ok)",
                            borderColor: "var(--sl-ok-border)"
                          } : {
                            background: "var(--sl-neutral-bg)",
                            color: "var(--sl-neutral)",
                            borderColor: "var(--sl-neutral-border)"
                          },
                          children: configured ? `\u0110\xE3 c\u1EA5u h\xECnh${info.source ? ` \xB7 ${info.source}` : ""}` : "Ch\u01B0a c\u1EA5u h\xECnh"
                        }
                      )
                    ]
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: "12px", color: "var(--sl-muted)" }, children: field.hint }),
                /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { display: "flex", gap: "8px", alignItems: "center", marginTop: "2px", flexWrap: "wrap" }, children: [
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                    "input",
                    {
                      type: "password",
                      className: "gaip-sl-input",
                      value: drafts[field.ref] ?? "",
                      placeholder: configured && info.masked ? `Hi\u1EC7n t\u1EA1i: ${info.masked}` : field.placeholder,
                      disabled: !writable || isBusy,
                      onChange: (e) => {
                        const nextVal = e.target.value;
                        setDrafts((prev) => ({ ...prev, [field.ref]: nextVal }));
                      },
                      style: {
                        flex: 1,
                        minWidth: "180px"
                      }
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                    "button",
                    {
                      type: "button",
                      className: "gaip-sl-btn",
                      disabled: !writable || isBusy,
                      onClick: () => {
                        void handleSave(field.ref);
                      },
                      children: isBusy ? "\u0110ang l\u01B0u..." : "L\u01B0u"
                    }
                  ),
                  configured && writable ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                    "button",
                    {
                      type: "button",
                      className: "gaip-sl-btn gaip-sl-btn-danger",
                      disabled: isBusy,
                      onClick: () => {
                        void handleUnset(field.ref);
                      },
                      children: "X\xF3a"
                    }
                  ) : null
                ] })
              ]
            },
            field.ref
          );
        })
      ]
    }
  );
}
function createConfigComponent(ctx) {
  return function SocialListeningConfigPage(props) {
    if (props && props.view === "summary") {
      return import_react2.default.createElement(ConfigSummaryView, null);
    }
    return import_react2.default.createElement(ConfigEditorView, { ctx });
  };
}

// src/client/components/Transitions.tsx
var import_react3 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
var REVEAL_EXIT_MS = 260;
function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function slideDirection(from, to) {
  return to < from ? "back" : "forward";
}
function Reveal({ open, className, children }) {
  const lastChildren = (0, import_react3.useRef)(children);
  if (open) lastChildren.current = children;
  const [mounted, setMounted] = (0, import_react3.useState)(open);
  (0, import_react3.useEffect)(() => {
    if (open) {
      setMounted(true);
      return void 0;
    }
    const timer = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : REVEAL_EXIT_MS);
    return () => clearTimeout(timer);
  }, [open]);
  if (!open && !mounted) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "div",
    {
      className: className ? `gaip-reveal ${className}` : "gaip-reveal",
      "data-state": open ? "open" : "closing",
      "aria-hidden": open ? void 0 : true,
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "gaip-reveal-inner", children: open ? children : lastChildren.current })
    }
  );
}
function SlideIndicator({ variant }) {
  const ref = (0, import_react3.useRef)(null);
  const [box, setBox] = (0, import_react3.useState)(null);
  (0, import_react3.useLayoutEffect)(() => {
    const host = ref.current?.parentElement;
    if (!host) return void 0;
    const measure = () => {
      const active = host.querySelector(':scope > [data-active="true"]');
      if (!active) {
        delete host.dataset.hasIndicator;
        setBox(null);
        return;
      }
      host.dataset.hasIndicator = "true";
      const next = {
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight
      };
      setBox(
        (prev) => prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height ? prev : next
      );
    };
    measure();
    if (typeof ResizeObserver !== "function") return void 0;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  });
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "span",
    {
      ref,
      "aria-hidden": "true",
      className: variant === "line" ? "gaip-tab-indicator" : "gaip-pill-indicator",
      style: box ? variant === "line" ? { width: box.width, transform: `translateX(${box.x}px)` } : { width: box.width, height: box.height, transform: `translate(${box.x}px, ${box.y}px)` } : { opacity: 0 }
    }
  );
}
function ProgressBar({
  done,
  total,
  label
}) {
  if (total <= 0) return null;
  const ratio = Math.min(1, Math.max(0, done / total));
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "div",
    {
      className: "gaip-progress",
      role: "progressbar",
      "aria-label": label,
      "aria-valuemin": 0,
      "aria-valuemax": total,
      "aria-valuenow": done,
      "data-complete": done >= total,
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "gaip-progress-fill", style: { transform: `scaleX(${ratio})` } })
    }
  );
}
function AiWorking({ label }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "gaip-ai-working", role: "status", "aria-live": "polite", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "gaip-ai-spark", "aria-hidden": "true", children: "\u2726" }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { children: label }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "gaip-ai-dots", "aria-hidden": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", {}),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", {}),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", {})
    ] })
  ] });
}
function CountTiles({ tiles }) {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "gaip-sl-kpi-grid", children: tiles.map((tile) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "gaip-sl-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "gaip-sl-kpi-label", children: tile.label }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "gaip-sl-kpi-value", style: tile.color ? { color: tile.color } : void 0, children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(AnimatedNumber, { value: tile.value, durationMs: 1e3 }) })
  ] }, tile.label)) });
}
function ChangeBadge({
  value,
  className,
  style,
  children
}) {
  const first = (0, import_react3.useRef)(value);
  const changed = (0, import_react3.useRef)(false);
  if (value !== first.current) changed.current = true;
  const classes = [className, changed.current ? "gaip-badge-swap" : ""].filter(Boolean).join(" ");
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: classes || void 0, style, children }, String(value));
}

// src/client/slots/CrisisToast.tsx
var import_react4 = require("react");
var import_jsx_runtime5 = require("react/jsx-runtime");
var TOAST_EXIT_MS = 260;
function CrisisAlertToast({
  ctx,
  initialAlerts,
  pollIntervalMs = 45e3
}) {
  const [alerts, setAlerts] = (0, import_react4.useState)(initialAlerts ?? []);
  const [dismissedIds, setDismissedIds] = (0, import_react4.useState)({});
  const [leavingId, setLeavingId] = (0, import_react4.useState)(null);
  (0, import_react4.useEffect)(() => {
    if (leavingId === null) return void 0;
    const timer = setTimeout(
      () => setDismissedIds((prev) => ({ ...prev, [leavingId]: true })),
      prefersReducedMotion() ? 0 : TOAST_EXIT_MS
    );
    return () => clearTimeout(timer);
  }, [leavingId]);
  const loadUnread = (0, import_react4.useCallback)(async (signal) => {
    try {
      const list = await fetchAlerts(signal);
      const highUnread = list.filter((a) => !a.readAt && a.level >= 2);
      setAlerts(highUnread);
    } catch (_err) {
    }
  }, []);
  (0, import_react4.useEffect)(() => {
    if (initialAlerts) return void 0;
    const ac = new AbortController();
    void loadUnread(ac.signal);
    const timer = typeof setInterval === "function" ? setInterval(() => {
      void loadUnread();
    }, pollIntervalMs) : void 0;
    return () => {
      ac.abort();
      if (timer !== void 0) clearInterval(timer);
    };
  }, [initialAlerts, loadUnread, pollIntervalMs]);
  const activeAlert = alerts.find((a) => !a.readAt && a.level >= 2 && !dismissedIds[a.alertId]);
  if (!activeAlert) return null;
  const badge = CRISIS_BADGE[activeAlert.level] ?? CRISIS_BADGE[2];
  const dismissAlert = (alertId) => {
    setLeavingId(alertId);
    void postAlertAction({ action: "mark_read", alertId }).catch(() => {
    });
  };
  const handleOpenDashboard = () => {
    dismissAlert(activeAlert.alertId);
    const layout = getLayoutService(ctx);
    layout?.selectPanel?.(PANEL_ID);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    "div",
    {
      className: "gaip-sl-toast-host",
      style: { pointerEvents: "none" },
      "data-gaip-sl-toast": "host",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
        "div",
        {
          "data-leaving": leavingId === activeAlert.alertId,
          className: "gaip-sl-toast-box gaip-toast-card",
          style: { pointerEvents: "auto" },
          role: "alert",
          "data-gaip-sl-toast": "box",
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
              "div",
              {
                style: {
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px"
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                    "span",
                    {
                      className: "gaip-sl-badge gaip-crisis-beacon",
                      style: { background: badge.bg, color: badge.fg, borderColor: badge.border },
                      children: badge.label
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: "11px" }, children: "C\u1EA3nh b\xE1o kh\u1EE7ng ho\u1EA3ng m\u1EDBi" })
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { style: { fontSize: "13px" }, children: safeText(activeAlert.title, "S\u1EF1 v\u1EE5 c\u1EA7n x\u1EED l\xFD ngay") }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { style: { fontSize: "12px" }, children: formatIsoDatesInText(safeText(activeAlert.summary, "Ph\xE1t hi\u1EC7n c\u1EE5m b\xE0i ti\xEAu c\u1EF1c b\u1EA5t th\u01B0\u1EDDng c\u1EA7n \u0111\u1ED9i Marcom x\xE1c minh.")) }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "2px" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "button",
                {
                  type: "button",
                  className: "gaip-sl-btn gaip-sl-btn-sm",
                  onClick: () => dismissAlert(activeAlert.alertId),
                  children: "\u0110\xF3ng"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "button",
                {
                  type: "button",
                  className: "gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm",
                  onClick: handleOpenDashboard,
                  children: "M\u1EDF H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5"
                }
              )
            ] })
          ]
        },
        activeAlert.alertId
      )
    }
  );
}

// src/client/slots/ToolCards.tsx
var import_jsx_runtime6 = require("react/jsx-runtime");
function extractFallbackText(block) {
  if (!block || typeof block !== "object") return "";
  const content = block.content;
  let text = "";
  if (typeof content === "string") {
    text = content.trim();
  } else if (Array.isArray(content)) {
    text = content.map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && typeof part.text === "string") {
        return part.text;
      }
      return "";
    }).filter(Boolean).join(" ").trim();
  } else if (content && typeof content === "object" && typeof content.message === "string") {
    text = content.message.trim();
  }
  if (text.length > 320) {
    return `${text.slice(0, 317)}...`;
  }
  return text;
}
function renderStatusCard(title, message, isError) {
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
    "div",
    {
      style: {
        border: isError ? "1px solid var(--sl-danger-border, #fecaca)" : "1px solid var(--sl-border, rgba(128,128,128,0.25))",
        borderRadius: "10px",
        padding: "10px 14px",
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        fontSize: "13px",
        background: isError ? "var(--sl-danger-bg, #fef2f2)" : "transparent",
        color: isError ? "var(--sl-danger, #991b1b)" : "inherit"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { children: title }),
        message ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontSize: "12px", color: isError ? void 0 : "var(--sl-muted, inherit)" }, children: message }) : null
      ]
    }
  );
}
function getCrisisBadge(level) {
  if (level === 0 || level === 1 || level === 2 || level === 3) {
    return CRISIS_BADGE[level];
  }
  return CRISIS_BADGE[0];
}
function getSentimentBadge(sentiment) {
  if (sentiment === "positive" || sentiment === "neutral" || sentiment === "negative") {
    return SENTIMENT_BADGE[sentiment];
  }
  return SENTIMENT_BADGE.pending;
}
function QueryMentionsCard({ phase, block }) {
  if (phase === "preparing" || phase === "start") {
    return renderStatusCard("L\u1EAFng nghe MXH & B\xE1o ch\xED", "\u0110ang truy v\u1EA5n kho tin...", false);
  }
  if (block && block.isError) {
    const errText = extractFallbackText(block) || "Kh\xF4ng th\u1EC3 truy v\u1EA5n kho tin tr\xEAn GenAI Platform.";
    return renderStatusCard("Truy v\u1EA5n kho tin kh\xF4ng th\xE0nh c\xF4ng", errText, true);
  }
  if (phase !== "result" || !block || !block.meta || typeof block.meta !== "object") {
    const fallbackText = extractFallbackText(block) || "\u0110\xE3 ho\xE0n t\u1EA5t truy v\u1EA5n kho tin.";
    return renderStatusCard("K\u1EBFt qu\u1EA3 L\u1EAFng nghe MXH & B\xE1o ch\xED", fallbackText, false);
  }
  const meta = block.meta;
  if (meta.kind !== "query_mentions" || !Array.isArray(meta.items)) {
    const fallbackText = extractFallbackText(block) || "\u0110\xE3 ho\xE0n t\u1EA5t truy v\u1EA5n kho tin.";
    return renderStatusCard("K\u1EBFt qu\u1EA3 L\u1EAFng nghe MXH & B\xE1o ch\xED", fallbackText, false);
  }
  const stats = meta.stats ?? {};
  const maxBadge = getCrisisBadge(stats.maxCrisisLevel);
  const visibleItems = meta.items.slice(0, 10);
  const remainingCount = meta.items.length - visibleItems.length;
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
    "div",
    {
      style: {
        border: "1px solid rgba(128,128,128,0.25)",
        borderRadius: "10px",
        padding: "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        fontSize: "13px"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
          "div",
          {
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              flexWrap: "wrap"
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("strong", { children: [
                "K\u1EBFt qu\u1EA3 L\u1EAFng nghe MXH & B\xE1o ch\xED (",
                formatNumber(stats.totalMatched),
                " b\xE0i)"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "span",
                {
                  style: {
                    fontSize: "11px",
                    fontWeight: 600,
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: maxBadge.bg,
                    color: maxBadge.fg,
                    border: `1px solid ${maxBadge.border}`
                  },
                  children: maxBadge.label
                }
              )
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "12px", opacity: 0.85 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
            "T\xEDch c\u1EF1c: ",
            formatNumber(stats.positive)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
            "Trung t\xEDnh: ",
            formatNumber(stats.neutral)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
            "Ti\xEAu c\u1EF1c: ",
            formatNumber(stats.negative)
          ] }),
          typeof stats.pending === "number" && stats.pending > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { children: [
            "Ch\u1EDD ph\xE2n t\xEDch: ",
            formatNumber(stats.pending)
          ] }) : null
        ] }),
        meta.items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { opacity: 0.7 }, children: "Kh\xF4ng t\xECm th\u1EA5y b\xE0i vi\u1EBFt n\xE0o kh\u1EDBp \u0111i\u1EC1u ki\u1EC7n." }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: "8px" }, children: [
          visibleItems.map((item, idx) => {
            const cBadge = getCrisisBadge(item.crisisLevel);
            const sBadge = getSentimentBadge(item.sentiment);
            const safeUrl = safeHttpUrl(item.url);
            const titleText = safeText(item.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)");
            const summaryText = typeof item.summary === "string" ? item.summary.trim() : "";
            return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
              "div",
              {
                style: {
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1px solid rgba(128,128,128,0.18)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px"
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
                    "div",
                    {
                      style: {
                        display: "flex",
                        gap: "6px",
                        alignItems: "center",
                        flexWrap: "wrap",
                        fontSize: "11px"
                      },
                      children: [
                        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                          "span",
                          {
                            style: {
                              padding: "1px 6px",
                              borderRadius: "4px",
                              background: cBadge.bg,
                              color: cBadge.fg,
                              border: `1px solid ${cBadge.border}`
                            },
                            children: cBadge.label
                          }
                        ),
                        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                          "span",
                          {
                            style: {
                              padding: "1px 6px",
                              borderRadius: "4px",
                              background: sBadge.bg,
                              color: sBadge.fg
                            },
                            children: sBadge.label
                          }
                        ),
                        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "gaip-sl-muted", style: { color: "var(--sl-muted)" }, children: `${formatVnDate(item.publishedDate)} \xB7 ${safeText(item.publisher)} (Tier ${safeText(item.publisherTier)})` })
                      ]
                    }
                  ),
                  safeUrl !== null ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                    "a",
                    {
                      href: safeUrl,
                      target: "_blank",
                      rel: "noopener noreferrer",
                      style: { fontWeight: 600, color: "inherit", textDecoration: "underline" },
                      children: titleText
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { fontWeight: 600 }, children: titleText }),
                  summaryText ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontSize: "12px", opacity: 0.8 }, children: formatIsoDatesInText(summaryText) }) : null
                ]
              },
              item.id || `item-${idx}`
            );
          }),
          remainingCount > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontSize: "12px", opacity: 0.72, fontStyle: "italic" }, children: `+${formatNumber(remainingCount)} b\xE0i vi\u1EBFt kh\xE1c...` }) : null
        ] })
      ]
    }
  );
}
function DailyPressReportCard({ phase, block }) {
  if (phase === "preparing" || phase === "start") {
    return renderStatusCard("B\xE1o c\xE1o B\xE1o ch\xED theo Ng\xE0y", "\u0110ang t\u1ED5ng h\u1EE3p b\xE1o c\xE1o b\xE1o ch\xED theo ng\xE0y...", false);
  }
  if (block && block.isError) {
    const errText = extractFallbackText(block) || "Kh\xF4ng th\u1EC3 t\u1ED5ng h\u1EE3p b\xE1o c\xE1o b\xE1o ch\xED tr\xEAn GenAI Platform.";
    return renderStatusCard("T\u1ED5ng h\u1EE3p b\xE1o c\xE1o b\xE1o ch\xED kh\xF4ng th\xE0nh c\xF4ng", errText, true);
  }
  if (phase !== "result" || !block || !block.meta || typeof block.meta !== "object") {
    const fallbackText = extractFallbackText(block) || "\u0110\xE3 ho\xE0n t\u1EA5t t\u1ED5ng h\u1EE3p b\xE1o c\xE1o b\xE1o ch\xED.";
    return renderStatusCard("B\xE1o c\xE1o B\xE1o ch\xED theo Ng\xE0y \u0111\u0103ng g\u1ED1c", fallbackText, false);
  }
  const meta = block.meta;
  if (meta.kind !== "daily_press_report" || !Array.isArray(meta.byDate)) {
    const fallbackText = extractFallbackText(block) || "\u0110\xE3 ho\xE0n t\u1EA5t t\u1ED5ng h\u1EE3p b\xE1o c\xE1o b\xE1o ch\xED.";
    return renderStatusCard("B\xE1o c\xE1o B\xE1o ch\xED theo Ng\xE0y \u0111\u0103ng g\u1ED1c", fallbackText, false);
  }
  const totals = meta.totals ?? {};
  const sourcesText = Array.isArray(totals.metricSources) && totals.metricSources.length > 0 ? totals.metricSources.map((s) => METRIC_SOURCE_LABEL[String(s)] ?? safeText(s)).join(", ") : METRIC_SOURCE_LABEL.unavailable;
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
    "div",
    {
      style: {
        border: "1px solid rgba(128,128,128,0.25)",
        borderRadius: "10px",
        padding: "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        fontSize: "13px"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
          "div",
          {
            style: {
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
              flexWrap: "wrap"
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { children: `B\xE1o c\xE1o B\xE1o ch\xED theo Ng\xE0y \u0111\u0103ng g\u1ED1c (${formatVnDate(meta.dateFrom)} \u2192 ${formatVnDate(meta.dateTo)})` }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { fontSize: "12px", opacity: 0.75 }, children: `T\u1ED5ng: ${formatNumber(totals.totalArticles)} b\xE0i` })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { fontSize: "12px", opacity: 0.82 }, children: `S\u1EAFc th\xE1i: +${formatNumber(totals.positive)} t\xEDch c\u1EF1c / ${formatNumber(totals.neutral)} trung t\xEDnh / -${formatNumber(totals.negative)} ti\xEAu c\u1EF1c \xB7 H\u1EA1ng b\xE1o: Tier 1 (${formatNumber(totals.tier1Count)}), Tier 2 (${formatNumber(totals.tier2Count)}), Tier 3 (${formatNumber(totals.tier3Count)}) \xB7 Ngu\u1ED3n ch\u1EC9 s\u1ED1: ${sourcesText}` }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { overflowX: "auto" }, children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("tr", { style: { borderBottom: "1px solid rgba(128,128,128,0.25)", textAlign: "left" }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("th", { style: { padding: "6px 8px" }, children: "Ng\xE0y \u0111\u0103ng" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("th", { style: { padding: "6px 8px" }, children: "S\u1ED1 b\xE0i" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("th", { style: { padding: "6px 8px" }, children: "S\u1EAFc th\xE1i (+/=/\u2212)" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("th", { style: { padding: "6px 8px" }, children: "L\u01B0\u1EE3t \u0111\u1ECDc / T\u01B0\u01A1ng t\xE1c" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("th", { style: { padding: "6px 8px" }, children: "H\u1EA1ng b\xE1o (T1/T2/T3)" })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("tbody", { children: meta.byDate.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("tr", { children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { colSpan: 5, style: { padding: "8px", opacity: 0.7 }, children: "Ch\u01B0a c\xF3 b\xE0i vi\u1EBFt \u0111\xFAng ch\u1EE7 \u0111\u1EC1 trong kho\u1EA3ng ng\xE0y n\xE0y." }) }) : meta.byDate.map((row, idx) => {
            const hasReadCount = typeof row.readCountTotal === "number" && Number.isFinite(row.readCountTotal);
            return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
              "tr",
              {
                style: { borderBottom: "1px solid rgba(128,128,128,0.12)" },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { style: { padding: "6px 8px", fontWeight: 500 }, children: formatVnDate(row.publishedDate) }),
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { style: { padding: "6px 8px" }, children: formatNumber(row.totalArticles) }),
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { style: { padding: "6px 8px" }, children: `+${formatNumber(row.positive)} / ${formatNumber(row.neutral)} / -${formatNumber(row.negative)}` }),
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { style: { padding: "6px 8px" }, children: hasReadCount ? `${formatNumber(row.readCountTotal)} l\u01B0\u1EE3t \u0111\u1ECDc` : `${formatNumber(row.engagementTotal)} t\u01B0\u01A1ng t\xE1c MXH` }),
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("td", { style: { padding: "6px 8px" }, children: `${formatNumber(row.tier1Count)} / ${formatNumber(row.tier2Count)} / ${formatNumber(row.tier3Count)}` })
                ]
              },
              safeText(row.publishedDate, `row-${idx}`)
            );
          }) })
        ] }) }),
        Array.isArray(meta.topClusters) && meta.topClusters.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { style: { fontSize: "12px" }, children: "C\u1EE5m s\u1EF1 ki\u1EC7n n\u1ED5i b\u1EADt" }),
          meta.topClusters.slice(0, 5).map((cluster, idx) => {
            const safeUrl = safeHttpUrl(cluster.url);
            const titleText = safeText(cluster.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)");
            return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
              "div",
              {
                style: { fontSize: "12px", display: "flex", gap: "6px", flexWrap: "wrap" },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "gaip-sl-muted", style: { color: "var(--sl-muted)" }, children: `[${formatVnDate(cluster.publishedDate)} \xB7 ${formatNumber(cluster.articleCount)} b\xE0i]` }),
                  safeUrl !== null ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                    "a",
                    {
                      href: safeUrl,
                      target: "_blank",
                      rel: "noopener noreferrer",
                      style: { color: "inherit", textDecoration: "underline" },
                      children: titleText
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: titleText }),
                  /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { opacity: 0.72 }, children: `\u2014 ${safeText(cluster.publisher)}` })
                ]
              },
              cluster.clusterId || `cluster-${idx}`
            );
          })
        ] }) : null
      ]
    }
  );
}

// src/client/tabs/ActionsTab.tsx
var import_react6 = require("react");

// src/client/tabs/CaseFlowPane.tsx
var import_react5 = require("react");

// src/case-flow.ts
var CASE_STEPS = ["triage", "issue", "press", "decision", "close"];
var CASE_STEP_LABEL = {
  triage: { title: "S\xE0ng l\u1ECDc", question: "C\xF3 \u0111\u1EE5ng t\u1EDBi m\xECnh?" },
  issue: { title: "V\u1EA5n \u0111\u1EC1", question: "Chuy\u1EC7n g\xEC, ai n\xF3i?" },
  press: { title: "B\xE1o ch\xED", question: "Lan t\u1EDBi \u0111\xE2u?" },
  decision: { title: "Quy\u1EBFt \u0111\u1ECBnh", question: "Ph\u1EA3n h\u1ED3i th\u1EBF n\xE0o?" },
  close: { title: "Th\u1EF1c hi\u1EC7n & \u0111\xF3ng", question: "Xong ch\u01B0a?" }
};
var RELEVANCE_LABEL = {
  direct: "Tr\u1EF1c ti\u1EBFp",
  indirect: "Gi\xE1n ti\u1EBFp",
  none: "Kh\xF4ng li\xEAn quan"
};
var RESPONSE_OPTION_LABEL = {
  watch: "Theo d\xF5i, ch\u01B0a ph\xE1t ng\xF4n",
  prepare: "Chu\u1EA9n b\u1ECB s\u1EB5n, ch\u01B0a c\xF4ng b\u1ED1",
  respond: "\u0110\xEDnh ch\xEDnh ho\u1EB7c ra ph\xE1t ng\xF4n"
};
var QUIET_HOURS_TO_CLOSE = 72;
function stepIndex(step) {
  return CASE_STEPS.indexOf(step);
}
function resolveFlow(item) {
  if (item.flow) return item.flow;
  if (item.status === "resolved") {
    return {
      step: "close",
      rejectedMentionIds: [],
      tasks: [],
      log: [],
      closedAt: item.updatedAt,
      closeReason: "closed"
    };
  }
  return {
    step: item.status === "new" ? "triage" : "issue",
    rejectedMentionIds: [],
    tasks: [],
    log: []
  };
}
function isOpened(flow) {
  return stepIndex(flow.step) >= stepIndex("issue") && !flow.closedAt;
}
function countByDay(articles) {
  const counts = /* @__PURE__ */ new Map();
  for (const article of articles) counts.set(article.publishedDate, (counts.get(article.publishedDate) ?? 0) + 1);
  return [...counts].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
}
function sortTimeline(articles) {
  return [...articles].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id));
}
function pendingSuggestions(item, flow) {
  let radar;
  for (const draft of item.drafts) {
    if (draft.kind === "spread_radar") radar = draft.data;
  }
  if (!radar) return [];
  const linked = new Set(item.mentionIds);
  const rejected = new Set(flow.rejectedMentionIds);
  return radar.matchedMentions.filter((m) => !linked.has(m.id) && !rejected.has(m.id));
}
function suggestDecision(flow, severity) {
  const relevance = flow.triage?.relevance;
  const confirmed = Boolean(flow.issue?.confirmedAt);
  if (relevance === "direct" && severity >= 2) {
    return {
      option: "respond",
      reason: "B\xE0i b\xE1o nh\u1EAFc tr\u1EF1c ti\u1EBFp th\u01B0\u01A1ng hi\u1EC7u v\xE0 h\u1ED3 s\u01A1 \u1EDF c\u1EA5p c\u1EA3nh b\xE1o t\u1EEB 2 tr\u1EDF l\xEAn; n\xEAn c\xF3 ph\xE1t ng\xF4n ho\u1EB7c \u0111\xEDnh ch\xEDnh."
    };
  }
  if (relevance === "direct") {
    return {
      option: "prepare",
      reason: "B\xE0i b\xE1o nh\u1EAFc tr\u1EF1c ti\u1EBFp th\u01B0\u01A1ng hi\u1EC7u nh\u01B0ng m\u1EE9c \u0111\u1ED9 c\xF2n th\u1EA5p; n\xEAn so\u1EA1n s\u1EB5n ph\xE1t ng\xF4n, ch\u01B0a c\xF4ng b\u1ED1."
    };
  }
  return {
    option: "watch",
    reason: relevance === "indirect" ? "Ch\u1EC9 li\xEAn quan gi\xE1n ti\u1EBFp (c\xF9ng \u0111\u1ECBa b\xE0n), ch\u01B0a b\xE0i n\xE0o nh\u1EAFc th\u01B0\u01A1ng hi\u1EC7u. L\xEAn ti\u1EBFng l\xFAc n\xE0y c\xF3 th\u1EC3 t\u1EF1 g\u1EAFn m\xECnh v\xE0o v\u1EE5 vi\u1EC7c." : confirmed ? "T\xF3m t\u1EAFt \u0111\xE3 x\xE1c nh\u1EADn kh\xF4ng c\xF3 \xFD n\xE0o nh\u1EAFc th\u01B0\u01A1ng hi\u1EC7u." : "Ch\u01B0a c\xF3 c\u0103n c\u1EE9 cho th\u1EA5y s\u1EF1 vi\u1EC7c \u0111\u1EE5ng t\u1EDBi th\u01B0\u01A1ng hi\u1EC7u."
  };
}
function adviseClose(flow, articles, nowIso) {
  const openTasks = flow.tasks.filter((t) => !t.done).length;
  const newest = articles.map((a) => Date.parse(a.publishedAt)).filter((t) => Number.isFinite(t)).reduce((max, t) => max === null || t > max ? t : max, null);
  const quietHours = newest === null ? null : Math.max(0, Math.floor((Date.parse(nowIso) - newest) / 36e5));
  return {
    suggest: isOpened(flow) && openTasks === 0 && quietHours !== null && quietHours >= QUIET_HOURS_TO_CLOSE,
    quietHours,
    openTasks
  };
}
function formatDay(isoDate) {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}
function formatVietnamDateTime(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const shifted = new Date(ms + 7 * 36e5).toISOString();
  return `${formatDay(shifted.slice(0, 10))} ${shifted.slice(11, 16)}`;
}
function describeArticleCount(linked, loaded) {
  const missing = Math.max(0, linked - loaded);
  return missing > 0 ? `${linked} b\xE0i li\xEAn k\u1EBFt (${missing} b\xE0i kh\xF4ng c\xF2n trong kho)` : `${linked} b\xE0i`;
}
function nextAction(flow, view, viewedStep = flow.step) {
  if (flow.closedAt) {
    return flow.closeReason === "dismissed" ? "H\u1ED3 s\u01A1 \u0111\xE3 b\u1ECF qua. C\xF3 th\u1EC3 m\u1EDF l\u1EA1i n\u1EBFu c\xF3 b\xE0i m\u1EDBi nh\u1EAFc t\u1EDBi th\u01B0\u01A1ng hi\u1EC7u." : "H\u1ED3 s\u01A1 \u0111\xE3 \u0111\xF3ng. T\u1EA3i b\u1EA3n t\u1ED5ng k\u1EBFt 1 trang ho\u1EB7c m\u1EDF l\u1EA1i n\u1EBFu c\xF3 b\xE0i m\u1EDBi.";
  }
  switch (viewedStep) {
    case "triage":
      if (!flow.triage) return 'B\u1EA5m "\u0110\xE1nh gi\xE1 li\xEAn quan" \u0111\u1EC3 xem s\u1EF1 vi\u1EC7c c\xF3 \u0111\u1EE5ng t\u1EDBi th\u01B0\u01A1ng hi\u1EC7u kh\xF4ng.';
      if (flow.triage.decision === "watch") return "\u0110ang ch\u1EC9 theo d\xF5i. M\u1EDF h\u1ED3 s\u01A1 khi c\xF3 b\xE0i nh\u1EAFc t\u1EDBi th\u01B0\u01A1ng hi\u1EC7u.";
      return "Quy\u1EBFt \u0111\u1ECBnh m\u1EDF h\u1ED3 s\u01A1, ch\u1EC9 theo d\xF5i hay b\u1ECF qua (c\u1EA7n ghi l\xFD do).";
    case "issue":
      if (!flow.issue) return "T\u1EA3i to\xE0n v\u0103n b\xE0i v\xE0 t\u1EA1o t\xF3m t\u1EAFt; m\u1ED7i \xFD ph\u1EA3i c\xF3 b\xE0i ngu\u1ED3n.";
      if (!flow.issue.confirmedAt) return "M\u1EDF b\xE0i ngu\u1ED3n ki\u1EC3m tra t\u1EEBng \xFD, r\u1ED3i x\xE1c nh\u1EADn t\xF3m t\u1EAFt ho\u1EB7c giao ng\u01B0\u1EDDi x\xE1c minh.";
      return "T\xF3m t\u1EAFt \u0111\xE3 x\xE1c nh\u1EADn. Sang b\u01B0\u1EDBc B\xE1o ch\xED.";
    case "press":
      if (view.pendingSuggestions > 0) return `Duy\u1EC7t ${view.pendingSuggestions} b\xE0i m\u1EDBi \u0111\u01B0\u1EE3c g\u1EE3i \xFD, nh\u1EADn ho\u1EB7c lo\u1EA1i t\u1EEBng b\xE0i.`;
      return "Xem \u0111\u1ED9 lan truy\u1EC1n, th\xEAm b\xE0i c\xF2n thi\u1EBFu b\u1EB1ng link, r\u1ED3i sang b\u01B0\u1EDBc Quy\u1EBFt \u0111\u1ECBnh.";
    case "decision":
      return flow.decision ? "\u0110\xE3 ch\u1ED1t c\xE1ch x\u1EED l\xFD. Sang b\u01B0\u1EDBc Th\u1EF1c hi\u1EC7n & \u0111\xF3ng." : 'Ch\u1ECDn m\u1ED9t h\u01B0\u1EDBng x\u1EED l\xFD r\u1ED3i b\u1EA5m "Ch\u1ED1t quy\u1EBFt \u0111\u1ECBnh"; c\xF3 th\u1EC3 nh\u1EDD AI so\u1EA1n nh\xE1p t\u1EEB b\u01B0\u1EDBc 2 v\xE0 3.';
    case "close":
      if (view.advice.openTasks > 0) return `C\xF2n ${view.advice.openTasks} vi\u1EC7c ch\u01B0a xong. Ho\xE0n th\xE0nh ho\u1EB7c giao l\u1EA1i tr\u01B0\u1EDBc khi \u0111\xF3ng.`;
      if (view.advice.suggest) return `\u0110\xE3 ${view.advice.quietHours} gi\u1EDD kh\xF4ng c\xF3 b\xE0i m\u1EDBi v\xE0 kh\xF4ng c\xF2n vi\u1EC7c d\u1EDF: n\xEAn \u0111\xF3ng h\u1ED3 s\u01A1.`;
      return "Th\xEAm vi\u1EC7c c\u1EA7n l\xE0m v\xE0 ng\u01B0\u1EDDi ph\u1EE5 tr\xE1ch. \u0110\xF3ng h\u1ED3 s\u01A1 khi 72 gi\u1EDD kh\xF4ng c\xF3 b\xE0i m\u1EDBi v\xE0 h\u1EBFt vi\u1EC7c d\u1EDF.";
  }
}

// src/client/tabs/CaseFlowPane.tsx
var import_jsx_runtime7 = require("react/jsx-runtime");
var RELEVANCE_TONE = {
  direct: "danger",
  indirect: "warn",
  none: "neutral"
};
function statusChip(item) {
  const flow = resolveFlow(item);
  if (flow.closedAt) {
    return flow.closeReason === "dismissed" ? { label: "\u0110\xE3 b\u1ECF qua", tone: "neutral" } : { label: "\u0110\xE3 \u0111\xF3ng", tone: "ok" };
  }
  if (flow.step === "triage" && flow.triage?.decision === "watch") return { label: "\u0110ang theo d\xF5i", tone: "info" };
  if (flow.step === "triage") return { label: "Ch\u1EDD s\xE0ng l\u1ECDc", tone: "info" };
  return { label: CASE_STATUS_LABEL[item.status], tone: "info" };
}
function todayVietnam() {
  return new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
}
function Chip({ tone, children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "gaip-sl-badge gaip-flow-chip", "data-tone": tone, children });
}
function CaseFlowPane(props) {
  const { caseItem, articles, busy, locked, onFlowOp } = props;
  const flow = (0, import_react5.useMemo)(() => resolveFlow(caseItem), [caseItem]);
  const [viewStep, setViewStep] = (0, import_react5.useState)(props.initialStep ?? flow.step);
  const flowKey = `${flow.step}|${flow.closedAt ?? ""}`;
  const shownKey = (0, import_react5.useRef)(flowKey);
  (0, import_react5.useEffect)(() => {
    if (shownKey.current === flowKey) return;
    shownKey.current = flowKey;
    setViewStep(flow.step);
  }, [flowKey, flow.step]);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const timeline = (0, import_react5.useMemo)(() => sortTimeline(articles ?? []), [articles]);
  const first = timeline[0];
  const latest = timeline[timeline.length - 1];
  const suggestions = (0, import_react5.useMemo)(() => pendingSuggestions(caseItem, flow), [caseItem, flow]);
  const advice = (0, import_react5.useMemo)(() => adviseClose(flow, timeline, nowIso), [flow, timeline, nowIso]);
  const withText = (articles ?? []).filter((a) => a.hasFullText).length;
  const total = articles?.length ?? caseItem.mentionIds.length;
  const severity = CRISIS_BADGE[caseItem.severity] ?? CRISIS_BADGE[0];
  const status = statusChip(caseItem);
  const isBusy = (op) => busy.includes(`flow:${op}`);
  const anyFlowBusy = busy.some((key) => key.startsWith("flow:"));
  const run = (op, successText) => onFlowOp(caseItem.id, op, successText);
  const closed = Boolean(flow.closedAt);
  const opened = isOpened(flow);
  const [dismissOpen, setDismissOpen] = (0, import_react5.useState)(false);
  const [dismissReason, setDismissReason] = (0, import_react5.useState)("");
  const triageView = /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_jsx_runtime7.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Li\xEAn quan th\u01B0\u01A1ng hi\u1EC7u" }),
    flow.triage ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("p", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: RELEVANCE_TONE[flow.triage.relevance], children: RELEVANCE_LABEL[flow.triage.relevance] }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "gaip-sl-muted", children: [
          " ",
          `\u0110\xE1nh gi\xE1 l\xFAc ${formatVietnamDateTime(flow.triage.assessedAt)}`
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-list", children: flow.triage.reasons.map((r, i) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: r }, i)) }),
      flow.triage.unknowns.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { className: "gaip-flow-sub", children: "Ch\u01B0a r\xF5" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-list", children: flow.triage.unknowns.map((r, i) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: r }, i)) })
      ] }) : null
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "Ch\u01B0a \u0111\xE1nh gi\xE1. H\u1EC7 th\u1ED1ng s\u1EBD x\xE9t ti\xEAu \u0111\u1EC1 v\xE0 n\u1ED9i dung c\xE1c b\xE0i c\u1EE7a h\u1ED3 s\u01A1." }),
    flow.triage?.decision ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-decided", children: `\u0110\xE3 ch\u1ECDn: ${flow.triage.decision === "open" ? "M\u1EDF h\u1ED3 s\u01A1" : flow.triage.decision === "watch" ? "Ch\u1EC9 theo d\xF5i" : "B\u1ECF qua"}${flow.triage.decidedBy ? ` \xB7 ${flow.triage.decidedBy}` : ""}${flow.triage.dismissReason ? ` \xB7 L\xFD do: ${flow.triage.dismissReason}` : ""}` }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn gaip-sl-btn-sm",
        disabled: locked || closed,
        onClick: () => void run({ op: "assess_triage" }, "\u0110\xE3 \u0111\xE1nh gi\xE1 m\u1EE9c \u0111\u1ED9 li\xEAn quan th\u01B0\u01A1ng hi\u1EC7u."),
        children: [
          isBusy("assess_triage") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
          flow.triage ? "\u0110\xE1nh gi\xE1 l\u1EA1i" : "\u0110\xE1nh gi\xE1 li\xEAn quan"
        ]
      }
    ) }),
    closed ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn gaip-sl-btn-primary",
        disabled: locked,
        onClick: () => void run({ op: "reopen" }, "\u0110\xE3 m\u1EDF l\u1EA1i h\u1ED3 s\u01A1."),
        children: "M\u1EDF l\u1EA1i h\u1ED3 s\u01A1"
      }
    ) }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: locked,
            onClick: () => void run({ op: "decide_triage", decision: "open" }, "\u0110\xE3 m\u1EDF h\u1ED3 s\u01A1 \u0111\u1EC3 x\u1EED l\xFD."),
            children: "M\u1EDF h\u1ED3 s\u01A1"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: locked,
            onClick: () => void run({ op: "decide_triage", decision: "watch" }, "H\u1ED3 s\u01A1 \u1EDF ch\u1EBF \u0111\u1ED9 ch\u1EC9 theo d\xF5i."),
            children: "Ch\u1EC9 theo d\xF5i"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", disabled: locked, onClick: () => setDismissOpen((v) => !v), children: "B\u1ECF qua (ghi l\xFD do)" })
      ] }),
      dismissOpen ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "text",
            className: "gaip-sl-input",
            "aria-label": "L\xFD do b\u1ECF qua",
            placeholder: "L\xFD do b\u1ECF qua h\u1ED3 s\u01A1 (b\u1EAFt bu\u1ED9c)",
            value: dismissReason,
            onChange: (e) => setDismissReason(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-danger",
            disabled: locked || dismissReason.trim().length < 3,
            onClick: () => void run({ op: "decide_triage", decision: "dismiss", reason: dismissReason.trim() }, "\u0110\xE3 b\u1ECF qua h\u1ED3 s\u01A1.").then(
              (res) => {
                if (res) {
                  setDismissOpen(false);
                  setDismissReason("");
                }
              }
            ),
            children: "X\xE1c nh\u1EADn b\u1ECF qua"
          }
        )
      ] }) : null
    ] })
  ] }) });
  const [verifier, setVerifier] = (0, import_react5.useState)(flow.issue?.verifier ?? "");
  const [textNote, setTextNote] = (0, import_react5.useState)(null);
  const loadTexts = async () => {
    const res = await run({ op: "load_texts" });
    if (!res?.textResults) return;
    const ok = res.textResults.filter((r) => r.ok).length;
    const failed = res.textResults.filter((r) => !r.ok);
    const reasons = /* @__PURE__ */ new Map();
    for (const f of failed) reasons.set(f.error ?? "Kh\xF4ng r\xF5 nguy\xEAn nh\xE2n", (reasons.get(f.error ?? "Kh\xF4ng r\xF5 nguy\xEAn nh\xE2n") ?? 0) + 1);
    const why = [...reasons].map(([reason, count]) => `${count} b\xE0i: ${reason}`).join(" \xB7 ");
    setTextNote(`\u0110\xE3 t\u1EA3i to\xE0n v\u0103n ${ok}/${res.textResults.length} b\xE0i.${failed.length > 0 ? ` Kh\xF4ng \u0111\u1ECDc \u0111\u01B0\u1EE3c ${why}` : ""}`);
  };
  const generateIssue = async () => {
    if (articles && withText < total) await loadTexts();
    await run({ op: "generate_issue" }, "\u0110\xE3 t\u1EA1o t\xF3m t\u1EAFt. H\xE3y m\u1EDF b\xE0i ngu\u1ED3n ki\u1EC3m tra t\u1EEBng \xFD.");
  };
  const articleById = (0, import_react5.useMemo)(() => new Map((articles ?? []).map((a) => [a.id, a])), [articles]);
  const citeNumbers = (0, import_react5.useMemo)(() => {
    const order = [];
    for (const statement of flow.issue?.statements ?? []) {
      for (const source of statement.sources) if (!order.includes(source.mentionId)) order.push(source.mentionId);
    }
    return order;
  }, [flow.issue]);
  const issueView = /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Chuy\u1EC7n g\xEC \u0111ang x\u1EA3y ra" }),
      articles && total > 0 && withText < total ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-flow-note", role: "note", children: withText === 0 ? `H\u1EC7 th\u1ED1ng m\u1EDBi l\u01B0u ti\xEAu \u0111\u1EC1 v\xE0 t\xEAn b\xE1o c\u1EE7a ${total} b\xE0i, ch\u01B0a c\xF3 to\xE0n v\u0103n. T\xF3m t\u1EAFt ch\u1EC9 d\u1EF1a tr\xEAn ti\xEAu \u0111\u1EC1.` : `\u0110\xE3 c\xF3 to\xE0n v\u0103n ${withText}/${total} b\xE0i; ${total - withText} b\xE0i c\xF2n l\u1EA1i ch\u1EC9 d\u1EF1a tr\xEAn ti\xEAu \u0111\u1EC1.` }) : null,
      textNote ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: textNote }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: locked || closed || articles === null,
            onClick: () => void generateIssue(),
            children: [
              isBusy("generate_issue") || isBusy("load_texts") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
              isBusy("load_texts") ? "\u0110ang t\u1EA3i to\xE0n v\u0103n..." : isBusy("generate_issue") ? "\u0110ang t\u1EA1o t\xF3m t\u1EAFt..." : flow.issue ? "T\u1EA1o l\u1EA1i t\xF3m t\u1EAFt" : "T\u1EA1o t\xF3m t\u1EAFt"
            ]
          }
        ),
        articles && withText < total ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", disabled: locked || closed, onClick: () => void loadTexts(), children: "T\u1EA3i to\xE0n v\u0103n" }) : null
      ] }),
      isBusy("generate_issue") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(DraftSkeleton, { label: "AI \u0111ang \u0111\u1ECDc c\xE1c b\xE0i v\xE0 t\xF3m t\u1EAFt c\xF3 ngu\u1ED3n..." }) : null,
      flow.issue ? flow.issue.statements.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ol", { className: "gaip-flow-statements", children: flow.issue.statements.map((s) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: s.text }),
          s.sources.map((src) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("sup", { className: "gaip-flow-cite", children: `[${citeNumbers.indexOf(src.mentionId) + 1}]` }, src.mentionId)),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("details", { className: "gaip-flow-quote", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("summary", { children: "Xem \u0111o\u1EA1n tr\xEDch" }),
            s.sources.map((src) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("blockquote", { children: `\u201C${src.quote}\u201D \u2014 ${safeText(articleById.get(src.mentionId)?.publisher, "b\xE0i \u0111\xE3 x\xF3a")}` }, src.mentionId))
          ] })
        ] }, s.id)) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-sources", children: citeNumbers.map((id, i) => {
          const a = articleById.get(id);
          const url = a ? safeHttpUrl(a.url) : null;
          return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { children: [
            `[${i + 1}] `,
            a ? `${a.publisher} \xB7 ${formatVietnamDateTime(a.publishedAt)} \xB7 ` : "B\xE0i \u0111\xE3 b\u1ECB x\xF3a kh\u1ECFi kho \xB7 ",
            a && url ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("a", { href: url, target: "_blank", rel: "noopener noreferrer", className: "gaip-sl-link", children: "M\u1EDF b\xE0i" }) : null
          ] }, id);
        }) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: `T\u1EA1o l\xFAc ${formatVietnamDateTime(flow.issue.generatedAt)} \xB7 ${flow.issue.basis === "full_text" ? "\u0111\u1ECDc to\xE0n v\u0103n" : flow.issue.basis === "mixed" ? "to\xE0n v\u0103n m\u1ED9t ph\u1EA7n" : "ch\u1EC9 theo ti\xEAu \u0111\u1EC1"}` })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-flow-note", children: "Kh\xF4ng \xFD n\xE0o c\xF3 b\xE0i ngu\u1ED3n x\xE1c th\u1EF1c, n\xEAn ch\u01B0a c\xF3 d\u1EEF ki\u1EC7n n\xE0o \u0111\u1EC3 hi\u1EC3n th\u1ECB." }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "Ch\u01B0a c\xF3 t\xF3m t\u1EAFt. M\u1ED7i \xFD trong t\xF3m t\u1EAFt ph\u1EA3i c\xF3 b\xE0i ngu\u1ED3n k\xE8m \u0111o\u1EA1n tr\xEDch." }),
      flow.issue && flow.issue.unsupported.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-note", role: "note", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { children: "\xDD ch\u01B0a c\xF3 ngu\u1ED3n x\xE1c th\u1EF1c (kh\xF4ng d\xF9ng nh\u01B0 d\u1EEF ki\u1EC7n)" }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-list", children: flow.issue.unsupported.map((u, i) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: u }, i)) })
      ] }) : null
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "\u0110i\u1EC1u ch\u01B0a r\xF5" }),
      flow.issue && flow.issue.unknowns.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-list", children: flow.issue.unknowns.map((u, i) => /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("li", { children: u }, i)) }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: flow.issue ? "Kh\xF4ng c\xF3 \u0111i\u1EC1u g\xEC \u0111\u01B0\u1EE3c ghi nh\u1EADn l\xE0 ch\u01B0a r\xF5." : "Hi\u1EC7n ra sau khi t\u1EA1o t\xF3m t\u1EAFt." }),
      flow.issue?.verifier ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: `\u0110\xE3 giao ${flow.issue.verifier} x\xE1c minh${flow.issue.verifierRequestedAt ? ` l\xFAc ${formatVietnamDateTime(flow.issue.verifierRequestedAt)}` : ""}.` }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "text",
            className: "gaip-sl-input",
            "aria-label": "Ng\u01B0\u1EDDi x\xE1c minh",
            placeholder: "Ng\u01B0\u1EDDi x\xE1c minh",
            value: verifier,
            onChange: (e) => setVerifier(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: locked || closed || !flow.issue || verifier.trim().length === 0,
            onClick: () => void run({ op: "assign_verifier", verifier: verifier.trim() }, "\u0110\xE3 giao ng\u01B0\u1EDDi x\xE1c minh v\xE0 th\xEAm vi\u1EC7c v\xE0o b\u01B0\u1EDBc 5."),
            children: "Giao ng\u01B0\u1EDDi x\xE1c minh"
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-primary",
          disabled: locked || closed || !opened || !flow.issue || flow.issue.statements.length === 0 || Boolean(flow.issue.confirmedAt),
          onClick: () => void run({ op: "confirm_issue" }, "\u0110\xE3 x\xE1c nh\u1EADn t\xF3m t\u1EAFt."),
          children: flow.issue?.confirmedAt ? "\u0110\xE3 x\xE1c nh\u1EADn" : "X\xE1c nh\u1EADn t\xF3m t\u1EAFt"
        }
      ) }),
      flow.issue?.confirmedAt ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: `${flow.issue.confirmedBy ?? ""} x\xE1c nh\u1EADn l\xFAc ${formatVietnamDateTime(flow.issue.confirmedAt)}` }) : !opened && !closed ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: "C\u1EA7n b\u1EA5m \u201CM\u1EDF h\u1ED3 s\u01A1\u201D \u1EDF b\u01B0\u1EDBc 1 tr\u01B0\u1EDBc khi x\xE1c nh\u1EADn." }) : null
    ] })
  ] });
  const [linkUrl, setLinkUrl] = (0, import_react5.useState)("");
  const [linkNote, setLinkNote] = (0, import_react5.useState)(null);
  const days = (0, import_react5.useMemo)(() => countByDay(timeline), [timeline]);
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const addLink = async () => {
    setLinkNote(null);
    const res = await run({ op: "add_link", url: linkUrl.trim() });
    if (!res?.addedArticle) return;
    setLinkUrl("");
    setLinkNote(
      res.addedArticle.alreadyInCase ? "B\xE0i n\xE0y \u0111\xE3 c\xF3 trong h\u1ED3 s\u01A1." : `\u0110\xE3 th\xEAm: ${res.addedArticle.title}${res.addedArticle.hasFullText ? " (\u0111\xE3 l\u01B0u to\xE0n v\u0103n)" : ""}.`
    );
  };
  const pressView = /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "S\u1ED1 b\xE0i theo ng\xE0y" }),
      articles === null ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(DraftSkeleton, { label: "\u0110ang t\u1EA3i danh s\xE1ch b\xE0i..." }) : days.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "H\u1ED3 s\u01A1 ch\u01B0a c\xF3 b\xE0i n\xE0o." }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        "div",
        {
          className: "gaip-flow-bars",
          role: "img",
          "aria-label": days.map((d) => `${formatDay(d.date).slice(0, 5)}: ${d.count} b\xE0i`).join(", "),
          children: days.map((d) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-bar", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: formatNumber(d.count) }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("i", { style: { height: `${Math.max(4, Math.round(d.count / maxDay * 64))}px` } }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: formatDay(d.date).slice(0, 5) })
          ] }, d.date))
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "D\xF2ng th\u1EDDi gian b\xE0i b\xE1o" }),
      timeline.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-flow-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("table", { className: "gaip-flow-table", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("tr", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("th", { children: "Gi\u1EDD \u0111\u0103ng" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("th", { children: "B\xE1o" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("th", { children: "Ti\xEAu \u0111\u1EC1" })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("tbody", { children: timeline.map((a, idx) => {
          const url = safeHttpUrl(a.url);
          return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("td", { className: "gaip-flow-nowrap", children: formatVietnamDateTime(a.publishedAt) }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("td", { children: [
              safeText(a.publisher),
              idx === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: "info", children: "\u0111\u1EA7u ti\xEAn" }) : null
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("td", { children: url ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("a", { href: url, target: "_blank", rel: "noopener noreferrer", className: "gaip-sl-link", children: safeText(a.title) }) : safeText(a.title) })
          ] }, a.id);
        }) })
      ] }) }) : null,
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h4", { className: "gaip-flow-sub", children: "B\xE0i m\u1EDBi \u0111\u01B0\u1EE3c g\u1EE3i \xFD" }),
      suggestions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "Ch\u01B0a c\xF3 b\xE0i g\u1EE3i \xFD ch\u1EDD duy\u1EC7t. B\u1EA5m \u201CQu\xE9t \u0111\u1ED9 lan truy\u1EC1n\u201D \u0111\u1EC3 t\xECm th\xEAm b\xE0i." }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-suggest", children: suggestions.map((m) => {
        const url = safeHttpUrl(m.url);
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { children: [
            url ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("a", { href: url, target: "_blank", rel: "noopener noreferrer", className: "gaip-sl-link", children: safeText(m.title) }) : safeText(m.title),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-muted gaip-flow-small", children: `${safeText(m.sourceName)} \xB7 ${formatDay(m.publishedDate)}` })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-sm gaip-sl-btn-primary",
                disabled: locked || closed,
                onClick: () => void run({ op: "review_suggestion", mentionId: m.id, accept: true }, "\u0110\xE3 nh\u1EADn b\xE0i v\xE0o h\u1ED3 s\u01A1."),
                children: "Nh\u1EADn"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-sm",
                disabled: locked || closed,
                onClick: () => void run({ op: "review_suggestion", mentionId: m.id, accept: false }, "\u0110\xE3 lo\u1EA1i b\xE0i g\u1EE3i \xFD."),
                children: "Lo\u1EA1i"
              }
            )
          ] })
        ] }, m.id);
      }) }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("button", { type: "button", className: "gaip-sl-btn", disabled: locked, onClick: props.onRunRadar, children: [
        busy.includes("spread-radar") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
        busy.includes("spread-radar") ? "\u0110ang qu\xE9t \u0111\u1ED9 lan truy\u1EC1n..." : "Qu\xE9t \u0111\u1ED9 lan truy\u1EC1n"
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h4", { className: "gaip-flow-sub", children: "Th\xEAm b\xE0i b\u1EB1ng link" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "url",
            className: "gaip-sl-input",
            "aria-label": "Link b\xE0i b\xE1o",
            placeholder: "D\xE1n link b\xE0i b\xE1o (https://...)",
            value: linkUrl,
            onChange: (e) => setLinkUrl(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: locked || closed || linkUrl.trim().length === 0,
            onClick: () => void addLink(),
            children: [
              isBusy("add_link") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
              "Th\xEAm b\xE0i"
            ]
          }
        )
      ] }),
      linkNote ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: linkNote }) : null
    ] }),
    props.radarPanel
  ] });
  const suggestion = (0, import_react5.useMemo)(() => suggestDecision(flow, caseItem.severity), [flow, caseItem.severity]);
  const [option, setOption] = (0, import_react5.useState)(flow.decision?.option ?? suggestion.option);
  const [decisionNote, setDecisionNote] = (0, import_react5.useState)(flow.decision?.note ?? "");
  (0, import_react5.useEffect)(() => {
    if (flow.decision) setOption(flow.decision.option);
  }, [flow.decision]);
  const optionReason = {
    watch: "Ch\u01B0a ph\xE1t ng\xF4n; ti\u1EBFp t\u1EE5c theo d\xF5i b\xE0i m\u1EDBi.",
    prepare: "So\u1EA1n s\u1EB5n ph\xE1t ng\xF4n ph\xF2ng khi x\xE1c minh th\u1EA5y c\xF3 li\xEAn quan.",
    respond: "AI so\u1EA1n nh\xE1p t\u1EEB b\u01B0\u1EDBc 2 v\xE0 3; ng\u01B0\u1EDDi ph\u1EE5 tr\xE1ch t\u1EF1 quy\u1EBFt \u0111\u1ECBnh n\u1ED9i dung g\u1EEDi \u0111i."
  };
  const decisionView = /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Ch\u1ECDn c\xE1ch x\u1EED l\xFD" }),
      ["watch", "prepare", "respond"].map((value) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "gaip-flow-option", "data-selected": option === value, children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "radio",
            name: `decision-${caseItem.id}`,
            checked: option === value,
            disabled: closed,
            onChange: () => setOption(value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { children: RESPONSE_OPTION_LABEL[value] }),
          suggestion.option === value ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: "ok", children: "G\u1EE3i \xFD" }) : null,
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "gaip-sl-muted gaip-flow-small gaip-flow-block", children: suggestion.option === value ? suggestion.reason : optionReason[value] })
        ] })
      ] }, value)),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        "textarea",
        {
          className: "gaip-sl-input gaip-flow-textarea",
          "aria-label": "Ghi ch\xFA quy\u1EBFt \u0111\u1ECBnh",
          placeholder: "Ghi ch\xFA (t\xF9y ch\u1ECDn)",
          rows: 2,
          value: decisionNote,
          onChange: (e) => setDecisionNote(e.target.value)
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: locked || closed || !opened,
            onClick: () => void run({ op: "decide_response", option, note: decisionNote.trim() || void 0 }, "\u0110\xE3 ch\u1ED1t quy\u1EBFt \u0111\u1ECBnh."),
            children: [
              isBusy("decide_response") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
              "Ch\u1ED1t quy\u1EBFt \u0111\u1ECBnh"
            ]
          }
        ),
        flow.decision && flow.decision.option !== "watch" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: locked || closed,
            onClick: () => void run({ op: "draft_response" }, "\u0110\xE3 so\u1EA1n nh\xE1p t\u1EEB t\xF3m t\u1EAFt v\xE0 d\xF2ng th\u1EDDi gian b\xE1o ch\xED."),
            children: [
              isBusy("draft_response") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
              isBusy("draft_response") ? "AI \u0111ang so\u1EA1n nh\xE1p..." : flow.decision.draftId ? "So\u1EA1n l\u1EA1i nh\xE1p b\u1EB1ng AI" : "AI so\u1EA1n nh\xE1p t\u1EEB b\u01B0\u1EDBc 2 v\xE0 3"
            ]
          }
        ) : null
      ] }),
      !opened && !closed ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: "C\u1EA7n m\u1EDF h\u1ED3 s\u01A1 \u1EDF b\u01B0\u1EDBc 1 tr\u01B0\u1EDBc khi ch\u1ED1t quy\u1EBFt \u0111\u1ECBnh." }) : null,
      flow.decision ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: `\u0110\xE3 ch\u1ED1t: ${RESPONSE_OPTION_LABEL[flow.decision.option]} \xB7 ${flow.decision.decidedBy} \xB7 ${formatVietnamDateTime(flow.decision.decidedAt)}` }) : null,
      flow.decision && flow.decision.option !== "watch" && !flow.issue?.confirmedAt ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-flow-note", children: "T\xF3m t\u1EAFt \u1EDF b\u01B0\u1EDBc 2 ch\u01B0a \u0111\u01B0\u1EE3c x\xE1c nh\u1EADn; b\u1EA3n nh\xE1p d\u1EF1a tr\xEAn c\xE1c \xFD c\xF3 ngu\u1ED3n nh\u01B0ng ch\u01B0a \u0111\u01B0\u1EE3c ng\u01B0\u1EDDi x\xE1c nh\u1EADn." }) : null
    ] }),
    props.draftPanel,
    props.alertPanel
  ] });
  const [taskTitle, setTaskTitle] = (0, import_react5.useState)("");
  const [taskAssignee, setTaskAssignee] = (0, import_react5.useState)("");
  const [taskDue, setTaskDue] = (0, import_react5.useState)("");
  const [confirmClose, setConfirmClose] = (0, import_react5.useState)(false);
  const today = todayVietnam();
  const logNewest = (0, import_react5.useMemo)(() => [...flow.log].reverse(), [flow.log]);
  const addTask = async () => {
    const res = await run({ op: "add_task", title: taskTitle.trim(), assignee: taskAssignee.trim() || void 0, due: taskDue || void 0 }, "\u0110\xE3 th\xEAm vi\u1EC7c.");
    if (res) {
      setTaskTitle("");
      setTaskAssignee("");
      setTaskDue("");
    }
  };
  const taskRow = (task) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { className: "gaip-flow-task", "data-done": task.done, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("label", { className: "gaip-flow-task-main", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
        "input",
        {
          type: "checkbox",
          checked: task.done,
          disabled: locked,
          onChange: () => void run({ op: "set_task", taskId: task.id, done: !task.done })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "gaip-flow-task-title", children: task.title }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "gaip-sl-muted gaip-flow-small gaip-flow-block", children: [
          `${task.assignee ?? "Ch\u01B0a giao ng\u01B0\u1EDDi"}${task.due ? ` \xB7 h\u1EA1n ${formatDay(task.due)}` : ""}`,
          !task.done && task.due && task.due < today ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: "danger", children: "Qu\xE1 h\u1EA1n" }) : null
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn gaip-sl-btn-sm",
        disabled: locked,
        "aria-label": `X\xF3a vi\u1EC7c ${task.title}`,
        onClick: () => void run({ op: "remove_task", taskId: task.id }),
        children: "X\xF3a"
      }
    )
  ] }, task.id);
  const closeView = /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Vi\u1EC7c c\u1EA7n l\xE0m" }),
      flow.tasks.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "Ch\u01B0a c\xF3 vi\u1EC7c n\xE0o." }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-tasks", children: flow.tasks.map(taskRow) }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-form gaip-flow-task-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "text",
            className: "gaip-sl-input",
            "aria-label": "Vi\u1EC7c c\u1EA7n l\xE0m",
            placeholder: "Vi\u1EC7c c\u1EA7n l\xE0m",
            value: taskTitle,
            onChange: (e) => setTaskTitle(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "text",
            className: "gaip-sl-input",
            "aria-label": "Ng\u01B0\u1EDDi ph\u1EE5 tr\xE1ch vi\u1EC7c",
            placeholder: "Ng\u01B0\u1EDDi ph\u1EE5 tr\xE1ch",
            value: taskAssignee,
            onChange: (e) => setTaskAssignee(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "input",
          {
            type: "date",
            className: "gaip-sl-input",
            "aria-label": "H\u1EA1n ho\xE0n th\xE0nh",
            value: taskDue,
            onChange: (e) => setTaskDue(e.target.value)
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", disabled: locked || taskTitle.trim().length === 0, onClick: () => void addTask(), children: "Th\xEAm vi\u1EC7c" })
      ] })
    ] }),
    props.checklistPanel,
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Nh\u1EADt k\xFD x\u1EED l\xFD" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: "T\u1EF1 ghi ai quy\u1EBFt \u0111\u1ECBnh g\xEC, l\xFAc n\xE0o, \u0111\xE3 g\u1EEDi c\u1EA3nh b\xE1o n\xE0o." }),
      logNewest.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: "Ch\u01B0a c\xF3 ghi nh\u1EADn." }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("ul", { className: "gaip-flow-log", children: logNewest.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("li", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "gaip-flow-nowrap gaip-sl-muted", children: formatVietnamDateTime(entry.at) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { children: entry.actor }),
          ` \xB7 ${entry.text}`
        ] })
      ] }, entry.id)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "\u0110\xF3ng h\u1ED3 s\u01A1" }),
      closed ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("p", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: "ok", children: flow.closeReason === "dismissed" ? "\u0110\xE3 b\u1ECF qua" : "\u0110\xE3 \u0111\xF3ng" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "gaip-sl-muted", children: [
            " ",
            `${flow.closedBy ?? ""} \xB7 ${formatVietnamDateTime(flow.closedAt ?? "")}`
          ] })
        ] }),
        flow.closeSummary ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("pre", { className: "gaip-sl-pre gaip-flow-summary", children: flow.closeSummary }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", onClick: () => props.onCopy(flow.closeSummary ?? "", "b\u1EA3n t\u1ED5ng k\u1EBFt"), children: "Sao ch\xE9p t\u1ED5ng k\u1EBFt" }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn",
                onClick: () => downloadTextFile(`tong-ket-${caseItem.id}.md`, flow.closeSummary ?? "", "text/markdown;charset=utf-8"),
                children: "T\u1EA3i t\u1ED5ng k\u1EBFt (.md)"
              }
            )
          ] })
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", disabled: locked, onClick: () => void run({ op: "reopen" }, "\u0110\xE3 m\u1EDF l\u1EA1i h\u1ED3 s\u01A1."), children: "M\u1EDF l\u1EA1i h\u1ED3 s\u01A1" }) })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: advice.suggest ? "gaip-flow-note" : "gaip-sl-muted", children: advice.suggest ? `G\u1EE3i \xFD \u0111\xF3ng: ${advice.quietHours} gi\u1EDD kh\xF4ng c\xF3 b\xE0i m\u1EDBi v\xE0 kh\xF4ng c\xF2n vi\u1EC7c d\u1EDF.` : `G\u1EE3i \xFD \u0111\xF3ng khi 72 gi\u1EDD kh\xF4ng c\xF3 b\xE0i m\u1EDBi v\xE0 kh\xF4ng c\xF2n vi\u1EC7c d\u1EDF.${advice.quietHours !== null ? ` Hi\u1EC7n: ${advice.quietHours} gi\u1EDD t\u1EEB b\xE0i m\u1EDBi nh\u1EA5t, ${advice.openTasks} vi\u1EC7c d\u1EDF.` : ""}` }),
        confirmClose ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-note", role: "alert", children: [
          `C\xF2n ${advice.openTasks} vi\u1EC7c ch\u01B0a xong. \u0110\xF3ng h\u1ED3 s\u01A1 v\u1EABn gi\u1EEF c\xE1c vi\u1EC7c n\xE0y trong t\u1ED5ng k\u1EBFt.`,
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-actions-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-danger",
                disabled: locked,
                onClick: () => void run({ op: "close", acknowledgeOpenTasks: true }, "\u0110\xE3 \u0111\xF3ng h\u1ED3 s\u01A1 v\xE0 t\u1EA1o b\u1EA3n t\u1ED5ng k\u1EBFt.").then(() => setConfirmClose(false)),
                children: "V\u1EABn \u0111\xF3ng h\u1ED3 s\u01A1"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", className: "gaip-sl-btn", onClick: () => setConfirmClose(false), children: "H\u1EE7y" })
          ] })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: locked || !opened,
            onClick: () => advice.openTasks > 0 ? setConfirmClose(true) : void run({ op: "close" }, "\u0110\xE3 \u0111\xF3ng h\u1ED3 s\u01A1 v\xE0 t\u1EA1o b\u1EA3n t\u1ED5ng k\u1EBFt."),
            children: [
              isBusy("close") ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(SpinnerIcon, {}) : null,
              "\u0110\xF3ng h\u1ED3 s\u01A1"
            ]
          }
        ) }),
        !opened ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted gaip-flow-small", children: "H\u1ED3 s\u01A1 ch\u01B0a m\u1EDF x\u1EED l\xFD; d\xF9ng \u201CB\u1ECF qua\u201D \u1EDF b\u01B0\u1EDBc 1 n\u1EBFu kh\xF4ng c\u1EA7n x\u1EED l\xFD." }) : null
      ] })
    ] })
  ] });
  const views = {
    triage: triageView,
    issue: issueView,
    press: pressView,
    decision: decisionView,
    close: closeView
  };
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow", "data-busy": anyFlowBusy, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-meta-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "span",
          {
            className: "gaip-sl-badge",
            style: { background: severity.bg, color: severity.fg, borderColor: severity.border },
            children: severity.label
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Chip, { tone: status.tone, children: status.label })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-topbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { className: "gaip-flow-title", children: safeText(caseItem.title) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-actions-row", children: props.headerActions })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-sl-muted gaip-flow-small", children: first && latest ? `B\xE0i \u0111\u1EA7u ti\xEAn ${formatVietnamDateTime(first.publishedAt)} (${safeText(first.publisher)}) \xB7 b\xE0i m\u1EDBi nh\u1EA5t ${formatVietnamDateTime(latest.publishedAt)} (${safeText(latest.publisher)}) \xB7 ${describeArticleCount(caseItem.mentionIds.length, total)}` : props.articlesError ? props.articlesError : articles === null ? "\u0110ang t\u1EA3i b\xE0i c\u1EE7a h\u1ED3 s\u01A1..." : "H\u1ED3 s\u01A1 ch\u01B0a c\xF3 b\xE0i n\xE0o." }),
      props.ownerRow
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-flow-steps", role: "tablist", "aria-label": "5 b\u01B0\u1EDBc x\u1EED l\xFD h\u1ED3 s\u01A1", children: CASE_STEPS.map((step, idx) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
      "button",
      {
        type: "button",
        role: "tab",
        className: "gaip-flow-step",
        "aria-selected": viewStep === step,
        "data-reached": stepIndex(step) <= stepIndex(flow.step),
        "data-current": flow.step === step,
        onClick: () => setViewStep(step),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("b", { children: `${idx + 1}. ${CASE_STEP_LABEL[step].title}` }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { children: CASE_STEP_LABEL[step].question })
        ]
      },
      step
    )) }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-flow-gridbox", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-flow-grid", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "gaip-flow-main", role: "tabpanel", children: views[viewStep] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("aside", { className: "gaip-flow-side", children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "Vi\u1EC7c ti\u1EBFp theo" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { children: nextAction(flow, { pendingSuggestions: suggestions.length, advice }, viewStep) })
        ] }),
        articles && total > 0 && withText < total ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("h3", { className: "gaip-flow-h", children: "L\u01B0u \xFD d\u1EEF li\u1EC7u" }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "gaip-sl-muted", children: withText === 0 ? `H\u1EC7 th\u1ED1ng m\u1EDBi l\u01B0u ti\xEAu \u0111\u1EC1 v\xE0 t\xEAn b\xE1o c\u1EE7a ${total} b\xE0i. Mu\u1ED1n c\xF3 t\xF3m t\u1EAFt \u0111\xE1ng tin ph\u1EA3i \u0111\u1ECDc \u0111\u01B0\u1EE3c to\xE0n v\u0103n: b\u1EA5m "T\u1EA3i to\xE0n v\u0103n" \u1EDF b\u01B0\u1EDBc 2.` : `\u0110\xE3 c\xF3 to\xE0n v\u0103n ${withText}/${total} b\xE0i. ${total - withText} b\xE0i c\xF2n l\u1EA1i ch\u1EC9 c\xF3 ti\xEAu \u0111\u1EC1 v\xE0 t\xEAn b\xE1o.` })
        ] }) : null
      ] })
    ] }) })
  ] });
}

// src/client/tabs/ActionsTab.tsx
var import_jsx_runtime8 = require("react/jsx-runtime");
var CASE_STATUS_ORDER = [
  "new",
  "verifying",
  "pending_approval",
  "mitigating",
  "resolved"
];
var BRANCH_ORDER = ["crisis", "social_care", "opportunity"];
function listStatusLabel(item) {
  const flow = resolveFlow(item);
  if (flow.closedAt) return flow.closeReason === "dismissed" ? "\u0110\xE3 b\u1ECF qua" : "\u0110\xE3 \u0111\xF3ng";
  if (flow.step === "triage") return flow.triage?.decision === "watch" ? "\u0110ang theo d\xF5i" : "Ch\u1EDD s\xE0ng l\u1ECDc";
  return CASE_STATUS_LABEL[item.status];
}
var CHECKLIST_DEBOUNCE_MS = 400;
var CHECKLIST_SAVED_BADGE_MS = 2e3;
var RADAR_TREND_BADGE = {
  calm: {
    label: "Y\xEAn \u1EAFng",
    bg: "var(--sl-ok-bg)",
    fg: "var(--sl-ok)",
    border: "var(--sl-ok-border)"
  },
  rising: {
    label: "\u0110ang t\u0103ng",
    bg: "var(--sl-orange-bg)",
    fg: "var(--sl-orange)",
    border: "var(--sl-orange-border)"
  },
  surging: {
    label: "\u0110ang b\xF9ng ph\xE1t",
    bg: "var(--sl-danger-bg)",
    fg: "var(--sl-danger)",
    border: "var(--sl-danger-border)"
  }
};
function resolveChecklistAction(item) {
  const dept = (item.department || "").normalize("NFC").toLowerCase();
  const task = (item.action || "").normalize("NFC").toLowerCase();
  if (/\bpr\b|truyền thông|báo chí/.test(dept)) {
    return { kind: "create_watchlist", label: "+ B\xE1m t\u1EEB kh\xF3a v\u1EE5 n\xE0y" };
  }
  if (/ban lãnh đạo|bgđ|lãnh đạo|ban giám đốc/.test(dept)) {
    return { kind: "exec_brief", label: "So\u1EA1n tin nhanh 30s" };
  }
  if (/pháp chế|vận hành|hiện trường|lưu trú|an ninh/.test(dept)) {
    return { kind: "verify_email", label: "So\u1EA1n Email x\xE1c minh" };
  }
  if (/cskh|social care|tổng đài|chăm sóc khách|fanpage/.test(dept)) {
    return { kind: "cskh_faq", label: "Sinh FAQ t\u1ED5ng \u0111\xE0i" };
  }
  if (/theo dõi từ khóa|bám từ khóa|watchlist|quét từ khóa/.test(task)) {
    return { kind: "create_watchlist", label: "+ B\xE1m t\u1EEB kh\xF3a v\u1EE5 n\xE0y" };
  }
  if (/phê duyệt|báo cáo lãnh đạo|trình duyệt|tin nhanh/.test(task)) {
    return { kind: "exec_brief", label: "So\u1EA1n tin nhanh 30s" };
  }
  if (/xác minh|hiện trường|lưu trú|an ninh|pháp lý/.test(task)) {
    return { kind: "verify_email", label: "So\u1EA1n Email x\xE1c minh" };
  }
  if (/tổng đài|fanpage|cskh|social care|khách hàng|faq/.test(task)) {
    return { kind: "cskh_faq", label: "Sinh FAQ t\u1ED5ng \u0111\xE0i" };
  }
  return { kind: "generic_task", label: "AI l\xE0m gi\xFAp" };
}
function formatCrisisPackMarkdown(pack, title) {
  const lines = [
    `# B\u1ED9 \u1EE8ng ph\xF3 Kh\u1EE7ng ho\u1EA3ng: ${title}`,
    "",
    "## 1. T\xF3m t\u1EAFt b\u1EA3n ch\u1EA5t s\u1EF1 v\u1EE5 & L\xFD do x\u1EBFp c\u1EA5p",
    pack.incidentSummary,
    "",
    `L\xFD do x\u1EBFp c\u1EA5p: ${pack.severityJustification}`,
    "",
    "## 2. Th\xF4ng c\xE1o t\u1EA1m th\u1EDDi (Holding Statement)",
    pack.holdingStatement,
    "",
    "## 3. B\u1ED9 C\xE2u h\u1ECFi & Tr\u1EA3 l\u1EDDi (Q&A)",
    ...pack.qna.map((qa, i) => `${i + 1}. **H\u1ECFi:** ${qa.question}
   **\u0110\xE1p:** ${qa.answer}`),
    "",
    "## 4. Checklist h\xE0nh \u0111\u1ED9ng 0\u201324 gi\u1EDD",
    ...pack.checklist.map(
      (c) => `- [${c.done ? "x" : " "}] (${c.window} \xB7 ${c.department}) ${c.action}`
    ),
    "",
    "## 5. L\u01B0u \xFD Ng\u01B0\u1EDDi ph\xE1t ng\xF4n",
    "- **N\xEAn n\xF3i:** " + pack.spokespersonNotes.say.join("; "),
    "- **Tr\xE1nh n\xF3i:** " + pack.spokespersonNotes.avoid.join("; ")
  ];
  return lines.join("\n");
}
function formatOpportunityMarkdown(brief, title) {
  return [
    `# G\xF3i C\u01A1 h\u1ED9i Truy\u1EC1n th\xF4ng & Brief Video: ${title}`,
    "",
    "## Nh\xE1p b\xE0i Facebook n\u1ED1i s\xF3ng",
    brief.facebookPostDraft,
    "",
    "## G\xF3c khai th\xE1c PR",
    ...brief.prAngles.map(
      (a, i) => `${i + 1}. **${a.headline}** (${a.targetOutletTier}) \u2014 ${a.angle}`
    ),
    "",
    `## Brief Video ng\u1EAFn: ${brief.videoBrief.title} (${brief.videoBrief.durationSec}s)`,
    `- Hook 3s \u0111\u1EA7u: ${brief.videoBrief.hook3s}`,
    ...brief.videoBrief.scenes.map(
      (s, i) => `- C\u1EA3nh ${i + 1} (${s.beat}): H\xECnh \u1EA3nh: ${s.visual} | L\u1EDDi b\xECnh: ${s.voiceover}`
    ),
    `- Th\xF4ng \u0111i\u1EC7p ch\xEDnh: ${brief.videoBrief.keyMessage}`,
    `- CTA: ${brief.videoBrief.cta}`
  ].join("\n");
}
function ActionsTab({
  ctx,
  navigationTarget,
  initialBranch,
  initialStep,
  initialCases,
  initialMentions,
  initialError,
  onOpenCasesChange,
  onChanged
}) {
  const [branch, setBranch] = (0, import_react6.useState)(
    navigationTarget?.branch ?? initialBranch ?? "crisis"
  );
  const [direction, setDirection] = (0, import_react6.useState)("forward");
  const selectBranch = (next) => {
    setDirection(slideDirection(BRANCH_ORDER.indexOf(branch), BRANCH_ORDER.indexOf(next)));
    setBranch(next);
  };
  const [cases, setCases] = (0, import_react6.useState)(initialCases ?? []);
  const [mentions, setMentions] = (0, import_react6.useState)(initialMentions ?? []);
  const [loading, setLoading] = (0, import_react6.useState)(
    initialCases === void 0 && initialMentions === void 0 && !initialError
  );
  const [error, setError] = (0, import_react6.useState)(initialError ?? null);
  const [loaded, setLoaded] = (0, import_react6.useState)(
    initialCases !== void 0 || initialMentions !== void 0
  );
  const [pendingOutput, setPendingOutput] = (0, import_react6.useState)(null);
  const [notice, setNotice] = (0, import_react6.useState)(null);
  const [busy, setBusy] = (0, import_react6.useState)(null);
  const [caseNotices, setCaseNotices] = (0, import_react6.useState)({});
  const [caseBusy, setCaseBusy] = (0, import_react6.useState)({});
  const setCaseNotice = (0, import_react6.useCallback)((caseId, next) => {
    setCaseNotices((prev) => ({ ...prev, [caseId]: next }));
  }, []);
  const startCaseAction = (caseId, key) => {
    setCaseBusy((prev) => ({ ...prev, [caseId]: [...prev[caseId] ?? [], key] }));
    setCaseNotice(caseId, null);
    setNotice(null);
  };
  const endCaseAction = (caseId, key) => {
    setCaseBusy((prev) => ({ ...prev, [caseId]: (prev[caseId] ?? []).filter((k) => k !== key) }));
  };
  const [selectedCaseId, setSelectedCaseId] = (0, import_react6.useState)(
    navigationTarget?.caseId ?? initialCases?.[0]?.id ?? null
  );
  const [newCaseTitle, setNewCaseTitle] = (0, import_react6.useState)("");
  const [newCaseSeverity, setNewCaseSeverity] = (0, import_react6.useState)(2);
  const [articleQuery, setArticleQuery] = (0, import_react6.useState)("");
  const [pickedArticleIds, setPickedArticleIds] = (0, import_react6.useState)([]);
  const [articlesByCase, setArticlesByCase] = (0, import_react6.useState)({});
  const [articleErrors, setArticleErrors] = (0, import_react6.useState)({});
  const [ownerEdit, setOwnerEdit] = (0, import_react6.useState)(null);
  const [spreadRadarByCase, setSpreadRadarByCase] = (0, import_react6.useState)({});
  const [discoveredByCase, setDiscoveredByCase] = (0, import_react6.useState)({});
  const [checklistOutputsByCase, setChecklistOutputsByCase] = (0, import_react6.useState)({});
  const [collapsedOutputs, setCollapsedOutputs] = (0, import_react6.useState)({});
  const [copiedChecklistKey, setCopiedChecklistKey] = (0, import_react6.useState)(null);
  const [webhookPreviews, setWebhookPreviews] = (0, import_react6.useState)({});
  const [confirmDeleteCaseId, setConfirmDeleteCaseId] = (0, import_react6.useState)(null);
  const [checklistSyncStatus, setChecklistSyncStatus] = (0, import_react6.useState)({});
  const mountedRef = (0, import_react6.useRef)(true);
  const checklistRevRef = (0, import_react6.useRef)(/* @__PURE__ */ new Map());
  const pendingChecklistRef = (0, import_react6.useRef)(/* @__PURE__ */ new Map());
  const debounceTimersRef = (0, import_react6.useRef)(/* @__PURE__ */ new Map());
  const confirmedChecklistRef = (0, import_react6.useRef)(/* @__PURE__ */ new Map());
  const inFlightCaseIdsRef = (0, import_react6.useRef)(/* @__PURE__ */ new Set());
  const savedTimersRef = (0, import_react6.useRef)(/* @__PURE__ */ new Map());
  const [scTagFilter, setScTagFilter] = (0, import_react6.useState)("all");
  const [selectedScMentionId, setSelectedScMentionId] = (0, import_react6.useState)(
    navigationTarget?.mentionId ?? null
  );
  const [scChannel, setScChannel] = (0, import_react6.useState)("facebook");
  const [scOutputs, setScOutputs] = (0, import_react6.useState)({});
  const [selectedOppMentionId, setSelectedOppMentionId] = (0, import_react6.useState)(
    navigationTarget?.mentionId ?? null
  );
  const [oppOutputs, setOppOutputs] = (0, import_react6.useState)({});
  (0, import_react6.useEffect)(() => {
    if (!navigationTarget) return;
    setBranch(navigationTarget.branch);
    if (navigationTarget.caseId) setSelectedCaseId(navigationTarget.caseId);
    if (navigationTarget.branch === "social_care" && navigationTarget.mentionId) {
      setSelectedScMentionId(navigationTarget.mentionId);
    }
    if (navigationTarget.branch === "opportunity" && navigationTarget.mentionId) {
      setSelectedOppMentionId(navigationTarget.mentionId);
    }
  }, [navigationTarget]);
  const loadAll = (0, import_react6.useCallback)(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const [caseList, overview] = await Promise.all([
          fetchCases(signal),
          fetchOverview({ limit: 80 }, signal)
        ]);
        for (const c of caseList) {
          if (!pendingChecklistRef.current.has(c.id)) {
            confirmedChecklistRef.current.set(c.id, c.checklist);
          }
        }
        setCases(
          caseList.map((c) => {
            const pending = pendingChecklistRef.current.get(c.id);
            return pending ? { ...c, checklist: pending } : c;
          })
        );
        setMentions(overview.mentions);
        setLoaded(true);
        const openHigh = caseList.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
        onOpenCasesChange?.(openHigh);
        if (!selectedCaseId && caseList.length > 0) {
          setSelectedCaseId(caseList[0].id);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA3i kh\xF4ng gian x\u1EED l\xFD s\u1EF1 v\u1EE5.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onOpenCasesChange, selectedCaseId]
  );
  (0, import_react6.useEffect)(() => {
    if (initialCases !== void 0 || initialMentions !== void 0 || initialError !== void 0) {
      return void 0;
    }
    const ac = new AbortController();
    void loadAll(ac.signal);
    return () => ac.abort();
  }, [initialCases, initialMentions, initialError, loadAll]);
  const selectedCase = (0, import_react6.useMemo)(
    () => cases.find((c) => c.id === selectedCaseId) ?? cases[0] ?? null,
    [cases, selectedCaseId]
  );
  const selectedCaseId_ = selectedCase?.id;
  (0, import_react6.useEffect)(() => {
    if (!selectedCaseId_) return void 0;
    const caseId = selectedCaseId_;
    const ac = new AbortController();
    fetchCaseDetail(caseId, ac.signal).then((detail) => {
      setArticlesByCase((prev) => ({ ...prev, [caseId]: detail.articles }));
      setArticleErrors((prev) => ({ ...prev, [caseId]: "" }));
    }).catch((err) => {
      if (ac.signal.aborted) return;
      setArticleErrors((prev) => ({
        ...prev,
        [caseId]: err instanceof Error ? err.message : "Kh\xF4ng t\u1EA3i \u0111\u01B0\u1EE3c b\xE0i c\u1EE7a h\u1ED3 s\u01A1."
      }));
    });
    return () => ac.abort();
  }, [selectedCaseId_]);
  const spreadRadar = (0, import_react6.useMemo)(() => {
    if (!selectedCase) return null;
    const local = spreadRadarByCase[selectedCase.id];
    if (local) return local;
    const latestRadarDraft = [...selectedCase.drafts].reverse().find((d) => d.kind === "spread_radar");
    return latestRadarDraft && latestRadarDraft.kind === "spread_radar" ? latestRadarDraft.data : null;
  }, [selectedCase, spreadRadarByCase]);
  const checklistOutputs = (0, import_react6.useMemo)(() => {
    if (!selectedCase) return {};
    const hydrated = {};
    for (const draft of selectedCase.drafts) {
      if (draft.kind === "checklist_action") {
        const key = draft.checklistItemId || draft.data.checklistItemId;
        if (key) hydrated[key] = draft.data;
      }
    }
    const local = checklistOutputsByCase[selectedCase.id];
    return formatIsoDatesDeep(local ? { ...hydrated, ...local } : hydrated);
  }, [selectedCase, checklistOutputsByCase]);
  const crisisPack = (0, import_react6.useMemo)(() => {
    const latest = [...selectedCase?.drafts ?? []].reverse().find((d) => d.kind === "crisis_pack");
    return latest?.kind === "crisis_pack" ? formatIsoDatesDeep(latest.data) : null;
  }, [selectedCase?.drafts]);
  const alertContent = selectedCase ? {
    caseId: selectedCase.id,
    clusterId: selectedCase.clusterId ?? selectedCase.id,
    level: selectedCase.severity,
    title: selectedCase.title,
    summary: crisisPack?.incidentSummary ?? selectedCase.summary
  } : null;
  const alertRequest = JSON.stringify(alertContent);
  const storedPreview = selectedCase ? webhookPreviews[selectedCase.id] : null;
  const webhookPreview = storedPreview?.request === alertRequest ? storedPreview.text : null;
  const assigneeDraft = ownerEdit && ownerEdit.caseId === selectedCase?.id ? ownerEdit.value : selectedCase?.assignee ?? "";
  (0, import_react6.useEffect)(() => {
    setConfirmDeleteCaseId(null);
    setOwnerEdit(null);
  }, [selectedCase?.id]);
  (0, import_react6.useEffect)(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of savedTimersRef.current.values()) {
        clearTimeout(timer);
      }
      savedTimersRef.current.clear();
      for (const timer of debounceTimersRef.current.values()) {
        clearTimeout(timer);
      }
      debounceTimersRef.current.clear();
      for (const [caseId, checklist] of pendingChecklistRef.current.entries()) {
        void updateCase(caseId, { checklist }, { keepalive: true }).catch(() => {
        });
      }
      pendingChecklistRef.current.clear();
    };
  }, []);
  const socialCareMentions = (0, import_react6.useMemo)(() => {
    return mentions.filter((m) => {
      const isCandidate = m.channelType === "social" || m.sentiment === "negative" || m.socialCareTag === "real_customer" || m.socialCareTag === "seeding_suspect" || m.socialCareTag === "rumor";
      if (!isCandidate) return false;
      if (scTagFilter !== "all" && (m.socialCareTag ?? "normal") !== scTagFilter) return false;
      return true;
    });
  }, [mentions, scTagFilter]);
  const selectedScMention = (0, import_react6.useMemo)(
    () => socialCareMentions.find((m) => m.id === selectedScMentionId) ?? socialCareMentions[0] ?? null,
    [socialCareMentions, selectedScMentionId]
  );
  const opportunityMentions = (0, import_react6.useMemo)(
    () => mentions.filter((m) => m.sentiment === "positive"),
    [mentions]
  );
  const selectedOppMention = (0, import_react6.useMemo)(
    () => opportunityMentions.find((m) => m.id === selectedOppMentionId) ?? opportunityMentions[0] ?? null,
    [opportunityMentions, selectedOppMentionId]
  );
  const storedScOutput = selectedScMention && scOutputs[selectedScMention.id] || null;
  const storedOppOutput = selectedOppMention && oppOutputs[selectedOppMention.id] || null;
  const scOutput = (0, import_react6.useMemo)(() => formatIsoDatesDeep(storedScOutput), [storedScOutput]);
  const oppOutput = (0, import_react6.useMemo)(() => formatIsoDatesDeep(storedOppOutput), [storedOppOutput]);
  const handleCopy = async (text, label) => {
    const ok = await copyToClipboard(text);
    setNotice({
      tone: ok ? "ok" : "error",
      text: ok ? `\u0110\xE3 sao ch\xE9p ${label} v\xE0o b\u1ED9 nh\u1EDB t\u1EA1m.` : "Kh\xF4ng th\u1EC3 truy c\u1EADp b\u1ED9 nh\u1EDB t\u1EA1m."
    });
  };
  const handleOpenChat = (prompt) => {
    const res = openInChat(ctx, prompt);
    if (!res.ok) setNotice({ tone: "error", text: res.message });
  };
  const handleCreateCase = async () => {
    if (pickedArticleIds.length === 0) {
      setNotice({ tone: "error", text: "Ch\u1ECDn \xEDt nh\u1EA5t m\u1ED9t b\xE0i \u0111\xE3 l\u01B0u \u0111\u1EC3 t\u1EA1o H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5." });
      return;
    }
    setBusy("create-case");
    setNotice(null);
    try {
      const res = await mutateCase({
        action: "create",
        ...newCaseTitle.trim() ? { title: newCaseTitle.trim() } : {},
        severity: Math.max(1, newCaseSeverity || 1),
        mentionIds: pickedArticleIds
      });
      setNewCaseTitle("");
      setPickedArticleIds([]);
      setArticleQuery("");
      if (res.case?.id) setSelectedCaseId(res.case.id);
      setNotice({ tone: "ok", text: "\u0110\xE3 t\u1EA1o H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 t\u1EEB c\xE1c b\xE0i \u0111\xE3 ch\u1ECDn." });
      await loadAll();
      onChanged?.();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "T\u1EA1o H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleDeleteCase = async (caseToDelete) => {
    startCaseAction(caseToDelete.id, "delete-case");
    const pendingTimer = debounceTimersRef.current.get(caseToDelete.id);
    if (pendingTimer !== void 0) {
      clearTimeout(pendingTimer);
      debounceTimersRef.current.delete(caseToDelete.id);
    }
    const savedTimer = savedTimersRef.current.get(caseToDelete.id);
    if (savedTimer !== void 0) {
      clearTimeout(savedTimer);
      savedTimersRef.current.delete(caseToDelete.id);
    }
    pendingChecklistRef.current.delete(caseToDelete.id);
    confirmedChecklistRef.current.delete(caseToDelete.id);
    checklistRevRef.current.delete(caseToDelete.id);
    try {
      const res = await deleteCase(caseToDelete.id);
      const remaining = Array.isArray(res.cases) ? res.cases : cases.filter((c) => c.id !== caseToDelete.id);
      setCases(remaining);
      setConfirmDeleteCaseId((prev) => prev === caseToDelete.id ? null : prev);
      setSelectedCaseId(
        (prev) => prev === null || prev === caseToDelete.id ? remaining[0]?.id ?? null : prev
      );
      const openHigh = remaining.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
      onOpenCasesChange?.(openHigh);
      notifyOpenCasesCount(openHigh);
      onChanged?.();
      setNotice({ tone: "ok", text: `\u0110\xE3 x\xF3a h\u1ED3 s\u01A1 "${caseToDelete.title}".` });
    } catch (err) {
      setCaseNotice(caseToDelete.id, {
        tone: "error",
        text: err instanceof Error ? err.message : "X\xF3a H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 th\u1EA5t b\u1EA1i."
      });
    } finally {
      endCaseAction(caseToDelete.id, "delete-case");
    }
  };
  const handleUpdateCaseField = async (patch) => {
    if (!selectedCase) return;
    const caseId = selectedCase.id;
    startCaseAction(caseId, "update-case");
    try {
      const res = await updateCase(caseId, patch);
      if (res.case) {
        const savedCase = res.case;
        setCases((prev) => {
          const next = prev.map((c) => c.id === savedCase.id ? savedCase : c);
          const openHigh = next.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
          onOpenCasesChange?.(openHigh);
          notifyOpenCasesCount(openHigh);
          return next;
        });
      } else {
        await loadAll();
      }
      if (patch.status !== void 0 || patch.severity !== void 0) {
        onChanged?.();
      }
      if ("assignee" in patch) {
        setOwnerEdit(
          (prev) => prev?.caseId === caseId && prev.value.trim() === (patch.assignee ?? "") ? null : prev
        );
      }
      setCaseNotice(caseId, { tone: "ok", text: "\u0110\xE3 c\u1EADp nh\u1EADt H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5." });
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "C\u1EADp nh\u1EADt H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 th\u1EA5t b\u1EA1i."
      });
    } finally {
      endCaseAction(caseId, "update-case");
    }
  };
  const flushChecklist = (0, import_react6.useCallback)(async (caseId) => {
    const checklistToSave = pendingChecklistRef.current.get(caseId);
    if (!checklistToSave) return;
    if (inFlightCaseIdsRef.current.has(caseId)) return;
    const flushRev = checklistRevRef.current.get(caseId) ?? 0;
    inFlightCaseIdsRef.current.add(caseId);
    try {
      const res = await updateCase(caseId, { checklist: checklistToSave });
      inFlightCaseIdsRef.current.delete(caseId);
      const confirmed = res.case?.checklist ?? checklistToSave;
      confirmedChecklistRef.current.set(caseId, confirmed);
      const latestRev = checklistRevRef.current.get(caseId) ?? 0;
      if (latestRev > flushRev) {
        const pendingTimer = debounceTimersRef.current.get(caseId);
        if (pendingTimer !== void 0) {
          clearTimeout(pendingTimer);
          debounceTimersRef.current.delete(caseId);
        }
        void flushChecklist(caseId);
        return;
      }
      pendingChecklistRef.current.delete(caseId);
      if (!mountedRef.current) return;
      if (res.case) {
        const serverCase = res.case;
        setCases((prev) => prev.map((c) => c.id === caseId ? serverCase : c));
      }
      setChecklistSyncStatus((prev) => ({ ...prev, [caseId]: "saved" }));
      const prevSavedTimer = savedTimersRef.current.get(caseId);
      if (prevSavedTimer !== void 0) clearTimeout(prevSavedTimer);
      const savedTimer = setTimeout(() => {
        savedTimersRef.current.delete(caseId);
        if (!mountedRef.current) return;
        setChecklistSyncStatus(
          (prev) => prev[caseId] === "saved" ? { ...prev, [caseId]: "idle" } : prev
        );
      }, CHECKLIST_SAVED_BADGE_MS);
      savedTimersRef.current.set(caseId, savedTimer);
    } catch (err) {
      inFlightCaseIdsRef.current.delete(caseId);
      const latestRev = checklistRevRef.current.get(caseId) ?? 0;
      if (latestRev > flushRev) {
        const pendingTimer = debounceTimersRef.current.get(caseId);
        if (pendingTimer !== void 0) {
          clearTimeout(pendingTimer);
          debounceTimersRef.current.delete(caseId);
        }
        void flushChecklist(caseId);
        return;
      }
      pendingChecklistRef.current.delete(caseId);
      if (!mountedRef.current) return;
      const rollbackChecklist = confirmedChecklistRef.current.get(caseId);
      if (rollbackChecklist) {
        setCases(
          (prev) => prev.map((c) => c.id === caseId ? { ...c, checklist: rollbackChecklist } : c)
        );
      }
      setChecklistSyncStatus((prev) => ({ ...prev, [caseId]: "error" }));
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "L\u01B0u checklist th\u1EA5t b\u1EA1i. \u0110\xE3 ho\xE0n t\xE1c thay \u0111\u1ED5i."
      });
    }
  }, [setCaseNotice]);
  const handleToggleChecklist = (item) => {
    if (!selectedCase) return;
    const caseId = selectedCase.id;
    if (!confirmedChecklistRef.current.has(caseId)) {
      confirmedChecklistRef.current.set(caseId, selectedCase.checklist);
    }
    const nextRev = (checklistRevRef.current.get(caseId) ?? 0) + 1;
    checklistRevRef.current.set(caseId, nextRev);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const baseChecklist = pendingChecklistRef.current.get(caseId) ?? selectedCase.checklist;
    const nextChecklist = baseChecklist.map(
      (c) => c.id === item.id ? { ...c, done: !c.done, updatedAt: nowIso } : c
    );
    pendingChecklistRef.current.set(caseId, nextChecklist);
    setCases(
      (prev) => prev.map((c) => c.id === caseId ? { ...c, checklist: nextChecklist } : c)
    );
    const prevSavedTimer = savedTimersRef.current.get(caseId);
    if (prevSavedTimer !== void 0) {
      clearTimeout(prevSavedTimer);
      savedTimersRef.current.delete(caseId);
    }
    setChecklistSyncStatus(
      (prev) => prev[caseId] === "saving" ? prev : { ...prev, [caseId]: "saving" }
    );
    const prevDebounce = debounceTimersRef.current.get(caseId);
    if (prevDebounce !== void 0) {
      clearTimeout(prevDebounce);
    }
    const timer = setTimeout(() => {
      debounceTimersRef.current.delete(caseId);
      void flushChecklist(caseId);
    }, CHECKLIST_DEBOUNCE_MS);
    debounceTimersRef.current.set(caseId, timer);
  };
  const mergeServerCasePreservingPendingChecklist = (0, import_react6.useCallback)((serverCase) => {
    const pending = pendingChecklistRef.current.get(serverCase.id);
    if (!pending) {
      confirmedChecklistRef.current.set(serverCase.id, serverCase.checklist);
    }
    const merged = pending ? { ...serverCase, checklist: pending } : serverCase;
    setCases((prev) => {
      const next = prev.map((c) => c.id === merged.id ? merged : c);
      const openHigh = next.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
      onOpenCasesChange?.(openHigh);
      notifyOpenCasesCount(openHigh);
      return next;
    });
  }, [onOpenCasesChange]);
  const runFlowOp = async (caseId, op, successText) => {
    startCaseAction(caseId, `flow:${op.op}`);
    try {
      const res = await runCaseFlow(caseId, op);
      mergeServerCasePreservingPendingChecklist(res.case);
      setArticlesByCase((prev) => ({ ...prev, [caseId]: res.articles }));
      if (op.op === "review_suggestion" || op.op === "add_link") {
        setSpreadRadarByCase((prev) => {
          const draft = [...res.case.drafts].reverse().find((d) => d.kind === "spread_radar");
          return draft && draft.kind === "spread_radar" ? { ...prev, [caseId]: draft.data } : prev;
        });
      }
      if (successText) setCaseNotice(caseId, { tone: "ok", text: successText });
      onChanged?.();
      return res;
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "Thao t\xE1c tr\xEAn H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 th\u1EA5t b\u1EA1i."
      });
      return void 0;
    } finally {
      endCaseAction(caseId, `flow:${op.op}`);
    }
  };
  const handleRunSpreadRadar = async () => {
    if (!selectedCase) return;
    const caseId = selectedCase.id;
    startCaseAction(caseId, "spread-radar");
    try {
      const res = await runSpreadRadar(caseId);
      setSpreadRadarByCase((prev) => ({
        ...prev,
        [caseId]: res.radar
      }));
      setDiscoveredByCase((prev) => ({
        ...prev,
        [caseId]: res.discoveredMentions
      }));
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case);
      }
      setCaseNotice(caseId, {
        tone: "ok",
        text: `\u0110\xE3 qu\xE9t \u0111\u1ED9 lan truy\u1EC1n: ph\xE1t hi\u1EC7n ${formatNumber(res.radar.totalRelated)} b\xE0i li\xEAn quan (${formatNumber(res.radar.newlyDiscoveredCount)} b\xE0i m\u1EDBi).`
      });
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "Qu\xE9t \u0111\u1ED9 lan truy\u1EC1n th\u1EA5t b\u1EA1i."
      });
    } finally {
      endCaseAction(caseId, "spread-radar");
    }
  };
  const handleAttachDiscoveredMentions = async () => {
    if (!selectedCase || !spreadRadar) return;
    const newlyDiscovered = spreadRadar.matchedMentions.filter((m) => !m.alreadyLinked);
    if (newlyDiscovered.length === 0) return;
    const caseId = selectedCase.id;
    startCaseAction(caseId, "attach-mentions");
    try {
      const cachedFull = discoveredByCase[caseId] ?? [];
      const cachedMap = new Map(cachedFull.map((m) => [m.id, m]));
      const payloadMentions = newlyDiscovered.map((m) => {
        const full = cachedMap.get(m.id);
        if (full) {
          return {
            id: full.id,
            source: full.source,
            channelType: full.channelType,
            publisher: full.publisher,
            publisherTier: full.publisherTier,
            url: full.url,
            title: full.title,
            content: full.content,
            publishedAt: full.publishedAt,
            publishedDate: full.publishedDate
          };
        }
        return {
          id: m.id,
          url: m.url,
          title: m.title,
          sourceName: m.sourceName,
          channel: m.channel,
          tier: m.tier,
          snippet: m.snippet,
          publishedDate: m.publishedDate
        };
      });
      const res = await attachMentionsToCase(caseId, payloadMentions);
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case);
        const latestRadar = [...res.case.drafts].reverse().find((d) => d.kind === "spread_radar");
        if (latestRadar && latestRadar.kind === "spread_radar") {
          setSpreadRadarByCase((prev) => ({
            ...prev,
            [caseId]: latestRadar.data
          }));
        }
      } else {
        setSpreadRadarByCase((prev) => {
          const current = prev[caseId] ?? spreadRadar;
          if (!current) return prev;
          return {
            ...prev,
            [caseId]: {
              ...current,
              alreadyLinkedCount: current.totalRelated,
              newlyDiscoveredCount: 0,
              matchedMentions: current.matchedMentions.map((m) => ({ ...m, alreadyLinked: true }))
            }
          };
        });
      }
      setCaseNotice(caseId, {
        tone: "ok",
        text: `\u0110\xE3 g\u1EAFn th\xEAm ${formatNumber(res.attachedCount || newlyDiscovered.length)} b\xE0i m\u1EDBi v\xE0o H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5.`
      });
      onChanged?.();
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "G\u1EAFn b\xE0i m\u1EDBi v\xE0o H\u1ED3 s\u01A1 th\u1EA5t b\u1EA1i."
      });
    } finally {
      endCaseAction(caseId, "attach-mentions");
    }
  };
  const handleRunChecklistAction = async (item) => {
    if (!selectedCase) return;
    const caseId = selectedCase.id;
    const actionSpec = resolveChecklistAction(item);
    startCaseAction(caseId, `checklist:${item.id}`);
    try {
      const res = await runChecklistAction({
        caseId,
        checklistItemId: item.id,
        kind: actionSpec.kind
      });
      if (res.checklistOutput) {
        const output = res.checklistOutput;
        setChecklistOutputsByCase((prev) => ({
          ...prev,
          [caseId]: {
            ...prev[caseId] ?? {},
            [item.id]: output
          }
        }));
        setCollapsedOutputs((prev) => ({ ...prev, [`${caseId}/${item.id}`]: false }));
      }
      if (res.case) {
        mergeServerCasePreservingPendingChecklist(res.case);
      }
      setCaseNotice(caseId, {
        tone: "ok",
        text: actionSpec.kind === "create_watchlist" ? "\u0110\xE3 t\u1EA1o Watchlist b\xE1m s\xE1t t\u1EEB kh\xF3a s\u1EF1 v\u1EE5 v\xE0 l\u01B0u k\u1EBFt qu\u1EA3 v\xE0o H\u1ED3 s\u01A1." : `\u0110\xE3 ho\xE0n t\u1EA5t "${actionSpec.label}" cho b\u1ED9 ph\u1EADn ${item.department}.`
      });
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 th\u1EF1c thi tr\u1EE3 l\xFD AI cho h\u1EA1ng m\u1EE5c checklist."
      });
    } finally {
      endCaseAction(caseId, `checklist:${item.id}`);
    }
  };
  const handleCopyChecklistOutput = async (key, text, label) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedChecklistKey(key);
      setTimeout(() => {
        if (mountedRef.current) {
          setCopiedChecklistKey((prev) => prev === key ? null : prev);
        }
      }, 2e3);
    }
    setNotice({
      tone: ok ? "ok" : "error",
      text: ok ? `\u0110\xE3 sao ch\xE9p ${label} v\xE0o b\u1ED9 nh\u1EDB t\u1EA1m.` : "Kh\xF4ng th\u1EC3 truy c\u1EADp b\u1ED9 nh\u1EDB t\u1EA1m."
    });
  };
  const handleWebhookAlert = async (dryRun) => {
    if (!selectedCase || !alertContent) return;
    const caseId = selectedCase.id;
    const key = dryRun ? "webhook-preview" : "webhook-send";
    startCaseAction(caseId, key);
    try {
      const res = await postAlertAction({ action: "send_webhook", ...alertContent, dryRun });
      if (dryRun) {
        const text = res.preview ?? `[${CRISIS_BADGE[selectedCase.severity].label}] ${selectedCase.title}
${selectedCase.summary}`;
        setWebhookPreviews((prev) => ({ ...prev, [caseId]: { request: alertRequest, text } }));
        setCaseNotice(caseId, {
          tone: "info",
          text: "\u0110\xE3 t\u1EA1o b\u1EA3n xem tr\u01B0\u1EDBc c\u1EA3nh b\xE1o Webhook (ch\u01B0a g\u1EEDi th\u1EADt)."
        });
      } else {
        setWebhookPreviews((prev) => ({ ...prev, [caseId]: null }));
        setCaseNotice(caseId, {
          tone: "ok",
          text: res.message ?? "\u0110\xE3 g\u1EEDi c\u1EA3nh b\xE1o kh\u1EE7ng ho\u1EA3ng ra Webhook th\xE0nh c\xF4ng."
        });
      }
    } catch (err) {
      setCaseNotice(caseId, {
        tone: "error",
        text: err instanceof Error ? err.message : "Thao t\xE1c c\u1EA3nh b\xE1o Webhook th\u1EA5t b\u1EA1i."
      });
    } finally {
      endCaseAction(caseId, key);
    }
  };
  const handleGenerateSocialReply = async () => {
    if (!selectedScMention) return;
    const targetId = selectedScMention.id;
    setBusy("social-reply");
    setPendingOutput({ kind: "social-reply", targetId });
    setNotice(null);
    try {
      const res = await runAiAction({
        action: "social_care_reply",
        mentionIds: [targetId],
        channel: scChannel
      });
      const output = res.socialCareReply;
      if (output) {
        setScOutputs((prev) => ({ ...prev, [targetId]: output }));
      }
      setNotice({ tone: "ok", text: "\u0110\xE3 ph\xE2n lo\u1EA1i ngu\u1ED3n v\xE0 sinh 3 ph\u01B0\u01A1ng \xE1n ph\u1EA3n h\u1ED3i MXH." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 sinh c\xE2u tr\u1EA3 l\u1EDDi Social Care."
      });
    } finally {
      setPendingOutput(null);
      setBusy(null);
    }
  };
  const handleQuickScOverride = async (mentionId, patch) => {
    setBusy(`sc-override-${mentionId}`);
    setNotice(null);
    try {
      await saveLabelOverride({ mentionId, ...patch, userOverridden: true });
      setNotice({ tone: "ok", text: "\u0110\xE3 c\u1EADp nh\u1EADt tr\u1EA1ng th\xE1i Social Care." });
      await loadAll();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "C\u1EADp nh\u1EADt tr\u1EA1ng th\xE1i th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleGenerateOpportunity = async () => {
    if (!selectedOppMention) return;
    const targetId = selectedOppMention.id;
    setBusy("opportunity-brief");
    setPendingOutput({ kind: "opportunity-brief", targetId });
    setNotice(null);
    try {
      const res = await runAiAction({
        action: "opportunity_brief",
        clusterId: selectedOppMention.eventClusterId ?? void 0,
        mentionIds: [targetId]
      });
      const output = res.opportunityBrief;
      if (output) {
        setOppOutputs((prev) => ({ ...prev, [targetId]: output }));
      }
      setNotice({ tone: "ok", text: "\u0110\xE3 sinh g\xF3i C\u01A1 h\u1ED9i PR & Brief Video ng\u1EAFn." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 sinh g\xF3i c\u01A1 h\u1ED9i truy\u1EC1n th\xF4ng."
      });
    } finally {
      setPendingOutput(null);
      setBusy(null);
    }
  };
  const awaiting = loading || !loaded && !error;
  const branchCount = (count) => !loaded && awaiting ? "\u2026" : formatNumber(count);
  const isPending = (kind, targetId) => pendingOutput?.kind === kind && pendingOutput.targetId === targetId;
  const pickableMentions = (0, import_react6.useMemo)(() => {
    const query = articleQuery.trim().toLowerCase();
    const taken = new Set(pickedArticleIds);
    const matches = mentions.filter(
      (m) => taken.has(m.id) || !query || `${m.title} ${m.publisher}`.toLowerCase().includes(query)
    );
    return matches.slice(0, 40);
  }, [mentions, articleQuery, pickedArticleIds]);
  const caseActions = selectedCase && caseBusy[selectedCase.id] || [];
  const caseRunning = (key) => caseActions.includes(key);
  const checklistRunning = caseActions.some((key) => key.startsWith("checklist:"));
  const caseLocked = caseActions.some((key) => !key.startsWith("checklist:"));
  const caseNotice = branch === "crisis" && selectedCase ? caseNotices[selectedCase.id] ?? null : null;
  const renderNotice = (shown, dismiss) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-notice", "data-tone": shown.tone, children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { children: shown.text }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: dismiss, children: "\u0110\xF3ng" })
  ] }, shown.text);
  const caseHeaderActions = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn gaip-sl-btn-sm",
        onClick: () => handleOpenChat(
          `H\u1ED7 tr\u1EE3 x\u1EED l\xFD H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 "${selectedCase.title}" (${CRISIS_BADGE[selectedCase.severity].label}, tr\u1EA1ng th\xE1i ${CASE_STATUS_LABEL[selectedCase.status]}).
T\xF3m t\u1EAFt: ${selectedCase.summary}`
        ),
        children: "M\u1EDF trong Chat"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
        disabled: caseLocked,
        onClick: () => setConfirmDeleteCaseId(
          (prev) => prev === selectedCase.id ? null : selectedCase.id
        ),
        children: "X\xF3a h\u1ED3 s\u01A1"
      }
    )
  ] }) : null;
  const deleteConfirm = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_jsx_runtime8.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Reveal, { open: confirmDeleteCaseId === selectedCase.id, children: confirmDeleteCaseId === selectedCase.id ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-notice", "data-tone": "error", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { children: `X\xE1c nh\u1EADn x\xF3a v\u0129nh vi\u1EC5n h\u1ED3 s\u01A1 "${safeText(selectedCase.title)}"? Thao t\xE1c n\xE0y kh\xF4ng th\u1EC3 ho\xE0n t\xE1c.` }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
          disabled: caseLocked,
          onClick: () => {
            void handleDeleteCase(selectedCase);
          },
          children: caseRunning("delete-case") ? "\u0110ang x\xF3a..." : "X\xE1c nh\u1EADn x\xF3a"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          disabled: caseLocked,
          onClick: () => setConfirmDeleteCaseId(null),
          children: "H\u1EE7y"
        }
      )
    ] })
  ] }) : null }) }) : null;
  const ownerRow = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_jsx_runtime8.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      "select",
      {
        "aria-label": "V\xF2ng \u0111\u1EDDi s\u1EF1 v\u1EE5",
        className: "gaip-sl-select",
        value: selectedCase.status,
        onChange: (e) => {
          void handleUpdateCaseField({ status: e.target.value });
        },
        children: CASE_STATUS_ORDER.filter((st) => st !== "pending_approval" || selectedCase.status === st).map((st) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: st, children: CASE_STATUS_LABEL[st] }, st))
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      "input",
      {
        type: "text",
        className: "gaip-sl-input",
        placeholder: "Ng\u01B0\u1EDDi ph\u1EE5 tr\xE1ch (VD: Marcom Ph\xFA Qu\u1ED1c)",
        value: assigneeDraft,
        onChange: (e) => setOwnerEdit({ caseId: selectedCase.id, value: e.target.value }),
        style: { minWidth: 200 }
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      "button",
      {
        type: "button",
        className: "gaip-sl-btn",
        disabled: caseLocked,
        onClick: () => {
          void handleUpdateCaseField({ assignee: assigneeDraft.trim() });
        },
        children: "L\u01B0u ph\u1EE5 tr\xE1ch"
      }
    )
  ] }) }) : null;
  const radarPanel = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
    caseRunning("spread-radar") ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-draft-box gaip-drawer gaip-ai-bar", "data-spread-radar-loading": "true", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(RadarSweepSpinner, { label: "\u0110ang qu\xE9t \u0111\u1ED9 lan truy\u1EC1n v\u1EE5 vi\u1EC7c..." }) }) : null,
    spreadRadar ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-draft-box gaip-drawer", "data-spread-radar": "true", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Radar \u0110\u1ED9 lan truy\u1EC1n v\u1EE5 vi\u1EC7c" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            ChangeBadge,
            {
              value: spreadRadar.trend,
              className: `gaip-sl-badge${spreadRadar.trend === "surging" ? " gaip-crisis-beacon" : ""}`,
              style: {
                background: RADAR_TREND_BADGE[spreadRadar.trend].bg,
                color: RADAR_TREND_BADGE[spreadRadar.trend].fg,
                borderColor: RADAR_TREND_BADGE[spreadRadar.trend].border
              },
              children: RADAR_TREND_BADGE[spreadRadar.trend].label
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11.5 }, children: `Qu\xE9t l\xFAc ${formatVnDateTime(spreadRadar.scannedAt)}` })
        ] }),
        spreadRadar.newlyDiscoveredCount > 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm",
            disabled: caseLocked,
            onClick: () => {
              void handleAttachDiscoveredMentions();
            },
            children: [
              caseRunning("attach-mentions") ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SpinnerIcon, {}) : null,
              caseRunning("attach-mentions") ? "\u0110ang g\u1EAFn b\xE0i..." : `+ G\u1EAFn ${formatNumber(spreadRadar.newlyDiscoveredCount)} b\xE0i m\u1EDBi v\xE0o H\u1ED3 s\u01A1 n\xE0y`
            ]
          }
        ) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
        "div",
        {
          style: {
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
            gap: 8
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "T\u1ED5ng b\xE0i li\xEAn quan" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 16 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.totalRelated }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2, animationDelay: "35ms" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "Tier 1" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 16 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.tierBreakdown.tier1 }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2, animationDelay: "70ms" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "Tier 2" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 16 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.tierBreakdown.tier2 }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2, animationDelay: "105ms" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "Tier 3" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 16 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.tierBreakdown.tier3 }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2, animationDelay: "140ms" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "B\xE1o ch\xED / MXH" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("strong", { style: { fontSize: 16 }, children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.channelBreakdown.press }),
                " / ",
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.channelBreakdown.social })
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item gaip-pop-in", style: { padding: "8px 10px", gap: 2, animationDelay: "175ms" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11 }, children: "B\xE0i m\u1EDBi ph\xE1t hi\u1EC7n" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 16, color: spreadRadar.newlyDiscoveredCount > 0 ? "var(--sl-orange)" : void 0 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(AnimatedNumber, { value: spreadRadar.newlyDiscoveredCount }) })
            ] })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12.5 }, children: formatIsoDatesInText(spreadRadar.trendReason) }),
      spreadRadar.keywordsUsed.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", children: "T\u1EEB kh\xF3a qu\xE9t:" }),
        spreadRadar.keywordsUsed.map((kw, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "span",
          {
            className: "gaip-sl-badge",
            style: { borderColor: "var(--sl-border)" },
            children: kw
          },
          `${kw}-${idx}`
        ))
      ] }) : null,
      spreadRadar.matchedMentions.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", style: { gap: 6 }, children: spreadRadar.matchedMentions.slice(0, 12).map((m) => {
        const safeUrl = safeHttpUrl(m.url);
        return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
          "div",
          {
            className: "gaip-sl-item",
            style: { padding: "8px 10px", gap: 4 },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                  "span",
                  {
                    className: "gaip-sl-badge",
                    style: m.alreadyLinked ? {
                      background: "var(--sl-neutral-bg)",
                      color: "var(--sl-neutral)",
                      borderColor: "var(--sl-neutral-border)"
                    } : {
                      background: "var(--sl-orange-bg)",
                      color: "var(--sl-orange)",
                      borderColor: "var(--sl-orange-border)"
                    },
                    children: m.alreadyLinked ? "\u0110\xE3 g\u1EAFn" : "M\u1EDBi"
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                  "span",
                  {
                    className: "gaip-sl-badge",
                    style: { borderColor: "var(--sl-border)" },
                    children: `Tier ${m.tier}`
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", children: `${safeText(m.sourceName)} \xB7 ${formatVnDate(m.publishedDate)}` })
              ] }),
              safeUrl ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                "a",
                {
                  href: safeUrl,
                  target: "_blank",
                  rel: "noopener noreferrer",
                  className: "gaip-sl-link",
                  style: { fontSize: 12.5 },
                  children: safeText(m.title)
                }
              ) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { style: { fontSize: 12.5, fontWeight: 600 }, children: safeText(m.title) })
            ]
          },
          m.id
        );
      }) }) : null
    ] }) : null
  ] }) : null;
  const alertPanel = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-card gaip-flow-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("h3", { className: "gaip-flow-h", children: "C\u1EA3nh b\xE1o n\u1ED9i b\u1ED9 v\xE0 Webhook" }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn",
          disabled: caseLocked,
          onClick: () => {
            void handleWebhookAlert(true);
          },
          children: "Xem tr\u01B0\u1EDBc Webhook"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-danger",
          disabled: caseLocked,
          onClick: () => {
            void handleWebhookAlert(false);
          },
          children: "G\u1EEDi c\u1EA3nh b\xE1o Webhook"
        }
      )
    ] }),
    caseRunning("webhook-preview") ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DraftSkeleton, { label: "\u0110ang t\u1EA1o b\u1EA3n xem tr\u01B0\u1EDBc Webhook..." }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Reveal, { open: Boolean(webhookPreview) && !caseRunning("webhook-preview"), children: webhookPreview ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-draft-box", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Xem tr\u01B0\u1EDBc n\u1ED9i dung c\u1EA3nh b\xE1o Webhook (Ch\u1EA1y th\u1EED)" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { className: "gaip-sl-pre", children: formatIsoDatesInText(webhookPreview) })
    ] }) : null })
  ] }) : null;
  const checklistPanel = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-card gaip-flow-card", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Checklist h\xE0nh \u0111\u1ED9ng 0\u201324 gi\u1EDD theo ph\xF2ng ban" }),
          checklistSyncStatus[selectedCase.id] === "saving" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            "span",
            {
              "data-checklist-sync": "saving",
              className: "gaip-sl-muted",
              style: { fontSize: 11.5 },
              children: "\u0110ang l\u01B0u..."
            },
            "saving"
          ) : checklistSyncStatus[selectedCase.id] === "saved" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            "span",
            {
              className: "gaip-badge-swap",
              "data-checklist-sync": "saved",
              style: { fontSize: 11.5, color: "var(--sl-ok)" },
              children: "\u0110\xE3 l\u01B0u"
            },
            "saved"
          ) : null
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      ProgressBar,
      {
        done: selectedCase.checklist.filter((i) => i.done).length,
        total: selectedCase.checklist.length,
        label: "Ti\u1EBFn \u0111\u1ED9 checklist h\xE0nh \u0111\u1ED9ng"
      }
    ),
    selectedCase.checklist.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12, marginTop: 4 }, children: "Ch\u01B0a c\xF3 h\u1EA1ng m\u1EE5c checklist. Nh\u1EA5n \u201CSo\u1EA1n Holding Statement & Q&A\u201D \u0111\u1EC3 AI kh\u1EDFi t\u1EA1o checklist 0\u201324h." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", style: { marginTop: 6 }, children: selectedCase.checklist.map((item) => {
      const actionSpec = resolveChecklistAction(item);
      const rowOutput = checklistOutputs[item.id];
      const rowKey = `${selectedCase.id}/${item.id}`;
      const isCollapsed = collapsedOutputs[rowKey] === true;
      const isRowBusy = caseRunning(`checklist:${item.id}`);
      const isRowCopied = copiedChecklistKey === rowKey;
      return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
        "div",
        {
          className: `gaip-checklist-item${isRowBusy ? " gaip-ai-bar" : ""}`,
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "div",
              {
                style: {
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap"
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("label", { className: "gaip-check-label", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "input",
                      {
                        type: "checkbox",
                        className: "gaip-check-input",
                        checked: item.done,
                        onChange: () => {
                          handleToggleChecklist(item);
                        }
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "span",
                      {
                        className: "gaip-check-box",
                        "data-checked": item.done,
                        "aria-hidden": "true",
                        children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("svg", { width: "11", height: "11", viewBox: "0 0 12 12", fill: "none", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                          "path",
                          {
                            d: "M2.2 6.3 L4.8 8.9 L9.8 3.4",
                            stroke: "#ffffff",
                            strokeWidth: "2",
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            className: "gaip-check-tick"
                          }
                        ) })
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "gaip-check-text", "data-done": item.done, children: [
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `[${safeText(item.window)} \xB7 ${safeText(item.department)}] ` }),
                      formatIsoDatesInText(safeText(item.action))
                    ] })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
                    "button",
                    {
                      type: "button",
                      className: "gaip-sl-btn gaip-sl-btn-sm",
                      "data-checklist-action": actionSpec.kind,
                      disabled: checklistRunning,
                      onClick: () => {
                        void handleRunChecklistAction(item);
                      },
                      children: [
                        isRowBusy ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SpinnerIcon, {}) : null,
                        isRowBusy ? "\u0110ang ch\u1EA1y..." : actionSpec.label
                      ]
                    }
                  )
                ]
              }
            ),
            isRowBusy ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { marginLeft: 22 }, children: /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DraftSkeleton, { label: "AI \u0111ang th\u1EF1c hi\u1EC7n h\u1EA1ng m\u1EE5c n\xE0y..." }) }) : rowOutput ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "div",
              {
                className: "gaip-sl-draft-box gaip-drawer",
                "data-checklist-output": item.id,
                style: { marginLeft: 22 },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 12.5 }, children: safeText(rowOutput.title) }),
                      rowOutput.summary ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 11.5 }, children: rowOutput.summary }) : null
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                        "button",
                        {
                          type: "button",
                          className: `gaip-sl-btn gaip-sl-btn-sm${isRowCopied ? " gaip-pop-in" : ""}`,
                          onClick: () => {
                            void handleCopyChecklistOutput(
                              rowKey,
                              rowOutput.copyText || rowOutput.contentMarkdown,
                              rowOutput.title
                            );
                          },
                          children: isRowCopied ? "\u2713 \u0110\xE3 sao ch\xE9p" : "Sao ch\xE9p"
                        }
                      ),
                      !item.done ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => {
                            handleToggleChecklist(item);
                          },
                          children: "\u0110\xE1nh d\u1EA5u xong d\xF2ng n\xE0y"
                        }
                      ) : null,
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => {
                            setCollapsedOutputs((prev) => ({
                              ...prev,
                              [rowKey]: !isCollapsed
                            }));
                          },
                          children: isCollapsed ? "Hi\u1EC7n" : "\u1EA8n"
                        }
                      )
                    ] })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Reveal, { open: !isCollapsed, children: !isCollapsed ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_jsx_runtime8.Fragment, { children: rowOutput.watchlistCreated ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                        "span",
                        {
                          className: "gaip-sl-badge",
                          style: {
                            background: "var(--sl-ok-bg)",
                            color: "var(--sl-ok)",
                            borderColor: "var(--sl-ok-border)"
                          },
                          children: `Watchlist: ${rowOutput.watchlistCreated.name}`
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 11.5 }, children: `\u0110\xE3 qu\xE9t ${formatNumber(rowOutput.watchlistCreated.fetchedCount)} b\xE0i \xB7 l\u01B0u m\u1EDBi ${formatNumber(rowOutput.watchlistCreated.insertedCount)} b\xE0i` })
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-meta-row", children: rowOutput.watchlistCreated.keywords.map((kw, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: { borderColor: "var(--sl-border)" },
                        children: kw
                      },
                      `${kw}-${idx}`
                    )) })
                  ] }) : rowOutput.faqItems && rowOutput.faqItems.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", style: { gap: 6 }, children: rowOutput.faqItems.map((faq, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
                    "div",
                    {
                      className: "gaip-sl-item",
                      style: { padding: "8px 10px", gap: 4 },
                      children: [
                        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `Q${idx + 1}: ${faq.question}` }),
                        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12.5 }, children: faq.answer })
                      ]
                    },
                    idx
                  )) }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
                    rowOutput.emailSubject ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { fontSize: 12.5 }, children: [
                      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Ti\xEAu \u0111\u1EC1 Email: " }),
                      rowOutput.emailSubject
                    ] }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { className: "gaip-sl-pre", children: rowOutput.copyText || rowOutput.contentMarkdown })
                  ] }) }) : null })
                ]
              }
            ) : null
          ]
        },
        item.id
      );
    }) })
  ] }) }) : null;
  const draftPanel = selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_jsx_runtime8.Fragment, { children: caseRunning("flow:draft_response") ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DraftSkeleton, { label: "AI \u0111ang so\u1EA1n B\u1ED9 T\xE0i li\u1EC7u \u1EE8ng ph\xF3 Kh\u1EE7ng ho\u1EA3ng (5 ph\u1EA7n)..." }) : crisisPack ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-draft-box gaip-drawer", children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "B\u1ED9 T\xE0i li\u1EC7u \u1EE8ng ph\xF3 Kh\u1EE7ng ho\u1EA3ng (5 ph\u1EA7n)" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-sm",
            onClick: () => {
              void handleCopy(
                formatCrisisPackMarkdown(crisisPack, selectedCase.title),
                "B\u1ED9 Holding Statement & Q&A"
              );
            },
            children: "Sao ch\xE9p to\xE0n b\u1ED9"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-sm",
            onClick: () => handleOpenChat(
              `R\xE0 so\xE1t v\xE0 ho\xE0n thi\u1EC7n B\u1ED9 \u1EE8ng ph\xF3 Kh\u1EE7ng ho\u1EA3ng sau:

${formatCrisisPackMarkdown(crisisPack, selectedCase.title)}`
            ),
            children: "M\u1EDF trong Chat"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "1. T\xF3m t\u1EAFt b\u1EA3n ch\u1EA5t s\u1EF1 v\u1EE5 & L\xFD do x\u1EBFp c\u1EA5p" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { style: { margin: "4px 0" }, children: crisisPack.incidentSummary }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: crisisPack.severityJustification })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "2. Th\xF4ng c\xE1o t\u1EA1m th\u1EDDi (Holding Statement)" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { className: "gaip-sl-pre", style: { marginTop: 4 }, children: crisisPack.holdingStatement })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "3. B\u1ED9 C\xE2u h\u1ECFi & Tr\u1EA3 l\u1EDDi (Q&A)" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", style: { marginTop: 4 }, children: crisisPack.qna.map((qa, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `Q${idx + 1}: ${qa.question}` }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { children: qa.answer })
      ] }, idx)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "4. Checklist 0\u201324 gi\u1EDD \u0111\u1EC1 xu\u1EA5t" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { style: { margin: "4px 0", paddingLeft: 18 }, children: crisisPack.checklist.map((c, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("li", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `${c.window} \xB7 ${c.department}: ` }),
        c.action
      ] }, idx)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "5. L\u01B0u \xFD Ng\u01B0\u1EDDi ph\xE1t ng\xF4n" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 4 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { color: "var(--sl-ok)" }, children: "N\xEAn n\xF3i" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { style: { margin: "4px 0", paddingLeft: 18 }, children: crisisPack.spokespersonNotes.say.map((s, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("li", { children: s }, idx)) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { color: "var(--sl-danger)" }, children: "Tr\xE1nh n\xF3i" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { style: { margin: "4px 0", paddingLeft: 18 }, children: crisisPack.spokespersonNotes.avoid.map((s, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("li", { children: s }, idx)) })
        ] })
      ] })
    ] })
  ] }) : null }) : null;
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-view", style: { display: "flex", flexDirection: "column", gap: "14px" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-subtabs", role: "tablist", "aria-label": "3 nh\xE1nh x\u1EED l\xFD b\xE0i MXH", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "button",
          {
            type: "button",
            role: "tab",
            className: "gaip-sl-subtab",
            "data-active": branch === "crisis",
            onClick: () => selectBranch("crisis"),
            children: `Nh\xE1nh A \xB7 H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng (${branchCount(cases.length)})`
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "button",
          {
            type: "button",
            role: "tab",
            className: "gaip-sl-subtab",
            "data-active": branch === "social_care",
            onClick: () => selectBranch("social_care"),
            children: `Nh\xE1nh B \xB7 Social Care MXH (${branchCount(socialCareMentions.length)})`
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
          "button",
          {
            type: "button",
            role: "tab",
            className: "gaip-sl-subtab",
            "data-active": branch === "opportunity",
            onClick: () => selectBranch("opportunity"),
            children: `Nh\xE1nh C \xB7 C\u01A1 h\u1ED9i PR & Video (${branchCount(opportunityMentions.length)})`
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SlideIndicator, { variant: "pill" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          disabled: loading,
          onClick: () => {
            void loadAll();
          },
          children: [
            loading ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SpinnerIcon, {}) : null,
            "L\xE0m m\u1EDBi"
          ]
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Reveal, { open: notice !== null, children: notice ? renderNotice(notice, () => setNotice(null)) : null }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Reveal, { open: caseNotice !== null, children: caseNotice && selectedCase ? renderNotice(caseNotice, () => setCaseNotice(selectedCase.id, null)) : null }, selectedCase?.id),
    error ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-notice", "data-tone": "error", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          onClick: () => {
            void loadAll();
          },
          children: "Th\u1EED l\u1EA1i"
        }
      )
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-tab-panel", "data-dir": direction, children: [
      branch === "crisis" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-two-col", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Danh s\xE1ch H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-flow-create", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { className: "gaip-flow-sub", children: "T\u1EA1o h\u1ED3 s\u01A1 t\u1EEB b\xE0i \u0111\xE3 l\u01B0u" }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "input",
              {
                type: "text",
                className: "gaip-sl-input",
                "aria-label": "T\xECm b\xE0i \u0111\xE3 l\u01B0u",
                placeholder: "T\xECm b\xE0i theo ti\xEAu \u0111\u1EC1 ho\u1EB7c t\xEAn b\xE1o...",
                value: articleQuery,
                onChange: (e) => setArticleQuery(e.target.value)
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-flow-picker", role: "group", "aria-label": "Ch\u1ECDn b\xE0i \u0111\u1EC3 t\u1EA1o h\u1ED3 s\u01A1", children: pickableMentions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted gaip-flow-small", children: awaiting ? "\u0110ang t\u1EA3i b\xE0i \u0111\xE3 l\u01B0u..." : "Kh\xF4ng c\xF3 b\xE0i n\xE0o kh\u1EDBp." }) : pickableMentions.map((m) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("label", { className: "gaip-flow-pick", children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: pickedArticleIds.includes(m.id),
                  onChange: () => setPickedArticleIds(
                    (prev) => prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                  )
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { children: [
                safeText(m.title),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted gaip-flow-small gaip-flow-block", children: `${safeText(m.publisher)} \xB7 ${formatVnDate(m.publishedDate)}` })
              ] })
            ] }, m.id)) }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "input",
              {
                type: "text",
                className: "gaip-sl-input",
                "aria-label": "Ti\xEAu \u0111\u1EC1 h\u1ED3 s\u01A1",
                placeholder: "Ti\xEAu \u0111\u1EC1 h\u1ED3 s\u01A1 (m\u1EB7c \u0111\u1ECBnh l\u1EA5y b\xE0i \u0111\u1EA7u ti\xEAn)",
                value: newCaseTitle,
                onChange: (e) => setNewCaseTitle(e.target.value)
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", gap: 6 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
                "select",
                {
                  "aria-label": "M\u1EE9c \u0111\u1ED9 s\u1EF1 v\u1EE5 m\u1EDBi",
                  className: "gaip-sl-select",
                  value: String(newCaseSeverity),
                  onChange: (e) => setNewCaseSeverity(Number(e.target.value)),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "1", children: "C\u1EA5p 1 \xB7 L\u01B0u \xFD" }),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "2", children: "C\u1EA5p 2 \xB7 C\u1EA3nh b\xE1o s\u1EDBm" }),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "3", children: "C\u1EA5p 3 \xB7 Kh\u1EA9n c\u1EA5p" })
                  ]
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                "button",
                {
                  type: "button",
                  className: "gaip-sl-btn gaip-sl-btn-primary",
                  disabled: busy !== null || pickedArticleIds.length === 0,
                  onClick: () => {
                    void handleCreateCase();
                  },
                  children: `+ T\u1EA1o h\u1ED3 s\u01A1${pickedArticleIds.length > 0 ? ` t\u1EEB ${pickedArticleIds.length} b\xE0i` : ""}`
                }
              )
            ] })
          ] }),
          cases.length === 0 && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(ListSkeleton, { label: "\u0110ang t\u1EA3i danh s\xE1ch H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5" }) : cases.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 n\xE0o." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", children: cases.map((c) => {
            const badge = CRISIS_BADGE[c.severity] ?? CRISIS_BADGE[0];
            const doneCount = c.checklist.filter((i) => i.done).length;
            return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "div",
              {
                className: "gaip-sl-item",
                "data-selected": selectedCase?.id === c.id,
                style: { cursor: "pointer" },
                onClick: () => setSelectedCaseId(c.id),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: {
                          background: badge.bg,
                          color: badge.fg,
                          borderColor: badge.border
                        },
                        children: badge.label
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      ChangeBadge,
                      {
                        value: c.status,
                        className: "gaip-sl-badge",
                        style: { borderColor: "var(--sl-border)" },
                        children: listStatusLabel(c)
                      }
                    )
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: safeText(c.title) }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 11.5 }, children: `${formatNumber(c.mentionIds.length)} b\xE0i li\xEAn k\u1EBFt \xB7 Checklist ${doneCount}/${c.checklist.length}` }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                    ProgressBar,
                    {
                      done: doneCount,
                      total: c.checklist.length,
                      label: `Ti\u1EBFn \u0111\u1ED9 checklist ${safeText(c.title)}`
                    }
                  )
                ]
              },
              c.id
            );
          }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-card", children: !selectedCase && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DetailSkeleton, { label: "\u0110ang t\u1EA3i chi ti\u1EBFt H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5" }) : !selectedCase ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u1ECDn m\u1ED9t H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5 b\xEAn tr\xE1i ho\u1EB7c t\u1EA1o m\u1EDBi t\u1EEB tab T\u1ED5ng quan \u0111\u1EC3 b\u1EAFt \u0111\u1EA7u x\u1EED l\xFD." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-pane gaip-slide", children: [
          deleteConfirm,
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            CaseFlowPane,
            {
              initialStep,
              caseItem: selectedCase,
              articles: articlesByCase[selectedCase.id] ?? null,
              articlesError: articleErrors[selectedCase.id] ?? null,
              busy: caseActions,
              locked: caseLocked,
              onFlowOp: runFlowOp,
              onRunRadar: () => {
                void handleRunSpreadRadar();
              },
              onCopy: (text, label) => {
                void handleCopy(text, label);
              },
              headerActions: caseHeaderActions,
              ownerRow,
              radarPanel,
              alertPanel,
              draftPanel,
              checklistPanel
            },
            selectedCase.id
          )
        ] }, selectedCase.id) })
      ] }) : null,
      branch === "social_care" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-two-col", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "B\xE0i ph\u1EA3n \xE1nh / Ti\xEAu c\u1EF1c / Seeding" }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "select",
              {
                "aria-label": "L\u1ECDc nh\xE3n Social Care",
                className: "gaip-sl-select",
                value: scTagFilter,
                onChange: (e) => setScTagFilter(e.target.value),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "all", children: "T\u1EA5t c\u1EA3" }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "real_customer", children: "Kh\xE1ch th\u1EADt" }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "seeding_suspect", children: "Nghi Seeding" }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "rumor", children: "Tin \u0111\u1ED3n" }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: "normal", children: "Th\xF4ng th\u01B0\u1EDDng" })
                ]
              }
            )
          ] }),
          socialCareMentions.length === 0 && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(ListSkeleton, { label: "\u0110ang t\u1EA3i b\xE0i ph\u1EA3n \xE1nh MXH" }) : socialCareMentions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 b\xE0i ph\u1EA3n \xE1nh MXH ho\u1EB7c ti\xEAu c\u1EF1c n\xE0o kh\u1EDBp b\u1ED9 l\u1ECDc." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", children: socialCareMentions.map((m) => {
            const tagBadge = SOCIAL_CARE_BADGE[m.socialCareTag ?? "normal"];
            return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "div",
              {
                className: "gaip-sl-item",
                "data-selected": selectedScMention?.id === m.id,
                style: { cursor: "pointer" },
                onClick: () => {
                  setSelectedScMentionId(m.id);
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: {
                          background: tagBadge.bg,
                          color: tagBadge.fg,
                          borderColor: tagBadge.border
                        },
                        children: tagBadge.label
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", children: `${formatVnDate(m.publishedDate)} \xB7 ${safeText(m.publisher)}` })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: safeText(m.title) })
                ]
              },
              m.id
            );
          }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-card", children: !selectedScMention && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DetailSkeleton, { label: "\u0110ang t\u1EA3i chi ti\u1EBFt b\xE0i ph\u1EA3n \xE1nh" }) : !selectedScMention ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u1ECDn m\u1ED9t b\xE0i vi\u1EBFt b\xEAn tr\xE1i \u0111\u1EC3 ph\xE2n lo\u1EA1i ngu\u1ED3n v\xE0 so\u1EA1n 3 ph\u01B0\u01A1ng \xE1n ph\u1EA3n h\u1ED3i MXH." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-pane gaip-slide", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: safeText(selectedScMention.title) }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: `${safeText(selectedScMention.publisher)} \xB7 ${formatVnDateTime(selectedScMention.publishedAt, selectedScMention.publishedDate)}` })
            ] }),
            safeHttpUrl(selectedScMention.url) ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "a",
              {
                href: safeHttpUrl(selectedScMention.url),
                target: "_blank",
                rel: "noopener noreferrer",
                className: "gaip-sl-btn gaip-sl-btn-sm",
                children: "M\u1EDF ngu\u1ED3n g\u1ED1c"
              }
            ) : null
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12.5 }, children: formatIsoDatesInText(safeText(selectedScMention.summary || selectedScMention.content)) }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "select",
              {
                "aria-label": "Ch\u1ECDn n\u1EC1n t\u1EA3ng ph\u1EA3n h\u1ED3i",
                className: "gaip-sl-select",
                value: scChannel,
                onChange: (e) => setScChannel(e.target.value),
                children: Object.keys(CHANNEL_LABEL).map((ch) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("option", { value: ch, children: CHANNEL_LABEL[ch] }, ch))
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-primary",
                disabled: busy !== null,
                onClick: () => {
                  void handleGenerateSocialReply();
                },
                children: [
                  isPending("social-reply", selectedScMention.id) ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SpinnerIcon, {}) : null,
                  isPending("social-reply", selectedScMention.id) ? "\u0110ang ph\xE2n lo\u1EA1i & so\u1EA1n 3 Reply..." : "Ph\xE2n lo\u1EA1i & So\u1EA1n 3 Reply MXH"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn",
                disabled: busy !== null,
                onClick: () => {
                  void handleQuickScOverride(selectedScMention.id, {
                    socialCareTag: "seeding_suspect"
                  });
                },
                children: "G\u1EAFn c\u1EDD Nghi Seeding"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn",
                disabled: busy !== null,
                onClick: () => {
                  void handleQuickScOverride(selectedScMention.id, {
                    handledStatus: "handled"
                  });
                },
                children: "\u0110\xE1nh d\u1EA5u \u0111\xE3 x\u1EED l\xFD"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn",
                onClick: () => handleOpenChat(
                  `H\u1ED7 tr\u1EE3 x\u1EED l\xFD Social Care cho b\xE0i tr\xEAn ${CHANNEL_LABEL[scChannel]}: "${selectedScMention.title}"
N\u1ED9i dung: ${safeText(selectedScMention.summary || selectedScMention.content)}`
                ),
                children: "M\u1EDF trong Chat"
              }
            )
          ] }),
          isPending("social-reply", selectedScMention.id) ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DraftSkeleton, { label: "AI \u0111ang ph\xE2n lo\u1EA1i ngu\u1ED3n v\xE0 so\u1EA1n 3 ph\u01B0\u01A1ng \xE1n ph\u1EA3n h\u1ED3i..." }) : scOutput ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-draft-box gaip-drawer", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "\u0110\xE1nh gi\xE1 ngu\u1ED3n tin:" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                "span",
                {
                  className: "gaip-sl-badge",
                  style: {
                    background: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].bg,
                    color: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].fg,
                    borderColor: SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].border
                  },
                  children: `${SOCIAL_CARE_BADGE[scOutput.sourceAssessment.tag].label} (${Math.round(scOutput.sourceAssessment.confidence * 100)}%)`
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12.5 }, children: scOutput.sourceAssessment.rationale }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { fontSize: 12 }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "H\u01B0\u1EDBng x\u1EED l\xFD \u0111\u1EC1 xu\u1EA5t: " }),
              scOutput.sourceAssessment.recommendedHandling
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", children: scOutput.replies.map((rep, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item", children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: rep.label }),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "gaip-sl-btn gaip-sl-btn-sm",
                    onClick: () => {
                      void handleCopy(rep.text, rep.label);
                    },
                    children: "Sao ch\xE9p"
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { className: "gaip-sl-pre", children: rep.text })
            ] }, idx)) })
          ] }) : null
        ] }, selectedScMention.id) })
      ] }) : null,
      branch === "opportunity" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-two-col", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Tin t\xEDch c\u1EF1c n\u1ED5i b\u1EADt (Ph\xFA Qu\u1ED1c & APEC)" }),
          opportunityMentions.length === 0 && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(ListSkeleton, { label: "\u0110ang t\u1EA3i tin t\xEDch c\u1EF1c" }) : opportunityMentions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 b\xE0i vi\u1EBFt t\xEDch c\u1EF1c n\xE0o trong k\u1EF3 hi\u1EC7n t\u1EA1i." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", children: opportunityMentions.map((m) => {
            const pos = SENTIMENT_BADGE.positive;
            return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "div",
              {
                className: "gaip-sl-item",
                "data-selected": selectedOppMention?.id === m.id,
                style: { cursor: "pointer" },
                onClick: () => {
                  setSelectedOppMentionId(m.id);
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: { background: pos.bg, color: pos.fg, borderColor: pos.border },
                        children: pos.label
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "gaip-sl-muted", children: `${formatVnDate(m.publishedDate)} \xB7 ${safeText(m.publisher)}` })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: safeText(m.title) })
                ]
              },
              m.id
            );
          }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-card", children: !selectedOppMention && awaiting ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DetailSkeleton, { label: "\u0110ang t\u1EA3i chi ti\u1EBFt tin t\xEDch c\u1EF1c" }) : !selectedOppMention ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u1ECDn m\u1ED9t b\xE0i t\xEDch c\u1EF1c b\xEAn tr\xE1i \u0111\u1EC3 sinh g\xF3i C\u01A1 h\u1ED9i PR & Brief Video ng\u1EAFn." }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-pane gaip-slide", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-topbar", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: safeText(selectedOppMention.title) }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: `${safeText(selectedOppMention.publisher)} \xB7 ${formatVnDateTime(selectedOppMention.publishedAt, selectedOppMention.publishedDate)}` })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12.5 }, children: formatIsoDatesInText(safeText(selectedOppMention.summary || selectedOppMention.content)) }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-primary",
                disabled: busy !== null,
                onClick: () => {
                  void handleGenerateOpportunity();
                },
                children: [
                  isPending("opportunity-brief", selectedOppMention.id) ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(SpinnerIcon, {}) : null,
                  isPending("opportunity-brief", selectedOppMention.id) ? "\u0110ang sinh g\xF3i C\u01A1 h\u1ED9i PR & Brief Video..." : "Sinh g\xF3i C\u01A1 h\u1ED9i PR & Brief Video"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn",
                onClick: () => handleOpenChat(
                  `Khai th\xE1c tin t\xEDch c\u1EF1c sau th\xE0nh b\xE0i truy\u1EC1n th\xF4ng & k\u1ECBch b\u1EA3n video cho Ph\xFA Qu\u1ED1c / APEC: "${selectedOppMention.title}"
T\xF3m t\u1EAFt: ${safeText(selectedOppMention.summary || selectedOppMention.content)}`
                ),
                children: "M\u1EDF trong Chat"
              }
            )
          ] }),
          isPending("opportunity-brief", selectedOppMention.id) ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(DraftSkeleton, { label: "AI \u0111ang sinh g\xF3i C\u01A1 h\u1ED9i PR & Brief Video..." }) : oppOutput ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-draft-box gaip-drawer", children: [
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-topbar", children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "G\xF3i C\u01A1 h\u1ED9i Truy\u1EC1n th\xF4ng & Brief Video" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-actions-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "gaip-sl-btn gaip-sl-btn-sm",
                    onClick: () => {
                      void handleCopy(
                        formatOpportunityMarkdown(oppOutput, selectedOppMention.title),
                        "G\xF3i C\u01A1 h\u1ED9i PR & Brief Video"
                      );
                    },
                    children: "Sao ch\xE9p to\xE0n b\u1ED9"
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "gaip-sl-btn gaip-sl-btn-sm",
                    onClick: () => handleOpenChat(
                      `D\u1EF1ng ho\xE0n ch\u1EC9nh n\u1ED9i dung t\u1EEB g\xF3i \u0111\u1EC1 xu\u1EA5t sau:

${formatOpportunityMarkdown(oppOutput, selectedOppMention.title)}`
                    ),
                    children: "M\u1EDF trong Chat"
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "1. Nh\xE1p b\xE0i Facebook n\u1ED1i s\xF3ng" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { className: "gaip-sl-pre", style: { marginTop: 4 }, children: oppOutput.facebookPostDraft })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "2. Hai g\xF3c khai th\xE1c b\xE0i PR" }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "gaip-sl-list", style: { marginTop: 4 }, children: oppOutput.prAngles.map((angle, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "gaip-sl-item", children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `${angle.headline} (${angle.targetOutletTier})` }),
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { children: angle.angle })
              ] }, idx)) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `3. Brief K\u1ECBch b\u1EA3n Video ng\u1EAFn: ${oppOutput.videoBrief.title} (${oppOutput.videoBrief.durationSec}s)` }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { marginTop: 4 }, children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Hook 3 gi\xE2y \u0111\u1EA7u: " }),
                oppOutput.videoBrief.hook3s
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("ul", { style: { margin: "6px 0", paddingLeft: 18 }, children: oppOutput.videoBrief.scenes.map((scene, idx) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("li", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: `${scene.beat}: ` }),
                `H\xECnh \u1EA3nh: ${scene.visual} | L\u1EDDi b\xECnh: ${scene.voiceover}`
              ] }, idx)) }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "Th\xF4ng \u0111i\u1EC7p ch\xEDnh: " }),
                oppOutput.videoBrief.keyMessage
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { children: "CTA: " }),
                oppOutput.videoBrief.cta
              ] })
            ] })
          ] }) : null
        ] }, selectedOppMention.id) })
      ] }) : null
    ] }, branch)
  ] });
}

// src/client/tabs/OverviewTab.tsx
var import_react7 = require("react");

// src/client/components/Pagination.tsx
var import_jsx_runtime9 = require("react/jsx-runtime");
var PAGE_SIZE_OPTIONS = [10, 20, 50];
var DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];
function resolvePage(stored, feedKey, total, pageSize) {
  if (stored.feedKey !== feedKey) return 1;
  if (total === null) return stored.page;
  return Math.min(stored.page, Math.max(1, Math.ceil(total / pageSize)));
}
function pageItems(page, pageCount) {
  const wanted = /* @__PURE__ */ new Set([1, pageCount, page - 1, page, page + 1]);
  const items = [];
  let previous = 0;
  for (const n of [...wanted].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b)) {
    if (n - previous === 2) items.push(n - 1);
    else if (n - previous > 2) items.push("gap");
    items.push(n);
    previous = n;
  }
  return items;
}
function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("nav", { className: "gaip-sl-pagination", "aria-label": "Ph\xE2n trang lu\u1ED3ng tin", children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "gaip-sl-actions-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "gaip-sl-muted", "aria-live": "polite", children: `${formatNumber(first)}\u2013${formatNumber(last)} / ${formatNumber(total)}` }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
        "select",
        {
          "aria-label": "S\u1ED1 b\xE0i m\u1ED7i trang",
          className: "gaip-sl-select gaip-sl-select-sm",
          value: String(pageSize),
          onChange: (e) => onPageSizeChange(Number(e.target.value)),
          children: PAGE_SIZE_OPTIONS.map((size) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("option", { value: size, children: `${size} b\xE0i / trang` }, size))
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "gaip-sl-actions-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          disabled: page <= 1,
          onClick: () => onPageChange(page - 1),
          children: "\u2039 Tr\u01B0\u1EDBc"
        }
      ),
      pageItems(page, pageCount).map(
        (item, idx) => item === "gap" ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "gaip-sl-pagination-gap", "aria-hidden": "true", children: "\u2026" }, `gap-${idx}`) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
          "button",
          {
            type: "button",
            className: `gaip-sl-btn gaip-sl-btn-sm${item === page ? " gaip-sl-btn-active" : ""}`,
            "aria-label": `Trang ${item}`,
            "aria-current": item === page ? "page" : void 0,
            onClick: () => onPageChange(item),
            children: item
          },
          item
        )
      ),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          disabled: page >= pageCount,
          onClick: () => onPageChange(page + 1),
          children: "Sau \u203A"
        }
      )
    ] })
  ] });
}

// src/client/components/Charts.tsx
var import_jsx_runtime10 = require("react/jsx-runtime");
function DailyTrendChart({
  series,
  spikeMultiplier = 2
}) {
  if (!Array.isArray(series) || series.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-meta-row", style: { justifyContent: "space-between" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: "Xu h\u01B0\u1EDBng theo ng\xE0y \u0111\u0103ng g\u1ED1c (+07:00)" }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "gaip-sl-muted", children: "B\xE1o ch\xED vs M\u1EA1ng x\xE3 h\u1ED9i" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 d\u1EEF li\u1EC7u chu\u1ED7i ng\xE0y \u0111\u1EC3 v\u1EBD bi\u1EC3u \u0111\u1ED3." })
    ] });
  }
  const visible = series.slice(-14);
  const totals = visible.map((d) => Math.max(0, d.press + d.social));
  const maxVal = Math.max(1, ...totals);
  const avgVal = totals.reduce((a, b) => a + b, 0) / Math.max(1, totals.length);
  const spikeThreshold = Math.max(3, avgVal * spikeMultiplier);
  const width = 560;
  const height = 196;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / visible.length;
  const barW = Math.max(10, Math.min(28, slotW * 0.56));
  const linePoints = visible.map((pt, idx) => {
    const cx = padLeft + idx * slotW + slotW / 2;
    const cy = padTop + plotH - (pt.press + pt.social) / maxVal * plotH;
    return `${cx.toFixed(1)},${cy.toFixed(1)}`;
  }).join(" ");
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-meta-row", style: { justifyContent: "space-between" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: "Xu h\u01B0\u1EDBng theo ng\xE0y \u0111\u0103ng g\u1ED1c (+07:00)" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-meta-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 4 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { style: { width: 9, height: 9, borderRadius: 2, background: "#2563eb", display: "inline-block" } }),
          "B\xE1o ch\xED"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 4 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { style: { width: 9, height: 9, borderRadius: 2, background: "#14b8a6", display: "inline-block" } }),
          "M\u1EA1ng x\xE3 h\u1ED9i"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 4 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { style: { width: 9, height: 9, borderRadius: 99, background: "#ef4444", display: "inline-block" } }),
          "\u0110\u1ED9t bi\u1EBFn"
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
      "svg",
      {
        viewBox: `0 0 ${width} ${height}`,
        width: "100%",
        height,
        role: "img",
        "aria-label": "Bi\u1EC3u \u0111\u1ED3 xu h\u01B0\u1EDBng b\xE0i vi\u1EBFt B\xE1o ch\xED v\xE0 M\u1EA1ng x\xE3 h\u1ED9i theo ng\xE0y",
        style: { display: "block", overflow: "visible" },
        children: [
          [0, 0.5, 1].map((ratio) => {
            const y = padTop + plotH - ratio * plotH;
            const tickVal = Math.round(maxVal * ratio);
            return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("g", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                "line",
                {
                  x1: padLeft,
                  x2: width - padRight,
                  y1: y,
                  y2: y,
                  stroke: "var(--sl-border, rgba(128,128,128,0.2))",
                  strokeDasharray: ratio === 0 ? void 0 : "3 3"
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                "text",
                {
                  x: padLeft - 6,
                  y: y + 4,
                  textAnchor: "end",
                  fontSize: 10,
                  fill: "var(--sl-muted, currentColor)",
                  children: tickVal
                }
              )
            ] }, ratio);
          }),
          visible.map((pt, idx) => {
            const total = Math.max(0, pt.press + pt.social);
            const pressH = Math.max(0, pt.press) / maxVal * plotH;
            const socialH = Math.max(0, pt.social) / maxVal * plotH;
            const x = padLeft + idx * slotW + (slotW - barW) / 2;
            const yPress = padTop + plotH - pressH;
            const ySocial = yPress - socialH;
            const isSpike = total >= spikeThreshold;
            const fullDate = formatIsoDatesInText(safeText(pt.date, ""));
            const shortDate = fullDate.slice(0, 5);
            const barStyle = { "--gaip-i": idx };
            return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("g", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("g", { className: "gaip-chart-bar", style: barStyle, children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "rect",
                  {
                    x,
                    y: yPress,
                    width: barW,
                    height: Math.max(0, pressH),
                    rx: 2,
                    fill: "#2563eb",
                    fillOpacity: 0.86,
                    children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("title", { children: `${fullDate}: B\xE1o ch\xED ${pt.press} b\xE0i, MXH ${pt.social} b\xE0i` })
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "rect",
                  {
                    x,
                    y: ySocial,
                    width: barW,
                    height: Math.max(0, socialH),
                    rx: 2,
                    fill: "#14b8a6",
                    fillOpacity: 0.88,
                    children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("title", { children: `${fullDate}: MXH ${pt.social} b\xE0i (T\u1ED5ng ${total})` })
                  }
                )
              ] }),
              isSpike ? /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("g", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "circle",
                  {
                    cx: x + barW / 2,
                    cy: Math.max(12, ySocial - 7),
                    r: 4,
                    fill: "none",
                    stroke: "#ef4444",
                    strokeWidth: 1.5,
                    className: "gaip-spike-ring"
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                  "circle",
                  {
                    cx: x + barW / 2,
                    cy: Math.max(12, ySocial - 7),
                    r: 4,
                    fill: "#ef4444",
                    children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("title", { children: `\u0110\u1ED9t bi\u1EBFn ng\xE0y ${fullDate}: ${total} b\xE0i` })
                  }
                )
              ] }) : null,
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                "text",
                {
                  x: x + barW / 2,
                  y: height - 10,
                  textAnchor: "middle",
                  fontSize: 10,
                  fill: "var(--sl-muted, currentColor)",
                  children: shortDate
                }
              )
            ] }, pt.date || `day-${idx}`);
          }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            "polyline",
            {
              fill: "none",
              stroke: "#f59e0b",
              strokeWidth: 1.75,
              strokeOpacity: 0.85,
              pathLength: 1,
              className: "gaip-chart-line",
              points: linePoints
            }
          )
        ]
      },
      linePoints
    )
  ] });
}
function SentimentBreakdownBar({
  positive,
  neutral,
  negative,
  crisisCount = 0,
  pending = 0
}) {
  const safePos = Math.max(0, positive || 0);
  const safeNeu = Math.max(0, neutral || 0);
  const safeNeg = Math.max(0, negative || 0);
  const safePen = Math.max(0, pending || 0);
  const total = safePos + safeNeu + safeNeg + safePen;
  const pct = (v) => total > 0 ? Math.round(v / total * 100) : 0;
  const segments = [
    { key: "positive", label: "T\xEDch c\u1EF1c", count: safePos, color: "#10b981" },
    { key: "neutral", label: "Trung t\xEDnh", count: safeNeu, color: "#64748b" },
    { key: "negative", label: "Ti\xEAu c\u1EF1c", count: safeNeg, color: "#ef4444" },
    { key: "pending", label: "Ch\u1EDD ph\xE2n t\xEDch", count: safePen, color: "#3b82f6" }
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "gaip-sl-meta-row", style: { justifyContent: "space-between" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: "Ph\xE2n b\u1ED5 s\u1EAFc th\xE1i & Kh\u1EE7ng ho\u1EA3ng" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "gaip-sl-muted", children: [
        "T\u1ED5ng ",
        formatNumber(total),
        " b\xE0i"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      "div",
      {
        className: "gaip-sl-sentiment-bar",
        role: "img",
        "aria-label": "Thanh t\u1EF7 l\u1EC7 s\u1EAFc th\xE1i b\xE0i vi\u1EBFt",
        children: total > 0 ? segments.map((seg) => {
          if (seg.count <= 0) return null;
          const widthPct = seg.count / total * 100;
          return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            "div",
            {
              className: "gaip-sentiment-seg",
              style: {
                width: `${widthPct}%`,
                backgroundColor: seg.color
              },
              title: `${seg.label}: ${seg.count} b\xE0i (${pct(seg.count)}%)`
            },
            seg.key
          );
        }) : null
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }, children: segments.map((seg) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "6px 8px",
          borderRadius: 8,
          border: "1px solid var(--sl-border)",
          fontSize: 12
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
              "span",
              {
                style: {
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background: seg.color,
                  display: "inline-block"
                }
              }
            ),
            seg.label
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("strong", { style: { fontVariantNumeric: "tabular-nums" }, children: [
            formatNumber(seg.count),
            " (",
            pct(seg.count),
            "%)"
          ] })
        ]
      },
      seg.key
    )) }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
      "div",
      {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          paddingTop: 6,
          borderTop: "1px solid var(--sl-border)",
          fontSize: 12
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { children: "B\xE0i/S\u1EF1 v\u1EE5 m\u1EE9c C\u1EA3nh b\xE1o s\u1EDBm \u2013 Kh\u1EA9n c\u1EA5p (C\u1EA5p 2\u20133)" }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
            "strong",
            {
              style: {
                color: crisisCount > 0 ? "var(--sl-danger)" : "var(--sl-ok)",
                fontVariantNumeric: "tabular-nums"
              },
              children: formatNumber(crisisCount)
            }
          )
        ]
      }
    )
  ] });
}

// src/client/tabs/OverviewTab.tsx
var import_jsx_runtime11 = require("react/jsx-runtime");
function isCrisisCandidate(item) {
  return item.sentiment === "negative" || item.crisisLevel >= 1 || item.socialCareTag === "rumor" || item.socialCareTag === "seeding_suspect";
}
function isSocialCareCandidate(item) {
  return item.channel === "social" || Boolean(item.channels?.includes("social")) || item.socialCareTag === "real_customer" || item.socialCareTag === "seeding_suspect" || item.socialCareTag === "rumor";
}
function isPositiveOpportunity(item) {
  return item.sentiment === "positive" && item.crisisLevel === 0;
}
function buildContentExcerpt(content, title, maxLen = 180) {
  if (!content) return null;
  const cleaned = content.replace(/&nbsp;/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const normalizedTitle = (title ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (normalizedTitle && cleaned.toLowerCase() === normalizedTitle) return null;
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trimEnd()}\u2026`;
}
function buildClusterChatPrompt(cluster) {
  const safeUrl = safeHttpUrl(cluster.topUrl);
  const channels = cluster.channels.map((c) => c === "press" ? "B\xE1o ch\xED" : "M\u1EA1ng x\xE3 h\u1ED9i").join(", ");
  return [
    `Ph\xE2n t\xEDch chi ti\u1EBFt c\u1EE5m s\u1EF1 v\u1EE5 L\u1EAFng nghe MXH & B\xE1o ch\xED: "${safeText(cluster.title)}"`,
    `- C\u1EA5p \u0111\u1ED9: ${CRISIS_BADGE[cluster.crisisLevel].label} | S\u1ED1 b\xE0i: ${cluster.articleCount} | K\xEAnh: ${channels || "\u0110a k\xEAnh"} | Ng\xE0y: ${safeText(cluster.publishedDate)}`,
    `- Ngu\u1ED3n ti\xEAu bi\u1EC3u: ${safeText(cluster.topPublisher)}${safeUrl ? ` (${safeUrl})` : ""}`,
    cluster.summary ? `- T\xF3m t\u1EAFt: ${cluster.summary}` : "",
    "H\xE3y \u0111\u1ED1i chi\u1EBFu d\u1EEF li\u1EC7u s\u1EF1 v\u1EE5 li\xEAn quan Ph\xFA Qu\u1ED1c / APEC v\xE0 \u0111\u1EC1 xu\u1EA5t: (1) \u0110\xE1nh gi\xE1 r\u1EE7i ro truy\u1EC1n th\xF4ng, (2) Holding Statement & Q&A chu\u1EA9n, (3) K\u1ECBch b\u1EA3n ph\u1EA3n h\u1ED3i MXH ho\u1EB7c c\u01A1 h\u1ED9i PR ph\xF9 h\u1EE3p."
  ].filter(Boolean).join("\n");
}
function buildMentionChatPrompt(m) {
  const safeUrl = safeHttpUrl(m.url);
  return [
    `Ph\xE2n t\xEDch b\xE0i vi\u1EBFt t\u1EEB kho L\u1EAFng nghe MXH & B\xE1o ch\xED: "${safeText(m.title)}"`,
    `- K\xEAnh: ${m.channelType === "press" ? "B\xE1o ch\xED" : "M\u1EA1ng x\xE3 h\u1ED9i"} | Ngu\u1ED3n: ${safeText(m.publisher)} (Tier ${m.publisherTier}) | Ng\xE0y \u0111\u0103ng: ${safeText(m.publishedDate)}`,
    `- C\u1EA5p \u0111\u1ED9: ${CRISIS_BADGE[m.crisisLevel].label} | S\u1EAFc th\xE1i: ${SENTIMENT_BADGE[m.sentiment ?? "pending"].label}`,
    safeUrl ? `- Li\xEAn k\u1EBFt g\u1ED1c: ${safeUrl}` : "",
    m.summary ? `- T\xF3m t\u1EAFt: ${m.summary}` : "",
    "H\xE3y \u0111\u1EC1 xu\u1EA5t ph\u01B0\u01A1ng \xE1n x\u1EED l\xFD truy\u1EC1n th\xF4ng / ph\u1EA3n h\u1ED3i ph\xF9 h\u1EE3p tr\xEAn GenAI Platform."
  ].filter(Boolean).join("\n");
}
function healthColor(score) {
  if (typeof score !== "number") return "var(--sl-muted)";
  if (score >= 70) return "var(--sl-ok)";
  return score >= 45 ? "var(--sl-warn)" : "var(--sl-danger)";
}
function OverviewTab({
  ctx,
  initialData,
  initialError,
  onNavigateAction,
  onOpenCasesChange
}) {
  const [data, setData] = (0, import_react7.useState)(initialData ?? null);
  const [loading, setLoading] = (0, import_react7.useState)(initialData === void 0 && !initialError);
  const [error, setError] = (0, import_react7.useState)(initialError ?? null);
  const [notice, setNotice] = (0, import_react7.useState)(null);
  const [busyAction, setBusyAction] = (0, import_react7.useState)(null);
  const [channelFilter, setChannelFilter] = (0, import_react7.useState)("all");
  const [sentimentFilter, setSentimentFilter] = (0, import_react7.useState)("all");
  const [minCrisisLevel, setMinCrisisLevel] = (0, import_react7.useState)(0);
  const [excludeOldRecycled, setExcludeOldRecycled] = (0, import_react7.useState)(true);
  const [onlyRelevant, setOnlyRelevant] = (0, import_react7.useState)(false);
  const [search, setSearch] = (0, import_react7.useState)("");
  const [sortBy, setSortBy] = (0, import_react7.useState)("newest");
  const [editingMentionId, setEditingMentionId] = (0, import_react7.useState)(null);
  const [overrideDraft, setOverrideDraft] = (0, import_react7.useState)(null);
  const [confirmDeleteMentionId, setConfirmDeleteMentionId] = (0, import_react7.useState)(null);
  const [hotspotsCollapsed, setHotspotsCollapsed] = (0, import_react7.useState)(false);
  const [showAllClusters, setShowAllClusters] = (0, import_react7.useState)(false);
  const detailFeedRef = (0, import_react7.useRef)(null);
  const [pageSize, setPageSize] = (0, import_react7.useState)(DEFAULT_PAGE_SIZE);
  const feedKey = JSON.stringify([
    channelFilter,
    sentimentFilter,
    minCrisisLevel,
    excludeOldRecycled,
    onlyRelevant,
    search,
    sortBy,
    pageSize
  ]);
  const [pageState, setPageState] = (0, import_react7.useState)({ feedKey, page: 1 });
  const [pageDirection, setPageDirection] = (0, import_react7.useState)("forward");
  const currentQuery = (0, import_react7.useMemo)(
    () => ({
      channelType: channelFilter,
      sentiment: sentimentFilter,
      minCrisisLevel: minCrisisLevel > 0 ? minCrisisLevel : void 0,
      excludeOldRecycled,
      onlyRelevant,
      search: search.trim() || void 0,
      limit: 80
    }),
    [channelFilter, sentimentFilter, minCrisisLevel, excludeOldRecycled, onlyRelevant, search]
  );
  const loadData = (0, import_react7.useCallback)(
    async (signal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchOverview(currentQuery, signal);
        setData(res);
        onOpenCasesChange?.(res.openCasesCount);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA3i d\u1EEF li\u1EC7u t\u1ED5ng quan.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [currentQuery, onOpenCasesChange]
  );
  (0, import_react7.useEffect)(() => {
    if (initialData !== void 0 || initialError !== void 0) return void 0;
    const ac = new AbortController();
    void loadData(ac.signal);
    return () => ac.abort();
  }, [initialData, initialError, loadData]);
  const handleScanNow = async () => {
    setBusyAction("fetch");
    setNotice(null);
    try {
      const res = await triggerFetchMentions({ runTriage: false });
      setNotice({
        tone: "ok",
        text: res.message ?? `\u0110\xE3 qu\xE9t tin th\xE0nh c\xF4ng: thu th\u1EADp ${formatNumber(res.fetched ?? 0)} b\xE0i, l\u01B0u m\u1EDBi ${formatNumber(res.inserted ?? 0)} b\xE0i.`
      });
      await loadData();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Qu\xE9t tin th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const handleTriageBatch = async () => {
    setBusyAction("triage");
    setNotice(null);
    try {
      const res = await runAiAction({ action: "triage_batch", maxBatchSize: 15 });
      const analyzed = res.triageBatch?.analyzed ?? 0;
      const skipped = res.triageBatch?.skippedUserOverridden ?? 0;
      setNotice({
        tone: "ok",
        text: `Ph\xE2n t\xEDch AI ho\xE0n t\u1EA5t: \u0111\xE3 ch\u1EA5m ${formatNumber(analyzed)} b\xE0i m\u1EDBi${skipped > 0 ? ` (b\u1EA3o to\xE0n ${formatNumber(skipped)} b\xE0i \u0111\xE3 ch\u1EC9nh tay)` : ""}.`
      });
      await loadData();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Ph\xE2n t\xEDch AI th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const handleOpenChat = (prompt) => {
    const res = openInChat(ctx, prompt);
    if (!res.ok) {
      setNotice({ tone: "error", text: res.message });
    }
  };
  const handleCreateCaseFromCluster = async (cluster) => {
    setBusyAction(`case-${cluster.clusterId}`);
    setNotice(null);
    try {
      const severity = Math.max(1, cluster.crisisLevel || 1);
      const res = await mutateCase({
        action: "create",
        title: cluster.title,
        clusterId: cluster.clusterId,
        mentionIds: cluster.mentionIds,
        severity,
        summary: cluster.summary ?? `C\u1EE5m ${cluster.articleCount} b\xE0i t\u1EEB ${cluster.topPublisher}.`
      });
      setNotice({ tone: "ok", text: `\u0110\xE3 t\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng cho "${cluster.title}".` });
      await loadData();
      onNavigateAction?.({
        branch: "crisis",
        caseId: res.case?.id,
        clusterId: cluster.clusterId
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const handleCreateCaseFromMention = async (m) => {
    setBusyAction(`case-${m.id}`);
    setNotice(null);
    try {
      const severity = Math.max(1, m.crisisLevel || 1);
      const res = await mutateCase({
        action: "create",
        title: m.title,
        clusterId: m.eventClusterId ?? void 0,
        mentionIds: [m.id],
        severity,
        summary: m.summary ?? `B\xE0i vi\u1EBFt t\u1EEB ${m.publisher} (${formatVnDate(m.publishedDate)}).`
      });
      setNotice({ tone: "ok", text: `\u0110\xE3 t\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng t\u1EEB b\xE0i "${m.title}".` });
      await loadData();
      onNavigateAction?.({ branch: "crisis", caseId: res.case?.id, mentionId: m.id });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const openInlineEditor = (m) => {
    setEditingMentionId(m.id);
    setConfirmDeleteMentionId(null);
    setOverrideDraft({
      isRelevant: m.isRelevant !== false,
      isOldRecycled: Boolean(m.isOldRecycled),
      sentiment: m.sentiment ?? "neutral",
      crisisLevel: m.crisisLevel,
      socialCareTag: m.socialCareTag ?? "normal",
      handledStatus: m.handledStatus ?? "new",
      note: m.overrideNote ?? ""
    });
  };
  const handleSaveOverride = async (mentionId) => {
    if (!overrideDraft) return;
    setBusyAction(`override-${mentionId}`);
    setNotice(null);
    try {
      await saveLabelOverride({
        mentionId,
        isRelevant: overrideDraft.isRelevant,
        isOldRecycled: overrideDraft.isOldRecycled,
        sentiment: overrideDraft.sentiment,
        crisisLevel: overrideDraft.crisisLevel,
        socialCareTag: overrideDraft.socialCareTag,
        handledStatus: overrideDraft.handledStatus,
        note: overrideDraft.note.trim() || void 0,
        userOverridden: true
      });
      setEditingMentionId(null);
      setOverrideDraft(null);
      setConfirmDeleteMentionId(null);
      setNotice({ tone: "ok", text: "\u0110\xE3 l\u01B0u nh\xE3n ki\u1EC3m duy\u1EC7t v\xE0 c\u1EADp nh\u1EADt KPI t\u1EE9c th\xEC." });
      await loadData();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "L\u01B0u nh\xE3n ch\u1EC9nh tay th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const handleDeleteMention = async (mentionId) => {
    setBusyAction(`delete-${mentionId}`);
    setNotice(null);
    try {
      await deleteMentions([mentionId]);
      setEditingMentionId(null);
      setOverrideDraft(null);
      setConfirmDeleteMentionId(null);
      setNotice({ tone: "ok", text: "\u0110\xE3 x\xF3a b\xE0i vi\u1EBFt kh\xF4ng li\xEAn quan kh\u1ECFi kho d\u1EEF li\u1EC7u." });
      await loadData();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "X\xF3a b\xE0i vi\u1EBFt th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusyAction(null);
    }
  };
  const storageLabel = data?.storageStatus.mode === "gcp" ? data.storageStatus.workflowBackend === "bigquery" ? "Cloud Run \xB7 BigQuery" : "Cloud Run \xB7 BigQuery + Firestore" : "L\u01B0u c\u1EE5c b\u1ED9 SQLite";
  const kpis = data?.kpis;
  const mentions = data?.mentions ?? [];
  const clusters = data?.clusters ?? [];
  const highCrisisMentions = mentions.filter((m) => m.crisisLevel >= 2).length;
  const sortedMentions = (0, import_react7.useMemo)(() => sortMentions(mentions, sortBy), [mentions, sortBy]);
  const riskSpotlight = (0, import_react7.useMemo)(
    () => sortMentions(
      mentions.filter((m) => m.crisisLevel >= 1 || m.sentiment === "negative"),
      "crisis"
    ),
    [mentions]
  );
  const page = resolvePage(pageState, feedKey, data ? sortedMentions.length : null, pageSize);
  if (page !== pageState.page || feedKey !== pageState.feedKey) {
    setPageState({ feedKey, page });
  }
  const pageStart = (page - 1) * pageSize;
  const pageMentions = sortedMentions.slice(pageStart, pageStart + pageSize);
  const handlePageChange = (next) => {
    setPageDirection(slideDirection(page, next));
    setPageState({ feedKey, page: next });
    if (typeof detailFeedRef.current?.scrollIntoView === "function") {
      detailFeedRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  const caseIdByMentionId = (0, import_react7.useMemo)(() => {
    const map = /* @__PURE__ */ new Map();
    for (const cl of clusters) {
      if (!cl.caseId) continue;
      for (const mid of cl.mentionIds) {
        if (!map.has(mid)) map.set(mid, cl.caseId);
      }
    }
    return map;
  }, [clusters]);
  const { unifiedClusters, riskCount, hasHighRisk, latestPublishedAtByClusterId } = (0, import_react7.useMemo)(() => {
    const mentionById = /* @__PURE__ */ new Map();
    for (const m of mentions) {
      mentionById.set(m.id, m);
    }
    const resolveLatestMs = (cl) => {
      let latestMs = Number.NEGATIVE_INFINITY;
      let latestIso;
      for (const mid of cl.mentionIds) {
        const m = mentionById.get(mid);
        if (!m?.publishedAt) continue;
        const ms = Date.parse(m.publishedAt);
        if (Number.isFinite(ms) && ms > latestMs) {
          latestMs = ms;
          latestIso = m.publishedAt;
        }
      }
      if (!Number.isFinite(latestMs) && cl.publishedDate) {
        const fallbackMs = Date.parse(`${cl.publishedDate}T00:00:00+07:00`);
        if (Number.isFinite(fallbackMs)) latestMs = fallbackMs;
      }
      return { ms: latestMs, iso: latestIso };
    };
    const seenClusterIds = /* @__PURE__ */ new Set();
    const seenMentionIds = /* @__PURE__ */ new Set();
    const dedupedRisk = [];
    const dedupedNormal = [];
    for (const cl of clusters) {
      if (seenClusterIds.has(cl.clusterId)) continue;
      if (cl.mentionIds.length > 0 && cl.mentionIds.every((mid) => seenMentionIds.has(mid))) continue;
      seenClusterIds.add(cl.clusterId);
      for (const mid of cl.mentionIds) {
        seenMentionIds.add(mid);
      }
      if (cl.crisisLevel >= 1 || cl.sentiment === "negative") {
        dedupedRisk.push(cl);
      } else {
        dedupedNormal.push(cl);
      }
    }
    const syntheticByClusterId = /* @__PURE__ */ new Map();
    for (const m of riskSpotlight) {
      if (seenMentionIds.has(m.id)) continue;
      if (m.eventClusterId && seenClusterIds.has(m.eventClusterId)) {
        const synthetic = syntheticByClusterId.get(m.eventClusterId);
        if (synthetic) {
          synthetic.articleCount += 1;
          synthetic.mentionIds.push(m.id);
          synthetic.engagementTotal += m.engagementTotal;
          if (m.crisisLevel > synthetic.crisisLevel) synthetic.crisisLevel = m.crisisLevel;
          if (!synthetic.channels.includes(m.channelType)) synthetic.channels.push(m.channelType);
          seenMentionIds.add(m.id);
        }
        continue;
      }
      const syntheticClusterId = m.eventClusterId ?? `mention-${m.id}`;
      seenClusterIds.add(syntheticClusterId);
      seenMentionIds.add(m.id);
      const created = {
        clusterId: syntheticClusterId,
        title: m.title,
        publishedDate: m.publishedDate,
        articleCount: 1,
        channels: [m.channelType],
        sentiment: m.sentiment,
        crisisLevel: m.crisisLevel,
        topic: m.topic,
        summary: m.summary,
        topUrl: m.url,
        topPublisher: m.publisher,
        mentionIds: [m.id],
        engagementTotal: m.engagementTotal,
        caseId: caseIdByMentionId.get(m.id)
      };
      syntheticByClusterId.set(syntheticClusterId, created);
      dedupedRisk.push(created);
    }
    dedupedRisk.sort((a, b) => {
      if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
      const aTime = resolveLatestMs(a).ms;
      const bTime = resolveLatestMs(b).ms;
      if (aTime !== bTime) return bTime - aTime;
      return b.articleCount - a.articleCount;
    });
    const combined = [...dedupedRisk, ...dedupedNormal];
    const latestMap = /* @__PURE__ */ new Map();
    for (const cl of combined) {
      const { iso } = resolveLatestMs(cl);
      if (iso) latestMap.set(cl.clusterId, iso);
    }
    return {
      unifiedClusters: combined,
      riskCount: riskSpotlight.length > 0 ? riskSpotlight.length : dedupedRisk.length,
      hasHighRisk: dedupedRisk.some((cl) => cl.crisisLevel >= 2),
      latestPublishedAtByClusterId: latestMap
    };
  }, [clusters, mentions, riskSpotlight, caseIdByMentionId]);
  const handleFilterAllRisks = () => {
    const hasCrisisLevel = riskSpotlight.some((m) => m.crisisLevel >= 1);
    if (hasCrisisLevel) {
      setMinCrisisLevel(1);
      setSentimentFilter("all");
    } else {
      setMinCrisisLevel(0);
      setSentimentFilter("negative");
    }
    if (typeof detailFeedRef.current?.scrollIntoView === "function") {
      detailFeedRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-view", style: { display: "flex", flexDirection: "column", gap: "14px" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-topbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "gaip-sl-storage-pill", "data-storage-mode": data?.storageStatus.mode ?? "local", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "span",
            {
              className: "gaip-live-dot",
              "data-mode": data?.storageStatus.mode === "gcp" ? "gcp" : "local",
              "aria-hidden": "true"
            }
          ),
          storageLabel
        ] }),
        data?.generatedAt ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: "11.5px" }, children: `C\u1EADp nh\u1EADt: ${formatVnDateTime(data.generatedAt)}` }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: busyAction !== null,
            onClick: () => {
              void handleScanNow();
            },
            children: [
              busyAction === "fetch" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(SpinnerIcon, {}) : null,
              busyAction === "fetch" ? "\u0110ang qu\xE9t tin..." : "Qu\xE9t tin ngay"
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: busyAction !== null,
            onClick: () => {
              void handleTriageBatch();
            },
            children: [
              busyAction === "triage" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(SpinnerIcon, {}) : null,
              busyAction === "triage" ? "\u0110ang ph\xE2n t\xEDch AI..." : "Ph\xE2n t\xEDch AI b\xE0i m\u1EDBi"
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn",
            disabled: loading || busyAction !== null,
            onClick: () => {
              void loadData();
            },
            children: [
              loading && data ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(SpinnerIcon, {}) : null,
              "L\xE0m m\u1EDBi"
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Reveal, { open: notice !== null, children: notice ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-notice", "data-tone": notice.tone, children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: notice.text }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          onClick: () => setNotice(null),
          children: "\u0110\xF3ng"
        }
      )
    ] }, notice.text) : null }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Reveal, { open: busyAction === "triage", children: busyAction === "triage" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(AiWorking, { label: "AI \u0111ang ph\xE2n t\xEDch c\xE1c b\xE0i m\u1EDBi" }) : null }),
    error ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-notice", "data-tone": "error", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          onClick: () => {
            void loadData();
          },
          children: "Th\u1EED l\u1EA1i"
        }
      )
    ] }) : null,
    loading && !data ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(DashboardSkeleton, {}) : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-kpi-grid", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-label", children: "T\u1ED5ng tin \u0111\u1EC1 c\u1EADp trong k\u1EF3" }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-value", children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(AnimatedNumber, { value: kpis?.totalMentions ?? 0 }) }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-hint", children: `+${formatNumber(kpis?.positive ?? 0)} t\xEDch c\u1EF1c \xB7 ${formatNumber(kpis?.neutral ?? 0)} trung t\xEDnh \xB7 -${formatNumber(kpis?.negative ?? 0)} ti\xEAu c\u1EF1c` })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-label", children: "\u0110i\u1EC3m s\u1EE9c kh\u1ECFe th\u01B0\u01A1ng hi\u1EC7u" }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-value", style: { color: healthColor(kpis?.healthScore) }, children: typeof kpis?.healthScore === "number" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(AnimatedNumber, { value: kpis.healthScore, suffix: "/100", flashOnChange: true }) : kpis ? "Ch\u01B0a \u0111\u1EE7 d\u1EEF li\u1EC7u" : "\u2014" }),
          kpis ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-hint", children: `D\u1EF1a tr\xEAn ${formatNumber(kpis.healthAnalyzed)}/${formatNumber(kpis.healthTotal)} b\xE0i \u0111\xE3 ph\xE2n t\xEDch (7 ng\xE0y)` }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-label", children: "S\u1EF1 v\u1EE5 c\u1EA5p cao \u0111ang m\u1EDF" }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "div",
            {
              className: "gaip-sl-kpi-value",
              style: {
                color: (kpis?.openHighCrisisCases ?? 0) > 0 ? "var(--sl-danger)" : "var(--sl-ok)"
              },
              children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(AnimatedNumber, { value: kpis?.openHighCrisisCases ?? 0 })
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-hint", children: "H\u1ED3 s\u01A1 C\u1EA5p 2\u20133 ch\u01B0a kh\xE9p l\u1EA1i" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-card", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-label", children: "T\u1EF7 l\u1EC7 \u0111\u1ED9t bi\u1EBFn 24h vs n\u1EC1n" }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-value", children: typeof kpis?.spikeRatio24h === "number" && Number.isFinite(kpis.spikeRatio24h) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(AnimatedNumber, { value: kpis.spikeRatio24h, decimals: 1, suffix: "x" }) : "\u2014" }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-kpi-hint", children: `${formatNumber(kpis?.pending ?? 0)} b\xE0i \u0111ang ch\u1EDD AI ph\xE2n t\xEDch` })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-charts-grid", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(DailyTrendChart, { series: data?.dailySeries ?? [] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          SentimentBreakdownBar,
          {
            positive: kpis?.positive ?? 0,
            neutral: kpis?.neutral ?? 0,
            negative: kpis?.negative ?? 0,
            pending: kpis?.pending ?? 0,
            crisisCount: highCrisisMentions
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-filter-bar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
        "select",
        {
          "aria-label": "L\u1ECDc theo k\xEAnh",
          className: "gaip-sl-select",
          value: channelFilter,
          onChange: (e) => setChannelFilter(e.target.value),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "all", children: "T\u1EA5t c\u1EA3 k\xEAnh" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "press", children: "B\xE1o ch\xED" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "social", children: "M\u1EA1ng x\xE3 h\u1ED9i" })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
        "select",
        {
          "aria-label": "L\u1ECDc theo s\u1EAFc th\xE1i",
          className: "gaip-sl-select",
          value: sentimentFilter,
          onChange: (e) => setSentimentFilter(e.target.value),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "all", children: "T\u1EA5t c\u1EA3 s\u1EAFc th\xE1i" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "positive", children: "T\xEDch c\u1EF1c" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "neutral", children: "Trung t\xEDnh" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "negative", children: "Ti\xEAu c\u1EF1c" })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
        "select",
        {
          "aria-label": "L\u1ECDc theo c\u1EA5p \u0111\u1ED9 kh\u1EE7ng ho\u1EA3ng",
          className: "gaip-sl-select",
          value: String(minCrisisLevel),
          onChange: (e) => setMinCrisisLevel(Number(e.target.value)),
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "0", children: "M\u1ECDi c\u1EA5p \u0111\u1ED9 (0\u20133)" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "1", children: "T\u1EEB C\u1EA5p 1 \xB7 L\u01B0u \xFD" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "2", children: "T\u1EEB C\u1EA5p 2 \xB7 C\u1EA3nh b\xE1o s\u1EDBm" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "3", children: "Ch\u1EC9 C\u1EA5p 3 \xB7 Kh\u1EA9n c\u1EA5p" })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "gaip-sl-checkbox-label", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          "input",
          {
            type: "checkbox",
            checked: excludeOldRecycled,
            onChange: (e) => setExcludeOldRecycled(e.target.checked)
          }
        ),
        "\u1EA8n tin c\u0169 \u0111\xE0o l\u1EA1i"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "gaip-sl-checkbox-label", children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
          "input",
          {
            type: "checkbox",
            checked: onlyRelevant,
            onChange: (e) => setOnlyRelevant(e.target.checked)
          }
        ),
        "\u1EA8n b\xE0i lan man"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "select",
        {
          "aria-label": "S\u1EAFp x\u1EBFp lu\u1ED3ng tin",
          className: "gaip-sl-select",
          value: sortBy,
          onChange: (e) => setSortBy(e.target.value),
          children: Object.keys(MENTION_SORT_LABELS).map((mode) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: mode, children: MENTION_SORT_LABELS[mode] }, mode))
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "input",
        {
          type: "search",
          "aria-label": "T\xECm ki\u1EBFm t\u1EEB kh\xF3a ti\u1EBFng Vi\u1EC7t",
          className: "gaip-sl-input",
          placeholder: "T\xECm t\u1EEB kh\xF3a (Ph\xFA Qu\u1ED1c, APEC, c\xE1p treo...)",
          value: search,
          onChange: (e) => setSearch(e.target.value),
          style: { flex: 1, minWidth: 200 }
        }
      )
    ] }),
    unifiedClusters.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
      "div",
      {
        className: "gaip-sl-card",
        style: riskCount > 0 ? {
          borderColor: hasHighRisk ? "var(--sl-danger-border)" : "var(--sl-warn-border)"
        } : void 0,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-accordion-header-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "button",
              {
                type: "button",
                className: "gaip-sl-accordion-trigger",
                "aria-expanded": !hotspotsCollapsed,
                onClick: () => setHotspotsCollapsed((prev) => !prev),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                    "span",
                    {
                      className: "gaip-sl-accordion-chevron",
                      "data-collapsed": hotspotsCollapsed,
                      "aria-hidden": "true",
                      children: hotspotsCollapsed ? "\u25B8" : "\u25BE"
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: "\u0110i\u1EC3m n\xF3ng & C\u1EE5m s\u1EF1 v\u1EE5 n\u1ED5i b\u1EADt" }),
                  riskCount > 0 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                    "span",
                    {
                      className: `gaip-sl-badge${hasHighRisk ? " gaip-crisis-beacon" : ""}`,
                      style: hasHighRisk ? {
                        background: "var(--sl-danger-bg)",
                        color: "var(--sl-danger)",
                        borderColor: "var(--sl-danger-border)"
                      } : {
                        background: "var(--sl-warn-bg)",
                        color: "var(--sl-warn)",
                        borderColor: "var(--sl-warn-border)"
                      },
                      children: `${formatNumber(riskCount)} tin r\u1EE7i ro`
                    }
                  ) : null,
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                    "span",
                    {
                      className: "gaip-sl-badge",
                      style: {
                        background: "var(--sl-neutral-bg)",
                        color: "var(--sl-neutral)",
                        borderColor: "var(--sl-neutral-border)"
                      },
                      children: `${formatNumber(unifiedClusters.length)} c\u1EE5m`
                    }
                  )
                ]
              }
            ),
            riskCount > 3 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-sm",
                onClick: handleFilterAllRisks,
                children: `Xem \u0111\u1EE7 ${formatNumber(riskCount)} tin r\u1EE7i ro`
              }
            ) : null
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Reveal, { open: !hotspotsCollapsed, className: "gaip-collapsible", children: !hotspotsCollapsed ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-list", children: [
            (showAllClusters ? unifiedClusters : unifiedClusters.slice(0, 3)).map((cluster, idx) => {
              const cBadge = CRISIS_BADGE[cluster.crisisLevel] ?? CRISIS_BADGE[0];
              const sBadge = SENTIMENT_BADGE[cluster.sentiment ?? "pending"];
              const safeUrl = safeHttpUrl(cluster.topUrl);
              const isRiskItem = cluster.crisisLevel >= 1 || cluster.sentiment === "negative";
              return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                "div",
                {
                  className: "gaip-sl-item gaip-stagger-item",
                  style: {
                    "--gaip-i": idx,
                    ...isRiskItem ? {
                      borderLeft: cluster.crisisLevel >= 2 ? "3px solid var(--sl-danger)" : "3px solid var(--sl-warn)"
                    } : {}
                  },
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "span",
                        {
                          className: "gaip-sl-badge",
                          style: { background: cBadge.bg, color: cBadge.fg, borderColor: cBadge.border },
                          children: cBadge.label
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "span",
                        {
                          className: "gaip-sl-badge",
                          style: { background: sBadge.bg, color: sBadge.fg, borderColor: sBadge.border },
                          children: sBadge.label
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-muted", children: `${formatVnDateTime(latestPublishedAtByClusterId.get(cluster.clusterId), cluster.publishedDate)} \xB7 ${formatNumber(cluster.articleCount)} b\xE0i \xB7 ${safeText(cluster.topPublisher)}` })
                    ] }),
                    safeUrl ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "a",
                      {
                        href: safeUrl,
                        target: "_blank",
                        rel: "noopener noreferrer",
                        className: "gaip-sl-link",
                        children: safeText(cluster.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)")
                      }
                    ) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: safeText(cluster.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)") }),
                    cluster.summary ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { style: { fontSize: "12.5px", opacity: 0.85 }, children: formatIsoDatesInText(cluster.summary) }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-actions-row", children: [
                      cluster.caseId ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => onNavigateAction?.({
                            branch: "crisis",
                            caseId: cluster.caseId,
                            clusterId: cluster.clusterId
                          }),
                          children: "Xem H\u1ED3 s\u01A1"
                        }
                      ) : isCrisisCandidate({
                        sentiment: cluster.sentiment,
                        crisisLevel: cluster.crisisLevel,
                        channels: cluster.channels
                      }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
                          disabled: busyAction !== null,
                          onClick: () => {
                            void handleCreateCaseFromCluster(cluster);
                          },
                          children: "T\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng"
                        }
                      ) : null,
                      isPositiveOpportunity({
                        sentiment: cluster.sentiment,
                        crisisLevel: cluster.crisisLevel,
                        channels: cluster.channels
                      }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => onNavigateAction?.({
                            branch: "opportunity",
                            clusterId: cluster.clusterId
                          }),
                          children: "Sinh g\xF3i PR & Video"
                        }
                      ) : null,
                      isSocialCareCandidate({
                        sentiment: cluster.sentiment,
                        crisisLevel: cluster.crisisLevel,
                        channels: cluster.channels
                      }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => onNavigateAction?.({
                            branch: "social_care",
                            clusterId: cluster.clusterId,
                            mentionId: cluster.mentionIds[0]
                          }),
                          children: "So\u1EA1n Reply MXH"
                        }
                      ) : null,
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-sm",
                          onClick: () => handleOpenChat(buildClusterChatPrompt(cluster)),
                          children: "M\u1EDF trong Chat"
                        }
                      )
                    ] })
                  ]
                },
                cluster.clusterId
              );
            }),
            unifiedClusters.length > 3 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { style: { display: "flex", justifyContent: "center", paddingTop: "2px" }, children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
              "button",
              {
                type: "button",
                className: "gaip-sl-btn gaip-sl-btn-sm",
                onClick: () => setShowAllClusters((prev) => !prev),
                children: showAllClusters ? "Thu g\u1ECDn b\u1EDBt" : `Xem th\xEAm ${formatNumber(unifiedClusters.length - 3)} c\u1EE5m kh\xE1c`
              }
            ) }) : null
          ] }) : null })
        ]
      }
    ) : null,
    !(loading && !data) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { ref: detailFeedRef, className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-meta-row", style: { justifyContent: "space-between" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-meta-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: `Lu\u1ED3ng tin b\xE0i chi ti\u1EBFt (${formatNumber(sortedMentions.length)})` }),
          /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
            "span",
            {
              className: "gaip-sl-badge",
              style: {
                background: "var(--sl-accent-bg)",
                color: "var(--sl-accent)",
                borderColor: "var(--sl-accent-border)"
              },
              children: `\u0110ang x\u1EBFp: ${MENTION_SORT_LABELS[sortBy]}`
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-muted", children: "Ch\u1EC9nh nh\xE3n AI tr\u1EF1c ti\u1EBFp t\u1EA1i ch\u1ED7 (Human-in-the-loop)" })
      ] }),
      sortedMentions.length === 0 && loading ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(ListSkeleton, { label: "\u0110ang t\u1EA3i b\xE0i vi\u1EBFt theo b\u1ED9 l\u1ECDc" }) : sortedMentions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 b\xE0i vi\u1EBFt n\xE0o kh\u1EDBp \u0111i\u1EC1u ki\u1EC7n l\u1ECDc hi\u1EC7n t\u1EA1i. H\xE3y b\u1EA5m \u201CQu\xE9t tin ngay\u201D ho\u1EB7c n\u1EDBi l\u1ECFng b\u1ED9 l\u1ECDc." }) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "div",
        {
          className: "gaip-sl-list gaip-slide",
          "data-dir": pageDirection,
          children: pageMentions.map((m, idx) => {
            const cBadge = CRISIS_BADGE[m.crisisLevel] ?? CRISIS_BADGE[0];
            const sBadge = SENTIMENT_BADGE[m.sentiment ?? "pending"];
            const scBadge = m.socialCareTag ? SOCIAL_CARE_BADGE[m.socialCareTag] : null;
            const safeUrl = safeHttpUrl(m.url);
            const isEditing = editingMentionId === m.id && overrideDraft !== null;
            return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
              "div",
              {
                className: idx < 10 ? "gaip-sl-item gaip-stagger-item" : "gaip-sl-item",
                style: idx < 10 ? { "--gaip-i": idx } : void 0,
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-meta-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      ChangeBadge,
                      {
                        value: cBadge.label,
                        className: "gaip-sl-badge",
                        style: { background: cBadge.bg, color: cBadge.fg, borderColor: cBadge.border },
                        children: cBadge.label
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      ChangeBadge,
                      {
                        value: sBadge.label,
                        className: "gaip-sl-badge",
                        style: { background: sBadge.bg, color: sBadge.fg, borderColor: sBadge.border },
                        children: sBadge.label
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-badge", style: { borderColor: "var(--sl-border)" }, children: `Tier ${safeText(m.publisherTier)}` }),
                    scBadge && m.socialCareTag !== "normal" ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: {
                          background: scBadge.bg,
                          color: scBadge.fg,
                          borderColor: scBadge.border
                        },
                        children: scBadge.label
                      }
                    ) : null,
                    m.userOverridden ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "span",
                      {
                        className: "gaip-sl-badge",
                        style: {
                          background: "var(--sl-info-bg)",
                          color: "var(--sl-info)",
                          borderColor: "var(--sl-info-border)"
                        },
                        children: "\u0110\xE3 ki\u1EC3m duy\u1EC7t"
                      }
                    ) : null,
                    m.isOldRecycled ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-badge", style: { borderColor: "var(--sl-border)" }, children: "Tin c\u0169 \u0111\xE0o l\u1EA1i" }) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "gaip-sl-muted", children: `${formatVnDateTime(m.publishedAt, m.publishedDate)} \xB7 ${safeText(m.publisher)} \xB7 ${m.channelType === "press" ? "B\xE1o ch\xED" : "MXH"}` })
                  ] }),
                  safeUrl ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                    "a",
                    {
                      href: safeUrl,
                      target: "_blank",
                      rel: "noopener noreferrer",
                      className: "gaip-sl-link",
                      children: safeText(m.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)")
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: safeText(m.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)") }),
                  m.summary ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { style: { fontSize: "12.5px", opacity: 0.85 }, children: formatIsoDatesInText(m.summary) }) : (() => {
                    const excerpt = buildContentExcerpt(m.content, m.title);
                    return excerpt ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "div",
                      {
                        style: {
                          fontSize: "12px",
                          opacity: 0.78,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden"
                        },
                        children: excerpt
                      }
                    ) : null;
                  })(),
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-actions-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-sm",
                        onClick: () => {
                          if (isEditing) {
                            setEditingMentionId(null);
                            setConfirmDeleteMentionId(null);
                          } else {
                            openInlineEditor(m);
                          }
                        },
                        children: isEditing ? "\u0110\xF3ng ch\u1EC9nh nh\xE3n" : "Ch\u1EC9nh nh\xE3n AI"
                      }
                    ),
                    caseIdByMentionId.has(m.id) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-sm",
                        onClick: () => onNavigateAction?.({
                          branch: "crisis",
                          caseId: caseIdByMentionId.get(m.id),
                          mentionId: m.id
                        }),
                        children: "Xem H\u1ED3 s\u01A1"
                      }
                    ) : isCrisisCandidate({
                      sentiment: m.sentiment,
                      crisisLevel: m.crisisLevel,
                      channel: m.channelType,
                      socialCareTag: m.socialCareTag
                    }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
                        disabled: busyAction !== null,
                        onClick: () => {
                          void handleCreateCaseFromMention(m);
                        },
                        children: "T\u1EA1o H\u1ED3 s\u01A1 Kh\u1EE7ng ho\u1EA3ng"
                      }
                    ) : null,
                    isPositiveOpportunity({
                      sentiment: m.sentiment,
                      crisisLevel: m.crisisLevel,
                      channel: m.channelType,
                      socialCareTag: m.socialCareTag
                    }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-sm",
                        onClick: () => onNavigateAction?.({ branch: "opportunity", mentionId: m.id }),
                        children: "Sinh g\xF3i PR & Video"
                      }
                    ) : null,
                    isSocialCareCandidate({
                      sentiment: m.sentiment,
                      crisisLevel: m.crisisLevel,
                      channel: m.channelType,
                      socialCareTag: m.socialCareTag
                    }) ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-sm",
                        onClick: () => onNavigateAction?.({ branch: "social_care", mentionId: m.id }),
                        children: "So\u1EA1n Reply MXH"
                      }
                    ) : null,
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "gaip-sl-btn gaip-sl-btn-sm",
                        onClick: () => handleOpenChat(buildMentionChatPrompt(m)),
                        children: "M\u1EDF trong Chat"
                      }
                    )
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Reveal, { open: isEditing, children: isEditing && overrideDraft ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "gaip-sl-draft-box", style: { marginTop: 4 }, children: [
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }, children: [
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                        "select",
                        {
                          "aria-label": "S\u1EAFc th\xE1i b\xE0i vi\u1EBFt",
                          className: "gaip-sl-select gaip-sl-select-sm",
                          value: overrideDraft.sentiment,
                          onChange: (e) => setOverrideDraft({
                            ...overrideDraft,
                            sentiment: e.target.value
                          }),
                          children: [
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "positive", children: "T\xEDch c\u1EF1c" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "neutral", children: "Trung t\xEDnh" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "negative", children: "Ti\xEAu c\u1EF1c" })
                          ]
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                        "select",
                        {
                          "aria-label": "C\u1EA5p \u0111\u1ED9 kh\u1EE7ng ho\u1EA3ng",
                          className: "gaip-sl-select gaip-sl-select-sm",
                          value: String(overrideDraft.crisisLevel),
                          onChange: (e) => setOverrideDraft({
                            ...overrideDraft,
                            crisisLevel: Number(e.target.value)
                          }),
                          children: [
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "0", children: "C\u1EA5p 0 \xB7 B\xECnh th\u01B0\u1EDDng" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "1", children: "C\u1EA5p 1 \xB7 L\u01B0u \xFD" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "2", children: "C\u1EA5p 2 \xB7 C\u1EA3nh b\xE1o s\u1EDBm" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "3", children: "C\u1EA5p 3 \xB7 Kh\u1EA9n c\u1EA5p" })
                          ]
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                        "select",
                        {
                          "aria-label": "Ph\xE2n lo\u1EA1i ngu\u1ED3n MXH",
                          className: "gaip-sl-select gaip-sl-select-sm",
                          value: overrideDraft.socialCareTag,
                          onChange: (e) => setOverrideDraft({
                            ...overrideDraft,
                            socialCareTag: e.target.value
                          }),
                          children: [
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "normal", children: "Th\xF4ng th\u01B0\u1EDDng" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "real_customer", children: "Kh\xE1ch th\u1EADt" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "seeding_suspect", children: "Nghi Seeding" }),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: "rumor", children: "Tin \u0111\u1ED3n / Ch\u01B0a ki\u1EC3m ch\u1EE9ng" })
                          ]
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "select",
                        {
                          "aria-label": "Tr\u1EA1ng th\xE1i x\u1EED l\xFD",
                          className: "gaip-sl-select gaip-sl-select-sm",
                          value: overrideDraft.handledStatus,
                          onChange: (e) => setOverrideDraft({
                            ...overrideDraft,
                            handledStatus: e.target.value
                          }),
                          children: Object.keys(HANDLED_STATUS_LABEL).map((st) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("option", { value: st, children: HANDLED_STATUS_LABEL[st] }, st))
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "gaip-sl-checkbox-label", children: [
                        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                          "input",
                          {
                            type: "checkbox",
                            checked: overrideDraft.isRelevant,
                            onChange: (e) => setOverrideDraft({ ...overrideDraft, isRelevant: e.target.checked })
                          }
                        ),
                        "\u0110\xFAng ch\u1EE7 \u0111\u1EC1"
                      ] }),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "gaip-sl-checkbox-label", children: [
                        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                          "input",
                          {
                            type: "checkbox",
                            checked: overrideDraft.isOldRecycled,
                            onChange: (e) => setOverrideDraft({
                              ...overrideDraft,
                              isOldRecycled: e.target.checked
                            })
                          }
                        ),
                        "Tin c\u0169 \u0111\xE0o l\u1EA1i"
                      ] })
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "input",
                        {
                          type: "text",
                          className: "gaip-sl-input gaip-sl-input-sm",
                          placeholder: "Ghi ch\xFA ki\u1EC3m duy\u1EC7t (t\xF9y ch\u1ECDn)...",
                          value: overrideDraft.note,
                          onChange: (e) => setOverrideDraft({ ...overrideDraft, note: e.target.value }),
                          style: { flex: 1, minWidth: 200 }
                        }
                      ),
                      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm",
                          disabled: busyAction !== null,
                          onClick: () => {
                            void handleSaveOverride(m.id);
                          },
                          children: busyAction === `override-${m.id}` ? "\u0110ang l\u01B0u..." : "L\u01B0u nh\xE3n"
                        }
                      ),
                      confirmDeleteMentionId === m.id ? /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                        "span",
                        {
                          className: "gaip-drawer",
                          style: { display: "inline-flex", gap: 6, alignItems: "center" },
                          children: [
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                              "button",
                              {
                                type: "button",
                                className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
                                disabled: busyAction !== null,
                                onClick: () => {
                                  void handleDeleteMention(m.id);
                                },
                                children: busyAction === `delete-${m.id}` ? "\u0110ang x\xF3a..." : "X\xE1c nh\u1EADn x\xF3a"
                              }
                            ),
                            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                              "button",
                              {
                                type: "button",
                                className: "gaip-sl-btn gaip-sl-btn-sm",
                                disabled: busyAction !== null,
                                onClick: () => setConfirmDeleteMentionId(null),
                                children: "H\u1EE7y"
                              }
                            )
                          ]
                        }
                      ) : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
                          disabled: busyAction !== null,
                          onClick: () => setConfirmDeleteMentionId(m.id),
                          children: "X\xF3a b\xE0i kh\xF4ng li\xEAn quan"
                        }
                      )
                    ] })
                  ] }) : null })
                ]
              },
              m.id
            );
          })
        },
        `${sortBy}-${channelFilter}-${sentimentFilter}-${minCrisisLevel}-${page}`
      ),
      sortedMentions.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        Pagination,
        {
          page,
          pageSize,
          total: sortedMentions.length,
          onPageChange: handlePageChange,
          onPageSizeChange: setPageSize
        }
      ) : null
    ] }) : null
  ] });
}

// src/client/tabs/ReportTab.tsx
var import_react8 = require("react");
var import_jsx_runtime12 = require("react/jsx-runtime");
function buildFallbackMarkdown(report) {
  const sourcesText = report.totals.metricSources.length > 0 ? report.totals.metricSources.map((s) => METRIC_SOURCE_LABEL[s] ?? safeText(s)).join(", ") : METRIC_SOURCE_LABEL.unavailable;
  const rows2 = report.byDate.map((r) => {
    const metric = typeof r.readCountTotal === "number" && Number.isFinite(r.readCountTotal) ? `${formatNumber(r.readCountTotal)} l\u01B0\u1EE3t \u0111\u1ECDc` : `${formatNumber(r.engagementTotal)} t\u01B0\u01A1ng t\xE1c MXH`;
    return `| ${formatVnDate(r.publishedDate)} | ${r.totalArticles} | +${r.positive} / ${r.neutral} / -${r.negative} | ${metric} | ${r.tier1Count}/${r.tier2Count}/${r.tier3Count} |`;
  });
  return [
    `# B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o theo Ng\xE0y \u0111\u0103ng g\u1ED1c (+07:00)`,
    `Kho\u1EA3ng ng\xE0y: ${formatVnDate(report.dateFrom)} \u2192 ${formatVnDate(report.dateTo)}`,
    `T\u1ED5ng s\u1ED1 b\xE0i: ${formatNumber(report.totals.totalArticles)} | Ngu\u1ED3n ch\u1EC9 s\u1ED1: ${sourcesText}`,
    "",
    "| Ng\xE0y \u0111\u0103ng | S\u1ED1 b\xE0i | S\u1EAFc th\xE1i (+/=/\u2212) | L\u01B0\u1EE3t \u0111\u1ECDc / T\u01B0\u01A1ng t\xE1c | Tier 1/2/3 |",
    "|---|---:|---|---|---|",
    ...rows2
  ].join("\n");
}
function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function buildFallbackHtml(report) {
  const rows2 = report.byDate.map((r) => {
    const metric = typeof r.readCountTotal === "number" && Number.isFinite(r.readCountTotal) ? `${formatNumber(r.readCountTotal)} l\u01B0\u1EE3t \u0111\u1ECDc` : `${formatNumber(r.engagementTotal)} t\u01B0\u01A1ng t\xE1c MXH`;
    return `<tr><td>${escapeHtml(formatVnDate(r.publishedDate))}</td><td>${r.totalArticles}</td><td>+${r.positive} / ${r.neutral} / -${r.negative}</td><td>${escapeHtml(metric)}</td><td>${r.tier1Count}/${r.tier2Count}/${r.tier3Count}</td></tr>`;
  }).join("");
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o ${escapeHtml(formatVnDate(report.dateFrom))} - ${escapeHtml(formatVnDate(report.dateTo))}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}</style></head><body><h1>B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o (${escapeHtml(formatVnDate(report.dateFrom))} \u2192 ${escapeHtml(formatVnDate(report.dateTo))})</h1><p>T\u1ED5ng s\u1ED1 b\xE0i: ${formatNumber(report.totals.totalArticles)}</p><table><thead><tr><th>Ng\xE0y \u0111\u0103ng (+07:00)</th><th>S\u1ED1 b\xE0i</th><th>S\u1EAFc th\xE1i (+/=/\u2212)</th><th>L\u01B0\u1EE3t \u0111\u1ECDc / T\u01B0\u01A1ng t\xE1c</th><th>Tier 1/2/3</th></tr></thead><tbody>${rows2}</tbody></table></body></html>`;
}
function ReportTab({
  ctx,
  initialReport,
  initialError
}) {
  const today = todayIsoVietnam();
  const [dateFrom, setDateFrom] = (0, import_react8.useState)(initialReport?.dateFrom ?? shiftDaysIso(today, -6));
  const [dateTo, setDateTo] = (0, import_react8.useState)(initialReport?.dateTo ?? today);
  const [channelType, setChannelType] = (0, import_react8.useState)(
    initialReport?.channelType === "all" ? "all" : "press"
  );
  const [activePreset, setActivePreset] = (0, import_react8.useState)("7d");
  const [report, setReport] = (0, import_react8.useState)(initialReport ?? null);
  const [loading, setLoading] = (0, import_react8.useState)(initialReport === void 0 && !initialError);
  const [error, setError] = (0, import_react8.useState)(initialError ?? null);
  const [notice, setNotice] = (0, import_react8.useState)(null);
  const [saving, setSaving] = (0, import_react8.useState)(false);
  const [copiedMd, setCopiedMd] = (0, import_react8.useState)(false);
  const loadReport = (0, import_react8.useCallback)(
    async (from, to, ch, signal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchReport({ dateFrom: from, dateTo: to, channelType: ch }, signal);
        setReport(res);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA3i b\xE1o c\xE1o l\xE3nh \u0111\u1EA1o.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    []
  );
  (0, import_react8.useEffect)(() => {
    if (initialReport !== void 0 || initialError !== void 0) return void 0;
    const ac = new AbortController();
    void loadReport(dateFrom, dateTo, channelType, ac.signal);
    return () => ac.abort();
  }, [initialReport, initialError, dateFrom, dateTo, channelType, loadReport]);
  const applyPreset = (preset) => {
    const end = todayIsoVietnam();
    const start = preset === "24h" ? shiftDaysIso(end, -1) : preset === "3d" ? shiftDaysIso(end, -2) : preset === "7d" ? shiftDaysIso(end, -6) : preset === "30d" ? shiftDaysIso(end, -29) : quarterStartIso(end);
    setActivePreset(preset);
    setDateFrom(start);
    setDateTo(end);
  };
  const handleSaveDigest = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await generateAndSaveReport({
        dateFrom,
        dateTo,
        channelType,
        saveDigest: true
      });
      setReport(res);
      setNotice({ tone: "ok", text: "\u0110\xE3 t\u1ED5ng h\u1EE3p v\xE0 l\u01B0u B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o v\xE0o kho l\u01B0u tr\u1EEF." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "L\u01B0u b\xE1o c\xE1o th\u1EA5t b\u1EA1i."
      });
    } finally {
      setSaving(false);
    }
  };
  const handleCopyMarkdown = async () => {
    if (!report) return;
    const md = formatIsoDatesInText(report.markdown || buildFallbackMarkdown(report));
    const ok = await copyToClipboard(md);
    if (ok) {
      setCopiedMd(true);
      if (typeof setTimeout === "function") {
        setTimeout(() => {
          setCopiedMd(false);
        }, 2e3);
      }
    }
    setNotice({
      tone: ok ? "ok" : "error",
      text: ok ? "\u0110\xE3 sao ch\xE9p B\xE1o c\xE1o Markdown v\xE0o b\u1ED9 nh\u1EDB t\u1EA1m." : "Kh\xF4ng th\u1EC3 sao ch\xE9p v\xE0o b\u1ED9 nh\u1EDB t\u1EA1m."
    });
  };
  const handleDownloadMarkdown = () => {
    if (!report) return;
    const md = formatIsoDatesInText(report.markdown || buildFallbackMarkdown(report));
    downloadTextFile(`bao-cao-lanh-dao-${report.dateFrom}-${report.dateTo}.md`, md, "text/markdown;charset=utf-8");
    setNotice({ tone: "ok", text: "\u0110\xE3 xu\u1EA5t file b\xE1o c\xE1o Markdown (.md)." });
  };
  const handleDownloadHtml = () => {
    if (!report) return;
    const html = formatIsoDatesInText(report.html || buildFallbackHtml(report));
    downloadTextFile(`bao-cao-lanh-dao-${report.dateFrom}-${report.dateTo}.html`, html, "text/html;charset=utf-8");
    setNotice({ tone: "ok", text: "\u0110\xE3 xu\u1EA5t file b\xE1o c\xE1o HTML (.html)." });
  };
  const totals = report?.totals;
  const sourcesText = totals && Array.isArray(totals.metricSources) && totals.metricSources.length > 0 ? totals.metricSources.map((s) => METRIC_SOURCE_LABEL[s] ?? safeText(s)).join(", ") : METRIC_SOURCE_LABEL.unavailable;
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-view", style: { display: "flex", flexDirection: "column", gap: "14px" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-report-toolbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-pillgroup", children: [
        [
          ["24h", "24h"],
          ["3d", "3 ng\xE0y"],
          ["7d", "7 ng\xE0y"],
          ["30d", "30 ng\xE0y"],
          ["quarter", "Qu\xFD n\xE0y"]
        ].map(([presetKey, label]) => /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "button",
          {
            type: "button",
            className: `gaip-sl-btn gaip-sl-btn-sm${activePreset === presetKey ? " gaip-sl-btn-active" : ""}`,
            "data-active": activePreset === presetKey,
            "aria-pressed": activePreset === presetKey,
            onClick: () => applyPreset(presetKey),
            children: label
          },
          presetKey
        )),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(SlideIndicator, { variant: "pill" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-report-toolbar-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "input",
          {
            type: "date",
            "aria-label": "T\u1EEB ng\xE0y",
            className: "gaip-sl-input",
            value: dateFrom,
            onChange: (e) => {
              setActivePreset("custom");
              setDateFrom(e.target.value);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "gaip-sl-muted", children: "\u2192" }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
          "input",
          {
            type: "date",
            "aria-label": "\u0110\u1EBFn ng\xE0y",
            className: "gaip-sl-input",
            value: dateTo,
            onChange: (e) => {
              setActivePreset("custom");
              setDateTo(e.target.value);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
          "select",
          {
            "aria-label": "K\xEAnh b\xE1o c\xE1o",
            className: "gaip-sl-select",
            value: channelType,
            onChange: (e) => setChannelType(e.target.value),
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("option", { value: "press", children: "Ch\u1EC9 B\xE1o ch\xED" }),
              /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("option", { value: "all", children: "T\u1EA5t c\u1EA3 k\xEAnh (B\xE1o ch\xED + MXH)" })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary",
            disabled: saving || loading,
            onClick: () => {
              void handleSaveDigest();
            },
            children: [
              saving ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(SpinnerIcon, {}) : null,
              saving ? "\u0110ang l\u01B0u..." : "T\u1ED5ng h\u1EE3p & L\u01B0u b\xE1o c\xE1o"
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Reveal, { open: notice !== null, children: notice ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-notice", "data-tone": notice.tone, children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: notice.text }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: () => setNotice(null), children: "\u0110\xF3ng" })
    ] }, notice.text) : null }),
    error ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-notice", "data-tone": "error", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
        "button",
        {
          type: "button",
          className: "gaip-sl-btn gaip-sl-btn-sm",
          onClick: () => {
            void loadReport(dateFrom, dateTo, channelType);
          },
          children: "Th\u1EED l\u1EA1i"
        }
      )
    ] }) : null,
    saving ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(DraftSkeleton, { label: "\u0110ang t\u1ED5ng h\u1EE3p v\xE0 l\u01B0u B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o..." }) : null,
    loading ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(ReportSkeleton, {}) : report ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-card gaip-tab-panel", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-topbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { children: `B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o theo Ng\xE0y \u0111\u0103ng g\u1ED1c (${formatVnDate(report.dateFrom)} \u2192 ${formatVnDate(report.dateTo)})` }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12, marginTop: 2 }, children: `T\u1ED5ng: ${formatNumber(totals?.totalArticles)} b\xE0i (+${formatNumber(totals?.positive)} t\xEDch c\u1EF1c / ${formatNumber(totals?.neutral)} trung t\xEDnh / -${formatNumber(totals?.negative)} ti\xEAu c\u1EF1c) \xB7 H\u1EA1ng b\xE1o: T1 (${formatNumber(totals?.tier1Count)}), T2 (${formatNumber(totals?.tier2Count)}), T3 (${formatNumber(totals?.tier3Count)})` }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-muted", style: { fontSize: 12, marginTop: 2 }, children: [
            `Ngu\u1ED3n ch\u1EC9 s\u1ED1: ${sourcesText}`,
            typeof report.dateUncertainExcluded === "number" && report.dateUncertainExcluded > 0 ? ` \xB7 \u0110\xE3 lo\u1EA1i ${formatNumber(report.dateUncertainExcluded)} b\xE0i thi\u1EBFu ng\xE0y \u0111\u0103ng x\xE1c th\u1EF1c (dateUncertain)` : ""
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-actions-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: `gaip-sl-btn gaip-sl-btn-sm${copiedMd ? " gaip-pop-in" : ""}`,
              onClick: () => void handleCopyMarkdown(),
              children: copiedMd ? "\u2713 \u0110\xE3 sao ch\xE9p" : "Sao ch\xE9p Markdown"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: handleDownloadMarkdown, children: "T\u1EA3i .md" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: handleDownloadHtml, children: "T\u1EA3i .html" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-sm",
              onClick: () => {
                const res = openInChat(
                  ctx,
                  `T\xF3m t\u1EAFt \u0111i\u1EC1u h\xE0nh (Executive Summary) g\u1EEDi Ban L\xE3nh \u0111\u1EA1o t\u1EEB b\u1EA3ng B\xE1o c\xE1o B\xE1o ch\xED ng\xE0y ${formatVnDate(report.dateFrom)} \u0111\u1EBFn ${formatVnDate(report.dateTo)}:

${report.markdown || buildFallbackMarkdown(report)}`
                );
                if (!res.ok) setNotice({ tone: "error", text: res.message });
              },
              children: "M\u1EDF trong Chat"
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
        CountTiles,
        {
          tiles: [
            { label: "T\u1ED5ng s\u1ED1 b\xE0i", value: totals?.totalArticles ?? 0 },
            { label: "T\xEDch c\u1EF1c", value: totals?.positive ?? 0, color: "var(--sl-ok)" },
            { label: "Trung t\xEDnh", value: totals?.neutral ?? 0 },
            { label: "Ti\xEAu c\u1EF1c", value: totals?.negative ?? 0, color: "var(--sl-danger)" }
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "gaip-sl-table-wrap", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("table", { className: "gaip-sl-table", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("tr", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("th", { children: "Ng\xE0y \u0111\u0103ng (+07:00)" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("th", { className: "gaip-sl-num", children: "S\u1ED1 b\xE0i" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("th", { children: "T\xEDch c\u1EF1c / Trung t\xEDnh / Ti\xEAu c\u1EF1c" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("th", { className: "gaip-sl-num", children: "L\u01B0\u1EE3t \u0111\u1ECDc / T\u01B0\u01A1ng t\xE1c MXH" }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("th", { className: "gaip-sl-num", children: "H\u1EA1ng b\xE1o (Tier 1/2/3)" })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("tbody", { children: report.byDate.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("tr", { children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { colSpan: 5, className: "gaip-sl-muted", style: { textAlign: "center", padding: 16 }, children: "Ch\u01B0a c\xF3 b\xE0i vi\u1EBFt \u0111\xFAng ch\u1EE7 \u0111\u1EC1 trong kho\u1EA3ng ng\xE0y n\xE0y." }) }) : report.byDate.map((row, idx) => {
          const hasReadCount = typeof row.readCountTotal === "number" && Number.isFinite(row.readCountTotal);
          return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { style: { fontWeight: 600, whiteSpace: "nowrap" }, children: formatVnDate(row.publishedDate) }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { className: "gaip-sl-num", children: formatNumber(row.totalArticles) }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { children: `+${formatNumber(row.positive)} / ${formatNumber(row.neutral)} / -${formatNumber(row.negative)}` }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { className: "gaip-sl-num", children: hasReadCount ? `${formatNumber(row.readCountTotal)} l\u01B0\u1EE3t \u0111\u1ECDc` : `${formatNumber(row.engagementTotal)} t\u01B0\u01A1ng t\xE1c MXH` }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("td", { className: "gaip-sl-num", children: `${formatNumber(row.tier1Count)} / ${formatNumber(row.tier2Count)} / ${formatNumber(row.tier3Count)}` })
          ] }, safeText(row.publishedDate, `r-${idx}`));
        }) })
      ] }) }),
      Array.isArray(report.topClusters) && report.topClusters.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { children: "C\u1EE5m s\u1EF1 ki\u1EC7n n\u1ED5i b\u1EADt trong k\u1EF3" }),
        report.topClusters.map((cluster, idx) => {
          const safeUrl = safeHttpUrl(cluster.url);
          return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-meta-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "gaip-sl-muted", children: `[${formatVnDate(cluster.publishedDate)} \xB7 ${formatNumber(cluster.articleCount)} b\xE0i]` }),
            safeUrl ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("a", { href: safeUrl, target: "_blank", rel: "noopener noreferrer", className: "gaip-sl-link", children: safeText(cluster.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)") }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { children: safeText(cluster.title, "(Kh\xF4ng c\xF3 ti\xEAu \u0111\u1EC1)") }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "gaip-sl-muted", children: `\u2014 ${safeText(cluster.publisher)}` })
          ] }, cluster.clusterId || `cl-${idx}`);
        })
      ] }) : null
    ] }) : null,
    report?.digests && report.digests.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { children: `L\u1ECBch s\u1EED B\xE1o c\xE1o \u0111\xE3 l\u01B0u (${formatNumber(report.digests.length)})` }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "gaip-sl-list", children: report.digests.map((d) => /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "gaip-sl-item", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-topbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { children: formatIsoDatesInText(safeText(d.title)) }),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: `${formatVnDate(d.dateFrom)} \u2192 ${formatVnDate(d.dateTo)} \xB7 ${formatNumber(d.totalArticles)} b\xE0i` })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "gaip-sl-actions-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-sm",
              onClick: () => void copyToClipboard(formatIsoDatesInText(d.markdown)),
              children: "Sao ch\xE9p MD"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-sm",
              onClick: () => downloadTextFile(
                `bao-cao-${d.dateFrom}-${d.dateTo}.md`,
                formatIsoDatesInText(d.markdown),
                "text/markdown;charset=utf-8"
              ),
              children: "T\u1EA3i .md"
            }
          )
        ] })
      ] }) }, d.id)) })
    ] }) : null
  ] });
}

// src/client/tabs/SourcesTab.tsx
var import_react9 = require("react");
var import_jsx_runtime13 = require("react/jsx-runtime");
var ALL_SOURCES = ["rss_news", "apify", "smcc", "socialheat"];
function SourcesTab({
  ctx,
  initialWatchlists,
  initialEnabledSources,
  initialError
}) {
  const [watchlists, setWatchlists] = (0, import_react9.useState)(initialWatchlists ?? []);
  const [enabledSources, setEnabledSources] = (0, import_react9.useState)(
    initialEnabledSources ?? ["rss_news", "apify"]
  );
  const [loading, setLoading] = (0, import_react9.useState)(initialWatchlists === void 0 && !initialError);
  const [error, setError] = (0, import_react9.useState)(initialError ?? null);
  const [loaded, setLoaded] = (0, import_react9.useState)(initialWatchlists !== void 0);
  const [notice, setNotice] = (0, import_react9.useState)(null);
  const [busy, setBusy] = (0, import_react9.useState)(null);
  const [wlName, setWlName] = (0, import_react9.useState)("");
  const [wlKeywords, setWlKeywords] = (0, import_react9.useState)("");
  const [wlExcludes, setWlExcludes] = (0, import_react9.useState)("");
  const [editingId, setEditingId] = (0, import_react9.useState)(null);
  const loadWatchlists = (0, import_react9.useCallback)(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWatchlists(signal);
      setWatchlists(res.watchlists);
      setLoaded(true);
      if (Array.isArray(res.enabledSources) && res.enabledSources.length > 0) {
        setEnabledSources(res.enabledSources);
      }
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 t\u1EA3i danh s\xE1ch Watchlist & Ngu\u1ED3n tin.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  (0, import_react9.useEffect)(() => {
    if (initialWatchlists !== void 0 || initialError !== void 0) return void 0;
    const ac = new AbortController();
    void loadWatchlists(ac.signal);
    return () => ac.abort();
  }, [initialWatchlists, initialError, loadWatchlists]);
  const resetForm = () => {
    setEditingId(null);
    setWlName("");
    setWlKeywords("");
    setWlExcludes("");
  };
  const handleSaveWatchlist = async () => {
    const keywords = wlKeywords.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    const excludeKeywords = wlExcludes.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    if (!wlName.trim() || keywords.length === 0) {
      setNotice({ tone: "error", text: "Vui l\xF2ng nh\u1EADp t\xEAn Watchlist v\xE0 \xEDt nh\u1EA5t 1 t\u1EEB kh\xF3a." });
      return;
    }
    setBusy("save-wl");
    setNotice(null);
    try {
      const existing = editingId ? watchlists.find((w) => w.id === editingId) : void 0;
      const record = {
        id: existing?.id ?? `wl-${Date.now()}`,
        name: wlName.trim(),
        keywords,
        excludeKeywords,
        sources: existing?.sources ?? enabledSources,
        enabled: existing?.enabled ?? true,
        crisisNegativeRatio: existing?.crisisNegativeRatio ?? 0.35,
        crisisSpikeMultiplier: existing?.crisisSpikeMultiplier ?? 2
      };
      const res = await mutateWatchlist({ action: "upsert", watchlist: record });
      setWatchlists(res.watchlists);
      resetForm();
      setNotice({ tone: "ok", text: `\u0110\xE3 l\u01B0u Watchlist "${record.name}".` });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "L\u01B0u Watchlist th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleToggleWatchlist = async (wl) => {
    setBusy(`toggle-${wl.id}`);
    setNotice(null);
    try {
      const res = await mutateWatchlist({
        action: "upsert",
        watchlist: { ...wl, enabled: !wl.enabled }
      });
      setWatchlists(res.watchlists);
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "C\u1EADp nh\u1EADt tr\u1EA1ng th\xE1i Watchlist th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleDeleteWatchlist = async (id) => {
    setBusy(`delete-${id}`);
    setNotice(null);
    try {
      const res = await mutateWatchlist({ action: "delete", id });
      setWatchlists(res.watchlists);
      setNotice({ tone: "ok", text: "\u0110\xE3 x\xF3a Watchlist." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "X\xF3a Watchlist th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleToggleSource = async (src) => {
    const next = enabledSources.includes(src) ? enabledSources.filter((s) => s !== src) : [...enabledSources, src];
    setEnabledSources(next);
    setBusy(`src-${src}`);
    setNotice(null);
    try {
      const res = await mutateWatchlist({ action: "toggle_source", enabledSources: next });
      if (res.enabledSources) setEnabledSources(res.enabledSources);
      setNotice({ tone: "ok", text: "\u0110\xE3 c\u1EADp nh\u1EADt c\u1EA5u h\xECnh ngu\u1ED3n thu th\u1EADp." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Kh\xF4ng th\u1EC3 l\u01B0u thay \u0111\u1ED5i ngu\u1ED3n thu th\u1EADp."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleExportBackup = async () => {
    setBusy("export-backup");
    setNotice(null);
    try {
      const bundle = await exportBackup();
      const filename = `social-listening-backup-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
      downloadTextFile(filename, JSON.stringify(bundle, null, 2), "application/json;charset=utf-8");
      setNotice({
        tone: "ok",
        text: `\u0110\xE3 xu\u1EA5t b\u1EA3n sao l\u01B0u JSON (${formatNumber(bundle.mentions.length)} b\xE0i, ${formatNumber(bundle.cases.length)} h\u1ED3 s\u01A1 s\u1EF1 v\u1EE5, ${formatNumber(bundle.watchlists.length)} watchlist).`
      });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Xu\u1EA5t b\u1EA3n sao l\u01B0u JSON th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const handleImportFile = async (file) => {
    if (!file) return;
    setBusy("import-backup");
    setNotice(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const res = await importBackup(parsed);
      setNotice({
        tone: "ok",
        text: res.message ?? "\u0110\xE3 kh\xF4i ph\u1EE5c b\u1EA3n sao l\u01B0u JSON th\xE0nh c\xF4ng."
      });
      await loadWatchlists();
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "T\u1EC7p JSON sao l\u01B0u kh\xF4ng h\u1EE3p l\u1EC7 ho\u1EB7c kh\xF4i ph\u1EE5c th\u1EA5t b\u1EA1i."
      });
    } finally {
      setBusy(null);
    }
  };
  const awaiting = loading || !loaded && !error;
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-view", style: { display: "flex", flexDirection: "column", gap: "14px" }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Reveal, { open: notice !== null, children: notice ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-notice", "data-tone": notice.tone, children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: notice.text }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: () => setNotice(null), children: "\u0110\xF3ng" })
    ] }, notice.text) : null }),
    error ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-notice", "data-tone": "error", role: "alert", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: error }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "gaip-sl-btn gaip-sl-btn-sm", onClick: () => void loadWatchlists(), children: "Th\u1EED l\u1EA1i" })
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: "Qu\u1EA3n l\xFD B\u1ED9 t\u1EEB kh\xF3a theo d\xF5i (Watchlists)" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-form", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-form-row1", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "input",
            {
              type: "text",
              className: "gaip-sl-input",
              placeholder: "T\xEAn Watchlist (VD: Ph\xFA Qu\u1ED1c & APEC)",
              value: wlName,
              onChange: (e) => setWlName(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "input",
            {
              type: "text",
              className: "gaip-sl-input",
              placeholder: "T\u1EEB kh\xF3a lo\u1EA1i tr\u1EEB (t\xF9y ch\u1ECDn)",
              value: wlExcludes,
              onChange: (e) => setWlExcludes(e.target.value)
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-form-row2", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "input",
            {
              type: "text",
              className: "gaip-sl-input",
              placeholder: "T\u1EEB kh\xF3a theo d\xF5i (ph\xE2n c\xE1ch d\u1EA5u ph\u1EA9y)",
              value: wlKeywords,
              onChange: (e) => setWlKeywords(e.target.value)
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-primary",
              disabled: busy !== null,
              onClick: () => void handleSaveWatchlist(),
              children: [
                busy === "save-wl" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SpinnerIcon, {}) : null,
                editingId ? "C\u1EADp nh\u1EADt Watchlist" : "+ Th\xEAm Watchlist"
              ]
            }
          ),
          editingId ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "gaip-sl-btn", onClick: resetForm, children: "H\u1EE7y s\u1EEDa" }) : null
        ] })
      ] }),
      awaiting && watchlists.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(WatchlistSkeleton, {}) : watchlists.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-empty", children: "Ch\u01B0a c\xF3 Watchlist n\xE0o \u0111\u01B0\u1EE3c c\u1EA5u h\xECnh." }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-list", children: watchlists.map((wl) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-item", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-info", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: safeText(wl.name) }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: `T\u1EEB kh\xF3a: ${wl.keywords.join(", ")}` }),
          wl.excludeKeywords.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-muted", style: { fontSize: 11.5 }, children: `Lo\u1EA1i tr\u1EEB: ${wl.excludeKeywords.join(", ")}` }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-wl-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "button",
            {
              type: "button",
              className: `gaip-sl-btn gaip-sl-btn-sm${wl.enabled ? " gaip-sl-btn-active" : ""}`,
              disabled: busy !== null,
              onClick: () => void handleToggleWatchlist(wl),
              children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ChangeBadge, { value: wl.enabled, children: wl.enabled ? "\u0110ang b\u1EADt" : "\u0110ang t\u1EAFt" })
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-sm",
              onClick: () => {
                setEditingId(wl.id);
                setWlName(wl.name);
                setWlKeywords(wl.keywords.join(", "));
                setWlExcludes(wl.excludeKeywords.join(", "));
              },
              children: "S\u1EEDa"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "button",
            {
              type: "button",
              className: "gaip-sl-btn gaip-sl-btn-danger gaip-sl-btn-sm",
              disabled: busy !== null,
              onClick: () => void handleDeleteWatchlist(wl.id),
              children: "X\xF3a"
            }
          )
        ] })
      ] }) }, wl.id)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: "Ngu\u1ED3n thu th\u1EADp d\u1EEF li\u1EC7u" }),
      awaiting && !loaded ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SourceGridSkeleton, {}) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }, children: ALL_SOURCES.map((src) => {
        const active = enabledSources.includes(src);
        return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
          "label",
          {
            className: "gaip-sl-item",
            style: {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              cursor: "pointer"
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: SOURCE_LABEL[src] }),
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                "input",
                {
                  type: "checkbox",
                  checked: active,
                  disabled: busy !== null,
                  onChange: () => void handleToggleSource(src)
                }
              )
            ]
          },
          src
        );
      }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "gaip-sl-card", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ConfigEditorView, { ctx, compact: true }) }),
    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: "Sao l\u01B0u & Kh\xF4i ph\u1EE5c d\u1EEF li\u1EC7u (JSON)" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "gaip-sl-muted", style: { fontSize: 12 }, children: "Xu\u1EA5t to\xE0n b\u1ED9 Watchlist, H\u1ED3 s\u01A1 s\u1EF1 v\u1EE5, nh\xE3n ki\u1EC3m duy\u1EC7t, b\xE0i vi\u1EBFt v\xE0 B\xE1o c\xE1o \u0111\xE3 l\u01B0u ra t\u1EC7p JSON \u0111\u1EC3 di chuy\u1EC3n gi\u1EEFa Cloud Run v\xE0 m\xE1y c\u1EE5c b\u1ED9." }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "gaip-sl-actions-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
          "button",
          {
            type: "button",
            className: "gaip-sl-btn gaip-sl-btn-primary gaip-sl-btn-sm",
            disabled: busy !== null,
            onClick: () => void handleExportBackup(),
            children: [
              busy === "export-backup" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SpinnerIcon, {}) : null,
              busy === "export-backup" ? "\u0110ang xu\u1EA5t..." : "Xu\u1EA5t b\u1EA3n sao l\u01B0u JSON"
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("label", { className: "gaip-sl-btn gaip-sl-btn-sm", style: { cursor: "pointer" }, children: [
          busy === "import-backup" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SpinnerIcon, {}) : null,
          busy === "import-backup" ? "\u0110ang nh\u1EADp..." : "Nh\u1EADp b\u1EA3n sao l\u01B0u JSON",
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "input",
            {
              type: "file",
              accept: "application/json,.json",
              style: { display: "none" },
              disabled: busy !== null,
              onChange: (e) => {
                const file = e.target.files?.[0] ?? null;
                void handleImportFile(file);
                e.target.value = "";
              }
            }
          )
        ] })
      ] })
    ] })
  ] });
}

// src/client/index.tsx
var import_jsx_runtime14 = require("react/jsx-runtime");
var inject = ["slots", "remote", "remote.credentials"];
function RadarNavIcon({
  size = 18,
  active = false
}) {
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: active ? 2.1 : 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("circle", { cx: "12", cy: "12", r: "9", strokeOpacity: active ? 0.95 : 0.72 }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("circle", { cx: "12", cy: "12", r: "5", strokeOpacity: 0.65 }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("circle", { cx: "12", cy: "12", r: "1.6", fill: "currentColor", stroke: "none" }),
        /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("path", { d: "M12 12L18.4 5.6" })
      ]
    }
  );
}
function OpenCasesBadge({ initialCount }) {
  const [count, setCount] = (0, import_react10.useState)(initialCount ?? 0);
  (0, import_react10.useEffect)(() => {
    if (initialCount !== void 0) return void 0;
    const unsubscribe = subscribeOpenCasesCount(setCount);
    const ac = new AbortController();
    const load = async () => {
      try {
        const list = await fetchCases(ac.signal);
        const openHigh = list.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
        setCount(openHigh);
      } catch (_err) {
      }
    };
    void load();
    const timer = typeof setInterval === "function" ? setInterval(() => {
      void load();
    }, 6e4) : void 0;
    return () => {
      unsubscribe();
      ac.abort();
      if (timer !== void 0) clearInterval(timer);
    };
  }, [initialCount]);
  if (count <= 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
    "span",
    {
      className: "gaip-sl-sidebar-badge gaip-crisis-beacon",
      title: `${count} s\u1EF1 v\u1EE5 c\u1EA5p cao \u0111ang m\u1EDF`,
      "aria-label": `${count} s\u1EF1 v\u1EE5 c\u1EA5p cao \u0111ang m\u1EDF`,
      children: count > 99 ? "99+" : count
    }
  );
}
function SocialListeningDashboard({
  ctx,
  initialTab = "overview"
}) {
  const [activeTab, setActiveTab] = (0, import_react10.useState)(initialTab);
  const [actionTarget, setActionTarget] = (0, import_react10.useState)(null);
  const [openCasesCount, setOpenCasesCount] = (0, import_react10.useState)(0);
  const [direction, setDirection] = (0, import_react10.useState)("forward");
  const handleOpenCasesChange = (0, import_react10.useCallback)((count) => {
    setOpenCasesCount(count);
    notifyOpenCasesCount(count);
  }, []);
  const handleNavigateAction = (0, import_react10.useCallback)((target) => {
    setActionTarget(target);
    setDirection("forward");
    setActiveTab("actions");
  }, []);
  const tabs = [
    { id: "overview", label: "T\u1ED5ng quan & Lu\u1ED3ng tin" },
    {
      id: "actions",
      label: "X\u1EED l\xFD S\u1EF1 v\u1EE5 & T\u01B0\u01A1ng t\xE1c MXH",
      badge: openCasesCount > 0 ? openCasesCount : void 0
    },
    { id: "report", label: "B\xE1o c\xE1o L\xE3nh \u0111\u1EA1o & Qu\xFD" },
    { id: "sources", label: "T\u1EEB kh\xF3a, Ngu\u1ED3n & Kh\xF3a API" }
  ];
  const selectTab = (next) => {
    setDirection(
      slideDirection(
        tabs.findIndex((t) => t.id === activeTab),
        tabs.findIndex((t) => t.id === next)
      )
    );
    setActiveTab(next);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "gaip-sl-root", "data-gaip-sl-dashboard": "root", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "gaip-sl-container", children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "gaip-sl-topbar", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "gaip-sl-title-group", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("h1", { className: "gaip-sl-title", children: "Trung t\xE2m L\u1EAFng nghe M\u1EA1ng x\xE3 h\u1ED9i & B\xE1o ch\xED" }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "gaip-sl-subtitle", children: "Theo d\xF5i d\u01B0 lu\u1EADn Ph\xFA Qu\u1ED1c & APEC theo th\u1EDDi gian th\u1EF1c \xB7 X\u1EED l\xFD kh\u1EE7ng ho\u1EA3ng, Social Care & C\u01A1 h\u1ED9i PR tr\xEAn GenAI Platform" })
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
      "div",
      {
        className: "gaip-sl-tabs",
        role: "tablist",
        "aria-label": "\u0110i\u1EC1u h\u01B0\u1EDBng Trung t\xE2m L\u1EAFng nghe MXH",
        children: [
          tabs.map((tab) => /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
            "button",
            {
              type: "button",
              role: "tab",
              className: "gaip-sl-tab",
              "aria-selected": activeTab === tab.id,
              "data-active": activeTab === tab.id,
              onClick: () => selectTab(tab.id),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { children: tab.label }),
                tab.badge ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(ChangeBadge, { value: tab.badge, children: /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "gaip-sl-sidebar-badge gaip-crisis-beacon", children: tab.badge }) }) : null
              ]
            },
            tab.id
          )),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(SlideIndicator, { variant: "line" })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "gaip-tab-panel", "data-dir": direction, children: [
      activeTab === "overview" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
        OverviewTab,
        {
          ctx,
          onNavigateAction: handleNavigateAction,
          onOpenCasesChange: handleOpenCasesChange
        }
      ) : null,
      activeTab === "actions" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
        ActionsTab,
        {
          ctx,
          navigationTarget: actionTarget,
          onOpenCasesChange: handleOpenCasesChange
        }
      ) : null,
      activeTab === "report" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(ReportTab, { ctx }) : null,
      activeTab === "sources" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(SourcesTab, { ctx }) : null
    ] }, activeTab)
  ] }) });
}
function apply(ctx) {
  if (typeof ctx.effect === "function") {
    ctx.effect(() => mountDashboardStyles(), "social-listening: dashboard styles");
  } else {
    mountDashboardStyles();
  }
  const DashboardPage = () => import_react10.default.createElement(SocialListeningDashboard, { ctx });
  const ConfigPage = createConfigComponent(ctx);
  const ToastOverlay = () => import_react10.default.createElement(CrisisAlertToast, { ctx });
  ctx.slots.inject(
    "main",
    () => ctx.slots.register(
      {
        name: "main",
        key: PANEL_ID
      },
      DashboardPage
    )
  );
  ctx.slots.inject(
    "sidebar.panellist",
    () => ctx.slots.register(
      {
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 26,
        label: () => isEnglishLocale(ctx) ? "Social Listening" : "L\u1EAFng nghe MXH"
      },
      RadarNavIcon
    )
  );
  ctx.slots.inject(
    "sidebar.panellist.trailing",
    () => ctx.slots.register(
      {
        name: "sidebar.panellist.trailing",
        id: PANEL_ID
      },
      OpenCasesBadge
    )
  );
  ctx.slots.inject(
    "shell.overlay",
    () => ctx.slots.register(
      {
        name: "shell.overlay",
        id: "social-listening.crisis-toast"
      },
      ToastOverlay
    )
  );
  ctx.slots.inject(
    "plugins.bundle.config",
    () => ctx.slots.register(
      {
        name: "plugins.bundle.config",
        key: PKG_NAME
      },
      ConfigPage
    )
  );
  ctx.slots.inject("tool.call.toolview", function* () {
    yield ctx.slots.register(
      {
        name: "tool.call.toolview",
        key: "listening_query_mentions"
      },
      QueryMentionsCard
    );
    yield ctx.slots.register(
      {
        name: "tool.call.toolview",
        key: "listening_daily_press_report"
      },
      DailyPressReportCard
    );
  });
}
return module.exports;}});
