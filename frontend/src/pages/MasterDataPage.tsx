import { Edit3, Plus, Search, ToggleLeft } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { DemoNotice, Dialog, EmptyState, PageHeader, StatusBadge } from '../components/WorkspaceUI'
import type { MasterRecord } from '../models/demo'
import { loadDemoWorkspace } from '../services/demoDataService'

type Draft = Pick<MasterRecord, 'category' | 'label' | 'code' | 'status'>
const emptyDraft: Draft = { category: 'Vertical', label: '', code: '', status: 'Active' }
const demoMasterRecords = loadDemoWorkspace().masterRecords

export default function MasterDataPage() {
  const [records, setRecords] = useState<MasterRecord[]>(() => structuredClone(demoMasterRecords))
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All categories')
  const [status, setStatus] = useState('All statuses')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const filtered = useMemo(() => records.filter((record) => (!query.trim() || `${record.label} ${record.code}`.toLowerCase().includes(query.trim().toLowerCase()))
    && (category === 'All categories' || record.category === category) && (status === 'All statuses' || record.status === status)), [records, query, category, status])

  function openCreate() { setEditingId('new'); setDraft(emptyDraft) }
  function openEdit(record: MasterRecord) { setEditingId(record.id); setDraft({ category: record.category, label: record.label, code: record.code, status: record.status }) }
  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft.label.trim() || !draft.code.trim()) return
    if (editingId === 'new') {
      setRecords((current) => [...current, { ...draft, label: draft.label.trim(), code: draft.code.trim().toUpperCase(), id: `local-${current.length + 1}`, updatedAt: 'Local session' }])
    } else {
      setRecords((current) => current.map((record) => record.id === editingId ? { ...record, ...draft, label: draft.label.trim(), code: draft.code.trim().toUpperCase(), updatedAt: 'Local session' } : record))
    }
    setEditingId(null)
  }

  return (
    <div className="workspace-page">
      <PageHeader eyebrow="Controlled reference workspace" title="Master Data"
        description="Explore Administrator-oriented local create, edit and deactivate interactions."
        actions={<button className="primary-button" type="button" onClick={openCreate}><Plus size={17} /> Add demonstration record</button>} />
      <DemoNotice>Records are synthetic. Mutations exist only in memory and disappear when the page reloads.</DemoNotice>

      <section className="workspace-card filter-panel compact-filters">
        <label className="filter-search"><Search size={17} /><span className="visually-hidden">Search master data</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search label or code" /></label>
        <label><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option>All categories</option><option>Vertical</option><option>Workflow</option><option>Reference label</option></select></label>
        <label><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option>All statuses</option><option>Active</option><option>Inactive</option></select></label>
      </section>

      <section className="workspace-card table-card">
        <header className="card-heading"><div><span className="section-kicker">{filtered.length} records</span><h2>Reference register</h2></div></header>
        {filtered.length ? <div className="table-scroll"><table><thead><tr><th>Label</th><th>Code</th><th>Category</th><th>Status</th><th>Updated</th><th>Local actions</th></tr></thead><tbody>
          {filtered.map((record) => <tr key={record.id}><td><strong className="cell-primary">{record.label}</strong></td><td><code>{record.code}</code></td><td>{record.category}</td><td><StatusBadge value={record.status} /></td><td>{record.updatedAt}</td><td><div className="row-actions"><button className="table-action" type="button" onClick={() => openEdit(record)}><Edit3 size={15} /> Edit</button>
            <button className="table-action" type="button" onClick={() => setRecords((current) => current.map((item) => item.id === record.id ? { ...item, status: item.status === 'Active' ? 'Inactive' : 'Active', updatedAt: 'Local session' } : item))}><ToggleLeft size={16} /> {record.status === 'Active' ? 'Deactivate' : 'Activate'}</button></div></td></tr>)}
        </tbody></table></div> : <EmptyState title="No master records" description="Adjust filters or add a local demonstration record." />}
      </section>

      {editingId && <Dialog title={editingId === 'new' ? 'Add demonstration record' : 'Edit demonstration record'} description="This change is local and non-persistent." onClose={() => setEditingId(null)}>
        <form className="dialog-form" onSubmit={save}>
          <label className="field"><span>Category</span><select value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value as Draft['category'] }))}><option>Vertical</option><option>Workflow</option><option>Reference label</option></select></label>
          <label className="field"><span>Label</span><input autoFocus value={draft.label} maxLength={80} onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))} /></label>
          <label className="field"><span>Code</span><input value={draft.code} maxLength={20} onChange={(event) => setDraft((current) => ({ ...current, code: event.target.value }))} /></label>
          <label className="field"><span>Status</span><select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as Draft['status'] }))}><option>Active</option><option>Inactive</option></select></label>
          <footer className="dialog-actions"><button type="button" className="secondary-button" onClick={() => setEditingId(null)}>Cancel</button><button type="submit" className="primary-button" disabled={!draft.label.trim() || !draft.code.trim()}>Save locally</button></footer>
        </form>
      </Dialog>}
    </div>
  )
}
