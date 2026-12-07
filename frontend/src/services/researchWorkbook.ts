import type { NoteMetadata, ResearchDataset } from '../engines/researchAnalysis.ts'
import { parseResearchNote, parseResearchTable } from '../engines/researchAnalysis.ts'
import { ACCURACY_FILE_SIZE_LIMIT, parseCsv, validateAccuracyFileMetadata } from './accuracyFileParser.ts'

export type ResearchWorkbookResult = { dataset: ResearchDataset | null; valid: boolean; issues: string[]; fileName: string; fileSize: number }

const SPREADSHEET_NAMESPACES = ['http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'http://purl.oclc.org/ooxml/spreadsheetml/main']
const PACKAGE_RELATIONSHIP_NAMESPACES = ['http://schemas.openxmlformats.org/package/2006/relationships', 'http://purl.oclc.org/ooxml/package/relationships']
const OFFICE_RELATIONSHIP_NAMESPACES = ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships']

class WorkbookReadError extends Error {
  code: 'INVALID_XML' | 'BROKEN_RELATIONSHIP' | 'MATRIX_MISSING' | 'MISSING_PART'
  constructor(code: WorkbookReadError['code']) { super(code); this.code = code }
}

function xml(text: string) {
  const document = new DOMParser().parseFromString(text, 'application/xml'); const root = document.documentElement
  if (!root || root.localName === 'parsererror' || document.getElementsByTagNameNS('*', 'parsererror').length) throw new WorkbookReadError('INVALID_XML')
  return document
}

function elements(root: Document | Element, namespaces: string[], localName: string) {
  const found: Element[] = []
  for (const namespace of namespaces) for (const item of root.getElementsByTagNameNS(namespace, localName)) found.push(item as Element)
  return found
}

function relationshipId(element: Element) {
  for (const namespace of OFFICE_RELATIONSHIP_NAMESPACES) { const value = element.getAttributeNS(namespace, 'id'); if (value) return value }
  return ''
}

function relationship(document: Document, id: string) { return elements(document, PACKAGE_RELATIONSHIP_NAMESPACES, 'Relationship').find((item) => item.getAttribute('Id') === id) }

export function resolvePackagePart(baseDirectory: string, target: string) {
  if (!target || target.includes('\\') || /^[a-z][a-z0-9+.-]*:/iu.test(target)) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
  const input = target.startsWith('/') ? target.slice(1) : `${baseDirectory}/${target}`; const normalized: string[] = []
  for (const part of input.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (!normalized.length) throw new WorkbookReadError('BROKEN_RELATIONSHIP'); normalized.pop() }
    else normalized.push(part)
  }
  if (!normalized.length) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
  return normalized.join('/')
}

function richText(element: Element) { return elements(element, SPREADSHEET_NAMESPACES, 't').map((item) => item.textContent ?? '').join('') }
async function requiredPart(zip: import('jszip'), path: string) { const file = zip.file(path); if (!file) throw new WorkbookReadError('MISSING_PART'); return file.async('string') }

function workbookSheetPart(workbook: Document, relationships: Document) {
  const sheet = elements(workbook, SPREADSHEET_NAMESPACES, 'sheet').find((item) => item.getAttribute('name') === 'Matrix')
  if (!sheet) throw new WorkbookReadError('MATRIX_MISSING')
  const relationId = relationshipId(sheet); if (!relationId) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
  const relation = relationship(relationships, relationId)
  if (!relation || !/\/worksheet$/u.test(relation.getAttribute('Type') ?? '')) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
  return resolvePackagePart('xl', relation.getAttribute('Target') ?? '')
}

function sharedStringsPart(relationships: Document) {
  const item = elements(relationships, PACKAGE_RELATIONSHIP_NAMESPACES, 'Relationship').find((entry) => /\/sharedStrings$/u.test(entry.getAttribute('Type') ?? ''))
  return item ? resolvePackagePart('xl', item.getAttribute('Target') ?? '') : ''
}
function parseSharedStrings(document: Document) { return elements(document, SPREADSHEET_NAMESPACES, 'si').map(richText) }

function parseWorksheet(document: Document, sharedStrings: string[]) {
  const rows: unknown[][] = []
  for (const row of elements(document, SPREADSHEET_NAMESPACES, 'row')) {
    const rowNumber = Number(row.getAttribute('r')); const targetRow = Number.isInteger(rowNumber) && rowNumber > 0 ? rowNumber - 1 : rows.length; const values = rows[targetRow] ?? []
    for (const cell of elements(row, SPREADSHEET_NAMESPACES, 'c')) {
      const reference = cell.getAttribute('r') ?? ''; const match = /^([A-Z]+)\d+$/u.exec(reference); if (!match) throw new WorkbookReadError('INVALID_XML')
      let column = 0; for (const character of match[1]) column = column * 26 + character.charCodeAt(0) - 64
      const type = cell.getAttribute('t') ?? ''; const raw = elements(cell, SPREADSHEET_NAMESPACES, 'v')[0]?.textContent ?? ''; let value: unknown = raw
      if (type === 's') { const index = Number(raw); if (!Number.isInteger(index) || index < 0 || index >= sharedStrings.length) throw new WorkbookReadError('BROKEN_RELATIONSHIP'); value = sharedStrings[index] }
      else if (type === 'inlineStr') value = richText(cell)
      else if (type === 'b') value = raw === '1'
      else if (!type || type === 'n') value = raw === '' ? null : Number.isNaN(Number(raw)) ? raw : Number(raw)
      values[column - 1] = value
    }
    rows[targetRow] = values
  }
  return rows
}

export async function readResearchXlsx(file: File) {
  const { default: JSZip } = await import('jszip'); const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const workbook = xml(await requiredPart(zip, 'xl/workbook.xml')); const workbookRelationships = xml(await requiredPart(zip, 'xl/_rels/workbook.xml.rels'))
  const sheetPart = workbookSheetPart(workbook, workbookRelationships); const sheetFile = zip.file(sheetPart); if (!sheetFile) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
  const sharedPart = sharedStringsPart(workbookRelationships); const sharedStrings = sharedPart ? parseSharedStrings(xml(await requiredPart(zip, sharedPart))) : []
  const sheet = xml(await sheetFile.async('string')); const slash = sheetPart.lastIndexOf('/'); const sheetDirectory = sheetPart.slice(0, slash); const sheetName = sheetPart.slice(slash + 1)
  const sheetRelationshipsFile = zip.file(`${sheetDirectory}/_rels/${sheetName}.rels`); const notes = new Map<string, NoteMetadata>()
  if (sheetRelationshipsFile) {
    const sheetRelationships = xml(await sheetRelationshipsFile.async('string'))
    const commentRelation = elements(sheetRelationships, PACKAGE_RELATIONSHIP_NAMESPACES, 'Relationship').find((item) => /\/comments$/u.test(item.getAttribute('Type') ?? ''))
    if (commentRelation) {
      const commentPart = resolvePackagePart(sheetDirectory, commentRelation.getAttribute('Target') ?? ''); const commentFile = zip.file(commentPart)
      if (!commentFile) throw new WorkbookReadError('BROKEN_RELATIONSHIP')
      const comments = xml(await commentFile.async('string'))
      for (const comment of elements(comments, SPREADSHEET_NAMESPACES, 'comment')) {
        const reference = comment.getAttribute('ref'); if (!reference) throw new WorkbookReadError('INVALID_XML')
        notes.set(reference, parseResearchNote(richText(comment)))
      }
    }
  }
  return { table: parseWorksheet(sheet, sharedStrings), notes }
}

export async function parseResearchWorkbook(file: File, source: 'PRIMARY' | 'QA'): Promise<ResearchWorkbookResult> {
  const metadataError = validateAccuracyFileMetadata(file)
  if (metadataError) return { dataset: null, valid: false, issues: [metadataError], fileName: file.name, fileSize: file.size }
  if (file.size > ACCURACY_FILE_SIZE_LIMIT) return { dataset: null, valid: false, issues: ['The file exceeds 10 MB.'], fileName: file.name, fileSize: file.size }
  try {
    const parsed = file.name.toLocaleLowerCase('en-US').endsWith('.csv') ? { table: parseCsv(await file.text()) as unknown[][], notes: new Map<string, NoteMetadata>() } : await readResearchXlsx(file)
    const dataset = parseResearchTable(parsed.table, source, parsed.notes)
    return { dataset, valid: dataset.metrics.length > 0 && !dataset.issues.some((item) => /missing|ambiguous|conflict|duplicate/iu.test(item)), issues: dataset.issues, fileName: file.name, fileSize: file.size }
  } catch (error) {
    const code = error instanceof WorkbookReadError ? error.code : ''
    const message = code === 'MATRIX_MISSING' ? 'The workbook does not contain a Matrix worksheet.'
      : code === 'INVALID_XML' ? 'The workbook contains malformed XML.'
      : code === 'BROKEN_RELATIONSHIP' || code === 'MISSING_PART' ? 'The workbook contains a broken worksheet, shared-string or comment relationship.'
      : 'The workbook could not be read. It may be encrypted, damaged or unsupported.'
    return { dataset: null, valid: false, issues: [message], fileName: file.name, fileSize: file.size }
  }
}
