import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const core = await import('../src/services/aiConverterCore.ts')
const workbookService = await import('../src/services/aiConverterWorkbook.ts')
const ExcelJS = (await import('exceljs-community')).default

function fixture() {
  const headers = ['Company', 'Data Hive Company ID', 'Product Name', 'Data Hive Product ID', 'Metric', 'Value', 'Confidence', 'Source', 'Reasoning']
  const rows = [headers,
    ['Synthetic Company', 'C1', 'Synthetic Product', 'P1', 'Numeric Metric', 0, 'HIGH', 'https://example.invalid/source', 'Synthetic note'],
    ['Synthetic Company', 'C1', 'Synthetic Product', 'P1', 'Blank Metric', '', '', '', ''],
  ]
  const mapping = core.analyseColumnMapping(rows).mapping
  const validation = core.validateConverterRows(rows, mapping)
  return { mapping, validation, output: core.buildConverterOutput(validation, {}) }
}

test('writes required sheets, report counts, hyperlink, note, zero and confidence fills', async () => {
  const { mapping, validation, output } = fixture()
  const generated = await workbookService.buildConvertedWorkbook({
    originalFilename: 'synthetic.xlsx', sourceSheet: 'Evidence', exportInfo: { project: 'Synthetic Project', projectId: 'DP1', methodology: 'Synthetic', runKey: 'run_1', exportedTimestamp: '2026-01-01T00:00:00Z' },
    validation, output, mapping, convertedAt: new Date('2026-01-02T03:04:05Z'),
  })
  assert.deepEqual(generated.sheetNames, ['All Data Points', 'Conversion Report', 'Legend'])
  assert.equal(generated.filename, 'Synthetic_Project_run_1_Converted.xlsx')
  const book = new ExcelJS.Workbook(); await book.xlsx.load(generated.bytes)
  const data = book.getWorksheet('All Data Points')
  assert.equal(data.getCell('E2').text, '0')
  assert.equal(data.getCell('E2').hyperlink, 'https://example.invalid/source')
  assert.ok(data.getCell('E2').note)
  assert.equal(data.getCell('E2').fill.fgColor.argb, 'FFD9EAD3')
  assert.equal(data.getCell('F2').value, core.INITIAL_RESEARCH_NEEDED)
  assert.equal(data.getCell('F2').fill.fgColor.argb, 'FFFFF2CC')
  const report = book.getWorksheet('Conversion Report')
  const reportValues = Object.fromEntries(report.getRows(2, 23).map((row) => [row.getCell(1).value, row.getCell(2).value]))
  assert.equal(reportValues['Valid row count'], 2); assert.equal(reportValues['Output Product count'], 1)
  assert.equal(reportValues['Hyperlink count'], 1); assert.equal(reportValues['Reasoning note count'], 1)
})

test('parses Evidence and Export info without retaining the source workbook object', async () => {
  const book = new ExcelJS.Workbook()
  const evidence = book.addWorksheet(' EVIDENCE '); evidence.addRow(['Company', 'Company ID']); evidence.addRow(['Synthetic', 'C1'])
  const info = book.addWorksheet('Export info'); info.addRow(['Project', 'Synthetic Project']); info.addRow(['Run', 'run_2'])
  const parsed = await workbookService.parseConverterWorkbookBuffer(await book.xlsx.writeBuffer())
  assert.deepEqual(parsed.sheets.map((sheet) => sheet.name), [' EVIDENCE ', 'Export info'])
  assert.equal(parsed.exportInfo.project, 'Synthetic Project'); assert.equal(parsed.exportInfo.runKey, 'run_2')
})

test('converter source has no persistence, network or value logging path', () => {
  const files = ['../src/pages/AiOutputConverterPage.tsx', '../src/services/aiConverterCore.ts', '../src/services/aiConverterWorkbook.ts']
  const source = files.map((file) => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')
  for (const forbidden of ['localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'console.log', 'console.error']) assert.equal(source.includes(forbidden), false, forbidden)
})
