import { useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { leadConversionSchema } from '../../schemas/leadFormSchema'
import { acceptedLead } from '../../services/leads'
import { queryPath } from '../../services/workspace'
import { memberLabel } from '../../utils/format'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { Dialog, ErrorNotice, Field, SaveFooter } from '../workspace/Elements'
import { LeadConflictReview } from './LeadConflictReview'
import { LeadClientPicker } from './LeadPickers'
import { TextLink } from '../common/TextLink'

const assignmentLabels = {
  ownerId: 'Project owner', clientRepId: 'Client representative', orderRepId: 'Order representative', productionRepId: 'Production representative',
}

// The server lists everything the project still needs (name, client, owner) in one 409 with this code.
// It is not a conflict: the user fills in what is missing and tries again.
export const conversionIncomplete = 'INQUIRY_CONVERSION_INCOMPLETE'

export function LeadConversion({ path, lead, close, saved }) {
  const workspace = useWorkspace()
  const [record, setRecord] = useState(lead)
  const [selection, setSelection] = useState({ clientId: lead.clientId || '', contactId: lead.contactId || '' })
  const [assignments, setAssignments] = useState({})
  const [teamOpen, setTeamOpen] = useState(false)
  const [noClient, setNoClient] = useState(false)
  const [seenError, setSeenError] = useState(null)
  // Saves a new client choice on the lead first: the project takes the lead's client.
  const link = useMutation()
  const mutation = useMutation()
  const locked = link.pending || link.uncertain || mutation.pending || mutation.uncertain
  const form = useAppForm(leadConversionSchema, { defaultValues: { name: acceptedLead(lead).companyName } })
  const options = useResource(workspace.can('projects.edit')
    ? queryPath(`${workspace.base}/assignment-options`, { purpose: 'project', clientId: selection.clientId, limit: 50 }) : null)
  const eligible = record.stage === 'new'
  const selectionChanged = selection.clientId !== (record.clientId || '') || selection.contactId !== (record.contactId || '')
  const missing = mutation.error?.code === conversionIncomplete
    ? Object.fromEntries((mutation.error.fields || []).map(item => [item.field, item.message])) : {}
  const failed = [link.error, mutation.error].find(error => error?.status === 409 && error.code !== conversionIncomplete)
  // The server's words name the lead; here the client is picked for the project.
  const clientMessage = (noClient || (!selectionChanged && missing.clientId)) ? 'Choose a client for this project.' : undefined
  const blocked = !eligible || Boolean(failed) || !workspace.writesAllowed

  async function submit(values) {
    if (!link.uncertain && !mutation.uncertain && blocked) return
    let revision = record.revision
    if (link.uncertain || (selectionChanged && !mutation.uncertain)) {
      if (!selection.clientId) { setNoClient(true); return }
      const linked = await link.run('patch', path, {
        expectedRevision: record.revision, clientId: selection.clientId,
        ...(selection.contactId && workspace.can('contacts.view') ? { contactId: selection.contactId } : {}),
      })
      if (!linked) return
      revision = linked.data.revision
      setRecord(current => ({ ...current, revision, clientId: selection.clientId, contactId: selection.contactId || null }))
    }
    const result = await mutation.run('post', `${path}/convert`, { expectedRevision: revision, name: values.name, ...assignments })
    if (result) saved(result.data)
  }

  // Open the project team section when the server asks for a project owner.
  const ownerMissing = Boolean(missing.ownerId)
  if (mutation.error !== seenError) {
    setSeenError(mutation.error)
    if (ownerMissing) setTeamOpen(true)
  }
  // Anything not shown by its field (or a list the server left empty) goes in one notice.
  const otherMissing = Object.entries(missing).filter(([field]) => !['clientId', 'ownerId'].includes(field)).map(([, message]) => message)
  if (mutation.error?.code === conversionIncomplete && !Object.keys(missing).length) otherMissing.push(mutation.error.message || 'Complete the missing project details and try again.')

  return (
    <Dialog title="Create project" size="md" className="lead-small-dialog" close={close} locked={locked}
      hasUnsavedChanges={form.formState.isDirty || selectionChanged || Object.keys(assignments).length > 0 || link.uncertain || mutation.uncertain}
      description="The project gets this lead’s client, contact, requirement and in-hands date. This can’t be undone.">
      <AppFormProvider form={form} onSubmit={submit} animated={false} className="lead-form">
        <FormTextField name="name" label="Project name" required maxLength={160} disabled={locked}
          hint="Filled in from the company name. Change it to something the team will recognize." />
        <div className="lead-conversion-client">
          <LeadClientPicker {...selection} compact allowClear={false} disabled={locked || !eligible} clientError={clientMessage}
            prefill={() => acceptedLead(record)} createdNote="It is linked to the lead when the project is created."
            onChange={(clientId, contactId) => {
              setSelection({ clientId, contactId })
              setNoClient(false)
            }} />
        </div>
        {!eligible && <p className="notice">Only a new lead can become a project.</p>}
        {otherMissing.length > 0 && <p className="notice lead-form-warning" role="alert">{otherMissing.join(' ')}</p>}
        {workspace.can('projects.edit') && <details className="lead-optional-fields" open={teamOpen}
          onToggle={event => setTeamOpen(event.currentTarget.open)}>
          <summary>Project team (optional)<ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="lead-assignment-grid">
            <p className="muted">You own the project unless you pick someone else.</p>
            <ErrorNotice error={options.error} retry={options.reload} />
            {Object.keys(assignmentLabels).map(key => (
              <Field key={key} label={assignmentLabels[key]} required={key === 'ownerId' && ownerMissing}
                error={key === 'ownerId' && !assignments.ownerId ? missing.ownerId : undefined}
                value={assignments[key] || ''} disabled={locked || options.loading || Boolean(options.error)}
                onChange={event => setAssignments(current => {
                  const next = { ...current }
                  if (event.target.value) next[key] = event.target.value
                  else delete next[key]
                  return next
                })}>
                <option value="">{key !== 'ownerId' ? 'Not assigned' : ownerMissing ? 'Choose an owner' : 'Assign to me'}</option>
                {(options.data?.items || []).map(item => <option key={item.actorId} value={item.actorId}>{memberLabel(item)}</option>)}
              </Field>
            ))}
            {options.data?.clientRepSuggestion && <p className="muted">Suggested client representative: {memberLabel(options.data.clientRepSuggestion, 'Client account manager')}. Pick them above to assign.</p>}
          </div>
        </details>}
        {ownerMissing && !workspace.can('projects.edit') && <p className="notice" role="alert">{missing.ownerId} Ask someone who can assign project teams to create this project.</p>}
        <LeadConflictReview error={failed} path={path} draft={{ name: form.getValues('name'), ...selection }}
          onReview={current => {
            if (current.stage === 'converted') { saved({ alreadyConverted: true }); return }
            setRecord(current)
            if (!selectionChanged) setSelection({ clientId: current.clientId || '', contactId: current.contactId || '' })
            link.reset()
            mutation.reset()
          }} />
        <ErrorNotice error={link.error && !failed ? link.error : null} />
        {link.uncertain && <p className="notice">The client choice may not have saved. Retry the same request to recover it safely.</p>}
        {/* The conflict review and the messages by the fields explain these, so the footer doesn't repeat them. */}
        <SaveFooter mutation={failed || mutation.error?.code === conversionIncomplete ? { ...mutation, error: null } : mutation} close={close} label="Create project" clearable={false} arrow={false}
          disabled={!link.uncertain && !mutation.uncertain && blocked} />
      </AppFormProvider>
    </Dialog>
  )
}

// The server sends the converted project's reference with the lead. It is "unavailable"
// when this member can't see projects, or the project is gone.
export function LinkedLeadProject({ lead, reference }) {
  const workspace = useWorkspace()
  const project = lead.convertedProject
  const resolved = reference || (project?.availability === 'available' ? project.reference : '')
  return (
    <div className="lead-linked-project">
      <p><strong>Converted to project{resolved ? ` · ${resolved}` : ''}</strong></p>
      {resolved && workspace.can('projects.view')
        ? <TextLink to={`/app/projects/${resolved}`} className="lead-project-link">Open project<ArrowRight size={15} aria-hidden="true" /></TextLink>
        : <p className="muted">{workspace.can('projects.view')
          ? 'The project can’t be found. It may have been removed.'
          : 'Ask someone with access to projects to open it.'}</p>}
    </div>
  )
}
