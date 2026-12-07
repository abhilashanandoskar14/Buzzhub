export const ACCURACY_SPECIFICATION_VERSION = '1.0.0' as const

export type AccuracySpecificationVersion = typeof ACCURACY_SPECIFICATION_VERSION
export type AccuracySource = 'PRIMARY' | 'QA'
export type MetricScope = 'P' | 'C'
export type AccuracyCellValue = string | number | boolean | Date | null | undefined
export type AccuracyClassification = 'CORRECT' | 'DEFECT' | 'UNSCORABLE'
export type AccuracyRunStatus = 'COMPLETED' | 'REVIEW_REQUIRED' | 'BLOCKED'

export type AccuracyReasonCode =
  | 'MATCH'
  | 'VALUE_CHANGED'
  | 'PRIMARY_MISSING_VALUE'
  | 'QA_MISSING_VALUE'
  | 'MISSING_PRIMARY_PRODUCT'
  | 'PRIMARY_ONLY_PRODUCT'
  | 'MISSING_PRIMARY_COMPANY'
  | 'PRIMARY_ONLY_COMPANY'
  | 'MISSING_PRIMARY_METRIC'
  | 'QA_MISSING_METRIC'
  | 'DUPLICATE_PRODUCT_KEY'
  | 'DUPLICATE_METRIC'
  | 'INVALID_COMPANY_ID'
  | 'INVALID_PRODUCT_ID'
  | 'INCONSISTENT_COMPANY_METRIC'
  | 'AMBIGUOUS_DATE'
  | 'UNSCORABLE'

export type MetricDefinition = {
  key: string
  scope: MetricScope
  metricId: string
  name: string
  sourceColumn: number
}

export type AccuracyInputRow = {
  sourceRow: number
  companyId: string
  companyName: string
  productId: string
  productName: string
  values: Record<string, AccuracyCellValue>
}

export type AccuracySourceStatistics = {
  companies: number
  products: number
  metrics: number
  productMetrics: number
  companyMetrics: number
  sourceRows: number
}

export type AccuracyDataset = {
  source: AccuracySource
  rows: AccuracyInputRow[]
  metrics: MetricDefinition[]
  statistics: AccuracySourceStatistics
}

export type DataQualityIssue = {
  id: string
  code: AccuracyReasonCode
  severity: 'BLOCKING' | 'WARNING'
  source: AccuracySource | 'COMPARISON'
  message: string
  rowNumbers?: number[]
  entityKey?: string
  metricKey?: string
  excludedPoints?: number
}

export type AccuracyCalculationInput = {
  specificationVersion: AccuracySpecificationVersion
  primary: AccuracyDataset
  qa: AccuracyDataset
  parserIssues?: DataQualityIssue[]
}

export type AccuracySummary = {
  correct: number
  defects: number
  eligiblePoints: number
  unscorable: number
  accuracy: number | null
}

export type AccuracyCoverageSummary = {
  matchedProducts: number
  qaProducts: number
  primaryOnlyProducts: number
  qaOnlyProducts: number
  excludedDuplicateProductKeys: number
  percentage: number | null
}

export type AccuracyComparisonRow = {
  id: string
  companyId: string
  companyName: string
  productId: string | null
  productName: string | null
  metricKey: string
  metricScope: MetricScope
  metricId: string
  metricName: string
  primaryValue: AccuracyCellValue
  qaValue: AccuracyCellValue
  classification: AccuracyClassification
  reasonCode: AccuracyReasonCode
  pointsEarned: 0 | 1
  pointsPossible: 0 | 1
  matchedEntity: boolean
}

export type AccuracyEntitySummary = AccuracySummary & {
  key: string
  label: string
  companyId?: string
  companyName?: string
  productId?: string
  productName?: string
  metricId?: string
  metricName?: string
  metricScope?: MetricScope
}

export type AccuracyReasonCount = {
  reasonCode: AccuracyReasonCode
  count: number
  classification: Exclude<AccuracyClassification, 'CORRECT'>
}

export type AccuracyCalculationResult = {
  specificationVersion: AccuracySpecificationVersion
  runStatus: AccuracyRunStatus
  sourceStatistics: { primary: AccuracySourceStatistics; qa: AccuracySourceStatistics }
  metricDefinitions: MetricDefinition[]
  overall: AccuracySummary
  matchedOnly: AccuracySummary
  coverage: AccuracyCoverageSummary
  companySummaries: AccuracyEntitySummary[]
  productSummaries: AccuracyEntitySummary[]
  metricSummaries: AccuracyEntitySummary[]
  comparisonDetails: AccuracyComparisonRow[]
  dataQualityIssues: DataQualityIssue[]
  defectReasonCounts: AccuracyReasonCount[]
}

export type AccuracyFilterState = {
  companyId: string
  productKey: string
  metricKey: string
  metricScope: '' | MetricScope
  classification: '' | AccuracyClassification
  reasonCode: '' | AccuracyReasonCode
  accuracyBand: '' | 'BELOW_50' | '50_TO_75' | '75_TO_90' | '90_TO_100'
  productQuery: string
}

export type FilteredAccuracyView = {
  rows: AccuracyComparisonRow[]
  summary: AccuracySummary
  companySummaries: AccuracyEntitySummary[]
  productSummaries: AccuracyEntitySummary[]
  metricSummaries: AccuracyEntitySummary[]
}
