import type { CrisisLevel } from '../types.ts'

export interface CrisisMathInput {
  totalCount: number
  negativeCount: number
  currentWindowCount: number
  baselineWindowAvg: number
  negativeThreshold: number
  spikeMultiplier: number
  highRiskKeywordHits?: number
}

export interface CrisisMetricsResult {
  negativeRatio: number
  spikeRatio: number
  preliminaryLevel: CrisisLevel
  shouldAlert: boolean
  reasons: string[]
}

function sanitizeNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

/**
 * Deterministic crisis scoring (0 LLM tokens): computes negative ratio, volume spike
 * multiplier against baseline, and preliminary crisis level (0–3).
 */
export function evaluateCrisisMetrics(input: CrisisMathInput): CrisisMetricsResult {
  const totalCount = sanitizeNonNegative(input.totalCount)
  const negativeCount = Math.min(sanitizeNonNegative(input.negativeCount), totalCount)
  const currentWindowCount = sanitizeNonNegative(input.currentWindowCount)
  const baselineWindowAvg = sanitizeNonNegative(input.baselineWindowAvg)
  const negativeThreshold = Number.isFinite(input.negativeThreshold)
    ? Math.min(1, Math.max(0, input.negativeThreshold))
    : 0.35
  const spikeMultiplier = Number.isFinite(input.spikeMultiplier)
    ? Math.max(0, input.spikeMultiplier)
    : 2.5
  const highRiskHits = sanitizeNonNegative(input.highRiskKeywordHits ?? 0)

  const negativeRatio = totalCount > 0
    ? Number((negativeCount / totalCount).toFixed(4))
    : 0

  const baseline = Math.max(1, baselineWindowAvg)
  const spikeRatio = Number((currentWindowCount / baseline).toFixed(2))

  const reasons: string[] = []
  let level: CrisisLevel = 0

  const negativeBreached = totalCount >= 3 && negativeRatio >= negativeThreshold
  const spikeBreached = currentWindowCount >= 5 && spikeRatio >= spikeMultiplier

  if (negativeBreached) {
    reasons.push(`Tỷ lệ tiêu cực ${(negativeRatio * 100).toFixed(1)}% vượt ngưỡng ${(negativeThreshold * 100).toFixed(0)}%.`)
  }
  if (spikeBreached) {
    reasons.push(`Tốc độ tin tăng ${spikeRatio}x so với trung bình nền (${currentWindowCount} so với ${baseline.toFixed(1)}).`)
  }
  if (highRiskHits > 0) {
    reasons.push(`Phát hiện ${highRiskHits} bài chứa dấu hiệu rủi ro cao.`)
  }

  if ((negativeBreached && spikeBreached) || highRiskHits >= 3) {
    level = 3
  } else if (negativeBreached || spikeBreached || highRiskHits >= 1) {
    level = 2
  } else if (negativeCount > 0 || spikeRatio >= 1.5) {
    level = 1
  }

  return {
    negativeRatio,
    spikeRatio,
    preliminaryLevel: level,
    shouldAlert: level >= 2,
    reasons,
  }
}

export const HIGH_RISK_VI_TERMS: readonly string[] = [
  'khủng hoảng',
  'tẩy chay',
  'chặt chém',
  'lừa đảo',
  'ô nhiễm nghiêm trọng',
  'đình trệ',
  'sai phạm',
  'thanh tra',
  'khiếu kiện',
  'sự cố nghiêm trọng',
  'ngừng thi công',
]

export function countHighRiskHits(texts: readonly string[]): number {
  let hits = 0
  for (const text of texts) {
    const lower = text.toLowerCase()
    if (HIGH_RISK_VI_TERMS.some(term => lower.includes(term))) {
      hits += 1
    }
  }
  return hits
}
