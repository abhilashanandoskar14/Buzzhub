import type { CellValue, Workbook, Worksheet } from 'exceljs-community'
import {
  AI_CONVERTER_VERSION,
  CONVERTER_FIELDS,
  INITIAL_RESEARCH_NEEDED,
  createConverterFilename,
  extractExportInfo,
  findExportInfoSheet,
  type ColumnMapping,
  type ConfidenceCategory,
  type ConverterCellValue,
  type ConverterExportInfo,
  type ConverterOutput,
  type ConverterSheet,
  type ConverterValidation,
  type ConverterWorkbook,
} from './aiConverterCore'

async function loadExcelLibrary() {
  const module = await import('exceljs-community')
  return module.default
}

function primitiveCell(value: CellValue): ConverterCellValue {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value
  if ('hyperlink' in value) return value.hyperlink || value.text || null
  if ('richText' in value) return value.richText.map((part) => part.text).join('')
  if ('result' in value) return primitiveCell(value.result as CellValue)
  if ('error' in value) return null
  return null
}

function worksheetRows(worksheet: Worksheet): ConverterCellValue[][] {
  const rows: ConverterCellValue[][] = []
  for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber)
    const values: ConverterCellValue[] = []
    for (let column = 1; column <= worksheet.columnCount; column += 1) values.push(primitiveCell(row.getCell(column).value))
    rows.push(values)
  }
  return rows
}

function snapshotWorkbook(workbook: Workbook): ConverterWorkbook {
  const sheets: ConverterSheet[] = workbook.worksheets.map((worksheet) => ({ name: worksheet.name, rows: worksheetRows(worksheet) }))
  const exportInfoName = findExportInfoSheet(sheets.map((sheet) => sheet.name))
  return { sheets, exportInfo: extractExportInfo(sheets.find((sheet) => sheet.name === exportInfoName)) }
}

export async function parseConverterWorkbookBuffer(buffer: ArrayBuffer): Promise<ConverterWorkbook> {
  const ExcelJS = await loadExcelLibrary()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as never)
  if (!workbook.worksheets.length) throw new Error('The workbook does not contain any worksheets.')
  return snapshotWorkbook(workbook)
}

export async function parseConverterWorkbook(file: File) {
  try {
    return await parseConverterWorkbookBuffer(await file.arrayBuffer())
  } catch (error) {
    if (error instanceof Error && error.message === 'The workbook does not contain any worksheets.') throw error
    throw new Error('The workbook could not be read. It may be password-protected, damaged or unsupported.')
  }
}

function safeSpreadsheetText(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  return /^[=+\-@]/u.test(text) ? `'${text}` : text
}

function outputCellValue(value: ConverterCellValue | typeof INITIAL_RESEARCH_NEEDED) {
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value
  return safeSpreadsheetText(value)
}

const fills: Record<ConfidenceCategory, string | null> = {
  HIGH: 'FFD9EAD3',
  MEDIUM: 'FFD9EAF7',
  INITIAL_RESEARCH_NEEDED: 'FFFFF2CC',
  BLOCKED: 'FFF4CCCC',
  NOT_APPLICABLE: 'FFFCE5CD',
  NONE: null,
}

function styleHeader(worksheet: Worksheet) {
  const row = worksheet.getRow(1)
  row.height = 28
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FF111111' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5C400' } }
    cell.alignment = { vertical: 'middle', wrapText: true }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF8A6B00' } } }
  })
}

function addAllDataPoints(workbook: Workbook, output: ConverterOutput) {
  const worksheet = workbook.addWorksheet('All Data Points', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }] })
  const headers = ['Company', 'Data Hive Company ID', 'Product Name', 'Data Hive Product ID', ...output.metrics.map((metric) => metric.name)]
  worksheet.addRow(headers)
  worksheet.columns = headers.map((header, index) => ({ width: index < 4 ? Math.min(34, Math.max(18, header.length + 3)) : Math.min(38, Math.max(17, header.length + 3)) }))
  for (const product of output.rows) {
    const row = worksheet.addRow([
      safeSpreadsheetText(product.company), safeSpreadsheetText(product.companyId),
      safeSpreadsheetText(product.productName), safeSpreadsheetText(product.productId),
    ])
    output.metrics.forEach((metric, index) => {
      const converted = product.cells[metric.key]
      if (!converted) return
      const cell = row.getCell(index + 5)
      const value = outputCellValue(converted.value)
      cell.value = converted.source ? { text: String(value), hyperlink: converted.source, tooltip: 'Open source evidence' } : value
      if (converted.reasoning) cell.note = converted.reasoning
      const fill = fills[converted.confidence]
      if (fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
      if (converted.source) cell.font = { color: { argb: 'FF1155CC' }, underline: true }
      cell.alignment = { vertical: 'top', wrapText: true }
    })
  }
  styleHeader(worksheet)
  worksheet.autoFilter = { from: 'A1', to: `${worksheet.getColumn(headers.length).letter}1` }
  return worksheet
}

type ReportContext = {
  originalFilename: string
  sourceSheet: string
  exportInfo: ConverterExportInfo
  validation: ConverterValidation
  output: ConverterOutput
  mapping: ColumnMapping
  convertedAt: Date
}

function mappingText(context: ReportContext) {
  return CONVERTER_FIELDS.filter(({ field }) => context.mapping[field] !== null).map(({ field, label }) => {
    const index = context.mapping[field]
    return `${label} <- ${index === null ? '' : context.validation.sourceHeaders[index]}`
  }).join('; ')
}

function addConversionReport(workbook: Workbook, context: ReportContext) {
  const { validation, output, exportInfo } = context
  const worksheet = workbook.addWorksheet('Conversion Report', { views: [{ state: 'frozen', ySplit: 1 }] })
  worksheet.columns = [{ width: 34 }, { width: 92 }]
  const confidence = Object.entries(validation.summary.confidenceCounts).map(([key, count]) => `${key}: ${count}`).join('; ')
  const optional = validation.optionalFieldsMissing.map((field) => CONVERTER_FIELDS.find((item) => item.field === field)?.label ?? field).join(', ')
  const summaryRows: Array<[string, string | number]> = [
    ['Original filename', context.originalFilename],
    ['Project', exportInfo.project],
    ['Data Hive Project ID', exportInfo.projectId],
    ['Methodology', exportInfo.methodology],
    ['Run or Execution Key', exportInfo.runKey],
    ['Exported timestamp', exportInfo.exportedTimestamp],
    ['Selected source sheet', context.sourceSheet],
    ['Original row count', validation.summary.rowsRead],
    ['Valid row count', validation.summary.validRows],
    ['Invalid row count', validation.summary.invalidRows],
    ['Output Product count', output.rows.length],
    ['Metric count', output.metrics.length],
    ['Blank Value count', validation.summary.blankValues],
    ['Hyperlink count', output.hyperlinkCount],
    ['Reasoning note count', output.reasoningNoteCount],
    ['Confidence counts', confidence],
    ['Duplicate groups detected', validation.duplicateGroups.length],
    ['Duplicate groups resolved', output.duplicateDecisions.length],
    ['Excluded duplicate row count', output.duplicateDecisions.reduce((total, decision) => total + decision.excludedSourceRows.length, 0)],
    ['Column mappings used', mappingText(context)],
    ['Missing optional fields', optional],
    ['Warnings', output.warnings.join('; ')],
    ['Conversion timestamp', context.convertedAt.toISOString()],
    ['BuzzHub converter version', AI_CONVERTER_VERSION],
  ]
  worksheet.addRow(['Measure', 'Value'])
  for (const [label, value] of summaryRows) worksheet.addRow([label, typeof value === 'number' ? value : safeSpreadsheetText(value)])
  worksheet.addRow([])
  worksheet.addRow(['Metric', 'Data Hive Metric ID'])
  for (const metric of output.metrics) worksheet.addRow([safeSpreadsheetText(metric.name), safeSpreadsheetText(metric.metricId)])
  worksheet.addRow([])
  worksheet.addRow(['Duplicate selection', 'Details'])
  for (const decision of output.duplicateDecisions) worksheet.addRow([
    decision.groupId,
    safeSpreadsheetText(`Company ID ${decision.companyId}; Product ID ${decision.productId}; Metric ${decision.metric}; Metric ID ${decision.metricId || 'not supplied'}; selected row ${decision.selectedSourceRow}; excluded rows ${decision.excludedSourceRows.join(', ')}`),
  ])
  worksheet.eachRow((row) => { row.alignment = { vertical: 'top', wrapText: true } })
  styleHeader(worksheet)
  return worksheet
}

function addLegend(workbook: Workbook) {
  const worksheet = workbook.addWorksheet('Legend', { views: [{ state: 'frozen', ySplit: 1 }] })
  worksheet.columns = [{ width: 30 }, { width: 88 }]
  worksheet.addRow(['Status or behavior', 'Meaning'])
  const rows: Array<[string, string, ConfidenceCategory]> = [
    ['HIGH', 'High confidence; displayed in green.', 'HIGH'],
    ['MEDIUM', 'Medium confidence; displayed in blue.', 'MEDIUM'],
    [INITIAL_RESEARCH_NEEDED, 'A source row exists but Value is completely blank; displayed in yellow.', 'INITIAL_RESEARCH_NEEDED'],
    ['BLOCKED', 'The point is blocked; displayed in red.', 'BLOCKED'],
    ['NOT_APPLICABLE', 'The point is not applicable; displayed in orange.', 'NOT_APPLICABLE'],
    ['Blank Value handling', `Blank Value cells become ${INITIAL_RESEARCH_NEEDED}.`, 'NONE'],
    ['Zero handling', 'Numeric zero remains zero and is never treated as blank.', 'NONE'],
    ['Hyperlinks', 'Safe HTTP(S) Source values become hyperlinks on metric cells.', 'NONE'],
    ['Reasoning notes', 'Reasoning is stored as an Excel note on the metric cell.', 'NONE'],
    ['Duplicate handling', 'Every duplicate group requires a user-selected source row; excluded row numbers are listed in Conversion Report.', 'NONE'],
    ['Dynamic Metric columns', 'Metrics become columns in first-appearance order.', 'NONE'],
  ]
  for (const [label, description, category] of rows) {
    const row = worksheet.addRow([label, description])
    const fill = fills[category]
    if (fill) row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
    row.alignment = { vertical: 'top', wrapText: true }
  }
  styleHeader(worksheet)
  return worksheet
}

export async function buildConvertedWorkbook(context: ReportContext) {
  if (!context.output.rows.length || !context.output.metrics.length) throw new Error('The conversion has no output rows or Metric columns.')
  const ExcelJS = await loadExcelLibrary()
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'BuzzHub'
  workbook.created = context.convertedAt
  addAllDataPoints(workbook, context.output)
  addConversionReport(workbook, context)
  addLegend(workbook)
  const bytes = await workbook.xlsx.writeBuffer()
  return {
    bytes,
    filename: createConverterFilename(context.originalFilename, context.exportInfo, context.convertedAt),
    sheetNames: workbook.worksheets.map((sheet) => sheet.name),
  }
}

export async function downloadConvertedWorkbook(context: ReportContext) {
  const generated = await buildConvertedWorkbook(context)
  const blob = new Blob([generated.bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = generated.filename
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return generated.filename
}
