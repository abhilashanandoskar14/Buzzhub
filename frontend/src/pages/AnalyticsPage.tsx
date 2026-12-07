import { Activity, BarChart3, Boxes, Gauge, ShieldCheck, TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAccuracySession } from '../accuracy/accuracySessionStore'
import { useConfidenceSession } from '../confidence/confidenceSessionStore'
import { formatConfidence } from '../engines/confidence/index.ts'
import AccuracyResults from '../components/accuracy/AccuracyResults'
import { DemoNotice, PageHeader } from '../components/WorkspaceUI'
import { loadDemoWorkspace } from '../services/demoDataService'

const { analytics: demoAnalytics, projects: demoProjects } = loadDemoWorkspace()

export default function AnalyticsPage() {
  const { latestRun } = useAccuracySession()
  const { latestRun: latestConfidence } = useConfidenceSession()
  const [dateRange, setDateRange] = useState('Last 6 weeks')
  const [team, setTeam] = useState('All teams')
  const [project, setProject] = useState('All projects')
  const [status, setStatus] = useState('All statuses')
  const [selectedWeek, setSelectedWeek] = useState(demoAnalytics.at(-1)?.label ?? 'W6')
  const [selectedConfidence, setSelectedConfidence] = useState('High')
  const selected = demoAnalytics.find((point) => point.label === selectedWeek) ?? demoAnalytics[0]
  const linePoints = useMemo(() => demoAnalytics.map((point, index) => `${index * 95 + 20},${170 - point.demoAccuracy}`).join(' '), [])
  const filteredProjects = useMemo(() => demoProjects.filter((item) =>
    (team === 'All teams' || item.team === team)
    && (project === 'All projects' || item.name === project)
    && (status === 'All statuses' || item.status === status)), [team, project, status])
  const demoAverage = (values: Array<number | null>) => {
    const available = values.filter((value): value is number => value !== null)
    return available.length ? `${Math.round(available.reduce((sum, value) => sum + value, 0) / available.length)}%` : '—'
  }
  const demoVolume = Math.round(demoAnalytics.reduce((sum, point) => sum + point.volume, 0)
    * filteredProjects.length / demoProjects.length)

  if (latestConfidence) return (
    <div className="workspace-page analytics-page">
      <PageHeader eyebrow="Current browser session" title="Confidence Analytics"
        description={`Explainable Confidence Score 1.0.0 summary for ${latestConfidence.projectName}.`} />
      <div className="privacy-notice" role="note"><ShieldCheck size={18} /><span><strong>This is the current in-memory Confidence result.</strong> It is distinct from demonstration data and persisted review summaries, and clears on refresh, reset or sign-out. <Link to="/confidence-review">Open Confidence Review</Link>.</span></div>
      <section className="analytics-kpis" aria-label="Current Confidence summary">
        {[['Overall confidence',formatConfidence(latestConfidence.summary.score)],['Evidence coverage',formatConfidence(latestConfidence.summary.evidenceCoverage)],['Review completion',formatConfidence(latestConfidence.summary.reviewCompletionRate)],['Total datapoints',latestConfidence.summary.totalDatapoints.toLocaleString()]].map(([label,value])=><article className="workspace-card analytics-kpi" key={label}><span><Gauge size={20}/></span><div><small>{label}</small><strong>{value}</strong><p>Current in-memory Confidence result</p></div></article>)}
      </section>
      <section className="workspace-card"><header className="card-heading"><div><span className="section-kicker">Band distribution</span><h2>Current Confidence result</h2></div></header><div className="distribution-chart">{[['High',latestConfidence.summary.high],['Medium',latestConfidence.summary.medium],['Low',latestConfidence.summary.low],['Blocked',latestConfidence.summary.blocked]].map(([label,value])=><div key={label}><span><i style={{width:`${Number(value)/Math.max(1,latestConfidence.summary.totalDatapoints)*100}%`}}/></span><strong>{label}</strong><small>{value} datapoints</small></div>)}</div><p>Historical Confidence trends and QA calibration are unavailable until persisted summaries and actual QA outcomes are implemented.</p></section>
    </div>
  )

  if (latestRun) return (
    <div className="workspace-page analytics-page">
      <PageHeader eyebrow="Current browser session" title="Accuracy Analytics"
        description={`Explore the latest in-memory Accuracy result for ${latestRun.projectName}.`} />
      <div className="privacy-notice" role="note"><ShieldCheck size={18} /><span><strong>This is the current in-memory calculation.</strong> It is not a historical trend and will be cleared on refresh, reset or sign-out. <Link to="/new-analysis">Open New Analysis</Link>.</span></div>
      <AccuracyResults result={latestRun.result} projectName={latestRun.projectName} />
    </div>
  )

  return (
    <div className="workspace-page analytics-page">
      <PageHeader eyebrow="Decision workspace" title="Analytics"
        description="Explore lightweight interactive views while KPI methodologies remain under specification." />
      <DemoNotice>Every chart and KPI below is synthetic. Run an Accuracy Score analysis to replace this page with the latest in-memory result. Historical Accuracy trends are not available until project persistence exists. <Link to="/new-analysis">Start New Analysis</Link>.</DemoNotice>

      <section className="workspace-card analytics-filters" aria-label="Analytics filters">
        <label><span>Date</span><select value={dateRange} onChange={(event) => setDateRange(event.target.value)}><option>Last 6 weeks</option><option>Current month</option><option>Previous month</option></select></label>
        <label><span>Team</span><select value={team} onChange={(event) => setTeam(event.target.value)}><option>All teams</option>{[...new Set(demoProjects.map((item) => item.team))].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Project</span><select value={project} onChange={(event) => setProject(event.target.value)}><option>All projects</option>{demoProjects.map((item) => <option key={item.id}>{item.name}</option>)}</select></label>
        <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option>{[...new Set(demoProjects.map((item) => item.status))].map((value) => <option key={value}>{value}</option>)}</select></label>
        <span className="filter-context">Showing: {dateRange} · {team} · {project} · {status} · {filteredProjects.length} projects</span>
      </section>

      <section className="analytics-kpis" aria-label="Demonstration KPI cards">
        {[{ label: 'Demo Accuracy', value: demoAverage(filteredProjects.map((item) => item.demoAccuracy)), detail: 'Fixture average; methodology pending', icon: TrendingUp },
          { label: 'Demo Confidence', value: demoAverage(filteredProjects.map((item) => item.demoConfidence)), detail: 'Fixture average; thresholds pending', icon: Gauge },
          { label: 'Processed volume', value: demoVolume.toLocaleString(), detail: 'Scaled synthetic datapoints', icon: Boxes },
          { label: 'Demo Productivity', value: '87', detail: 'Unit pending', icon: Activity }].map((item) => {
          const Icon = item.icon
          return <article className="workspace-card analytics-kpi" key={item.label}><span><Icon size={20} /></span><div><small>{item.label}</small><strong>{item.value}</strong><p>{item.detail}</p></div></article>
        })}
      </section>

      <section className="analytics-grid">
        <article className="workspace-card visual-card wide-visual">
          <header className="card-heading"><div><span className="section-kicker">Placeholder trend</span><h2>Accuracy trend</h2></div><span className="demo-pill">Demo only</span></header>
          <svg className="trend-chart" viewBox="0 0 520 190" role="img" aria-label="Synthetic accuracy trend over six weeks">
            <path className="chart-grid-line" d="M20 50 H500 M20 100 H500 M20 150 H500" />
            <polyline points={linePoints} className="chart-line" />
            {demoAnalytics.map((point, index) => <g key={point.label}><circle cx={index * 95 + 20} cy={170 - point.demoAccuracy} r={selectedWeek === point.label ? 7 : 4}
              className="chart-endpoint chart-control" onClick={() => setSelectedWeek(point.label)}><title>{point.label}: {point.demoAccuracy}% demonstration value</title></circle>
              <text x={index * 95 + 20} y="187" textAnchor="middle">{point.label}</text></g>)}
          </svg>
          <div className="drilldown-strip"><BarChart3 size={18} /><span><strong>{selected.label} drill-down:</strong> demo accuracy {selected.demoAccuracy}%, volume {selected.volume.toLocaleString()}, productivity {selected.productivity}. No business calculation applied.</span></div>
        </article>

        <article className="workspace-card visual-card">
          <header className="card-heading"><div><span className="section-kicker">Placeholder distribution</span><h2>Confidence states</h2></div></header>
          <div className="distribution-chart">{[
            ['High', 46], ['Medium', 31], ['Low', 17], ['Blocked', 6],
          ].map(([label, value]) => <button type="button" key={label} className={selectedConfidence === label ? 'is-selected' : ''} onClick={() => setSelectedConfidence(String(label))}>
            <span><i style={{ width: `${value}%` }} /></span><strong>{label}</strong><small>{value}% demo{selectedConfidence === label ? ' · selected' : ''}</small></button>)}</div>
        </article>

        <article className="workspace-card visual-card">
          <header className="card-heading"><div><span className="section-kicker">Synthetic workload</span><h2>Volume by week</h2></div></header>
          <div className="bar-chart" aria-label="Synthetic processing volume">{demoAnalytics.map((point) => <button type="button" key={point.label} onClick={() => setSelectedWeek(point.label)} className={selectedWeek === point.label ? 'is-selected' : ''}>
            <span style={{ height: `${Math.round(point.volume / 18)}px` }} /><small>{point.label}</small><strong>{point.volume}</strong></button>)}</div>
        </article>

        <article className="workspace-card visual-card wide-visual">
          <header className="card-heading"><div><span className="section-kicker">Team comparison</span><h2>Demonstration productivity and volume</h2></div></header>
          <div className="matrix-table"><div className="matrix-row matrix-head"><span>Team</span><span>Demo productivity</span><span>Volume</span><span>Attention</span></div>
            {[['Finserv', '87', '2,460', '1'], ['Education', '82', '1,980', '2'], ['Home', '79', '1,420', '1'], ['SMB', '85', '1,100', '0'], ['Health', '81', '500', '0']].map((row) =>
              <button type="button" className="matrix-row" key={row[0]} onClick={() => setTeam(row[0])}>{row.map((cell) => <span key={cell}>{cell}</span>)}</button>)}</div>
        </article>
      </section>
    </div>
  )
}
