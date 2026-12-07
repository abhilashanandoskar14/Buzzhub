import type { AccuracyEntitySummary } from './contract.ts'

export const accuracyBands = [
  { key: 'BELOW_50', label: 'Below 50%', minimum: 0, maximum: 50 },
  { key: '50_TO_75', label: '50% to below 75%', minimum: 50, maximum: 75 },
  { key: '75_TO_90', label: '75% to below 90%', minimum: 75, maximum: 90 },
  { key: '90_TO_100', label: '90% to 100%', minimum: 90, maximum: 101 },
] as const

export function buildAccuracyDistribution(items: AccuracyEntitySummary[]) {
  return accuracyBands.map((band) => ({
    ...band,
    count: items.filter((item) => item.accuracy !== null && item.accuracy >= band.minimum && item.accuracy < band.maximum).length,
  }))
}
