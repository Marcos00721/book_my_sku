import { useState } from 'react'
import { useMutation } from '../../../hooks/useMutation'
import { Dialog, Field, SaveFooter } from '../../workspace/Elements'
import { validityFromDate } from './quoteForm'

/**
 * Small dialog that asks for a reason (and a new date when reopening).
 * `buildRequest(reason, validity)` returns the [method, path, body] to send.
 */
export function ReasonDialog({ title, description, actionLabel, askForDate = false, buildRequest, close, done }) {
  const mutation = useMutation()
  const [reason, setReason] = useState('')
  const [date, setDate] = useState('')
  const [problem, setProblem] = useState('')
  const locked = mutation.pending || mutation.uncertain

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) return setProblem('Please add a short reason.')
    if (/[<>]/.test(reason)) return setProblem('Please don’t use < or > in the reason.')
    if (askForDate && !date) return setProblem('Choose a new valid-until date.')
    setProblem('')
    const result = await mutation.run(...buildRequest(reason.trim(), askForDate ? validityFromDate(date) : undefined))
    if (result) done(result.data)
  }

  return <Dialog title={title} description={description} close={close} locked={locked} hasUnsavedChanges={Boolean(reason) || mutation.uncertain}>
    <form onSubmit={submit} className="project-line-form" noValidate>
      <Field label="Reason" value={reason} maxLength={500} required disabled={locked} placeholder="e.g. Client asked for new quantities"
        onChange={event => setReason(event.target.value)} />
      {askForDate && <Field label="New valid-until date" type="date" value={date} required disabled={locked}
        min={new Date().toISOString().slice(0, 10)} onChange={event => setDate(event.target.value)} />}
      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <SaveFooter mutation={mutation} close={close} label={actionLabel} />
    </form>
  </Dialog>
}
