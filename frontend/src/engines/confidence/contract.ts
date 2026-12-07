export type ConfidenceSpecificationVersion = string

export type ConfidenceEvidenceInput = {
  sourceId: string
  sourceReference: string
  excerpt: string | null
  observedAt: string | null
}

export type ConfidenceFieldInput = {
  recordId: string
  fieldId: string
  extractedValue: unknown
  sourceProvidedConfidence: number | null
  evidence: ConfidenceEvidenceInput[]
}

export type ConfidenceComponentResult = {
  componentId: string
  value: number | null
  reasonCodes: string[]
}

export type ConfidenceFieldResult = {
  recordId: string
  fieldId: string
  score: number | null
  band: 'High' | 'Medium' | 'Low' | 'Blocked'
  components: ConfidenceComponentResult[]
}

export type ConfidenceCalculationResult = {
  specificationVersion: ConfidenceSpecificationVersion
  fields: ConfidenceFieldResult[]
  projectScore: number | null
}

// Scoring logic is intentionally absent until the business formula, thresholds
// and anonymized golden examples are approved.
