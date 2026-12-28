import { useCallback, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Building2, CalendarDays, Pencil, RefreshCw } from 'lucide-react'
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
import { ProjectStatus } from '../../components/projects/ProjectStatus'
import { ProjectEmail } from '../../components/mail/ProjectEmail'
import { SuccessNotice } from '../../components/projects/SuccessNotice'
import { TextLink } from '../../components/common/TextLink'
import { Action, CursorPager, Empty, ErrorNotice, ListSkeleton, Loading, PermissionDenied, StickyPageChrome } from '../../components/workspace/Elements'
import '../../styles/projects.css'

const PROJECT_REFERENCE = /^PRJ-[0-9A-HJKMNP-TV-Z]{8}$/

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
  // "Steps" walks the project from products to invoice; it is where a new project opens too.
  const [tab, setTab] = useState('steps')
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

  const actions = <div className="project-header-actions">
    <Action variant="icon-button" onClick={resource.reload} aria-label="Refresh project" title="Refresh"><RefreshCw size={16} aria-hidden="true" /></Action>
    {canEdit && <Action variant="secondary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" />Edit project</Action>}
  </div>

  const tabs = {
    label: 'Project sections', value: tab, onChange: setTab,
    items: [
      { value: 'steps', label: 'Steps' },
      { value: 'details', label: 'Details' },
      ...(workspace.can('mail.view') ? [{ value: 'email', label: 'Email' }] : []),
      { value: 'activity', label: 'Activity' },
    ],
  }

  const inHands = project.requestedInHandsDate ? dateLabel(`${project.requestedInHandsDate}T12:00:00`) : null
  // The client's name comes with the project when the server sends its summary.
  const client = project.overview?.client
  const clientName = client?.availability === 'available' ? `${client.name}${client.status === 'archived' ? ' (archived)' : ''}` : ''
  const description = <span className="project-meta">
    <span>{project.reference}</span>
    <span><Building2 size={14} aria-hidden="true" />{clientName
      ? (workspace.can('clients.view') ? <TextLink to={`/app/clients/${project.clientId}`} className="project-client-name">{clientName}</TextLink> : clientName)
      : <ProjectClient clientId={project.clientId} />}</span>
    {inHands && <span><CalendarDays size={14} aria-hidden="true" />Delivery {inHands}</span>}
    <span>Created {dateLabel(project.createdAt)}</span>
  </span>

  return <StickyPageChrome sticky={false} className="project-detail-page" before={back} title={project.name} description={description} actions={actions} tabs={tabs}>
    <SuccessNotice message={flash} onClose={clearFlash} />
    <ProjectStatus project={project} changed={message => { setFlash(message); resource.reload() }} />
    <ProjectFacts overview={project.overview} />

    {/* Kept open behind the other tabs, so typed quantities are still there on return. */}
    <div hidden={tab !== 'steps'}><ProjectJourney project={project} reloadProject={resource.reload} goToEmail={() => setTab('email')} /></div>
    {tab === 'details' && <ProjectSummary project={project} owners={owners} canEdit={canEdit} onEdit={() => setEditing(true)} />}
    {tab === 'email' && workspace.can('mail.view') && <ProjectEmail project={project} />}
    {tab === 'activity' && <ProjectActivity key={project.revision} reference={project.reference} />}

    {editing && <ProjectForm project={project} close={() => setEditing(false)}
      saved={() => {
        setEditing(false)
        setFlash('Project updated.')
        resource.reload()
      }} />}
  </StickyPageChrome>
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
