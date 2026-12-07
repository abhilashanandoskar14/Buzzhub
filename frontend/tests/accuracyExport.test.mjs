import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { ACCURACY_SPECIFICATION_VERSION, calculateAccuracy } = await import('../src/engines/accuracy/index.ts')
const { buildAccuracyWorkbook, sanitizeSpreadsheetText } = await import('../src/services/accuracyExport.ts')

function resultFixture() {
  const metrics = [
    { key: 'P:M1', scope: 'P', metricId: 'M1', name: 'Synthetic metric', sourceColumn: 7 },
    { key: 'C:M2', scope: 'C', metricId: 'M2', name: 'Company metric', sourceColumn: 8 },
  ]
  const statistics = { companies: 1, products: 1, metrics: 2, productMetrics: 1, companyMetrics: 1, sourceRows: 1 }
  const identity = { sourceRow: 2, companyId: 'C1', companyName: '=Synthetic Company', productId: 'P1', productName: '+Synthetic Product' }
  return calculateAccuracy({
    specificationVersion: ACCURACY_SPECIFICATION_VERSION,
    primary: { source: 'PRIMARY', metrics, statistics, rows: [{ ...identity, values: { 'P:M1': '-Primary text', 'C:M2': '100 USD' } }] },
    qa: { source: 'QA', metrics, statistics, rows: [{ ...identity, values: { 'P:M1': '@QA text', 'C:M2': '100.00 USD' } }] },
  })
}

test('spreadsheet text is protected from formula injection', () => {
  assert.equal(sanitizeSpreadsheetText('=1+1'), "'=1+1")
  assert.equal(sanitizeSpreadsheetText('+cmd'), "'+cmd")
  assert.equal(sanitizeSpreadsheetText('-dash'), "'-dash")
  assert.equal(sanitizeSpreadsheetText('@mention'), "'@mention")
  assert.equal(sanitizeSpreadsheetText('ordinary'), 'ordinary')
})

test('workbook uses the required order, fixed percentage formats and optional detail', async () => {
  const result = resultFixture()
  const withDetail = buildAccuracyWorkbook(result, '=Unsafe project', true)
  assert.deepEqual(withDetail.sheets.map((sheet) => sheet.sheet), [
    'Dashboard', 'Summary', 'Company Results', 'Product Results', 'Metric Results', 'Comparison Detail', 'Data Quality',
  ])
  assert.equal(withDetail.sheets[0].data[6][1].format, '0.00000%')
  const detail = withDetail.sheets.find((sheet) => sheet.sheet === 'Comparison Detail')
  assert.equal(detail.data[1][0].value, "'=Synthetic Company")
  assert.equal(detail.data[1][2].value, "'+Synthetic Product")
  assert.equal(detail.data[1][7].value, "'-Primary text")
  assert.equal(detail.data[1][8].value, "'@QA text")
  const { default: writeXlsxFile } = await import('write-excel-file/universal')
  const blob = await writeXlsxFile(withDetail.sheets).toBlob()
  assert.ok(blob.size > 1_000)
  const { default: readXlsxFile } = await import('read-excel-file/universal')
  const roundTrip = await readXlsxFile(blob)
  assert.deepEqual(roundTrip.map((sheet) => sheet.sheet), withDetail.sheets.map((sheet) => sheet.sheet))
  const png = new Blob([Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZK1sAAAAASUVORK5CYII=', 'base64'))], { type: 'image/png' })
  const withChart = buildAccuracyWorkbook(result, 'Safe project', false, [{ name: 'Synthetic chart', content: png }])
  const chartBlob = await writeXlsxFile(withChart.sheets).toBlob()
  assert.ok(chartBlob.size > blob.size / 2)
  const withoutDetail = buildAccuracyWorkbook(result, 'Safe project', false)
  assert.equal(withoutDetail.sheets.some((sheet) => sheet.sheet === 'Comparison Detail'), false)
})
