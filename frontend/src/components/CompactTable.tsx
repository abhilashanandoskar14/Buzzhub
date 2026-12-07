import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { compactTableModel } from './compactTableModel.ts'

export default function CompactTable<T>({ items, renderHeader, renderRow, getKey, emptyMessage, ariaLabel, tableClassName = '', resetKey = '', pageSize = 10 }: {
  items: T[]; renderHeader: () => ReactNode; renderRow: (item: T, index: number) => ReactNode; getKey: (item: T, index: number) => string
  emptyMessage: string; ariaLabel: string; tableClassName?: string; resetKey?: string; pageSize?: number
}) {
  const [pageState, setPageState] = useState({ resetKey, page: 1 }), body = useRef<HTMLDivElement>(null), requestedPage = pageState.resetKey === resetKey ? pageState.page : 1, model = compactTableModel(items.length, requestedPage, pageSize)
  const { totalPages, paginated, page: currentPage, start, scrollable } = model, visible = paginated ? items.slice(start, start + pageSize) : items
  useEffect(() => { body.current?.scrollTo({ top: 0 }) }, [resetKey, currentPage])
  if (!items.length) return <p className="compact-table-empty">{emptyMessage}</p>
  const changePage = (next: number) => setPageState({ resetKey, page: Math.max(1, Math.min(totalPages, next)) })
  return <section className="compact-table-frame" aria-label={ariaLabel}>
    <div ref={body} className={`table-scroll compact-table-scroll${scrollable ? ' is-vertically-scrollable' : ''}`} tabIndex={scrollable ? 0 : undefined} aria-label={scrollable ? `${ariaLabel}; scroll to see more rows` : ariaLabel}>
      <table className={tableClassName}><thead>{renderHeader()}</thead><tbody>{visible.map((item, index) => <Fragment key={getKey(item, start + index)}>{renderRow(item, start + index)}</Fragment>)}</tbody></table>
    </div>
    {scrollable && <p className="compact-table-cue">Scroll to see more rows</p>}
    <footer className="compact-table-footer"><span>Showing records {start + 1}–{start + visible.length} of {items.length}{paginated ? ` · Page ${currentPage} of ${totalPages}` : ''}</span>{paginated && <nav aria-label={`${ariaLabel} pages`}><button type="button" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)}>Previous</button><label>Page <select value={currentPage} onChange={event => changePage(Number(event.target.value))}>{Array.from({ length: totalPages }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label><button type="button" disabled={currentPage === totalPages} onClick={() => changePage(currentPage + 1)}>Next</button></nav>}</footer>
  </section>
}
