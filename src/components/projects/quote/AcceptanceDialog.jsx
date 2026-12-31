import { useState } from 'react'
import { AlertTriangle, Mail, Phone, Users } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { clientContactsPath, recordAcceptanceRequest, reviewAcceptance } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { formatMoney } from './money'

const methods = [
  { value: 'email', label: 'Email', Icon: Mail },
  { value: 'phone', label: 'Phone call', Icon: Phone },
  { value: 'in_person', label: 'In person', Icon: Users },
]

/**
 * Record that the client approved the quote: who, how and when. That creates the
 * confirmed order (a Sales Order in the API), or updates it when this is a revised quote.
 * One click: the server checks the exact quote first, and we only ask again when the
 * quote turns out to have an order already.
 */
export function AcceptanceDialog({ reference, clientId, contactId, quoteNumber, issued, revised = false, close, done }) {
  const workspace = useWorkspace()
  const canSeeContacts = workspace.can('contacts.view') && Boolean(contactId)
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, clientId) : null)
  // Wait for the contacts so the buyer name can start as the project's contact.
  if (contacts.loading) {
    return <Dialog title="Record client approval" size="lg" close={close}><ListSkeleton variant="list" label="Loading contacts…" /></Dialog>
  }
  const contactName = (contacts.data?.items || []).find(item => item._id === contactId)?.name || ''
  return <AcceptanceForm reference={reference} quoteNumber={quoteNumber} issued={issued} revised={revised} close={close} done={done} contactName={contactName} />
}

function AcceptanceForm({ reference, quoteNumber, issued, revised, close, done, contactName }) {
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
    // Changed details are checked again.
    setReview(null)
    mutation.reset()
  }

  const existing = !revised && review?.result.existingOrder

  async function record(event) {
    event.preventDefault()
    // An unclear answer: send exactly the same again, so nothing is recorded twice.
    if (mutation.uncertain || (existing && !mutation.error)) return confirm(review)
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
      const checked = { body, result: await reviewAcceptance(workspace.base, reference, body) }
      setReview(checked)
      // Someone already recorded an order for this quote: say so before adding to it.
      if (checked.result.existingOrder && !revised) return
      await confirm(checked)
    } catch (error) {
      setReviewError(error)
    } finally {
      setChecking(false)
    }
  }

  async function confirm({ body, result }) {
    const response = await mutation.run(...recordAcceptanceRequest(workspace.base, reference, body, result.reviewDigest))
    if (response) done(response.data)
  }

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const hasErrors = Object.values(errors).some(Boolean)
  const total = issued.document?.quotedChargesTotal || issued.document?.knownQuotedCharges
  const busy = checking || mutation.pending

  return <Dialog title="Record client approval" size="lg" close={close} locked={locked} hasUnsavedChanges={dirty}
    description={`Quote ${quoteNumber}${total ? ` · ${formatMoney(total)}` : ''}. ${revised ? 'The order is updated to match.' : 'This confirms the order.'} It is not a payment.`}>
    <form onSubmit={record} className="project-line-form" noValidate>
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
      {existing && <div className="quote-callout is-warning" role="alert"><AlertTriangle size={16} aria-hidden="true" />
        <p>Order {existing.orderNumber} already exists for this quote. Your record is added to that order.</p></div>}
      <ErrorNotice error={reviewError || mutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={locked}>Cancel</Action>
        <Action type="submit" disabled={busy}>{busy ? 'Saving…' : mutation.uncertain ? 'Try again' : existing ? 'Add to this order' : 'Save approval'}</Action>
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
