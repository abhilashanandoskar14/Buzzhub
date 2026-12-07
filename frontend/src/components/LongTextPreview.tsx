import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export default function LongTextPreview({ value, label = 'text' }: { value: string; label?: string }) {
  const id = useId(), anchor = useRef<HTMLSpanElement>(null), closeTimer = useRef<number | undefined>(undefined), [open, setOpen] = useState(false), [pinned, setPinned] = useState(false), [position, setPosition] = useState({ left: 12, top: 12, width: 320 })
  const text = value || '—', lengthy = text.length > 70 || text.includes('\n')
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); setPinned(false); anchor.current?.querySelector('button')?.focus() } }
    window.addEventListener('keydown', close); return () => { window.removeEventListener('keydown', close); window.clearTimeout(closeTimer.current) }
  }, [open])
  if (!lengthy) return <span className="long-text-short">{text}</span>
  const show = () => { window.clearTimeout(closeTimer.current); const rect = anchor.current?.getBoundingClientRect(), width = Math.min(520, window.innerWidth - 24); if (rect) setPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), top: rect.bottom + 248 < window.innerHeight ? rect.bottom + 8 : Math.max(12, rect.top - 248), width }); setOpen(true) }, hide = () => { if (!pinned) closeTimer.current = window.setTimeout(() => setOpen(false), 180) }
  return <span ref={anchor} className="long-text" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
    <span className="long-text-preview">{text}</span>
    <button type="button" aria-expanded={open && pinned} aria-controls={id} onClick={() => { setPinned(value => !value); setOpen(true) }}>Read more</button>
    {open && createPortal(<aside id={id} className="long-text-popover" style={position} role="dialog" aria-label={`Complete ${label}`} onMouseEnter={show} onMouseLeave={hide}>
      <header><strong>{label}</strong><button type="button" aria-label={`Close complete ${label}`} onClick={() => { setOpen(false); setPinned(false) }}>×</button></header><div>{text}</div>
    </aside>, document.body)}
  </span>
}
