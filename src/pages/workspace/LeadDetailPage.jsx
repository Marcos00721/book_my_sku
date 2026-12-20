import { useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LoaderCircle, Pencil, RefreshCw, RotateCcw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { acceptedLead, leadActionAllowed, leadOriginLabel, leadStages } from '../../services/leads'
import { dateLabel } from '../../utils/format'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { LeadActivity } from '../../components/leads/LeadActivity'
import { LeadEditor } from '../../components/leads/LeadEditor'
import { LeadConversion } from '../../components/leads/LeadConversion'
import { LeadOverview, LeadSubmission } from '../../components/leads/LeadOverview'
import { LeadProgress } from '../../components/leads/LeadProgress'
import { LeadReopen } from '../../components/leads/LeadReopen'
import { Action, Empty, ErrorNotice, Loading, PermissionDenied, StickyPageChrome } from '../../components/workspace/Elements'
import '../../styles/leads.css'

// Back to the list with the filters the user came from (they are kept in the list's URL).
function useLeadsBackPath() {
  const location = useLocation()
  const search = location.state?.leadsSearch
  return typeof search === 'string' && search.startsWith('?') ? `/app/leads${search}` : '/app/leads'
}

export function LeadDetailPage() {
  const workspace = useWorkspace()
  const { leadId } = useParams()
  const back = useLeadsBackPath()
  if (!workspace.can('inquiries.view')) return <PermissionDenied />
  if (!/^[a-f\d]{24}$/i.test(leadId || '')) return <Empty title="Lead not found" action={<TextLink to={back}>Back to leads</TextLink>}>This lead link is invalid.</Empty>
  return <LeadRecord key={`${workspace.base}:${leadId}`} path={`${workspace.base}/inquiries/${leadId}`} back={back} />
}

function LeadRecord({ path, back }) {
  const workspace = useWorkspace()
  const resource = useResource(path)
  const review = useMutation()
  const [tab, setTab] = useState('overview')
  // null when closed; otherwise the stage change to preset, or { notes: true } for "Add a note".
  const [editing, setEditing] = useState(null)
  const [conversion, setConversion] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [flash, setFlash] = useState('')
  const backLink = <TextLink to={back} className="back-link"><ArrowLeft size={16} aria-hidden="true" />Back to leads</TextLink>
  if (resource.loading) return <Loading variant="detail" label="Loading lead…" backTo={back} backLabel="Back to leads" />
  if (resource.error) return <>{backLink}<ErrorNotice error={resource.error} retry={resource.reload} /></>
  const lead = resource.data
  const accepted = acceptedLead(lead)
  const terminal = ['closed', 'converted'].includes(lead.stage)
  // Closed and converted leads keep their details, but notes and the lead source can still change.
  const canEditLead = workspace.canWrite('inquiries.edit')
  const editable = canEditLead && !terminal
  const canReopen = canEditLead && leadActionAllowed('reopen', lead)
  const canConvert = editable && workspace.can('projects.add') && workspace.can('clients.view') && (!lead.contactId || workspace.can('contacts.view')) && lead.stage === 'qualified' && Boolean(lead.clientId)
  const canPickClient = editable && workspace.can('clients.view') && leadActionAllowed('client', lead)

  function saved(message, result) {
    setEditing(null)
    setConversion(false)
    setReopening(false)
    if (result?.reference) setReceipt(result)
    setFlash(message)
    resource.reload()
  }

  // Starting a review needs no input, so it saves straight away. A lost reply is retried
  // with the same request, so it can never start the review twice.
  async function startReview() {
    setFlash('')
    if (await review.run('patch', path, { expectedRevision: lead.revision, transition: { action: 'review' } })) saved('Review started.')
  }

  const primary = canReopen ? <Action onClick={() => setReopening(true)}><RotateCcw size={16} aria-hidden="true" />Reopen lead</Action>
    : !editable ? null
    : lead.stage === 'new' ? (
      <Action onClick={startReview} disabled={review.pending} aria-busy={review.pending || undefined}>
        {review.pending ? 'Starting…' : review.uncertain ? 'Retry start reviewing' : 'Start reviewing'}
        {review.pending ? <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight size={16} aria-hidden="true" />}
      </Action>
    ) : lead.stage === 'reviewing' ? <Action onClick={() => setEditing('qualify')}>Mark qualified<ArrowRight size={16} aria-hidden="true" /></Action>
      : canConvert ? <Action onClick={() => setConversion(true)}>Convert to project<ArrowRight size={16} aria-hidden="true" /></Action>
        : canPickClient ? <Action onClick={() => setEditing('')}>Select client<ArrowRight size={16} aria-hidden="true" /></Action>
          : null

  const moreActions = editable && <>
    {leadActionAllowed('return', lead) && <Action variant="text-button" onClick={() => setEditing('return')}>Return to reviewing</Action>}
    {leadActionAllowed('close', lead) && <Action variant="text-button" className="lead-close-action" onClick={() => setEditing('close')}>Close lead</Action>}
  </>

  return (
    <StickyPageChrome className="lead-detail-page" title={accepted.companyName || 'Lead'}
      before={backLink}
      meta={<div className="lead-meta">
        <Badge tone={leadStages[lead.stage]?.tone}>{leadStages[lead.stage]?.label || 'Unknown'}</Badge>
        <span className="muted">{leadOriginLabel(lead)} · Added {dateLabel(lead.createdAt)}</span>
      </div>}
      actions={<>
        <Action variant="secondary" onClick={resource.reload} aria-label="Refresh lead"><RefreshCw size={16} aria-hidden="true" />Refresh</Action>
        {canEditLead && <Action variant="secondary" onClick={() => setEditing('')}><Pencil size={15} aria-hidden="true" />{terminal ? 'Edit notes' : 'Edit lead'}</Action>}
        {primary}
      </>}
      tabs={{ label: 'Lead information', value: tab, onChange: setTab, items: [{ value: 'overview', label: 'Overview' }, { value: 'submission', label: 'Original submission' }, { value: 'activity', label: 'Activity' }] }}>
      {flash && <p className="notice" role="status">{flash}</p>}
      <ErrorNotice error={review.error} retry={review.uncertain ? undefined : () => { review.reset(); resource.reload() }} />
      <LeadProgress lead={lead} reference={receipt?.reference} actions={moreActions} />
      {tab === 'overview' && <LeadOverview lead={lead} onEditNotes={canEditLead ? () => setEditing({ notes: true }) : undefined} />}
      {tab === 'submission' && <LeadSubmission lead={lead} />}
      {tab === 'activity' && <section className="panel" role="tabpanel" aria-label="Activity"><LeadActivity key={lead.revision} path={path} /></section>}
      {editing !== null && canEditLead && <LeadEditor lead={lead} path={path} initialTransition={typeof editing === 'string' && !terminal ? editing : ''}
        focusNotes={Boolean(editing?.notes)} close={() => setEditing(null)} saved={() => saved('Lead updated.')} />}
      {reopening && canReopen && <LeadReopen lead={lead} path={path} close={() => setReopening(false)} saved={message => saved(message || 'Lead reopened. It is back in Reviewing.')} />}
      {conversion && canConvert && <LeadConversion lead={lead} path={path} close={() => setConversion(false)} saved={result => saved(result.alreadyConverted ? 'This lead was already converted. Latest details loaded.' : 'Lead converted to project.', result)} />}
    </StickyPageChrome>
  )
}
