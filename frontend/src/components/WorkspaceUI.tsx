import { AlertTriangle, Database, Inbox, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

export function DemoNotice({ children = 'All values on this page are deterministic demonstration data.' }: { children?: ReactNode }) {
  return <div className="demo-notice" role="note"><Database size={16} /> <span><strong>Demonstration data</strong> — {children}</span></div>
}

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <header className="workspace-header">
      <div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
      {actions && <div className="workspace-header-actions">{actions}</div>}
    </header>
  )
}

export function StatusBadge({ value }: { value: string }) {
  const slug = value.toLowerCase().replaceAll(' ', '-').replaceAll('_', '-')
  return <span className={`status-chip workspace-status status-${slug}`}>{value}</span>
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return <div className="empty-state"><Inbox size={30} /><strong>{title}</strong><p>{description}</p></div>
}

export function InlineAlert({ children }: { children: ReactNode }) {
  return <div className="inline-alert" role="alert"><AlertTriangle size={18} /><span>{children}</span></div>
}

export function Dialog({ title, description, children, onClose }: {
  title: string
  description: string
  children: ReactNode
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('keydown', closeOnEscape)
      previousFocus?.focus()
    }
  }, [])

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section ref={dialogRef} tabIndex={-1} className="workspace-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title">
        <header><div><h2 id="workspace-dialog-title">{title}</h2><p>{description}</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}
