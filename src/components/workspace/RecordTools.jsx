import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { RichText } from '../common/RichText'
import {
  activityActorLabel, activityEntityLabel, activityFieldLabel, formatActivityValue, historyActionLabel, readableKey,
} from '../../utils/activityDisplay'
import { Action, Empty, ErrorNotice, Field, ListSkeleton, Loading } from './Elements'
import { Pagination } from './Pagination'

const valueText = (value, field) =>
  value == null || value === '' ? 'Not set' : formatActivityValue(value, field)

const RICH_TEXT_FIELDS = new Set(['description', 'privateNotes', 'notesHtml', 'text'])
const NAMED_FIELDS = new Set(['supplierId', 'categoryId'])

/**
 * One before/after value, in words. Saved ids are swapped for names through
 * `nameFor`; an id with no known name is never shown.
 */
function HistoryValue({ change, value, nameFor }) {
  if (value == null || value === '') return <span className="muted">Not set</span>
  if (RICH_TEXT_FIELDS.has(change.field) && typeof value === 'string') {
    // Reference-list descriptions only allow simple formatting.
    return <RichText value={value} profile={change.listEntry ? 'description' : undefined} />
  }
  if (NAMED_FIELDS.has(change.field)) {
    return nameFor?.(change.field, value) || <span className="muted">{change.field === 'supplierId' ? 'Another supplier' : 'Another category'}</span>
  }
  return formatActivityValue(value, change.field)
}

/** Each change as one row; reference-list changes say which entry they belong to. */
function changeRows(changes = [], categoryName) {
  return changes.flatMap((change) => {
    if (!change.differences) return [change]
    const entry = [change.category && categoryName(change.category), change.key && readableKey(change.key)]
      .filter(Boolean).join(' · ')
    return change.differences.map((diff) => ({ ...diff, entry, listEntry: true }))
  })
}

export function Pager({ resource, pages, setPages, label = 'records' }) {
  return (
    <Pagination
      summary={`${resource.data?.items?.length || 0} ${label}`}
      page={pages.length + 1}
      hasPrevious={pages.length > 0}
      hasNext={Boolean(resource.data?.next)}
      onPrevious={() => setPages((current) => current.slice(0, -1))}
      onNext={() => setPages((current) => [...current, resource.data.next])}
    />
  )
}

export function ReferenceSelect({
  path,
  label,
  value,
  onChange,
  selectedLabel,
  emptyLabel,
  error,
  required = false,
  disabled = false,
  labelFor = (item) => item.label || item.name,
  filter = () => true,
  query = {},
  compact = false,
}) {
  const [search, setSearch] = useState('')
  const [pages, setPages] = useState([])
  const [searchOpen, setSearchOpen] = useState(false)
  const resource = useResource(
    path
      ? queryPath(path, { ...query, search, limit: 50, after: pages.at(-1) })
      : null,
  )
  const items = resource.data?.items || []
  const choices = items.filter(filter)
  return (
    <div className="reference-picker">
      {(!compact || searchOpen) && <Field
        label={`Find ${label.toLowerCase()}`}
        maxLength={80}
        value={search}
        disabled={disabled}
        onChange={(event) => {
          setSearch(event.target.value)
          setPages([])
        }}
      />}
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <Field
        label={label}
        value={value || ''}
        error={error}
        required={required}
        disabled={disabled || resource.loading || Boolean(resource.error)}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {resource.loading
            ? 'Loading choices…'
            : required
              ? 'Choose an option'
              : emptyLabel || 'Not set'}
        </option>
        {value &&
          !choices.some(
            (item) => (item.id || item._id || item.actorId) === value,
          ) && (
            <option value={value}>
              {selectedLabel || 'Current selection'} (saved)
            </option>
          )}
        {choices.map((item) => (
          <option
            key={item.id || item._id || item.actorId}
            value={item.id || item._id || item.actorId}
          >
            {labelFor(item)}
          </option>
        ))}
      </Field>
      {compact && (resource.data?.next || search) && <Action variant="text-button" disabled={disabled}
        onClick={() => {
          setSearchOpen(value => !value)
          if (searchOpen) { setSearch(''); setPages([]) }
        }}>{searchOpen ? 'Hide directory search' : 'Search the full directory'}</Action>}
      {(pages.length > 0 || resource.data?.next) && (
        <Pager
          resource={resource}
          pages={pages}
          setPages={setPages}
          label="choices"
        />
      )}
    </div>
  )
}

export function DuplicateHints({
  path,
  query,
  to,
  labelFor = (item) =>
    [item.name, item.clientCode || item.supplierCode, item.accountLabel]
      .filter(Boolean)
      .join(' · '),
}) {
  const resource = useResource(query && path ? queryPath(path, query) : null)
  if (!query) return null
  return (
    <aside className="notice" aria-label="Possible duplicates">
      <strong>Possible matches</strong>
      {resource.loading ? (
        <Loading variant="inline" label="Checking possible matches…" />
      ) : (
        <>
          <ErrorNotice error={resource.error} retry={resource.reload} />
          {resource.error && (
            <p>
              Matches could not be checked. You may still save a separate
              record.
            </p>
          )}
          {resource.data?.items?.map((item) => (
            <p key={item.id || item._id}>
              {to ? (
                <Link className="app-link" to={`${to}/${item.id || item._id}`}>
                  Open {labelFor(item)}
                </Link>
              ) : (
                labelFor(item)
              )}
            </p>
          ))}
          {resource.data && !resource.data.items?.length && (
            <p>No matches found. This does not guarantee uniqueness.</p>
          )}
          {resource.data?.hasMore && to && (
            <Link className="app-link" to={to}>
              More matches are available in the directory.
            </Link>
          )}
          <p>
            Review matches, or save a separate record. Records are never merged
            automatically.
          </p>
        </>
      )}
    </aside>
  )
}

export function ConflictReview({
  error,
  path,
  values,
  onReview,
  project = (value) => value,
}) {
  const [reviewed, setReviewed] = useState(null)
  const active =
    error?.status === 409 &&
    /VERSION_CONFLICT|SETUP_CHANGED/.test(error.code || '') &&
    error !== reviewed
  const current = useResource(active ? path : null)
  if (!active) return null
  return (
    <section className="notice" aria-label="Review conflicting changes">
      <h3>This record changed while you were editing</h3>
      <p>
        Your draft is preserved. Review the current values before applying your
        edits.
      </p>
      <ErrorNotice error={current.error} retry={current.reload} />
      {current.loading ? (
        <Loading />
      ) : (
        current.data && (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Current</th>
                    <th>Your draft</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(values).map(([key, value]) => (
                    <tr key={key}>
                      <th>{activityFieldLabel(key)}</th>
                      <td>{['notesHtml', 'description'].includes(key) && project(current.data)[key] ? <RichText value={project(current.data)[key]} /> : valueText(project(current.data)[key], key)}</td>
                      <td>{['notesHtml', 'description'].includes(key) && value ? <RichText value={value} /> : valueText(value, key)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Action
              variant="secondary"
              onClick={() => {
                onReview(current.data)
                setReviewed(error)
              }}
            >
              Use current revision and keep my edits
            </Action>
          </>
        )
      )}
    </section>
  )
}

export function MutationRetry({ mutation, saved }) {
  return mutation.uncertain ? (
    <Action
      variant="secondary"
      disabled={mutation.pending}
      onClick={async () => {
        if (await mutation.run()) saved()
      }}
    >
      Retry last action
    </Action>
  ) : null
}

/** "Edited", or with the part of the record that changed: "Contact edited". */
function eventTitle(event, showEntity) {
  const action = historyActionLabel(event.action)
  if (!showEntity || !event.entity?.type) return action
  return `${activityEntityLabel(event.entity.type)} ${action.toLowerCase()}`
}

/**
 * A record's saved changes, newest first, in plain words.
 * `nameFor(field, id)` turns a saved supplier or category id into its name.
 * `showEntity` names the part that changed, for records whose history also
 * holds their contacts and addresses.
 */
export function ActivityHistory({
  path,
  title = 'Activity history',
  filters = {},
  actions = [],
  categoryOptions = [],
  nameFor,
  showEntity = false,
}) {
  const [pages, setPages] = useState([])
  const [action, setAction] = useState('')
  const [category, setCategory] = useState('')
  const resource = useResource(
    queryPath(path, {
      ...filters,
      action,
      category: filters.category || category,
      limit: 25,
      after: pages.at(-1),
    }),
  )
  const categoryName = (value) =>
    categoryOptions.find((item) => item.value === value)?.label || readableKey(value)
  return (
    <section aria-label={title}>
      <div className="section-heading">
        <h2>{title}</h2>
        <Action
          variant="secondary"
          onClick={() => {
            setPages([])
            resource.reload()
          }}
        >
          Refresh history
        </Action>
      </div>
      {actions.length > 0 && (
        <div className="toolbar">
          <Field
            label="Activity type"
            value={action}
            onChange={(event) => {
              setAction(event.target.value)
              setPages([])
            }}
          >
            <option value="">All activities</option>
            {actions.map((item) => (
              <option key={item} value={item}>
                {historyActionLabel(item)}
              </option>
            ))}
          </Field>
          {categoryOptions.length > 0 && !filters.category && (
            <Field
              label="Category"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value)
                setPages([])
              }}
            >
              <option value="">All categories</option>
              {categoryOptions.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Field>
          )}
        </div>
      )}
      <ErrorNotice
        error={resource.error}
        retry={() => {
          if (resource.error?.code === 'INVALID_CURSOR') setPages([])
          resource.reload()
        }}
      />
      {resource.loading ? (
        <ListSkeleton label="Loading activity…" variant="list" rows={4} />
      ) : (
        resource.data && (
          <>
            {resource.data.coverageStartedAt && (
              <p className="notice">
                Detailed history unavailable before{' '}
                {new Date(resource.data.coverageStartedAt).toLocaleString()}.
              </p>
            )}
            {resource.data.items?.length ? (
              resource.data.items.map((event) => {
                const rows = changeRows(event.changes, categoryName)
                return (
                  <article className="panel activity-event" key={event.id}>
                    <h3>{eventTitle(event, showEntity)}</h3>
                    <p>
                      {activityActorLabel(event.actor)}
                      {event.actor?.membershipStatus === 'former' && event.actor?.displayName ? ' (former member)' : ''}
                    </p>
                    <p className="muted">
                      {new Date(
                        event.occurredAt || event.createdAt,
                      ).toLocaleString()}
                      {event.origin ? ` · From ${readableKey(event.origin).toLowerCase()}` : ''}
                    </p>
                    {event.reason && <p>{event.reason}</p>}
                    {event.noOp && <p>No field values changed.</p>}
                    {rows.length > 0 && (
                      <details>
                        <summary>View changes</summary>
                        <div className="table-scroll">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Field</th>
                                <th>Before</th>
                                <th>After</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((change, index) => (
                                <tr key={index}>
                                  <th>
                                    {activityFieldLabel(change.field)}
                                    {change.entry && <small className="muted"> · {change.entry}</small>}
                                  </th>
                                  <td><HistoryValue change={change} value={change.before} nameFor={nameFor} /></td>
                                  <td><HistoryValue change={change} value={change.after} nameFor={nameFor} /></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}
                  </article>
                )
              })
            ) : (
              <Empty title="No recorded activity">
                No recorded changes are available for these filters.
              </Empty>
            )}
            <Pager
              resource={resource}
              pages={pages}
              setPages={setPages}
              label="events"
            />
          </>
        )
      )}
    </section>
  )
}
