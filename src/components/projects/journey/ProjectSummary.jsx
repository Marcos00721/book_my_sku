import { Building2, CalendarDays, Pencil, UserRound, Users } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { dateLabel } from '../../../utils/format'
import { projectAssignments } from '../../../services/projects'
import { TextLink } from '../../common/TextLink'
import { RichText } from '../../common/RichText'
import { Action, ErrorNotice } from '../../workspace/Elements'
import '../../../styles/project-quote.css'
import '../../../styles/project-journey.css'
import { ProjectClient, ProjectMember } from '../ProjectReferences'

/** The project's basics: client, contact, delivery date, team and description. */
export function ProjectSummary({ project, owners, canEdit, onEdit }) {
  const workspace = useWorkspace()
  const contact = useResource(project.contactId && workspace.can('contacts.view')
    ? `${workspace.base}/clients/${project.clientId}/contacts/${project.contactId}` : null)

  let contactText = <span className="muted">Not added</span>
  if (project.contactId) {
    if (!workspace.can('contacts.view')) contactText = <span className="muted">Contact access needed</span>
    else if (contact.loading) contactText = <span className="muted">Loading…</span>
    else contactText = contact.data?.name || <span className="muted">Saved contact unavailable</span>
  }
  const inHands = project.requestedInHandsDate ? dateLabel(`${project.requestedInHandsDate}T12:00:00`) : null

  return <section className="panel journey-summary" aria-label="Project details">
    <div className="project-highlights">
      <div className="project-highlight">
        <span><Building2 size={14} aria-hidden="true" />Client</span>
        <strong><ProjectClient clientId={project.clientId} /></strong>
      </div>
      <div className="project-highlight">
        <span><UserRound size={14} aria-hidden="true" />Contact person</span>
        <strong>{contactText}</strong>
      </div>
      <div className="project-highlight">
        <span><CalendarDays size={14} aria-hidden="true" />Delivery date</span>
        <strong>{inHands || <span className="muted">Not set</span>}</strong>
      </div>
      <div className="project-highlight">
        <span><UserRound size={14} aria-hidden="true" />Project owner</span>
        <strong><ProjectMember actorId={project.ownerId} options={owners.data?.items} /></strong>
      </div>
    </div>

    <div className="journey-summary-grid">
      <div className="journey-summary-block">
        <h3>Description</h3>
        {project.brief
          ? <RichText value={project.brief} />
          : <p className="muted">No description yet. {canEdit ? 'Add one if your team needs more context.' : ''}</p>}
        {project.inquiryId && <div className="project-origin">
          <span className="muted">Created from a qualified lead</span>
          {workspace.can('inquiries.view') && <TextLink to={`/app/leads/${project.inquiryId}`}>View original lead</TextLink>}
        </div>}
      </div>
      <div className="journey-summary-block">
        <h3><Users size={16} aria-hidden="true" />Team</h3>
        <ErrorNotice error={owners.error} retry={owners.reload} />
        <dl className="project-facts">
          {Object.entries(projectAssignments).map(([key, label]) => <div key={key}>
            <dt>{label}</dt>
            <dd><ProjectMember actorId={project[key]} options={owners.data?.items} /></dd>
          </div>)}
        </dl>
      </div>
    </div>

    <p className="muted project-created">Created {dateLabel(project.createdAt)}</p>

    {canEdit && <div className="quote-step-actions">
      <Action variant="secondary" onClick={onEdit}><Pencil size={16} aria-hidden="true" />Edit project details</Action>
    </div>}
  </section>
}
