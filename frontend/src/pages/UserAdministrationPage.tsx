import { Search, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { Dialog, EmptyState, PageHeader, StatusBadge } from '../components/WorkspaceUI'
import { completeStepUp, createMfaOperation, executeReset, listMfaUsers, startStepUp, type MfaUser } from '../services/mfaAdminApi'

export default function UserAdministrationPage() {
  const { user } = useAuth()
  const [items, setItems] = useState<MfaUser[]>([]), [search, setSearch] = useState(''), [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(0), [pageCursors, setPageCursors] = useState<(string | null)[]>([null])
  const [nextCursor, setNextCursor] = useState<string | null>(null), [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<MfaUser | null>(null), [reason, setReason] = useState('DEVICE_REPLACEMENT')
  const [password, setPassword] = useState(''), [code, setCode] = useState(''), [message, setMessage] = useState('')
  const [phase, setPhase] = useState<'confirm' | 'mfa'>('confirm'), [busy, setBusy] = useState(false)
  const step = useRef<{ op: string; session: string } | null>(null), generation = useRef(0)

  const load = useCallback(async (query: string, cursor: string | null, requestedPage: number) => {
    const current = ++generation.current
    setLoading(true)
    try {
      const result = await listMfaUsers(query, cursor)
      if (current !== generation.current) return
      setItems(result.users); setNextCursor(result.nextCursor); setPage(requestedPage); setMessage('')
    } catch {
      if (current === generation.current) setMessage('The protected user directory is unavailable. No demonstration users are shown.')
    } finally { if (current === generation.current) setLoading(false) }
  }, [])

  useEffect(() => {
    const task = window.setTimeout(() => { void load('', null, 0) }, 0)
    return () => { window.clearTimeout(task); generation.current += 1 }
  }, [load])

  function close() {
    generation.current += 1
    setSelected(null); setPassword(''); setCode(''); setPhase('confirm'); setBusy(false); step.current = null
  }

  async function begin() {
    if (!selected || busy) return
    const current = generation.current
    setBusy(true); setMessage('')
    try {
      const operation = await createMfaOperation(selected.userId, reason)
      const challenge = await startStepUp(operation.operationId, password)
      if (current !== generation.current) return
      step.current = { op: operation.operationId, session: challenge.session }; setPhase('mfa')
    } catch { if (current === generation.current) setMessage('Fresh Administrator authentication could not be started. No reset occurred.') }
    finally { setPassword(''); if (current === generation.current) setBusy(false) }
  }

  async function finish() {
    if (!step.current || busy) return
    const current = generation.current, pending = step.current
    setBusy(true); setMessage('')
    try {
      const approved = await completeStepUp(pending.op, pending.session, code)
      if (current !== generation.current) return
      await executeReset(pending.op, approved.approval)
      if (current !== generation.current) return
      close(); setMessage('Reset completed. The user must privately enroll a new authenticator before normal access is restored.')
      await load(appliedSearch, pageCursors[page], page)
    } catch { if (current === generation.current) setMessage('Reset was not reported complete. Reconcile the protected operation before retrying.') }
    finally { setCode(''); if (current === generation.current) setBusy(false) }
  }

  function submitSearch(event: FormEvent) { event.preventDefault(); const query = search.trim(); setAppliedSearch(query); setPageCursors([null]); void load(query, null, 0) }
  function nextPage() { if (!nextCursor) return; const cursors = [...pageCursors]; cursors[page + 1] = nextCursor; setPageCursors(cursors); void load(appliedSearch, nextCursor, page + 1) }

  return <div className="workspace-page">
    <PageHeader eyebrow="Administrator workspace" title="User Administration" description="Server-authorized MFA recovery using authoritative Cognito and BuzzHub profiles." />
    <section className="real-identity-card"><ShieldCheck /><div><small>Approving Administrator</small><strong>{user?.fullName}</strong><p>Server verified</p></div></section>
    {message && <p role="status" className="auth-form-message">{message}</p>}
    <form className="workspace-card filter-panel compact-filters" onSubmit={submitSearch}><label className="filter-search"><Search /><span className="visually-hidden">Search registered email</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search registered email" /></label><button className="secondary-button" type="submit">Search</button></form>
    <section className="workspace-card table-card" aria-busy={loading}>
      <header className="card-heading"><div><span className="section-kicker">Authoritative directory</span><h2>BuzzHub users</h2></div><span>Page {page + 1} · {items.length} shown</span></header>
      {!loading && items.length === 0 ? <EmptyState title="No users found" description="Adjust the search or retry." /> : <div className="table-scroll" tabIndex={0}><table><thead><tr><th>User</th><th>Role</th><th>Team</th><th>Account</th><th>MFA</th><th>Action</th></tr></thead><tbody>{items.map(item => <tr key={item.userId}><td><strong>{item.name}</strong><small className="cell-secondary">{item.email}</small></td><td>{item.role}</td><td>{item.team}</td><td><StatusBadge value={item.status} /></td><td><StatusBadge value={item.mfaStatus} /></td><td><button className="table-action" disabled={item.userId === user?.userId || item.status !== 'ACTIVE' || item.mfaStatus === 'UNAVAILABLE'} onClick={() => setSelected(item)}>Reset authenticator</button></td></tr>)}</tbody></table></div>}
      <div className="pagination-controls" aria-label="User directory pages"><button type="button" disabled={page === 0 || loading} onClick={() => void load(appliedSearch, pageCursors[page - 1], page - 1)}>Previous</button><span>Page {page + 1}</span><button type="button" disabled={!nextCursor || loading} onClick={nextPage}>Next</button></div>
    </section>
    {selected && <Dialog title={`Reset authenticator for ${selected.name}`} description="This signs the selected user out, removes their registered software token, and requires private re-enrollment." onClose={close}><div className="dialog-form">{phase === 'confirm' ? <><label className="field"><span>Controlled reason</span><select value={reason} onChange={event => setReason(event.target.value)}><option value="DEVICE_REPLACEMENT">Device replacement</option><option value="LOST_DEVICE">Lost device</option></select></label><label className="field"><span>Your BuzzHub password</span><input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label><button className="primary-button" disabled={!password || busy} onClick={() => void begin()}>{busy ? 'Verifying…' : 'Continue to MFA proof'}</button></> : <><label className="field"><span>Code from your current authenticator</span><input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label><button className="primary-button" disabled={code.length !== 6 || busy} onClick={() => void finish()}>{busy ? 'Resetting…' : 'Verify and reset'}</button></>}</div></Dialog>}
  </div>
}
