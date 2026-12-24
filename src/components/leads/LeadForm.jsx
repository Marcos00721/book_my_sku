import { useEffect, useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { leadStaffSchema } from '../../schemas/leadFormSchema'
import { canAddLead } from '../../services/leads'
import { hasRichTextContent } from '../../utils/richText'
import { useAppForm } from '../forms/useAppForm'
import { SaveFooter } from '../workspace/Elements'
import { LeadFormDialog } from './LeadFormDialog'
import { LeadClientMatch, LeadDuplicateHint } from './LeadFormHints'
import { LeadClientPicker, LeadOwnerPicker, LeadSourcePicker } from './LeadPickers'
import { canSeeLeadSources } from './useLeadSourceOptions'

const emptyLead = { companyName: '', contactName: '', email: '', phone: '', requestedInHandsDate: '', requirement: '', notesHtml: '' }

export function LeadForm({ path, close, saved }) {
  const workspace = useWorkspace()
  const [ownerId, setOwnerId] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [selection, setSelection] = useState({ clientId: '', contactId: '' })
  const [clientOpen, setClientOpen] = useState(false)
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const form = useAppForm(leadStaffSchema, { defaultValues: emptyLead })

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('companyName'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    const fields = mutation.error?.fields
    if (!Array.isArray(fields)) return
    for (const field of fields) {
      if (Object.hasOwn(leadStaffSchema.shape, field.field) && typeof field.message === 'string') {
        form.setError(field.field, { type: 'server', message: field.message })
      }
    }
  }, [form, mutation.error])

  async function onSubmit(values) {
    if (!canAddLead(workspace) || !workspace.writesAllowed) return
    const { notesHtml, ...capture } = values
    // Empty fields are left out: the server takes a lead with only some details.
    const payload = Object.fromEntries(Object.entries(capture).filter(([, value]) => value !== ''))
    // A lead with nothing in it can't be told apart in the list, so ask for one detail.
    if (!Object.keys(payload).length && !selection.clientId && !hasRichTextContent(notesHtml)) {
      form.setError('companyName', { type: 'manual', message: 'Enter at least one detail, like the company name.' }, { shouldFocus: true })
      return
    }
    // An empty editor still holds markup like <p></p>; only real notes are sent.
    if (hasRichTextContent(notesHtml)) payload.notesHtml = notesHtml
    if (ownerId) payload.ownerId = ownerId
    if (sourceId) payload.acquisitionSourceId = sourceId
    if (selection.clientId) payload.clientId = selection.clientId
    if (selection.contactId) payload.contactId = selection.contactId
    const result = await mutation.run('post', path, payload)
    if (result) saved(result.data)
  }

  return (
    <LeadFormDialog title="Add lead" description="Write down who is asking and what they need. You can add the rest later."
      form={form} onSubmit={onSubmit} close={close} locked={locked} captureDisabled={locked} notesDisabled={locked}
      hasUnsavedChanges={form.formState.isDirty || Boolean(ownerId || sourceId || selection.clientId) || mutation.uncertain}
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
      source={canSeeLeadSources(workspace) && <LeadSourcePicker value={sourceId} onChange={setSourceId} disabled={locked} />}
      clientOpen={clientOpen} onClientOpenChange={setClientOpen}
      clientLabel={selection.clientId ? 'Linked' : 'Optional'}
      clientPicker={workspace.can('clients.view') && <LeadClientPicker {...selection} compact disabled={locked}
        prefill={() => form.getValues()}
        onChange={(clientId, contactId) => setSelection({ clientId, contactId })} />}
      note="Save what you know now. You can fill in the rest later."
      footer={<SaveFooter mutation={mutation} close={close} label="Add lead" clearable={false} arrow={false} />}
    />
  )
}
