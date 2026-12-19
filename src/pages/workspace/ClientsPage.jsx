import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Building2, Download, Plus, RefreshCw, RotateCcw, Search, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useClients } from '../../hooks/useClients'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { ClientForm } from '../../components/clients/ClientForm'
import { useIndustryOptions } from '../../components/clients/useIndustryOptions'
import { clientMatches, clientsCsv, downloadText } from '../../components/clients/clientText'
import { OffsetPager } from '../../components/workspace/OffsetPager'
import { StatusPills } from '../../components/workspace/StatusPills'
import {
  Action,
  Empty,
  EntityDataTable,
  ErrorNotice,
  Field,
  ListSkeleton,
  PageHeader,
  PermissionDenied,
} from '../../components/workspace/Elements'
import '../../styles/clients.css'

const PAGE_SIZE = 25
// The pills read like the product list's; the list opens on Active.
const statuses = { all: 'All', active: 'Active', archived: 'Archived' }
const sorts = { name: 'Name A–Z', newest: 'Newest first' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function sortClients(clients, sort) {
  const list = [...clients]
  if (sort === 'newest') return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return list.sort((a, b) => collator.compare(a.name || '', b.name || ''))
}

// The link carries the list's filters, so "Back to clients" returns to the same view.
function ClientLink({ client }) {
  const location = useLocation()
  const details = [client.clientCode, client.accountLabel].filter(Boolean).join(' · ')
  // Phones only show this column, so the main contact goes under the name there.
  const contact = client.summary?.contactsAvailability === 'available' ? client.summary.primaryContactName : null
  return (
    <div className="client-list-name">
      <TextLink to={`/app/clients/${client._id}`} state={{ clientsSearch: location.search }} className="entity-link">
        <span className="entity-icon"><Building2 size={17} aria-hidden="true" /></span>
        <span>{client.name}</span>
      </TextLink>
      {(details || client.status === 'archived') && (
        <span className="client-list-details">
          {client.status === 'archived' && <Badge>Archived</Badge>}
          {details && <small>{details}</small>}
        </span>
      )}
      {contact && <small className="client-list-phone-contact"><UserRound size={12} aria-hidden="true" />{contact}</small>}
    </div>
  )
}

function MainContact({ summary }) {
  if (summary?.contactsAvailability !== 'available') return <span className="muted">—</span>
  const count = summary.activeContactCount || 0
  const others = summary.primaryContactName ? count - 1 : count
  return (
    <div className="client-list-contact">
      {summary.primaryContactName
        ? <span>{summary.primaryContactName}</span>
        : <span className="muted">{count ? 'No primary contact' : 'No contacts yet'}</span>}
      {others > 0 && <small>+{others} more</small>}
    </div>
  )
}

function OpenProjects({ summary }) {
  if (summary?.projectsAvailability !== 'available') return <span className="muted">—</span>
  const count = summary.openProjectCount || 0
  return count
    ? <span className="client-list-count">{count}</span>
    : <span className="muted">0</span>
}

export function ClientsPage() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const canView = workspace.can('clients.view')
  const { clients, loading, loaded, error, refetch, saveClient } = useClients({ autoFetch: canView })
  const industries = useIndustryOptions(canView)
  const [creating, setCreating] = useState(false)

  // Search, status, sort and page live in the URL, so refresh, Back and shared links keep them.
  const [searchParams, setSearchParams] = useSearchParams()
  const search = (searchParams.get('q') || '').slice(0, 80)
  const status = Object.hasOwn(statuses, searchParams.get('status') || '') ? searchParams.get('status') : 'active'
  const sort = Object.hasOwn(sorts, searchParams.get('sort') || '') ? searchParams.get('sort') : 'name'
  const requestedPage = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1)
  const [draft, setDraft] = useState(search)
  const [syncedSearch, setSyncedSearch] = useState(search)
  // The URL changed from outside (for example the Clients link in the menu): show its search.
  if (syncedSearch !== search) {
    setSyncedSearch(search)
    if (draft !== search) setDraft(search)
  }
  const updateParams = changes => setSearchParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return next
  }, { replace: true })
  const latestUpdate = useRef(updateParams)
  useEffect(() => { latestUpdate.current = updateParams })
  const searchTimer = useRef(null)
  useEffect(() => () => clearTimeout(searchTimer.current), [])

  // The list filters as you type; the URL catches up a moment later.
  // Each pill counts the clients it would show for the current search.
  const { filtered, counts } = useMemo(() => {
    const counts = { all: 0, active: 0, archived: 0 }
    const matching = []
    for (const client of clients) {
      if (!clientMatches(client, draft)) continue
      const state = client.status || 'active'
      counts.all += 1
      if (Object.hasOwn(counts, state)) counts[state] += 1
      if (status === 'all' || state === status) matching.push(client)
    }
    return { filtered: sortClients(matching, sort), counts }
  }, [clients, draft, status, sort])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount) - 1
  const pageItems = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)

  const industryItems = industries.data?.items || []
  const industryName = id => {
    const match = industryItems.find(item => String(item.id || item._id) === String(id))
    return match ? match.label || match.name : ''
  }
  const showIndustry = pageItems.some(client => client.industryId) && industryItems.length > 0
  // Contacts and projects show only to people allowed to see them (the server leaves them out otherwise).
  const showContacts = pageItems.some(client => client.summary?.contactsAvailability === 'available')
  const showProjects = pageItems.some(client => client.summary?.projectsAvailability === 'available')
  const showManagers = pageItems.some(client => client.summary?.accountManagerLabel)

  if (!canView) return <PermissionDenied />

  const canAdd = workspace.canWrite('clients.add')
  const searching = Boolean(draft.trim())
  const narrowed = searching || status === 'archived'
  const activeFilterCount = [searching, status !== 'active', sort !== 'name'].filter(Boolean).length

  function resetFilters() {
    clearTimeout(searchTimer.current)
    setDraft('')
    updateParams({ q: '', status: '', sort: '', page: '' })
  }

  function exportList() {
    const day = new Date().toISOString().slice(0, 10)
    downloadText(`clients-${day}.csv`, clientsCsv(filtered, industryName))
  }

  const columns = [
    { key: 'client', label: 'Client', render: client => <ClientLink client={client} /> },
    ...(showContacts ? [{ key: 'contact', label: 'Main contact', render: client => <MainContact summary={client.summary} /> }] : []),
    ...(showManagers ? [{
      key: 'manager', label: 'Account manager', className: 'client-col-wide', headerClassName: 'client-col-wide',
      render: client => client.summary?.accountManagerLabel || <span className="muted">Not assigned</span>,
    }] : []),
    ...(showProjects ? [{
      key: 'projects', label: 'Open projects', className: 'client-list-number', headerClassName: 'client-list-number',
      render: client => <OpenProjects summary={client.summary} />,
    }] : []),
    ...(showIndustry ? [{
      key: 'industry', label: 'Industry', className: 'client-list-muted client-col-wide', headerClassName: 'client-col-wide',
      render: client => industryName(client.industryId) || '—',
    }] : []),
    {
      key: 'added', label: 'Added', className: 'client-list-muted client-list-date client-col-wide', headerClassName: 'client-col-wide',
      render: client => dateLabel(client.createdAt),
    },
  ]

  const addButton = canAdd && (
    <Action onClick={() => setCreating(true)}>
      <Plus size={16} aria-hidden="true" />
      Add client
    </Action>
  )

  return (
    <div className="clients-page">
      <PageHeader
        title="Clients"
        description="Companies you sell to, and the people you deal with there."
        actions={<>
          <Action variant="secondary" onClick={exportList} disabled={!filtered.length}
            title="Download the clients in this list as a spreadsheet (CSV).">
            <Download size={16} aria-hidden="true" />
            Export
          </Action>
          {addButton}
        </>}
      />
      <section className="panel client-directory" aria-label="Client list">
        <div className="client-filters" role="search" aria-label="Filter clients">
          <Field
            className="client-search"
            type="search"
            label="Search clients"
            icon={<Search size={17} aria-hidden="true" />}
            placeholder="Name, code, label or main contact"
            maxLength={80}
            value={draft}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              clearTimeout(searchTimer.current)
              searchTimer.current = setTimeout(() => latestUpdate.current({ q: value.trim().slice(0, 80), page: '' }), 300)
            }}
          />
          <Field label="Sort by" value={sort} searchable={false}
            onChange={(event) => updateParams({ sort: event.target.value === 'name' ? '' : event.target.value, page: '' })}>
            {Object.entries(sorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Field>
        </div>
        <div className="client-results-heading">
          <StatusPills
            label="Client status"
            options={Object.entries(statuses).map(([value, label]) => ({ value, label, count: loaded ? counts[value] : undefined }))}
            value={status}
            onChange={value => updateParams({ status: value === 'active' ? '' : value, page: '' })}
          />
          <div className="client-results-actions">
            {activeFilterCount > 0 && (
              <Action variant="text-button" onClick={resetFilters}>
                <RotateCcw size={14} aria-hidden="true" />
                Clear filters
              </Action>
            )}
            <Action variant="secondary" aria-label="Refresh clients" onClick={() => refetch()} disabled={loading}>
              <RefreshCw size={15} aria-hidden="true" className={loading && loaded ? 'client-spin' : undefined} />
              Refresh
            </Action>
          </div>
        </div>
        <div className="client-results">
          <ErrorNotice error={error ? { message: error } : null} retry={() => refetch()} />
          {!loaded ? (
            !error && <ListSkeleton label="Loading clients…" columns={['Client', 'Added']} />
          ) : pageItems.length ? (
            <>
              <EntityDataTable columns={columns} rows={pageItems} rowKey={client => client._id} />
              <OffsetPager
                total={filtered.length}
                page={page}
                pageCount={pageCount}
                onPageChange={next => updateParams({ page: next > 0 ? String(next + 1) : '' })}
                label="client"
                matchingLabel={searching ? ' found' : ''}
              />
            </>
          ) : (
            <Empty
              icon={<Building2 size={24} aria-hidden="true" />}
              title={searching ? `No clients match “${draft.trim()}”` : narrowed ? 'No archived clients' : 'No clients yet'}
              action={narrowed ? (
                <Action variant="secondary" onClick={resetFilters}>Clear filters</Action>
              ) : addButton ? (
                <Action onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add your first client</Action>
              ) : null}
            >
              {searching
                ? 'Check the spelling, or search by client code.'
                : narrowed
                  ? 'Try another status.'
                  : 'Add the companies you sell to. Each client keeps its contacts, addresses and projects together.'}
            </Empty>
          )}
        </div>
      </section>
      {creating && (
        <ClientForm
          path={`${workspace.base}/clients`}
          initialName={filtered.length ? '' : draft.trim()}
          close={() => setCreating(false)}
          saved={client => {
            saveClient(client)
            setCreating(false)
            navigate(`/app/clients/${client._id}`, {
              state: { flash: 'Client added.', clientsSearch: location.search },
            })
          }}
        />
      )}
    </div>
  )
}
