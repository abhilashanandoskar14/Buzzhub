import type { Workbook, Worksheet } from 'exceljs-community'
import { CONFIDENCE_VERSION, type ConfidenceResult } from '../engines/confidence/index.ts'
import type { ConverterExportInfo } from './aiConverterCore.ts'

const safeText=(value:unknown)=>{const text=[...String(value??'')].filter(character=>{const code=character.charCodeAt(0);return !(code<=8||code===11||code===12||(code>=14&&code<=31)||code===127)}).join('');return /^[=+\-@]/u.test(text)?`'${text}`:text}
const percent=(value:number)=>value/100
function styleHeader(sheet:Worksheet,row=1){sheet.getRow(row).eachCell(cell=>{cell.font={bold:true,color:{argb:'FF111111'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFD400'}};cell.alignment={vertical:'middle'};cell.border={bottom:{style:'thin',color:{argb:'FF777777'}}}});sheet.views=[{state:'frozen',ySplit:row}]}
function width(sheet:Worksheet){sheet.columns.forEach(column=>{let size=12;column.eachCell?.({includeEmpty:false},cell=>{size=Math.min(42,Math.max(size,String(cell.value??'').length+2))});column.width=size})}
function addRows(sheet:Worksheet,rows:unknown[][]){rows.forEach(row=>sheet.addRow(row.map(value=>typeof value==='string'?safeText(value):value)))}

export function createConfidenceFilename(original:string,info:ConverterExportInfo,date=new Date()) {
  const clean=(value:string)=>value.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,'_').replace(/^_+|_+$/gu,'')
  if(clean(info.project)&&clean(info.runKey)) return `${clean(info.project)}_${clean(info.runKey)}_Confidence_Review.xlsx`
  const base=clean(original.replace(/\.xlsx$/iu,''))||'Confidence_Review'
  const stamp=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0'),'_',String(date.getHours()).padStart(2,'0'),String(date.getMinutes()).padStart(2,'0'),String(date.getSeconds()).padStart(2,'0')].join('')
  return `${base}_Confidence_Review_${stamp}.xlsx`
}

export async function buildConfidenceWorkbook(result:ConfidenceResult, context:{originalFilename:string;exportInfo:ConverterExportInfo;projectRunId:string;exportedAt:Date}) {
  if(!result.points.length) throw new Error('There are no Confidence datapoints to export.')
  const ExcelJS=(await import('exceljs-community')).default; const workbook:Workbook=new ExcelJS.Workbook()
  workbook.creator='BuzzHub';workbook.created=context.exportedAt
  const dashboard=workbook.addWorksheet('Dashboard')
  dashboard.addRow(['Confidence Score 1.0.0','Value']); addRows(dashboard,[['Overall Confidence',percent(result.summary.score)],['Total datapoints',result.summary.totalDatapoints],['High',result.summary.high],['Medium',result.summary.medium],['Low',result.summary.low],['Blocked',result.summary.blocked],['Evidence coverage',percent(result.summary.evidenceCoverage)],['Review completion',percent(result.summary.reviewCompletionRate)],['Override rate',percent(result.summary.overrideRate)]])
  dashboard.getColumn(2).numFmt='0.00000%';dashboard.addRow([]);dashboard.addRow(['Band','Count','Visual'])
  ;(['High','Medium','Low','Blocked'] as const).forEach((band,index)=>{const count=[result.summary.high,result.summary.medium,result.summary.low,result.summary.blocked][index];const row=dashboard.addRow([band,count,'█'.repeat(Math.min(40,Math.round(count/Math.max(1,result.summary.totalDatapoints)*40)))]);row.getCell(3).font={color:{argb:['FF2E7D32','FF1976D2','FFFFA000','FFC62828'][index]}}})
  styleHeader(dashboard);dashboard.getRow(12).eachCell(cell=>{cell.font={bold:true};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE5E5E5'}}})

  const detail=workbook.addWorksheet('Confidence Detail');detail.addRow(['Company','Company ID','Product','Product ID','Metric','Metric ID','Datapoint Hash','Value','Source','Reasoning','Calculated Score','Calculated Band','Final Score','Final Band','Source points','Value points','Reasoning points','Label points','Captured points','Duplicate points','Hard blocked','Reason codes'])
  for(const point of result.points) detail.addRow([safeText(point.company),safeText(point.companyId),safeText(point.productName),safeText(point.productId),safeText(point.metric),safeText(point.metricId),point.datapointHash,safeText(point.value),safeText(point.source),safeText(point.reasoning),percent(point.calculatedScore),point.calculatedBand,percent(point.finalScore),point.finalBand,point.components.source,point.components.value,point.components.reasoning,point.components.label,point.components.captured,point.components.duplicate,point.hardBlocked?'Yes':'No',point.reasons.join(', ')])
  detail.getColumn(11).numFmt='0.00000%';detail.getColumn(13).numFmt='0.00000%';detail.autoFilter={from:'A1',to:'V1'};styleHeader(detail)

  const decisions=workbook.addWorksheet('Review Decisions');decisions.addRow(['Datapoint Hash','Action','Reason Code','Reviewer','Reviewed At','Calculated Score','Final Score','Difference','Corrected Value','Corrected Source','Corrected Reasoning','Optional note'])
  result.points.filter(point=>point.decision).forEach(point=>decisions.addRow([point.datapointHash,point.decision!.action,point.decision!.reasonCode,safeText(point.decision!.reviewerUserId),point.decision!.reviewedAt,percent(point.calculatedScore),percent(point.finalScore),percent(point.finalScore-point.calculatedScore),safeText(point.decision!.corrected?.value),safeText(point.decision!.corrected?.source),safeText(point.decision!.corrected?.reasoning),safeText(point.decision!.note)]))
  ;[6,7,8].forEach(column=>decisions.getColumn(column).numFmt='0.00000%');decisions.autoFilter={from:'A1',to:'L1'};styleHeader(decisions)

  const methodology=workbook.addWorksheet('Methodology');methodology.addRow(['Confidence Score methodology','1.0.0']);addRows(methodology,[['Purpose','Explainable evidence-support score; it is not a calibrated probability of correctness.'],['Source evidence','Valid HTTP/HTTPS Source: 30; missing or unsafe: 0 and blocked.'],['Usable Value','Nonblank including numeric zero: 20; blank/Initial Research Needed: 0 and blocked.'],['Reasoning','Available: 20; availability only, not semantic quality.'],['AI label','HIGH 15, MEDIUM 10, LOW 5, BLOCKED 0 and blocked.'],['Captured','Valid unambiguous timestamp: 10.'],['Duplicate','Unique/exact 5, human-resolved conflict 2.5, unresolved conflict 0 and blocked.'],['NOT_APPLICABLE','Supported by valid Source and Reasoning: 100 High; otherwise zero Blocked.'],['Aggregation','Equal-weight datapoints; blocked contributes zero.'],['Version',CONFIDENCE_VERSION]])
  styleHeader(methodology);const quality=workbook.addWorksheet('Data Quality');quality.addRow(['Measure','Count']);addRows(quality,[['Missing Source',result.summary.missingSource],['Missing Reasoning',result.summary.missingReasoning],['Missing Captured',result.summary.missingCaptured],['Duplicate conflicts',result.summary.duplicateConflicts],['Supported NOT_APPLICABLE',result.summary.supportedNotApplicable],['Unsupported NOT_APPLICABLE',result.summary.unsupportedNotApplicable]])
  styleHeader(quality);for(const sheet of workbook.worksheets)width(sheet)
  const bytes=await workbook.xlsx.writeBuffer();return{bytes,filename:createConfidenceFilename(context.originalFilename,context.exportInfo,context.exportedAt),sheetNames:workbook.worksheets.map(sheet=>sheet.name)}
}

export async function downloadConfidenceWorkbook(result:ConfidenceResult,context:{originalFilename:string;exportInfo:ConverterExportInfo;projectRunId:string;exportedAt:Date}){
  const generated=await buildConfidenceWorkbook(result,context);const url=URL.createObjectURL(new Blob([generated.bytes as BlobPart],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const anchor=document.createElement('a');anchor.href=url;anchor.download=generated.filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),0);return generated.filename
}
