import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Archive, ArrowLeft, CheckCircle2, FolderPlus, History, Pencil, RotateCcw, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useClients } from '../../hooks/useClients'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { ClientForm } from '../../components/clients/ClientForm'
import { ManagementEditor } from '../../components/clients/ManagementEditor'
import { relationships } from '../../components/clients/clientText'
import { ProjectForm } from '../../components/projects/ProjectForm'
import {
  Action,
  Dialog,
  ErrorNotice,
  Loading,
  PermissionDenied,
  StickyPageChrome,
} from '../../components/workspace/Elements'
import { ActivityHistory } from '../../components/workspace/RecordTools'
import { ClientOverview } from './ClientOverview'
import { ClientProjects } from './ClientProjects'
import { ClientContacts } from './ClientContacts'
import { ClientAddresses } from './ClientAddresses'
import { ClientShippingAccounts } from './ClientShippingAccounts'
import { ClientFiles } from './ClientFiles'
import '../../styles/clients.css'

export function ClientDetailPage() {
  const workspace = useWorkspace()
  const { clientId } = useParams()
  if (!workspace.can('clients.view')) return <PermissionDenied />
  return (
    <ClientRecord
      key={clientId}
      path={`${workspace.base}/clients/${encodeURIComponent(clientId)}`}
    />
  )
}

// A short message at the top of the page. "Done" messages fade after a few seconds; warnings stay.
function ClientNotice({ tone, children, onClose }) {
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

function ClientRecord({ path }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const navigate = useNavigate()
  const resource = useResource(path)
  const management = useResource(`${path}/management`)
  const { saveClient } = useClients({ autoFetch: false })
  const [flash, setFlash] = useState(() => location.state?.flash || '')
  const [warning, setWarning] = useState(() => location.state?.warning || '')
  const clearFlash = useCallback(() => setFlash(''), [])
  const clearWarning = useCallback(() => setWarning(''), [])
  // The list's filters, so "Back to clients" returns to the same view.
  const [listSearch] = useState(() => (typeof location.state?.clientsSearch === 'string' ? location.state.clientsSearch : ''))
  const [command, setCommand] = useState(null)
  const [startingProject, setStartingProject] = useState(false)
  const [showingHistory, setShowingHistory] = useState(false)

  // The tab, the edit window and "add a billing address" links live in the URL.
  const [searchParams, setSearchParams] = useSearchParams()
  const historyState = listSearch ? { clientsSearch: listSearch } : null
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
    if (!location.state?.flash && !location.state?.warning) return
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: historyState })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the incoming message
  }, [])

  if (resource.loading && !resource.data) {
    return <Loading variant="detail" label="Loading client…" backTo={`/app/clients${listSearch}`} backLabel="Back to clients" />
  }
  if (!resource.data) {
    return (
      <>
        <TextLink to={`/app/clients${listSearch}`} className="back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to clients
        </TextLink>
        <ErrorNotice error={resource.error} retry={resource.reload} />
      </>
    )
  }

  const client = resource.data
  const archived = client.status === 'archived'
  const relationship = relationships[management.data?.relationshipStatus]
  const canEdit = workspace.canWrite('clients.edit') && !archived
  const canRestore = workspace.canWrite('clients.edit') && archived
  const canArchive = workspace.canWrite('clients.delete') && !archived
  const canStartProject = workspace.canWrite('projects.add') && !archived

  const tabItems = [
    { value: 'overview', label: 'Overview' },
    ...(workspace.can('projects.view') ? [{ value: 'projects', label: 'Projects' }] : []),
    ...(workspace.can('contacts.view') ? [{ value: 'contacts', label: 'Contacts' }] : []),
    { value: 'addresses', label: 'Addresses' },
    { value: 'shipping', label: 'Shipping accounts' },
    { value: 'files', label: 'Files' },
  ]
  const requestedTab = searchParams.get('tab') || 'overview'
  const tab = tabItems.some(item => item.value === requestedTab) ? requestedTab : 'overview'
  const tabLabel = tabItems.find(item => item.value === tab).label
  const adding = searchParams.get('add') || ''
  const editing = searchParams.get('edit') === '1' && canEdit
  const openTab = (value, add = '') => updateParams({ tab: value === 'overview' ? '' : value, add })
  const doneAdding = () => updateParams({ add: '' })

  function reloadClient() {
    resource.reload()
    management.reload()
  }

  const facts = [client.clientCode, client.accountLabel, client.createdAt && `Added ${dateLabel(client.createdAt)}`].filter(Boolean)

  return (
    <StickyPageChrome
      className="client-detail-page"
      before={
        <>
          <TextLink to={`/app/clients${listSearch}`} className="back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to clients
          </TextLink>
          {flash && <ClientNotice tone="success" onClose={clearFlash}>{flash}</ClientNotice>}
          {warning && <ClientNotice tone="warning" onClose={clearWarning}>{warning}</ClientNotice>}
          {archived && (
            <div className="client-archived-banner">
              <Archive size={18} aria-hidden="true" />
              <p><strong>This client is archived.</strong> You can still see everything, but nothing can be changed until it is restored.</p>
              {canRestore && (
                <Action variant="secondary" onClick={() => setCommand('restore')} disabled={!management.data}>
                  <RotateCcw size={15} aria-hidden="true" />
                  Restore client
                </Action>
              )}
            </div>
          )}
        </>
      }
      title={client.name}
      meta={
        <div className="client-meta">
          {relationship && <Badge tone={relationship.tone}>{relationship.label}</Badge>}
          {archived && <Badge tone="warning">Archived</Badge>}
          {client.taxExempt && <Badge tone="info">Tax exempt</Badge>}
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
              Edit client
            </Action>
          )}
          {canStartProject && (
            <Action onClick={() => setStartingProject(true)}>
              <FolderPlus size={16} aria-hidden="true" />
              Start a project
            </Action>
          )}
        </>
      }
      tabs={{ label: 'Client information', value: tab, onChange: value => openTab(value), items: tabItems }}
    >
      <div className="client-tab-panel" role="tabpanel" aria-label={tabLabel}>
        {tab === 'overview' ? (
          <ClientOverview
            path={path}
            client={client}
            management={management}
            canEdit={canEdit}
            canArchive={canArchive}
            openTab={openTab}
            onEdit={() => updateParams({ edit: '1' })}
            onEditRelationship={() => setCommand('management')}
            onArchive={() => setCommand('archive')}
            reloadClient={reloadClient}
            showHistory={() => setShowingHistory(true)}
            notify={(message, problem = '') => {
              setFlash(message)
              setWarning(problem)
            }}
          />
        ) : tab === 'projects' ? (
          <ClientProjects clientId={client._id} onStart={canStartProject ? () => setStartingProject(true) : null} />
        ) : tab === 'contacts' ? (
          <ClientContacts
            path={`${path}/contacts`}
            archived={archived}
            reloadClient={reloadClient}
            autoAdd={adding}
            doneAdding={doneAdding}
          />
        ) : tab === 'addresses' ? (
          <ClientAddresses
            path={path}
            client={client}
            reloadClient={reloadClient}
            autoAdd={adding}
            doneAdding={doneAdding}
          />
        ) : tab === 'shipping' ? (
          <ClientShippingAccounts client={client} />
        ) : (
          <ClientFiles path={`${path}/files`} archived={archived} />
        )}
      </div>
      {showingHistory && (
        <Dialog title="History" description={`Every saved change to ${client.name}, its contacts and addresses.`} size="lg" close={() => setShowingHistory(false)}>
          {/* Contact changes are left out for people who can't see contacts, so a change of access loads it again. */}
          <ActivityHistory key={String(workspace.can('contacts.view'))} title="Changes" path={`${path}/activity`} showEntity />
        </Dialog>
      )}
      {editing && (
        <ClientForm
          path={path}
          client={client}
          close={() => updateParams({ edit: '' })}
          saved={updated => {
            // Keep anything the save response leaves out (defaults, dates).
            const merged = { ...client, ...updated }
            resource.accept(merged)
            saveClient(merged)
            setFlash('Changes saved.')
            updateParams({ edit: '' })
          }}
        />
      )}
      {command && management.data && (
        <ManagementEditor
          command={command}
          path={path}
          client={client}
          management={management.data}
          close={() => setCommand(null)}
          saved={updated => {
            if (updated) saveClient(updated)
            setCommand(null)
            setFlash(command === 'archive' ? 'Client archived.' : command === 'restore' ? 'Client restored.' : 'Relationship updated.')
            reloadClient()
          }}
        />
      )}
      {startingProject && (
        <ProjectForm
          clientId={client._id}
          close={() => setStartingProject(false)}
          saved={receipt => {
            setStartingProject(false)
            navigate(`/app/projects/${receipt.reference}`, { state: { createdProject: true } })
          }}
        />
      )}
    </StickyPageChrome>
  )
}
