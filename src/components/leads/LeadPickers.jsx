import { useState } from 'react'
import { createPortal } from 'react-dom'
import { z } from 'zod'
import { RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { memberLabel } from '../../utils/format'
import { ReferenceSelect } from '../workspace/RecordTools'
import { Action, Dialog, ErrorNotice, Field, SaveFooter } from '../workspace/Elements'
import { ContactEditor } from '../clients/ContactEditor'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { plainTextField } from '../../schemas/leadFormSchema'

const clientSchema = z.object({ name: plainTextField(160, 'Enter the client name.') })

function CreateLeadClient({ path, name = '', close, saved }) {
  const mutation = useMutation()
  const form = useAppForm(clientSchema, { defaultValues: { name } })
  return <Dialog title="Create client" close={close} locked={mutation.pending || mutation.uncertain} size="md"
    description="Create a client and link it to this lead. The client stays saved even if the lead needs another try.">
    <AppFormProvider form={form} animated={false} className="lead-form" onSubmit={async values => {
      const result = await mutation.run('post', path, values)
      if (result) saved(result.data)
    }}>
      <FormTextField name="name" label="Client name" required maxLength={160} disabled={mutation.pending || mutation.uncertain}
        hint={name ? 'Filled in from the lead’s company name. Change it if the client is known by another name.' : undefined} />
      <SaveFooter mutation={mutation} close={close} label="Create and select client" />
    </AppFormProvider>
  </Dialog>
}

/** Pass `resource` (from useLeadOwnerOptions) to reuse a list the page already loaded. */
export function LeadOwnerPicker({ value, onChange, disabled, purpose = 'inquiry', label = 'Lead owner', clientId, optional = false, emptyLabel, compact = false, filter = false, resource: shared }) {
  const workspace = useWorkspace()
  const own = useResource(shared ? null : queryPath(`${workspace.base}/assignment-options`, {
    purpose, limit: 50, ...(purpose === 'project' && clientId ? { clientId } : {}),
  }))
  const resource = shared || own
  const items = resource.data?.items || []
  return (
    <div className={filter ? 'lead-owner-picker--filter' : compact ? 'lead-owner-picker--compact' : undefined}>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <Field label={label} value={value || ''} disabled={disabled || resource.loading || Boolean(resource.error)}
        hint={compact || filter ? undefined : 'Only eligible workspace members are available.'}
        onChange={event => onChange(event.target.value)}>
        <option value="">{emptyLabel || (optional ? 'Assign to me' : 'Keep current owner')}</option>
        {value && !items.some(item => item.actorId === value) && <option value={value}>{filter ? 'Selected owner' : 'Current owner'}</option>}
        {items.map(item => <option key={item.actorId} value={item.actorId}>{memberLabel(item)}</option>)}
      </Field>
      {!filter && <Action variant={compact ? 'icon-button' : 'text-button'} disabled={disabled || resource.loading} onClick={resource.reload}
        aria-label={compact ? 'Refresh eligible members' : undefined} title={compact ? 'Refresh eligible members' : undefined}>
        {compact ? <RefreshCw size={16} aria-hidden="true" /> : 'Refresh eligible members'}
      </Action>}
    </div>
  )
}

/**
 * Client and client contact for a lead. `prefill` (an object, or a function read when
 * needed) fills in a new client's name and a new contact's name and email from the lead.
 */
export function LeadClientPicker({ clientId, contactId, onChange, disabled, clientDisabled = false, allowClear = true, compact = false, prefill }) {
  const workspace = useWorkspace()
  const [creating, setCreating] = useState(null)
  const [created, setCreated] = useState(null)
  const [choicesVersion, setChoicesVersion] = useState(0)
  if (!workspace.can('clients.view')) return <p className="muted">Client access is required to select a client.</p>
  const details = () => (typeof prefill === 'function' ? prefill() : prefill) || {}
  const createClient = workspace.canWrite('clients.add') && <Action variant="text-button" disabled={disabled || clientDisabled} onClick={() => setCreating({ kind: 'client', ...details() })}>Create a new client</Action>
  const refreshChoices = <Action variant={compact ? 'icon-button' : 'text-button'} disabled={disabled} onClick={() => setChoicesVersion(value => value + 1)}
    aria-label={compact ? 'Refresh client choices' : undefined} title={compact ? 'Refresh client choices' : undefined}>
    {compact ? <RefreshCw size={16} aria-hidden="true" /> : 'Refresh client choices'}
  </Action>
  return (
    <div className={`lead-form-fields${compact ? ' lead-client-picker--compact' : ''}`}>
      <ReferenceSelect key={`clients:${choicesVersion}`} path={`${workspace.base}/clients`} label="Client" value={clientId}
        query={{ state: 'active' }} required={!allowClear} disabled={disabled || clientDisabled} compact={compact}
        labelFor={item => [item.name, item.clientCode].filter(Boolean).join(' · ')}
        onChange={value => onChange(value, '')} />
      {compact ? <div className="lead-picker-actions">{createClient}{refreshChoices}</div> : createClient}
      {clientId && workspace.can('contacts.view') && (
        <ReferenceSelect key={`${clientId}:${choicesVersion}`} path={`${workspace.base}/clients/${clientId}/contacts`}
          label="Client contact" value={contactId} query={{ state: 'active' }}
          disabled={disabled} labelFor={item => item.name} compact={compact}
          onChange={value => onChange(clientId, value)} />
      )}
      {clientId && workspace.can('contacts.add') && workspace.can('contacts.view') && workspace.writesAllowed && <Action variant="text-button" disabled={disabled} onClick={() => setCreating({ kind: 'contact', ...details() })}>Create a new contact</Action>}
      {created && created.id === (created.kind === 'client' ? clientId : contactId) && <p className="notice" role="status">{created.name} was created and selected. Save to link it to the lead.</p>}
      {!compact && refreshChoices}
      {creating && createPortal(creating.kind === 'client'
        ? <CreateLeadClient path={`${workspace.base}/clients`} name={creating.companyName || ''} close={() => setCreating(null)} saved={client => {
          onChange(client._id, '')
          setCreated({ id: client._id, name: client.name, kind: 'client' })
          setCreating(null)
        }} />
        : <ContactEditor path={`${workspace.base}/clients/${clientId}/contacts`}
          contact={{ name: creating.contactName || '', email: creating.email || '' }}
          close={() => setCreating(null)} saved={contact => {
            onChange(clientId, contact._id)
            setCreated({ id: contact._id, name: contact.name, kind: 'contact' })
            setCreating(null)
          }} />, document.body)}
    </div>
  )
}
