export const AI_CONVERTER_VERSION = '1.0.0'
export const AI_CONVERTER_FILE_LIMIT = 10 * 1024 * 1024
export const INITIAL_RESEARCH_NEEDED = 'Initial Research Needed'

export type ConverterCellValue = string | number | boolean | Date | null

export type ConverterField =
  | 'company'
  | 'companyId'
  | 'productName'
  | 'productId'
  | 'metric'
  | 'value'
  | 'metricId'
  | 'confidence'
  | 'source'
  | 'reasoning'
  | 'captured'
  | 'reviewStatus'
  | 'blocked'
  | 'dataType'
  | 'tier'

export type ConverterSheet = { name: string; rows: ConverterCellValue[][] }
export type ConverterExportInfo = {
  project: string
  projectId: string
  methodology: string
  runKey: string
  exportedTimestamp: string
}
export type ConverterWorkbook = {
  sheets: ConverterSheet[]
  exportInfo: ConverterExportInfo
}

export type SourceColumn = {
  index: number
  header: string
  samples: string[]
}

export type ColumnMapping = Record<ConverterField, number | null>

export type MappingAnalysis = {
  columns: SourceColumn[]
  mapping: ColumnMapping
  ambiguousFields: ConverterField[]
  missingRequiredFields: ConverterField[]
}

export type ConverterRecord = {
  sourceRow: number
  company: string
  companyId: string
  productName: string
  productId: string
  metric: string
  metricId: string
  value: ConverterCellValue
  confidence: string
  source: string
  reasoning: string
  captured: ConverterCellValue
  capturedTimestamp: number | null
  reviewStatus: string
  blocked: string
  dataType: string
  tier: string
}

export type DuplicateGroup = {
  id: string
  records: ConverterRecord[]
  latestSourceRow: number | null
}

export type ConverterValidationSummary = {
  rowsRead: number
  validRows: number
  invalidRows: number
  uniqueCompanies: number
  uniqueProducts: number
  uniqueMetrics: number
  blankValues: number
  rowsWithSource: number
  rowsWithReasoning: number
  confidenceCounts: Record<string, number>
  duplicateGroups: number
  missingCompanyIds: number
  missingProductIds: number
  missingMetrics: number
  unmappedColumns: number
  warnings: string[]
}

export type ConverterValidation = {
  records: ConverterRecord[]
  invalidSourceRows: number[]
  duplicateGroups: DuplicateGroup[]
  metrics: Array<{ key: string; name: string; metricId: string }>
  summary: ConverterValidationSummary
  optionalFieldsMissing: ConverterField[]
  mapping: ColumnMapping
  sourceHeaders: string[]
}

export type ConfidenceCategory = 'HIGH' | 'MEDIUM' | 'INITIAL_RESEARCH_NEEDED' | 'BLOCKED' | 'NOT_APPLICABLE' | 'NONE'

export type ConvertedMetricCell = {
  value: ConverterCellValue | typeof INITIAL_RESEARCH_NEEDED
  confidence: ConfidenceCategory
  source: string
  reasoning: string
  sourceRow: number
}

export type ConvertedProductRow = {
  company: string
  companyId: string
  productName: string
  productId: string
  cells: Record<string, ConvertedMetricCell>
}

export type DuplicateDecision = {
  groupId: string
  selectedSourceRow: number
  excludedSourceRows: number[]
  companyId: string
  productId: string
  metric: string
  metricId: string
}

export type ConverterOutput = {
  rows: ConvertedProductRow[]
  metrics: Array<{ key: string; name: string; metricId: string }>
  selectedRecords: ConverterRecord[]
  duplicateDecisions: DuplicateDecision[]
  hyperlinkCount: number
  reasoningNoteCount: number
  warnings: string[]
}

type FieldDefinition = {
  field: ConverterField
  label: string
  required: boolean
  aliases: string[]
}

export const CONVERTER_FIELDS: FieldDefinition[] = [
  { field: 'company', label: 'Company', required: true, aliases: ['company', 'company name'] },
  { field: 'companyId', label: 'Data Hive Company ID', required: true, aliases: ['data hive company id', 'company id'] },
  { field: 'productName', label: 'Product Name', required: true, aliases: ['product name', 'product'] },
  { field: 'productId', label: 'Data Hive Product ID', required: true, aliases: ['data hive product id', 'product id'] },
  { field: 'metric', label: 'Metric', required: true, aliases: ['metric', 'metric name'] },
  { field: 'value', label: 'Value', required: true, aliases: ['value', 'answer', 'metric value'] },
  { field: 'metricId', label: 'Data Hive Metric ID', required: false, aliases: ['data hive metric id', 'metric id'] },
  { field: 'confidence', label: 'Confidence', required: false, aliases: ['confidence', 'confidence level'] },
  { field: 'source', label: 'Source', required: false, aliases: ['source', 'source url', 'evidence url'] },
  { field: 'reasoning', label: 'Reasoning', required: false, aliases: ['reasoning', 'rationale'] },
  { field: 'captured', label: 'Captured', required: false, aliases: ['captured', 'captured at', 'captured timestamp'] },
  { field: 'reviewStatus', label: 'Review Status', required: false, aliases: ['review status'] },
  { field: 'blocked', label: 'Blocked', required: false, aliases: ['blocked', 'is blocked'] },
  { field: 'dataType', label: 'Data Type', required: false, aliases: ['data type'] },
  { field: 'tier', label: 'Tier', required: false, aliases: ['tier'] },
]

const requiredFields = CONVERTER_FIELDS.filter((item) => item.required).map((item) => item.field)
const optionalFields = CONVERTER_FIELDS.filter((item) => !item.required).map((item) => item.field)

export function normalizeStructureName(value: string) {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/[\s_-]+/gu, '')
}

function normalizedHeader(value: string) {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

export function displayCell(value: ConverterCellValue) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString()
  return String(value).normalize('NFKC').trim()
}

export function isBlankConverterValue(value: ConverterCellValue) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

export function validateConverterFile(file: Pick<File, 'name' | 'size'>) {
  const name = file.name.trim()
  if (!name.toLocaleLowerCase().endsWith('.xlsx')) return 'Select an .xlsx workbook.'
  if (file.size <= 0) return 'The selected workbook is empty.'
  if (file.size > AI_CONVERTER_FILE_LIMIT) return 'The selected workbook exceeds the 10 MB limit.'
  return ''
}

export function findEvidenceSheet(sheetNames: string[]) {
  return sheetNames.find((name) => normalizeStructureName(name) === 'evidence') ?? null
}

export function findExportInfoSheet(sheetNames: string[]) {
  return sheetNames.find((name) => normalizeStructureName(name) === 'exportinfo') ?? null
}

export function extractExportInfo(sheet?: ConverterSheet): ConverterExportInfo {
  const result: ConverterExportInfo = { project: '', projectId: '', methodology: '', runKey: '', exportedTimestamp: '' }
  if (!sheet) return result
  const aliases: Array<[keyof ConverterExportInfo, string[]]> = [
    ['project', ['project', 'projectname']],
    ['projectId', ['datahiveprojectid', 'projectid']],
    ['methodology', ['methodology']],
    ['runKey', ['run', 'runkey', 'executionkey', 'execution']],
    ['exportedTimestamp', ['exportedtimestamp', 'exportedat', 'exporttimestamp']],
  ]
  for (const row of sheet.rows) for (let index = 0; index < row.length - 1; index += 1) {
    const label = normalizeStructureName(displayCell(row[index]))
    const match = aliases.find(([, names]) => names.includes(label))
    if (match && !result[match[0]]) result[match[0]] = displayCell(row[index + 1])
  }
  return result
}

export function analyseColumnMapping(rows: ConverterCellValue[][]): MappingAnalysis {
  const headers = rows[0] ?? []
  const columns: SourceColumn[] = headers.map((value, index) => ({
    index,
    header: displayCell(value),
    samples: [...new Set(rows.slice(1).map((row) => displayCell(row[index])).filter(Boolean))].slice(0, 3).map((sample) => sample.slice(0, 80)),
  })).filter((column) => column.header)
  const mapping = Object.fromEntries(CONVERTER_FIELDS.map(({ field }) => [field, null])) as ColumnMapping
  const ambiguousFields: ConverterField[] = []
  for (const definition of CONVERTER_FIELDS) {
    const aliases = definition.aliases.map(normalizedHeader)
    const matches = columns.filter((column) => aliases.includes(normalizedHeader(column.header)))
    if (matches.length === 1) mapping[definition.field] = matches[0].index
    if (matches.length > 1) ambiguousFields.push(definition.field)
  }
  return {
    columns,
    mapping,
    ambiguousFields,
    missingRequiredFields: requiredFields.filter((field) => mapping[field] === null),
  }
}

export function validateMapping(mapping: ColumnMapping) {
  const errors: string[] = []
  const missing = requiredFields.filter((field) => mapping[field] === null)
  if (missing.length) errors.push('Complete every required column mapping.')
  const selected = Object.entries(mapping).filter((entry): entry is [ConverterField, number] => entry[1] !== null)
  const duplicated = selected.filter(([, index], position) => selected.findIndex(([, candidate]) => candidate === index) !== position)
  if (duplicated.length) errors.push('Each source column can map to only one BuzzHub field.')
  return errors
}

function valueAt(row: ConverterCellValue[], mapping: ColumnMapping, field: ConverterField): ConverterCellValue {
  const index = mapping[field]
  return index === null ? null : row[index] ?? null
}

function safeText(value: ConverterCellValue) {
  return displayCell(value).replace(/\s+/gu, ' ').trim()
}

function parseCaptured(value: ConverterCellValue) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime()
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(text)) return null
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeMetricKey(metric: string) {
  return metric.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase()
}

function duplicateKey(record: Pick<ConverterRecord, 'companyId' | 'productId' | 'metric'>) {
  return `${record.companyId}\u001f${record.productId}\u001f${normalizeMetricKey(record.metric)}`
}

function latestRow(records: ConverterRecord[]) {
  if (records.some((record) => record.capturedTimestamp === null)) return null
  const ordered = [...records].sort((left, right) => (right.capturedTimestamp ?? 0) - (left.capturedTimestamp ?? 0))
  if (!ordered.length || ordered.length > 1 && ordered[0].capturedTimestamp === ordered[1].capturedTimestamp) return null
  return ordered[0].sourceRow
}

export function validateConverterRows(rows: ConverterCellValue[][], mapping: ColumnMapping): ConverterValidation {
  const mappingErrors = validateMapping(mapping)
  if (mappingErrors.length) throw new Error(mappingErrors[0])
  const sourceHeaders = (rows[0] ?? []).map(displayCell)
  const records: ConverterRecord[] = []
  const invalidSourceRows: number[] = []
  let missingCompanyIds = 0; let missingProductIds = 0; let missingMetrics = 0
  const populatedRows = rows.slice(1).map((row, index) => ({ row, sourceRow: index + 2 }))
    .filter(({ row }) => row.some((value) => !isBlankConverterValue(value)))
  for (const { row, sourceRow } of populatedRows) {
    const company = safeText(valueAt(row, mapping, 'company'))
    const companyId = safeText(valueAt(row, mapping, 'companyId'))
    const productName = safeText(valueAt(row, mapping, 'productName'))
    const productId = safeText(valueAt(row, mapping, 'productId'))
    const metric = safeText(valueAt(row, mapping, 'metric'))
    if (!companyId) missingCompanyIds += 1
    if (!productId) missingProductIds += 1
    if (!metric) missingMetrics += 1
    if (!company || !companyId || !productName || !productId || !metric) { invalidSourceRows.push(sourceRow); continue }
    const captured = valueAt(row, mapping, 'captured')
    records.push({
      sourceRow, company, companyId, productName, productId, metric,
      metricId: safeText(valueAt(row, mapping, 'metricId')),
      value: valueAt(row, mapping, 'value'),
      confidence: safeText(valueAt(row, mapping, 'confidence')),
      source: safeText(valueAt(row, mapping, 'source')),
      reasoning: safeText(valueAt(row, mapping, 'reasoning')),
      captured, capturedTimestamp: parseCaptured(captured),
      reviewStatus: safeText(valueAt(row, mapping, 'reviewStatus')),
      blocked: safeText(valueAt(row, mapping, 'blocked')),
      dataType: safeText(valueAt(row, mapping, 'dataType')),
      tier: safeText(valueAt(row, mapping, 'tier')),
    })
  }
  const grouped = new Map<string, ConverterRecord[]>()
  for (const record of records) grouped.set(duplicateKey(record), [...(grouped.get(duplicateKey(record)) ?? []), record])
  const duplicateGroups = [...grouped.values()].filter((group) => group.length > 1).map((group, index) => ({
    id: `DUP-${String(index + 1).padStart(4, '0')}`, records: group, latestSourceRow: latestRow(group),
  }))
  const metrics = new Map<string, { key: string; name: string; metricId: string }>()
  for (const record of records) {
    const key = normalizeMetricKey(record.metric)
    if (!metrics.has(key)) metrics.set(key, { key, name: record.metric, metricId: record.metricId })
    else if (!metrics.get(key)?.metricId && record.metricId) metrics.get(key)!.metricId = record.metricId
  }
  const confidenceCounts: Record<string, number> = {}
  for (const record of records) {
    const confidence = normalizeConfidence(record.confidence, record.blocked, record.value)
    confidenceCounts[confidence] = (confidenceCounts[confidence] ?? 0) + 1
  }
  const mappedIndexes = new Set(Object.values(mapping).filter((value): value is number => value !== null))
  const warnings: string[] = []
  if (invalidSourceRows.length) warnings.push(`${invalidSourceRows.length} invalid row(s) will be excluded.`)
  if (duplicateGroups.length) warnings.push(`${duplicateGroups.length} duplicate group(s) require a selection.`)
  const optionalFieldsMissing = optionalFields.filter((field) => mapping[field] === null)
  if (optionalFieldsMissing.length) warnings.push(`${optionalFieldsMissing.length} optional field(s) are not mapped.`)
  return {
    records, invalidSourceRows, duplicateGroups, metrics: [...metrics.values()], mapping, sourceHeaders, optionalFieldsMissing,
    summary: {
      rowsRead: populatedRows.length,
      validRows: records.length,
      invalidRows: invalidSourceRows.length,
      uniqueCompanies: new Set(records.map((record) => record.companyId)).size,
      uniqueProducts: new Set(records.map((record) => `${record.companyId}\u001f${record.productId}`)).size,
      uniqueMetrics: metrics.size,
      blankValues: records.filter((record) => isBlankConverterValue(record.value)).length,
      rowsWithSource: records.filter((record) => Boolean(record.source)).length,
      rowsWithReasoning: records.filter((record) => Boolean(record.reasoning)).length,
      confidenceCounts,
      duplicateGroups: duplicateGroups.length,
      missingCompanyIds, missingProductIds, missingMetrics,
      unmappedColumns: sourceHeaders.filter((header, index) => header && !mappedIndexes.has(index)).length,
      warnings,
    },
  }
}

function blockedValue(value: string) {
  return /^(true|yes|1|blocked)$/iu.test(value.trim())
}

export function normalizeConfidence(confidence: string, blocked: string, value: ConverterCellValue): ConfidenceCategory {
  const normalized = confidence.normalize('NFKC').trim().toLocaleUpperCase().replace(/[\s-]+/gu, '_')
  if (normalized === 'BLOCKED' || blockedValue(blocked)) return 'BLOCKED'
  if (normalized === 'HIGH') return 'HIGH'
  if (normalized === 'MEDIUM') return 'MEDIUM'
  if (normalized === 'NOT_APPLICABLE' || normalized === 'NOTAPPLICABLE' || normalized === 'N/A' || normalized === 'NA') return 'NOT_APPLICABLE'
  if (!normalized && isBlankConverterValue(value)) return 'INITIAL_RESEARCH_NEEDED'
  return 'NONE'
}

export function safeSourceHyperlink(source: string) {
  if (!source || source.length > 2048) return ''
  try {
    const parsed = new URL(source)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''
  } catch { return '' }
}

export function buildConverterOutput(validation: ConverterValidation, resolutions: Record<string, number>): ConverterOutput {
  const unresolved = validation.duplicateGroups.filter((group) => !group.records.some((record) => record.sourceRow === resolutions[group.id]))
  if (unresolved.length) throw new Error('Resolve every duplicate group before conversion.')
  const duplicateRows = new Set(validation.duplicateGroups.flatMap((group) => group.records.map((record) => record.sourceRow)))
  const selectedRecords = validation.records.filter((record) => !duplicateRows.has(record.sourceRow))
  const duplicateDecisions: DuplicateDecision[] = []
  for (const group of validation.duplicateGroups) {
    const selected = group.records.find((record) => record.sourceRow === resolutions[group.id])!
    selectedRecords.push(selected)
    duplicateDecisions.push({
      groupId: group.id, selectedSourceRow: selected.sourceRow,
      excludedSourceRows: group.records.filter((record) => record.sourceRow !== selected.sourceRow).map((record) => record.sourceRow),
      companyId: selected.companyId, productId: selected.productId, metric: selected.metric, metricId: selected.metricId,
    })
  }
  selectedRecords.sort((left, right) => left.sourceRow - right.sourceRow)
  const products = new Map<string, ConvertedProductRow>()
  let hyperlinkCount = 0; let reasoningNoteCount = 0; let unsafeSources = 0
  for (const record of selectedRecords) {
    const key = `${record.companyId}\u001f${record.productId}`
    if (!products.has(key)) products.set(key, {
      company: record.company, companyId: record.companyId, productName: record.productName, productId: record.productId, cells: {},
    })
    const source = safeSourceHyperlink(record.source)
    if (source) hyperlinkCount += 1
    else if (record.source) unsafeSources += 1
    if (record.reasoning) reasoningNoteCount += 1
    products.get(key)!.cells[normalizeMetricKey(record.metric)] = {
      value: isBlankConverterValue(record.value) ? INITIAL_RESEARCH_NEEDED : record.value,
      confidence: normalizeConfidence(record.confidence, record.blocked, record.value),
      source, reasoning: record.reasoning, sourceRow: record.sourceRow,
    }
  }
  const warnings = [...validation.summary.warnings]
  if (unsafeSources) warnings.push(`${unsafeSources} Source value(s) were not exported because they were not safe HTTP(S) links.`)
  return {
    rows: [...products.values()], metrics: validation.metrics, selectedRecords, duplicateDecisions,
    hyperlinkCount, reasoningNoteCount, warnings,
  }
}

function sanitizeFilenamePart(value: string) {
  return value.normalize('NFKC').trim().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/_+/gu, '_').replace(/^_+|_+$/gu, '')
}

function timestampForFilename(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function createConverterFilename(originalFilename: string, exportInfo: ConverterExportInfo, date = new Date()) {
  const project = sanitizeFilenamePart(exportInfo.project)
  const run = sanitizeFilenamePart(exportInfo.runKey)
  if (project && run) return `${project}_${run}_Converted.xlsx`
  const original = sanitizeFilenamePart(originalFilename.replace(/\.xlsx$/iu, '')) || 'AI_Output'
  return `${original}_Converted_${timestampForFilename(date)}.xlsx`
}
