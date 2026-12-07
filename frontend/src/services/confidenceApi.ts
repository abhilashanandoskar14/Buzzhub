import {
  REVIEW_REASON_CODES,
  summarizeConfidence,
  type ConfidenceBand,
  type ConfidenceComponents,
  type ConfidencePoint,
  type ConfidenceResult,
  type ReviewAction,
  type ReviewReasonCode,
} from '../engines/confidence/index.ts'
import type { ConverterCellValue } from './aiConverterCore.ts'
import { appRequest } from './appApi.ts'

const HASH_PATTERN = /^[0-9a-f]{64}$/u
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const TEAM_PATTERN = /^[a-z0-9-]{2,50}$/u
const BANDS: ConfidenceBand[] = ['High', 'Medium', 'Low', 'Blocked']
const ACTIONS: ReviewAction[] = ['APPROVE', 'CORRECT', 'REJECT']
const COMPONENT_KEYS: (keyof ConfidenceComponents)[] = ['source', 'value', 'reasoning', 'label', 'captured', 'duplicate']
const MAX_REVIEW_PAGES = 100

type CorrectedPatch = { value?: ConverterCellValue; source?: string; reasoning?: string }
export type ConfidenceReviewWrite = { projectRunId:string; teamId:string; expectedRevision:number; idempotencyKey:string; action:ReviewAction; reasonCode:ReviewReasonCode; note:string; point:ConfidencePoint; corrected?:CorrectedPatch }
export type StoredConfidenceReview = {
  datapointHash:string; teamId:string; action:ReviewAction; reasonCode:ReviewReasonCode; privateNote:string
  correctedPatch:CorrectedPatch; finalComponents:ConfidenceComponents; finalScore:number; finalBand:ConfidenceBand
  reviewerUserId:string; updatedAt:string; revision:number
}
export type ConfidenceReviewSaveResult = { revision:number; status:'SAVED'|'IDEMPOTENT'; finalComponents:ConfidenceComponents; finalScore:number; finalBand:ConfidenceBand }

function object(value:unknown): value is Record<string,unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
function boundedNumber(value:unknown, minimum:number, maximum:number) {
  const number=typeof value==='number'?value:typeof value==='string'&&value.trim()?Number(value):Number.NaN
  return Number.isFinite(number)&&number>=minimum&&number<=maximum?number:null
}
function components(value:unknown) {
  if(!object(value)||Object.keys(value).length!==COMPONENT_KEYS.length||COMPONENT_KEYS.some(key=>!(key in value)))return null
  const parsed={} as ConfidenceComponents
  for(const key of COMPONENT_KEYS){const maximum=key==='duplicate'?5:key==='source'?30:key==='value'||key==='reasoning'?20:key==='label'?15:10;const number=boundedNumber(value[key],0,maximum);if(number===null)return null;parsed[key]=number}
  return parsed
}
function correctedPatch(value:unknown) {
  if(!object(value)||Object.keys(value).some(key=>!['value','source','reasoning'].includes(key)))return null
  const patch:CorrectedPatch={}
  if('value' in value){if(object(value.value)||Array.isArray(value.value)||String(value.value??'').length>2000)return null;patch.value=value.value as ConverterCellValue}
  if('source' in value){if(typeof value.source!=='string'||value.source.length>2048)return null;patch.source=value.source}
  if('reasoning' in value){if(typeof value.reasoning!=='string'||value.reasoning.length>4000)return null;patch.reasoning=value.reasoning}
  return patch
}
function parseStoredReview(value:unknown,teamId:string):StoredConfidenceReview|null{
  if(!object(value)||!HASH_PATTERN.test(String(value.datapointHash??''))||value.teamId!==teamId)return null
  const action=String(value.action??'') as ReviewAction;const reasonCode=String(value.reasonCode??'') as ReviewReasonCode
  const finalBand=String(value.finalBand??'') as ConfidenceBand;const finalScore=boundedNumber(value.finalScore,0,100);const finalComponents=components(value.finalComponents)
  const revision=boundedNumber(value.revision,1,Number.MAX_SAFE_INTEGER);const patch=correctedPatch(value.correctedPatch)
  if(!ACTIONS.includes(action)||!REVIEW_REASON_CODES.includes(reasonCode)||!BANDS.includes(finalBand)||finalScore===null||!finalComponents||revision===null||!Number.isInteger(revision)||!patch)return null
  if(typeof value.privateNote!=='string'||value.privateNote.length>500||typeof value.reviewerUserId!=='string'||!UUID_PATTERN.test(value.reviewerUserId)||typeof value.updatedAt!=='string'||!Number.isFinite(Date.parse(value.updatedAt)))return null
  if((action==='CORRECT')!==Boolean(Object.keys(patch).length))return null
  return{datapointHash:String(value.datapointHash),teamId,action,reasonCode,privateNote:value.privateNote,correctedPatch:patch,finalComponents,finalScore,finalBand,reviewerUserId:value.reviewerUserId,updatedAt:value.updatedAt,revision}
}
function parseSaveResult(value:unknown):ConfidenceReviewSaveResult{
  if(!object(value))throw new Error('The protected review service returned an invalid response.')
  const revision=boundedNumber(value.revision,1,Number.MAX_SAFE_INTEGER);const status=String(value.status??'');const finalComponents=components(value.finalComponents)
  const finalScore=boundedNumber(value.finalScore,0,100);const finalBand=String(value.finalBand??'') as ConfidenceBand
  if(revision===null||!Number.isInteger(revision)||(status!=='SAVED'&&status!=='IDEMPOTENT')||!finalComponents||finalScore===null||!BANDS.includes(finalBand))throw new Error('The protected review service returned an invalid response.')
  return{revision,status,finalComponents,finalScore,finalBand}
}

export async function saveConfidenceReview(input:ConfidenceReviewWrite) {
  const {point,...rest}=input
  return parseSaveResult(await appRequest(`/app/confidence/reviews/${point.datapointHash}`, {...rest,
    original:{signals:point.signals,components:point.components,calculatedScore:point.calculatedScore,calculatedBand:point.calculatedBand},
  },'PUT'))
}

export async function loadConfidenceReviews(projectRunId:string,teamId:string) {
  if(!HASH_PATTERN.test(projectRunId)||!TEAM_PATTERN.test(teamId))throw new Error('The protected review request is invalid.')
  const reviews:StoredConfidenceReview[]=[];const cursors=new Set<string>();let cursor:string|undefined
  for(let page=0;page<MAX_REVIEW_PAGES;page+=1){
    const query=new URLSearchParams({projectRunId,teamId,limit:'50'});if(cursor)query.set('cursor',cursor)
    const response=await appRequest(`/app/confidence/reviews?${query.toString()}`)
    if(!object(response)||!Array.isArray(response.reviews)||(response.nextCursor!==null&&response.nextCursor!==undefined&&typeof response.nextCursor!=='string'))throw new Error('The protected review service returned an invalid response.')
    for(const value of response.reviews){const review=parseStoredReview(value,teamId);if(!review)throw new Error('The protected review service returned an invalid response.');reviews.push(review)}
    if(!response.nextCursor)return reviews
    cursor=response.nextCursor
    if(cursors.has(cursor))throw new Error('The protected review service returned an invalid cursor.');cursors.add(cursor)
  }
  throw new Error('The protected review service returned too many pages.')
}

export function restoreConfidenceReviews(result:ConfidenceResult,reviews:StoredConfidenceReview[]){
  const byHash=new Map(reviews.map(review=>[review.datapointHash,review]));const revisions:Record<string,number>={}
  const points=result.points.map(point=>{const review=byHash.get(point.datapointHash);if(!review)return point;revisions[point.datapointHash]=review.revision;return{...point,finalComponents:review.finalComponents,finalScore:review.finalScore,finalBand:review.finalBand,aggregateScore:review.finalScore,decision:{action:review.action,reasonCode:review.reasonCode,note:review.privateNote,reviewerUserId:review.reviewerUserId,reviewedAt:review.updatedAt,corrected:Object.keys(review.correctedPatch).length?review.correctedPatch:undefined}}})
  return{result:summarizeConfidence(points),revisions}
}

export function reportConfidenceEvent(projectRunId:string,teamId:string,eventType:'SESSION_STARTED'|'CALCULATION_COMPLETED',metadata:Record<string,number|string>) {
  void appRequest('/app/confidence/events',{projectRunId,teamId,eventType,metadata},'POST').catch(()=>{})
}
