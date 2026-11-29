import { useEffect, useRef, useState } from 'react'
import { Building2, CalendarDays, ChevronDown, FolderKanban, Users } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'
import { projectFormSchema } from '../../schemas/projectFormSchema'
import { projectAssignments } from '../../services/projects'
import { AppFormProvider } from '../forms/AppFormProvider'
import { useAppForm } from '../forms/useAppForm'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { ReferenceSelect } from '../workspace/RecordTools'
import { Dialog, ErrorNotice, Field, SaveFooter } from '../workspace/Elements'
import '../../styles/projects.css'

export function ProjectForm({ path, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const clientPanel = useRef(null)
  const [contactId, setContactId] = useState('')
  const [assignments, setAssignments] = useState({})
  const locked = mutation.pending || mutation.uncertain
  const form = useAppForm(projectFormSchema, {
    defaultValues: { name: '', brief: '', requestedInHandsDate: '', clientId: '' },
  })
  const clientId = form.watch('clientId')
  const [showAssignments, setShowAssignments] = useState(false)
  const options = useResource(showAssignments && workspace.can('projects.edit')
    ? queryPath(`${workspace.base}/assignment-options`, { purpose: 'project', clientId, limit: 50 }) : null)
  const allowed = workspace.canWrite('projects.add') && workspace.can('clients.view')

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('name'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    for (const field of mutation.error?.fields || []) {
      if (Object.hasOwn(projectFormSchema.shape, field.field)) {
        form.setError(field.field, { type: 'server', message: field.message })
      }
    }
  }, [form, mutation.error])

  async function submit(values) {
    if (!allowed) return
    const payload = { clientId: values.clientId, name: values.name }
    if (values.brief) payload.brief = values.brief
    if (values.requestedInHandsDate) payload.requestedInHandsDate = values.requestedInHandsDate
    if (contactId) payload.contactId = contactId
    if (workspace.can('projects.edit')) Object.assign(payload, assignments)
    const result = await mutation.run('post', path, payload)
    if (result) saved(result.data)
  }

  return <Dialog title="Add project" description="Start with a client and a name. Add the details as your plan takes shape."
    size="xl" className="project-create-dialog" close={close} locked={locked}
    hasUnsavedChanges={form.formState.isDirty || Boolean(contactId) || Object.keys(assignments).length > 0 || mutation.uncertain}>
    <AppFormProvider form={form} animated={false} onSubmit={submit} className="project-create-form"
      onInvalid={errors => {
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
            placeholder="What are you planning for this client?" hint="Optional · Up to 2,000 characters including formatting." />
          {workspace.can('projects.edit') && <details className="project-assignments" onToggle={event => setShowAssignments(event.currentTarget.open)}>
            <summary><Users size={17} aria-hidden="true" /><span>Team assignments <small>Optional</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="project-assignment-body">
              <p className="muted">You own this project by default. Assign representatives when you’re ready.</p>
              <ErrorNotice error={options.error} retry={options.reload} />
              <div className="project-assignment-grid">{Object.entries(projectAssignments).map(([key, label]) => <Field key={key} label={label}
                value={assignments[key] || ''} disabled={locked || options.loading || Boolean(options.error)}
                onChange={event => setAssignments(current => {
                  const next = { ...current }
                  if (event.target.value) next[key] = event.target.value
                  else delete next[key]
                  return next
                })}>
                <option value="">{key === 'ownerId' ? 'Assign to me' : 'Not assigned'}</option>
                {(options.data?.items || []).map(item => <option key={item.actorId} value={item.actorId}>{item.label}</option>)}
              </Field>)}</div>
              {options.data?.clientRepSuggestion && <p className="muted">Suggested client representative: {options.data.clientRepSuggestion.label || 'Client account manager'}. Select the member above to assign.</p>}
            </div>
          </details>}
        </section>
        <aside ref={clientPanel} className="project-create-sidebar" aria-label="Client and delivery">
          <div className="project-section-heading"><Building2 size={18} aria-hidden="true" /><h3>Client & contact</h3></div>
          <ReferenceSelect path={`${workspace.base}/clients`} label="Client" required compact value={clientId}
            query={{ state: 'active' }} disabled={locked} error={form.formState.errors.clientId?.message}
            labelFor={item => [item.name, item.clientCode].filter(Boolean).join(' · ')}
            onChange={value => {
              form.setValue('clientId', value, { shouldDirty: true, shouldValidate: true })
              setContactId('')
            }} />
          <p className="project-help">The client stays linked to this project after creation.</p>
          {clientId && workspace.can('contacts.view') && <ReferenceSelect key={clientId} path={`${workspace.base}/clients/${clientId}/contacts`}
            label="Client contact" value={contactId} onChange={setContactId} query={{ state: 'active' }} disabled={locked} compact />}
          <div className="project-section-heading project-delivery-heading"><CalendarDays size={18} aria-hidden="true" /><h3>Delivery request</h3></div>
          <FormTextField name="requestedInHandsDate" label="Requested in-hands date" type="date" disabled={locked}
            hint="Optional · The date your client would like to receive the goods." />
        </aside>
      </div>
      <footer className="project-create-footer">
        <SaveFooter mutation={mutation} close={close} label="Add project" disabled={!allowed}
          onClear={() => { setContactId(''); setAssignments({}) }} />
      </footer>
    </AppFormProvider>
  </Dialog>
}
