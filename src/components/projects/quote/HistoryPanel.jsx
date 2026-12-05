import { useState } from 'react'
import { ChevronDown, History } from 'lucide-react'
import { useResource } from '../../../hooks/useResource'
import { queryPath } from '../../../services/workspace'
import { dateLabel } from '../../../utils/format'
import { ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { PaginationNav } from '../../workspace/Pagination'

/**
 * Collapsed "History" list. Nothing is loaded until the user opens it.
 * `path` is the revisions list URL; `describe(item)` returns the main text of a row.
 */
export function HistoryPanel({ path, describe, title = 'History' }) {
  const [open, setOpen] = useState(false)
  const [pages, setPages] = useState([])
  const resource = useResource(open ? queryPath(path, { limit: 10, before: pages.at(-1) }) : null)
  const items = resource.data?.items || []

  return <details className="quote-history" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><History size={16} aria-hidden="true" /><span>{title}</span><ChevronDown size={16} aria-hidden="true" /></summary>
    {open && <div className="quote-history-body">
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading ? <ListSkeleton variant="list" label="Loading history…" /> : <>
        {items.length
          ? <ol>{items.map((item, index) => <li key={item._id || index}>
              <strong>{describe(item)}</strong>
              {/* Saved prices use createdAt; issued quotes use issuedAt. */}
              <span className="muted">{dateLabel(item.createdAt || item.issuedAt)}</span>
            </li>)}</ol>
          : <p className="muted">No earlier versions.</p>}
        {(pages.length > 0 || resource.data?.next) && <div className="quote-history-pager">
          <PaginationNav label={`${title} pages`} page={pages.length + 1} previousLabel="Newer" nextLabel="Older"
            hasPrevious={pages.length > 0} hasNext={Boolean(resource.data?.next)}
            onPrevious={() => setPages(current => current.slice(0, -1))}
            onNext={() => setPages(current => [...current, resource.data.next])} />
        </div>}
      </>}
    </div>}
  </details>
}
