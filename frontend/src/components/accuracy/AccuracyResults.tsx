import { Download, FilterX, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  emptyAccuracyFilters, filterAccuracyResult, formatAccuracy, displayAccuracyValue,
  type AccuracyCalculationResult, type AccuracyFilterState, type AccuracyReasonCount,
} from '../../engines/accuracy/index.ts'
import { downloadAccuracyWorkbook } from '../../services/accuracyExport'
import { AccuracyDistribution, CorrectDefectDonut, DefectReasonBars, MissingProductImpact, RankedAccuracyBars } from './AccuracyCharts'

const pageSize = 50
const bandOptions = [
  ['BELOW_50', 'Below 50%'], ['50_TO_75', '50% to below 75%'], ['75_TO_90', '75% to below 90%'], ['90_TO_100', '90% to 100%'],
] as const

function filteredReasons(rows: ReturnType<typeof filterAccuracyResult>['rows']): AccuracyReasonCount[] {
  const counts = new Map<string, AccuracyReasonCount>()
  for (const row of rows) {
    if (row.classification === 'CORRECT') continue
    const key = `${row.classification}:${row.reasonCode}`
    const current = counts.get(key)
    counts.set(key, { reasonCode: row.reasonCode, classification: row.classification, count: (current?.count ?? 0) + 1 })
  }
  return [...counts.values()].sort((left, right) => right.count - left.count)
}

export default function AccuracyResults({ result, projectName, onReset }: {
  result: AccuracyCalculationResult; projectName: string; onReset?: () => void
}) {
  const [filters, setFilters] = useState<AccuracyFilterState>(emptyAccuracyFilters)
  const [page, setPage] = useState(1)
  const [includeDetail, setIncludeDetail] = useState(true)
  const [exportStatus, setExportStatus] = useState<'idle' | 'working' | 'error'>('idle')
  const filtered = useMemo(() => filterAccuracyResult(result, filters), [result, filters])
  const reasons = useMemo(() => filteredReasons(filtered.rows), [filtered.rows])
  const pageCount = Math.max(1, Math.ceil(filtered.rows.length / pageSize))
  const visibleRows = filtered.rows.slice((page - 1) * pageSize, page * pageSize)

  function updateFilter<Key extends keyof AccuracyFilterState>(key: Key, value: AccuracyFilterState[Key]) {
    setFilters((current) => ({ ...current, [key]: value })); setPage(1)
  }

  async function exportWorkbook() {
    setExportStatus('working')
    try { await downloadAccuracyWorkbook(result, projectName, includeDetail); setExportStatus('idle') }
    catch { setExportStatus('error') }
  }

  return <div className="accuracy-results">
    <section className="accuracy-kpi-grid" aria-label="Accuracy result summary">
      {[
        ['Overall Accuracy', formatAccuracy(result.overall.accuracy), 'Headline KPI across all eligible atomic points'],
        ['Correct', result.overall.correct.toLocaleString(), 'One point earned per exact semantic match'],
        ['Defects', result.overall.defects.toLocaleString(), 'Eligible points earning zero'],
        ['Total Points', result.overall.eligiblePoints.toLocaleString(), `${result.overall.unscorable} unscorable points excluded`],
        ['Product Coverage', formatAccuracy(result.coverage.percentage), `${result.coverage.matchedProducts} of ${result.coverage.qaProducts} QA products matched`],
      ].map(([label, value, detail]) => <article className="workspace-card accuracy-kpi" key={label}><small>{label}</small><strong>{value}</strong><p>{detail}</p></article>)}
    </section>

    <section className="workspace-card accuracy-filter-panel" aria-label="Accuracy result filters">
      <header><div><span className="section-kicker">Shared result filters</span><h2>Explore the same calculated points</h2></div>
        <button type="button" className="secondary-button" onClick={() => { setFilters(emptyAccuracyFilters); setPage(1) }}><FilterX size={16} /> Clear filters</button></header>
      <div className="accuracy-filter-grid">
        <label className="filter-search"><Search size={16} /><span className="visually-hidden">Search products</span>
          <input type="search" value={filters.productQuery} onChange={(event) => updateFilter('productQuery', event.target.value)} placeholder="Search product name or ID" /></label>
        <label><span>Company</span><select value={filters.companyId} onChange={(event) => updateFilter('companyId', event.target.value)}><option value="">All companies</option>
          {result.companySummaries.map((item) => <option key={item.key} value={item.companyId}>{item.label}</option>)}</select></label>
        <label><span>Product</span><select value={filters.productKey} onChange={(event) => updateFilter('productKey', event.target.value)}><option value="">All products</option>
          {result.productSummaries.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label><span>Metric</span><select value={filters.metricKey} onChange={(event) => updateFilter('metricKey', event.target.value)}><option value="">All metrics</option>
          {result.metricSummaries.map((item) => <option key={item.key} value={item.key}>{item.metricScope} | {item.label}</option>)}</select></label>
        <label><span>Scope</span><select value={filters.metricScope} onChange={(event) => updateFilter('metricScope', event.target.value as AccuracyFilterState['metricScope'])}>
          <option value="">P and C</option><option value="P">Product (P)</option><option value="C">Company (C)</option></select></label>
        <label><span>Result</span><select value={filters.classification} onChange={(event) => updateFilter('classification', event.target.value as AccuracyFilterState['classification'])}>
          <option value="">All results</option><option value="CORRECT">Correct</option><option value="DEFECT">Defect</option><option value="UNSCORABLE">Unscorable</option></select></label>
        <label><span>Reason</span><select value={filters.reasonCode} onChange={(event) => updateFilter('reasonCode', event.target.value as AccuracyFilterState['reasonCode'])}>
          <option value="">All reasons</option>{[...new Set(result.comparisonDetails.map((row) => row.reasonCode))].map((reason) => <option key={reason}>{reason}</option>)}</select></label>
        <label><span>Product Accuracy</span><select value={filters.accuracyBand} onChange={(event) => updateFilter('accuracyBand', event.target.value as AccuracyFilterState['accuracyBand'])}>
          <option value="">All score bands</option>{bandOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      <p className="filter-context">Filtered view: {filtered.rows.length.toLocaleString()} comparison rows · {formatAccuracy(filtered.summary.accuracy)}. Headline KPI above remains the complete run.</p>
    </section>

    <section className="accuracy-chart-grid">
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Complete run</span><h2>Correct versus Defect</h2></header><CorrectDefectDonut summary={result.overall} /></article>
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Filtered view</span><h2>Company Accuracy</h2></header>
        <RankedAccuracyBars items={filtered.companySummaries} label="Company Accuracy ranked lowest first" selectedKey={filters.companyId} onSelect={(key) => updateFilter('companyId', key)} /></article>
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Filtered product metrics</span><h2>Product Accuracy</h2><p>Lowest-performing products first; the chart is capped at 12.</p></header>
        <RankedAccuracyBars items={filtered.productSummaries} label="Product Accuracy ranked lowest first" selectedKey={filters.productKey} onSelect={(key) => updateFilter('productKey', key)} /></article>
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Filtered P and C metrics</span><h2>Metric Accuracy</h2></header>
        <RankedAccuracyBars items={filtered.metricSummaries} label="Metric Accuracy ranked lowest first" selectedKey={filters.metricKey} onSelect={(key) => updateFilter('metricKey', key)} limit={24} /></article>
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Filtered outcomes</span><h2>Defect Reasons</h2></header><DefectReasonBars reasons={reasons} /></article>
      <article className="workspace-card accuracy-chart-card"><header><span className="section-kicker">Filtered products</span><h2>Accuracy Distribution</h2></header><AccuracyDistribution items={filtered.productSummaries} /></article>
      <article className="workspace-card accuracy-chart-card accuracy-chart-wide"><header><span className="section-kicker">Structural omissions</span><h2>Missing-product Impact</h2></header>
        <MissingProductImpact overall={result.overall} matchedOnly={result.matchedOnly} /></article>
    </section>

    <section className="workspace-card accuracy-detail-card">
      <header className="card-heading"><div><span className="section-kicker">{filtered.rows.length.toLocaleString()} comparison rows</span><h2>Comparison Detail</h2></div>
        <span>Page {page} of {pageCount}</span></header>
      <div className="table-scroll"><table><thead><tr><th>Company</th><th>Company ID</th><th>Product</th><th>Product ID</th><th>Scope</th><th>Metric ID</th><th>Metric name</th><th>Primary value</th><th>QA value</th><th>Result</th><th>Reason</th><th>Points</th></tr></thead>
        <tbody>{visibleRows.map((row) => <tr key={row.id}><td>{row.companyName}</td><td><code>{row.companyId}</code></td><td>{row.productName ?? 'Company-level'}</td><td><code>{row.productId ?? '—'}</code></td>
          <td>{row.metricScope}</td><td><code>{row.metricId}</code></td><td>{row.metricName}</td><td className="source-value">{displayAccuracyValue(row.primaryValue)}</td><td className="source-value">{displayAccuracyValue(row.qaValue)}</td>
          <td><span className={`accuracy-result-badge result-${row.classification.toLowerCase()}`}>{row.classification}</span></td><td><code>{row.reasonCode}</code></td><td>{row.pointsEarned} / {row.pointsPossible}</td></tr>)}</tbody></table></div>
      {!visibleRows.length && <p className="chart-empty">No comparison rows match the current filters.</p>}
      <footer className="pagination"><button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
        <span>{Math.min(filtered.rows.length, (page - 1) * pageSize + 1)}–{Math.min(filtered.rows.length, page * pageSize)} of {filtered.rows.length}</span>
        <button type="button" className="secondary-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button></footer>
    </section>

    <section className="workspace-card accuracy-quality-card"><header className="card-heading"><div><span className="section-kicker">Coverage and exceptions</span><h2>Data Quality</h2></div><span>{result.runStatus}</span></header>
      {result.dataQualityIssues.length ? <div className="quality-list">{result.dataQualityIssues.map((item) => <article key={item.id}><strong>{item.code}</strong><span>{item.message}</span>
        <small>{item.source} · {item.rowNumbers?.length ? `Rows ${item.rowNumbers.join(', ')} · ` : ''}{item.excludedPoints ?? 0} points excluded</small></article>)}</div>
        : <p className="chart-empty">No data-quality issues were detected.</p>}
    </section>

    <section className="workspace-card accuracy-export-card"><div><span className="section-kicker">In-memory output</span><h2>Export Excel workbook</h2>
      <p>Creates Dashboard, Summary, Company Results, Product Results, Metric Results, optional Comparison Detail and Data Quality worksheets. Dashboard charts are embedded as static images.</p>
      <label className="export-detail-choice"><input type="checkbox" checked={includeDetail} onChange={(event) => setIncludeDetail(event.target.checked)} /> Include Comparison Detail source values</label>
      <small>Clear this option when the detailed Primary and QA values should not leave the browser.</small></div>
      <div><button type="button" className="primary-button accuracy-export-button" disabled={exportStatus === 'working'} onClick={() => void exportWorkbook()}><Download size={17} /> {exportStatus === 'working' ? 'Preparing workbook…' : 'Export .xlsx'}</button>
        {exportStatus === 'error' && <p role="alert">The workbook could not be created in this browser. No data was uploaded.</p>}</div></section>
    {onReset && <div className="accuracy-reset"><button type="button" className="secondary-button" onClick={onReset}>Reset and release this analysis</button></div>}
  </div>
}
