import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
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
import { Action, Dialog, ErrorNotice, Field, Loading, SaveFooter } from '../workspace/Elements'
import { LeadConflictReview } from './LeadConflictReview'
import { TextLink } from '../common/TextLink'

export function LeadConversion({ path, lead, close, saved }) {
  const workspace = useWorkspace()
  const [record, setRecord] = useState(lead)
  const [assignments, setAssignments] = useState({})
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const form = useAppForm(leadConversionSchema, { defaultValues: { name: acceptedLead(lead).companyName } })
  const options = useResource(workspace.can('projects.edit')
    ? queryPath(`${workspace.base}/assignment-options`, { purpose: 'project', clientId: record.clientId, limit: 50 }) : null)
  const eligible = record.stage === 'qualified' && Boolean(record.clientId)

  async function submit(values) {
    if (!mutation.uncertain && (!eligible || mutation.error?.status === 409 || !workspace.writesAllowed)) return
    const result = await mutation.run('post', `${path}/convert`, { expectedRevision: record.revision, name: values.name, ...assignments })
    if (result) saved(result.data)
  }

  return (
    <Dialog title="Convert lead to project" size="md" close={close} locked={locked} hasUnsavedChanges={form.formState.isDirty || Object.keys(assignments).length > 0 || mutation.uncertain}
      description="Creates a project from this lead with its client, contact, requirement and in-hands date. This can’t be undone.">
      <AppFormProvider form={form} onSubmit={submit} animated={false} className="lead-form">
        <FormTextField name="name" label="Project name" required maxLength={160} disabled={locked}
          hint="Filled in from the company name. Change it to something the team will recognize." />
        {!eligible && <p className="notice">This lead must be qualified and have a client before it can become a project.</p>}
        {workspace.can('projects.edit') && <details className="lead-optional-fields lead-assignment-grid">
          <summary>Project team (optional)</summary>
          <p className="muted">You own the project unless you pick someone else.</p>
          <ErrorNotice error={options.error} retry={options.reload} />
          {['ownerId', 'clientRepId', 'orderRepId', 'productionRepId'].map(key => (
            <Field key={key} label={({ ownerId: 'Project owner', clientRepId: 'Client representative', orderRepId: 'Order representative', productionRepId: 'Production representative' })[key]}
              value={assignments[key] || ''} disabled={locked || options.loading || Boolean(options.error)}
              onChange={event => setAssignments(current => {
                const next = { ...current }
                if (event.target.value) next[key] = event.target.value
                else delete next[key]
                return next
              })}>
              <option value="">{key === 'ownerId' ? 'Assign to me' : 'Not assigned'}</option>
              {(options.data?.items || []).map(item => <option key={item.actorId} value={item.actorId}>{memberLabel(item)}</option>)}
            </Field>
          ))}
          {options.data?.clientRepSuggestion && <p className="muted">Suggested client representative: {memberLabel(options.data.clientRepSuggestion, 'Client account manager')}. Pick them above to assign.</p>}
        </details>}
        <LeadConflictReview error={mutation.error} path={path} draft={{ name: form.getValues('name') }}
          onReview={current => {
            if (current.stage === 'converted') { saved({ alreadyConverted: true }); return }
            setRecord(current)
            mutation.reset()
          }} />
        <SaveFooter mutation={mutation} close={close} label="Convert to project"
          disabled={!mutation.uncertain && (!eligible || mutation.error?.status === 409 || !workspace.writesAllowed)}
          onClear={() => setAssignments({})} />
      </AppFormProvider>
    </Dialog>
  )
}

export function LinkedLeadProject({ lead, reference }) {
  const workspace = useWorkspace()
  const [pages, setPages] = useState([])
  // The lead stores the project's id, but project pages open by reference (PRJ-…). Without
  // the reference from this session, look the project up in the client's project list.
  const directory = useResource(!reference && workspace.can('projects.view')
    ? queryPath(`${workspace.base}/projects`, { clientId: lead.clientId, limit: 50, before: pages.length ? JSON.stringify(pages.at(-1)) : undefined }) : null)
  const project = directory.data?.items?.find(item => item._id === lead.projectId)
  const resolved = reference || project?.reference
  return (
    <div className="lead-linked-project">
      <p><strong>Converted to project{resolved ? ` · ${resolved}` : ''}</strong></p>
      {workspace.can('projects.view') && <>
        <ErrorNotice error={directory.error} retry={directory.reload} />
        {directory.loading && <Loading variant="inline" label="Finding the project…" />}
        {resolved ? <TextLink to={`/app/projects/${resolved}`} className="lead-project-link">Open project<ArrowRight size={15} aria-hidden="true" /></TextLink>
          : directory.data?.next ? <Action variant="secondary" onClick={() => setPages(current => [...current, directory.data.next])}>Find in older projects</Action>
            : directory.data && <p className="muted">The project can’t be found. It may have been removed.</p>}
      </>}
    </div>
  )
}
