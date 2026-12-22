import { AlertTriangle } from 'lucide-react'
import { EmptyState } from '../common/EmptyState'
import { Action } from '../workspace/Elements'

// Plain words for each way a report request can fail (see the backend report docs).
function explain(error) {
  if (error.status === 409)
    return { title: 'The data changed', text: 'Records changed while you were moving between pages. Start again from the first page.', action: 'restart' }
  if (error.status === 403)
    return { title: 'You can’t see this report', text: 'Your role doesn’t include everything this report needs. Ask your workspace owner for access.' }
  if (error.status === 404)
    return { title: 'This report isn’t ready yet', text: 'The server doesn’t offer this report yet. Please try again later.' }
  if (error.status === 400 || error.status === 422)
    return { title: 'These filters can’t be used together', text: error.message || 'Change or clear the filters and try again.', action: 'clear' }
  if (error.status === 503)
    return { title: 'The report couldn’t be built right now', text: 'Some of the records it reads are busy or unavailable. Try again in a minute.', action: 'retry' }
  return { title: 'The report didn’t load', text: error.message || 'Check your connection and try again.', action: 'retry' }
}

/** Shown in place of the table when the report request fails. */
export function ReportProblem({ error, retry, restart, clearFilters }) {
  const { title, text, action } = explain(error)
  const button = action === 'restart'
    ? <Action onClick={restart}>Start from page 1</Action>
    : action === 'clear'
      ? <Action variant="secondary" onClick={clearFilters}>Clear filters</Action>
      : action === 'retry'
        ? <Action variant="secondary" onClick={retry}>Try again</Action>
        : null
  return (
    <div role="alert" className="report-problem">
      <EmptyState
        title={title}
        icon={<AlertTriangle size={24} aria-hidden="true" />}
        description={<>
          {text}
          {error.requestId && <small className="report-reference">Support reference: {error.requestId}</small>}
        </>}
        action={button}
      />
    </div>
  )
}
