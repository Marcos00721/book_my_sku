import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, History, Info, Mail, Pencil, RefreshCw, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { readLeadActivity } from '../../services/leads'
import { dateLabel } from '../../utils/format'
import { projectAssignments } from '../../services/projects'
import { assignmentOptionsPath, projectActivityPath, projectPath, readProjectWithOverview } from '../../api/projects'
import { ProjectClient } from '../../components/projects/ProjectReferences'
import { ProjectFacts } from '../../components/projects/ProjectFacts'
import { ProjectForm } from '../../components/projects/ProjectForm'
import { ProjectJourney } from '../../components/projects/journey/ProjectJourney'
import { ProjectSummary } from '../../components/projects/journey/ProjectSummary'
import { ProjectStage, ProjectStatusBadge } from '../../components/projects/ProjectStatus'
import { ProjectEmail } from '../../components/mail/ProjectEmail'
import { SuccessNotice } from '../../components/projects/SuccessNotice'
import { TextLink } from '../../components/common/TextLink'
import { Action, CursorPager, Empty, ErrorNotice, ListSkeleton, Loading, PermissionDenied, StickyPageChrome } from '../../components/workspace/Elements'
import '../../styles/projects.css'

// "1001" for new projects, "PRJ-7K9M2X4A" for older ones.
const PROJECT_REFERENCE = /^(?:[1-9]\d{0,14}|PRJ-[0-9A-HJKMNP-TV-Z]{8})$/

export function ProjectDetailPage() {
  const workspace = useWorkspace()
  const { reference } = useParams()
  if (!workspace.can('projects.view')) return <PermissionDenied />
  return <ProjectDetail key={`${workspace.base}:${reference}`} reference={reference} />
}

function ProjectDetail({ reference }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const navigate = useNavigate()
  // The steps are always on screen. Email, activity and details open in a side panel
  // over them, so they can be reached from any step without leaving it.
  const [panel, setPanel] = useState(null) // 'email' | 'activity' | 'details'
  // Email stays open behind the scenes once used, so an email being written is never lost.
  const [emailUsed, setEmailUsed] = useState(false)
  const openPanel = useCallback(name => {
    if (name === 'email') setEmailUsed(true)
    setPanel(name)
  }, [])
  const closePanel = useCallback(() => setPanel(null), [])
  const [editing, setEditing] = useState(false)
  const [flash, setFlash] = useState(location.state?.createdProject ? 'Project created. Now add the products your client wants.' : '')
  const clearFlash = useCallback(() => {
    setFlash('')
    if (location.state?.createdProject) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
  }, [location.pathname, location.search, location.state, navigate])

  const valid = PROJECT_REFERENCE.test(reference)
  const resource = useResource(valid ? projectPath(workspace.base, reference) : null, { load: readProjectWithOverview })
  const owners = useResource(workspace.can('projects.edit') && valid ? assignmentOptionsPath(workspace.base) : null)
  const project = resource.data
  const canEdit = workspace.canWrite('projects.edit')

  const back = <TextLink to="/app/projects" className="back-link"><ArrowLeft size={16} aria-hidden="true" />All projects</TextLink>
  if (!valid) return <>{back}<Empty title="Project not found">Check the project reference and try again.</Empty></>
  if (resource.loading) return <Loading variant="detail" label="Loading project…" />
  if (!project) return <>{back}<ErrorNotice error={resource.error} retry={resource.reload} /></>

  const canMail = workspace.can('mail.view')
  const panels = [
    ...(canMail ? [{ key: 'email', label: 'Email', icon: Mail }] : []),
    { key: 'activity', label: 'Activity', icon: History },
    { key: 'details', label: 'Details', icon: Info },
  ]
  const actions = <div className="project-header-actions">
    <div className="project-panel-buttons" role="group" aria-label="More about this project">
      {panels.map(({ key, label, icon: Icon }) => <Action key={key} variant="text-button" aria-haspopup="dialog" aria-expanded={panel === key}
        onClick={() => openPanel(key)}><Icon size={16} aria-hidden="true" />{label}</Action>)}
    </div>
    <Action variant="text-button" className="project-refresh" onClick={resource.reload} aria-label="Refresh project" title="Refresh"><RefreshCw size={16} aria-hidden="true" /></Action>
    {canEdit && <Action variant="secondary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" />Edit project</Action>}
  </div>

  const inHands = project.requestedInHandsDate ? dateLabel(`${project.requestedInHandsDate}T12:00:00`) : null
  // The client's name comes with the project when the server sends its summary.
  const client = project.overview?.client
  const clientName = client?.availability === 'available' ? `${client.name}${client.status === 'archived' ? ' (archived)' : ''}` : ''
  // One quiet line under the name: its number, who it is for, when it is due, and the team's stage.
  // Where the quote stands sits beside the name; the created date is under Details.
  const summary = <div className="project-summary-line">
    <span className="project-meta">
      <span>{project.reference}</span>
      <span>{clientName
        ? (workspace.can('clients.view') ? <TextLink to={`/app/clients/${project.clientId}`} className="project-client-name">{clientName}</TextLink> : clientName)
        : <ProjectClient clientId={project.clientId} />}</span>
      {inHands && <span>Delivery {inHands}</span>}
    </span>
    <ProjectStage project={project} changed={message => { setFlash(message); resource.reload() }} />
  </div>
  const status = project.business?.commercialStatus ? <ProjectStatusBadge business={project.business} /> : null

  return <StickyPageChrome sticky={false} className="project-detail-page" before={back} title={project.name} badge={status} actions={actions} meta={summary}>
    <SuccessNotice message={flash} onClose={clearFlash} />
    <ProjectFacts overview={project.overview} />

    <ProjectJourney project={project} reloadProject={resource.reload} goToEmail={canMail ? () => openPanel('email') : undefined} />

    <SidePanel open={Boolean(panel)} title={panels.find(item => item.key === panel)?.label} close={closePanel}>
      {emailUsed && canMail && <div hidden={panel !== 'email'}><ProjectEmail project={project} show={() => openPanel('email')} /></div>}
      {panel === 'activity' && <ProjectActivity key={project.revision} reference={project.reference} />}
      {panel === 'details' && <ProjectSummary project={project} owners={owners} canEdit={canEdit} onEdit={() => { closePanel(); setEditing(true) }} />}
    </SidePanel>

    {editing && <ProjectForm project={project} close={() => setEditing(false)}
      saved={() => {
        setEditing(false)
        setFlash('Project updated.')
        resource.reload()
      }} />}
  </StickyPageChrome>
}

/**
 * A panel that slides in from the right, over whichever step is on screen. Escape, the
 * close button or a click beside it closes it, and the keyboard goes back to where it was.
 * It stays in the page while closed, so what is inside keeps its place.
 */
function SidePanel({ open, title, close, children }) {
  const closeButton = useRef(null)
  const opener = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    opener.current = document.activeElement
    closeButton.current?.focus()
    const onKey = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      // A window opened on top (a form, the email being written) closes first.
      if (document.querySelector('dialog[open], .mail-composer')) return
      close()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener.current?.isConnected) opener.current.focus()
    }
  }, [open, close])

  return <div className="project-side" hidden={!open}>
    <div className="project-side-scrim" aria-hidden="true" onClick={close} />
    <aside className="project-side-panel" aria-label={title ? `${title} panel` : undefined}>
      <header className="project-side-header">
        <h2>{title}</h2>
        <Action ref={closeButton} variant="icon-button" aria-label="Close panel" onClick={close}><X size={18} aria-hidden="true" /></Action>
      </header>
      <div className="project-side-body">{children}</div>
    </aside>
  </div>
}

const activityLabels = {
  name: 'Project name', brief: 'Description', clientId: 'Client', contactId: 'Contact person',
  requestedInHandsDate: 'Delivery date', operationalTracking: 'Work stage', commercial: 'Quote opened for changes', ...projectAssignments,
}

function ProjectActivity({ reference }) {
  const workspace = useWorkspace()
  const [pages, setPages] = useState([])
  const resource = useResource(projectActivityPath(workspace.base, reference, pages.at(-1)), { load: readLeadActivity })
  const items = resource.data?.items || []
  // Activity pages by revision: the next page starts below the oldest one shown.
  const next = items.length === 25 && items.at(-1).targetRevision > 0 ? items.at(-1).targetRevision : null

  return <section className="panel project-activity" aria-label="Project activity">
    <div className="project-results-heading">
      <h2>Activity</h2>
      <Action variant="text-button" onClick={resource.reload}><RefreshCw size={15} aria-hidden="true" />Refresh</Action>
    </div>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.loading ? <ListSkeleton variant="list" label="Loading activity…" /> : resource.data && <>
      {items.length
        ? <ol className="project-history-list">{items.map(event => <li key={event._id || event.targetRevision}>
            <div>
              <strong>{event.event === 'created' ? 'Project created' : 'Project updated'}</strong>
              <time dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time>
            </div>
            <p className="muted">{event.actor?.label || 'Workspace member'} · Revision {event.targetRevision}</p>
            {event.changedFields?.length > 0 && <p>Changed: {event.changedFields.map(field => activityLabels[field] || field).join(', ')}</p>}
          </li>)}</ol>
        : <Empty title="No activity yet">Changes to this project will appear here.</Empty>}
      <CursorPager count={items.length} label="event" pages={pages} setPages={setPages} next={next} previousLabel="Newer" nextLabel="Older" />
    </>}
  </section>
}
