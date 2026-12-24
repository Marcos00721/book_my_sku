import { useId } from 'react'
import { Building, FileText, Info, NotebookText, Pencil, UsersRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { acceptedLead, leadChosenSourceLabel, leadFields, leadOwnerLabel, leadSourceLabel } from '../../services/leads'
import { calendarDateLabel, dateLabel, todayIsoDate } from '../../utils/format'
import { formatNumber } from '../../utils/phone'
import { hasRichTextContent } from '../../utils/richText'
import { RichText } from '../common/RichText'
import { TextLink } from '../common/TextLink'
import { Action } from '../workspace/Elements'
import { canSeeLeadSources } from './useLeadSourceOptions'

function LeadCard({ icon: Icon, title, className = '', action, children }) {
  const headingId = useId()
  return (
    <section className={`panel lead-card ${className}`.trim()} aria-labelledby={headingId}>
      <div className="lead-card-heading">
        <h2 id={headingId} className="lead-card-title"><Icon size={17} aria-hidden="true" />{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Fact({ label, children }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>
}

function phoneHref(phone) {
  return `tel:${String(phone).replace(/[^\d+]/g, '')}`
}

function InHandsDate({ value, stage }) {
  if (!value) return 'Not given'
  const passed = !['closed', 'converted'].includes(stage) && value < todayIsoDate()
  return <>{calendarDateLabel(value)}{passed && <span className="lead-fact-note"> · This date has passed</span>}</>
}

/**
 * The Overview tab: what the customer needs, how to reach them, who handles the lead, and the
 * team's notes. `onEditNotes` (when the member may edit) opens the editor at the notes.
 * Two columns on wide screens: the request and the team's notes on the left, the people on the
 * right. Narrow screens stack the cards with the contact second.
 */
export function LeadOverview({ lead, onEditNotes }) {
  const workspace = useWorkspace()
  const accepted = acceptedLead(lead)
  const hasNotes = hasRichTextContent(lead.notesHtml || '')
  const client = useResource(lead.clientId && workspace.can('clients.view') ? `${workspace.base}/clients/${lead.clientId}` : null)
  const contact = useResource(lead.clientId && lead.contactId && workspace.can('contacts.view')
    ? `${workspace.base}/clients/${lead.clientId}/contacts/${lead.contactId}` : null)

  return (
    <div className="lead-overview" role="tabpanel" aria-label="Overview">
      <div className="lead-overview-main">
        <LeadCard icon={FileText} title="What they need" className="lead-card--requirement">
          <RichText value={accepted.requirement || ''} />
          <dl className="lead-facts lead-facts--inline">
            <Fact label="Requested in-hands date"><InHandsDate value={accepted.requestedInHandsDate} stage={lead.stage} /></Fact>
          </dl>
        </LeadCard>
        <LeadCard icon={NotebookText} title="Team notes" className="lead-card--notes"
          action={onEditNotes && <Action variant="text-button" onClick={onEditNotes}>
            <Pencil size={14} aria-hidden="true" />{hasNotes ? 'Edit notes' : 'Add a note'}
          </Action>}>
          {hasNotes ? <RichText value={lead.notesHtml} /> : <p className="muted">No notes yet. Only your team can see notes.</p>}
        </LeadCard>
        <LeadCard icon={Info} title="About this lead" className="lead-card--about">
          <dl className="lead-facts lead-facts--3">
            {canSeeLeadSources(workspace) && <Fact label="Lead source">{leadChosenSourceLabel(lead)}</Fact>}
            <Fact label="Came in through">{leadSourceLabel(lead.source)}</Fact>
            <Fact label="Added">{dateLabel(lead.createdAt)}</Fact>
          </dl>
        </LeadCard>
      </div>
      <div className="lead-overview-side">
        <LeadCard icon={UsersRound} title="Contact" className="lead-card--contact">
          <dl className="lead-facts lead-facts--2">
            <Fact label="Company">{accepted.companyName || 'Not given'}</Fact>
            <Fact label="Contact name">{accepted.contactName || 'Not given'}</Fact>
            <Fact label="Email">{accepted.email ? <a className="app-link" href={`mailto:${accepted.email}`}>{accepted.email}</a> : 'Not given'}</Fact>
            <Fact label="Phone">{accepted.phone ? <a className="app-link" href={phoneHref(accepted.phone)}>{formatNumber(accepted.phone)}</a> : 'Not given'}</Fact>
          </dl>
        </LeadCard>
        <LeadCard icon={Building} title="Team & client" className="lead-card--team">
          <dl className="lead-facts lead-facts--2">
            <Fact label="Lead owner">{leadOwnerLabel(lead)}</Fact>
            <Fact label="Client">{!lead.clientId ? 'Not linked yet'
              : client.data ? <TextLink to={`/app/clients/${lead.clientId}`}>{client.data.name}{client.data.status === 'archived' ? ' (archived)' : ''}</TextLink>
                : client.loading ? 'Loading…' : workspace.can('clients.view') ? 'This client can’t be found' : 'Linked'}</Fact>
            <Fact label="Client contact">{!lead.contactId ? 'Not chosen'
              : contact.data ? `${contact.data.name}${contact.data.active === false ? ' (archived)' : ''}`
                : contact.loading ? 'Loading…' : workspace.can('contacts.view') ? 'This contact can’t be found' : 'Chosen'}</Fact>
          </dl>
        </LeadCard>
      </div>
    </div>
  )
}

/** The Original submission tab: exactly what was first captured, before any corrections. */
export function LeadSubmission({ lead }) {
  const value = lead.submitted || {}
  return (
    <section className="panel lead-submission" role="tabpanel" aria-label="Original submission">
      <h2>Original submission</h2>
      <p className="muted">What was first sent or entered. Later fixes show in Overview; this copy never changes.</p>
      <dl className="lead-facts lead-facts--grid lead-facts--3">
        {Object.entries(leadFields).filter(([key]) => key !== 'requirement').map(([key, label]) => (
          <Fact key={key} label={label}>
            {key === 'requestedInHandsDate' ? (value[key] ? calendarDateLabel(value[key]) : 'Not given')
              : key === 'phone' && value[key] ? formatNumber(value[key]) : value[key] || 'Not given'}
          </Fact>
        ))}
      </dl>
      <div className="lead-requirement">
        <h3>Requirement</h3>
        <RichText value={value.requirement || ''} />
      </div>
    </section>
  )
}
