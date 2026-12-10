import { useCallback, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Pencil, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { readLeadActivity } from '../../services/leads'
import { dateLabel } from '../../utils/format'
import { projectAssignments } from '../../services/projects'
import { assignmentOptionsPath, projectActivityPath, projectPath } from '../../api/projects'
import { ProjectClient, ProjectMember } from '../../components/projects/ProjectReferences'
import { ProjectForm } from '../../components/projects/ProjectForm'
import { ProjectQuote } from '../../components/projects/quote/ProjectQuote'
import { ProjectOrders } from '../../components/projects/orders/ProjectOrders'
import { ProjectInvoices } from '../../components/projects/invoices/ProjectInvoices'
import { ProjectProgress } from '../../components/projects/ProjectProgress'
import { ProjectEmail } from '../../components/mail/ProjectEmail'
import { SuccessNotice } from '../../components/projects/SuccessNotice'
import { TextLink } from '../../components/common/TextLink'
import { RichText } from '../../components/common/RichText'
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
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(false)
  // A newly created project arrives with a one-time "created" flag in router state.
  const [flash, setFlash] = useState(location.state?.createdProject ? 'Project added successfully. Next, open the Quote tab and add the products your client needs.' : '')
  const clearFlash = useCallback(() => {
    setFlash('')
    if (location.state?.createdProject) navigate(location.pathname, { replace: true, state: null })
  }, [location.pathname, location.state, navigate])

  const valid = PROJECT_REFERENCE.test(reference)
  const resource = useResource(valid ? projectPath(workspace.base, reference) : null)
  const owners = useResource(workspace.can('projects.edit') && valid ? assignmentOptionsPath(workspace.base) : null)
  const project = resource.data
  const canEdit = workspace.canWrite('projects.edit')

  const back = <TextLink to="/app/projects" className="back-link"><ArrowLeft size={16} aria-hidden="true" />All projects</TextLink>
  if (!valid) return <>{back}<Empty title="Project not found">Check the project reference and try again.</Empty></>
  if (resource.loading) return <Loading variant="detail" label="Loading project…" />
  if (!project) return <>{back}<ErrorNotice error={resource.error} retry={resource.reload} /></>

  const actions = <div className="project-header-actions">
    <Action variant="text-button" onClick={resource.reload} aria-label="Refresh project"><RefreshCw size={16} aria-hidden="true" />Refresh</Action>
    {canEdit && <Action onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" />Edit project</Action>}
  </div>

  const tabs = {
    label: 'Project sections', value: tab, onChange: setTab,
    items: [
      { value: 'overview', label: 'Overview' },
      { value: 'quote', label: 'Quote' },
      { value: 'order', label: 'Order' },
      { value: 'invoice', label: 'Invoice' },
      ...(workspace.can('mail.view') ? [{ value: 'email', label: 'Email' }] : []),
      { value: 'activity', label: 'Activity' },
    ],
  }

  return <StickyPageChrome className="project-detail-page" before={back} title={project.name} eyebrow={project.reference}
    description={`Created ${dateLabel(project.createdAt)}`} actions={actions} tabs={tabs}>
    <SuccessNotice message={flash} onClose={clearFlash} />

    {tab === 'overview' && <ProjectOverview project={project} owners={owners} goTo={setTab} />}
    {tab === 'quote' && <ProjectQuote project={project} goToOrders={() => setTab('order')} />}
    {tab === 'order' && <ProjectOrders project={project} goToQuote={() => setTab('quote')} goToInvoices={() => setTab('invoice')} />}
    {tab === 'invoice' && <ProjectInvoices project={project} goToOrders={() => setTab('order')} />}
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

function ProjectOverview({ project, owners, goTo }) {
  const workspace = useWorkspace()
  const contact = useResource(project.contactId && workspace.can('contacts.view')
    ? `${workspace.base}/clients/${project.clientId}/contacts/${project.contactId}` : null)

  let contactText = <span className="muted">Not selected</span>
  if (project.contactId) {
    if (!workspace.can('contacts.view')) contactText = <span className="muted">Contact access required</span>
    else if (contact.loading) contactText = <span className="muted">Loading contact…</span>
    else contactText = contact.data?.name || <span className="muted">Saved contact unavailable</span>
  }

  return <div className="project-detail-layout">
    <div className="project-detail-main">
      <section className="panel project-brief-panel">
        <h2>Project brief</h2>
        {project.brief ? <RichText value={project.brief} /> : <p className="muted">No brief added yet.</p>}
        {project.inquiryId && <div className="project-origin">
          <span className="muted">Created from a qualified lead</span>
          {workspace.can('inquiries.view') && <TextLink to={`/app/leads/${project.inquiryId}`}>View original lead</TextLink>}
        </div>}
      </section>
      <ProjectProgress project={project} goTo={goTo} />
    </div>

    <aside className="project-detail-aside">
      <section className="panel">
        <h2>Client & delivery</h2>
        <dl className="project-facts">
          <div><dt>Client</dt><dd><ProjectClient clientId={project.clientId} /></dd></div>
          <div><dt>Client contact</dt><dd>{contactText}</dd></div>
          <div><dt><CalendarDays size={14} aria-hidden="true" />In-hands date</dt>
            <dd>{project.requestedInHandsDate ? dateLabel(`${project.requestedInHandsDate}T12:00:00`) : <span className="muted">Not set</span>}</dd></div>
        </dl>
      </section>
      <section className="panel">
        <h2>Team</h2>
        <ErrorNotice error={owners.error} retry={owners.reload} />
        <dl className="project-facts">
          {Object.entries(projectAssignments).map(([key, label]) => <div key={key}>
            <dt>{label}</dt>
            <dd><ProjectMember actorId={project[key]} options={owners.data?.items} /></dd>
          </div>)}
        </dl>
      </section>
    </aside>
  </div>
}

const activityLabels = {
  name: 'Project name', brief: 'Project brief', clientId: 'Client', contactId: 'Contact',
  requestedInHandsDate: 'In-hands date', ...projectAssignments,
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
