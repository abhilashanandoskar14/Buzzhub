import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import {SyntheticDOMParser} from './xmlDomParser.mjs'
globalThis.DOMParser=SyntheticDOMParser
const {parseResearchWorkbook,resolvePackagePart}=await import('../src/services/researchWorkbook.ts')
const {calculateResearchAnalysis}=await import('../src/engines/researchAnalysis.ts')

const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',office='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships'
test('synthetic DOM assigns namespace URIs to default and prefixed local names',()=>{for(const markup of [`<workbook xmlns="${main}"><sheet/></workbook>`,`<x:workbook xmlns:x="${main}"><x:sheet/></x:workbook>`])assert.equal(new SyntheticDOMParser().parseFromString(markup).getElementsByTagNameNS(main,'sheet').length,1)})
async function workbook(prefix='',flag=''){
 const p=prefix?`${prefix}:`:'';const decl=prefix?`xmlns:${prefix}="${main}"`:`xmlns="${main}"`
 const zip=new JSZip()
 zip.file('xl/workbook.xml',`<${p}workbook ${decl} xmlns:r="${office}"><${p}sheets><${p}sheet name="Matrix" sheetId="1" r:id="rId1"/></${p}sheets></${p}workbook>`)
 zip.file('xl/_rels/workbook.xml.rels',`<r:Relationships xmlns:r="${pkg}"><r:Relationship Id="rId1" Type="${office}/worksheet" Target="/xl/worksheets/sheet1.xml"/><r:Relationship Id="rId2" Type="${office}/sharedStrings" Target="/xl/sharedStrings.xml"/></r:Relationships>`)
 zip.file('xl/sharedStrings.xml',`<${p}sst ${decl}><${p}si><${p}r><${p}t>Com</${p}t></${p}r><${p}r><${p}t>pany</${p}t></${p}r></${p}si><${p}si><${p}t>Product</${p}t></${p}si><${p}si><${p}t>P | 20 - Value</${p}t></${p}si><${p}si><${p}t>Company - 1</${p}t></${p}si><${p}si><${p}t>2 - Product</${p}t></${p}si></${p}sst>`)
 zip.file('xl/worksheets/sheet1.xml',`<${p}worksheet ${decl}><${p}sheetData><${p}row r="1"><${p}c r="A1" t="s"><${p}v>0</${p}v></${p}c><${p}c r="B1" t="s"><${p}v>1</${p}v></${p}c><${p}c r="C1" t="s"><${p}v>2</${p}v></${p}c></${p}row><${p}row r="2"><${p}c r="A2" t="s"><${p}v>3</${p}v></${p}c><${p}c r="B2" t="s"><${p}v>4</${p}v></${p}c><${p}c r="C2" t="inlineStr"><${p}is><${p}t>${flag||'10'}</${p}t></${p}is></${p}c></${p}row></${p}sheetData></${p}worksheet>`)
 zip.file('xl/worksheets/_rels/sheet1.xml.rels',`<r:Relationships xmlns:r="${pkg}"><r:Relationship Id="rId3" Type="${office}/comments" Target="/xl/comments1.xml"/></r:Relationships>`)
 zip.file('xl/comments1.xml',`<${p}comments ${decl}><${p}commentList><${p}comment ref="C2"><${p}text><${p}r><${p}t>Value: ${flag||'10'}\nType: ${flag?'multiple_choice':'Value'}\nValidated: Yes\nResearcher: 9 - Test\nComment: multi</${p}t></${p}r><${p}r><${p}t> line\nURL: https://example.invalid</${p}t></${p}r></${p}text></${p}comment></${p}commentList></${p}comments>`)
 return new File([await zip.generateAsync({type:'uint8array'})],`${prefix||'default'}.xlsx`)
}

for(const prefix of ['', 'x'])test(`${prefix||'default'} namespace imports worksheet, shared strings, rich text and notes`,async()=>{
 const result=await parseResearchWorkbook(await workbook(prefix),'QA');assert.equal(result.dataset?.points.length,1,result.issues.join('; '));assert.equal(result.dataset.points[0].note.researcherId,'9');assert.equal(result.dataset.points[0].note.comment,'multi line');assert.equal(result.dataset.points[0].note.url,'https://example.invalid')
})
test('actual workbook parsing preserves anchored Flagged values into flag comparison categories',async()=>{
 const same='Flagged: No data available to desk research',changed='Flagged: No data available to phone research'
 const primary=await parseResearchWorkbook(await workbook('x',same),'PRIMARY'),qaSame=await parseResearchWorkbook(await workbook('',same),'QA'),qaChanged=await parseResearchWorkbook(await workbook('x',changed),'QA')
 assert.equal(primary.dataset.points[0].isFlag,true);assert.equal(primary.dataset.points[0].worksheetValue,same)
 let comparison=calculateResearchAnalysis(primary.dataset,qaSame.dataset,{}).comparisons[0];assert.equal(comparison.status,'MATCH');assert.equal(comparison.primary.isFlag,true);assert.equal(comparison.qa.isFlag,true)
 comparison=calculateResearchAnalysis(primary.dataset,qaChanged.dataset,{}).comparisons[0];assert.equal(comparison.status,'DEFECT');assert.equal(comparison.defectCategory,'FLAG_CHANGED')
 const qaValue=await parseResearchWorkbook(await workbook('', 'Yes'),'QA');comparison=calculateResearchAnalysis(primary.dataset,qaValue.dataset,{}).comparisons[0];assert.equal(comparison.defectCategory,'FLAG_TO_VALUE')
})
test('package-root and relative relationships resolve without escaping the package',()=>{assert.equal(resolvePackagePart('xl','/xl/worksheets/sheet1.xml'),'xl/worksheets/sheet1.xml');assert.equal(resolvePackagePart('xl/worksheets','../comments1.xml'),'xl/comments1.xml');assert.throws(()=>resolvePackagePart('','../../outside.xml'))})
test('missing Matrix, malformed XML and broken relationships are distinct',async()=>{
 const missing=await workbook();const missingZip=await JSZip.loadAsync(await missing.arrayBuffer());missingZip.file('xl/workbook.xml',`<workbook xmlns="${main}"><sheets><sheet name="Other" sheetId="1" xmlns:r="${office}" r:id="rId1"/></sheets></workbook>`);let result=await parseResearchWorkbook(new File([await missingZip.generateAsync({type:'uint8array'})],'missing.xlsx'),'QA');assert.match(result.issues[0],/does not contain a Matrix/)
 const malformed=await workbook();const malformedZip=await JSZip.loadAsync(await malformed.arrayBuffer());malformedZip.file('xl/workbook.xml','<workbook>');result=await parseResearchWorkbook(new File([await malformedZip.generateAsync({type:'uint8array'})],'malformed.xlsx'),'QA');assert.match(result.issues[0],/malformed XML/)
 const broken=await workbook();const brokenZip=await JSZip.loadAsync(await broken.arrayBuffer());brokenZip.remove('xl/comments1.xml');result=await parseResearchWorkbook(new File([await brokenZip.generateAsync({type:'uint8array'})],'broken.xlsx'),'QA');assert.match(result.issues[0],/broken worksheet/)
})
