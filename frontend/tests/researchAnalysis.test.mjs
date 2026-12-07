import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {aggregateResearch,applyResearcherTagBulk,calculateResearchAnalysis,formatResearchAccuracy,parseResearchNote,parseResearchTable,researcherTagSelection,summarizeResearch} from '../src/engines/researchAnalysis.ts'
import {buildResearchWorkbook} from '../src/services/researchAnalysisExport.ts'
import {compactTableModel} from '../src/components/compactTableModel.ts'

const note=(validated='Yes',researcher='100 - Synthetic Researcher',type='Value',value='10')=>parseResearchNote(`Value: ${value}\nType: ${type}\nAttribute ID: ignored\nUpdated: 2026-10-10T10:20:30+05:30\nValidated: ${validated}\nExpired: No\nResearcher: ${researcher}\nComment: first line\nmetadata-like text: preserved\nURL: https://example.invalid/a:b`)
const headers=['Company','Company Global Flag','Product','Product Global Flag','Company Exclusion Status','Company Status Notes','Product Exclusion Status','Product Status Notes','C | 10 - Parent - First','C | 10 - Parent - Second','P | 20 - Product value']
const table=(values)=>[headers,['Name-with-hyphen & Co. - 001','-','002 - Product - Special™','-','No','-','No','-',...values]]
const notes=(validation='Yes',values=['10','20','-1 USD'])=>new Map([['I2',note(validation,undefined,'Value',values[0])],['J2',note(validation,undefined,'Value',values[1])],['K2',note(validation,undefined,'Value',values[2])]])

test('parses revised layout, anchored IDs, repeated metric subfields and multiline notes',()=>{
 const parsed=parseResearchTable(table(['10','20','-1 USD']),'QA',notes())
 assert.equal(parsed.points.length,3);assert.equal(parsed.points[0].companyId,'001');assert.equal(parsed.points[2].productId,'002')
 assert.equal(new Set(parsed.metrics.map(item=>item.key)).size,3);assert.equal(parsed.points[0].note.comment,'first line\nmetadata-like text: preserved')
 assert.equal(parsed.points[0].note.url,'https://example.invalid/a:b');assert.equal(parsed.points[0].note.updated,'2026-10-10T10:20:30+05:30')
})

test('discovers reordered older-style identity columns without fixed metric start',()=>{
 const old=[['Product','P | 20 - Value','Company','Metadata'],['9 - Product, Ltd.','No','Company — punctuation - 8','ignored']]
 const parsed=parseResearchTable(old,'PRIMARY',new Map([['B2',note('No','77 - Primary Person')]]))
 assert.equal(parsed.points[0].companyId,'8');assert.equal(parsed.points[0].productId,'9');assert.equal(parsed.points[0].worksheetValue,'No')
})

test('applies QA eligibility, no-data, unmatched, flags, negative and zero rules',()=>{
 const primary=parseResearchTable(table(['10','-','-1 USD']),'PRIMARY',new Map([['I2',note('No')],['J2',note('No',undefined,'Value','-')],['K2',note('No','100 - Synthetic Researcher','Flag','-1 USD')]]))
 const qa=parseResearchTable(table(['10','5','-1 USD']),'QA',new Map([['I2',note('Yes')],['J2',note('No',undefined,'Value','5')],['K2',note('Yes','200 - QA Person','Flag','-1 USD')]]))
 const result=calculateResearchAnalysis(primary,qa,{})
 assert.deepEqual(result.comparisons.map(item=>item.status),['MATCH','AWAITING_QA','MATCH']);assert.equal(result.summary.eligible,2);assert.equal(result.summary.accuracy,100)
 const qaNoData=parseResearchTable(table(['0','-','false']),'QA',notes('Yes',['0','-','false']));const changed=calculateResearchAnalysis(primary,qaNoData,{})
 assert.equal(changed.comparisons[0].status,'DEFECT');assert.equal(changed.comparisons[1].status,'BOTH_NO_DATA');assert.equal(changed.comparisons[2].status,'DEFECT')
 const missing={...qa,points:qa.points.slice(0,2)};assert.equal(calculateResearchAnalysis(primary,missing,{}).comparisons[2].status,'UNMATCHED')
})

test('boolean worksheet values remain traceable to equivalent boolean note text',()=>{
 const booleanTable=[['Company','Product','P | 30 - Boolean'],['Company - 1','2 - Product',false]]
 const parsed=parseResearchTable(booleanTable,'QA',new Map([['C2',note('Yes',undefined,'Value','false')]]))
 assert.equal(parsed.points[0].valueMismatch,false)
 assert.equal(formatResearchAccuracy(48/59*100),'81.36%')
})

test('boolean note equivalence is limited to typed booleans and recognized text',()=>{
 const make=(value,noteValue)=>parseResearchTable([['Company','Product','P | 30 - Boolean'],['Company - 1','2 - Product',value]],'QA',new Map([['C2',note('Yes',undefined,'Value',noteValue)]]))
 assert.equal(make(true,'Yes').points[0].valueMismatch,false);assert.equal(make(false,'No').points[0].valueMismatch,false)
 assert.equal(make(true,'1').points[0].valueMismatch,true);assert.equal(make(false,'0').points[0].valueMismatch,true)
 assert.equal(make('No','false').points[0].valueMismatch,true);assert.equal(make('', 'false').points[0].valueMismatch,true)
})

test('flag recognition is anchored and does not classify arbitrary prose',()=>{
 assert.equal(note('Yes',undefined,'multiple_choice','Flagged: Refused / Declined').structuralFlag,true)
 assert.equal(note('Yes',undefined,'multiple_choice','This value mentions a flag').structuralFlag,false)
 assert.equal(note('Yes',undefined,'multiple_choice','Unflagged: text').structuralFlag,false)
})

test('missing comparison sides do not manufacture unattributed activity',()=>{
 const p=parseResearchTable(table(['10','20','30']),'PRIMARY',notes('No',['10','20','30'])),q=parseResearchTable(table(['10','20','30']),'QA',notes('Yes',['10','20','30']))
 const qaOnly={...q,points:[...q.points,{...q.points[2],key:'qa-only'}]},primaryMissing={...p,points:p.points.slice(0,2)}
 const report=calculateResearchAnalysis(primaryMissing,qaOnly,{}).reports.find(item=>item.key==='UNATTRIBUTED')
 assert.equal(report.primaryDatapoints,0);assert.equal(report.qaValidatedDatapoints,0);assert.equal(report.unmatched,0)
 assert.equal(calculateResearchAnalysis(primaryMissing,qaOnly,{}).summary.unmatched,2)
})

test('filtered bulk researcher tags select clear and preserve other assignments',()=>{
 const initial={a:['QA Researcher'],b:['Primary Researcher','Analyst Team'],c:['Methodology Team']}
 let next=applyResearcherTagBulk(initial,['a','b'],'Primary Researcher',true)
 assert.deepEqual(researcherTagSelection(next,['a','b'],'Primary Researcher'),{selected:2,total:2,checked:true,indeterminate:false})
 assert.deepEqual(next.a,['QA Researcher','Primary Researcher']);assert.deepEqual(next.c,['Methodology Team'])
 next=applyResearcherTagBulk(next,['a'],'Primary Researcher',false)
 assert.deepEqual(researcherTagSelection(next,['a','b'],'Primary Researcher'),{selected:1,total:2,checked:false,indeterminate:true})
 assert.deepEqual(next.a,['QA Researcher']);assert.deepEqual(next.b,['Primary Researcher','Analyst Team'])
})

test('company subfields deduplicate and conflicting repeats are data quality',()=>{
 const repeated=[headers,table(['10','20','30'])[1],['Name-with-hyphen & Co. - 001','-','003 - Other','-','No','-','No','-','10','99','40']]
 const parsed=parseResearchTable(repeated,'PRIMARY',notes('No'))
 assert.equal(parsed.points.filter(item=>item.metric.scope==='C').length,2);assert.ok(parsed.points.some(item=>item.conflict))
 const qa=parseResearchTable(table(['10','20','30']),'QA',notes('Yes'));assert.ok(calculateResearchAnalysis(parsed,qa,{}).summary.dataQuality>0)
})

test('zero eligible comparisons are unavailable and multi-tags never duplicate overall rows',()=>{
 const p=parseResearchTable(table(['','','']),'PRIMARY',notes('No')),q=parseResearchTable(table(['','','']),'QA',notes('No'))
 const result=calculateResearchAnalysis(p,q,{'ID:100':['Primary Researcher','Phone Researcher']})
 assert.equal(summarizeResearch(result.comparisons).accuracy,null);assert.equal(result.comparisons.length,3);assert.deepEqual(result.reports.find(item=>item.key==='ID:100')?.tags,['Primary Researcher','Phone Researcher'])
})

test('donut populations handle all matches, all defects and no eligible comparisons',()=>{
 const row=(earned,possible=1)=>({pointsEarned:earned,pointsPossible:possible,status:possible?earned?'MATCH':'DEFECT':'AWAITING_QA',scope:'P',metricId:'1'})
 assert.deepEqual(summarizeResearch([row(1),row(1)]),{matches:2,defects:0,eligible:2,accuracy:100,awaitingQa:0,unmatched:0,bothNoData:0,dataQuality:0,parentMetrics:1,datapoints:2})
 assert.equal(summarizeResearch([row(0),row(0)]).accuracy,0);assert.equal(summarizeResearch([row(0,0)]).accuracy,null)
})

test('results retain accessible empty chart and long-text interaction contracts',async()=>{
 const results=await readFile(new URL('../src/components/accuracy/ResearchAnalysisResults.tsx',import.meta.url),'utf8'),preview=await readFile(new URL('../src/components/LongTextPreview.tsx',import.meta.url),'utf8')
 assert.match(results,/No eligible comparisons match the active filters/);assert.match(results,/var\(--chart-defect\)/);assert.match(results,/aria-label=.*matches and/)
 assert.match(preview,/createPortal/);assert.match(preview,/event\.key === 'Escape'/);assert.match(preview,/Read more/);assert.match(preview,/role="dialog"/)
})

test('compact table policy covers empty short scrolling paginated and final pages',()=>{
 assert.deepEqual(compactTableModel(0,1),{paginated:false,totalPages:1,page:1,start:0,visibleCount:0,scrollable:false})
 assert.equal(compactTableModel(6,1).scrollable,false);assert.deepEqual(compactTableModel(7,1),{paginated:false,totalPages:1,page:1,start:0,visibleCount:7,scrollable:true})
 assert.deepEqual(compactTableModel(10,1),{paginated:false,totalPages:1,page:1,start:0,visibleCount:10,scrollable:true})
 assert.deepEqual(compactTableModel(11,2),{paginated:true,totalPages:2,page:2,start:10,visibleCount:1,scrollable:false})
 assert.deepEqual(compactTableModel(34,4),{paginated:true,totalPages:4,page:4,start:30,visibleCount:4,scrollable:false})
})

test('researcher rankings include metrics, companies and products with samples and filtered exports reconcile',()=>{
 const p=parseResearchTable(table(['10','20','30']),'PRIMARY',notes('No',['10','20','30']))
 const q=parseResearchTable(table(['10','99','30']),'QA',notes('Yes',['10','99','30']))
 const result=calculateResearchAnalysis(p,q,{'ID:100':['Primary Researcher','Analyst Team']})
 const report=result.reports.find(item=>item.key==='ID:100')
 assert.match(report.mostAccurateMetrics,/\(1\/1, 0 defects\)/);assert.match(report.leastAccurateCompanies,/\(2\/3, 1 defects\)/);assert.match(report.mostAccurateProducts,/002/)
 const filtered=result.comparisons.filter(item=>item.status==='MATCH');const workbook=buildResearchWorkbook(result,'Synthetic',filtered,'result=MATCH')
 assert.equal(workbook.sheets.length,12);assert.equal(workbook.sheets[0].data[1][1].value,'Filtered result');assert.equal(workbook.sheets[0].data[2][1].value,'result=MATCH')
 assert.deepEqual(workbook.sheets.slice(0,5).map(sheet=>sheet.sheet),['Dashboard','Analysis Summary','Company Results','Product Results','Metric Results'])
 assert.equal(aggregateResearch(filtered,'company')[0].summary.matches,2)
 const serialized=JSON.stringify(workbook);assert.match(serialized,/Primary Comment/);assert.match(serialized,/QA URL/)
 assert.match(serialized,/MATCHING_FLAGS/);assert.match(serialized,/QA-associated defects identified/)
})
