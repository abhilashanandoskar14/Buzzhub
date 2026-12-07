import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const engine = await import('../src/engines/confidence/index.ts')
const record = (overrides = {}) => ({ sourceRow: 2, company: 'Synthetic Company', companyId: 'C-001', productName: 'Synthetic Product', productId: 'P-001', metric: 'Synthetic Metric', metricId: 'M-001', value: 'Yes', confidence: 'HIGH', source: 'https://example.invalid/evidence', reasoning: 'Synthetic explanation', captured: '2026-01-01T10:00:00Z', capturedTimestamp: Date.parse('2026-01-01T10:00:00Z'), reviewStatus: '', blocked: '', dataType: '', tier: '', ...overrides })

test('scores every component and formats five decimals', () => {
  const point = engine.scoreConfidenceRecord(record())
  assert.deepEqual(point.components, { source: 30, value: 20, reasoning: 20, label: 15, captured: 10, duplicate: 5 })
  assert.equal(point.calculatedScore, 100); assert.equal(point.calculatedBand, 'High')
  assert.equal(engine.formatConfidence(58.69565), '58.69565%')
})

test('implements exact band boundaries', () => {
  assert.equal(engine.confidenceBand(39.99999), 'Blocked'); assert.equal(engine.confidenceBand(40), 'Low')
  assert.equal(engine.confidenceBand(59.99999), 'Low'); assert.equal(engine.confidenceBand(60), 'Medium')
  assert.equal(engine.confidenceBand(79.99999), 'Medium'); assert.equal(engine.confidenceBand(80), 'High'); assert.equal(engine.confidenceBand(100), 'High')
})

test('preserves zero and blocks blank or Initial Research Needed', () => {
  assert.equal(engine.scoreConfidenceRecord(record({ value: 0 })).components.value, 20)
  for (const value of ['', '   ', 'Initial Research Needed']) {
    const point = engine.scoreConfidenceRecord(record({ value }))
    assert.equal(point.hardBlocked, true); assert.equal(point.finalScore, 0); assert.ok(point.calculatedScore <= 39.99999)
  }
})

test('normalizes labels and handles supported and unsupported N/A', () => {
  assert.equal(engine.normalizeConfidenceLabel(' medium '), 'MEDIUM')
  assert.equal(engine.normalizeConfidenceLabel('not-applicable'), 'NOT_APPLICABLE')
  assert.equal(engine.normalizeConfidenceLabel('blocked'), 'BLOCKED')
  const supported = engine.scoreConfidenceRecord(record({ confidence: 'N/A', value: '' }))
  assert.equal(supported.supportedNotApplicable, true); assert.equal(supported.finalScore, 100)
  const unsupported = engine.scoreConfidenceRecord(record({ confidence: 'NOT_APPLICABLE', value: '', reasoning: '' }))
  assert.equal(unsupported.finalScore, 0); assert.ok(unsupported.reasons.includes('UNSUPPORTED_NOT_APPLICABLE'))
})

test('validates sources without fetching and timestamps without guessing', () => {
  assert.equal(engine.isSafeEvidenceUrl('https://example.invalid/a'), true)
  for (const source of ['', 'javascript:alert(1)', 'file:///private', 'https://user:secret@example.invalid/private', ' https://example.invalid/private']) assert.equal(engine.scoreConfidenceRecord(record({ source })).finalScore, 0)
  assert.equal(engine.isValidCaptured('2026-02-03T10:20:00Z'), true)
  assert.equal(engine.isValidCaptured('03/02/2026'), false)
})

test('scores missing optional evidence and label values exactly', () => {
  const low = engine.scoreConfidenceRecord(record({ confidence: 'LOW', reasoning: '', captured: '' }))
  assert.equal(low.calculatedScore, 60); assert.equal(low.calculatedBand, 'Medium')
  assert.ok(low.reasons.includes('MISSING_REASONING')); assert.ok(low.reasons.includes('INVALID_CAPTURED'))
  const unknown = engine.scoreConfidenceRecord(record({ confidence: 'unexpected' }))
  assert.equal(unknown.calculatedScore, 85); assert.equal(unknown.requiresReview, true)
})

test('recognizes exact and conflicting duplicates and requires an explicit conflict selection', () => {
  const exact = engine.buildConfidencePoints([record(), record({ sourceRow: 3 })])
  assert.equal(exact.length, 1); assert.equal(exact[0].signals.duplicateState, 'EXACT_DUPLICATE'); assert.equal(exact[0].components.duplicate, 5)
  const changed = record({ sourceRow: 3, value: 'No' }); const hash = engine.createDatapointHash(changed.companyId, changed.productId, changed.metric)
  const blocked = engine.buildConfidencePoints([record(), changed])
  assert.equal(blocked[0].signals.duplicateState, 'UNRESOLVED_CONFLICT'); assert.equal(blocked[0].finalScore, 0)
  const resolved = engine.buildConfidencePoints([record(), changed], { [hash]: 3 })
  assert.equal(resolved[0].signals.duplicateState, 'RESOLVED_CONFLICT'); assert.equal(resolved[0].components.duplicate, 2.5)
})

test('creates stable opaque hashes independent of display names', () => {
  assert.equal(engine.sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(engine.createDatapointHash('C1','P1','Metric'), engine.createDatapointHash('C1','P1',' metric '))
  assert.notEqual(engine.createDatapointHash('C1','P1','Metric'), engine.createDatapointHash('C1','P2','Metric'))
})

test('approve, correct and reject preserve calculated score while deriving final score', () => {
  const original = engine.scoreConfidenceRecord(record({ source: '' }))
  const base = { reasonCode: 'SOURCE_REPLACED', reviewerUserId: '00000000-0000-4000-8000-000000000000', reviewedAt: '2026-01-02T00:00:00Z' }
  const corrected = engine.applyConfidenceReview(original, { ...base, action: 'CORRECT', corrected: { source: 'https://example.invalid/new' } })
  assert.equal(original.finalScore, 0); assert.equal(corrected.finalScore, 100); assert.equal(corrected.calculatedScore, original.calculatedScore)
  const approved = engine.applyConfidenceReview(corrected, { ...base, action: 'APPROVE', reasonCode: 'EVIDENCE_VERIFIED' })
  assert.equal(approved.finalScore, 0)
  const approvedHealthy = engine.applyConfidenceReview(engine.scoreConfidenceRecord(record()), { ...base, action: 'APPROVE', reasonCode: 'EVIDENCE_VERIFIED' })
  assert.equal(approvedHealthy.finalScore, approvedHealthy.calculatedScore)
  const rejected = engine.applyConfidenceReview(corrected, { ...base, action: 'REJECT', reasonCode: 'INSUFFICIENT_EVIDENCE' })
  assert.equal(rejected.finalScore, 0); assert.equal(rejected.finalBand, 'Blocked')
})

test('validates reason codes and sanitizes bounded notes', () => {
  const point = engine.scoreConfidenceRecord(record())
  assert.throws(() => engine.applyConfidenceReview(point, { action:'APPROVE', reasonCode:'FREE_TEXT', reviewerUserId:'u', reviewedAt:'2026-01-01T00:00:00Z' }))
  assert.equal(engine.sanitizeReviewNote(' safe\u0000 note '), 'safe note')
  assert.throws(() => engine.sanitizeReviewNote('x'.repeat(501)))
})

test('aggregates every datapoint equally with blocked as zero and supported N/A as 100', () => {
  const points = [engine.scoreConfidenceRecord(record()), engine.scoreConfidenceRecord(record({ productId:'P2', source:'' })), engine.scoreConfidenceRecord(record({ productId:'P3', confidence:'N/A', value:'' }))]
  const result = engine.summarizeConfidence(points)
  assert.equal(result.summary.score, 200/3); assert.equal(result.summary.totalDatapoints, 3)
  assert.equal(result.summary.blocked, 1); assert.equal(result.summary.supportedNotApplicable, 1)
  assert.equal(result.productRollups.length, 3); assert.equal(result.companyRollups[0].score, 200/3)
})
