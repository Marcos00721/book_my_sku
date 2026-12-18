import { memberLabel } from '../../utils/format'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Users } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { projectFormSchema } from '../../schemas/projectFormSchema'
import { projectAssignments } from '../../services/projects'
import { assignmentOptionsPath, createProjectRequest, updateProjectRequest } from '../../api/projects'
import { AppFormProvider } from '../forms/AppFormProvider'
import { useAppForm } from '../forms/useAppForm'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { ReferenceSelect } from '../workspace/RecordTools'
import { Dialog, ErrorNotice, Field, SaveFooter } from '../workspace/Elements'
import { ProjectClient } from './ProjectReferences'
import '../../styles/projects.css'

/**
 * Start a new project, or edit one when `project` is passed.
 * Only the client and the name are needed; everything else is optional and clearly marked.
 * `saved(receipt)` runs after a successful save.
 */
export function ProjectForm({ project, clientId: presetClientId = '', close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const clientPanel = useRef(null)
  const isEdit = Boolean(project)
  // Started from a client's page: that client is fixed, like when editing.
  const clientFixed = isEdit || Boolean(presetClientId)

  const initialAssignments = isEdit ? savedAssignments(project) : {}
  const [contactId, setContactId] = useState(project?.contactId || '')
  const [assignments, setAssignments] = useState(initialAssignments)
  // The team section starts open when editing so saved members are visible.
  const [showAssignments, setShowAssignments] = useState(isEdit)

  const form = useAppForm(projectFormSchema, {
    defaultValues: {
      name: project?.name || '',
      brief: project?.brief || '',
      requestedInHandsDate: project?.requestedInHandsDate || '',
      clientId: project?.clientId || presetClientId,
    },
  })
  const clientId = form.watch('clientId')
  const canAssign = workspace.can('projects.edit')
  const options = useResource(showAssignments && canAssign ? assignmentOptionsPath(workspace.base, clientId) : null)
  const allowed = isEdit
    ? workspace.canWrite('projects.edit')
    : workspace.canWrite('projects.add') && workspace.can('clients.view')
  const locked = mutation.pending || mutation.uncertain

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('name'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  // Show server field errors next to the matching input.
  useEffect(() => {
    for (const field of mutation.error?.fields || []) {
      if (Object.hasOwn(projectFormSchema.shape, field.field)) {
        form.setError(field.field, { type: 'server', message: field.message })
      }
    }
  }, [form, mutation.error])

  function changeAssignment(key, value) {
    setAssignments(current => ({ ...current, [key]: value }))
  }

  async function submit(values) {
    if (!allowed) return
    const payload = isEdit
      ? buildEditPayload(project, values, contactId, assignments, canAssign)
      : buildCreatePayload(values, contactId, assignments, canAssign)
    // Nothing changed (only the revision is in the payload): just close.
    if (isEdit && Object.keys(payload).length === 1) {
      close()
      return
    }
    const request = isEdit
      ? updateProjectRequest(workspace.base, project.reference, payload)
      : createProjectRequest(workspace.base, payload)
    const result = await mutation.run(...request)
    if (result) saved(result.data)
  }

  const assignmentsChanged = JSON.stringify(assignments) !== JSON.stringify(initialAssignments)
  const contactChanged = contactId !== (project?.contactId || '')

  return <Dialog
    title={isEdit ? 'Edit project' : 'Let’s start with your project'}
    description={isEdit ? `${project.reference} · Update the details and save.` : 'Pick the client and give the project a name. Everything else is optional, and you can change it later.'}
    size="lg" className="project-create-dialog" close={close} locked={locked}
    hasUnsavedChanges={form.formState.isDirty || contactChanged || assignmentsChanged || mutation.uncertain}>
    <AppFormProvider form={form} animated={false} onSubmit={submit} className="project-create-form"
      onInvalid={errors => {
        // Bring the client picker into view when it is the field that is missing.
        if (errors.clientId && !errors.name) {
          const input = clientPanel.current?.querySelector('button[aria-haspopup="listbox"]')
          input?.scrollIntoView({ block: 'center' })
          input?.focus({ preventScroll: true })
        }
      }}>
      <div className="project-create-body">
        <section ref={clientPanel} className="project-create-section" aria-labelledby="project-form-who">
          <h3 id="project-form-who"><span className="project-form-number" aria-hidden="true">1</span>Who is it for?</h3>
          {clientFixed
            ? <div className="project-locked-client"><span className="muted">Client</span><ProjectClient clientId={clientId} /></div>
            : <ReferenceSelect path={`${workspace.base}/clients`} label="Client" required compact value={clientId}
                query={{ state: 'active' }} disabled={locked} error={form.formState.errors.clientId?.message}
                labelFor={item => [item.name, item.clientCode].filter(Boolean).join(' · ')}
                onChange={value => {
                  form.setValue('clientId', value, { shouldDirty: true, shouldValidate: true })
                  setContactId('')
                }} />}
          {isEdit && <p className="project-help">The client can’t be changed after a project is created.</p>}
          {clientId && workspace.can('contacts.view') && <ReferenceSelect key={clientId} path={`${workspace.base}/clients/${clientId}/contacts`}
            label="Contact person" value={contactId} onChange={setContactId} query={{ state: 'active' }} disabled={locked} compact
            emptyLabel="No contact person" />}
          {clientId && workspace.can('contacts.view') && <p className="project-help">Optional · The person at the client you deal with.</p>}
          {!clientId && !isEdit && workspace.can('contacts.view') && <p className="project-help">Choose a client first. You can then pick a contact person (optional).</p>}
        </section>

        <section className="project-create-section" aria-labelledby="project-form-what">
          <h3 id="project-form-what"><span className="project-form-number" aria-hidden="true">2</span>What is the project?</h3>
          <FormTextField name="name" label="Project name" required maxLength={160} disabled={locked} placeholder="e.g. Annual conference merchandise" />
          <FormTextEditor name="brief" label="Short description" rows={4} compactToolbar disabled={locked}
            placeholder="What is your client planning? e.g. Welcome kits for 200 new staff." hint="Optional." />
        </section>

        <section className="project-create-section" aria-labelledby="project-form-when">
          <h3 id="project-form-when"><span className="project-form-number" aria-hidden="true">3</span>When is it needed?</h3>
          <FormTextField name="requestedInHandsDate" label="Delivery date" type="date" disabled={locked}
            hint="Optional · The date your client needs everything in hand." />
        </section>

        {canAssign && <details className="project-assignments" open={isEdit || undefined}
          onToggle={event => setShowAssignments(event.currentTarget.open)}>
          <summary><Users size={17} aria-hidden="true" /><span>Assign team members <small>Optional</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="project-assignment-body">
            {!isEdit && <p className="muted">You own this project unless you choose someone else. Add other people whenever you’re ready.</p>}
            <ErrorNotice error={options.error} retry={options.reload} />
            <div className="project-assignment-grid">
              {Object.entries(projectAssignments).map(([key, label]) => <Field key={key} label={label}
                value={assignments[key] || ''} disabled={locked || options.loading || Boolean(options.error)}
                onChange={event => changeAssignment(key, event.target.value)}>
                {assignmentChoices(key, isEdit, project?.[key], options.data?.items)}
              </Field>)}
            </div>
            {options.data?.clientRepSuggestion && <p className="muted">
              Suggested client representative: {options.data.clientRepSuggestion.label || 'Client account manager'}.
            </p>}
          </div>
        </details>}
      </div>
      <footer className="project-create-footer">
        <SaveFooter mutation={mutation} close={close} label={isEdit ? 'Save changes' : 'Create project'} disabled={!allowed}
          onClear={() => { setContactId(project?.contactId || ''); setAssignments(initialAssignments) }} />
      </footer>
    </AppFormProvider>
  </Dialog>
}

// <option> list for one team dropdown. Keeps a saved member visible even if they
// are no longer in the assignable list. This is a plain function (not a component)
// because the shared select reads its <option> children directly.
function assignmentChoices(fieldKey, isEdit, savedId, items = []) {
  const savedMissing = savedId && !items.some(item => item.actorId === savedId)
  const emptyLabel = fieldKey === 'ownerId' ? (isEdit ? 'Keep current owner' : 'Assign to me') : 'Not assigned'
  return [
    <option key="" value="">{emptyLabel}</option>,
    savedMissing && <option key={savedId} value={savedId}>Current member</option>,
    ...items.map(item => <option key={item.actorId} value={item.actorId}>{memberLabel(item)}</option>),
  ]
}

function savedAssignments(project) {
  const result = {}
  for (const key of Object.keys(projectAssignments)) {
    if (project[key]) result[key] = project[key]
  }
  return result
}

function buildCreatePayload(values, contactId, assignments, canAssign) {
  const payload = { clientId: values.clientId, name: values.name }
  if (values.brief) payload.brief = values.brief
  if (values.requestedInHandsDate) payload.requestedInHandsDate = values.requestedInHandsDate
  if (contactId) payload.contactId = contactId
  if (canAssign) {
    for (const [key, value] of Object.entries(assignments)) {
      if (value) payload[key] = value
    }
  }
  return payload
}

// Send only what changed. An emptied optional field is sent as null to clear it.
function buildEditPayload(project, values, contactId, assignments, canAssign) {
  const payload = { expectedRevision: project.revision }
  if (values.name !== project.name) payload.name = values.name
  if (values.brief !== (project.brief || '')) payload.brief = values.brief || null
  if (values.requestedInHandsDate !== (project.requestedInHandsDate || '')) {
    payload.requestedInHandsDate = values.requestedInHandsDate || null
  }
  if (contactId !== (project.contactId || '')) payload.contactId = contactId || null
  if (canAssign) {
    for (const key of Object.keys(projectAssignments)) {
      const next = assignments[key] || ''
      if (next === (project[key] || '')) continue
      // The owner can be changed but never removed.
      if (key === 'ownerId' && !next) continue
      payload[key] = next || null
    }
  }
  return payload
}
