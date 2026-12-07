import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

let responses=[]
let calls=[]
mock.module('../src/services/appApi.ts',{exports:{appRequest:async(...args)=>{calls.push(args);const response=responses.shift();if(response instanceof Error)throw response;return response}}})
const engine=await import('../src/engines/confidence/index.ts')
const api=await import('../src/services/confidenceApi.ts')

const project='b'.repeat(64)
const finalComponents={source:'30',value:'20',reasoning:'20',label:'15',captured:'10',duplicate:'5'}
const record={sourceRow:2,company:'Synthetic Company',companyId:'C-001',productName:'Synthetic Product',productId:'P-001',metric:'Synthetic Metric',metricId:'M-001',value:'Yes',confidence:'HIGH',source:'',reasoning:'Synthetic explanation',captured:'2026-01-01T10:00:00Z',capturedTimestamp:0,reviewStatus:'',blocked:'',dataType:'',tier:''}
const hash=engine.createDatapointHash(record.companyId,record.productId,record.metric)
const stored={datapointHash:hash,teamId:'finserv',action:'CORRECT',reasonCode:'SOURCE_REPLACED',privateNote:'Synthetic note',correctedPatch:{source:'https://example.invalid/corrected'},finalComponents,finalScore:'100',finalBand:'High',reviewerUserId:'00000000-0000-4000-8000-000000000001',updatedAt:'2026-10-10T10:00:00.000+00:00',revision:'2'}

beforeEach(()=>{responses=[];calls=[]})

test('loads every bounded page and restores protected corrections and revisions',async()=>{
  responses=[{reviews:[],nextCursor:'next-page'},{reviews:[stored],nextCursor:null}]
  const reviews=await api.loadConfidenceReviews(project,'finserv')
  assert.equal(calls.length,2);assert.match(calls[1][0],/cursor=next-page/u)
  const calculated=engine.calculateConfidence([record]);assert.equal(calculated.points[0].datapointHash,hash)
  const restored=api.restoreConfidenceReviews(calculated,reviews)
  assert.equal(restored.revisions[hash],2);assert.equal(restored.result.points[0].finalScore,100)
  assert.deepEqual(restored.result.points[0].finalComponents,{source:30,value:20,reasoning:20,label:15,captured:10,duplicate:5})
  assert.equal(restored.result.points[0].decision.corrected.source,'https://example.invalid/corrected')
})

test('rejects malformed or cross-team persisted data instead of trusting it',async()=>{
  responses=[{reviews:[{...stored,teamId:'home'}],nextCursor:null}]
  await assert.rejects(api.loadConfidenceReviews(project,'finserv'),/invalid response/u)
})

test('validates the server-derived save result and sends only the strict original score contract',async()=>{
  responses=[{revision:'1',status:'SAVED',finalComponents,finalScore:'100',finalBand:'High'}]
  const point=engine.scoreConfidenceRecord({...record,source:'https://example.invalid/original'})
  const saved=await api.saveConfidenceReview({projectRunId:project,teamId:'finserv',expectedRevision:0,idempotencyKey:'00000000-0000-4000-8000-000000000002',action:'APPROVE',reasonCode:'EVIDENCE_VERIFIED',note:'',point})
  assert.equal(saved.revision,1);assert.equal(calls[0][0],`/app/confidence/reviews/${hash}`);assert.equal(calls[0][2],'PUT')
  assert.deepEqual(calls[0][1].original.components,point.components)
  responses=[{revision:1,status:'SAVED',finalScore:100,finalBand:'High'}]
  await assert.rejects(api.saveConfidenceReview({projectRunId:project,teamId:'finserv',expectedRevision:0,idempotencyKey:'00000000-0000-4000-8000-000000000002',action:'APPROVE',reasonCode:'EVIDENCE_VERIFIED',note:'',point}),/invalid response/u)
})

test('team-scopes safe calculation telemetry',async()=>{
  responses=[{accepted:true}]
  api.reportConfidenceEvent(project,'finserv','CALCULATION_COMPLETED',{totalDatapoints:2,high:1,medium:0,low:0,blocked:1})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls[0],[ '/app/confidence/events',{projectRunId:project,teamId:'finserv',eventType:'CALCULATION_COMPLETED',metadata:{totalDatapoints:2,high:1,medium:0,low:0,blocked:1}},'POST'])
})
