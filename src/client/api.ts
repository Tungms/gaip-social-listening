import type {
  AiActionRequest,
  AiActionResponse,
  AlertHistoryRecord,
  ApiResponse,
  BackupBundle,
  CaseDetailResponse,
  ChannelType,
  ChecklistActionKind,
  IncidentCase,
  LabelOverride,
  MentionRecord,
  MentionSource,
  OverviewQuery,
  OverviewResponse,
  PublisherTier,
  SpreadRadarResult,
  WatchlistRecord,
} from '../types.ts'
import type {
  AlertsApiData,
  BackupImportResult,
  CasesApiData,
  FetchApiData,
  ReportApiData,
  WatchlistsApiData,
} from './types.ts'

const API_BASE = 'api/social-listening'

export class ClientApiError extends Error {
  readonly code: string
  readonly status?: number

  constructor(message: string, code = 'API_ERROR', status?: number) {
    super(message)
    this.name = 'ClientApiError'
    this.code = code
    this.status = status
  }
}

export function unwrapApiResponse<T>(payload: unknown, httpStatus?: number): T {
  if (payload && typeof payload === 'object' && 'ok' in payload) {
    const typed = payload as ApiResponse<T>
    if (typed.ok === true) {
      return typed.data
    }
    const msg =
      typed.error && typeof typed.error.message === 'string' && typed.error.message.trim()
        ? typed.error.message.trim()
        : 'Yêu cầu tới máy chủ GenAI Platform không thành công.'
    const code = typed.error && typeof typed.error.code === 'string' ? typed.error.code : 'API_ERROR'
    throw new ClientApiError(msg, code, httpStatus)
  }
  if (httpStatus && httpStatus >= 400) {
    throw new ClientApiError(`Máy chủ phản hồi lỗi HTTP ${httpStatus}.`, 'HTTP_ERROR', httpStatus)
  }
  return payload as T
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '' || v === 'all') continue
    sp.set(k, String(v))
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

async function requestJson<T>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST'
    body?: unknown
    signal?: AbortSignal
    keepalive?: boolean
  } = {},
): Promise<T> {
  const url = `${API_BASE}/${endpoint}`
  const method = options.method ?? 'GET'
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
      signal: options.signal,
      ...(options.keepalive ? { keepalive: true } : {}),
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ClientApiError('Yêu cầu đã bị hủy.', 'ABORTED')
    }
    const detail = err instanceof Error && err.message ? err.message : String(err)
    throw new ClientApiError(`Không thể kết nối tới dịch vụ Lắng nghe MXH (${detail}).`, 'NETWORK_ERROR')
  }

  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch (_err) {
    if (!res.ok) {
      throw new ClientApiError(`Máy chủ phản hồi lỗi HTTP ${res.status}.`, 'HTTP_ERROR', res.status)
    }
    throw new ClientApiError('Phản hồi từ máy chủ không đúng định dạng JSON.', 'INVALID_JSON', res.status)
  }

  return unwrapApiResponse<T>(parsed, res.status)
}

export async function fetchOverview(
  query: OverviewQuery = {},
  signal?: AbortSignal,
): Promise<OverviewResponse> {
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
    limit: query.limit,
  })
  return requestJson<OverviewResponse>(`overview${qs}`, { method: 'GET', signal })
}

export async function triggerFetchMentions(
  payload: { sources?: MentionSource[]; runTriage?: boolean } = {},
  signal?: AbortSignal,
): Promise<FetchApiData> {
  return requestJson<FetchApiData>('fetch', { method: 'POST', body: payload, signal })
}

export async function saveLabelOverride(
  payload: Partial<LabelOverride> & { mentionId: string },
  signal?: AbortSignal,
): Promise<LabelOverride> {
  const data = await requestJson<{ override?: LabelOverride } | LabelOverride>('override', {
    method: 'POST',
    body: { ...payload, userOverridden: payload.userOverridden ?? true },
    signal,
  })
  if (data && typeof data === 'object' && 'override' in data && data.override) {
    return data.override
  }
  return data as LabelOverride
}

export async function deleteMentions(
  mentionIds: readonly string[],
  signal?: AbortSignal,
): Promise<{ deletedCount: number; mentionIds: string[] }> {
  return requestJson<{ deletedCount: number; mentionIds: string[] }>('override', {
    method: 'POST',
    body: { action: 'delete_mentions', mentionIds: [...mentionIds] },
    signal,
  })
}

export async function fetchCases(signal?: AbortSignal): Promise<IncidentCase[]> {
  const data = await requestJson<CasesApiData | IncidentCase[]>('cases', { method: 'GET', signal })
  if (Array.isArray(data)) return data
  return Array.isArray(data?.cases) ? data.cases : []
}

export async function mutateCase(
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<CasesApiData> {
  const data = await requestJson<CasesApiData | IncidentCase>('cases', {
    method: 'POST',
    body: payload,
    signal,
  })
  if (data && typeof data === 'object' && 'id' in data && !('cases' in data) && !('case' in data)) {
    return { cases: [], case: data as IncidentCase }
  }
  return data as CasesApiData
}

export async function updateCase(
  caseId: string,
  patch: Partial<IncidentCase>,
  options?: { signal?: AbortSignal; keepalive?: boolean },
): Promise<CasesApiData> {
  const data = await requestJson<CasesApiData | IncidentCase>('cases', {
    method: 'POST',
    body: { action: 'update', id: caseId, ...patch },
    signal: options?.signal,
    keepalive: options?.keepalive,
  })
  if (data && typeof data === 'object' && 'id' in data && !('cases' in data) && !('case' in data)) {
    return { case: data as IncidentCase }
  }
  return data as CasesApiData
}

export async function deleteCase(
  caseId: string,
  signal?: AbortSignal,
): Promise<{ deleted: boolean; id: string; cases?: IncidentCase[] }> {
  const data = await requestJson<CasesApiData>('cases', {
    method: 'POST',
    body: { action: 'delete', caseId, id: caseId },
    signal,
  })
  return {
    deleted: Boolean(data?.deleted),
    id: data?.id ?? caseId,
    ...(Array.isArray(data?.cases) ? { cases: data.cases } : {}),
  }
}

export async function runAiAction(
  payload: AiActionRequest,
  signal?: AbortSignal,
): Promise<AiActionResponse> {
  return requestJson<AiActionResponse>('ai-action', { method: 'POST', body: payload, signal })
}

export async function runChecklistAction(
  payload: {
    caseId: string
    checklistItemId: string
    kind: ChecklistActionKind
  },
  signal?: AbortSignal,
): Promise<AiActionResponse> {
  return requestJson<AiActionResponse>('ai-action', {
    method: 'POST',
    body: {
      action: 'checklist_action',
      caseId: payload.caseId,
      checklistItemId: payload.checklistItemId,
      kind: payload.kind,
    },
    signal,
  })
}

export async function runSpreadRadar(
  caseId: string,
  signal?: AbortSignal,
): Promise<{
  radar: SpreadRadarResult
  discoveredMentions: MentionRecord[]
  case?: IncidentCase
}> {
  const data = await requestJson<CasesApiData>('cases', {
    method: 'POST',
    body: { action: 'spread_radar', caseId, id: caseId },
    signal,
  })
  if (!data?.radar) {
    throw new ClientApiError('Máy chủ không trả về kết quả Radar độ lan truyền.', 'INVALID_RESPONSE')
  }
  return {
    radar: data.radar,
    discoveredMentions: Array.isArray(data.discoveredMentions) ? data.discoveredMentions : [],
    ...(data.case ? { case: data.case } : {}),
  }
}

export interface AttachMentionPayload {
  id?: string
  url: string
  title: string
  source?: MentionSource
  channelType?: ChannelType
  channel?: ChannelType
  publisher?: string
  sourceName?: string
  publisherTier?: PublisherTier
  tier?: PublisherTier
  content?: string
  snippet?: string
  publishedAt?: string
  publishedDate?: string
}

export async function attachMentionsToCase(
  caseId: string,
  mentions: readonly AttachMentionPayload[],
  mentionIds?: readonly string[],
  signal?: AbortSignal,
): Promise<{ case?: IncidentCase; attachedCount: number }> {
  const data = await requestJson<CasesApiData>('cases', {
    method: 'POST',
    body: {
      action: 'attach_mentions',
      caseId,
      id: caseId,
      mentions,
      ...(mentionIds && mentionIds.length > 0 ? { mentionIds } : {}),
    },
    signal,
  })
  return {
    ...(data?.case ? { case: data.case } : {}),
    attachedCount: typeof data?.attachedCount === 'number' ? data.attachedCount : 0,
  }
}

export async function fetchReport(
  params: { dateFrom: string; dateTo: string; channelType?: 'press' | 'social' | 'all' },
  signal?: AbortSignal,
): Promise<ReportApiData> {
  const qs = buildQueryString({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    channelType: params.channelType,
  })
  return requestJson<ReportApiData>(`report${qs}`, { method: 'GET', signal })
}

export async function generateAndSaveReport(
  payload: {
    dateFrom: string
    dateTo: string
    channelType?: 'press' | 'social' | 'all'
    title?: string
    saveDigest?: boolean
  },
  signal?: AbortSignal,
): Promise<ReportApiData> {
  return requestJson<ReportApiData>('report', { method: 'POST', body: payload, signal })
}

export async function fetchWatchlists(signal?: AbortSignal): Promise<WatchlistsApiData> {
  const data = await requestJson<WatchlistsApiData | WatchlistRecord[]>('watchlists', {
    method: 'GET',
    signal,
  })
  if (Array.isArray(data)) {
    return { watchlists: data }
  }
  return {
    watchlists: Array.isArray(data?.watchlists) ? data.watchlists : [],
    enabledSources: data?.enabledSources,
  }
}

export async function mutateWatchlist(
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<WatchlistsApiData> {
  return requestJson<WatchlistsApiData>('watchlists', { method: 'POST', body: payload, signal })
}

export async function fetchAlerts(signal?: AbortSignal): Promise<AlertHistoryRecord[]> {
  const data = await requestJson<AlertsApiData | AlertHistoryRecord[]>('alert', {
    method: 'GET',
    signal,
  })
  if (Array.isArray(data)) return data
  return Array.isArray(data?.alerts) ? data.alerts : []
}

export async function postAlertAction(
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<AlertsApiData> {
  return requestJson<AlertsApiData>('alert', { method: 'POST', body: payload, signal })
}

export async function exportBackup(signal?: AbortSignal): Promise<BackupBundle> {
  return requestJson<BackupBundle>('backup', { method: 'GET', signal })
}

export async function importBackup(
  bundle: BackupBundle,
  signal?: AbortSignal,
): Promise<BackupImportResult> {
  return requestJson<BackupImportResult>('backup', { method: 'POST', body: bundle, signal })
}

/** Case with its articles; cases stored before v0.5 come back with a derived flow. */
export async function fetchCaseDetail(caseId: string, signal?: AbortSignal): Promise<CaseDetailResponse> {
  return requestJson<CaseDetailResponse>(`cases?caseId=${encodeURIComponent(caseId)}`, { method: 'GET', signal })
}

/** Runs one step of the case handling flow; `flow` is the operation, e.g. `{ op: 'confirm_issue' }`. */
export async function runCaseFlow(
  caseId: string,
  flow: { op: string } & Record<string, unknown>,
  signal?: AbortSignal,
): Promise<CaseDetailResponse> {
  return requestJson<CaseDetailResponse>('cases', {
    method: 'POST',
    body: { action: 'flow', caseId, flow },
    signal,
  })
}
