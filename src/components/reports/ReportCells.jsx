// Small table cells shared by the report definitions.
import { Badge } from '../common/Badge'
import { TextLink } from '../common/TextLink'
import { blockerLabel, projectHref } from './reportFormat'

export function ProjectCell({ project, step, title }) {
  if (!project?.reference) return <span className="muted">—</span>
  return (
    <div className="report-cell-stack">
      <TextLink to={projectHref(project.reference, step)} className="entity-link">
        {title || project.name || project.reference}
      </TextLink>
      <span className="muted">{title ? project.name || project.reference : project.reference}</span>
    </div>
  )
}

// Main text with a quieter second line, e.g. supplier name and its role.
export function Stack({ main, sub }) {
  return (
    <div className="report-cell-stack">
      <span>{main || '—'}</span>
      {sub && <span className="muted">{sub}</span>}
    </div>
  )
}

export function StateBadge({ map, value, fallback = 'Unknown' }) {
  const entry = map[value]
  return <Badge tone={entry?.tone}>{entry?.label || fallback}</Badge>
}

export function Person({ name }) {
  return name ? <span>{name}</span> : <span className="muted">Not assigned</span>
}

// The first problem in words, plus how many more there are.
export function Blockers({ items, none = 'None' }) {
  if (!items?.length) return <span className="muted">{none}</span>
  const more = items.length - 1
  return (
    <span className="report-blockers">
      {blockerLabel(items[0].code)}
      {more > 0 && <span className="muted"> +{more} more</span>}
    </span>
  )
}
