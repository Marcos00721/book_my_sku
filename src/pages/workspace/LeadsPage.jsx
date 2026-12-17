import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ArrowDownWideNarrow, Building2, Plus, RefreshCw, RotateCcw, Search, Settings2, SlidersHorizontal, UserRoundSearch } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { LeadForm } from '../../components/leads/LeadForm'
import { canAddLead, leadOwnerLabel, leadSourceLabel, leadStages as stages } from '../../services/leads'
import { LeadOwnerPicker } from '../../components/leads/LeadPickers'
import { useLeadOwnerOptions } from '../../components/leads/useLeadOwnerOptions'
import { LeadFormSettings } from '../../components/leads/LeadFormSettings'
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

// The link carries the list's filters, so "Back to leads" returns to the same view.
function LeadCompanyLink({ lead }) {
  const location = useLocation()
  return (
    <TextLink to={`/app/leads/${lead._id}`} state={{ leadsSearch: location.search }} className="entity-link lead-company">
      <span className="entity-icon">
        <Building2 size={17} aria-hidden="true" />
      </span>
      <span>
        {lead.corrections?.companyName ?? lead.submitted?.companyName ?? 'Unnamed company'}
      </span>
    </TextLink>
  )
}

function leadColumns(owners) {
  return [
    { key: 'company', label: 'Company', render: lead => <LeadCompanyLink lead={lead} /> },
    {
      key: 'stage',
      label: 'Stage',
      render: lead => <Badge tone={stages[lead.stage]?.tone}>{stages[lead.stage]?.label || 'Unknown'}</Badge>,
    },
    ...(owners ? [{
      key: 'owner',
      label: 'Owner',
      className: 'lead-owner-cell',
      render: lead => owners.loading ? <span className="muted">Loading…</span> : leadOwnerLabel(lead.ownerId, owners.data?.items),
    }] : []),
    { key: 'source', label: 'Source', render: lead => leadSourceLabel(lead.source) },
    { key: 'created', label: 'Created', className: 'muted lead-created', render: lead => dateLabel(lead.createdAt) },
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
          {workspace.owner && <Action variant="secondary" onClick={() => setSettings(true)}><Settings2 size={16} aria-hidden="true" />Intake settings</Action>}
          {canCreate && <Action disabled={Boolean(createUnavailable)} title={createUnavailable} onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add lead</Action>}
        </>}
      />
      {added && <p className="notice lead-added" role="status">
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
  // Filters live in the URL (q, stage, owner), so refresh, Back and shared links keep them.
  const [searchParams, setSearchParams] = useSearchParams()
  const search = (searchParams.get('q') || '').trim().slice(0, 80)
  const stage = Object.hasOwn(stages, searchParams.get('stage') || '') ? searchParams.get('stage') : ''
  const ownerId = canSeeOwners && objectId.test(searchParams.get('owner') || '') ? searchParams.get('owner') : ''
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

  const owners = useLeadOwnerOptions(canSeeOwners)
  const columns = leadColumns(canSeeOwners ? owners : null)
  const filterKey = JSON.stringify([search, stage, ownerId])
  const [pagination, setPagination] = useState({ filterKey, pages: [] })
  // Cursors are bound to the exact search, stage, and owner by the backend.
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
      before: before ? JSON.stringify(before) : undefined,
    }),
  )
  const items = resource.data?.items || []
  const filtered = Boolean(search || stage || ownerId)
  const activeFilterCount = [draft.trim(), stage, ownerId].filter(Boolean).length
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
    updateParams({ q: '', stage: '', owner: '' })
    setPagination({ filterKey: JSON.stringify(['', '', '']), pages: [] })
  }

  return (
    <section className="panel leads-directory" aria-label="Lead list">
      <div className="leads-filters" role="search" aria-label="Filter leads">
        <div className="leads-filters-heading">
          <div className="leads-filter-title">
            <SlidersHorizontal size={16} aria-hidden="true" />
            <h2>Filters</h2>
            {activeFilterCount > 0 && <span className="leads-filter-count">{activeFilterCount} active</span>}
          </div>
          <Action variant="text-button" className="leads-clear-filters" disabled={!activeFilterCount} onClick={resetFilters}>
            <RotateCcw size={14} aria-hidden="true" />
            Clear filters
          </Action>
        </div>
        <div className={`leads-filter-fields${canSeeOwners ? ' leads-filter-fields--with-owner' : ''}`}>
          <Field
            className="leads-search"
            type="search"
            label="Search leads"
            icon={<Search size={17} aria-hidden="true" />}
            placeholder="Search by company name…"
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
          <Field
            className="leads-stage"
            label="Lead stage"
            value={stage}
            searchable={false}
            onChange={(event) => {
              updateParams({ stage: event.target.value })
              setPagination({ filterKey: '', pages: [] })
            }}
          >
            <option value="">All stages</option>
            {Object.entries(stages).map(([value, { label }]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Field>
          {canSeeOwners && (
            <LeadOwnerPicker label="Lead owner filter" emptyLabel="All owners" value={ownerId} resource={owners}
              onChange={value => updateParams({ owner: value })} filter />
          )}
        </div>
        <p className="leads-search-hint">Search matches the start of the company name.</p>
      </div>
      <div className="leads-results-heading">
        <div className="leads-results-title">
          <h2>{filtered ? 'Filtered leads' : 'All leads'}</h2>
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
                  ? 'Try another company name, or change the stage or owner filter.'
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
