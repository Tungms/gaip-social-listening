import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token'
export const METADATA_PROJECT_URL =
  'http://metadata.google.internal/computeMetadata/v1/project/project-id'

const DEFAULT_METADATA_TIMEOUT_MS = 2500
const DEFAULT_PROJECT_TIMEOUT_MS = 1500
const DEFAULT_GCLOUD_TIMEOUT_MS = 2500
const TOKEN_EXPIRY_BUFFER_MS = 60_000
const GCLOUD_TOKEN_CACHE_TTL_MS = 5 * 60_000

export type GcloudTokenRunner = (
  args: readonly string[],
  timeoutMs: number,
) => Promise<string | null>

export interface AccessTokenProviderOptions {
  /** Explicit access token override (highest priority, useful for testing). */
  staticToken?: string
  /** Optional env map override (defaults to process.env). */
  env?: Readonly<Record<string, string | undefined>>
  /** Custom fetch implementation for metadata server calls. */
  fetchImpl?: typeof fetch
  /** Metadata server token endpoint URL override. */
  metadataTokenUrl?: string
  /** Timeout for metadata server token fetch in ms (default: 2500). */
  metadataTimeoutMs?: number
  /** Whether to try `gcloud` CLI fallback when metadata server is unavailable (default: true). */
  allowGcloudFallback?: boolean
  /** Timeout for gcloud CLI commands in ms (default: 2500). */
  gcloudTimeoutMs?: number
  /** Custom gcloud runner for testing. */
  execGcloud?: GcloudTokenRunner
  /** Clock provider for deterministic cache expiry testing. */
  now?: () => number
}

export interface ResolveGcpProjectOptions {
  env?: Readonly<Record<string, string | undefined>>
  fetchImpl?: typeof fetch
  metadataProjectUrl?: string
  metadataTimeoutMs?: number
  allowMetadataLookup?: boolean
}

interface CachedToken {
  token: string
  expiresAtMs: number
}

async function defaultGcloudRunner(
  args: readonly string[],
  timeoutMs: number,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('gcloud', [...args], {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 64 * 1024,
    })
    const trimmed = stdout.trim()
    return trimmed.length > 0 ? trimmed : null
  } catch {
    return null
  }
}

/**
 * Zero-dependency GCP OAuth2 access token provider.
 *
 * Resolution order:
 * 1. Explicit `staticToken` option or `GCP_ACCESS_TOKEN` env var.
 * 2. Cloud Run / GCE Metadata Server (`Metadata-Flavor: Google`, cached with 60s expiry buffer).
 * 3. Local `gcloud` CLI ADC / user token fallback.
 * 4. Returns `null` cleanly when offline or unauthenticated without throwing.
 */
export class AccessTokenProvider {
  private readonly staticToken?: string
  private readonly env: Readonly<Record<string, string | undefined>>
  private readonly fetchImpl: typeof fetch
  private readonly metadataTokenUrl: string
  private readonly metadataTimeoutMs: number
  private readonly allowGcloudFallback: boolean
  private readonly gcloudTimeoutMs: number
  private readonly execGcloud: GcloudTokenRunner
  private readonly now: () => number

  private cached: CachedToken | null = null
  private inflight: Promise<string | null> | null = null

  constructor(options: AccessTokenProviderOptions = {}) {
    this.staticToken = options.staticToken
    this.env = options.env ?? process.env
    this.fetchImpl = options.fetchImpl ?? fetch
    this.metadataTokenUrl = options.metadataTokenUrl ?? METADATA_TOKEN_URL
    this.metadataTimeoutMs = options.metadataTimeoutMs ?? DEFAULT_METADATA_TIMEOUT_MS
    this.allowGcloudFallback = options.allowGcloudFallback ?? true
    this.gcloudTimeoutMs = options.gcloudTimeoutMs ?? DEFAULT_GCLOUD_TIMEOUT_MS
    this.execGcloud = options.execGcloud ?? defaultGcloudRunner
    this.now = options.now ?? (() => Date.now())
  }

  /** Clears any cached token so the next call re-fetches credentials. */
  invalidate(): void {
    this.cached = null
  }

  /** Returns a valid GCP OAuth2 Bearer token, or `null` if unavailable. */
  async getAccessToken(): Promise<string | null> {
    const direct = (this.staticToken ?? this.env.GCP_ACCESS_TOKEN)?.trim()
    if (direct) {
      return direct
    }

    const currentMs = this.now()
    if (this.cached && currentMs < this.cached.expiresAtMs) {
      return this.cached.token
    }

    if (this.inflight) {
      return this.inflight
    }

    const pending = this.resolveFreshToken().finally(() => {
      if (this.inflight === pending) {
        this.inflight = null
      }
    })
    this.inflight = pending
    return pending
  }

  private async resolveFreshToken(): Promise<string | null> {
    const fromMetadata = await this.fetchMetadataToken()
    if (fromMetadata) {
      this.cached = fromMetadata
      return fromMetadata.token
    }

    if (this.allowGcloudFallback) {
      const fromGcloud = await this.fetchGcloudToken()
      if (fromGcloud) {
        this.cached = fromGcloud
        return fromGcloud.token
      }
    }

    return null
  }

  private async fetchMetadataToken(): Promise<CachedToken | null> {
    try {
      const res = await this.fetchImpl(this.metadataTokenUrl, {
        method: 'GET',
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(this.metadataTimeoutMs),
      })
      if (!res.ok) return null
      const payload = (await res.json()) as {
        access_token?: unknown
        expires_in?: unknown
      }
      if (typeof payload.access_token !== 'string' || payload.access_token.trim().length === 0) {
        return null
      }
      const expiresInSec =
        typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0
          ? payload.expires_in
          : 300
      const ttlMs = Math.max(0, expiresInSec * 1000 - TOKEN_EXPIRY_BUFFER_MS)
      return {
        token: payload.access_token.trim(),
        expiresAtMs: this.now() + ttlMs,
      }
    } catch {
      return null
    }
  }

  private async fetchGcloudToken(): Promise<CachedToken | null> {
    const adcToken = await this.execGcloud(
      ['auth', 'application-default', 'print-access-token'],
      this.gcloudTimeoutMs,
    )
    if (adcToken) {
      return {
        token: adcToken,
        expiresAtMs: this.now() + GCLOUD_TOKEN_CACHE_TTL_MS,
      }
    }

    const userToken = await this.execGcloud(
      ['auth', 'print-access-token'],
      this.gcloudTimeoutMs,
    )
    if (userToken) {
      return {
        token: userToken,
        expiresAtMs: this.now() + GCLOUD_TOKEN_CACHE_TTL_MS,
      }
    }

    return null
  }
}

/**
 * Resolves the active GCP project ID from explicit config, environment variables
 * (`GOOGLE_CLOUD_PROJECT` / `GCLOUD_PROJECT`), or the GCE/Cloud Run Metadata Server.
 * Returns `null` cleanly if none are available.
 */
export async function resolveGcpProjectId(
  configProjectId?: string,
  options: ResolveGcpProjectOptions = {},
): Promise<string | null> {
  const env = options.env ?? process.env
  const fromConfigOrEnv =
    configProjectId?.trim() ||
    env.GOOGLE_CLOUD_PROJECT?.trim() ||
    env.GCLOUD_PROJECT?.trim()

  if (fromConfigOrEnv) {
    return fromConfigOrEnv
  }

  if (options.allowMetadataLookup === false) {
    return null
  }

  const fetchImpl = options.fetchImpl ?? fetch
  const url = options.metadataProjectUrl ?? METADATA_PROJECT_URL
  const timeoutMs = options.metadataTimeoutMs ?? DEFAULT_PROJECT_TIMEOUT_MS

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    const text = (await res.text()).trim()
    return text.length > 0 ? text : null
  } catch {
    return null
  }
}
