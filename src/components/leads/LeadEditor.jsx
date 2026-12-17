import { useState } from 'react'
import { useWatch } from 'react-hook-form'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { leadEditSchema } from '../../schemas/leadFormSchema'
import { acceptedLead, leadCloseReasons, leadFields, leadStages, leadTransitions } from '../../services/leads'
import { formatNumber } from '../../utils/phone'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { Action, ErrorNotice, Loading, SaveFooter } from '../workspace/Elements'
import { LeadFormDialog } from './LeadFormDialog'
import { LeadClientPicker, LeadOwnerPicker } from './LeadPickers'
import { LeadConflictReview } from './LeadConflictReview'

// Phone and in-hands date can be changed but not removed once saved (the server needs a value).
const keepValueMessages = {
  phone: 'Phone can’t be removed once saved. Enter a new number instead.',
  requestedInHandsDate: 'The in-hands date can’t be removed once saved. Pick a new date instead.',
}

const transitionHints = {
  review: 'The lead moves to Reviewing.',
  qualify: 'The customer is a real fit. Link a client next, then turn the lead into a project.',
  return: 'Moves the lead back to Reviewing so its details or client can be changed.',
  close: 'Use this when the lead will not go ahead.',
}

function leadFormValues(lead) {
  const values = acceptedLead(lead)
  return { ...values, phone: formatNumber(values.phone) }
}

export function LeadEditor({ path, lead, close, saved, initialTransition = '' }) {
  const workspace = useWorkspace()
  const [record, setRecord] = useState(lead)
  const [ownerId, setOwnerId] = useState(lead.ownerId || '')
  const [selection, setSelection] = useState({ clientId: lead.clientId || '', contactId: lead.contactId || '' })
  const [clientOpen, setClientOpen] = useState(true)
  const mutation = useMutation()
  const [committedReturn, setCommittedReturn] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)
  const refreshed = useResource(committedReturn ? path : null)
  const locked = mutation.pending || mutation.uncertain || committedReturn
  const terminal = ['closed', 'converted'].includes(record.stage)
  const captureEditable = ['new', 'reviewing'].includes(record.stage)
  const form = useAppForm(leadEditSchema, { defaultValues: { ...leadFormValues(lead), transition: initialTransition, reason: '' } })
  const values = useWatch({ control: form.control })
  const clientEditable = !terminal && (captureEditable || !record.clientId || values.transition === 'return')
  const selectionChanged = selection.clientId !== (record.clientId || '') || selection.contactId !== (record.contactId || '')
  const before = leadFormValues(record)
  const captureChanged = captureEditable && Object.keys(leadFields).some(key => values[key] !== before[key])
  const changed = captureChanged || selectionChanged || ownerId !== (record.ownerId || '') || Boolean(values.transition)
  const invalidSelection = selection.clientId !== (record.clientId || '') && !clientEditable

  async function onSubmit(input) {
    if (mutation.uncertain) {
      if (await mutation.run()) saved()
      return
    }
    if (terminal || committedReturn || invalidSelection || mutation.error?.status === 409 || !workspace.writesAllowed || !workspace.can('inquiries.edit')) return
    const corrections = Object.fromEntries(Object.keys(leadFields)
      .filter(key => captureEditable && input[key] !== before[key])
      .map(key => [key, input[key]]))
    // Optional capture fields cannot be cleared by this API. Never silently omit an intended edit.
    for (const key of ['phone', 'requestedInHandsDate']) {
      if (Object.hasOwn(corrections, key) && !corrections[key]) {
        form.setError(key, { type: 'server', message: keepValueMessages[key] })
        return
      }
    }
    const payload = { expectedRevision: record.revision }
    if (Object.keys(corrections).length) payload.corrections = corrections
    if (ownerId && ownerId !== record.ownerId) payload.ownerId = ownerId
    if (selectionChanged && !terminal) {
      payload.clientId = selection.clientId || null
      if (selection.contactId && workspace.can('contacts.view')) payload.contactId = selection.contactId
      else if (selection.contactId) return
    }
    if (input.transition) payload.transition = {
      action: input.transition,
      ...(['close', 'return'].includes(input.transition) ? { reason: input.reason } : {}),
    }
    if (Object.keys(payload).length === 1) return
    if (await mutation.run('patch', path, payload)) {
      const draft = form.getValues()
      if (!captureEditable && input.transition === 'return' && Object.keys(leadFields).some(key => draft[key] !== before[key])) {
        setHasSaved(true)
        setCommittedReturn(true)
      } else saved()
    }
  }

  function review(current) {
    // Refresh untouched fields while preserving explicit edits, avoiding accidental overwrites.
    const latest = leadFormValues(current)
    const draft = form.getValues()
    for (const key of Object.keys(leadFields)) {
      if (draft[key] === before[key]) form.setValue(key, latest[key])
    }
    if (ownerId === (record.ownerId || '')) setOwnerId(current.ownerId || '')
    if (!selectionChanged) setSelection({ clientId: current.clientId || '', contactId: current.contactId || '' })
    if (!leadTransitions(current.stage).some(item => item.value === draft.transition)) form.setValue('transition', '')
    setRecord(current)
    mutation.reset()
  }

  const stageLabel = leadStages[record.stage]?.label || 'Unknown'
  const reasonRequired = ['close', 'return'].includes(values.transition)

  return (
    <LeadFormDialog title="Edit lead" description="Fix the details, change the owner or client, or move the lead to another stage."
      stage={record.stage} form={form} onSubmit={onSubmit}
      close={hasSaved ? saved : close} locked={mutation.pending || mutation.uncertain}
      captureDisabled={locked || !captureEditable} hasUnsavedChanges={Boolean(changed) || mutation.uncertain}
      notices={<>
        {terminal && <p className="notice">This lead is {stageLabel.toLowerCase()}, so it can’t be changed any more.</p>}
        {!captureEditable && !terminal && <p className="notice">
          Details are locked once a lead is qualified. To fix them or change the client, choose “Return to reviewing” under Stage.
        </p>}
      </>}
      owner={<LeadOwnerPicker value={ownerId} onChange={value => setOwnerId(value || record.ownerId || '')} disabled={locked || terminal} compact />}
      stageChange={!terminal && <>
        <FormSelectField name="transition" label="Stage change" disabled={locked} searchable={false}
          hint={transitionHints[values.transition] || `The lead stays ${stageLabel}.`}>
          <option value="">Keep current stage</option>
          {leadTransitions(record.stage).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </FormSelectField>
        {reasonRequired && <>
          <FormTextField name="reason" label="Reason" required maxLength={500} disabled={locked}
            hint={values.transition === 'close' ? 'Saved on the lead so the team knows why it was closed.' : 'Tell the team what needs another look.'} />
          {values.transition === 'close' && <>
            <div className="lead-reason-chips" role="group" aria-label="Common reasons">
              {leadCloseReasons.map(reason => (
                <button key={reason} type="button" className="lead-reason-chip" disabled={locked} aria-pressed={values.reason === reason}
                  onClick={() => form.setValue('reason', reason, { shouldDirty: true, shouldValidate: true })}>
                  {reason}
                </button>
              ))}
            </div>
            <p className="lead-form-warning" role="note">Closing is final. A closed lead can’t be reopened or edited.</p>
          </>}
        </>}
      </>}
      clientOpen={clientOpen} onClientOpenChange={setClientOpen} clientLabel={selection.clientId ? 'Linked' : 'Optional'}
      clientPicker={workspace.can('clients.view') && <LeadClientPicker {...selection} compact disabled={locked || terminal}
        clientDisabled={!clientEditable} allowClear={record.stage !== 'qualified' || values.transition === 'return'}
        prefill={() => form.getValues()}
        onChange={(clientId, contactId) => setSelection({ clientId, contactId })} />}
      feedback={<>
        <LeadConflictReview error={mutation.error} path={path} draft={{ ...values, ...selection, ownerId }} onReview={review} />
        {invalidSelection && <p className="notice">To change the client, choose “Return to reviewing” under Stage first.</p>}
        {committedReturn && <section className="notice" aria-label="Continue your edits">
          <p>The lead is back in Reviewing. Your changes to the details are kept. Load the latest version to save them.</p>
          <ErrorNotice error={refreshed.error} retry={refreshed.reload} />
          {refreshed.loading ? <Loading variant="inline" label="Loading the latest version…" /> : refreshed.data && <Action variant="secondary" onClick={() => {
            review(refreshed.data)
            form.setValue('transition', '')
            form.setValue('reason', '')
            setCommittedReturn(false)
          }}>Continue with my edits</Action>}
        </section>}
      </>}
      footer={<SaveFooter mutation={mutation} close={hasSaved ? saved : close}
          disabled={committedReturn || (!mutation.uncertain && (terminal || invalidSelection || !changed || mutation.error?.status === 409 || !workspace.writesAllowed || !workspace.can('inquiries.edit')))}
          onClear={() => {
            form.reset({ ...leadFormValues(record), transition: '', reason: '' })
            setOwnerId(record.ownerId || '')
            setSelection({ clientId: record.clientId || '', contactId: record.contactId || '' })
          }} />}
    />
  )
}
