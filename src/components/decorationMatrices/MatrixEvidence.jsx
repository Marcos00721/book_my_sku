import { useState } from 'react'
import { Archive, ArchiveRestore, ChevronRight, CopyPlus, Eye, History, Layers3, Pencil, Plus, Send } from 'lucide-react'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { activityActorLabel } from '../../utils/activityDisplay'
import { describeChanges } from '../../utils/decorationRules'
import { Badge } from '../common/Badge'
import { Action, Dialog, Empty, ErrorNotice, ListSkeleton, Loading } from '../workspace/Elements'
import { Pager } from '../workspace/RecordTools'
import { MatrixDefinition, MatrixSummary } from './MatrixView'

const PAGE_SIZE = 25

const formatWhen = value => {
  const time = Date.parse(value)
  return Number.isNaN(time) ? 'Time unavailable' : new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Published versions and the change history share one paged loader. */
export function MatrixEvidence({ path, kind, publishedVersion }) {
  const [pages, setPages] = useState([])
  const resource = useResource(queryPath(`${path}/${kind}`, { limit: PAGE_SIZE, after: pages.at(-1) }))
  const items = resource.data?.items || []
  const history = kind === 'history'

  return <section className="panel matrix-evidence" role="tabpanel">
    <header className="matrix-evidence-head">
      <h2>{history ? 'History' : 'Published versions'}</h2>
      <p className="muted">
        {history
          ? 'Every change made to this matrix, oldest first.'
          : 'Each time you publish, the prices are saved here and never change. Quotes use the current version.'}
      </p>
    </header>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.loading
      ? <ListSkeleton label="Loading…" variant="list" rows={4} />
      : items.length
        ? history
          ? <ol className="matrix-timeline">{items.map(item => <HistoryEvent key={item.id} event={item} />)}</ol>
          : <VersionList path={path} items={items} offset={pages.length * PAGE_SIZE} publishedVersion={publishedVersion} />
        : !resource.error && <Empty title={history ? 'No changes yet' : 'Not published yet'}
            icon={history ? <History size={22} /> : <Layers3 size={22} />}>
            {history ? 'Changes to this matrix will show here.' : 'Publish this matrix to save its first version here.'}
          </Empty>}
    <Pager resource={resource} pages={pages} setPages={setPages} label={history ? 'changes' : 'versions'} />
  </section>
}

// ---------- Published versions ----------

function VersionList({ path, items, offset, publishedVersion }) {
  const [open, setOpen] = useState(null)
  return <>
    <ol className="matrix-versions">
      {items.map((item, index) => {
        const number = offset + index + 1
        const current = item.id === publishedVersion
        return <li key={item.id} className={current ? 'is-current' : undefined}>
          <span className="matrix-version-number" aria-hidden="true">v{number}</span>
          <div className="matrix-version-text">
            <p className="matrix-version-title">
              Version {number}
              {current && <Badge tone="success">Current</Badge>}
            </p>
            <p className="muted">Published {formatWhen(item.publishedAt)}</p>
          </div>
          <Action variant="secondary" onClick={() => setOpen({ id: item.id, number })}
            aria-label={`View prices in version ${number}`}>
            <Eye size={16} aria-hidden="true" />View prices
          </Action>
        </li>
      })}
    </ol>
    {open && <VersionDialog path={path} version={open} close={() => setOpen(null)} />}
  </>
}

function VersionDialog({ path, version, close }) {
  const detail = useResource(`${path}/versions/${version.id}`)
  const data = detail.data
  return <Dialog title={`Version ${version.number} prices`} size="lg" className="matrix-dialog" close={close}
    description={data ? `Published ${formatWhen(data.publishedAt)}. These prices never change.` : undefined}>
    <ErrorNotice error={detail.error} retry={detail.reload} />
    {detail.loading ? <Loading /> : data && <div className="matrix-snapshot">
      <MatrixSummary supplier={data.supplier?.name || '—'} method={data.method?.label || '—'}
        currency={data.content.currency} rules={data.content.rules} />
      <MatrixDefinition content={data.content} />
    </div>}
  </Dialog>
}

// ---------- History ----------

const actions = {
  create: { title: 'Created', Icon: Plus, tone: 'success' },
  copy: { title: 'Created as a copy', Icon: CopyPlus, tone: 'success' },
  edit: { title: 'Edited', Icon: Pencil, tone: 'info' },
  publish: { title: 'Published', Icon: Send, tone: 'primary' },
  archive: { title: 'Archived', Icon: Archive, tone: 'neutral' },
  restore: { title: 'Restored', Icon: ArchiveRestore, tone: 'success' },
}

const ruleCount = content => {
  const count = content?.rules?.length || 0
  return count ? `${count} charge${count === 1 ? '' : 's'}` : 'no charges'
}

/** One or more short sentences saying what the event did. */
function eventSummary(event) {
  switch (event.action) {
    case 'create': return [`Started as a draft with ${ruleCount(event.after)}.`]
    case 'copy': return [`Copied from “${event.before?.name || 'another matrix'}” as a new draft.`]
    case 'publish': return ['These prices became available for quotes.']
    case 'archive': return ['Moved out of the active list.']
    case 'restore': return ['Moved back to the active list.']
    case 'edit': {
      const lines = describeChanges(event.before, event.after)
      return lines.length ? lines : ['Saved with no changes.']
    }
    default: return []
  }
}

const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?'

function HistoryEvent({ event }) {
  const meta = actions[event.action] || { title: String(event.action || 'Change'), Icon: History, tone: 'neutral' }
  const { Icon } = meta
  const actor = event.actor?.displayName || activityActorLabel(event.actor)
  const lines = eventSummary(event)
  const prices = event.action === 'edit'
    ? { before: event.before, after: event.after, label: 'Compare prices' }
    : ['create', 'copy', 'publish'].includes(event.action) && event.after
      ? { after: event.after, label: event.action === 'publish' ? 'View published prices' : 'View prices' }
      : null

  return <li className={`matrix-event tone-${meta.tone}`}>
    <span className="matrix-event-icon" aria-hidden="true"><Icon size={16} /></span>
    <article className="matrix-event-card" aria-label={`${meta.title} by ${actor}`}>
      <header className="matrix-event-head">
        <h3>{meta.title}</h3>
        <time dateTime={event.occurredAt}>{formatWhen(event.occurredAt)}</time>
      </header>
      <p className="matrix-event-actor">
        <span className="matrix-avatar" aria-hidden="true">{initials(actor)}</span>
        {actor}
      </p>
      {lines.length === 1
        ? <p className="matrix-event-summary">{lines[0]}</p>
        : <ul className="matrix-event-changes">{lines.map(line => <li key={line}>{line}</li>)}</ul>}
      {prices && <details className="matrix-event-details">
        <summary><ChevronRight size={16} aria-hidden="true" />{prices.label}</summary>
        <EventPrices before={prices.before} after={prices.after} />
      </details>}
    </article>
  </li>
}

function EventPrices({ before, after }) {
  const [side, setSide] = useState('after')
  const content = before && side === 'before' ? before : after
  return <div className="matrix-snapshot">
    {before && <div className="matrix-segmented" role="group" aria-label="Which prices to show">
      <button type="button" aria-pressed={side === 'before'} onClick={() => setSide('before')}>Before</button>
      <button type="button" aria-pressed={side === 'after'} onClick={() => setSide('after')}>After</button>
    </div>}
    <MatrixDefinition content={content} />
  </div>
}
