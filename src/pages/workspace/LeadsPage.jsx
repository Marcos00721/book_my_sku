import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ArrowDownWideNarrow, Building, Cog, Funnel, Plus, RefreshCw, RotateCcw, Search, UserRoundSearch } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { calendarDateLabel, dateLabel, todayIsoDate } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { LeadForm } from '../../components/leads/LeadForm'
import { acceptedLead, canAddLead, leadOriginLabel, leadOwnerLabel, leadStages as stages } from '../../services/leads'
import { LeadOwnerPicker, LeadSourcePicker } from '../../components/leads/LeadPickers'
import { canSeeLeadSources } from '../../components/leads/useLeadSourceOptions'
import { LeadFormSettings } from '../../components/leads/LeadFormSettings'
import { StatusPills } from '../../components/workspace/StatusPills'
import {
  Action,
  CursorPager,
  Empty,
  EntityDataTable,
  ErrorNotice,
  Field,
  ListSkeleton,
  PageHeader,
  PermissionDenied,
} from '../../components/workspace/Elements'
import '../../styles/leads.css'

const objectId = /^[a-f\d]{24}$/i
// No counts on the pills: leads come from the server a page at a time, so the totals aren't known.
const stagePills = [{ value: '', label: 'All' }, ...Object.entries(stages).map(([value, { label }]) => ({ value, label }))]

// The link carries the list's filters, so "Back to leads" returns to the same view.
// The contact's name and email sit under the company, so the right lead is easy to spot.
function LeadCompanyLink({ lead }) {
  const location = useLocation()
  const details = acceptedLead(lead)
  const contact = [details.contactName, details.email].filter(Boolean).join(' · ')
  return (
    <div className="lead-company-cell">
      <span className="lead-company-icon" aria-hidden="true">
        <Building size={17} />
      </span>
      <div className="lead-company-text">
        <TextLink to={`/app/leads/${lead._id}`} state={{ leadsSearch: location.search }} className="lead-company">
          {details.companyName || 'Unnamed company'}
        </TextLink>
        {contact && <span className="lead-company-contact muted">{contact}</span>}
      </div>
    </div>
  )
}

// When the customer needs the products. Past dates are pointed out while the lead is open.
function NeededBy({ lead }) {
  const date = acceptedLead(lead).requestedInHandsDate
  if (!date) return <span className="muted">Not given</span>
  const passed = !['closed', 'converted'].includes(lead.stage) && date < todayIsoDate()
  return <span className={passed ? 'lead-date-passed' : undefined}>{calendarDateLabel(date)}{passed && <span className="sr-only"> (date has passed)</span>}</span>
}

function leadColumns(showOwner) {
  return [
    { key: 'company', label: 'Company', render: lead => <LeadCompanyLink lead={lead} /> },
    {
      key: 'stage',
      label: 'Stage',
      render: lead => <Badge tone={stages[lead.stage]?.tone}>{stages[lead.stage]?.label || 'Unknown'}</Badge>,
    },
    ...(showOwner ? [{ key: 'owner', label: 'Owner', className: 'lead-owner-cell', render: lead => leadOwnerLabel(lead) }] : []),
    { key: 'source', label: 'Source', render: lead => leadOriginLabel(lead) },
    { key: 'neededBy', label: 'Needed by', className: 'lead-needed-by', render: lead => <NeededBy lead={lead} /> },
    { key: 'created', label: 'Added', className: 'muted lead-created', render: lead => dateLabel(lead.createdAt) },
  ]
}

export function LeadsPage() {
  const workspace = useWorkspace()
  const location = useLocation()
  const [creating, setCreating] = useState(false)
  const [version, setVersion] = useState(0)
  const [added, setAdded] = useState(null)
  const [settings, setSettings] = useState(false)
  if (!workspace.can('inquiries.view')) return <PermissionDenied />
  const canCreate = canAddLead(workspace)
  const createUnavailable = !canCreate
    ? 'Your role does not include permission to add leads.'
    : !workspace.writesAllowed ? 'Workspace changes are paused.' : undefined
  const startCreating = canCreate && !createUnavailable ? () => setCreating(true) : null

  return (
    <div className="leads-page">
      <PageHeader
        title="Leads"
        description="Track inquiries from first contact to a project."
        actions={<>
          {workspace.owner && <Action variant="secondary" onClick={() => setSettings(true)}><Cog size={16} aria-hidden="true" />Intake settings</Action>}
          {canCreate && <Action disabled={Boolean(createUnavailable)} title={createUnavailable} onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add lead</Action>}
        </>}
      />
      {added && <p className="notice lead-success lead-added" role="status">
        Lead added.
        {added.id && <TextLink to={`/app/leads/${added.id}`} state={{ leadsSearch: location.search }}>Open lead</TextLink>}
      </p>}
      <LeadsDirectory key={`${workspace.base}:${location.state?.createdLead || ''}:${version}`} path={`${workspace.base}/inquiries`}
        onAdd={startCreating} />
      {creating && canCreate && workspace.writesAllowed && <LeadForm path={`${workspace.base}/inquiries`} close={() => setCreating(false)} saved={result => {
        setCreating(false)
        setVersion(value => value + 1)
        setAdded({ id: objectId.test(result?.targetId || '') ? result.targetId : '' })
      }} />}
      {settings && <LeadFormSettings close={() => setSettings(false)} />}
    </div>
  )
}

function LeadsDirectory({ path, onAdd }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const canSeeOwners = workspace.can('inquiries.edit')
  const canFilterSource = canSeeLeadSources(workspace)
  // Filters live in the URL (q, stage, owner, source), so refresh, Back and shared links keep them.
  const [searchParams, setSearchParams] = useSearchParams()
  const search = (searchParams.get('q') || '').trim().slice(0, 80)
  const stage = Object.hasOwn(stages, searchParams.get('stage') || '') ? searchParams.get('stage') : ''
  const ownerId = canSeeOwners && objectId.test(searchParams.get('owner') || '') ? searchParams.get('owner') : ''
  const sourceId = canFilterSource && objectId.test(searchParams.get('source') || '') ? searchParams.get('source') : ''
  const [draft, setDraft] = useState(search)
  const [syncedSearch, setSyncedSearch] = useState(search)
  // The URL changed from outside (for example the Leads link in the menu): show its search.
  if (syncedSearch !== search) {
    setSyncedSearch(search)
    if (draft.trim() !== search) setDraft(search)
  }
  const updateParams = changes => setSearchParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return next
  }, { replace: true, state: location.state })
  const latestUpdate = useRef(updateParams)
  useEffect(() => { latestUpdate.current = updateParams })
  const searchTimer = useRef(null)
  useEffect(() => () => clearTimeout(searchTimer.current), [])

  const columns = leadColumns(canSeeOwners)
  const filterKey = JSON.stringify([search, stage, ownerId, sourceId])
  const [pagination, setPagination] = useState({ filterKey, pages: [] })
  // Cursors are bound to the exact search, stage, owner and source by the backend.
  const pages = pagination.filterKey === filterKey ? pagination.pages : []
  function setPages(update) {
    setPagination({ filterKey, pages: update(pages) })
  }
  const before = pages.at(-1)
  const resource = useResource(
    queryPath(path, {
      limit: 25,
      search,
      stage,
      ownerId,
      acquisitionSourceId: sourceId,
      before: before ? JSON.stringify(before) : undefined,
    }),
  )
  const items = resource.data?.items || []
  const filtered = Boolean(search || stage || ownerId || sourceId)
  const activeFilterCount = [draft.trim(), stage, ownerId, sourceId].filter(Boolean).length
  const error =
    resource.error?.status === 404
      ? {
          ...resource.error,
          message: 'Leads are not available for this workspace yet. Please try again later.',
        }
      : resource.error

  function resetFilters() {
    clearTimeout(searchTimer.current)
    setDraft('')
    updateParams({ q: '', stage: '', owner: '', source: '' })
    setPagination({ filterKey: JSON.stringify(['', '', '', '']), pages: [] })
  }

  return (
    <section className="panel leads-directory" aria-label="Lead list">
      <div className="leads-filters" role="search" aria-label="Filter leads">
        <div className="leads-filters-heading">
          <div className="leads-filter-title">
            <Funnel size={16} aria-hidden="true" />
            <h2>Filters</h2>
            {activeFilterCount > 0 && <span className="leads-filter-count">{activeFilterCount} active</span>}
          </div>
          <Action variant="text-button" className="leads-clear-filters" disabled={!activeFilterCount} onClick={resetFilters}>
            <RotateCcw size={14} aria-hidden="true" />
            Clear filters
          </Action>
        </div>
        <div className={`leads-filter-fields leads-filter-fields--${1 + Number(canSeeOwners) + Number(canFilterSource)}`}>
          <Field
            className="leads-search"
            type="search"
            label="Search leads"
            icon={<Search size={17} aria-hidden="true" />}
            placeholder="Company, contact or email…"
            maxLength={80}
            value={draft}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              setPagination({ filterKey: '', pages: [] })
              clearTimeout(searchTimer.current)
              searchTimer.current = setTimeout(() => latestUpdate.current({ q: value.trim().slice(0, 80) }), 400)
            }}
          />
          {canSeeOwners && (
            <LeadOwnerPicker label="Lead owner" emptyLabel="All owners" value={ownerId}
              onChange={value => updateParams({ owner: value })} filter />
          )}
          {canFilterSource && (
            <LeadSourcePicker label="Lead source" emptyLabel="All sources" value={sourceId} currentLabel="Selected source"
              onChange={value => updateParams({ source: value })} filter />
          )}
        </div>
      </div>
      <div className="leads-results-heading">
        <div className="leads-results-title">
          <StatusPills
            label="Lead stage"
            options={stagePills}
            value={stage}
            onChange={value => {
              updateParams({ stage: value })
              setPagination({ filterKey: '', pages: [] })
            }}
          />
          <span className="leads-sort-label"><ArrowDownWideNarrow size={14} aria-hidden="true" />Newest first</span>
        </div>
        <Action variant="secondary" aria-label="Refresh leads" onClick={resource.reload}>
          <RefreshCw size={15} aria-hidden="true" />
          Refresh
        </Action>
      </div>
      <div className="leads-results">
        <ErrorNotice error={error} retry={resource.reload} />
        {resource.loading ? (
          <ListSkeleton label="Loading leads…" columns={columns.map((column) => column.label)} />
        ) : !error && (
          <>
            {items.length ? (
              <EntityDataTable columns={columns} rows={items} rowKey={(lead) => lead._id} />
            ) : (
              <Empty
                title={filtered ? 'No matching leads' : 'No leads yet'}
                icon={<UserRoundSearch size={24} aria-hidden="true" />}
                action={filtered ? (
                  <Action variant="secondary" onClick={resetFilters}>Clear filters</Action>
                ) : onAdd ? (
                  <Action onClick={onAdd}><Plus size={16} aria-hidden="true" />Add your first lead</Action>
                ) : null}
              >
                {filtered
                  ? 'Try another name or email, or change the filters.'
                  : 'New inquiries show up here, from your intake form or added by the team.'}
              </Empty>
            )}
            {(items.length > 0 || pages.length > 0) && (
              <CursorPager
                count={items.length}
                label="lead"
                pages={pages}
                setPages={setPages}
                next={resource.data?.next}
              />
            )}
          </>
        )}
      </div>
    </section>
  )
}
