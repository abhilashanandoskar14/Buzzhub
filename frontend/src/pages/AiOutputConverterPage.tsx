/* oxlint-disable react/immutability -- Workbook values intentionally live in an ephemeral, non-persistent session outside React state. */
import { Check, ChevronLeft, ChevronRight, Download, FileCheck2, FileSpreadsheet, LockKeyhole, RotateCcw, ShieldCheck, UploadCloud } from 'lucide-react'
import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { InlineAlert, PageHeader } from '../components/WorkspaceUI'
import {
  CONVERTER_FIELDS, INITIAL_RESEARCH_NEEDED, analyseColumnMapping, buildConverterOutput, displayCell,
  findEvidenceSheet, validateConverterFile, validateConverterRows, validateMapping,
  type ColumnMapping, type ConverterOutput, type ConverterValidation, type ConverterValidationSummary,
  type ConverterWorkbook, type MappingAnalysis,
} from '../services/aiConverterCore'
import { downloadConvertedWorkbook, parseConverterWorkbook } from '../services/aiConverterWorkbook'
import { formatFileSize } from '../services/localFileValidation'

const steps = ['Select file', 'Detect structure', 'Map columns', 'Validate data', 'Review duplicates', 'Preview output', 'Download Excel']
type FileMetadata = { name: string; size: number }

class ConverterMemory {
  workbook: ConverterWorkbook | null = null
  analysis: MappingAnalysis | null = null
  validation: ConverterValidation | null = null
  output: ConverterOutput | null = null
  sourceSheet = ''
  clear() { this.workbook = null; this.analysis = null; this.validation = null; this.output = null; this.sourceSheet = '' }
}

const converterMemory = new WeakMap<object, ConverterMemory>()
function memoryFor(key: object) {
  const existing = converterMemory.get(key)
  if (existing) return existing
  const created = new ConverterMemory()
  converterMemory.set(key, created)
  return created
}
function clearMemoryFor(key: object) {
  converterMemory.get(key)?.clear()
  converterMemory.delete(key)
}

function emptyMapping(): ColumnMapping {
  return Object.fromEntries(CONVERTER_FIELDS.map(({ field }) => [field, null])) as ColumnMapping
}

export default function AiOutputConverterPage() {
  const [memoryKey] = useState<object>(() => ({}))
  const memory = memoryFor(memoryKey)
  const [step, setStep] = useState(0)
  const [metadata, setMetadata] = useState<FileMetadata | null>(null)
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [selectedSheet, setSelectedSheet] = useState('')
  const [mapping, setMapping] = useState<ColumnMapping>(emptyMapping)
  const [summary, setSummary] = useState<ConverterValidationSummary | null>(null)
  const [resolutions, setResolutions] = useState<Record<string, number>>({})
  const [working, setWorking] = useState<'idle' | 'reading' | 'exporting'>('idle')
  const [error, setError] = useState('')
  function clearSensitiveData() {
    memory.clear()
  }

  function reset() {
    clearSensitiveData()
    setStep(0); setMetadata(null); setSheetNames([]); setSelectedSheet(''); setMapping(emptyMapping())
    setSummary(null); setResolutions({}); setError(''); setWorking('idle')
  }

  useEffect(() => () => clearMemoryFor(memoryKey), [memoryKey])

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const fileError = validateConverterFile(file)
    if (fileError) { reset(); setError(fileError); return }
    reset(); setMetadata({ name: file.name, size: file.size }); setWorking('reading')
    try {
      const workbook = await parseConverterWorkbook(file)
      memory.workbook = workbook
      const names = workbook.sheets.map((sheet) => sheet.name)
      const evidence = findEvidenceSheet(names)
      setSheetNames(names); setSelectedSheet(evidence ?? ''); setStep(1)
      if (!evidence) setError('An Evidence sheet was not found. Select the source sheet from the available worksheets.')
    } catch (caught) {
      memory.clear(); setMetadata(null); setError(caught instanceof Error ? caught.message : 'The workbook could not be read.')
    } finally { setWorking('idle') }
  }

  function detectStructure() {
    const sheet = memory.workbook?.sheets.find((candidate) => candidate.name === selectedSheet)
    if (!sheet) { setError('Select an available source sheet.'); return }
    const analysis = analyseColumnMapping(sheet.rows)
    memory.analysis = analysis; memory.sourceSheet = sheet.name
    setMapping(analysis.mapping); setError(''); setStep(2)
  }

  const mappingErrors = useMemo(() => validateMapping(mapping), [mapping])
  function validateRows() {
    const sheet = memory.workbook?.sheets.find((candidate) => candidate.name === memory.sourceSheet)
    if (!sheet) { setError('The selected source sheet is no longer available. Start a new conversion.'); return }
    try {
      const validation = validateConverterRows(sheet.rows, mapping)
      memory.validation = validation; memory.output = null
      setSummary(validation.summary); setResolutions({}); setError(''); setStep(3)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'The data could not be validated.') }
  }

  function buildPreview() {
    const validation = memory.validation
    if (!validation) return
    try {
      const output = buildConverterOutput(validation, resolutions)
      if (!output.rows.length || !output.metrics.length) throw new Error('The conversion has no output rows or Metric columns.')
      memory.output = output; setError(''); setStep(5)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'The preview could not be created.') }
  }

  function continueFromValidation() {
    if (!summary?.validRows || !summary.uniqueMetrics) { setError('Fix the blocking data issues before continuing.'); return }
    if (memory.validation?.duplicateGroups.length) { setStep(4); setError(''); return }
    buildPreview()
  }

  async function download() {
    const workbook = memory.workbook; const validation = memory.validation; const output = memory.output
    if (!workbook || !validation || !output || !metadata) { setError('The in-memory conversion is no longer available. Start a new conversion.'); return }
    setWorking('exporting'); setError('')
    try {
      const filename = await downloadConvertedWorkbook({ originalFilename: metadata.name, sourceSheet: memory.sourceSheet,
        exportInfo: workbook.exportInfo, validation, output, mapping, convertedAt: new Date() })
      if (filename) setStep(6)
    } catch { setError('Excel export failed. The source workbook remains local; retry or start a new conversion.') }
    finally { setWorking('idle') }
  }

  const analysis = memory.analysis; const validation = memory.validation; const output = memory.output
  const unresolvedDuplicates = validation?.duplicateGroups.filter((group) => !group.records.some((record) => resolutions[group.id] === record.sourceRow)).length ?? 0
  const previewMetrics = output?.metrics.slice(0, 6) ?? []; const previewRows = output?.rows.slice(0, 8) ?? []

  return <div className="workspace-page converter-workflow-page">
    <PageHeader eyebrow="Local research utility" title="AI Output Converter" description="Turn Evidence rows into a dynamic research matrix entirely in this browser. No workbook values are uploaded or retained." />
    <div className="privacy-notice" role="note"><ShieldCheck size={18} /><span><strong>Private, local processing.</strong> The selected workbook stays in browser memory and is cleared on refresh, sign-out or reset. BuzzHub does not store its values, sources or reasoning.</span></div>
    <ol className="stepper converter-stepper" aria-label="Converter progress">{steps.map((label, index) => <li key={label} className={index === step ? 'is-active' : index < step ? 'is-complete' : ''}><span>{index < step ? <Check size={15} /> : index + 1}</span><strong>{label}</strong></li>)}</ol>

    <section className="workspace-card workflow-panel converter-panel">
      {step === 0 && <div className="form-section"><div className="section-heading"><span>Step 1</span><h2>Select AI output</h2><p>Choose one `.xlsx` file up to 10 MB. Reading begins only after you select it.</p></div>
        <label className="accuracy-upload-empty converter-file-picker"><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void selectFile(event)} disabled={working !== 'idle'} /><UploadCloud size={34} /><strong>{working === 'reading' ? 'Reading workbook…' : 'Select local workbook'}</strong><span>No file content leaves this browser</span><small>Excel workbook · maximum 10 MB</small></label>
      </div>}

      {step === 1 && <div className="form-section"><div className="section-heading"><span>Step 2</span><h2>Detect workbook structure</h2><p>BuzzHub looks for an Evidence sheet while ignoring capitalization and spacing.</p></div>
        <div className="selected-file-strip"><FileSpreadsheet size={25} /><div><strong>{metadata?.name}</strong><span>{metadata ? formatFileSize(metadata.size) : ''} · {sheetNames.length} worksheet(s)</span></div></div>
        <label className="field"><span>Source worksheet</span><select value={selectedSheet} onChange={(event) => { setSelectedSheet(event.target.value); setError('') }}><option value="">Select a worksheet</option>{sheetNames.map((name) => <option key={name}>{name}</option>)}</select><small>Available sheets: {sheetNames.join(', ')}</small></label>
        <div className="workflow-actions"><button type="button" className="secondary-button" onClick={reset}><RotateCcw size={16} /> Start over</button><button type="button" className="primary-button" disabled={!selectedSheet} onClick={detectStructure}>Detect columns <ChevronRight size={17} /></button></div>
      </div>}

      {step === 2 && analysis && <div className="form-section"><div className="section-heading"><span>Step 3</span><h2>Map source columns</h2><p>Exact headers and approved aliases are detected automatically. Review every required field before continuing.</p></div>
        {(analysis.ambiguousFields.length > 0 || analysis.missingRequiredFields.length > 0) && <InlineAlert>Complete the highlighted required or ambiguous mappings. BuzzHub will not guess uncertain matches.</InlineAlert>}
        <div className="converter-mapping-table">{CONVERTER_FIELDS.map((definition) => { const selected = mapping[definition.field]; const samples = selected === null ? [] : analysis.columns.find((column) => column.index === selected)?.samples ?? []
          return <div className="converter-mapping-row" key={definition.field}><div><strong>{definition.label}</strong><small>{definition.required ? 'Required' : 'Optional'}</small></div><label><span className="visually-hidden">Source column for {definition.label}</span><select value={selected ?? ''} aria-invalid={definition.required && selected === null} onChange={(event) => setMapping((current) => ({ ...current, [definition.field]: event.target.value === '' ? null : Number(event.target.value) }))}><option value="">Not mapped</option>{analysis.columns.map((column) => <option key={column.index} value={column.index}>{column.header}</option>)}</select></label><div className="mapping-samples"><small>Sample</small><span>{samples.length ? samples.join(' · ') : 'No sample values'}</span></div></div>})}</div>
        <div className="workflow-actions"><button type="button" className="secondary-button" onClick={() => setStep(1)}><ChevronLeft size={17} /> Back</button><button type="button" className="primary-button" disabled={mappingErrors.length > 0} onClick={validateRows}>Validate data <ChevronRight size={17} /></button></div>
      </div>}

      {step === 3 && summary && <div className="form-section"><div className="section-heading"><span>Step 4</span><h2>Validation summary</h2><p>Only structural counts and file metadata are shown here. Workbook values are not logged or persisted.</p></div>
        {(summary.invalidRows > 0 || summary.duplicateGroups > 0) && <InlineAlert>{summary.invalidRows ? `${summary.invalidRows} invalid row(s) will be excluded. ` : ''}{summary.duplicateGroups ? `${summary.duplicateGroups} duplicate group(s) must be resolved.` : ''}</InlineAlert>}
        <dl className="converter-summary-grid">
          <div><dt>Source file</dt><dd>{metadata?.name}</dd></div><div><dt>Selected sheet</dt><dd>{memory.sourceSheet}</dd></div><div><dt>Rows read</dt><dd>{summary.rowsRead}</dd></div><div><dt>Valid rows</dt><dd>{summary.validRows}</dd></div><div><dt>Invalid rows</dt><dd>{summary.invalidRows}</dd></div><div><dt>Companies</dt><dd>{summary.uniqueCompanies}</dd></div><div><dt>Products</dt><dd>{summary.uniqueProducts}</dd></div><div><dt>Metrics</dt><dd>{summary.uniqueMetrics}</dd></div><div><dt>Blank values</dt><dd>{summary.blankValues}</dd></div><div><dt>Rows with Source</dt><dd>{summary.rowsWithSource}</dd></div><div><dt>Rows with Reasoning</dt><dd>{summary.rowsWithReasoning}</dd></div><div><dt>Duplicate groups</dt><dd>{summary.duplicateGroups}</dd></div><div><dt>Missing Company IDs</dt><dd>{summary.missingCompanyIds}</dd></div><div><dt>Missing Product IDs</dt><dd>{summary.missingProductIds}</dd></div><div><dt>Missing Metrics</dt><dd>{summary.missingMetrics}</dd></div><div><dt>Unmapped columns</dt><dd>{summary.unmappedColumns}</dd></div><div><dt>Confidence counts</dt><dd>{Object.entries(summary.confidenceCounts).map(([key, value]) => `${key}: ${value}`).join(' · ') || 'None'}</dd></div>
        </dl>
        {summary.warnings.length > 0 && <div className="converter-warnings"><strong>Warnings</strong><ul>{summary.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
        <div className="workflow-actions"><button type="button" className="secondary-button" onClick={() => setStep(2)}><ChevronLeft size={17} /> Back</button><button type="button" className="primary-button" disabled={!summary.validRows || !summary.uniqueMetrics} onClick={continueFromValidation}>{summary.duplicateGroups ? 'Review duplicates' : 'Build preview'} <ChevronRight size={17} /></button></div>
      </div>}

      {step === 4 && validation && <div className="form-section"><div className="section-heading"><span>Step 5</span><h2>Review duplicate records</h2><p>Select exactly one source row for each Company ID + Product ID + Metric group. No selection is made automatically.</p></div>
        <div className="duplicate-groups">{validation.duplicateGroups.map((group) => <fieldset key={group.id}><legend>{group.id} · {group.records[0].company} · {group.records[0].productName} · {group.records[0].metric}</legend>{group.latestSourceRow !== null && <button type="button" className="secondary-button latest-button" onClick={() => setResolutions((current) => ({ ...current, [group.id]: group.latestSourceRow! }))}>Select latest Captured</button>}<div className="table-scroll"><table><thead><tr><th>Use</th><th>Company ID</th><th>Product ID</th><th>Metric ID</th><th>Value</th><th>Confidence</th><th>Captured</th><th>Source</th><th>Reasoning</th><th>Review</th><th>Blocked</th></tr></thead><tbody>{group.records.map((record) => <tr key={record.sourceRow}><td><input type="radio" name={group.id} aria-label={`Use source row ${record.sourceRow}`} checked={resolutions[group.id] === record.sourceRow} onChange={() => setResolutions((current) => ({ ...current, [group.id]: record.sourceRow }))} /></td><td>{record.companyId}</td><td>{record.productId}</td><td>{record.metricId || '—'}</td><td>{displayCell(record.value) || INITIAL_RESEARCH_NEEDED}</td><td>{record.confidence || '—'}</td><td>{displayCell(record.captured) || '—'}</td><td>{record.source ? 'Available' : 'None'}</td><td>{record.reasoning ? 'Available' : 'None'}</td><td>{record.reviewStatus || '—'}</td><td>{record.blocked || '—'}</td></tr>)}</tbody></table></div></fieldset>)}</div>
        <p className="duplicate-progress" role="status">{unresolvedDuplicates} duplicate group(s) still require a selection.</p>
        <div className="workflow-actions"><button type="button" className="secondary-button" onClick={() => setStep(3)}><ChevronLeft size={17} /> Back</button><button type="button" className="primary-button" disabled={unresolvedDuplicates > 0} onClick={buildPreview}>Build preview <ChevronRight size={17} /></button></div>
      </div>}

      {step === 5 && output && <div className="form-section"><div className="section-heading"><span>Step 6</span><h2>Preview converted output</h2><p>This limited preview shows up to 8 products and 6 Metric columns. The download contains all {output.rows.length} product rows and {output.metrics.length + 4} columns.</p></div>
        <div className="table-scroll converter-output-preview"><table><thead><tr><th>Company</th><th>Data Hive Company ID</th><th>Product Name</th><th>Data Hive Product ID</th>{previewMetrics.map((metric) => <th key={metric.key}>{metric.name}</th>)}</tr></thead><tbody>{previewRows.map((row) => <tr key={`${row.companyId}-${row.productId}`}><td>{row.company}</td><td>{row.companyId}</td><td>{row.productName}</td><td>{row.productId}</td>{previewMetrics.map((metric) => { const cell = row.cells[metric.key]; return <td key={metric.key} className={cell ? `converter-confidence-${cell.confidence.toLowerCase().replaceAll('_', '-')}` : ''}>{cell ? displayCell(cell.value) : ''}</td> })}</tr>)}</tbody></table></div>
        <div className="preview-counts"><span><strong>{output.rows.length}</strong> output products</span><span><strong>{output.metrics.length}</strong> dynamic Metrics</span><span><strong>{output.hyperlinkCount}</strong> hyperlinks</span><span><strong>{output.reasoningNoteCount}</strong> notes</span></div>
        <div className="workflow-actions"><button type="button" className="secondary-button" onClick={() => setStep(validation?.duplicateGroups.length ? 4 : 3)}><ChevronLeft size={17} /> Back</button><button type="button" className="primary-button" disabled={working !== 'idle'} onClick={() => void download()}><Download size={17} /> {working === 'exporting' ? 'Creating Excel…' : 'Download converted Excel'}</button></div>
      </div>}

      {step === 6 && <div className="result-state"><span className="result-icon"><FileCheck2 size={30} /></span><span className="eyebrow">Conversion complete</span><h2>Converted Excel downloaded</h2><p>The workbook remains only in browser memory until you reset, refresh or sign out.</p><div className="result-summary"><span><strong>3</strong><small>output sheets</small></span><span><strong>{output?.rows.length ?? 0}</strong><small>product rows</small></span><span><strong>{output?.metrics.length ?? 0}</strong><small>Metric columns</small></span></div><button type="button" className="primary-button" onClick={reset}><RotateCcw size={17} /> Start a new conversion</button></div>}
      {error && <InlineAlert>{error}</InlineAlert>}
      {step > 0 && <footer className="converter-memory-note"><LockKeyhole size={15} /> Refreshing or leaving this route clears the in-memory workbook and conversion.</footer>}
    </section>
  </div>
}
