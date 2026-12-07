import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { ACCURACY_SPECIFICATION_VERSION, calculateAccuracy, emptyAccuracyFilters, filterAccuracyResult } = await import('../src/engines/accuracy/index.ts')
const { buildAccuracyDistribution } = await import('../src/engines/accuracy/chartModel.ts')

function fixture() {
  const metrics = [{ key: 'P:M1', scope: 'P', metricId: 'M1', name: 'Synthetic metric', sourceColumn: 7 }]
  const stats = { companies: 2, products: 2, metrics: 1, productMetrics: 1, companyMetrics: 0, sourceRows: 2 }
  const rows = (values) => [
    { sourceRow: 2, companyId: 'C1', companyName: 'Company One', productId: 'P1', productName: 'Product One', values: { 'P:M1': values[0] } },
    { sourceRow: 3, companyId: 'C2', companyName: 'Company Two', productId: 'P2', productName: 'Product Two', values: { 'P:M1': values[1] } },
  ]
  return calculateAccuracy({ specificationVersion: ACCURACY_SPECIFICATION_VERSION,
    primary: { source: 'PRIMARY', rows: rows(['Yes', 'No']), metrics, statistics: stats },
    qa: { source: 'QA', rows: rows(['Yes', 'Yes']), metrics, statistics: stats } })
}

test('filters update rows and chart summaries from one result while leaving headline unchanged', () => {
  const result = fixture(); const headline = result.overall.accuracy
  const filtered = filterAccuracyResult(result, { ...emptyAccuracyFilters, classification: 'DEFECT' })
  assert.equal(filtered.rows.length, 1)
  assert.equal(filtered.summary.accuracy, 0)
  assert.equal(filtered.productSummaries[0].productId, 'P2')
  assert.equal(result.overall.accuracy, headline)
})

test('distribution uses the approved non-overlapping bands', () => {
  const items = [49.99999, 50, 74.99999, 75, 89.99999, 90, 100].map((accuracy, index) => ({
    key: String(index), label: String(index), correct: 0, defects: 0, eligiblePoints: 1, unscorable: 0, accuracy,
  }))
  assert.deepEqual(buildAccuracyDistribution(items).map((item) => item.count), [1, 2, 2, 2])
})
