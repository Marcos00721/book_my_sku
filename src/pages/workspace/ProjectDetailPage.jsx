import { useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { readLeadActivity } from '../../services/leads'
import { queryPath } from '../../services/workspace'
import { dateLabel } from '../../utils/format'
import { projectAssignments } from '../../services/projects'
import { ProjectClient, ProjectMember } from '../../components/projects/ProjectReferences'
import { TextLink } from '../../components/common/TextLink'
import { RichText } from '../../components/common/RichText'
import { Action, CursorPager, Empty, ErrorNotice, ListSkeleton, Loading, PermissionDenied, StickyPageChrome } from '../../components/workspace/Elements'
import '../../styles/projects.css'

export function ProjectDetailPage() {
  const workspace = useWorkspace()
  const { reference } = useParams()
  if (!workspace.can('projects.view')) return <PermissionDenied />
  return <ProjectDetail key={`${workspace.base}:${reference}`} reference={reference} />
}

function ProjectDetail({ reference }) {
  const workspace = useWorkspace()
  const location = useLocation()
  const [tab, setTab] = useState('overview')
  const valid = /^PRJ-[0-9A-HJKMNP-TV-Z]{8}$/.test(reference)
  const path = `${workspace.base}/projects/${reference}`
  const resource = useResource(valid ? path : null)
  const owners = useResource(workspace.can('projects.edit') && valid
    ? queryPath(`${workspace.base}/assignment-options`, { purpose: 'project', limit: 50 }) : null)
  const project = resource.data
  const contact = useResource(project?.contactId && workspace.can('contacts.view')
    ? `${workspace.base}/clients/${project.clientId}/contacts/${project.contactId}` : null)
  const back = <TextLink to="/app/projects" className="back-link"><ArrowLeft size={16} aria-hidden="true" />Back to projects</TextLink>
  if (!valid) return <>{back}<Empty title="Project not found">Check the Project reference and try again.</Empty></>
  if (resource.loading) return <Loading variant="detail" label="Loading project…" />
  if (!project) return <>{back}<ErrorNotice error={resource.error} retry={resource.reload} /></>

  return <StickyPageChrome className="project-detail-page" before={back} title={project.name} eyebrow={project.reference}
    description={`Created ${dateLabel(project.createdAt)}`}
    actions={<Action variant="secondary" onClick={resource.reload} aria-label="Refresh project"><RefreshCw size={16} aria-hidden="true" />Refresh</Action>}
    tabs={{ label: 'Project information', value: tab, onChange: setTab, items: [{ value: 'overview', label: 'Overview' }, { value: 'activity', label: 'Activity' }] }}>
    {location.state?.createdProject && <p className="notice" role="status">Project added successfully.</p>}
    {tab === 'activity' ? <ProjectActivity key={project.revision} path={path} /> : <div className="project-detail-layout">
      <section className="panel project-brief-panel"><h2>Project brief</h2>
        {project.brief ? <RichText value={project.brief} /> : <p className="muted">No brief added yet.</p>}
        {project.inquiryId && <div className="project-origin"><span className="muted">Created from a qualified lead</span>
          {workspace.can('inquiries.view') && <TextLink to={`/app/leads/${project.inquiryId}`}>View original lead</TextLink>}
        </div>}
      </section>
      <aside className="project-detail-aside">
        <section className="panel"><h2>Client & delivery</h2><dl className="project-facts">
          <div><dt>Client</dt><dd><ProjectClient clientId={project.clientId} /></dd></div>
          <div><dt>Client contact</dt><dd>{!project.contactId ? 'Not selected' : !workspace.can('contacts.view') ? 'Contact access required'
            : contact.loading ? 'Loading contact…' : contact.data?.name || 'Saved contact unavailable'}</dd></div>
          <div><dt><CalendarDays size={14} aria-hidden="true" />Requested in-hands</dt><dd>{project.requestedInHandsDate ? dateLabel(`${project.requestedInHandsDate}T12:00:00`) : 'Not set'}</dd></div>
        </dl></section>
        <section className="panel"><h2>Project team</h2>
          <ErrorNotice error={owners.error} retry={owners.reload} />
          <dl className="project-facts">{Object.entries(projectAssignments).map(([key, label]) => <div key={key}><dt>{label}</dt>
            <dd><ProjectMember actorId={project[key]} options={owners.data?.items} /></dd></div>)}</dl>
        </section>
      </aside>
    </div>}
  </StickyPageChrome>
}

function ProjectActivity({ path }) {
  const [pages, setPages] = useState([])
  const resource = useResource(queryPath(`${path}/activity`, { limit: 25, beforeRevision: pages.at(-1) }), { load: readLeadActivity })
  const items = resource.data?.items || []
  const next = items.length === 25 && items.at(-1).targetRevision > 0 ? items.at(-1).targetRevision : null
  const labels = { name: 'Project name', brief: 'Project brief', clientId: 'Client', contactId: 'Contact', requestedInHandsDate: 'Requested in-hands date', ...projectAssignments }
  return <section className="panel project-activity" aria-label="Project activity">
    <div className="project-results-heading"><h2>Activity history</h2>
      <Action variant="text-button" onClick={resource.reload}><RefreshCw size={15} aria-hidden="true" />Refresh history</Action></div>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.loading ? <ListSkeleton variant="list" label="Loading project activity…" /> : resource.data && <>
      {items.length ? <ol className="project-history-list">{items.map(event => <li key={event._id || event.targetRevision}>
        <div><strong>{event.event === 'created' ? 'Project created' : 'Project updated'}</strong><time dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time></div>
        <p className="muted">{event.actor?.label || `Workspace member · ${event.actorId || 'Unavailable'}`} · Revision {event.targetRevision}</p>
        {event.changedFields?.length > 0 && <p>Changed: {event.changedFields.map(field => labels[field] || field).join(', ')}</p>}
      </li>)}</ol> : <Empty title="No recorded activity">Changes to this project will appear here.</Empty>}
      <CursorPager count={items.length} label="event" pages={pages} setPages={setPages} next={next} previousLabel="Previous activity" nextLabel="Older activity" />
    </>}
  </section>
}
