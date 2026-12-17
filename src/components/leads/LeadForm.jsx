import { useEffect, useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { leadFormSchema } from '../../schemas/leadFormSchema'
import { canAddLead } from '../../services/leads'
import { useAppForm } from '../forms/useAppForm'
import { SaveFooter } from '../workspace/Elements'
import { LeadFormDialog } from './LeadFormDialog'
import { LeadClientMatch, LeadDuplicateHint } from './LeadFormHints'
import { LeadClientPicker, LeadOwnerPicker } from './LeadPickers'

const emptyLead = { companyName: '', contactName: '', email: '', phone: '', requestedInHandsDate: '', requirement: '' }

export function LeadForm({ path, close, saved }) {
  const workspace = useWorkspace()
  const [ownerId, setOwnerId] = useState('')
  const [selection, setSelection] = useState({ clientId: '', contactId: '' })
  const [clientOpen, setClientOpen] = useState(false)
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const form = useAppForm(leadFormSchema, { defaultValues: emptyLead })

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('companyName'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    const fields = mutation.error?.fields
    if (!Array.isArray(fields)) return
    for (const field of fields) {
      if (Object.hasOwn(leadFormSchema.shape, field.field) && typeof field.message === 'string') {
        form.setError(field.field, { type: 'server', message: field.message })
      }
    }
  }, [form, mutation.error])

  async function onSubmit(values) {
    if (!canAddLead(workspace) || !workspace.writesAllowed) return
    const payload = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''))
    if (ownerId) payload.ownerId = ownerId
    if (selection.clientId) payload.clientId = selection.clientId
    if (selection.contactId) payload.contactId = selection.contactId
    const result = await mutation.run('post', path, payload)
    if (result) saved(result.data)
  }

  return (
    <LeadFormDialog title="Add lead" description="Write down who is asking and what they need. You can add the rest later."
      form={form} onSubmit={onSubmit} close={close} locked={locked} captureDisabled={locked}
      hasUnsavedChanges={form.formState.isDirty || Boolean(ownerId || selection.clientId) || mutation.uncertain}
      contactHints={<>
        <LeadDuplicateHint />
        <LeadClientMatch clientId={selection.clientId} onLink={client => {
          setSelection({ clientId: client._id || client.id, contactId: '' })
          setClientOpen(true)
        }} />
      </>}
      owner={workspace.can('inquiries.edit')
        ? <LeadOwnerPicker value={ownerId} onChange={setOwnerId} disabled={locked} optional compact />
        : <p className="lead-form-note">The lead will be assigned to you.</p>}
      clientOpen={clientOpen} onClientOpenChange={setClientOpen}
      clientLabel={selection.clientId ? 'Linked' : 'Optional'}
      clientPicker={workspace.can('clients.view') && <LeadClientPicker {...selection} compact disabled={locked}
        prefill={() => form.getValues()}
        onChange={(clientId, contactId) => setSelection({ clientId, contactId })} />}
      footer={<SaveFooter mutation={mutation} close={close} label="Add lead" onClear={() => {
        setOwnerId('')
        setSelection({ clientId: '', contactId: '' })
      }} />}
    />
  )
}
