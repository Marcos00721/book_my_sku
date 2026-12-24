import { useEffect, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { leadEditSchema } from '../../schemas/leadFormSchema'
import {
  acceptedLead, leadChosenSourceLabel, leadCloseReasons, leadFields, leadOwnerLabel, leadSourceId, leadStages, leadTransitions,
} from '../../services/leads'
import { formatNumber } from '../../utils/phone'
import { hasRichTextContent, toEditorHtml } from '../../utils/richText'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { SaveFooter } from '../workspace/Elements'
import { LeadFormDialog, RequiredFieldsNote } from './LeadFormDialog'
import { LeadClientPicker, LeadOwnerPicker, LeadSourcePicker } from './LeadPickers'
import { LeadConflictReview } from './LeadConflictReview'
import { canSeeLeadSources } from './useLeadSourceOptions'

const transitionHints = {
  close: 'Use this when the lead will not go ahead.',
}

function leadFormValues(lead) {
  const values = acceptedLead(lead)
  return { ...values, phone: formatNumber(values.phone), notesHtml: toEditorHtml(lead.notesHtml || '') }
}

// An empty editor still holds markup like <p></p>; compare what a person would see.
function notesValue(value) {
  return hasRichTextContent(value) ? value : ''
}

/** `focusNotes` opens the dialog with the cursor in Team notes (from "Add a note"). */
export function LeadEditor({ path, lead, close, saved, initialTransition = '', focusNotes = false }) {
  const workspace = useWorkspace()
  const [record, setRecord] = useState(lead)
  const [ownerId, setOwnerId] = useState(lead.ownerId || '')
  const [sourceId, setSourceId] = useState(leadSourceId(lead))
  const [selection, setSelection] = useState({ clientId: lead.clientId || '', contactId: lead.contactId || '' })
  const [clientOpen, setClientOpen] = useState(true)
  // Names of the owners and sources picked here, for the conflict review.
  const [picked, setPicked] = useState({ ownerId: {}, acquisitionSourceId: {} })
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain
  const conflict = mutation.error?.status === 409
  const terminal = ['closed', 'converted'].includes(record.stage)
  // Details and the client can change while the lead is New. Closed and converted leads
  // keep them; only their notes and lead source can change.
  const captureEditable = record.stage === 'new'
  const form = useAppForm(leadEditSchema, { defaultValues: { ...leadFormValues(lead), transition: initialTransition, reason: '' } })
  const values = useWatch({ control: form.control })
  const selectionChanged = selection.clientId !== (record.clientId || '') || selection.contactId !== (record.contactId || '')
  const before = leadFormValues(record)
  const captureChanged = captureEditable && Object.keys(leadFields).some(key => values[key] !== before[key])
  const notesChanged = notesValue(values.notesHtml) !== notesValue(before.notesHtml)
  const sourceChanged = sourceId !== leadSourceId(record)
  const changed = captureChanged || notesChanged || sourceChanged || selectionChanged || ownerId !== (record.ownerId || '') || Boolean(values.transition)

  useEffect(() => {
    if (!focusNotes) return
    // The notes editor is ready a moment after the dialog opens.
    const timer = setTimeout(() => {
      document.querySelector('.lead-create-dialog [role="textbox"][aria-label="Team notes"]')?.focus()
    }, 50)
    return () => clearTimeout(timer)
  }, [focusNotes])

  async function onSubmit(input) {
    if (mutation.uncertain) {
      if (await mutation.run()) saved()
      return
    }
    if (mutation.error?.status === 409 || !workspace.writesAllowed || !workspace.can('inquiries.edit')) return
    // Every detail is optional: emptying a field removes the saved value.
    const corrections = Object.fromEntries(Object.keys(leadFields)
      .filter(key => captureEditable && input[key] !== before[key])
      .map(key => [key, input[key] || null]))
    const payload = { expectedRevision: record.revision }
    if (Object.keys(corrections).length) payload.corrections = corrections
    if (notesValue(input.notesHtml) !== notesValue(before.notesHtml)) payload.notesHtml = notesValue(input.notesHtml)
    if (sourceChanged) payload.acquisitionSourceId = sourceId || null
    if (!terminal && ownerId && ownerId !== record.ownerId) payload.ownerId = ownerId
    if (selectionChanged && captureEditable) {
      payload.clientId = selection.clientId || null
      if (selection.contactId && workspace.can('contacts.view')) payload.contactId = selection.contactId
      else if (selection.contactId) return
    }
    if (input.transition === 'close' && captureEditable) payload.transition = { action: 'close', reason: input.reason }
    if (Object.keys(payload).length === 1) return
    if (await mutation.run('patch', path, payload)) saved()
  }

  function review(current) {
    // Refresh untouched fields while preserving explicit edits, avoiding accidental overwrites.
    const latest = leadFormValues(current)
    const draft = form.getValues()
    for (const key of [...Object.keys(leadFields), 'notesHtml']) {
      if (key === 'notesHtml' ? notesValue(draft.notesHtml) === notesValue(before.notesHtml) : draft[key] === before[key]) {
        form.setValue(key, latest[key])
      }
    }
    if (ownerId === (record.ownerId || '')) setOwnerId(current.ownerId || '')
    if (!sourceChanged) setSourceId(leadSourceId(current))
    if (!selectionChanged) setSelection({ clientId: current.clientId || '', contactId: current.contactId || '' })
    if (!leadTransitions(current.stage).some(item => item.value === draft.transition)) form.setValue('transition', '')
    setRecord(current)
    mutation.reset()
  }

  const stageLabel = leadStages[record.stage]?.label || 'Unknown'
  const reasonRequired = values.transition === 'close'
  const remember = (field, id, name) => {
    if (id && name) setPicked(current => ({ ...current, [field]: { ...current[field], [id]: name } }))
  }
  const labels = {
    ownerId: { ...(record.ownerId && { [record.ownerId]: leadOwnerLabel(record) }), ...picked.ownerId },
    acquisitionSourceId: { ...(leadSourceId(record) && { [leadSourceId(record)]: leadChosenSourceLabel(record) }), ...picked.acquisitionSourceId },
  }

  return (
    <LeadFormDialog title="Edit lead"
      description={terminal
        ? `This lead is ${stageLabel.toLowerCase()}. You can still update its team notes and lead source.`
        : 'Fix the details, add notes, change the owner or client, or close the lead.'}
      stage={record.stage} form={form} onSubmit={onSubmit}
      close={close} locked={locked}
      captureDisabled={locked || !captureEditable} notesDisabled={locked} hasUnsavedChanges={Boolean(changed) || mutation.uncertain}
      owner={<LeadOwnerPicker value={ownerId} disabled={locked || terminal}
        onChange={(value, name) => {
          setOwnerId(value || record.ownerId || '')
          remember('ownerId', value, name)
        }}
        selectedLabel={ownerId === record.ownerId ? leadOwnerLabel(record) : undefined} compact />}
      source={canSeeLeadSources(workspace) && <LeadSourcePicker value={sourceId} disabled={locked}
        onChange={(value, name) => {
          setSourceId(value)
          remember('acquisitionSourceId', value, name)
        }}
        currentLabel={sourceId === leadSourceId(record) ? leadChosenSourceLabel(record) : undefined} />}
      stageChange={!terminal && <>
        <FormSelectField name="transition" label="Stage change" disabled={locked} searchable={false}
          hint={transitionHints[values.transition] || `The lead stays ${stageLabel}.`}>
          <option value="">Keep current stage</option>
          {leadTransitions(record.stage).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </FormSelectField>
        {reasonRequired && <>
          <FormTextField name="reason" label="Reason" required maxLength={500} disabled={locked}
            hint="Saved on the lead so the team knows why it was closed." />
          <div className="lead-reason-chips" role="group" aria-label="Common reasons">
            {leadCloseReasons.map(reason => (
              <button key={reason} type="button" className="lead-reason-chip" disabled={locked} aria-pressed={values.reason === reason}
                onClick={() => form.setValue('reason', reason, { shouldDirty: true, shouldValidate: true })}>
                {reason}
              </button>
            ))}
          </div>
          <p className="lead-form-warning" role="note">A closed lead can’t be edited. You can reopen it later if the customer comes back.</p>
        </>}
      </>}
      clientOpen={clientOpen} onClientOpenChange={setClientOpen} clientLabel={selection.clientId ? 'Linked' : 'Optional'}
      clientPicker={workspace.can('clients.view') && <LeadClientPicker {...selection} compact disabled={locked || !captureEditable}
        prefill={() => form.getValues()}
        onChange={(clientId, contactId) => setSelection({ clientId, contactId })} />}
      conflict={conflict && <LeadConflictReview error={mutation.error} path={path} labels={labels}
        draft={{ ...values, ...selection, ownerId, acquisitionSourceId: sourceId }} onReview={review} />}
      note={reasonRequired && <RequiredFieldsNote />}
      /* The conflict review explains a 409, so the footer doesn't repeat it as an error. */
      footer={<SaveFooter mutation={conflict ? { ...mutation, error: null } : mutation} close={close} clearable={false} arrow={false}
          disabled={!mutation.uncertain && (!changed || conflict || !workspace.writesAllowed || !workspace.can('inquiries.edit'))} />}
    />
  )
}
