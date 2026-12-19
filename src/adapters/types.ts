import type { MentionSource, RawMentionInput } from '../types.ts'

export interface AdapterFetchRequest {
  keywords: string[]
  excludeKeywords?: string[]
  sinceHours: number
  limit: number
  signal?: AbortSignal
  apifyManual?: boolean
}

export interface AdapterFetchResult {
  source: MentionSource
  items: RawMentionInput[]
  skipped?: boolean
  warning?: string
}

export interface MentionSourceAdapter {
  readonly source: MentionSource
  fetch(req: AdapterFetchRequest): Promise<AdapterFetchResult>
}
