import { RESEARCH_TAGS, aggregateResearch, buildResearcherReports, displayResearchValue, summarizeResearch, type ResearchComparison, type ResearchResult } from '../engines/researchAnalysis.ts'

type Cell = { value: string | number; fontWeight?: 'bold'; backgroundColor?: string; color?: string; wrap?: boolean }
const safe = (value: unknown) => { const text = value === null || value === undefined ? '' : String(value); return /^[=+\-@]/u.test(text) ? `'${text}` : text }
const cell = (value: unknown): Cell => ({ value: safe(value), wrap: true })
const number = (value: number): Cell => ({ value })
const header = (value: string): Cell => ({ value, fontWeight: 'bold', backgroundColor: '#f5c400', color: '#111111', wrap: true })
const columns = (widths: number[]) => widths.map((width) => ({ width }))

function detail(rows: ResearchComparison[], includePrivate: boolean) {
  const headings = ['Company', 'Company ID', 'Product', 'Product ID', 'Scope', 'Metric', 'Metric ID', 'Subfield', 'Primary Value', 'QA Value', 'Primary Flag', 'QA Flag', 'Primary Researcher', 'QA Researcher', 'Primary Validated', 'QA Validated', 'Primary Updated', 'QA Updated', 'Result', 'Defect Category']
  if (includePrivate) headings.push('Primary Comment', 'QA Comment', 'Primary URL', 'QA URL')
  return [headings.map(header), ...rows.map((row) => {
    const values = [row.companyName, row.companyId, row.productName, row.productId, row.scope, row.metricName, row.metricId, row.subfield,
      displayResearchValue(row.primary), displayResearchValue(row.qa), row.primary?.isFlag ? displayResearchValue(row.primary) : '', row.qa?.isFlag ? displayResearchValue(row.qa) : '',
      row.primary?.note.researcherName || 'Unattributed', row.qa?.note.researcherName || 'Unattributed', row.primary?.note.validated ?? 'Missing', row.qa?.note.validated ?? 'Missing',
      row.primary?.note.updated || 'Unknown', row.qa?.note.updated || 'Unknown', row.status, row.defectCategory]
    if (includePrivate) values.push(row.primary?.note.comment ?? '', row.qa?.note.comment ?? '', row.primary?.note.url ?? '', row.qa?.note.url ?? '')
    return values.map(cell)
  })]
}

export function buildResearchWorkbook(result: ResearchResult, projectName: string, rows: ResearchComparison[], filterDescription: string) {
  const summary = summarizeResearch(rows); const filtered = rows.length !== result.comparisons.length
  const reports = buildResearcherReports(rows, result.researchers, Object.fromEntries(result.reports.map((item) => [item.key, item.tags])))
  const summaryRows = [
    ['Measure', 'Value'].map(header), ['Export scope', filtered ? 'Filtered result' : 'Full result'].map(cell), ['Applied filters', filterDescription || 'None'].map(cell),
    ['Compared subfields', summary.eligible].map((value) => typeof value === 'number' ? number(value) : cell(value)), ['Distinct parent metrics', summary.parentMetrics].map((value) => typeof value === 'number' ? number(value) : cell(value)),
    ['Matches', summary.matches].map((value) => typeof value === 'number' ? number(value) : cell(value)), ['Defects', summary.defects].map((value) => typeof value === 'number' ? number(value) : cell(value)),
    ['Accuracy', summary.accuracy === null ? 'Not available' : `${summary.accuracy.toFixed(2)}%`].map(cell), ['Awaiting QA', summary.awaitingQa].map((value) => typeof value === 'number' ? number(value) : cell(value)),
    ['Unmatched', summary.unmatched].map((value) => typeof value === 'number' ? number(value) : cell(value)), ['Both no data', summary.bothNoData].map((value) => typeof value === 'number' ? number(value) : cell(value)),
  ]
  const researcherHeadings = ['Researcher ID', 'Researcher', ...RESEARCH_TAGS, 'Primary datapoints', 'Validated QA datapoints', 'Compared', 'Matches', 'Defects', 'Primary accuracy', 'QA-associated compared', 'QA-associated defects identified', 'Awaiting QA', 'Unmatched', 'Flags', 'Flag defects', 'Updated from', 'Updated to', 'Most accurate metrics', 'Least accurate metrics', 'Most accurate companies', 'Least accurate companies', 'Most accurate products', 'Least accurate products', 'QA accuracy']
  const researcherRows = [researcherHeadings.map(header), ...reports.map((item) => [item.id || 'Missing', item.name, ...RESEARCH_TAGS.map((tag) => item.tags.includes(tag) ? 'Yes' : ''), item.primaryDatapoints, item.qaValidatedDatapoints, item.eligible, item.matches, item.defects, item.accuracy === null ? 'Not available' : `${item.accuracy.toFixed(2)}%`, item.qaEligible, item.qaDefects, item.awaitingQa, item.unmatched, item.flags, item.flagDefects, item.updatedFrom, item.updatedTo, item.mostAccurateMetrics, item.leastAccurateMetrics, item.mostAccurateCompanies, item.leastAccurateCompanies, item.mostAccurateProducts, item.leastAccurateProducts, item.qaAccuracy].map((value) => typeof value === 'number' ? number(value) : cell(value)))]
  const tagRows = [['Researcher ID', 'Researcher', ...RESEARCH_TAGS].map(header), ...reports.map((item) => [item.id || 'Missing', item.name, ...RESEARCH_TAGS.map((tag) => item.tags.includes(tag) ? 'Yes' : '')].map(cell))]
  const flagCounts = new Map<string, { primary: number; qa: number }>(); for (const row of rows) for (const point of [row.primary, row.qa]) if (point?.isFlag) { const label = displayResearchValue(point); const current = flagCounts.get(label) ?? { primary: 0, qa: 0 }; current[point.source === 'PRIMARY' ? 'primary' : 'qa'] += 1; flagCounts.set(label, current) }
  const flagRows = [['Flag or outcome', 'Primary count', 'QA count', 'Outcome count'].map(header), ...[...flagCounts].map(([label, counts]) => [cell(label), number(counts.primary), number(counts.qa), number(0)]),
    ...['MATCHING_FLAGS', 'FLAG_CHANGED', 'FLAG_TO_VALUE', 'VALUE_TO_FLAG'].map((outcome) => [cell(outcome), number(0), number(0), number(rows.filter((row) => outcome === 'MATCHING_FLAGS' ? row.status === 'MATCH' && row.primary?.isFlag && row.qa?.isFlag : row.defectCategory === outcome).length)]),
    ...result.globalFlags.map((item) => [cell(`${item.scope} global: ${item.value}`), number(item.source === 'PRIMARY' ? 1 : 0), number(item.source === 'QA' ? 1 : 0), number(0)])]
  const qualityRows = [['Issue'].map(header), ...result.issues.map((issue) => [cell(issue)])]
  const methodology = ['Each exported metric subfield is one datapoint; parent Metric IDs are reported separately.', 'Company-scope subfields are reconciled and counted once per company.', 'Only QA notes explicitly marked Validated: Yes are approved references.', 'Matching flags count as correct; flag/value transitions and changed flags are defects.', 'Both no-data and missing records/columns are distinct and excluded from accuracy.', 'Multi-tag group totals can overlap; overall totals deduplicate datapoints.', 'QA accuracy is not available without a subsequent review.', 'Researcher workload is snapshot-based attribution, not complete edit history.', 'Comments and URLs are export-only and never persisted by the tag service.']
  const aggregateRows = (dimension: 'company' | 'product' | 'metric') => [['ID / key', 'Label', 'Datapoints', 'Compared', 'Matches', 'Defects', 'Accuracy', 'Awaiting QA', 'Both no data', 'Unmatched', 'Data quality'].map(header), ...aggregateResearch(rows, dimension).map((item) => [item.key, item.label, item.summary.datapoints, item.summary.eligible, item.summary.matches, item.summary.defects, item.summary.accuracy === null ? 'Not available' : `${item.summary.accuracy.toFixed(2)}%`, item.summary.awaitingQa, item.summary.bothNoData, item.summary.unmatched, item.summary.dataQuality].map((value) => typeof value === 'number' ? number(value) : cell(value)))]
  const dashboardRows = [...summaryRows, [], ['Supporting view', 'Rows'].map(header), ['Company results', aggregateResearch(rows, 'company').length].map((value) => typeof value === 'number' ? number(value) : cell(value)), ['Product results', aggregateResearch(rows, 'product').length].map((value) => typeof value === 'number' ? number(value) : cell(value)), ['Metric results', aggregateResearch(rows, 'metric').length].map((value) => typeof value === 'number' ? number(value) : cell(value))]
  return { filename: `${safe(projectName).replace(/[^\p{L}\p{N}._-]+/gu, '-') || 'analysis'}-${filtered ? 'filtered' : 'full'}-${new Date().toISOString().replace(/[:.]/g, '-')}.xlsx`, sheets: [
    { sheet: 'Dashboard', data: dashboardRows, columns: columns([34, 72]), stickyRowsCount: 1 },
    { sheet: 'Analysis Summary', data: summaryRows, columns: columns([34, 72]), stickyRowsCount: 1 },
    { sheet: 'Company Results', data: aggregateRows('company'), columns: columns(Array(11).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Product Results', data: aggregateRows('product'), columns: columns(Array(11).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Metric Results', data: aggregateRows('metric'), columns: columns(Array(11).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Comparison Detail', data: detail(rows, true), columns: columns(Array(24).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Defect Detail', data: detail(rows.filter((row) => row.status === 'DEFECT'), true), columns: columns(Array(24).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Researcher Summary', data: researcherRows, columns: columns(Array(researcherHeadings.length).fill(20)), stickyRowsCount: 1 },
    { sheet: 'Researcher Tags', data: tagRows, columns: columns(Array(7).fill(22)), stickyRowsCount: 1 },
    { sheet: 'Flag Summary', data: flagRows, columns: columns([48, 18, 18, 18]), stickyRowsCount: 1 },
    { sheet: 'Data Quality', data: qualityRows, columns: columns([100]), stickyRowsCount: 1 },
    { sheet: 'Methodology', data: [['Rule'].map(header), ...methodology.map((item) => [cell(item)])], columns: columns([110]), stickyRowsCount: 1 },
  ] }
}

export async function downloadResearchWorkbook(result: ResearchResult, projectName: string, rows: ResearchComparison[], filterDescription: string) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal'); const workbook = buildResearchWorkbook(result, projectName, rows, filterDescription)
  const blob = await writeXlsxFile(workbook.sheets).toBlob(); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = workbook.filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 0)
}
