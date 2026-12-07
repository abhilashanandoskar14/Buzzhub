import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { parseAccuracyFile, parseAccuracyTable, parseCsv, validateAccuracyFileMetadata } = await import('../src/services/accuracyFileParser.ts')

function matrixHeaders(metricCount = 1) {
  return ['Company', 'Product', 'Metadata C', 'Metadata D', 'Metadata E', 'Metadata F',
    ...Array.from({ length: metricCount }, (_, index) => `P | M${index + 1} - Synthetic metric ${index + 1}`)]
}

test('parses scope-aware Matrix data beyond column AA without using labels as keys', () => {
  const table = [matrixHeaders(24), ['Synthetic Company - 1001', '2001 - Old product name', '', '', '', '', ...Array.from({ length: 24 }, () => 'Yes')]]
  table[0][8] = 'C | CM1 - Synthetic company metric'
  const result = parseAccuracyTable(table, 'PRIMARY')
  assert.equal(result.valid, true)
  assert.equal(result.dataset?.metrics.length, 24)
  assert.equal(result.dataset?.metrics.at(-1)?.sourceColumn, 30)
  assert.equal(result.dataset?.metrics[2].scope, 'C')
  assert.equal(result.dataset?.rows[0].companyId, '1001')
  assert.equal(result.dataset?.rows[0].productId, '2001')
})

test('extracts a leading numeric Product ID and preserves the complete product name', () => {
  const examples = [
    ['2001 - Simple product', 'Simple product'],
    ['2002 - Solo plan - Core', 'Solo plan - Core'],
    ['2003 - Multi-hyphen product-name - Pro', 'Multi-hyphen product-name - Pro'],
    ['2004 - Individual(k) (Open Architecture)', 'Individual(k) (Open Architecture)'],
    ['   2005   -   Product with whitespace   ', 'Product with whitespace'],
  ]
  for (const [productLabel, expectedName] of examples) {
    const result = parseAccuracyTable([
      matrixHeaders(1),
      ['Synthetic Company - 1001', productLabel, '', '', '', '', 'Yes'],
    ], 'QA')
    assert.equal(result.valid, true)
    assert.equal(result.dataset?.rows[0].productId, productLabel.trim().match(/^\d+/u)?.[0])
    assert.equal(result.dataset?.rows[0].productName, expectedName)
  }
})

test('rejects a missing numeric Product ID and an empty product name', () => {
  for (const productLabel of ['Missing ID - Product', '2001 -   ']) {
    const result = parseAccuracyTable([
      matrixHeaders(1),
      ['Synthetic Company - 1001', productLabel, '', '', '', '', 'Yes'],
    ], 'QA')
    assert.equal(result.valid, false)
    assert.ok(result.issues.some((item) => item.code === 'INVALID_PRODUCT_ID'))
    assert.ok(!result.issues.some((item) => item.message.includes(productLabel)))
  }
})

test('extracts the final numeric Company ID without breaking hyphenated names', () => {
  const result = parseAccuracyTable([
    matrixHeaders(1),
    ['North-West Synthetic Company - 1001', '2001 - Product', '', '', '', '', 'Yes'],
  ], 'QA')
  assert.equal(result.valid, true)
  assert.equal(result.dataset?.rows[0].companyId, '1001')
  assert.equal(result.dataset?.rows[0].companyName, 'North-West Synthetic Company')
})

test('reordered rows and changed names retain the same numeric Product ID keys', () => {
  const primary = parseAccuracyTable([
    matrixHeaders(1),
    ['Synthetic Company - 1001', '2001 - Old product name', '', '', '', '', 'Yes'],
    ['Synthetic Company - 1001', '2002 - Second product', '', '', '', '', 'No'],
  ], 'PRIMARY')
  const qa = parseAccuracyTable([
    matrixHeaders(1),
    ['Synthetic Company - 1001', '2002 - Renamed second product', '', '', '', '', 'No'],
    ['Synthetic Company - 1001', '2001 - New product name - Core', '', '', '', '', 'Yes'],
  ], 'QA')
  assert.equal(primary.valid, true)
  assert.equal(qa.valid, true)
  assert.deepEqual(primary.dataset?.rows.map((row) => row.productId).sort(), ['2001', '2002'])
  assert.deepEqual(qa.dataset?.rows.map((row) => row.productId).sort(), ['2001', '2002'])
})

test('rejects structural, identity and duplicate metric failures without cell values in errors', () => {
  const short = parseAccuracyTable([['Company', 'Product']], 'QA')
  assert.equal(short.valid, false)
  assert.match(short.issues.map((item) => item.message).join(' '), /columns A through G/)
  const invalid = parseAccuracyTable([
    [...matrixHeaders(2).slice(0, 7), 'P | M1 - Duplicate'],
    ['Unparseable company', 'Unparseable product', '', '', '', '', 'Secret value', 'Other secret'],
  ], 'QA')
  assert.equal(invalid.valid, false)
  assert.ok(invalid.issues.some((item) => item.code === 'DUPLICATE_METRIC'))
  assert.ok(invalid.issues.some((item) => item.code === 'INVALID_COMPANY_ID'))
  assert.ok(!invalid.issues.some((item) => item.message.includes('Secret value')))
})

test('CSV parser supports quoted commas and newlines and reports malformed quoting', () => {
  const rows = parseCsv('A,B\r\n"Company, Inc | C01","P01 | Product"\r\n"line\nvalue",x')
  assert.equal(rows[1][0], 'Company, Inc | C01')
  assert.equal(rows[2][0], 'line\nvalue')
  assert.throws(() => parseCsv('"unclosed,value'), /CSV_QUOTE_ERROR/)
})

test('file parser accepts equivalent CSV and enforces size and type limits', async () => {
  const csv = `${matrixHeaders(1).join(',')}\nSynthetic Company - 1001,2001 - Product,,,,,Yes`
  const file = new File([csv], 'synthetic.csv', { type: 'text/csv' })
  const result = await parseAccuracyFile(file, 'QA')
  assert.equal(result.valid, true)
  assert.equal(result.summary.productCount, 1)
  assert.equal(validateAccuracyFileMetadata(new File([], 'empty.xlsx')), 'The selected file is empty.')
  assert.match(validateAccuracyFileMetadata(new File(['x'], 'bad.pdf')), /\.xlsx or \.csv/)
})

test('missing Matrix worksheet and unreadable XLSX are rejected safely', async () => {
  const { default: writeXlsxFile } = await import('write-excel-file/universal')
  const blob = await writeXlsxFile([{ sheet: 'Other', data: [['Synthetic']] }]).toBlob()
  const result = await parseAccuracyFile(new File([blob], 'synthetic.xlsx'), 'PRIMARY')
  assert.equal(result.valid, false)
  assert.match(result.issues[0].message, /Matrix worksheet/)
  const damaged = await parseAccuracyFile(new File(['not a workbook'], 'damaged.xlsx'), 'PRIMARY')
  assert.equal(damaged.valid, false)
  assert.match(damaged.issues[0].message, /could not be read/)
})

test('browser-native XLSX parsing reads a real Matrix worksheet', async () => {
  const { default: writeXlsxFile } = await import('write-excel-file/universal')
  const blob = await writeXlsxFile([{ sheet: 'Matrix', data: [matrixHeaders(2),
    ['Synthetic Company - 1001', '2001 - Synthetic Product', '', '', '', '', 100, 'Yes']] }]).toBlob()
  const result = await parseAccuracyFile(new File([blob], 'synthetic-matrix.xlsx'), 'QA')
  assert.equal(result.valid, true)
  assert.equal(result.summary.metricCount, 2)
  assert.equal(result.dataset.rows[0].values['P:M1'], 100)
})
