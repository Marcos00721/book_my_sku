import { useState } from 'react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { planEnvelope, posAreOwnerOnly, reviewProcurement, withdrawPosRequest } from '../../../api/projects'
import { ApiError } from '../../../services/api'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'

/**
 * Take back a purchase order that was never sent.
 *   refused  called when the server keeps purchase orders with the Owner
 */
export function WithdrawDialog({ reference, orderId, plan, po, owner, close, done, refused }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [reason, setReason] = useState('')
  const [notSent, setNotSent] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState('')
  const locked = checking || mutation.pending || mutation.uncertain

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) return setProblem('Please add a short reason.')
    if (/[<>]/.test(reason)) return setProblem('Please don’t use < or > in the reason.')
    if (!notSent) return setProblem('Please confirm this PO was not sent to the supplier.')
    const withdrawal = { poIds: [po.id], reason: reason.trim(), noExternalSubmission: true }
    setChecking(true)
    setError(null)
    try {
      // Review first (read-only), then withdraw with the reviewed digest.
      const review = await reviewProcurement(workspace.base, reference, orderId, { ...planEnvelope(plan), withdrawal })
        .catch(failure => {
          // The server keeps POs with the Owner: say so once and take the button away.
          if (owner || failure.status !== 403) throw failure
          posAreOwnerOnly(workspace.base)
          refused()
          throw new ApiError('Only the workspace owner can withdraw purchase orders.', { status: 403, code: failure.code })
        })
      setChecking(false)
      const response = await mutation.run(...withdrawPosRequest(workspace.base, reference, orderId,
        { expectedReviewDigest: review.withdrawal.reviewDigest, withdrawal }))
      if (response) done()
    } catch (problem) {
      setError(problem)
    } finally {
      setChecking(false)
    }
  }

  return <Dialog title={`Withdraw ${po.documentNumber}?`} description="The number stays in the history. You can order the same items again."
    close={close} locked={mutation.pending || mutation.uncertain} hasUnsavedChanges={Boolean(reason)}>
    <form onSubmit={submit} className="project-line-form" noValidate>
      <Field label="Reason" value={reason} required disabled={locked} placeholder="e.g. Supplier can’t meet the date"
        onChange={event => { setReason(event.target.value); setProblem('') }} />
      <label className="quote-check">
        <input type="checkbox" checked={notSent} disabled={locked} onChange={event => { setNotSent(event.target.checked); setProblem('') }} />
        <span>I confirm this PO was not sent to the supplier.</span>
      </label>
      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <ErrorNotice error={error} />
      <ErrorNotice error={mutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={mutation.pending}>Cancel</Action>
        <Action type="submit" variant="danger-button" disabled={locked && !mutation.uncertain}>
          {checking || mutation.pending ? 'Withdrawing…' : mutation.uncertain ? 'Retry withdraw' : 'Withdraw PO'}
        </Action>
      </div>
    </form>
  </Dialog>
}
