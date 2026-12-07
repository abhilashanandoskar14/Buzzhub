import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const {
  ACCURACY_SPECIFICATION_VERSION, calculateAccuracy, compareAccuracyValues, formatAccuracy,
} = await import('../src/engines/accuracy/index.ts')

const metric = (index, scope = 'P') => ({
  key: `${scope}:M${index}`, scope, metricId: `M${index}`, name: `Synthetic metric ${index}`, sourceColumn: index + 6,
})

function dataset(source, rows, metrics) {
  const keys = new Set(rows.map((row) => `${row.companyId}\u001f${row.productId}`))
  return {
    source, rows, metrics,
    statistics: {
      companies: new Set(rows.map((row) => row.companyId)).size, products: keys.size, metrics: metrics.length,
      productMetrics: metrics.filter((item) => item.scope === 'P').length,
      companyMetrics: metrics.filter((item) => item.scope === 'C').length, sourceRows: rows.length,
    },
  }
}

function row(sourceRow, companyId, productId, values, names = {}) {
  return {
    sourceRow, companyId, companyName: names.companyName ?? `Company ${companyId}`,
    productId, productName: names.productName ?? `Product ${productId}`, values,
  }
}

function run(primaryRows, qaRows, metrics, primaryMetrics = metrics, qaMetrics = metrics) {
  return calculateAccuracy({
    specificationVersion: ACCURACY_SPECIFICATION_VERSION,
    primary: dataset('PRIMARY', primaryRows, primaryMetrics), qa: dataset('QA', qaRows, qaMetrics),
  })
}

test('golden examples A and B score atomic points with five-decimal display', () => {
  const metrics = Array.from({ length: 20 }, (_, index) => metric(index + 1))
  for (const [correct, expected] of [[12, 60], [15, 75]]) {
    const qaValues = Object.fromEntries(metrics.map((item) => [item.key, 'Both']))
    const primaryValues = Object.fromEntries(metrics.map((item, index) => [item.key, index < correct ? ' both ' : 'No']))
    primaryValues['P:M3'] = 'Flagged: No data for this product'
    qaValues['P:M3'] = 'FLAGGED: NO DATA FOR THIS PRODUCT'
    const result = run([row(2, 'C1', 'P1', primaryValues)], [row(2, 'C1', 'P1', qaValues)], metrics)
    assert.equal(result.overall.correct, correct)
    assert.equal(result.overall.defects, 20 - correct)
    assert.equal(result.productSummaries[0].accuracy, expected)
    assert.equal(formatAccuracy(result.productSummaries[0].accuracy), `${expected.toFixed(5)}%`)
  }
})

test('golden example C makes a QA-only product twenty structural defects', () => {
  const metrics = Array.from({ length: 20 }, (_, index) => metric(index + 1))
  const values = Object.fromEntries(metrics.map((item) => [item.key, 'Yes']))
  const result = run([], [row(2, 'C1', 'P1', values)], metrics)
  assert.deepEqual(result.overall, { correct: 0, defects: 20, eligiblePoints: 20, unscorable: 0, accuracy: 0 })
  assert.equal(result.coverage.qaOnlyProducts, 1)
  assert.ok(result.comparisonDetails.every((item) => item.reasonCode === 'MISSING_PRIMARY_PRODUCT'))
})

test('a Primary-only product is a structural defect for every QA product metric', () => {
  const metrics = [metric(1), metric(2)]
  const values = { 'P:M1': 'Yes', 'P:M2': 'No' }
  const result = run([row(2, 'C1', 'P1', values)], [], metrics)
  assert.equal(result.overall.eligiblePoints, 2)
  assert.equal(result.overall.defects, 2)
  assert.equal(result.coverage.primaryOnlyProducts, 1)
  assert.ok(result.comparisonDetails.every((item) => item.reasonCode === 'PRIMARY_ONLY_PRODUCT'))
})

test('canonical comparison covers flags, zero, numbers, units, text, dates, aliases and blanks', () => {
  const compare = (left, right) => compareAccuracyValues(left, right)
  assert.equal(compare('Flagged: No data for this company', 'flagged: no data for this company').classification, 'CORRECT')
  assert.equal(compare('Flagged: No data for this company', 'Flagged: No data for this product').classification, 'DEFECT')
  assert.equal(compare('Flagged: No data for this company', 'Yes').classification, 'DEFECT')
  assert.equal(compare(0, '0').classification, 'CORRECT')
  assert.equal(compare(0, '').reasonCode, 'QA_MISSING_VALUE')
  assert.equal(compare(100, '100.0').classification, 'CORRECT')
  assert.equal(compare('1,575 USD', '1575.00 USD').classification, 'CORRECT')
  assert.equal(compare('100 USD', '100 EUR').classification, 'DEFECT')
  assert.equal(compare('  Repeated   Space ', 'repeated space').classification, 'CORRECT')
  assert.equal(compare('Ｃａｔｅｇｏｒｙ', 'category').classification, 'CORRECT')
  assert.equal(compare('2025-12-31', '31/12/2025').classification, 'CORRECT')
  assert.equal(compare('01/02/2025', '2025-02-01').reasonCode, 'AMBIGUOUS_DATE')
  assert.equal(compare('N/A', 'not applicable').classification, 'CORRECT')
  assert.equal(compare('North', 'North East').classification, 'DEFECT')
  assert.equal(compare('', 'Value').reasonCode, 'PRIMARY_MISSING_VALUE')
  assert.equal(compare('', '').reasonCode, 'QA_MISSING_VALUE')
  assert.equal(compare('-', '-').classification, 'CORRECT')
})

test('ambiguous dates are visible data-quality exclusions', () => {
  const metrics = [metric(1)]
  const result = run([row(2, 'C1', 'P1', { 'P:M1': '01/02/2025' })], [row(2, 'C1', 'P1', { 'P:M1': '2025-02-01' })], metrics)
  assert.equal(result.overall.unscorable, 1)
  assert.equal(result.dataQualityIssues[0].code, 'AMBIGUOUS_DATE')
  assert.equal(result.dataQualityIssues[0].excludedPoints, 1)
})

test('missing metrics follow QA authority without turning QA gaps into defects', () => {
  const one = metric(1); const two = metric(2)
  const result = run(
    [row(2, 'C1', 'P1', { [one.key]: 'Yes', [two.key]: 'Primary' })],
    [row(2, 'C1', 'P1', { [one.key]: 'Yes', [two.key]: 'QA' })],
    [one, two], [one], [two],
  )
  const missingPrimary = result.comparisonDetails.find((item) => item.metricKey === two.key)
  const missingQa = result.comparisonDetails.find((item) => item.metricKey === one.key)
  assert.equal(missingPrimary?.reasonCode, 'MISSING_PRIMARY_METRIC')
  assert.equal(missingPrimary?.pointsPossible, 1)
  assert.equal(missingQa?.reasonCode, 'QA_MISSING_METRIC')
  assert.equal(missingQa?.pointsPossible, 0)
})

test('duplicates are never first-matched and unaffected keys still score', () => {
  const metrics = [metric(1)]
  const result = run(
    [row(2, 'C1', 'P1', { 'P:M1': 'Yes' }), row(3, 'C1', 'P1', { 'P:M1': 'No' }), row(4, 'C1', 'P2', { 'P:M1': 'Yes' })],
    [row(2, 'C1', 'P1', { 'P:M1': 'Yes' }), row(3, 'C1', 'P2', { 'P:M1': 'Yes' })], metrics,
  )
  assert.equal(result.runStatus, 'REVIEW_REQUIRED')
  assert.equal(result.overall.correct, 1)
  assert.equal(result.overall.unscorable, 1)
  assert.equal(result.comparisonDetails.find((item) => item.productId === 'P1')?.reasonCode, 'DUPLICATE_PRODUCT_KEY')
  assert.equal(result.dataQualityIssues[0].excludedPoints, 1)
})

test('company metrics score once per company and inconsistent repetitions are excluded', () => {
  const product = metric(1); const company = metric(2, 'C'); const metrics = [product, company]
  const consistent = run(
    [row(2, 'C1', 'P1', { 'P:M1': 'Yes', 'C:M2': '100 USD' }), row(3, 'C1', 'P2', { 'P:M1': 'No', 'C:M2': '100.00 USD' })],
    [row(4, 'C1', 'P1', { 'P:M1': 'Yes', 'C:M2': '100 USD' }), row(5, 'C1', 'P2', { 'P:M1': 'No', 'C:M2': '100 USD' })], metrics,
  )
  assert.equal(consistent.comparisonDetails.filter((item) => item.metricScope === 'C').length, 1)
  assert.equal(consistent.overall.eligiblePoints, 3)
  assert.equal(consistent.overall.correct, 3)
  const inconsistent = run(
    [row(2, 'C1', 'P1', { 'P:M1': 'Yes', 'C:M2': '100' }), row(3, 'C1', 'P2', { 'P:M1': 'Yes', 'C:M2': '200' })],
    [row(2, 'C1', 'P1', { 'P:M1': 'Yes', 'C:M2': '100' }), row(3, 'C1', 'P2', { 'P:M1': 'Yes', 'C:M2': '100' })], metrics,
  )
  assert.equal(inconsistent.comparisonDetails.find((item) => item.metricScope === 'C')?.reasonCode, 'INCONSISTENT_COMPANY_METRIC')
  assert.equal(inconsistent.overall.unscorable, 1)
})

test('IDs drive matching when names and ordering change', () => {
  const first = metric(1); const second = metric(2)
  const result = run(
    [row(9, 'C1', 'P2', { [second.key]: 'B', [first.key]: 'A' }, { productName: 'Old label' }), row(3, 'C1', 'P1', { [first.key]: 'A', [second.key]: 'B' })],
    [row(2, 'C1', 'P1', { [second.key]: 'B', [first.key]: 'A' }), row(8, 'C1', 'P2', { [first.key]: 'A', [second.key]: 'B' }, { productName: 'New label' })],
    [first, second], [second, first], [second, first],
  )
  assert.equal(result.overall.correct, 4)
  assert.equal(result.productSummaries.find((item) => item.productId === 'P2')?.productName, 'New label')
})

test('duplicate metric keys block a run rather than selecting a column', () => {
  const repeated = metric(1)
  const result = run([row(2, 'C1', 'P1', { [repeated.key]: 'Yes' })], [row(2, 'C1', 'P1', { [repeated.key]: 'Yes' })], [repeated], [repeated, { ...repeated, sourceColumn: 8 }], [repeated])
  assert.equal(result.runStatus, 'BLOCKED')
  assert.equal(result.dataQualityIssues[0].code, 'DUPLICATE_METRIC')
})
