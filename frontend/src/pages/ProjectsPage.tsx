import { CalendarDays, ChevronRight, Download, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { DemoNotice, EmptyState, PageHeader, StatusBadge } from '../components/WorkspaceUI'
import { loadDemoWorkspace } from '../services/demoDataService'

const demoProjects = loadDemoWorkspace().projects

export default function ProjectsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('query') ?? ''
  const [team, setTeam] = useState('All teams')
  const [status, setStatus] = useState('All statuses')
  const [workflow, setWorkflow] = useState('All workflows')
  const [owner, setOwner] = useState('All owners')
  const [date, setDate] = useState('All dates')
  const [selectedId, setSelectedId] = useState(demoProjects[0].id)

  const filtered = useMemo(() => demoProjects.filter((project) => {
    const needle = query.trim().toLowerCase()
    const queryMatch = !needle || [project.name, project.owner, project.vertical, project.team].some((value) => value.toLowerCase().includes(needle))
    const dateMatch = date === 'All dates' || project.updatedAt.includes(date)
    return queryMatch && (team === 'All teams' || project.team === team)
      && (status === 'All statuses' || project.status === status)
      && (workflow === 'All workflows' || project.workflow === workflow)
      && (owner === 'All owners' || project.owner === owner) && dateMatch
  }), [query, team, status, workflow, owner, date])

  const selected = demoProjects.find((project) => project.id === selectedId) ?? filtered[0] ?? null
  const unique = (values: string[]) => [...new Set(values)]
  const updateQuery = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('query', value)
    else next.delete('query')
    setSearchParams(next, { replace: true })
  }

  return (
    <div className="workspace-page">
      <PageHeader eyebrow="Project workspace" title="Projects and History"
        description="Search demonstration projects, inspect details and review processing-run history." />
      <DemoNotice>No project on this page is a real research project. Changes and downloads are disabled or local-only.</DemoNotice>

      <section className="workspace-card filter-panel" aria-label="Project filters">
        <label className="filter-search"><Search size={17} /><span className="visually-hidden">Search projects</span>
          <input type="search" value={query} onChange={(event) => updateQuery(event.target.value)} placeholder="Search projects, owners or teams" /></label>
        <label><span>Team</span><select value={team} onChange={(event) => setTeam(event.target.value)}><option>All teams</option>{unique(demoProjects.map((item) => item.team)).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option>{unique(demoProjects.map((item) => item.status)).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Workflow</span><select value={workflow} onChange={(event) => setWorkflow(event.target.value)}><option>All workflows</option>{unique(demoProjects.map((item) => item.workflow)).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Owner</span><select value={owner} onChange={(event) => setOwner(event.target.value)}><option>All owners</option>{unique(demoProjects.map((item) => item.owner)).map((value) => <option key={value}>{value}</option>)}</select></label>
        <label><span>Updated</span><select value={date} onChange={(event) => setDate(event.target.value)}><option>All dates</option><option>28 Sep</option><option>27 Sep</option><option>26 Sep</option><option>24 Sep</option></select></label>
      </section>

      <div className="split-workspace project-workspace">
        <section className="workspace-card table-card">
          <header className="card-heading"><div><span className="section-kicker">{filtered.length} results</span><h2>Project register</h2></div></header>
          {filtered.length === 0 ? <EmptyState title="No projects found" description="Adjust the search or filters to see demonstration projects." /> :
            <div className="table-scroll"><table className="interactive-table"><thead><tr><th>Project</th><th>Team</th><th>Owner</th><th>Updated</th><th>Status</th><th><span className="visually-hidden">Open</span></th></tr></thead>
              <tbody>{filtered.map((project) => <tr key={project.id} className={selected?.id === project.id ? 'is-selected' : ''}>
                <td><button type="button" className="table-primary" onClick={() => setSelectedId(project.id)}>{project.name}<small>{project.workflow}</small></button></td>
                <td>{project.team}</td><td>{project.owner}</td><td>{project.updatedAt}</td><td><StatusBadge value={project.status} /></td>
                <td><button type="button" className="icon-button table-open" onClick={() => setSelectedId(project.id)} aria-label={`Open ${project.name}`}><ChevronRight size={17} /></button></td>
              </tr>)}</tbody></table></div>}
        </section>

        <aside className="workspace-card detail-panel" aria-live="polite">
          {selected ? <>
            <header><span className="section-kicker">Project details</span><h2>{selected.name}</h2><StatusBadge value={selected.status} /></header>
            <dl className="detail-list"><div><dt>Vertical</dt><dd>{selected.vertical}</dd></div><div><dt>Team</dt><dd>{selected.team}</dd></div>
              <div><dt>Owner</dt><dd>{selected.owner}</dd></div><div><dt>Workflow</dt><dd>{selected.workflow}</dd></div><div><dt>Files</dt><dd>{selected.files}</dd></div>
              <div><dt>Demo Accuracy</dt><dd>{selected.demoAccuracy === null ? 'Not calculated' : `${selected.demoAccuracy}% (demo)`}</dd></div>
              <div><dt>Demo Confidence</dt><dd>{selected.demoConfidence === null ? 'Not calculated' : `${selected.demoConfidence}% (demo)`}</dd></div></dl>
            <section className="run-history"><div className="card-heading"><div><span className="section-kicker">Run history</span><h3>Processing attempts</h3></div></div>
              {selected.runs.length ? <ol>{selected.runs.map((run) => <li key={run.id}><span className="history-marker" /><div><strong>{run.outputLabel ?? 'No output produced'}</strong><small><CalendarDays size={13} /> {run.startedAt} · {run.inputFiles} files</small></div><StatusBadge value={run.status} /></li>)}</ol>
                : <EmptyState title="No runs yet" description="This demonstration project is still a draft." />}</section>
            <button type="button" className="secondary-button full-width" disabled title="Demonstration outputs cannot be downloaded"><Download size={17} /> Output download unavailable</button>
          </> : <EmptyState title="Choose a project" description="Select a project to inspect its demonstration history." />}
        </aside>
      </div>
    </div>
  )
}
