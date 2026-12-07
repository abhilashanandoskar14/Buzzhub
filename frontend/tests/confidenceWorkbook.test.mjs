import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import ExcelJS from 'exceljs-community'

const engine=await import('../src/engines/confidence/index.ts')
const workbookService=await import('../src/services/confidenceWorkbook.ts')
const record=(overrides={})=>({sourceRow:2,company:'Synthetic Company',companyId:'C-001',productName:'Synthetic Product',productId:'P-001',metric:'Synthetic Metric',metricId:'M-001',value:'=unsafe',confidence:'HIGH',source:'https://example.invalid/evidence',reasoning:'+synthetic rationale',captured:'2026-01-01T00:00:00Z',capturedTimestamp:0,reviewStatus:'',blocked:'',dataType:'',tier:'',...overrides})

test('creates the five required sheets and safe Project/Run filename',async()=>{
  const calculated=engine.calculateConfidence([record()]);const reviewed=engine.applyConfidenceReview(calculated.points[0],{action:'CORRECT',reasonCode:'VALUE_CORRECTED',reviewerUserId:'00000000-0000-4000-8000-000000000000',reviewedAt:'2026-01-01T00:00:00Z',corrected:{value:'=corrected',source:'https://example.invalid/corrected',reasoning:'@corrected rationale'}});const result=engine.summarizeConfidence([reviewed]);const generated=await workbookService.buildConfidenceWorkbook(result,{originalFilename:'input.xlsx',exportInfo:{project:'Synthetic Project',projectId:'P',methodology:'Synthetic',runKey:'run_001',exportedTimestamp:''},projectRunId:'a'.repeat(64),exportedAt:new Date('2026-01-01T00:00:00Z')})
  assert.deepEqual(generated.sheetNames,['Dashboard','Confidence Detail','Review Decisions','Methodology','Data Quality'])
  assert.equal(generated.filename,'Synthetic_Project_run_001_Confidence_Review.xlsx')
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(generated.bytes)
  const detail=workbook.getWorksheet('Confidence Detail');assert.ok(detail)
  assert.equal(detail.getCell('H2').value,"'=unsafe");assert.equal(detail.getCell('J2').value,"'+synthetic rationale")
  assert.equal(detail.getCell('K2').numFmt,'0.00000%');assert.equal(workbook.getWorksheet('Methodology').getCell('B1').value,'1.0.0')
  const decisions=workbook.getWorksheet('Review Decisions');assert.equal(decisions.getCell('I2').value,"'=corrected");assert.equal(decisions.getCell('K2').value,"'@corrected rationale")
})

test('uses a sanitized fallback filename',()=>{
  const name=workbookService.createConfidenceFilename('unsafe + input.xlsx',{project:'',projectId:'',methodology:'',runKey:'',exportedTimestamp:''},new Date('2026-02-03T04:05:06Z'))
  assert.match(name,/^unsafe_input_Confidence_Review_20260203_\d{6}\.xlsx$/u)
})
