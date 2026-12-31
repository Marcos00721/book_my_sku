import { useCallback, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowDownWideNarrow, ArrowRight, FolderKanban, Pencil, Plus, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { assignmentOptionsPath, projectListPath } from '../../api/projects'
import { dateLabel } from '../../utils/format'
import { TextLink } from '../../components/common/TextLink'
import { ProjectForm } from '../../components/projects/ProjectForm'
import { EditProjectDialog } from '../../components/projects/EditProjectDialog'
import { SuccessNotice } from '../../components/projects/SuccessNotice'
import { ProjectClient, ProjectMember } from '../../components/projects/ProjectReferences'
import { hasOverview, nextStep, projectAmount, staffName } from '../../components/projects/projectOverview'
import { formatMoney } from '../../components/projects/quote/money'
import { ProjectStatusBadge, WorkStage } from '../../components/projects/ProjectStatus'
import { ReferenceSelect } from '../../components/workspace/RecordTools'
import { Action, CursorPager, Empty, EntityDataTable, ErrorNotice, Field, ListSkeleton, PageHeader, PermissionDenied } from '../../components/workspace/Elements'
import '../../styles/projects.css'

export function ProjectsPage() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [editingReference, setEditingReference] = useState(null)
  const [flash, setFlash] = useState('')
  const [listVersion, setListVersion] = useState(0)
  const clearFlash = useCallback(() => setFlash(''), [])

  if (!workspace.can('projects.view')) return <PermissionDenied />

  const canAdd = workspace.can('projects.add') && workspace.can('clients.view')
  const canEdit = workspace.canWrite('projects.edit')
  const addAction = canAdd && <Action disabled={!workspace.writesAllowed}
    title={!workspace.writesAllowed ? 'Workspace changes are paused.' : undefined}
    onClick={() => setCreating(true)}><Plus size={17} aria-hidden="true" />Start a project</Action>

  return <div className="projects-page">
    <PageHeader title="Projects" description="Each project guides you step by step: add products, send the quote, record the client’s approval and invoice." actions={addAction} />
    <SuccessNotice message={flash} onClose={clearFlash} />
    <ProjectsDirectory key={listVersion} addAction={addAction} onEdit={canEdit ? setEditingReference : null} />

    {creating && canAdd && workspace.writesAllowed && <ProjectForm close={() => setCreating(false)}
      saved={receipt => {
        setCreating(false)
        navigate(`/app/projects/${receipt.reference}`, { state: { createdProject: true } })
      }} />}

    {editingReference && <EditProjectDialog reference={editingReference} close={() => setEditingReference(null)}
      saved={() => {
        setEditingReference(null)
        setFlash('Project updated.')
        setListVersion(value => value + 1)
      }} />}
  </div>
}

function ProjectsDirectory({ addAction, onEdit }) {
  const workspace = useWorkspace()
  // A link such as "See all" in the search opens the list with its text (?q=).
  const location = useLocation()
  const linked = (new URLSearchParams(location.search).get('q') || '').slice(0, 80)
  const [draft, setDraft] = useState(linked)
  const [openedKey, setOpenedKey] = useState(location.key)
  if (openedKey !== location.key) {
    setOpenedKey(location.key)
    setDraft(linked)
  }
  const [clientId, setClientId] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const search = useDebouncedValue(draft.trim(), 350)

  // Cursor pages reset whenever a filter changes.
  const filterKey = JSON.stringify([search, clientId, ownerId])
  const [pagination, setPagination] = useState({ filterKey, pages: [] })
  const pages = pagination.filterKey === filterKey ? pagination.pages : []
  const setPages = update => setPagination({ filterKey, pages: update(pages) })

  const owners = useResource(workspace.can('projects.edit') ? assignmentOptionsPath(workspace.base) : null)
  const resource = useResource(projectListPath(workspace.base, {
    search, clientId, ownerId,
    before: pages.length ? JSON.stringify(pages.at(-1)) : undefined,
  }))
  const items = resource.data?.items || []
  const activeCount = [draft.trim(), clientId, ownerId].filter(Boolean).length
  const error = resource.error?.status === 404
    ? { ...resource.error, message: 'Projects are not available for this workspace yet. Please try again later.' }
    : resource.error

  // Newer servers send the client, the people, the totals and the next step with every row.
  const rich = items.some(hasOverview)
  const columns = [
    { key: 'project', label: 'Project', render: project => <TextLink to={`/app/projects/${project.reference}`} className="project-name-link">
      <span className="project-list-icon"><FolderKanban size={18} aria-hidden="true" /></span>
      <span><strong>{project.name}</strong><span className="project-reference">{project.reference}</span></span>
    </TextLink> },
    { key: 'client', label: 'Client', render: project => hasOverview(project) ? <ClientName project={project} /> : <ProjectClient clientId={project.clientId} /> },
    { key: 'status', label: 'Status', render: project => project.business
      ? <span className="project-list-status"><ProjectStatusBadge business={project.business} /><WorkStage business={project.business} /></span>
      : <span className="muted">—</span> },
    ...(rich ? [
      { key: 'next', label: 'Next step', render: project => <NextStep project={project} /> },
      { key: 'amount', label: 'Amount', render: project => <Amount overview={project.overview} /> },
    ] : []),
    { key: 'owner', label: 'Owner', render: project => staffName(project)
      ? <span className="project-member" title={staffName(project)}>{staffName(project)}</span>
      : <ProjectMember actorId={project.ownerId} options={owners.data?.items} /> },
    { key: 'delivery', label: 'Delivery date', render: project => project.requestedInHandsDate
      ? <time dateTime={project.requestedInHandsDate}>{dateLabel(`${project.requestedInHandsDate}T12:00:00`)}</time>
      : <span className="muted">Not set</span> },
    // The list is newest first; with the next step in every row the created date adds little.
    ...(rich ? [] : [{ key: 'created', label: 'Created', render: project => <span className="muted">{dateLabel(project.createdAt)}</span> }]),
  ]
  // Only people who can edit see the Edit button. The project name already opens the project.
  if (onEdit) columns.push({ key: 'actions', label: 'Actions', srOnly: true, render: project => <div className="project-row-actions">
    <Action variant="text-button" size="sm" onClick={() => onEdit(project.reference)} aria-label={`Edit ${project.name}`}>
      <Pencil size={15} aria-hidden="true" />Edit
    </Action>
  </div> })

  function resetFilters() {
    setDraft('')
    setClientId('')
    setOwnerId('')
    setPagination({ filterKey: '', pages: [] })
  }

  function changeFilter(setter, value) {
    setter(value)
    setPagination({ filterKey: '', pages: [] })
  }

  return <section className="panel projects-directory" aria-label="Project list">
    <div className="project-filterbar" role="search" aria-label="Filter projects">
      <Field className="project-search" label="Search projects" type="search" icon={<Search size={17} aria-hidden="true" />}
        placeholder="Project name or PRJ reference…" value={draft} maxLength={80}
        onChange={event => changeFilter(setDraft, event.target.value)} />
      {workspace.can('clients.view') && <ReferenceSelect path={`${workspace.base}/clients`} label="Client filter" compact
        value={clientId} emptyLabel="All clients" onChange={value => changeFilter(setClientId, value)} query={{ state: 'all' }}
        labelFor={item => `${item.name}${item.status === 'archived' ? ' (archived)' : ''}`} />}
      {workspace.can('projects.edit') && <div className="project-owner-filter">
        <ErrorNotice error={owners.error} retry={owners.reload} />
        <Field label="Project owner filter" value={ownerId} disabled={owners.loading || Boolean(owners.error)}
          onChange={event => changeFilter(setOwnerId, event.target.value)}>
          <option value="">All owners</option>
          {(owners.data?.items || []).map(item => <option key={item.actorId} value={item.actorId}>{item.label}</option>)}
        </Field>
      </div>}
      <Action className="project-reset" variant="icon-button" aria-label="Clear project filters" title="Clear filters"
        disabled={!activeCount} onClick={resetFilters}>
        <RotateCcw size={17} aria-hidden="true" />
      </Action>
    </div>

    <div className="project-results-heading">
      <div>
        <h2>{activeCount ? 'Filtered projects' : 'All projects'}</h2>
        {activeCount > 0 && <span className="project-filter-count">{activeCount} filter{activeCount > 1 ? 's' : ''}</span>}
        <span className="project-sort"><ArrowDownWideNarrow size={14} aria-hidden="true" />Newest first</span>
      </div>
      <Action variant="text-button" onClick={resource.reload} aria-label="Refresh projects"><RefreshCw size={15} aria-hidden="true" />Refresh</Action>
    </div>

    <div className="project-results">
      <ErrorNotice error={error} retry={resource.reload} />
      {resource.loading
        ? <ListSkeleton label="Loading projects…" columns={columns.map(column => column.label)} />
        : !error && <>
          {items.length
            ? <EntityDataTable columns={columns} rows={items} rowKey={project => project._id} />
            : <Empty title={activeCount ? 'No matching projects' : 'No projects yet'} icon={<FolderKanban size={27} aria-hidden="true" />}
                action={activeCount ? <Action variant="secondary" onClick={resetFilters}>Clear filters</Action> : addAction}>
                {activeCount
                  ? 'Try a different name or reference, or clear the filters.'
                  : 'Start your first project for a client and we’ll guide you from products to invoice. You can also turn a qualified lead into a project.'}
              </Empty>}
          {(items.length > 0 || pages.length > 0) && <CursorPager count={items.length} label="project" pages={pages} setPages={setPages} next={resource.data?.next} />}
        </>}
    </div>
  </section>
}

// The client's name comes with the row: no request per project.
function ClientName({ project }) {
  const workspace = useWorkspace()
  const client = project.overview.client
  if (client?.availability === 'unavailable') return <span className="muted">Couldn’t load</span>
  if (client?.availability !== 'available') return <span className="muted">Client access required</span>
  const name = `${client.name}${client.status === 'archived' ? ' (archived)' : ''}`
  return workspace.can('clients.view')
    ? <TextLink to={`/app/clients/${project.clientId}`} className="project-client-name">{name}</TextLink>
    : <span className="project-client-name">{name}</span>
}

// One link per row that opens the project on the step that needs someone.
function NextStep({ project }) {
  const next = nextStep(project)
  if (!next) return <span className="muted">—</span>
  return <TextLink to={`/app/projects/${project.reference}${next.step ? `?step=${next.step}` : ''}`}
    className={`project-next${next.tone ? ` is-${next.tone}` : ''}`} aria-label={`${next.label}: ${project.name}`}>
    {next.label}<ArrowRight size={14} aria-hidden="true" />
  </TextLink>
}

function Amount({ overview }) {
  const amount = projectAmount(overview)
  if (!amount) return <span className="muted">—</span>
  if (amount.state === 'unavailable') return <span className="muted">Couldn’t load</span>
  return <span className="project-amount"><strong>{formatMoney(amount.total)}</strong><small>{amount.kind} {amount.number}</small></span>
}
