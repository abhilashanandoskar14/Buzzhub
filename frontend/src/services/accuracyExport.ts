import type { Sheet, SheetData, Cell } from 'write-excel-file/universal'
import type { AccuracyCalculationResult, AccuracyEntitySummary } from '../engines/accuracy/index.ts'
import { displayAccuracyValue } from '../engines/accuracy/index.ts'

export type AccuracyChartImage = { name: string; content: Blob }

export function sanitizeSpreadsheetText(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  return /^[=+\-@]/u.test(text) ? `'${text}` : text
}

function safeFilename(projectName: string, date = new Date()) {
  const base = projectName.normalize('NFKC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 70) || 'accuracy-result'
  const timestamp = date.toISOString().replace(/[:.]/gu, '-').slice(0, 19)
  return `${base}-${timestamp}.xlsx`
}

const header = (value: unknown): Cell => ({ value: sanitizeSpreadsheetText(value), type: String, fontWeight: 'bold', backgroundColor: '#F5C400', textColor: '#111111', alignVertical: 'center' })
const title = (value: unknown): Cell => ({ value: sanitizeSpreadsheetText(value), type: String, fontWeight: 'bold', fontSize: 18, textColor: '#111111' })
const text = (value: unknown): Cell => ({ value: sanitizeSpreadsheetText(value), type: String, wrap: true, alignVertical: 'top' })
const percent = (value: number | null): Cell => value === null ? null : ({ value: value / 100, type: Number, format: '0.00000%' })

function entitySheet(rows: AccuracyEntitySummary[], kind: 'company' | 'product' | 'metric'): SheetData {
  const headings = kind === 'company' ? ['Company', 'Company ID'] : kind === 'product' ? ['Company', 'Company ID', 'Product', 'Product ID'] : ['Scope', 'Metric', 'Metric ID']
  return [
    [...headings.map(header), ...['Correct', 'Defects', 'Eligible Points', 'Unscorable', 'Accuracy'].map(header)],
    ...rows.map((item) => {
      const identifiers: Cell[] = kind === 'company' ? [text(item.companyName), text(item.companyId)]
        : kind === 'product' ? [text(item.companyName), text(item.companyId), text(item.productName), text(item.productId)]
          : [text(item.metricScope), text(item.metricName), text(item.metricId)]
      return [...identifiers, item.correct, item.defects, item.eligiblePoints, item.unscorable, percent(item.accuracy)]
    }),
  ]
}

function sheetColumns(widths: number[]) { return widths.map((width) => ({ width })) }

export function buildAccuracyWorkbook(result: AccuracyCalculationResult, projectName: string, includeComparisonDetail: boolean,
chartImages: AccuracyChartImage[] = []) {
  const dashboard: SheetData = [
    [title('BuzzHub Accuracy Dashboard')], [text('Project'), text(projectName)], [text('Specification'), text(result.specificationVersion)], [text('Run status'), text(result.runStatus)], [],
    [header('KPI'), header('Value')], [text('Overall Accuracy'), percent(result.overall.accuracy)], [text('Correct'), result.overall.correct], [text('Defects'), result.overall.defects],
    [text('Total Points'), result.overall.eligiblePoints], [text('Product Coverage'), percent(result.coverage.percentage)], [text('Matched-only Accuracy'), percent(result.matchedOnly.accuracy)], [],
    [text('Chart note'), text('Dashboard charts are static snapshots generated from the same result as the visible supporting tables.')],
  ]
  while (dashboard.length < 115) dashboard.push([])
  const distribution = [
    ['Below 50%', 0, 50], ['50% to below 75%', 50, 75], ['75% to below 90%', 75, 90], ['90% to 100%', 90, 101],
  ] as const
  dashboard.push(
    [title('Chart supporting tables')], [header('Correct versus Defect'), header('Count')], [text('Correct'), result.overall.correct], [text('Defect'), result.overall.defects], [],
    [header('Company Accuracy'), header('Accuracy')], ...result.companySummaries.map((item) => [text(item.label), percent(item.accuracy)]), [],
    [header('Metric Accuracy'), header('Scope'), header('Accuracy')], ...result.metricSummaries.map((item) => [text(item.label), text(item.metricScope), percent(item.accuracy)]), [],
    [header('Defect Reason'), header('Classification'), header('Count')], ...result.defectReasonCounts.map((item) => [text(item.reasonCode), text(item.classification), item.count]), [],
    [header('Accuracy Distribution'), header('Products')], ...distribution.map(([label, minimum, maximum]) => [text(label), result.productSummaries.filter((item) => item.accuracy !== null && item.accuracy >= minimum && item.accuracy < maximum).length]), [],
    [header('Missing-product Impact'), header('Accuracy')], [text('Headline Accuracy'), percent(result.overall.accuracy)], [text('Matched-only diagnostic'), percent(result.matchedOnly.accuracy)],
  )

  const summary: SheetData = [
    ['Measure', 'Correct', 'Defects', 'Eligible Points', 'Unscorable', 'Accuracy'].map(header),
    [text('Overall'), result.overall.correct, result.overall.defects, result.overall.eligiblePoints, result.overall.unscorable, percent(result.overall.accuracy)],
    [text('Matched-only diagnostic'), result.matchedOnly.correct, result.matchedOnly.defects, result.matchedOnly.eligiblePoints, result.matchedOnly.unscorable, percent(result.matchedOnly.accuracy)],
    [], [header('Coverage measure'), header('Value')], [text('Matched products'), result.coverage.matchedProducts], [text('QA product universe'), result.coverage.qaProducts],
    [text('QA-only products'), result.coverage.qaOnlyProducts], [text('Primary-only products'), result.coverage.primaryOnlyProducts],
    [text('Excluded duplicate keys'), result.coverage.excludedDuplicateProductKeys], [text('Product coverage'), percent(result.coverage.percentage)],
    [], [header('Reason'), header('Classification'), header('Count')], ...result.defectReasonCounts.map((item) => [text(item.reasonCode), text(item.classification), item.count]),
  ]
  const quality: SheetData = [
    ['Severity', 'Source', 'Code', 'Message', 'Rows', 'Excluded Points'].map(header),
    ...result.dataQualityIssues.map((item) => [text(item.severity), text(item.source), text(item.code), text(item.message), text(item.rowNumbers?.join(', ') ?? ''), item.excludedPoints ?? null]),
  ]
  const sheets: Sheet<Blob>[] = [
    { sheet: 'Dashboard', data: dashboard, stickyRowsCount: 1, columns: sheetColumns([30, 24, 18, 18, 18, 18]),
      images: chartImages.map((image, index) => ({ content: image.content, contentType: 'image/png', width: 580, height: 260, dpi: 96,
        anchor: { row: 16 + index * 16, column: 1 }, title: image.name, description: `${image.name} static Accuracy chart` })) },
    { sheet: 'Summary', data: summary, stickyRowsCount: 1, columns: sheetColumns([34, 18, 18, 18, 18, 18]) },
    { sheet: 'Company Results', data: entitySheet(result.companySummaries, 'company'), stickyRowsCount: 1, columns: sheetColumns([28, 18, 15, 15, 18, 15, 16]) },
    { sheet: 'Product Results', data: entitySheet(result.productSummaries, 'product'), stickyRowsCount: 1, columns: sheetColumns([26, 18, 28, 18, 15, 15, 18, 15, 16]) },
    { sheet: 'Metric Results', data: entitySheet(result.metricSummaries, 'metric'), stickyRowsCount: 1, columns: sheetColumns([10, 34, 18, 15, 15, 18, 15, 16]) },
  ]
  if (includeComparisonDetail) sheets.push({
    sheet: 'Comparison Detail', stickyRowsCount: 1,
    columns: sheetColumns([26, 18, 28, 18, 12, 18, 34, 28, 28, 14, 28, 15, 15]),
    data: [
      ['Company', 'Company ID', 'Product', 'Product ID', 'Metric Scope', 'Metric ID', 'Metric Name', 'Primary Value', 'QA Value', 'Result', 'Reason', 'Points Earned', 'Points Possible'].map(header),
      ...result.comparisonDetails.map((row) => [
        text(row.companyName), text(row.companyId), text(row.productName), text(row.productId), text(row.metricScope), text(row.metricId), text(row.metricName),
        text(displayAccuracyValue(row.primaryValue)), text(displayAccuracyValue(row.qaValue)), text(row.classification), text(row.reasonCode), row.pointsEarned, row.pointsPossible,
      ]),
    ],
  })
  sheets.push({ sheet: 'Data Quality', data: quality, stickyRowsCount: 1, columns: sheetColumns([14, 14, 30, 72, 18, 18]) })
  return { sheets, filename: safeFilename(projectName) }
}

function dataUrlToBlob(dataUrl: string) {
  const [metadata, encoded] = dataUrl.split(','); const bytes = atob(encoded); const data = new Uint8Array(bytes.length)
  for (let index = 0; index < bytes.length; index += 1) data[index] = bytes.charCodeAt(index)
  return new Blob([data], { type: metadata.match(/^data:([^;]+)/u)?.[1] ?? 'image/png' })
}

function drawChart(titleText: string, labels: string[], values: number[], percentage = false) {
  const canvas = document.createElement('canvas'); canvas.width = 1160; canvas.height = 520
  const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas export is unavailable in this browser.')
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#111111'; context.font = 'bold 30px Arial'; context.fillText(titleText, 36, 48)
  const maximum = Math.max(1, ...(percentage ? [100] : values))
  labels.slice(0, 10).forEach((label, index) => {
    const y = 82 + index * 40; const value = values[index] ?? 0
    context.fillStyle = '#444444'; context.font = '18px Arial'; context.fillText(label.slice(0, 36), 36, y + 18)
    context.fillStyle = '#ececec'; context.fillRect(350, y, 690, 24)
    context.fillStyle = value < maximum * 0.5 ? '#e5a400' : '#f5c400'; context.fillRect(350, y, (value / maximum) * 690, 24)
    context.fillStyle = '#111111'; context.fillText(percentage ? `${value.toFixed(5)}%` : String(value), 1055, y + 18)
  })
  return dataUrlToBlob(canvas.toDataURL('image/png'))
}

export function createAccuracyChartImages(result: AccuracyCalculationResult): AccuracyChartImage[] {
  const reason = result.defectReasonCounts.slice(0, 10)
  const bands = [['Below 50%', 0, 50], ['50% to below 75%', 50, 75], ['75% to below 90%', 75, 90], ['90% to 100%', 90, 101]] as const
  return [
    { name: 'Correct versus Defect', content: drawChart('Correct versus Defect', ['Correct', 'Defect'], [result.overall.correct, result.overall.defects]) },
    { name: 'Company Accuracy', content: drawChart('Company Accuracy', result.companySummaries.slice(0, 10).map((item) => item.label), result.companySummaries.slice(0, 10).map((item) => item.accuracy ?? 0), true) },
    { name: 'Metric Accuracy', content: drawChart('Metric Accuracy', result.metricSummaries.slice(0, 10).map((item) => `${item.metricScope} | ${item.label}`), result.metricSummaries.slice(0, 10).map((item) => item.accuracy ?? 0), true) },
    { name: 'Defect Reasons', content: drawChart('Defect Reasons', reason.map((item) => item.reasonCode), reason.map((item) => item.count)) },
    { name: 'Accuracy Distribution', content: drawChart('Product Accuracy Distribution', bands.map((item) => item[0]), bands.map((item) => result.productSummaries.filter((product) => product.accuracy !== null && product.accuracy >= item[1] && product.accuracy < item[2]).length)) },
    { name: 'Missing-product Impact', content: drawChart('Headline versus Matched-only', ['Headline Accuracy', 'Matched-only diagnostic'], [result.overall.accuracy ?? 0, result.matchedOnly.accuracy ?? 0], true) },
  ]
}

export async function downloadAccuracyWorkbook(result: AccuracyCalculationResult, projectName: string, includeComparisonDetail: boolean) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal')
  const workbook = buildAccuracyWorkbook(result, projectName, includeComparisonDetail, createAccuracyChartImages(result))
  const blob = await writeXlsxFile(workbook.sheets).toBlob()
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a')
  anchor.href = url; anchor.download = workbook.filename; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
