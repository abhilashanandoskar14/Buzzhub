import {
  ACCURACY_SPECIFICATION_VERSION,
  type AccuracyCalculationInput, type AccuracyCalculationResult, type AccuracyClassification,
  type AccuracyComparisonRow, type AccuracyDataset, type AccuracyEntitySummary, type AccuracyInputRow,
  type AccuracyReasonCode, type AccuracySummary, type DataQualityIssue, type MetricDefinition,
} from './contract'
import { canonicalizeAccuracyValue, compareAccuracyValues } from './normalization'

const productKey = (row: Pick<AccuracyInputRow, 'companyId' | 'productId'>) => `${row.companyId}\u001f${row.productId}`

export function summarizeAccuracyRows(rows: AccuracyComparisonRow[]): AccuracySummary {
  const eligible = rows.filter((row) => row.pointsPossible === 1)
  const correct = eligible.reduce((total, row) => total + row.pointsEarned, 0)
  return {
    correct,
    defects: eligible.length - correct,
    eligiblePoints: eligible.length,
    unscorable: rows.length - eligible.length,
    accuracy: eligible.length ? (correct / eligible.length) * 100 : null,
  }
}

function indexRows(dataset: AccuracyDataset) {
  const map = new Map<string, AccuracyInputRow[]>()
  for (const row of dataset.rows) map.set(productKey(row), [...(map.get(productKey(row)) ?? []), row])
  return map
}

function indexCompanies(dataset: AccuracyDataset) {
  const map = new Map<string, AccuracyInputRow[]>()
  for (const row of dataset.rows) map.set(row.companyId, [...(map.get(row.companyId) ?? []), row])
  return map
}

function metricIndex(dataset: AccuracyDataset) {
  const map = new Map<string, MetricDefinition[]>()
  for (const metric of dataset.metrics) map.set(metric.key, [...(map.get(metric.key) ?? []), metric])
  return map
}

const orderedUnion = <T,>(left: T[], right: T[]) => [...new Set([...left, ...right])]

function addIssue(issues: DataQualityIssue[], issue: Omit<DataQualityIssue, 'id'>) {
  issues.push({ ...issue, id: `DQ-${String(issues.length + 1).padStart(4, '0')}` })
}

function makeRow(sequence: number, identity: {
  companyId: string; companyName: string; productId: string | null; productName: string | null
}, metric: MetricDefinition, primaryValue: AccuracyComparisonRow['primaryValue'], qaValue: AccuracyComparisonRow['qaValue'],
classification: AccuracyClassification, reasonCode: AccuracyReasonCode, matchedEntity: boolean): AccuracyComparisonRow {
  return {
    id: `CMP-${String(sequence).padStart(6, '0')}`, ...identity,
    metricKey: metric.key, metricScope: metric.scope, metricId: metric.metricId, metricName: metric.name,
    primaryValue, qaValue, classification, reasonCode,
    pointsEarned: classification === 'CORRECT' ? 1 : 0,
    pointsPossible: classification === 'UNSCORABLE' ? 0 : 1,
    matchedEntity,
  }
}

function metricUnion(primary: AccuracyDataset, qa: AccuracyDataset, issues: DataQualityIssue[]) {
  const primaryIndex = metricIndex(primary); const qaIndex = metricIndex(qa)
  const keys = orderedUnion(primary.metrics.map((item) => item.key), qa.metrics.map((item) => item.key))
  const metrics: MetricDefinition[] = []
  for (const key of keys) {
    const p = primaryIndex.get(key) ?? []; const q = qaIndex.get(key) ?? []
    if (p.length > 1 || q.length > 1) {
      addIssue(issues, {
        code: 'DUPLICATE_METRIC', severity: 'BLOCKING', source: p.length > 1 ? 'PRIMARY' : 'QA',
        message: 'A metric scope and ID appears more than once. Duplicate metric columns must be corrected before scoring.', metricKey: key,
      })
    } else {
      metrics.push(q[0] ?? p[0])
      if (!p.length && q.length) addIssue(issues, {
        code: 'MISSING_PRIMARY_METRIC', severity: 'WARNING', source: 'PRIMARY', metricKey: key,
        message: 'A QA metric header is missing from Primary. Populated QA points for this metric are defects.',
      })
      if (!q.length && p.length) addIssue(issues, {
        code: 'QA_MISSING_METRIC', severity: 'WARNING', source: 'QA', metricKey: key,
        message: 'A Primary metric header is missing from QA. Points for this metric are unscorable.',
      })
    }
  }
  return { metrics, primaryIndex, qaIndex }
}

function duplicateIssues(dataset: AccuracyDataset, rows: Map<string, AccuracyInputRow[]>, issues: DataQualityIssue[]) {
  const duplicateKeys = new Set<string>()
  for (const [key, entries] of rows) {
    if (entries.length < 2) continue
    duplicateKeys.add(key)
    addIssue(issues, {
      code: 'DUPLICATE_PRODUCT_KEY', severity: 'WARNING', source: dataset.source,
      message: 'A Company ID and Product ID key appears on multiple rows. That product is excluded from scoring.',
      rowNumbers: entries.map((row) => row.sourceRow), entityKey: key,
    })
  }
  return duplicateKeys
}

function identityFromRows(primary: AccuracyInputRow[] | undefined, qa: AccuracyInputRow[] | undefined) {
  const preferred = qa?.[0] ?? primary?.[0]
  return {
    companyId: preferred?.companyId ?? '', companyName: qa?.[0]?.companyName ?? primary?.[0]?.companyName ?? '',
    productId: preferred?.productId ?? null, productName: qa?.[0]?.productName ?? primary?.[0]?.productName ?? null,
  }
}

function canonicalCompanyValue(rows: AccuracyInputRow[], metricKey: string) {
  const values = rows.map((row) => row.values[metricKey]); const first = canonicalizeAccuracyValue(values[0])
  const consistent = values.every((value) => {
    const next = canonicalizeAccuracyValue(value)
    if (first.kind !== next.kind) return false
    if (first.kind === 'number' && next.kind === 'number') return first.value === next.value && first.unit === next.unit
    if ('value' in first && 'value' in next) return first.value === next.value
    return first.display === next.display
  })
  return { consistent, value: values[0] }
}

function aggregate(rows: AccuracyComparisonRow[], keyFor: (row: AccuracyComparisonRow) => string,
labelFor: (row: AccuracyComparisonRow) => string, fieldsFor: (row: AccuracyComparisonRow) => Partial<AccuracyEntitySummary>) {
  const grouped = new Map<string, AccuracyComparisonRow[]>()
  for (const row of rows) grouped.set(keyFor(row), [...(grouped.get(keyFor(row)) ?? []), row])
  return [...grouped.entries()].map(([key, entries]) => ({ key, label: labelFor(entries[0]), ...fieldsFor(entries[0]), ...summarizeAccuracyRows(entries) }))
    .sort((left, right) => (left.accuracy ?? Number.POSITIVE_INFINITY) - (right.accuracy ?? Number.POSITIVE_INFINITY) || left.label.localeCompare(right.label))
}

export function calculateAccuracy(input: AccuracyCalculationInput): AccuracyCalculationResult {
  if (input.specificationVersion !== ACCURACY_SPECIFICATION_VERSION) throw new Error('Unsupported Accuracy specification version.')
  const issues = [...(input.parserIssues ?? [])]
  const pRows = indexRows(input.primary); const qRows = indexRows(input.qa)
  const pCompanies = indexCompanies(input.primary); const qCompanies = indexCompanies(input.qa)
  const pDuplicates = duplicateIssues(input.primary, pRows, issues); const qDuplicates = duplicateIssues(input.qa, qRows, issues)
  const { metrics, primaryIndex: pMetrics, qaIndex: qMetrics } = metricUnion(input.primary, input.qa, issues)
  const comparisons: AccuracyComparisonRow[] = []; let sequence = 0

  for (const key of orderedUnion([...pRows.keys()], [...qRows.keys()]).sort()) {
    const p = pRows.get(key); const q = qRows.get(key); const identity = identityFromRows(p, q)
    const matched = Boolean(p && q); const duplicate = pDuplicates.has(key) || qDuplicates.has(key)
    for (const metric of metrics.filter((item) => item.scope === 'P')) {
      sequence += 1
      if (duplicate) comparisons.push(makeRow(sequence, identity, metric, undefined, undefined, 'UNSCORABLE', 'DUPLICATE_PRODUCT_KEY', matched))
      else if (!qMetrics.has(metric.key)) comparisons.push(makeRow(sequence, identity, metric, p?.[0]?.values[metric.key], undefined, 'UNSCORABLE', 'QA_MISSING_METRIC', matched))
      else if (!p) comparisons.push(makeRow(sequence, identity, metric, undefined, q?.[0]?.values[metric.key], 'DEFECT', 'MISSING_PRIMARY_PRODUCT', false))
      else if (!q) comparisons.push(makeRow(sequence, identity, metric, p[0].values[metric.key], undefined, 'DEFECT', 'PRIMARY_ONLY_PRODUCT', false))
      else if (!pMetrics.has(metric.key)) {
        const qaValue = q[0].values[metric.key]; const qaBlank = canonicalizeAccuracyValue(qaValue).kind === 'blank'
        comparisons.push(makeRow(sequence, identity, metric, undefined, qaValue, qaBlank ? 'UNSCORABLE' : 'DEFECT', qaBlank ? 'QA_MISSING_VALUE' : 'MISSING_PRIMARY_METRIC', true))
      } else {
        const primaryValue = p[0].values[metric.key]; const qaValue = q[0].values[metric.key]
        const outcome = compareAccuracyValues(primaryValue, qaValue)
        if (outcome.reasonCode === 'AMBIGUOUS_DATE') addIssue(issues, {
          code: 'AMBIGUOUS_DATE', severity: 'WARNING', source: 'COMPARISON', entityKey: key, metricKey: metric.key, excludedPoints: 1,
          message: 'A numeric date could not be resolved without guessing day and month, so the point was excluded.',
        })
        comparisons.push(makeRow(sequence, identity, metric, primaryValue, qaValue, outcome.classification, outcome.reasonCode, true))
      }
    }
  }

  for (const key of orderedUnion([...pCompanies.keys()], [...qCompanies.keys()]).sort()) {
    const p = pCompanies.get(key); const q = qCompanies.get(key); const matched = Boolean(p && q)
    const identity = { companyId: key, companyName: q?.[0]?.companyName ?? p?.[0]?.companyName ?? '', productId: null, productName: null }
    for (const metric of metrics.filter((item) => item.scope === 'C')) {
      sequence += 1
      if (!qMetrics.has(metric.key)) comparisons.push(makeRow(sequence, identity, metric, p ? canonicalCompanyValue(p, metric.key).value : undefined, undefined, 'UNSCORABLE', 'QA_MISSING_METRIC', matched))
      else if (!p) comparisons.push(makeRow(sequence, identity, metric, undefined, q ? canonicalCompanyValue(q, metric.key).value : undefined, 'DEFECT', 'MISSING_PRIMARY_COMPANY', false))
      else if (!q) comparisons.push(makeRow(sequence, identity, metric, canonicalCompanyValue(p, metric.key).value, undefined, 'DEFECT', 'PRIMARY_ONLY_COMPANY', false))
      else if (!pMetrics.has(metric.key)) {
        const qaValue = canonicalCompanyValue(q, metric.key).value; const qaBlank = canonicalizeAccuracyValue(qaValue).kind === 'blank'
        comparisons.push(makeRow(sequence, identity, metric, undefined, qaValue, qaBlank ? 'UNSCORABLE' : 'DEFECT', qaBlank ? 'QA_MISSING_VALUE' : 'MISSING_PRIMARY_METRIC', true))
      } else {
        const primaryValue = canonicalCompanyValue(p, metric.key); const qaValue = canonicalCompanyValue(q, metric.key)
        if (!primaryValue.consistent || !qaValue.consistent) {
          addIssue(issues, {
            code: 'INCONSISTENT_COMPANY_METRIC', severity: 'WARNING', source: !primaryValue.consistent ? 'PRIMARY' : 'QA',
            message: 'A company metric has inconsistent values across that company’s product rows and was excluded.',
            entityKey: key, metricKey: metric.key, excludedPoints: 1,
          })
          comparisons.push(makeRow(sequence, identity, metric, primaryValue.value, qaValue.value, 'UNSCORABLE', 'INCONSISTENT_COMPANY_METRIC', matched))
        } else {
          const outcome = compareAccuracyValues(primaryValue.value, qaValue.value)
          if (outcome.reasonCode === 'AMBIGUOUS_DATE') addIssue(issues, {
            code: 'AMBIGUOUS_DATE', severity: 'WARNING', source: 'COMPARISON', entityKey: key, metricKey: metric.key, excludedPoints: 1,
            message: 'A numeric date could not be resolved without guessing day and month, so the point was excluded.',
          })
          comparisons.push(makeRow(sequence, identity, metric, primaryValue.value, qaValue.value, outcome.classification, outcome.reasonCode, matched))
        }
      }
    }
  }

  for (const issue of issues) if (issue.code === 'DUPLICATE_PRODUCT_KEY' && issue.entityKey) {
    issue.excludedPoints = comparisons.filter((row) => `${row.companyId}\u001f${row.productId ?? ''}` === issue.entityKey && row.reasonCode === 'DUPLICATE_PRODUCT_KEY').length
  }

  const companySummaries = aggregate(comparisons, (row) => row.companyId, (row) => row.companyName || row.companyId,
    (row) => ({ companyId: row.companyId, companyName: row.companyName }))
  const productSummaries = aggregate(comparisons.filter((row) => row.metricScope === 'P'),
    (row) => `${row.companyId}\u001f${row.productId ?? ''}`, (row) => row.productName || row.productId || 'Unknown product',
    (row) => ({ companyId: row.companyId, companyName: row.companyName, productId: row.productId ?? '', productName: row.productName ?? '' }))
  const metricSummaries = aggregate(comparisons, (row) => row.metricKey, (row) => row.metricName,
    (row) => ({ metricId: row.metricId, metricName: row.metricName, metricScope: row.metricScope }))
  const pKeys = new Set(pRows.keys()); const qKeys = new Set(qRows.keys()); const matchedKeys = [...qKeys].filter((key) => pKeys.has(key))
  const reasonMap = new Map<string, number>()
  for (const row of comparisons) if (row.classification !== 'CORRECT') {
    const key = `${row.classification}\u001f${row.reasonCode}`; reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1)
  }
  const defectReasonCounts = [...reasonMap.entries()].map(([key, count]) => {
    const [classification, reasonCode] = key.split('\u001f')
    return { classification: classification as Exclude<AccuracyClassification, 'CORRECT'>, reasonCode: reasonCode as AccuracyReasonCode, count }
  }).sort((left, right) => right.count - left.count || left.reasonCode.localeCompare(right.reasonCode))
  const blocking = issues.some((issue) => issue.severity === 'BLOCKING')
  return {
    specificationVersion: ACCURACY_SPECIFICATION_VERSION,
    runStatus: blocking ? 'BLOCKED' : issues.length || comparisons.some((row) => row.classification === 'UNSCORABLE') ? 'REVIEW_REQUIRED' : 'COMPLETED',
    sourceStatistics: { primary: input.primary.statistics, qa: input.qa.statistics }, metricDefinitions: metrics,
    overall: summarizeAccuracyRows(comparisons), matchedOnly: summarizeAccuracyRows(comparisons.filter((row) => row.matchedEntity)),
    coverage: {
      matchedProducts: matchedKeys.length, qaProducts: qKeys.size,
      primaryOnlyProducts: [...pKeys].filter((key) => !qKeys.has(key)).length,
      qaOnlyProducts: [...qKeys].filter((key) => !pKeys.has(key)).length,
      excludedDuplicateProductKeys: new Set([...pDuplicates, ...qDuplicates]).size,
      percentage: qKeys.size ? (matchedKeys.length / qKeys.size) * 100 : null,
    },
    companySummaries, productSummaries, metricSummaries, comparisonDetails: comparisons,
    dataQualityIssues: issues, defectReasonCounts,
  }
}
