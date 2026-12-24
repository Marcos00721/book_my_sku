import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, FileUp, Mail, Phone, Plus, RefreshCw, RotateCcw, Search, Truck } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { downloadText, phoneHref, phoneLabel } from '../../components/clients/clientText'
import { SupplierEditor } from '../../components/suppliers/SupplierEditor'
import { SupplierImport } from '../../components/suppliers/SupplierImport'
import { SupplierTagList } from '../../components/suppliers/SupplierTags'
import { capabilityLabels, capabilityNames, suppliersCsv } from '../../components/suppliers/supplierText'
import {
  readMatchingSuppliers, supplierCounts, supplierListPath, supplierTagOptionsPath,
} from '../../services/suppliers'
import { SelectField } from '../../components/common/SelectField'
import { CursorPager } from '../../components/workspace/CursorPager'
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

// The pills read like the product list's; the list opens on Active.
const statuses = { all: 'All', active: 'Active', archived: 'Archived' }
const types = { '': 'All types', ...capabilityLabels }
const idPattern = /^[a-f0-9]{24}$/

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
  if (!workspace.can('suppliers.view')) return <PermissionDenied />
  return <SupplierDirectory key={workspace.base} />
}

function SupplierDirectory() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState({ pending: false, error: null })

  // Search, type, tags and status live in the URL, so refresh, Back and shared links keep them.
  const [searchParams, setSearchParams] = useSearchParams()
  const search = (searchParams.get('q') || '').slice(0, 80)
  const pick = (key, options, fallback) => {
    const value = searchParams.get(key) || ''
    return value && Object.hasOwn(options, value) ? value : fallback
  }
  const status = pick('status', statuses, 'active')
  const type = pick('type', types, '')
  const tagParam = searchParams.get('tags') || ''
  const tagIds = [...new Set(tagParam.split(',').filter(id => idPattern.test(id)))].sort()
  const [draft, setDraft] = useState(search)
  const [syncedSearch, setSyncedSearch] = useState(search)
  // The URL changed from outside (for example the Suppliers link in the menu): show its search.
  if (syncedSearch !== search) {
    setSyncedSearch(search)
    if (draft !== search) setDraft(search)
  }
  // Start from the address bar, not this render: a delayed search update must not undo a
  // filter picked in the meantime.
  const updateParams = changes => setSearchParams(() => {
    const next = new URLSearchParams(window.location.search)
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

  // The server searches, filters and counts. Pages are cursors; any filter change starts at page one.
  const filters = { search, status, capability: type, tagIds }
  const filterKey = JSON.stringify(filters)
  const [pages, setPages] = useState({ key: filterKey, cursors: [] })
  const cursors = pages.key === filterKey ? pages.cursors : []
  const setCursors = change => setPages(current => ({
    key: filterKey,
    cursors: typeof change === 'function' ? change(current.key === filterKey ? current.cursors : []) : change,
  }))
  const list = useResource(supplierListPath(workspace.base, { ...filters, after: cursors.at(-1) }), { retainDataOnError: true })
  const items = list.data?.items || []
  const counts = supplierCounts(list.data)
  const tagOptions = useResource(supplierTagOptionsPath(workspace.base))
  const tagChoices = tagOptions.data?.items || []

  const canAdd = workspace.canWrite('suppliers.add')
  const searching = Boolean(search.trim())
  const narrowed = searching || status === 'archived' || Boolean(type) || tagIds.length > 0
  const activeFilterCount = [searching, status !== 'active', Boolean(type), tagIds.length > 0].filter(Boolean).length
  const loaded = Boolean(list.data)

  function resetFilters() {
    clearTimeout(searchTimer.current)
    setDraft('')
    updateParams({ q: '', status: '', type: '', tags: '' })
  }

  async function exportList() {
    setExporting({ pending: true, error: null })
    try {
      const all = await readMatchingSuppliers(workspace.base, filters)
      const day = new Date().toISOString().slice(0, 10)
      downloadText(`suppliers-${day}.csv`, suppliersCsv(all))
      setExporting({ pending: false, error: null })
    } catch (error) {
      setExporting({ pending: false, error })
    }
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
    { key: 'tags', label: 'Tags', className: 'client-col-wide', headerClassName: 'client-col-wide', render: supplier => <SupplierTagList supplier={supplier} empty={<span className="muted">—</span>} /> },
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

  const total = counts ? counts[status] : null
  return (
    <div className="clients-page suppliers-page">
      <PageHeader
        title="Suppliers"
        description="The companies you buy from and the decorators who brand your products."
        actions={<>
          <Action variant="secondary" onClick={exportList} disabled={!items.length || exporting.pending}
            title="Download the suppliers in this list as a spreadsheet (CSV).">
            <Download size={16} aria-hidden="true" />
            {exporting.pending ? 'Exporting…' : 'Export'}
          </Action>
          {canAdd && (
            <Action variant="secondary" onClick={() => setImporting(true)}
              title="Add many suppliers at once from a spreadsheet (CSV).">
              <FileUp size={16} aria-hidden="true" />
              Import
            </Action>
          )}
          {addButton}
        </>}
      />
      <ErrorNotice error={exporting.error} retry={exportList} />
      <section className="panel client-directory" aria-label="Supplier list">
        <div className="client-filters supplier-filters" role="search" aria-label="Filter suppliers">
          <Field
            className="client-search"
            type="search"
            label="Search suppliers"
            icon={<Search size={17} aria-hidden="true" />}
            placeholder="Name, code or email"
            maxLength={80}
            value={draft}
            onChange={(event) => {
              const value = event.target.value
              setDraft(value)
              clearTimeout(searchTimer.current)
              searchTimer.current = setTimeout(() => latestUpdate.current({ q: value.trim().slice(0, 80) }), 300)
            }}
          />
          <Field label="Type" value={type} searchable={false}
            onChange={(event) => updateParams({ type: event.target.value })}>
            {Object.entries(types).map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
          </Field>
          {(tagChoices.length > 0 || tagIds.length > 0) && (
            <SelectField label="Tags" multiple value={tagIds} placeholder="Any tags" searchPlaceholder="Search tags"
              options={[
                ...tagChoices.map(tag => ({ value: tag.id, label: tag.label })),
                ...tagIds.filter(id => !tagChoices.some(tag => tag.id === id)).map(id => ({ value: id, label: 'Other tag' })),
              ]}
              onChange={(event) => updateParams({ tags: [...event.target.value].sort().join(',') })}
            />
          )}
        </div>
        <div className="client-results-heading">
          <StatusPills
            label="Supplier status"
            options={Object.entries(statuses).map(([value, label]) => ({ value, label, count: counts ? counts[value] : undefined }))}
            value={status}
            onChange={value => updateParams({ status: value === 'active' ? '' : value })}
          />
          <div className="client-results-actions">
            {activeFilterCount > 0 && (
              <Action variant="text-button" onClick={resetFilters}>
                <RotateCcw size={14} aria-hidden="true" />
                Clear filters
              </Action>
            )}
            <Action variant="secondary" aria-label="Refresh suppliers" onClick={() => list.reload()} disabled={list.loading}>
              <RefreshCw size={15} aria-hidden="true" className={list.loading && loaded ? 'client-spin' : undefined} />
              Refresh
            </Action>
          </div>
        </div>
        <div className="client-results">
          <ErrorNotice error={list.error} retry={() => list.reload()} />
          {!loaded ? (
            !list.error && <ListSkeleton label="Loading suppliers…" columns={['Supplier', 'Type', 'Tags', 'Email and phone', 'Added']} />
          ) : items.length ? (
            <>
              <EntityDataTable columns={columns} rows={items} rowKey={supplier => supplier._id} />
              {(cursors.length > 0 || list.data?.next) ? (
                <CursorPager count={total ?? items.length} label={searching ? 'supplier found' : 'supplier'}
                  pages={cursors} setPages={setCursors} next={list.data?.next} />
              ) : (
                <p className="supplier-list-total muted">{(total ?? items.length) === 1 ? '1 supplier' : `${total ?? items.length} suppliers`}</p>
              )}
            </>
          ) : (
            <Empty
              icon={<Truck size={24} aria-hidden="true" />}
              title={searching ? `No suppliers match “${search.trim()}”` : narrowed ? 'No matching suppliers' : 'No suppliers yet'}
              action={searching && canAdd ? (
                <Action onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add “{search.trim()}”</Action>
              ) : narrowed ? (
                <Action variant="secondary" onClick={resetFilters}>Clear filters</Action>
              ) : canAdd ? (
                <>
                  <Action onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />Add your first supplier</Action>
                  <Action variant="secondary" onClick={() => setImporting(true)}><FileUp size={16} aria-hidden="true" />Import from a spreadsheet</Action>
                </>
              ) : null}
            >
              {searching
                ? 'Check the spelling, or search by supplier code or email.'
                : narrowed
                  ? 'Try another type, tag or status.'
                  : 'Add the companies you buy from and the decorators you use. Each keeps its contacts and addresses together.'}
            </Empty>
          )}
        </div>
      </section>
      {creating && (
        <SupplierEditor
          path={`${workspace.base}/suppliers`}
          initialName={items.length ? '' : search.trim()}
          close={() => setCreating(false)}
          saved={supplier => {
            setCreating(false)
            navigate(`/app/suppliers/${supplier._id}`, {
              state: { flash: `${supplier.name} added${supplier.supplierCode ? ` as ${supplier.supplierCode}` : ''}.`, suppliersSearch: location.search },
            })
          }}
        />
      )}
      {importing && (
        <SupplierImport
          close={changed => {
            setImporting(false)
            if (changed) list.reload()
          }}
        />
      )}
    </div>
  )
}

export { SupplierEditor } from '../../components/suppliers/SupplierEditor'
