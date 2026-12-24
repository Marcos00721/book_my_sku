import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Archive, ArrowLeft, CheckCircle2, History, Pencil, RotateCcw, X } from 'lucide-react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { useSuppliers } from '../../hooks/useSuppliers'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { askConfirm } from '../../components/common/confirm'
import { SupplierEditor } from '../../components/suppliers/SupplierEditor'
import { capabilityNames } from '../../components/suppliers/supplierText'
import {
  Action,
  Dialog,
  ErrorNotice,
  Loading,
  PermissionDenied,
  StickyPageChrome,
} from '../../components/workspace/Elements'
import { ActivityHistory } from '../../components/workspace/RecordTools'
import { SupplierOverview } from './SupplierOverview'
import { SupplierContacts } from './SupplierContacts'
import { SupplierAddresses } from './SupplierAddresses'
import { ClientFiles } from './ClientFiles'
import '../../styles/clients.css'
import '../../styles/suppliers.css'

export function SupplierDetailPage() {
  const workspace = useWorkspace()
  const { supplierId } = useParams()
  if (!workspace.can('suppliers.view')) return <PermissionDenied />
  return (
    <SupplierRecord
      key={supplierId}
      base={`${workspace.base}/suppliers/${encodeURIComponent(supplierId)}`}
    />
  )
}

// A short message at the top of the page. "Done" messages fade after a few seconds; warnings stay.
function SupplierNotice({ tone, children, onClose }) {
  useEffect(() => {
    if (tone !== 'success') return
    const timer = setTimeout(onClose, 6000)
    return () => clearTimeout(timer)
  }, [tone, onClose, children])
  const Icon = tone === 'success' ? CheckCircle2 : AlertTriangle
  return (
    <div className={`client-notice client-notice--${tone}`} role={tone === 'success' ? 'status' : 'alert'}>
      <Icon size={18} aria-hidden="true" />
      <p>{children}</p>
      <button type="button" onClick={onClose} aria-label="Dismiss message"><X size={16} aria-hidden="true" /></button>
    </div>
  )
}

function SupplierRecord({ base }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const navigate = useNavigate()
  const resource = useResource(base)
  const { saveSupplier } = useSuppliers({ autoFetch: false })
  const lifecycle = useMutation()
  const [lastAction, setLastAction] = useState('')
  const [showingHistory, setShowingHistory] = useState(false)
  const [flash, setFlash] = useState(() => location.state?.flash || '')
  const clearFlash = useCallback(() => setFlash(''), [])
  // The list's filters, so "Back to suppliers" returns to the same view.
  const [listSearch] = useState(() => (typeof location.state?.suppliersSearch === 'string' ? location.state.suppliersSearch : ''))

  // The tab, the edit window and "add a contact / address" requests live in the URL.
  const [searchParams, setSearchParams] = useSearchParams()
  const historyState = listSearch ? { suppliersSearch: listSearch } : null
  const updateParams = changes => setSearchParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return next
  }, { replace: true, state: historyState })

  // One-time messages leave the history entry, so Back or refresh does not show them again.
  useEffect(() => {
    if (!location.state?.flash) return
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: historyState })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the incoming message
  }, [])

  const backLink = (
    <TextLink to={`/app/suppliers${listSearch}`} className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      Back to suppliers
    </TextLink>
  )

  if (resource.loading && !resource.data) {
    return <Loading variant="detail" label="Loading supplier…" backTo={`/app/suppliers${listSearch}`} backLabel="Back to suppliers" />
  }
  if (!resource.data) {
    return (
      <>
        {backLink}
        <ErrorNotice error={resource.error} retry={resource.reload} />
      </>
    )
  }

  const supplier = resource.data
  const archived = supplier.status === 'archived'
  const canEdit = workspace.canWrite('suppliers.edit') && !archived
  const canRestore = workspace.canWrite('suppliers.edit') && archived
  const canArchive = workspace.canWrite('suppliers.delete') && !archived
  const busy = lifecycle.pending || lifecycle.uncertain

  const tabItems = [
    { value: 'overview', label: 'Overview' },
    { value: 'contacts', label: 'Contacts' },
    { value: 'addresses', label: 'Addresses' },
    { value: 'files', label: 'Files' },
  ]
  const requestedTab = searchParams.get('tab') || 'overview'
  const tab = tabItems.some(item => item.value === requestedTab) ? requestedTab : 'overview'
  const tabLabel = tabItems.find(item => item.value === tab).label
  const adding = searchParams.get('add') || ''
  const editing = searchParams.get('edit') === '1' && canEdit
  const openTab = (value, add = '') => updateParams({ tab: value === 'overview' ? '' : value, add })
  const doneAdding = () => updateParams({ add: '' })

  function accept(updated, message) {
    // Keep anything the response leaves out (notes, dates).
    const merged = { ...supplier, ...updated }
    resource.accept(merged)
    saveSupplier(merged)
    setFlash(message)
  }

  async function changeStatus(action) {
    const ok = await askConfirm({
      title: action === 'archive' ? 'Archive supplier?' : 'Restore supplier?',
      message: action === 'archive'
        ? `Archive ${supplier.name}? It can’t be chosen for new products or purchase orders until it is restored. Its contacts, addresses and history are kept.`
        : `Restore ${supplier.name}? It can be chosen for products and purchase orders again. Defaults cleared while it was archived are not brought back.`,
      confirmLabel: action === 'archive' ? 'Archive' : 'Restore',
      cancelLabel: 'Cancel',
      tone: action === 'archive' ? 'danger' : 'primary',
    })
    if (!ok) return
    setLastAction(action)
    finish(action, await lifecycle.run('post', `${base}/${action}`, { expectedRevision: supplier.revision }))
  }

  function finish(action, result) {
    if (!result) return
    accept(result.data || {}, action === 'archive' ? 'Supplier archived.' : 'Supplier restored.')
  }

  const facts = [supplier.supplierCode, supplier.createdAt && `Added ${dateLabel(supplier.createdAt)}`].filter(Boolean)

  return (
    <StickyPageChrome
      className="client-detail-page supplier-detail-page"
      before={
        <>
          {backLink}
          {flash && <SupplierNotice tone="success" onClose={clearFlash}>{flash}</SupplierNotice>}
          {archived && (
            <div className="client-archived-banner">
              <Archive size={18} aria-hidden="true" />
              <p><strong>This supplier is archived.</strong> You can still see everything, but nothing can be changed until it is restored.</p>
              {canRestore && (
                <Action variant="secondary" disabled={busy} onClick={() => changeStatus('restore')}>
                  <RotateCcw size={15} aria-hidden="true" />
                  Restore supplier
                </Action>
              )}
            </div>
          )}
          <ErrorNotice error={lifecycle.error} retry={resource.reload} />
          {lifecycle.uncertain && (
            <Action variant="secondary" disabled={lifecycle.pending} onClick={async () => finish(lastAction, await lifecycle.run())}>
              Retry last action
            </Action>
          )}
        </>
      }
      title={supplier.name}
      meta={
        <div className="client-meta">
          {capabilityNames(supplier).map(name => <Badge key={name} tone="info">{name}</Badge>)}
          {archived && <Badge tone="warning">Archived</Badge>}
          {/* One text item, so a wrap never leaves a dot at the start of a line. */}
          {facts.length > 0 && <span className="client-meta-facts">{facts.join(' · ')}</span>}
        </div>
      }
      // History is a window, like on a product, so there is one tab less.
      actions={
        <>
          <Action variant="text-button" className="record-history-button" onClick={() => setShowingHistory(true)}>
            <History size={16} aria-hidden="true" />
            History
          </Action>
          {canEdit && (
            <Action variant="secondary" onClick={() => updateParams({ edit: '1' })}>
              <Pencil size={15} aria-hidden="true" />
              Edit details
            </Action>
          )}
        </>
      }
      tabs={{ label: 'Supplier information', value: tab, onChange: value => openTab(value), items: tabItems }}
    >
      <div className="client-tab-panel" role="tabpanel" aria-label={tabLabel}>
        {tab === 'overview' ? (
          <SupplierOverview
            path={base}
            supplier={supplier}
            canEdit={canEdit}
            canArchive={canArchive && !busy}
            openTab={openTab}
            onEdit={() => updateParams({ edit: '1' })}
            onArchive={() => changeStatus('archive')}
            showHistory={() => setShowingHistory(true)}
          />
        ) : tab === 'contacts' ? (
          <SupplierContacts path={base} archived={archived} autoAdd={adding} doneAdding={doneAdding} />
        ) : tab === 'addresses' ? (
          <SupplierAddresses path={base} archived={archived} autoAdd={adding} doneAdding={doneAdding} />
        ) : (
          <ClientFiles path={`${base}/files`} archived={archived} owner="supplier" />
        )}
      </div>
      {showingHistory && (
        <Dialog title="History" description={`Every saved change to ${supplier.name}, its contacts and addresses.`} size="lg" close={() => setShowingHistory(false)}>
          <ActivityHistory title="Changes" path={`${base}/activity`} showEntity />
        </Dialog>
      )}
      {editing && (
        <SupplierEditor
          path={base}
          supplier={supplier}
          close={() => updateParams({ edit: '' })}
          saved={updated => {
            if (updated) accept(updated, 'Changes saved.')
            updateParams({ edit: '' })
          }}
        />
      )}
    </StickyPageChrome>
  )
}
