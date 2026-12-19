import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, Mail, Phone, Plus, RefreshCw, RotateCcw, Search, Truck } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useSuppliers } from '../../hooks/useSuppliers'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { downloadText, phoneHref, phoneLabel } from '../../components/clients/clientText'
import { SupplierEditor } from '../../components/suppliers/SupplierEditor'
import { capabilityLabels, capabilityNames, supplierMatches, suppliersCsv } from '../../components/suppliers/supplierText'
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
import '../../styles/suppliers.css'

const PAGE_SIZE = 25
// The pills read like the product list's; the list opens on Active.
const statuses = { all: 'All', active: 'Active', archived: 'Archived' }
const types = { '': 'All types', ...capabilityLabels }
const sorts = { name: 'Name A–Z', newest: 'Newest first' }
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function sortSuppliers(suppliers, sort) {
  const list = [...suppliers]
  if (sort === 'newest') return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return list.sort((a, b) => collator.compare(a.name || '', b.name || ''))
}

// The link carries the list's filters, so "Back to suppliers" returns to the same view.
function SupplierLink({ supplier }) {
  const location = useLocation()
  return (
    <div className="client-list-name">
      <TextLink to={`/app/suppliers/${supplier._id}`} state={{ suppliersSearch: location.search }} className="entity-link">
        <span className="entity-icon"><Truck size={17} aria-hidden="true" /></span>
        <span>{supplier.name}</span>
      </TextLink>
      {(supplier.supplierCode || supplier.status === 'archived') && (
        <span className="client-list-details">
          {supplier.status === 'archived' && <Badge>Archived</Badge>}
          {supplier.supplierCode && <small>{supplier.supplierCode}</small>}
        </span>
      )}
    </div>
  )
}

function Reach({ supplier }) {
  if (!supplier.email && !supplier.phone) return <span className="muted">—</span>
  return (
    <div className="supplier-list-reach">
      {supplier.email && <a className="app-link" href={`mailto:${supplier.email}`}><Mail size={13} aria-hidden="true" />{supplier.email}</a>}
      {supplier.phone && <a className="app-link" href={phoneHref(supplier.phone)}><Phone size={13} aria-hidden="true" />{phoneLabel(supplier.phone)}</a>}
    </div>
  )
}

export function SuppliersPage() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const canView = workspace.can('suppliers.view')
  const { suppliers, loading, loaded, error, refetch } = useSuppliers({ autoFetch: canView })
  const [creating, setCreating] = useState(false)

  // Search, type, status, sort and page live in the URL, so refresh, Back and shared links keep them.
  const [searchParams, setSearchParams] = useSearchParams()
  const search = (searchParams.get('q') || '').slice(0, 80)
  const pick = (key, options, fallback) => {
    const value = searchParams.get(key) || ''
    return value && Object.hasOwn(options, value) ? value : fallback
  }
  const status = pick('status', statuses, 'active')
  const type = pick('type', types, '')
  const sort = pick('sort', sorts, 'name')
  const requestedPage = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1)
  const [draft, setDraft] = useState(search)
  const [syncedSearch, setSyncedSearch] = useState(search)
  // The URL changed from outside (for example the Suppliers link in the menu): show its search.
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
  // Each pill counts the suppliers it would show for the current search and type.
  const { filtered, counts } = useMemo(() => {
    const counts = { all: 0, active: 0, archived: 0 }
    const matching = []
    for (const supplier of suppliers) {
      if (type && !(supplier.capabilities || []).includes(type)) continue
      if (!supplierMatches(supplier, draft)) continue
      const state = supplier.status || 'active'
      counts.all += 1
      if (Object.hasOwn(counts, state)) counts[state] += 1
      if (status === 'all' || state === status) matching.push(supplier)
    }
    return { filtered: sortSuppliers(matching, sort), counts }
  }, [suppliers, draft, status, type, sort])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount) - 1
  const pageItems = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)

  if (!canView) return <PermissionDenied />

  const canAdd = workspace.canWrite('suppliers.add')
  const searching = Boolean(draft.trim())
  const narrowed = searching || status === 'archived' || Boolean(type)
  const activeFilterCount = [searching, status !== 'active', Boolean(type), sort !== 'name'].filter(Boolean).length

  function resetFilters() {
    clearTimeout(searchTimer.current)
    setDraft('')
    updateParams({ q: '', status: '', type: '', sort: '', page: '' })
  }

  function exportList() {
    const day = new Date().toISOString().slice(0, 10)
    downloadText(`suppliers-${day}.csv`, suppliersCsv(filtered))
  }

  const columns = [
    { key: 'supplier', label: 'Supplier', render: supplier => <SupplierLink supplier={supplier} /> },
    {
      key: 'type', label: 'Type',
      render: supplier => (
        <span className="supplier-list-types">
          {capabilityNames(supplier).map(name => <Badge key={name} tone="info">{name}</Badge>)}
        </span>
      ),
    },
    { key: 'reach', label: 'Email and phone', className: 'client-col-wide', headerClassName: 'client-col-wide', render: supplier => <Reach supplier={supplier} /> },
    {
      key: 'added', label: 'Added', className: 'client-list-muted client-list-date client-col-wide', headerClassName: 'client-col-wide',
      render: supplier => dateLabel(supplier.createdAt),
    },
  ]

  const addButton = canAdd && (
    <Action onClick={() => setCreating(true)}>
      <Plus size={16} aria-hidden="true" />
      Add supplier
    </Action>
  )

  return (
    <div className="clients-page suppliers-page">
      <PageHeader
        title="Suppliers"
        description="The companies you buy from and the decorators who brand your products."
        actions={<>
          <Action variant="secondary" onClick={exportList} disabled={!filtered.length}
            title="Download the suppliers in this list as a spreadsheet (CSV).">
            <Download size={16} aria-hidden="true" />
            Export
          </Action>
          {addButton}
        </>}
      />
      <section className="panel client-directory" aria-label="Supplier list">
        <div className="client-filters supplier-filters" role="search" aria-label="Filter suppliers">
          <Field
            className="client-search"
            type="search"
            label="Search suppliers"
            icon={<Search size={17} aria-hidden="true" />}
            placeholder="Name, code, email or phone"
            maxLength={80}
            value={draft}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              clearTimeout(searchTimer.current)
              searchTimer.current = setTimeout(() => latestUpdate.current({ q: value.trim().slice(0, 80), page: '' }), 300)
            }}
          />
          <Field label="Type" value={type} searchable={false}
            onChange={(event) => updateParams({ type: event.target.value, page: '' })}>
            {Object.entries(types).map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
          </Field>
          <Field label="Sort by" value={sort} searchable={false}
            onChange={(event) => updateParams({ sort: event.target.value === 'name' ? '' : event.target.value, page: '' })}>
            {Object.entries(sorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Field>
        </div>
        <div className="client-results-heading">
          <StatusPills
            label="Supplier status"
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
            <Action variant="secondary" aria-label="Refresh suppliers" onClick={() => refetch()} disabled={loading}>
              <RefreshCw size={15} aria-hidden="true" className={loading && loaded ? 'client-spin' : undefined} />
              Refresh
            </Action>
          </div>
        </div>
        <div className="client-results">
          <ErrorNotice error={error ? { message: error } : null} retry={() => refetch()} />
          {!loaded ? (
            !error && <ListSkeleton label="Loading suppliers…" columns={['Supplier', 'Type', 'Email and phone', 'Added']} />
          ) : pageItems.length ? (
            <>
              <EntityDataTable columns={columns} rows={pageItems} rowKey={supplier => supplier._id} />
              <OffsetPager
                total={filtered.length}
                page={page}
                pageCount={pageCount}
                onPageChange={next => updateParams({ page: next > 0 ? String(next + 1) : '' })}
                label="supplier"
                matchingLabel={searching ? ' found' : ''}
              />
            </>
          ) : (
            <Empty
              icon={<Truck size={24} aria-hidden="true" />}
              title={searching ? `No suppliers match “${draft.trim()}”` : narrowed ? 'No matching suppliers' : 'No suppliers yet'}
              action={searching && canAdd ? (
                <Action onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add “{draft.trim()}”</Action>
              ) : narrowed ? (
                <Action variant="secondary" onClick={resetFilters}>Clear filters</Action>
              ) : addButton ? (
                <Action onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add your first supplier</Action>
              ) : null}
            >
              {searching
                ? 'Check the spelling, or search by supplier code, email or phone.'
                : narrowed
                  ? 'Try another type or status.'
                  : 'Add the companies you buy from and the decorators you use. Each keeps its contacts and addresses together.'}
            </Empty>
          )}
        </div>
      </section>
      {creating && (
        <SupplierEditor
          path={`${workspace.base}/suppliers`}
          initialName={filtered.length ? '' : draft.trim()}
          close={() => setCreating(false)}
          saved={supplier => {
            setCreating(false)
            navigate(`/app/suppliers/${supplier._id}`, {
              state: { flash: `${supplier.name} added${supplier.supplierCode ? ` as ${supplier.supplierCode}` : ''}.`, suppliersSearch: location.search },
            })
          }}
        />
      )}
    </div>
  )
}

export { SupplierEditor } from '../../components/suppliers/SupplierEditor'
