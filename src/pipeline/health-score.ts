import type { CrisisLevel, LabelOverride, Sentiment } from '../types.ts'

/** Brand health is computed over articles published within this many days before now. */
export const HEALTH_WINDOW_DAYS = 7

/** Below this many analyzed articles no score is reported. */
export const HEALTH_MIN_ANALYZED = 20

/**
 * Stored labels of the articles in the health window. Rows are grouped by label;
 * `id` is set only for articles the caller asked to keep apart for manual overrides.
 */
export interface HealthSignalGroup {
  id: string | null
  sentiment: Sentiment | null
  crisisLevel: CrisisLevel
  count: number
}

export interface BrandHealth {
  /** `null` when fewer than `HEALTH_MIN_ANALYZED` articles have a sentiment. */
  score: number | null
  analyzed: number
  total: number
}

/** Ids whose manual override changes a label that the score reads. */
export function healthOverrideIds(overrides: readonly LabelOverride[]): string[] {
  return overrides
    .filter((o) => o.sentiment !== undefined || o.crisisLevel !== undefined)
    .map((o) => o.mentionId)
}

export function computeBrandHealth(
  groups: readonly HealthSignalGroup[],
  overrides: readonly LabelOverride[],
): BrandHealth {
  const overrideById = new Map(overrides.map((o) => [o.mentionId, o]))
  const bySentiment: Record<Sentiment, number> = { positive: 0, neutral: 0, negative: 0 }
  let total = 0
  let highCrisis = 0
  for (const group of groups) {
    const override = group.id === null ? undefined : overrideById.get(group.id)
    const sentiment = override?.sentiment ?? group.sentiment
    total += group.count
    if (sentiment) bySentiment[sentiment] += group.count
    if ((override?.crisisLevel ?? group.crisisLevel) >= 2) highCrisis += group.count
  }
  const { positive, neutral, negative } = bySentiment
  const analyzed = positive + neutral + negative
  if (analyzed < HEALTH_MIN_ANALYZED) return { score: null, analyzed, total }
  const base = (positive * 100 + neutral * 65 + negative * 10) / analyzed
  const crisisPenalty = Math.min(35, highCrisis * 8)
  return { score: Math.max(0, Math.min(100, Math.round(base - crisisPenalty))), analyzed, total }
}
