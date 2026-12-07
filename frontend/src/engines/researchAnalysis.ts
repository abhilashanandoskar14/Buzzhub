import { canonicalizeAccuracyValue, canonicalValuesEqual, displayAccuracyValue } from './accuracy/normalization.ts'

export const RESEARCH_TAGS = ['Primary Researcher', 'QA Researcher', 'Phone Researcher', 'Analyst Team', 'Methodology Team'] as const
export type ResearchTag = typeof RESEARCH_TAGS[number]
export type ActivityStatus = 'PRIMARY' | 'QA' | 'UNKNOWN'
export type ValidationStatus = 'YES' | 'NO' | 'UNKNOWN'
export type ComparisonStatus = 'MATCH' | 'DEFECT' | 'AWAITING_QA' | 'UNMATCHED' | 'BOTH_NO_DATA' | 'DATA_QUALITY'
export type DefectCategory = 'VALUE_CHANGED' | 'FLAG_CHANGED' | 'FLAG_TO_VALUE' | 'VALUE_TO_FLAG' | 'PRIMARY_NO_DATA' | 'QA_NO_DATA' | ''

export type NoteMetadata = {
  value: string; updated: string; validated: ValidationStatus; activity: ActivityStatus
  researcherId: string; researcherName: string; comment: string; url: string; structuralFlag: boolean
}
export type ResearcherIdentity = { key: string; id: string; name: string; missingId: boolean }
export type ResearchMetric = { key: string; scope: 'C' | 'P'; metricId: string; metricName: string; subfield: string; sourceColumn: number }
export type ResearchPoint = {
  key: string; source: 'PRIMARY' | 'QA'; sourceRow: number; companyId: string; companyName: string
  productId: string; productName: string; metric: ResearchMetric; worksheetValue: unknown; note: NoteMetadata
  isFlag: boolean; conflict: boolean; valueMismatch: boolean
}
export type GlobalFlag = { key: string; source: 'PRIMARY' | 'QA'; scope: 'COMPANY' | 'PRODUCT'; companyId: string; companyName: string; productId: string; productName: string; value: string }
export type ResearchDataset = { source: 'PRIMARY' | 'QA'; points: ResearchPoint[]; metrics: ResearchMetric[]; researchers: ResearcherIdentity[]; globalFlags: GlobalFlag[]; issues: string[] }
export type ResearchComparison = {
  key: string; companyId: string; companyName: string; productId: string; productName: string
  metricId: string; metricName: string; subfield: string; scope: 'C' | 'P'; primary?: ResearchPoint; qa?: ResearchPoint
  status: ComparisonStatus; defectCategory: DefectCategory; pointsPossible: 0 | 1; pointsEarned: 0 | 1
}
export type ResearchSummary = { matches: number; defects: number; eligible: number; accuracy: number | null; awaitingQa: number; unmatched: number; bothNoData: number; dataQuality: number; parentMetrics: number; datapoints: number }
export type ResearchAggregate = { key: string; label: string; summary: ResearchSummary }
export type ResearcherReport = ResearcherIdentity & {
  tags: ResearchTag[]; primaryDatapoints: number; qaValidatedDatapoints: number; eligible: number; matches: number; defects: number
  qaEligible: number; qaDefects: number
  accuracy: number | null; awaitingQa: number; unmatched: number; flags: number; flagDefects: number; updatedFrom: string; updatedTo: string
  mostAccurateMetrics: string; leastAccurateMetrics: string; mostAccurateCompanies: string; leastAccurateCompanies: string
  mostAccurateProducts: string; leastAccurateProducts: string; qaAccuracy: 'Not available — requires a subsequent review'
}
export type ResearchResult = { comparisons: ResearchComparison[]; summary: ResearchSummary; researchers: ResearcherIdentity[]; reports: ResearcherReport[]; globalFlags: GlobalFlag[]; issues: string[] }

const clean = (value: unknown) => value === null || value === undefined ? '' : String(value).normalize('NFKC').trim().replace(/\s+/gu, ' ')
const canonicalKey = (value: string) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US')
const researcherKey = (note: NoteMetadata) => note.researcherId ? `ID:${note.researcherId}` : note.researcherName ? `NAME:${canonicalKey(note.researcherName)}` : 'UNATTRIBUTED'

export function parseResearchNote(text: string): NoteMetadata {
  const normalized = text.replace(/\r\n?/g, '\n')
  const commentMatch = /(?:^|\n)Comment:/u.exec(normalized)
  const urlMatches = [...normalized.matchAll(/(?:^|\n)URL:/gu)]
  const urlMatch = urlMatches.at(-1)
  const metadataEnd = commentMatch?.index ?? urlMatch?.index ?? normalized.length
  const metadata = normalized.slice(0, metadataEnd)
  const fields = ['Value', 'Type', 'Attribute ID', 'Updated', 'Validated', 'Expired', 'Researcher']
  const positions = fields.map((field) => ({ field, index: metadata.search(new RegExp(`(?:^|\\n)${field}:`, 'u')) })).filter((item) => item.index >= 0).sort((a, b) => a.index - b.index)
  const values = new Map<string, string>()
  positions.forEach((item, index) => {
    const start = metadata.indexOf(':', item.index) + 1
    const end = positions[index + 1]?.index ?? metadata.length
    values.set(item.field, metadata.slice(start, end).replace(/^\s*/u, '').replace(/\n$/u, ''))
  })
  const commentStart = commentMatch ? normalized.indexOf(':', commentMatch.index) + 1 : -1
  const commentEnd = urlMatch && urlMatch.index > commentStart ? urlMatch.index : normalized.length
  const comment = commentStart >= 0 ? normalized.slice(commentStart, commentEnd).replace(/^\s*/u, '').replace(/\n$/u, '') : ''
  const urlStart = urlMatch ? normalized.indexOf(':', urlMatch.index) + 1 : -1
  const url = urlStart >= 0 ? normalized.slice(urlStart).replace(/^\s*/u, '') : ''
  const validation = clean(values.get('Validated')).toLocaleLowerCase('en-US')
  const validated: ValidationStatus = validation === 'yes' ? 'YES' : validation === 'no' ? 'NO' : 'UNKNOWN'
  const researcher = clean(values.get('Researcher'))
  const match = /^(\d[\p{L}\p{N}._/-]*)\s+-\s+(.+)$/u.exec(researcher)
  return {
    value: values.get('Value') ?? '', updated: values.get('Updated') ?? '', validated,
    activity: validated === 'YES' ? 'QA' : validated === 'NO' ? 'PRIMARY' : 'UNKNOWN',
    researcherId: match?.[1] ?? '', researcherName: match?.[2]?.trim() ?? (researcher || ''),
    comment, url,
    structuralFlag: canonicalKey(values.get('Type') ?? '') === 'flag' || /^Flagged:\s+\S/iu.test((values.get('Value') ?? '').trim()),
  }
}

export function parseResearchMetric(value: unknown, sourceColumn: number): ResearchMetric | null {
  const header = clean(value)
  const match = /^([CP])\s*\|\s*([\p{L}\p{N}._/-]+)\s+-\s+(.+)$/iu.exec(header)
  if (!match) return null
  const label = match[3].trim(); const [metricName] = label.split(/\s+-\s+/u)
  return { scope: match[1].toUpperCase() as 'C' | 'P', metricId: match[2], metricName, subfield: label,
    key: `${match[1].toUpperCase()}:${match[2]}:${canonicalKey(label)}`, sourceColumn }
}

function parseIdentity(value: unknown, kind: 'company' | 'product') {
  const text = clean(value)
  const match = kind === 'company' ? /^(.*\S)\s+-\s+(\d[\p{L}\p{N}._/-]*)$/u.exec(text) : /^(\d[\p{L}\p{N}._/-]*)\s+-\s+(.+\S)$/u.exec(text)
  return match ? kind === 'company' ? { id: match[2], name: match[1] } : { id: match[1], name: match[2] } : null
}

function worksheetMatchesNote(value: unknown, noteValue: string) {
  if (typeof value === 'boolean') return value ? /^(?:true|yes)$/iu.test(noteValue.trim()) : /^(?:false|no)$/iu.test(noteValue.trim())
  return canonicalValuesEqual(value as never, noteValue)
}

export function parseResearchTable(table: unknown[][], source: 'PRIMARY' | 'QA', notes: Map<string, NoteMetadata> = new Map()): ResearchDataset {
  const issues: string[] = []; const header = table[0] ?? []
  const companyColumn = header.findIndex((item) => /^company$/iu.test(clean(item)))
  const productColumn = header.findIndex((item) => /^product$/iu.test(clean(item)))
  const companyFlagColumn = header.findIndex((item) => /^company global flag$/iu.test(clean(item)))
  const productFlagColumn = header.findIndex((item) => /^product global flag$/iu.test(clean(item)))
  if (companyColumn < 0 || productColumn < 0) issues.push('Company or Product identity header is missing.')
  const metrics = header.map((item, index) => parseResearchMetric(item, index)).filter((item): item is ResearchMetric => Boolean(item))
  if (!metrics.length) issues.push('No valid metric headers were found.')
  const points: ResearchPoint[] = []; const globalFlags: GlobalFlag[] = []
  for (let rowIndex = 1; rowIndex < table.length; rowIndex += 1) {
    const row = table[rowIndex] ?? []; if (!row.some((item) => clean(item))) continue
    const company = parseIdentity(row[companyColumn], 'company'); const product = parseIdentity(row[productColumn], 'product')
    if (!company || !product) { issues.push(`Row ${rowIndex + 1} has an ambiguous or missing Company/Product ID.`); continue }
    for (const metric of metrics) {
      const cellRef = `${columnName(metric.sourceColumn + 1)}${rowIndex + 1}`; const note = notes.get(cellRef) ?? parseResearchNote('')
      const key = metric.scope === 'C' ? `${company.id}\u001f${metric.key}` : `${company.id}\u001f${product.id}\u001f${metric.key}`
      const worksheetValue = row[metric.sourceColumn]; const valueMismatch = Boolean(note.value) && !worksheetMatchesNote(worksheetValue, note.value)
      points.push({ key, source, sourceRow: rowIndex + 1, companyId: company.id, companyName: company.name, productId: metric.scope === 'P' ? product.id : '', productName: metric.scope === 'P' ? product.name : '', metric, worksheetValue, note, isFlag: note.structuralFlag, conflict: false, valueMismatch })
    }
    for (const [scope, index] of [['COMPANY', companyFlagColumn], ['PRODUCT', productFlagColumn]] as const) {
      if (index < 0) continue; const value = clean(row[index]); if (!value || value === '-') continue
      const key = scope === 'COMPANY' ? `${company.id}` : `${company.id}\u001f${product.id}`
      globalFlags.push({ key, source, scope, companyId: company.id, companyName: company.name, productId: scope === 'PRODUCT' ? product.id : '', productName: scope === 'PRODUCT' ? product.name : '', value })
    }
  }
  const reconciled: ResearchPoint[] = []
  for (const [key, entries] of group(points, (item) => item.key)) {
    if (entries.length === 1 || entries[0].metric.scope === 'P') { reconciled.push(...entries); continue }
    const first = entries[0]; const conflict = entries.some((item) => !canonicalValuesEqual(first.worksheetValue as never, item.worksheetValue as never) || researcherKey(first.note) !== researcherKey(item.note) || first.note.validated !== item.note.validated)
    if (conflict) issues.push(`Conflicting repeated company datapoint ${key} requires resolution.`)
    reconciled.push({ ...first, conflict })
  }
  const duplicateProductPoints = [...group(reconciled.filter((item) => item.metric.scope === 'P'), (item) => item.key)].filter(([, items]) => items.length > 1)
  for (const [key, entries] of duplicateProductPoints) { entries.forEach((item) => { item.conflict = true }); issues.push(`Duplicate product datapoint ${key} requires resolution.`) }
  const identities = new Map<string, ResearcherIdentity>()
  for (const point of reconciled) {
    const key = researcherKey(point.note); if (key === 'UNATTRIBUTED') continue
    const existing = identities.get(key)
    if (existing && existing.name !== point.note.researcherName) issues.push(`Researcher identity ${point.note.researcherId || 'without ID'} has conflicting names.`)
    else identities.set(key, { key, id: point.note.researcherId, name: point.note.researcherName, missingId: !point.note.researcherId })
  }
  return { source, points: reconciled, metrics, researchers: [...identities.values()], globalFlags: dedupeFlags(globalFlags, issues), issues }
}

function columnName(column: number) { let value = column; let result = ''; while (value) { value -= 1; result = String.fromCharCode(65 + value % 26) + result; value = Math.floor(value / 26) } return result }
function group<T>(items: T[], key: (item: T) => string) { const result = new Map<string, T[]>(); for (const item of items) result.set(key(item), [...(result.get(key(item)) ?? []), item]); return result }
function dedupeFlags(flags: GlobalFlag[], issues: string[]) { const result: GlobalFlag[] = []; for (const [key, entries] of group(flags, (item) => `${item.scope}:${item.key}`)) { const values = new Set(entries.map((item) => canonicalKey(item.value))); if (values.size > 1) issues.push(`Conflicting repeated global flag ${key}.`); result.push(entries[0]) } return result }
function isNoData(point: ResearchPoint) { const value = canonicalizeAccuracyValue(point.worksheetValue as never); return value.kind === 'blank' || value.kind === 'dash' }

export function calculateResearchAnalysis(primary: ResearchDataset, qa: ResearchDataset, tags: Record<string, ResearchTag[]>): ResearchResult {
  const p = group(primary.points, (item) => item.key); const q = group(qa.points, (item) => item.key); const comparisons: ResearchComparison[] = []
  for (const key of new Set([...p.keys(), ...q.keys()])) {
    const left = p.get(key)?.[0]; const right = q.get(key)?.[0]; const base = right ?? left!
    let status: ComparisonStatus; let defectCategory: DefectCategory = ''; let earned: 0 | 1 = 0; let possible: 0 | 1 = 0
    if (!left || !right) status = 'UNMATCHED'
    else if (right.note.validated !== 'YES') status = 'AWAITING_QA'
    else if (left.conflict || right.conflict || left.valueMismatch || right.valueMismatch) status = 'DATA_QUALITY'
    else if (isNoData(left) && isNoData(right)) status = 'BOTH_NO_DATA'
    else {
      possible = 1
      if (left.isFlag && right.isFlag && canonicalValuesEqual(left.worksheetValue as never, right.worksheetValue as never)) { status = 'MATCH'; earned = 1 }
      else if (!left.isFlag && !right.isFlag && !isNoData(left) && !isNoData(right) && canonicalValuesEqual(left.worksheetValue as never, right.worksheetValue as never)) { status = 'MATCH'; earned = 1 }
      else { status = 'DEFECT'; defectCategory = left.isFlag ? right.isFlag ? 'FLAG_CHANGED' : 'FLAG_TO_VALUE' : right.isFlag ? 'VALUE_TO_FLAG' : isNoData(left) ? 'PRIMARY_NO_DATA' : isNoData(right) ? 'QA_NO_DATA' : 'VALUE_CHANGED' }
    }
    comparisons.push({ key, companyId: base.companyId, companyName: base.companyName, productId: base.productId, productName: base.productName, metricId: base.metric.metricId, metricName: base.metric.metricName, subfield: base.metric.subfield, scope: base.metric.scope, primary: left, qa: right, status, defectCategory, pointsPossible: possible, pointsEarned: earned })
  }
  const researchers = new Map<string, ResearcherIdentity>([['UNATTRIBUTED', { key: 'UNATTRIBUTED', id: '', name: 'Unattributed', missingId: true }]])
  for (const item of [...primary.researchers, ...qa.researchers]) { const existing = researchers.get(item.key); if (!existing) researchers.set(item.key, item) }
  const reports = buildResearcherReports(comparisons, [...researchers.values()], tags)
  return { comparisons, summary: summarizeResearch(comparisons), researchers: [...researchers.values()], reports, globalFlags: [...primary.globalFlags, ...qa.globalFlags], issues: [...primary.issues, ...qa.issues] }
}

export function summarizeResearch(rows: ResearchComparison[]): ResearchSummary {
  const eligible = rows.filter((row) => row.pointsPossible === 1); const matches = eligible.reduce((sum, row) => sum + row.pointsEarned, 0)
  return { matches, defects: eligible.length - matches, eligible: eligible.length, accuracy: eligible.length ? matches / eligible.length * 100 : null,
    awaitingQa: rows.filter((row) => row.status === 'AWAITING_QA').length, unmatched: rows.filter((row) => row.status === 'UNMATCHED').length,
    bothNoData: rows.filter((row) => row.status === 'BOTH_NO_DATA').length, dataQuality: rows.filter((row) => row.status === 'DATA_QUALITY').length,
    parentMetrics: new Set(rows.map((row) => `${row.scope}:${row.metricId}`)).size, datapoints: rows.length }
}

export function aggregateResearch(rows: ResearchComparison[], dimension: 'company' | 'product' | 'metric' | 'scope'): ResearchAggregate[] {
  const grouped = group(rows.filter((row) => dimension !== 'product' || row.scope === 'P'), (row) => {
    if (dimension === 'company') return row.companyId
    if (dimension === 'product') return `${row.companyId}\u001f${row.productId}`
    if (dimension === 'metric') return `${row.scope}\u001f${row.metricId}`
    return row.scope
  })
  return [...grouped].map(([key, groupRows]) => {
    const row = groupRows[0]
    const label = dimension === 'company' ? `${row.companyName} (${row.companyId})`
      : dimension === 'product' ? `${row.productName} (${row.productId})`
      : dimension === 'metric' ? `${row.metricName} (${row.metricId}) · ${row.scope === 'C' ? 'Company' : 'Product'}`
      : row.scope === 'C' ? 'Company scope' : 'Product scope'
    return { key, label, summary: summarizeResearch(groupRows) }
  }).sort((a, b) => (b.summary.accuracy ?? -1) - (a.summary.accuracy ?? -1) || a.label.localeCompare(b.label))
}

export function applyResearcherTagBulk(assignments: Record<string, ResearchTag[]>, researcherKeys: string[], tag: ResearchTag, selected: boolean) {
  const result = { ...assignments }
  for (const key of researcherKeys) {
    const current = result[key] ?? []
    result[key] = selected ? current.includes(tag) ? current : [...current, tag] : current.filter((item) => item !== tag)
  }
  return result
}

export function researcherTagSelection(assignments: Record<string, ResearchTag[]>, researcherKeys: string[], tag: ResearchTag) {
  const selected = researcherKeys.filter((key) => (assignments[key] ?? []).includes(tag)).length
  return { selected, total: researcherKeys.length, checked: researcherKeys.length > 0 && selected === researcherKeys.length, indeterminate: selected > 0 && selected < researcherKeys.length }
}

export function buildResearcherReports(rows: ResearchComparison[], identities: ResearcherIdentity[], tags: Record<string, ResearchTag[]>): ResearcherReport[] {
  return identities.map((identity) => researcherReport(identity, rows, tags[identity.key] ?? []))
}

function researcherReport(identity: ResearcherIdentity, rows: ResearchComparison[], tags: ResearchTag[]): ResearcherReport {
  const p = rows.filter((row) => row.primary?.note.activity === 'PRIMARY' && researcherKey(row.primary.note) === identity.key)
  const q = rows.filter((row) => row.qa?.note.activity === 'QA' && researcherKey(row.qa.note) === identity.key)
  const summary = summarizeResearch(p); const eligible = p.filter((row) => row.pointsPossible); const dates = [...p, ...q].flatMap((row) => [row.primary?.note.updated, row.qa?.note.updated]).filter(Boolean).sort()
  const metricRanks = rankGroups(eligible, (row) => `${row.metricId}: ${row.metricName}`)
  const companyRanks = rankGroups(eligible, (row) => `${row.companyId}: ${row.companyName}`)
  const productRanks = rankGroups(eligible.filter((row) => row.scope === 'P'), (row) => `${row.companyId}/${row.productId}: ${row.productName}`)
  return { ...identity, tags, primaryDatapoints: p.length, qaValidatedDatapoints: q.length,
    eligible: summary.eligible, matches: summary.matches, defects: summary.defects, accuracy: summary.accuracy, awaitingQa: summary.awaitingQa,
    qaEligible: q.filter((row) => row.pointsPossible === 1).length, qaDefects: q.filter((row) => row.status === 'DEFECT').length,
    unmatched: summary.unmatched, flags: p.filter((row) => row.primary?.isFlag).length, flagDefects: p.filter((row) => row.status === 'DEFECT' && (row.primary?.isFlag || row.qa?.isFlag)).length,
    updatedFrom: dates[0] ?? 'Unknown', updatedTo: dates.at(-1) ?? 'Unknown',
    mostAccurateMetrics: metricRanks.most, leastAccurateMetrics: metricRanks.least,
    mostAccurateCompanies: companyRanks.most, leastAccurateCompanies: companyRanks.least,
    mostAccurateProducts: productRanks.most, leastAccurateProducts: productRanks.least,
    qaAccuracy: 'Not available — requires a subsequent review' }
}

function rankGroups(rows: ResearchComparison[], key: (row: ResearchComparison) => string) {
  const ranked = [...group(rows, key)].map(([label, groupRows]) => ({ label, summary: summarizeResearch(groupRows) }))
    .filter((item) => item.summary.accuracy !== null).sort((a, b) => (b.summary.accuracy ?? 0) - (a.summary.accuracy ?? 0) || a.label.localeCompare(b.label))
  if (!ranked.length) return { most: 'Not available', least: 'Not available' }
  const format = (item: typeof ranked[number]) => `${item.label} — ${item.summary.accuracy!.toFixed(2)}% (${item.summary.matches}/${item.summary.eligible}, ${item.summary.defects} defects)`
  const best = ranked[0].summary.accuracy; const worst = ranked.at(-1)!.summary.accuracy
  return { most: ranked.filter((item) => item.summary.accuracy === best).map(format).join('; '), least: ranked.filter((item) => item.summary.accuracy === worst).map(format).join('; ') }
}

export function displayResearchValue(point?: ResearchPoint) { return point ? displayAccuracyValue(point.worksheetValue as never) : 'Missing from upload' }
export function formatResearchAccuracy(value: number | null) { return value === null ? 'Not available' : `${value.toFixed(2)}%` }
