import { memberLabel } from '../../utils/format'
import { useEffect, useRef, useState } from 'react'
import { Building2, CalendarDays, ChevronDown, FolderKanban, Users } from 'lucide-react'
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
 * Add a new project, or edit one when `project` is passed.
 * `saved(receipt)` runs after a successful save.
 */
export function ProjectForm({ project, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const clientPanel = useRef(null)
  const isEdit = Boolean(project)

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
      clientId: project?.clientId || '',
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
    title={isEdit ? 'Edit project' : 'Add project'}
    description={isEdit ? `${project.reference} · Update the details and save.` : 'Start with a client and a name. You can add details later.'}
    size="xl" className="project-create-dialog" close={close} locked={locked}
    hasUnsavedChanges={form.formState.isDirty || contactChanged || assignmentsChanged || mutation.uncertain}>
    <AppFormProvider form={form} animated={false} onSubmit={submit} className="project-create-form"
      onInvalid={errors => {
        // The client picker is in the side panel; bring it into view when it is missing.
        if (errors.clientId && !errors.name) {
          const input = clientPanel.current?.querySelector('button[aria-haspopup="listbox"]')
          input?.scrollIntoView({ block: 'center' })
          input?.focus({ preventScroll: true })
        }
      }}>
      <div className="project-create-body">
        <section className="project-create-main" aria-label="Project details">
          <div className="project-section-heading"><FolderKanban size={18} aria-hidden="true" /><h3>Project details</h3></div>
          <FormTextField name="name" label="Project name" required maxLength={160} disabled={locked} placeholder="e.g. Annual conference merchandise" />
          <FormTextEditor name="brief" label="Project brief" maxLength={2000} rows={6} compactToolbar disabled={locked}
            placeholder="What are you planning for this client?" hint="Optional · Up to 2,000 characters." />

          {canAssign && <details className="project-assignments" open={isEdit || undefined}
            onToggle={event => setShowAssignments(event.currentTarget.open)}>
            <summary><Users size={17} aria-hidden="true" /><span>Team assignments <small>Optional</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="project-assignment-body">
              {!isEdit && <p className="muted">You own this project by default. Assign people whenever you’re ready.</p>}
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
        </section>

        <aside ref={clientPanel} className="project-create-sidebar" aria-label="Client and delivery">
          <div className="project-section-heading"><Building2 size={18} aria-hidden="true" /><h3>Client & contact</h3></div>
          {isEdit
            ? <div className="project-locked-client"><span className="muted">Client</span><ProjectClient clientId={project.clientId} /></div>
            : <ReferenceSelect path={`${workspace.base}/clients`} label="Client" required compact value={clientId}
                query={{ state: 'active' }} disabled={locked} error={form.formState.errors.clientId?.message}
                labelFor={item => [item.name, item.clientCode].filter(Boolean).join(' · ')}
                onChange={value => {
                  form.setValue('clientId', value, { shouldDirty: true, shouldValidate: true })
                  setContactId('')
                }} />}
          <p className="project-help">{isEdit ? 'The client can’t be changed after a project is created.' : 'The client stays linked to this project.'}</p>
          {clientId && workspace.can('contacts.view') && <ReferenceSelect key={clientId} path={`${workspace.base}/clients/${clientId}/contacts`}
            label="Client contact" value={contactId} onChange={setContactId} query={{ state: 'active' }} disabled={locked} compact
            emptyLabel="No contact" />}

          <div className="project-section-heading project-delivery-heading"><CalendarDays size={18} aria-hidden="true" /><h3>Delivery</h3></div>
          <FormTextField name="requestedInHandsDate" label="Requested in-hands date" type="date" disabled={locked}
            hint="Optional · When the client wants the goods." />
        </aside>
      </div>
      <footer className="project-create-footer">
        <SaveFooter mutation={mutation} close={close} label={isEdit ? 'Save changes' : 'Add project'} disabled={!allowed}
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
