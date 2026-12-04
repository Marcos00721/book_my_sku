import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { clientContactsPath, recordAcceptanceRequest, reviewAcceptance } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { QuoteDocument } from '../quote/QuoteDocument'

const methods = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone call' },
  { value: 'in_person', label: 'In person' },
]

/**
 * Record that the client approved the issued quote. Two steps:
 * 1) fill in who approved and how, 2) review the exact quote and confirm.
 * Confirming creates a Sales Order.
 */
export function AcceptanceDialog({ reference, clientId, issued, close, done }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const canSeeContacts = workspace.can('contacts.view')
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, clientId) : null)
  const [form, setForm] = useState({
    buyerName: '', businessCapacity: '', authorityBasis: '', method: 'email',
    approvedAt: '', evidenceReference: '', contactId: '', termsStillApply: false,
  })
  const [problem, setProblem] = useState('')
  const [checking, setChecking] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [review, setReview] = useState(null) // { body, result }
  const locked = checking || mutation.pending || mutation.uncertain

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setProblem('')
  }

  async function check(event) {
    event.preventDefault()
    const message = validate(form)
    if (message) return setProblem(message)
    const contact = (contacts.data?.items || []).find(item => item._id === form.contactId)
    const evidence = {
      buyerName: form.buyerName.trim(),
      businessCapacity: form.businessCapacity.trim(),
      authorityBasis: form.authorityBasis.trim(),
      method: form.method,
      approvalReceivedAt: new Date(form.approvedAt).toISOString(),
      evidenceReference: form.evidenceReference.trim(),
      termsStillApply: true,
    }
    if (contact) evidence.contact = { id: contact._id, revision: contact.__v }
    const body = {
      issuedRevisionId: issued.issuedRevisionId,
      expectedDocumentHash: issued.documentHash,
      validityOperationId: issued.validityOperationId,
      conversionKind: 'initial_confirmation',
      evidence,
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

  const dirty = Object.entries(form).some(([key, value]) => key !== 'method' && Boolean(value))

  if (review) {
    return <Dialog title="Confirm client approval" size="xl" close={close} locked={mutation.pending || mutation.uncertain}
      description={`${form.buyerName} approved this quote by ${methods.find(item => item.value === form.method).label.toLowerCase()}.`}>
      {review.result.existingOrder && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>Order {review.result.existingOrder.orderNumber} already exists for this quote. Confirming adds your record to that order.</p></div>}
      <QuoteDocument document={review.result.document} />
      <ErrorNotice error={mutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={() => setReview(null)} disabled={mutation.pending || mutation.uncertain}>Back</Action>
        <Action onClick={confirm} disabled={mutation.pending}>
          {mutation.pending ? 'Creating order…' : mutation.uncertain ? 'Retry confirm' : 'Confirm and create order'}
        </Action>
      </div>
    </Dialog>
  }

  return <Dialog title="Record client approval" size="lg" close={close} locked={locked} hasUnsavedChanges={dirty}
    description="Write down who approved the quote and how. This creates a Sales Order. It is not a payment.">
    <form onSubmit={check} className="project-line-form" noValidate>
      <div className="quote-form-grid">
        <Field label="Buyer name" value={form.buyerName} required disabled={locked} placeholder="e.g. Jane Smith"
          onChange={event => update('buyerName', event.target.value)} />
        <Field label="Buyer role" value={form.businessCapacity} required disabled={locked} placeholder="e.g. Purchasing manager"
          onChange={event => update('businessCapacity', event.target.value)} />
        <Field className="is-wide" label="Why they can approve" value={form.authorityBasis} required disabled={locked}
          placeholder="e.g. Approves all company merchandise orders" onChange={event => update('authorityBasis', event.target.value)} />
        <Field label="How they approved" value={form.method} disabled={locked} onChange={event => update('method', event.target.value)}>
          {methods.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Field>
        <Field label="When they approved" type="datetime-local" value={form.approvedAt} required disabled={locked}
          max={localNow()} onChange={event => update('approvedAt', event.target.value)} />
        <Field className="is-wide" label="Reference" value={form.evidenceReference} required disabled={locked}
          placeholder="e.g. Email “Re: Quote QTE-…” on 12 Dec" onChange={event => update('evidenceReference', event.target.value)} />
        {canSeeContacts && <Field label="Client contact" hint="Optional" value={form.contactId} disabled={locked || contacts.loading}
          onChange={event => update('contactId', event.target.value)}>
          <option value="">No contact</option>
          {(contacts.data?.items || []).map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
        </Field>}
        <label className="quote-check is-wide">
          <input type="checkbox" checked={form.termsStillApply} disabled={locked} onChange={event => update('termsStillApply', event.target.checked)} />
          <span>The client approved this quote with its terms, prices and dates as issued.</span>
        </label>
      </div>
      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <ErrorNotice error={reviewError} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={locked}>Cancel</Action>
        <Action type="submit" disabled={locked}>{checking ? 'Checking…' : 'Review'}</Action>
      </div>
    </form>
  </Dialog>
}

function validate(form) {
  const required = [
    ['buyerName', 'the buyer’s name'], ['businessCapacity', 'the buyer’s role'],
    ['authorityBasis', 'why they can approve'], ['approvedAt', 'when they approved'], ['evidenceReference', 'a reference'],
  ]
  const missing = required.filter(([key]) => !String(form[key]).trim()).map(([, label]) => label)
  if (missing.length) return `Please add ${missing.join(', ')}.`
  const texts = ['buyerName', 'businessCapacity', 'authorityBasis', 'evidenceReference'].map(key => form[key])
  if (texts.some(text => /[<>]/.test(text))) return 'Please don’t use < or > in these fields.'
  if (new Date(form.approvedAt) > new Date()) return 'The approval time can’t be in the future.'
  if (!form.termsStillApply) return 'Please confirm the client approved the quote as issued.'
  return ''
}

// "2026-12-04T18:30" in the user's local time, for the datetime input's max.
function localNow() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
