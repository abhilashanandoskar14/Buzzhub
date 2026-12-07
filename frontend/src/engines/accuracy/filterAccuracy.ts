import type { AccuracyCalculationResult, AccuracyComparisonRow, AccuracyEntitySummary, AccuracyFilterState, FilteredAccuracyView } from './contract'
import { summarizeAccuracyRows } from './calculateAccuracy'

export const emptyAccuracyFilters: AccuracyFilterState = {
  companyId: '', productKey: '', metricKey: '', metricScope: '', classification: '', reasonCode: '', accuracyBand: '', productQuery: '',
}

export function accuracyBand(value: number | null) {
  if (value === null) return null
  if (value < 50) return 'BELOW_50' as const
  if (value < 75) return '50_TO_75' as const
  if (value < 90) return '75_TO_90' as const
  return '90_TO_100' as const
}

function aggregate(rows: AccuracyComparisonRow[], kind: 'company' | 'product' | 'metric') {
  const groups = new Map<string, AccuracyComparisonRow[]>()
  for (const row of rows) {
    const key = kind === 'company' ? row.companyId : kind === 'product' ? `${row.companyId}\u001f${row.productId ?? ''}` : row.metricKey
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.entries()].map(([key, entries]): AccuracyEntitySummary => {
    const first = entries[0]
    return {
      key, label: kind === 'company' ? first.companyName : kind === 'product' ? first.productName ?? first.productId ?? '' : first.metricName,
      companyId: kind !== 'metric' ? first.companyId : undefined, companyName: kind !== 'metric' ? first.companyName : undefined,
      productId: kind === 'product' ? first.productId ?? '' : undefined, productName: kind === 'product' ? first.productName ?? '' : undefined,
      metricId: kind === 'metric' ? first.metricId : undefined, metricName: kind === 'metric' ? first.metricName : undefined,
      metricScope: kind === 'metric' ? first.metricScope : undefined, ...summarizeAccuracyRows(entries),
    }
  }).sort((left, right) => (left.accuracy ?? Number.POSITIVE_INFINITY) - (right.accuracy ?? Number.POSITIVE_INFINITY) || left.label.localeCompare(right.label))
}

export function filterAccuracyResult(result: AccuracyCalculationResult, filters: AccuracyFilterState): FilteredAccuracyView {
  const productAccuracy = new Map(result.productSummaries.map((summary) => [summary.key, accuracyBand(summary.accuracy)]))
  const query = filters.productQuery.trim().toLocaleLowerCase('en-US')
  const rows = result.comparisonDetails.filter((row) => {
    const key = `${row.companyId}\u001f${row.productId ?? ''}`
    return (!filters.companyId || row.companyId === filters.companyId)
      && (!filters.productKey || key === filters.productKey) && (!filters.metricKey || row.metricKey === filters.metricKey)
      && (!filters.metricScope || row.metricScope === filters.metricScope) && (!filters.classification || row.classification === filters.classification)
      && (!filters.reasonCode || row.reasonCode === filters.reasonCode) && (!filters.accuracyBand || productAccuracy.get(key) === filters.accuracyBand)
      && (!query || `${row.productName ?? ''} ${row.productId ?? ''}`.toLocaleLowerCase('en-US').includes(query))
  })
  return {
    rows, summary: summarizeAccuracyRows(rows), companySummaries: aggregate(rows, 'company'),
    productSummaries: aggregate(rows.filter((row) => row.metricScope === 'P'), 'product'), metricSummaries: aggregate(rows, 'metric'),
  }
}
