import { useState } from 'react'
import { AlertTriangle, Mail, Phone, Users } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { clientContactsPath, recordAcceptanceRequest, reviewAcceptance } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { QuoteDocument } from '../quote/QuoteDocument'

const methods = [
  { value: 'email', label: 'Email', Icon: Mail },
  { value: 'phone', label: 'Phone call', Icon: Phone },
  { value: 'in_person', label: 'In person', Icon: Users },
]

/**
 * Record that the client approved the finalized quote: who, how and when, then
 * check the exact quote and confirm. Confirming creates the confirmed order
 * (a Sales Order in the API), or updates it when this is a revised quote.
 */
export function AcceptanceDialog({ reference, clientId, contactId, issued, revised = false, close, done }) {
  const workspace = useWorkspace()
  const canSeeContacts = workspace.can('contacts.view') && Boolean(contactId)
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, clientId) : null)
  // Wait for the contacts so the buyer name can start as the project's contact.
  if (contacts.loading) {
    return <Dialog title="Record client approval" size="lg" close={close}><ListSkeleton variant="list" label="Loading contacts…" /></Dialog>
  }
  const contactName = (contacts.data?.items || []).find(item => item._id === contactId)?.name || ''
  return <AcceptanceForm reference={reference} issued={issued} revised={revised} close={close} done={done} contactName={contactName} />
}

function AcceptanceForm({ reference, issued, revised, close, done, contactName }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [form, setForm] = useState(() => ({ buyerName: contactName, method: 'email', approvedAt: localNow() }))
  const [initial] = useState(form)
  const [errors, setErrors] = useState({})
  const [checking, setChecking] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [review, setReview] = useState(null) // { body, result }
  const locked = checking || mutation.pending || mutation.uncertain

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setErrors(current => ({ ...current, [field]: undefined }))
  }

  async function check(event) {
    event.preventDefault()
    const problems = validate(form)
    if (Object.keys(problems).length) return setErrors(problems)
    // Exactly these three: the server refuses any other approval detail.
    const body = {
      issuedRevisionId: issued.issuedRevisionId,
      expectedDocumentHash: issued.documentHash,
      validityOperationId: issued.validityOperationId,
      conversionKind: 'initial_confirmation',
      evidence: {
        buyerName: form.buyerName.trim(),
        method: form.method,
        approvalReceivedAt: new Date(form.approvedAt).toISOString(),
      },
    }
    setChecking(true)
    setReviewError(null)
    try {
      setReview({ body, result: await reviewAcceptance(workspace.base, reference, body) })
    } catch (error) {
      setReviewError(error)
    } finally {
      setChecking(false)
    }
  }

  async function confirm() {
    const response = await mutation.run(...recordAcceptanceRequest(workspace.base, reference, review.body, review.result.reviewDigest))
    if (response) done(response.data)
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const hasErrors = Object.values(errors).some(Boolean)

  if (review) {
    return <Dialog title="Confirm client approval" size="xl" close={close} locked={mutation.pending || mutation.uncertain}
      description={`${form.buyerName} approved this quote by ${methods.find(item => item.value === form.method).label.toLowerCase()}. Check it’s the right quote, then confirm.`}>
      {review.result.existingOrder && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>{revised
          ? `This updates order ${review.result.existingOrder.orderNumber} to the revised quote.`
          : `Order ${review.result.existingOrder.orderNumber} already exists for this quote. Confirming adds your record to that order.`}</p></div>}
      <QuoteDocument document={review.result.document} />
      <ErrorNotice error={mutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={() => setReview(null)} disabled={mutation.pending || mutation.uncertain}>Back</Action>
        <Action onClick={confirm} disabled={mutation.pending}>
          {mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry confirm' : revised ? 'Confirm and update order' : 'Confirm and create order'}
        </Action>
      </div>
    </Dialog>
  }

  return <Dialog title="Record client approval" size="lg" close={close} locked={locked} hasUnsavedChanges={dirty}
    description={revised
      ? 'Write down who approved the revised quote and how. The order is updated to match. This is not a payment.'
      : 'Write down who approved the quote and how. This creates the confirmed order. It is not a payment.'}>
    <form onSubmit={check} className="project-line-form" noValidate>
      <div className="quote-form-grid">
        <Field className="is-wide" label="Who approved it?" value={form.buyerName} required disabled={locked} placeholder="e.g. Jane Smith"
          error={errors.buyerName} onChange={event => update('buyerName', event.target.value)} />
      </div>
      <div className="choice-chips" role="radiogroup" aria-label="How they approved">
        {methods.map(({ value, label, Icon }) => <label key={value} className={form.method === value ? 'choice-chip is-checked' : 'choice-chip'}>
          <input type="radio" name="approval-method" value={value} checked={form.method === value} disabled={locked}
            onChange={() => update('method', value)} />
          <Icon size={16} aria-hidden="true" />{label}
        </label>)}
      </div>
      <div className="quote-form-grid">
        <Field label="When they approved" type="datetime-local" value={form.approvedAt} required disabled={locked}
          max={localNow()} error={errors.approvedAt} hint="Set to now. Change it if they approved earlier."
          onChange={event => update('approvedAt', event.target.value)} />
      </div>
      {hasErrors && <p className="field-error project-line-error" role="alert">Please fill in the highlighted fields.</p>}
      <ErrorNotice error={reviewError} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={locked}>Cancel</Action>
        <Action type="submit" disabled={locked}>{checking ? 'Checking…' : 'Review'}</Action>
      </div>
    </form>
  </Dialog>
}

// Problems keyed by field, so each one shows next to its input.
function validate(form) {
  const problems = {}
  if (!form.buyerName.trim()) problems.buyerName = 'Add the name of the person who approved.'
  else if (/[<>]/.test(form.buyerName)) problems.buyerName = 'Please don’t use < or >.'
  if (!form.approvedAt) problems.approvedAt = 'Add when they approved.'
  else if (new Date(form.approvedAt) > new Date()) problems.approvedAt = 'The approval time can’t be in the future.'
  return problems
}

// "2026-12-04T18:30" in the user's local time, for the datetime input.
function localNow() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
