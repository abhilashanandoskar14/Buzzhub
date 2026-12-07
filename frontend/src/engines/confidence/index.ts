import type { ConverterCellValue, ConverterRecord } from '../../services/aiConverterCore.ts'

export const CONFIDENCE_VERSION = '1.0.0'
export const HARD_BLOCK_CAP = 39.99999
export const REVIEW_REASON_CODES = [
  'EVIDENCE_VERIFIED', 'SOURCE_CONFIRMED', 'SOURCE_REPLACED', 'VALUE_CORRECTED',
  'REASONING_UPDATED', 'DUPLICATE_RESOLVED', 'NOT_APPLICABLE_CONFIRMED',
  'CONFLICT_UNRESOLVED', 'INSUFFICIENT_EVIDENCE', 'OTHER',
] as const

export type ConfidenceBand = 'High' | 'Medium' | 'Low' | 'Blocked'
export type DuplicateState = 'UNIQUE' | 'EXACT_DUPLICATE' | 'RESOLVED_CONFLICT' | 'UNRESOLVED_CONFLICT'
export type ReviewAction = 'APPROVE' | 'CORRECT' | 'REJECT'
export type ReviewReasonCode = typeof REVIEW_REASON_CODES[number]
export type ConfidenceReason =
  | 'MISSING_SOURCE' | 'UNSAFE_SOURCE' | 'MISSING_VALUE' | 'AI_BLOCKED'
  | 'UNKNOWN_LABEL' | 'UNSUPPORTED_NOT_APPLICABLE' | 'UNRESOLVED_DUPLICATE'
  | 'INVALID_IDENTITY' | 'MISSING_REASONING' | 'INVALID_CAPTURED'

export type ConfidenceComponents = {
  source: number; value: number; reasoning: number; label: number; captured: number; duplicate: number
}

export type ConfidenceSignals = {
  sourceValid: boolean
  sourcePresent: boolean
  valueUsable: boolean
  reasoningAvailable: boolean
  normalizedLabel: 'HIGH' | 'MEDIUM' | 'LOW' | 'BLOCKED' | 'NOT_APPLICABLE' | 'UNKNOWN'
  capturedValid: boolean
  duplicateState: DuplicateState
  identityValid: boolean
}

export type ConfidenceDecision = {
  action: ReviewAction
  reasonCode: ReviewReasonCode
  note: string
  reviewerUserId: string
  reviewedAt: string
  corrected?: { value?: ConverterCellValue; source?: string; reasoning?: string }
}

export type ConfidencePoint = {
  datapointHash: string
  company: string; companyId: string; productName: string; productId: string
  metric: string; metricId: string
  value: ConverterCellValue; source: string; reasoning: string; captured: ConverterCellValue
  signals: ConfidenceSignals
  components: ConfidenceComponents
  calculatedScore: number
  calculatedBand: ConfidenceBand
  aggregateScore: number
  hardBlocked: boolean
  requiresReview: boolean
  supportedNotApplicable: boolean
  reasons: ConfidenceReason[]
  decision?: ConfidenceDecision
  finalComponents: ConfidenceComponents
  finalScore: number
  finalBand: ConfidenceBand
}

export type ConfidenceRollup = { key: string; label: string; score: number; band: ConfidenceBand; datapoints: number }
export type ConfidenceSummary = {
  score: number; band: ConfidenceBand; totalDatapoints: number
  high: number; medium: number; low: number; blocked: number
  supportedNotApplicable: number; unsupportedNotApplicable: number
  evidenceCoverage: number; reviewCompletionRate: number; overrideRate: number
  duplicateConflicts: number; missingSource: number; missingReasoning: number; missingCaptured: number
}
export type ConfidenceResult = {
  version: typeof CONFIDENCE_VERSION
  points: ConfidencePoint[]
  summary: ConfidenceSummary
  companyRollups: ConfidenceRollup[]
  productRollups: ConfidenceRollup[]
  metricRollups: ConfidenceRollup[]
  projectRollup: ConfidenceRollup
}

function canonicalText(value: unknown) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

export function normalizeConfidenceLabel(value: string) {
  const label = canonicalText(value).toLocaleUpperCase().replace(/[\s-]+/gu, '_')
  if (label === 'HIGH' || label === 'MEDIUM' || label === 'LOW' || label === 'BLOCKED') return label
  if (['NOT_APPLICABLE', 'NOTAPPLICABLE', 'N/A', 'NA'].includes(label)) return 'NOT_APPLICABLE'
  return 'UNKNOWN'
}

export function isUsableConfidenceValue(value: ConverterCellValue) {
  if (value === 0) return true
  const text = canonicalText(value)
  return Boolean(text) && text.toLocaleLowerCase() !== 'initial research needed'
}

export function isSafeEvidenceUrl(value: string) {
  if (!value || value.length > 2048 || /\s/u.test(value)) return false
  try { const url = new URL(value); return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname) && !url.username && !url.password } catch { return false }
}

export function isValidCaptured(value: ConverterCellValue) {
  if (value instanceof Date) return Number.isFinite(value.getTime())
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(text)) return false
  return Number.isFinite(Date.parse(text))
}

// Small synchronous SHA-256 implementation keeps opaque identities deterministic without browser persistence.
export function sha256(value: string) {
  const bytes = new TextEncoder().encode(value)
  const words: number[] = []
  const bitLength = bytes.length * 8
  for (const byte of bytes) words.push(byte)
  words.push(0x80)
  while (words.length % 64 !== 56) words.push(0)
  for (let i = 7; i >= 0; i -= 1) words.push(i < 4 ? (bitLength >>> (i * 8)) & 255 : 0)
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]
  const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let offset = 0; offset < words.length; offset += 64) {
    const w = new Array<number>(64)
    for (let i = 0; i < 16; i += 1) w[i] = (words[offset+i*4]<<24)|(words[offset+i*4+1]<<16)|(words[offset+i*4+2]<<8)|words[offset+i*4+3]
    for (let i = 16; i < 64; i += 1) { const s0=rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3); const s1=rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10); w[i]=(w[i-16]+s0+w[i-7]+s1)|0 }
    let [a,b,c,d,e,f,g,hh]=h
    for (let i=0;i<64;i+=1) { const s1=rotr(e,6)^rotr(e,11)^rotr(e,25); const ch=(e&f)^(~e&g); const t1=(hh+s1+ch+k[i]+w[i])|0; const s0=rotr(a,2)^rotr(a,13)^rotr(a,22); const maj=(a&b)^(a&c)^(b&c); const t2=(s0+maj)|0; hh=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0 }
    h[0]=(h[0]+a)|0;h[1]=(h[1]+b)|0;h[2]=(h[2]+c)|0;h[3]=(h[3]+d)|0;h[4]=(h[4]+e)|0;h[5]=(h[5]+f)|0;h[6]=(h[6]+g)|0;h[7]=(h[7]+hh)|0
  }
  return h.map(n => (n>>>0).toString(16).padStart(8,'0')).join('')
}

export function createDatapointHash(companyId: string, productId: string, metric: string) {
  return sha256(`${canonicalText(companyId)}\u001f${canonicalText(productId)}\u001f${canonicalText(metric).toLocaleLowerCase()}`)
}

function identityValid(record: Pick<ConverterRecord, 'companyId'|'productId'|'metric'>) {
  return Boolean(canonicalText(record.companyId) && canonicalText(record.productId) && canonicalText(record.metric))
}

function scoreBand(score: number, hardBlocked = false): ConfidenceBand {
  if (hardBlocked || score < 40) return 'Blocked'
  if (score < 60) return 'Low'
  if (score < 80) return 'Medium'
  return 'High'
}
export const confidenceBand = scoreBand
export const formatConfidence = (score: number) => `${score.toFixed(5)}%`

export function scoreConfidenceRecord(record: ConverterRecord, duplicateState: DuplicateState = 'UNIQUE'): ConfidencePoint {
  const sourcePresent = Boolean(canonicalText(record.source)); const sourceValid = isSafeEvidenceUrl(record.source)
  const valueUsable = isUsableConfidenceValue(record.value); const reasoningAvailable = Boolean(canonicalText(record.reasoning))
  const normalizedLabel = normalizeConfidenceLabel(record.confidence)
  const capturedValid = isValidCaptured(record.captured); const validIdentity = identityValid(record)
  const supportedNA = normalizedLabel === 'NOT_APPLICABLE' && sourceValid && reasoningAvailable && duplicateState !== 'UNRESOLVED_CONFLICT' && validIdentity
  const signals: ConfidenceSignals = { sourceValid, sourcePresent, valueUsable, reasoningAvailable, normalizedLabel, capturedValid, duplicateState, identityValid: validIdentity }
  const components: ConfidenceComponents = { source: sourceValid ? 30 : 0, value: valueUsable ? 20 : 0, reasoning: reasoningAvailable ? 20 : 0,
    label: normalizedLabel === 'HIGH' ? 15 : normalizedLabel === 'MEDIUM' ? 10 : normalizedLabel === 'LOW' ? 5 : 0,
    captured: capturedValid ? 10 : 0, duplicate: duplicateState === 'UNRESOLVED_CONFLICT' ? 0 : duplicateState === 'RESOLVED_CONFLICT' ? 2.5 : 5 }
  const reasons: ConfidenceReason[] = []
  if (!sourceValid) reasons.push(sourcePresent ? 'UNSAFE_SOURCE' : 'MISSING_SOURCE')
  if (!valueUsable && normalizedLabel !== 'NOT_APPLICABLE') reasons.push('MISSING_VALUE')
  if (!reasoningAvailable) reasons.push('MISSING_REASONING')
  if (normalizedLabel === 'BLOCKED') reasons.push('AI_BLOCKED')
  if (normalizedLabel === 'UNKNOWN') reasons.push('UNKNOWN_LABEL')
  if (normalizedLabel === 'NOT_APPLICABLE' && !supportedNA) reasons.push('UNSUPPORTED_NOT_APPLICABLE')
  if (!capturedValid) reasons.push('INVALID_CAPTURED')
  if (duplicateState === 'UNRESOLVED_CONFLICT') reasons.push('UNRESOLVED_DUPLICATE')
  if (!validIdentity) reasons.push('INVALID_IDENTITY')
  const hardBlocked = reasons.some(reason => ['MISSING_SOURCE','UNSAFE_SOURCE','MISSING_VALUE','AI_BLOCKED','UNSUPPORTED_NOT_APPLICABLE','UNRESOLVED_DUPLICATE','INVALID_IDENTITY'].includes(reason))
  const raw = supportedNA ? 100 : Object.values(components).reduce((sum, value) => sum + value, 0)
  const calculatedScore = hardBlocked ? Math.min(raw, HARD_BLOCK_CAP) : raw
  const calculatedBand = scoreBand(calculatedScore, hardBlocked)
  return { datapointHash: createDatapointHash(record.companyId, record.productId, record.metric), company: record.company, companyId: record.companyId,
    productName: record.productName, productId: record.productId, metric: record.metric, metricId: record.metricId, value: record.value,
    source: record.source, reasoning: record.reasoning, captured: record.captured, signals, components, calculatedScore, calculatedBand,
    aggregateScore: hardBlocked ? 0 : calculatedScore, hardBlocked, requiresReview: hardBlocked || normalizedLabel === 'UNKNOWN',
    supportedNotApplicable: supportedNA, reasons, finalComponents: components, finalScore: hardBlocked ? 0 : calculatedScore,
    finalBand: hardBlocked ? 'Blocked' : calculatedBand }
}

function comparable(record: ConverterRecord) {
  return JSON.stringify([record.value instanceof Date ? record.value.toISOString() : record.value, canonicalText(record.source), canonicalText(record.reasoning), normalizeConfidenceLabel(record.confidence), record.captured instanceof Date ? record.captured.toISOString() : canonicalText(record.captured)])
}

export function isExactConfidenceDuplicate(records: ConverterRecord[]) {
  return records.length > 1 && new Set(records.map(comparable)).size === 1
}

export function buildConfidencePoints(records: ConverterRecord[], resolutions: Record<string, number> = {}) {
  const groups = new Map<string, ConverterRecord[]>()
  for (const record of records) { const hash=createDatapointHash(record.companyId,record.productId,record.metric); groups.set(hash,[...(groups.get(hash)??[]),record]) }
  return [...groups.values()].map(group => {
    if (group.length === 1) return scoreConfidenceRecord(group[0], 'UNIQUE')
    if (new Set(group.map(comparable)).size === 1) return scoreConfidenceRecord(group[0], 'EXACT_DUPLICATE')
    const selected = group.find(record => record.sourceRow === resolutions[createDatapointHash(record.companyId,record.productId,record.metric)])
    return scoreConfidenceRecord(selected ?? group[0], selected ? 'RESOLVED_CONFLICT' : 'UNRESOLVED_CONFLICT')
  })
}

export function sanitizeReviewNote(value: string) {
  const clean = [...value].filter(character => { const code=character.charCodeAt(0); return !(code<=8||code===11||code===12||(code>=14&&code<=31)||code===127) }).join('').trim()
  if (clean.length > 500) throw new Error('Review notes are limited to 500 characters.')
  return clean
}

export function applyConfidenceReview(point: ConfidencePoint, input: { action: ReviewAction; reasonCode: string; note?: string; reviewerUserId: string; reviewedAt: string; corrected?: ConfidenceDecision['corrected'] }) {
  if (!REVIEW_REASON_CODES.includes(input.reasonCode as ReviewReasonCode)) throw new Error('Choose an approved review reason.')
  if (!input.reviewerUserId || !Number.isFinite(Date.parse(input.reviewedAt))) throw new Error('Reviewer identity and timestamp are required.')
  const decision: ConfidenceDecision = { action: input.action, reasonCode: input.reasonCode as ReviewReasonCode, note: sanitizeReviewNote(input.note ?? ''), reviewerUserId: input.reviewerUserId, reviewedAt: input.reviewedAt, corrected: input.corrected }
  if (input.action === 'CORRECT' && (!input.corrected || !Object.keys(input.corrected).length)) throw new Error('A correction must change Value, Source or Reasoning.')
  if (input.action !== 'CORRECT' && input.corrected) throw new Error('Only Correct may include corrected fields.')
  if (input.action === 'REJECT') return { ...point, decision, finalScore: 0, finalBand: 'Blocked' as const, aggregateScore: 0 }
  if (input.action === 'APPROVE') return { ...point, decision, finalComponents: point.components, finalScore: point.hardBlocked ? 0 : point.calculatedScore, finalBand: point.hardBlocked ? 'Blocked' as const : point.calculatedBand, aggregateScore: point.hardBlocked ? 0 : point.calculatedScore }
  const correctedRecord: ConverterRecord = { sourceRow: 0, company: point.company, companyId: point.companyId, productName: point.productName, productId: point.productId,
    metric: point.metric, metricId: point.metricId, value: input.corrected?.value ?? point.value, source: input.corrected?.source ?? point.source,
    reasoning: input.corrected?.reasoning ?? point.reasoning, confidence: point.signals.normalizedLabel, captured: point.captured,
    capturedTimestamp: null, reviewStatus: '', blocked: '', dataType: '', tier: '' }
  const recalculated = scoreConfidenceRecord(correctedRecord, point.signals.duplicateState === 'UNRESOLVED_CONFLICT' ? 'RESOLVED_CONFLICT' : point.signals.duplicateState)
  return { ...point, decision, finalComponents: recalculated.components, finalScore: recalculated.hardBlocked ? 0 : recalculated.calculatedScore,
    finalBand: recalculated.hardBlocked ? 'Blocked' as const : recalculated.calculatedBand, aggregateScore: recalculated.hardBlocked ? 0 : recalculated.calculatedScore }
}

function rollup(points: ConfidencePoint[], key: (point: ConfidencePoint)=>string, label: (point: ConfidencePoint)=>string) {
  const groups = new Map<string, {label:string; points:ConfidencePoint[]}>()
  for (const point of points) { const id=key(point); const current=groups.get(id); if(current) current.points.push(point); else groups.set(id,{label:label(point),points:[point]}) }
  return [...groups.entries()].map(([id, group]) => { const score=group.points.reduce((sum,p)=>sum+p.finalScore,0)/group.points.length; return {key:id,label:group.label,score,band:scoreBand(score),datapoints:group.points.length} }).sort((a,b)=>a.score-b.score||a.label.localeCompare(b.label))
}

export function summarizeConfidence(points: ConfidencePoint[]): ConfidenceResult {
  const total=points.length; const score=total?points.reduce((sum,p)=>sum+p.finalScore,0)/total:0
  const count=(band:ConfidenceBand)=>points.filter(p=>p.finalBand===band).length
  const pct=(n:number)=>total?n/total*100:0
  const summary:ConfidenceSummary={score,band:scoreBand(score),totalDatapoints:total,high:count('High'),medium:count('Medium'),low:count('Low'),blocked:count('Blocked'),
    supportedNotApplicable:points.filter(p=>p.supportedNotApplicable).length, unsupportedNotApplicable:points.filter(p=>p.reasons.includes('UNSUPPORTED_NOT_APPLICABLE')).length,
    evidenceCoverage:pct(points.filter(p=>p.signals.sourceValid).length),reviewCompletionRate:pct(points.filter(p=>p.decision).length),
    overrideRate:pct(points.filter(p=>p.decision&&(p.decision.action!=='APPROVE'||p.finalScore!==p.calculatedScore)).length),
    duplicateConflicts:points.filter(p=>['RESOLVED_CONFLICT','UNRESOLVED_CONFLICT'].includes(p.signals.duplicateState)).length,
    missingSource:points.filter(p=>!p.signals.sourceValid).length,missingReasoning:points.filter(p=>!p.signals.reasoningAvailable).length,missingCaptured:points.filter(p=>!p.signals.capturedValid).length}
  const companyRollups=rollup(points,p=>p.companyId,p=>p.company); const productRollups=rollup(points,p=>`${p.companyId}\u001f${p.productId}`,p=>p.productName); const metricRollups=rollup(points,p=>p.metricId||p.metric,p=>p.metric)
  return {version:CONFIDENCE_VERSION,points,summary,companyRollups,productRollups,metricRollups,projectRollup:{key:'project',label:'Current project',score,band:scoreBand(score),datapoints:total}}
}

export function calculateConfidence(records: ConverterRecord[], resolutions: Record<string,number> = {}) { return summarizeConfidence(buildConfidencePoints(records,resolutions)) }
