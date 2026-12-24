import { useEffect, useRef, useState } from 'react'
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
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cleanPlainText } from '../../utils/plainText'
import { TextLink } from '../common/TextLink'
import { canManageLeadSources, canSeeLeadSources, useLeadSourceOptions } from './useLeadSourceOptions'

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

/**
 * Team members who can own a lead. Most teams fit in one list of 50; for bigger teams a
 * search box and "More members" appear. `selectedLabel` names a value outside the list.
 * `onChange` gets the member id and, when known, their name.
 */
export function LeadOwnerPicker({ value, onChange, disabled, label = 'Lead owner', optional = false, emptyLabel, compact = false, filter = false, selectedLabel }) {
  const workspace = useWorkspace()
  const [search, setSearch] = useState('')
  const [pages, setPages] = useState([])
  const query = useDebouncedValue(cleanPlainText(search).trim().slice(0, 80), 300)
  // Each page cursor belongs to one search, so a new search starts from the first page.
  const resource = useResource(queryPath(`${workspace.base}/assignment-options`, {
    purpose: 'inquiry', limit: 50, search: query, before: pages.length ? JSON.stringify(pages.at(-1)) : undefined,
  }))
  const items = resource.data?.items || []
  const next = resource.data?.next
  const large = Boolean(search || query || pages.length || next)
  const noMatch = Boolean(query) && resource.data && !items.length
  return (
    <div className={filter ? 'lead-owner-picker--filter' : compact ? 'lead-owner-picker--compact' : undefined}>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {large && (
        <Field type="search" className="lead-owner-search" label={filter ? 'Find an owner' : 'Find a team member'} placeholder="Type a name…"
          maxLength={80} value={search} disabled={disabled}
          onChange={event => {
            setSearch(event.target.value)
            setPages([])
          }} />
      )}
      <Field label={label} value={value || ''} disabled={disabled || resource.loading || Boolean(resource.error)}
        hint={noMatch ? `No team member matches “${query}”.` : compact || filter ? undefined : 'Only eligible workspace members are available.'}
        onChange={event => {
          const member = items.find(item => item.actorId === event.target.value)
          onChange(event.target.value, member ? memberLabel(member) : undefined)
        }}>
        {/* emptyLabel={false}: the value is always a member, so there is no empty choice. */}
        {emptyLabel !== false && <option value="">{emptyLabel || (optional ? 'Assign to me' : 'Keep current owner')}</option>}
        {value && !items.some(item => item.actorId === value) && <option value={value}>{selectedLabel || (filter ? 'Selected owner' : 'Current owner')}</option>}
        {items.map(item => <option key={item.actorId} value={item.actorId}>{memberLabel(item)}</option>)}
      </Field>
      {(next || pages.length > 0) && (
        <div className="lead-picker-actions">
          {pages.length > 0 && <Action variant="text-button" disabled={disabled || resource.loading} onClick={() => setPages(current => current.slice(0, -1))}>Previous members</Action>}
          {next && <Action variant="text-button" disabled={disabled || resource.loading} onClick={() => setPages(current => [...current, next])}>More members</Action>}
        </div>
      )}
      {!filter && !compact && <Action variant="text-button" disabled={disabled || resource.loading} onClick={resource.reload}>
        Refresh eligible members
      </Action>}
    </div>
  )
}

/**
 * Where the lead came from (Trade show, Referral…), from the workspace's lead sources.
 * `currentLabel` names a saved source that is no longer active. `onChange` gets the id and,
 * when known, the source's name.
 */
export function LeadSourcePicker({ value, onChange, disabled, currentLabel, emptyLabel = 'Not set', label = 'Lead source', filter = false }) {
  const workspace = useWorkspace()
  const sources = useLeadSourceOptions()
  // After "Manage lead sources" (a new tab), the list reloads when this window is back in front.
  const [managing, setManaging] = useState(false)
  const reload = useRef(sources.reload)
  useEffect(() => { reload.current = sources.reload })
  useEffect(() => {
    if (!managing) return
    const refresh = () => {
      setManaging(false)
      reload.current?.()
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [managing])
  if (!canSeeLeadSources(workspace)) return null
  const items = sources.data?.items || []
  const manage = !filter && canManageLeadSources(workspace)
  const empty = sources.data && !items.length
  return (
    <div className={filter ? 'lead-source-picker--filter' : 'lead-source-picker'}>
      <ErrorNotice error={sources.error} retry={sources.reload} />
      <Field label={label} value={value || ''} disabled={disabled || sources.loading || Boolean(sources.error)}
        hint={!filter && empty && !value ? 'No lead sources yet.' : undefined}
        onChange={event => onChange(event.target.value, items.find(item => item.id === event.target.value)?.label)}>
        <option value="">{emptyLabel}</option>
        {value && !items.some(item => item.id === value) && <option value={value}>{currentLabel || 'Saved source'}</option>}
        {items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </Field>
      {manage && (
        <div className="lead-picker-actions">
          {/* A new tab, so a half-filled lead is not lost. */}
          <TextLink to="/app/master-data?category=lead_source" target="_blank" rel="noreferrer" onClick={() => setManaging(true)}>
            {empty ? 'Add lead sources' : 'Manage lead sources'}<span className="sr-only"> (opens in a new tab)</span>
          </TextLink>
        </div>
      )}
    </div>
  )
}

/**
 * Client and client contact for a lead. `prefill` (an object, or a function read when
 * needed) fills in a new client's name and a new contact's name and email from the lead.
 */
export function LeadClientPicker({ clientId, contactId, onChange, disabled, clientDisabled = false, allowClear = true, compact = false, prefill, createdNote = 'Save to link it to the lead.', clientError }) {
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
        query={{ state: 'active' }} required={!allowClear} disabled={disabled || clientDisabled} compact={compact} error={clientError}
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
      {created && created.id === (created.kind === 'client' ? clientId : contactId) && <p className="notice" role="status">{created.name} was created and selected. {createdNote}</p>}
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
