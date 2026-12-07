import type {
  AccuracyCellValue, AccuracyDataset, AccuracyInputRow, AccuracySource, DataQualityIssue, MetricDefinition,
} from '../engines/accuracy/index.ts'

export const ACCURACY_FILE_SIZE_LIMIT = 10 * 1024 * 1024
const acceptedExtensions = new Set(['xlsx', 'csv'])

export type AccuracyFileMetadata = {
  name: string
  size: number
  extension: 'xlsx' | 'csv'
}

export type AccuracyParseSummary = {
  matrixDetected: boolean
  companyCount: number
  productCount: number
  metricCount: number
  productMetricCount: number
  companyMetricCount: number
  duplicateProductKeys: number
}

export type AccuracyParseResult = {
  metadata: AccuracyFileMetadata
  dataset: AccuracyDataset | null
  issues: DataQualityIssue[]
  summary: AccuracyParseSummary
  valid: boolean
}

type TableValue = AccuracyCellValue | { result?: unknown; text?: string; richText?: Array<{ text?: string }> }

function blankSummary(matrixDetected = false): AccuracyParseSummary {
  return { matrixDetected, companyCount: 0, productCount: 0, metricCount: 0, productMetricCount: 0, companyMetricCount: 0, duplicateProductKeys: 0 }
}

function issue(id: number, source: AccuracySource, code: DataQualityIssue['code'], message: string, rowNumbers?: number[]): DataQualityIssue {
  return { id: `PARSE-${String(id).padStart(4, '0')}`, code, severity: 'BLOCKING', source, message, rowNumbers }
}

function unwrapCellValue(value: TableValue): AccuracyCellValue {
  if (value === null || value === undefined || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value
  if (Array.isArray(value.richText)) return value.richText.map((part) => part.text ?? '').join('')
  if ('result' in value) return unwrapCellValue(value.result as TableValue)
  if (typeof value.text === 'string') return value.text
  return null
}

function cellText(value: TableValue) {
  const unwrapped = unwrapCellValue(value)
  if (unwrapped === null || unwrapped === undefined) return ''
  if (unwrapped instanceof Date) return unwrapped.toISOString().slice(0, 10)
  return String(unwrapped).normalize('NFKC').trim().replace(/\s+/gu, ' ')
}

function parseIdentity(value: TableValue, kind: 'company' | 'product') {
  const text = cellText(value)
  if (!text) return null
  if (kind === 'product') {
    const product = /^(\d+)\s*-\s*(.+?)\s*$/u.exec(text)
    if (!product?.[2].trim()) return null
    return { id: product[1], name: product[2].trim() }
  }

  const companyPatterns = [
    /^(.*?)\s*\(\s*(\d+)\s*\)\s*$/u,
    /^(.*?)\s*\|\s*(\d+)\s*$/u,
    /^(.*?)\s*-\s*(\d+)\s*$/u,
  ]
  for (const pattern of companyPatterns) {
    const company = pattern.exec(text)
    if (company?.[1].trim()) return { id: company[2], name: company[1].trim() }
  }
  return null
}

export function parseMetricHeader(value: TableValue, sourceColumn: number): MetricDefinition | null {
  const text = cellText(value)
  const match = /^([PC])\s*\|\s*([\p{L}\p{N}._/-]+)\s+-\s+(.+)$/iu.exec(text)
  if (!match) return null
  const scope = match[1].toUpperCase() as 'P' | 'C'
  const metricId = match[2]
  return { key: `${scope}:${metricId}`, scope, metricId, name: match[3].trim(), sourceColumn }
}

export function parseAccuracyTable(table: TableValue[][], source: AccuracySource, matrixDetected = true): Omit<AccuracyParseResult, 'metadata'> {
  const issues: DataQualityIssue[] = []
  if (!table.length || !table.some((row) => row.some((value) => cellText(value)))) {
    issues.push(issue(1, source, 'UNSCORABLE', 'The file is empty.'))
    return { dataset: null, issues, summary: blankSummary(matrixDetected), valid: false }
  }
  const header = table[0] ?? []
  if (header.length < 7) issues.push(issue(issues.length + 1, source, 'UNSCORABLE', 'The Matrix structure must contain at least columns A through G.'))
  if (!/company/iu.test(cellText(header[0]))) issues.push(issue(issues.length + 1, source, 'INVALID_COMPANY_ID', 'The Company header in column A is missing or invalid.'))
  if (!/product/iu.test(cellText(header[1]))) issues.push(issue(issues.length + 1, source, 'INVALID_PRODUCT_ID', 'The Product header in column B is missing or invalid.'))

  let lastMetricColumn = -1
  for (let column = header.length - 1; column >= 6; column -= 1) if (cellText(header[column])) { lastMetricColumn = column; break }
  if (lastMetricColumn < 6) issues.push(issue(issues.length + 1, source, 'UNSCORABLE', 'No valid metric columns were found from column G onward.'))
  const metrics: MetricDefinition[] = []
  const metricKeys = new Set<string>()
  for (let column = 6; column <= lastMetricColumn; column += 1) {
    const parsed = parseMetricHeader(header[column], column + 1)
    if (!parsed) {
      issues.push(issue(issues.length + 1, source, 'UNSCORABLE', `Metric column ${column + 1} has a missing or invalid scope, metric ID or label.`))
      continue
    }
    if (metricKeys.has(parsed.key)) {
      issues.push(issue(issues.length + 1, source, 'DUPLICATE_METRIC', 'A metric scope and ID is duplicated in the header.'))
      continue
    }
    metricKeys.add(parsed.key); metrics.push(parsed)
  }

  const rows: AccuracyInputRow[] = []
  for (let index = 1; index < table.length; index += 1) {
    const sourceRow = index + 1; const values = table[index] ?? []
    if (!values.some((value) => cellText(value))) continue
    const company = parseIdentity(values[0], 'company'); const product = parseIdentity(values[1], 'product')
    if (!company) issues.push(issue(issues.length + 1, source, 'INVALID_COMPANY_ID', 'A Company value could not be parsed safely into a name and ID.', [sourceRow]))
    if (!product) issues.push(issue(issues.length + 1, source, 'INVALID_PRODUCT_ID', 'A Product value could not be parsed safely into an ID and name.', [sourceRow]))
    if (!company || !product) continue
    const metricValues: Record<string, AccuracyCellValue> = {}
    for (const metric of metrics) metricValues[metric.key] = unwrapCellValue(values[metric.sourceColumn - 1])
    rows.push({ sourceRow, companyId: company.id, companyName: company.name, productId: product.id, productName: product.name, values: metricValues })
  }
  if (!rows.length) issues.push(issue(issues.length + 1, source, 'UNSCORABLE', 'No valid Matrix data rows were found.'))
  const productKeys = rows.map((row) => `${row.companyId}\u001f${row.productId}`)
  const duplicateProductKeys = new Set(productKeys.filter((key, index) => productKeys.indexOf(key) !== index)).size
  const companies = new Set(rows.map((row) => row.companyId)).size
  const products = new Set(productKeys).size
  const statistics = {
    companies, products, metrics: metrics.length, productMetrics: metrics.filter((metric) => metric.scope === 'P').length,
    companyMetrics: metrics.filter((metric) => metric.scope === 'C').length, sourceRows: rows.length,
  }
  const dataset: AccuracyDataset = { source, rows, metrics, statistics }
  const summary: AccuracyParseSummary = {
    matrixDetected, companyCount: companies, productCount: products, metricCount: metrics.length,
    productMetricCount: statistics.productMetrics, companyMetricCount: statistics.companyMetrics, duplicateProductKeys,
  }
  return { dataset, issues, summary, valid: issues.length === 0 }
}

export function parseCsv(text: string) {
  const rows: string[][] = []; let row: string[] = []; let field = ''; let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index += 1 } else quoted = !quoted
    } else if (character === ',' && !quoted) { row.push(field); field = '' }
    else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(field); rows.push(row); row = []; field = ''
    } else field += character
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  if (quoted) throw new Error('CSV_QUOTE_ERROR')
  return rows
}

function fileMetadata(file: File): AccuracyFileMetadata | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!acceptedExtensions.has(extension)) return null
  return { name: file.name, size: file.size, extension: extension as 'xlsx' | 'csv' }
}

export function validateAccuracyFileMetadata(file: File) {
  if (!file.size) return 'The selected file is empty.'
  if (file.size > ACCURACY_FILE_SIZE_LIMIT) return 'The selected file exceeds the 10 MB limit.'
  if (!fileMetadata(file)) return 'Select an .xlsx or .csv file.'
  return ''
}

export async function parseAccuracyFile(file: File, source: AccuracySource): Promise<AccuracyParseResult> {
  const metadata = fileMetadata(file)
  const metadataError = validateAccuracyFileMetadata(file)
  if (!metadata || metadataError) {
    return { metadata: metadata ?? { name: file.name, size: file.size, extension: 'csv' }, dataset: null,
      issues: [issue(1, source, 'UNSCORABLE', metadataError)], summary: blankSummary(), valid: false }
  }
  try {
    if (metadata.extension === 'csv') {
      const parsed = parseAccuracyTable(parseCsv(await file.text()), source)
      return { metadata, ...parsed }
    }
    const module = await import('read-excel-file/universal')
    const table = await module.readSheet(file, 'Matrix') as TableValue[][]
    const parsed = parseAccuracyTable(table, source)
    return { metadata, ...parsed }
  } catch (error) {
    const missingMatrix = error instanceof Error && error.name === 'SheetNotFoundError'
    return {
      metadata, dataset: null, issues: [issue(1, source, 'UNSCORABLE', missingMatrix
        ? 'The workbook does not contain a Matrix worksheet.'
        : metadata.extension === 'xlsx' ? 'The workbook could not be read. It may be password-protected, damaged or unsupported.'
        : 'The CSV could not be read. Check its quoting and Matrix structure.')], summary: blankSummary(), valid: false,
    }
  }
}
