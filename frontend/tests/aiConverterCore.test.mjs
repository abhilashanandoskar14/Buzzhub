import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const core = await import('../src/services/aiConverterCore.ts')
const headers = ['Company', 'Data Hive Company ID', 'Product Name', 'Data Hive Product ID', 'Metric', 'Value', 'Data Hive Metric ID', 'Confidence', 'Source', 'Reasoning', 'Captured']
const row = (overrides = {}) => {
  const values = { company: 'Synthetic Company', companyId: 'C-001', product: 'Synthetic Product', productId: 'P-001', metric: 'Synthetic Metric', value: 'Yes', metricId: 'M-001', confidence: 'HIGH', source: 'https://example.invalid/evidence', reasoning: 'Synthetic rationale', captured: '2026-01-01T10:00:00Z', ...overrides }
  return [values.company, values.companyId, values.product, values.productId, values.metric, values.value, values.metricId, values.confidence, values.source, values.reasoning, values.captured]
}
const mapped = (rows) => core.analyseColumnMapping(rows).mapping

test('detects Evidence sheet case-insensitively while ignoring spaces', () => {
  assert.equal(core.findEvidenceSheet(['Export info', ' E v i d e n c e ', 'Other']), ' E v i d e n c e ')
  assert.equal(core.findEvidenceSheet(['Input']), null)
})

test('maps exact and approved alias headers and reports missing optional fields', () => {
  const aliasHeaders = ['Company Name', 'Company ID', 'Product', 'Product ID', 'Metric Name', 'Answer']
  const analysis = core.analyseColumnMapping([aliasHeaders, ['Synthetic', 'C1', 'Product', 'P1', 'Metric', 0]])
  assert.deepEqual(analysis.missingRequiredFields, [])
  assert.equal(analysis.mapping.company, 0); assert.equal(analysis.mapping.value, 5)
  const validation = core.validateConverterRows([aliasHeaders, ['Synthetic', 'C1', 'Product', 'P1', 'Metric', 0]], analysis.mapping)
  assert.equal(validation.optionalFieldsMissing.length, 9)
})

test('requires user selection for ambiguous mappings and missing required headers', () => {
  const ambiguous = core.analyseColumnMapping([['Company', 'Company Name', 'Company ID', 'Product', 'Product ID', 'Metric', 'Value']])
  assert.ok(ambiguous.ambiguousFields.includes('company'))
  assert.equal(ambiguous.mapping.company, null)
  const missing = core.analyseColumnMapping([['Company', 'Company ID', 'Product', 'Product ID', 'Metric']])
  assert.ok(missing.missingRequiredFields.includes('value'))
})

test('preserves zero, replaces blank Value and creates Metrics in first appearance order', () => {
  const rows = [headers, row({ metric: 'Second Metric', metricId: 'M2', value: 0 }), row({ productId: 'P-002', product: 'Another Product', metric: 'First Metric', metricId: 'M1', value: '' })]
  const validation = core.validateConverterRows(rows, mapped(rows))
  const output = core.buildConverterOutput(validation, {})
  assert.deepEqual(output.metrics.map((metric) => metric.name), ['Second Metric', 'First Metric'])
  assert.equal(output.rows[0].cells['second metric'].value, 0)
  assert.equal(output.rows[1].cells['first metric'].value, core.INITIAL_RESEARCH_NEEDED)
})

test('uses Company ID and Product ID as the stable product key', () => {
  const rows = [headers, row({ company: 'Old display', product: 'Old product', metric: 'Metric A' }), row({ company: 'New display', product: 'Renamed product', metric: 'Metric B' })]
  const output = core.buildConverterOutput(core.validateConverterRows(rows, mapped(rows)), {})
  assert.equal(output.rows.length, 1)
  assert.deepEqual(Object.keys(output.rows[0].cells), ['metric a', 'metric b'])
})

test('blocks rows with missing stable IDs or Metric without exposing values in errors', () => {
  const rows = [headers, row({ companyId: '' }), row({ productId: '', product: 'Other' }), row({ metric: '', productId: 'P3' })]
  const validation = core.validateConverterRows(rows, mapped(rows))
  assert.equal(validation.summary.invalidRows, 3)
  assert.equal(validation.summary.missingCompanyIds, 1); assert.equal(validation.summary.missingProductIds, 1); assert.equal(validation.summary.missingMetrics, 1)
})

test('detects duplicates, blocks unresolved conversion and uses the chosen row', () => {
  const rows = [headers, row({ value: 'First' }), row({ value: 'Second', captured: '2026-01-02T10:00:00Z' })]
  const validation = core.validateConverterRows(rows, mapped(rows))
  assert.equal(validation.duplicateGroups.length, 1)
  assert.equal(validation.duplicateGroups[0].latestSourceRow, 3)
  assert.throws(() => core.buildConverterOutput(validation, {}), /Resolve every duplicate group/)
  const output = core.buildConverterOutput(validation, { [validation.duplicateGroups[0].id]: 3 })
  assert.equal(output.rows[0].cells['synthetic metric'].value, 'Second')
  assert.deepEqual(output.duplicateDecisions[0].excludedSourceRows, [2])
})

test('maps confidence colours and validates safe hyperlinks', () => {
  assert.equal(core.normalizeConfidence('high', '', 'value'), 'HIGH')
  assert.equal(core.normalizeConfidence('Medium', '', 'value'), 'MEDIUM')
  assert.equal(core.normalizeConfidence('', 'yes', 'value'), 'BLOCKED')
  assert.equal(core.normalizeConfidence('not applicable', '', 'value'), 'NOT_APPLICABLE')
  assert.equal(core.normalizeConfidence('', '', ''), 'INITIAL_RESEARCH_NEEDED')
  assert.equal(core.safeSourceHyperlink('https://example.invalid/synthetic'), 'https://example.invalid/synthetic')
  assert.equal(core.safeSourceHyperlink('javascript:alert(1)'), '')
})

test('generates safe Project and Run filenames with a deterministic fallback', () => {
  const info = { project: 'Synthetic (Research): Project', projectId: '', methodology: '', runKey: 'exec / 001', exportedTimestamp: '' }
  assert.equal(core.createConverterFilename('input.xlsx', info), 'Synthetic_Research_Project_exec_001_Converted.xlsx')
  assert.equal(core.createConverterFilename('unsafe <> name.xlsx', { project: '', projectId: '', methodology: '', runKey: '', exportedTimestamp: '' }, new Date(2026, 0, 2, 3, 4, 5)), 'unsafe_name_Converted_20260102_030405.xlsx')
})

test('enforces xlsx type, non-empty input and the 10 MB maximum', () => {
  assert.equal(core.validateConverterFile({ name: 'synthetic.xlsx', size: core.AI_CONVERTER_FILE_LIMIT }), '')
  assert.match(core.validateConverterFile({ name: 'synthetic.csv', size: 5 }), /xlsx/)
  assert.match(core.validateConverterFile({ name: 'synthetic.xlsx', size: 0 }), /empty/)
  assert.match(core.validateConverterFile({ name: 'synthetic.xlsx', size: core.AI_CONVERTER_FILE_LIMIT + 1 }), /10 MB/)
})
