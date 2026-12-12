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
 * Record that the client approved the finalized quote. Two steps:
 * 1) who approved and how, 2) check the exact quote and confirm.
 * Confirming creates the confirmed order (a Sales Order in the API).
 */
export function AcceptanceDialog({ reference, clientId, contactId, issued, close, done }) {
  const workspace = useWorkspace()
  const canSeeContacts = workspace.can('contacts.view')
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, clientId) : null)
  // Wait for the contacts so the form can start with the project's contact filled in.
  if (contacts.loading) {
    return <Dialog title="Record client approval" size="lg" close={close}><ListSkeleton variant="list" label="Loading contacts…" /></Dialog>
  }
  return <AcceptanceForm reference={reference} issued={issued} close={close} done={done}
    canSeeContacts={canSeeContacts} contacts={contacts} defaultContactId={contactId} />
}

function AcceptanceForm({ reference, issued, close, done, canSeeContacts, contacts, defaultContactId }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const contactItems = contacts.data?.items || []
  const [form, setForm] = useState(() => {
    const contact = contactItems.find(item => item._id === defaultContactId)
    return {
      buyerName: contact?.name || '', businessCapacity: '', authorityBasis: '', method: 'email',
      approvedAt: localNow(), evidenceReference: '', contactId: contact?._id || '', termsStillApply: false,
    }
  })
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

  // Picking a contact fills in their name, unless the user already typed a different one.
  function chooseContact(id) {
    const contact = contactItems.find(item => item._id === id)
    const previous = contactItems.find(item => item._id === form.contactId)
    setForm(current => ({
      ...current,
      contactId: id,
      buyerName: contact && (!current.buyerName.trim() || current.buyerName === previous?.name) ? contact.name : current.buyerName,
    }))
    setErrors(current => ({ ...current, buyerName: undefined }))
  }

  async function check(event) {
    event.preventDefault()
    const problems = validate(form)
    if (Object.keys(problems).length) return setErrors(problems)
    const contact = contactItems.find(item => item._id === form.contactId)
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

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const hasErrors = Object.values(errors).some(Boolean)

  if (review) {
    return <Dialog title="Confirm client approval" size="xl" close={close} locked={mutation.pending || mutation.uncertain}
      description={`${form.buyerName} approved this quote by ${methods.find(item => item.value === form.method).label.toLowerCase()}. Check it’s the right quote, then confirm.`}>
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
    description="Write down who approved the quote and how, for your records. This creates the confirmed order. It is not a payment.">
    <form onSubmit={check} className="project-line-form" noValidate>
      <fieldset className="quote-section">
        <legend>Who approved it?</legend>
        <div className="quote-form-grid">
          {canSeeContacts && <Field className="is-wide" label="Client contact" hint="Optional · Picking a contact fills in their name."
            value={form.contactId} disabled={locked} onChange={event => chooseContact(event.target.value)}>
            <option value="">Someone else</option>
            {contactItems.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
          </Field>}
          <Field label="Buyer name" value={form.buyerName} required disabled={locked} placeholder="e.g. Jane Smith" error={errors.buyerName}
            onChange={event => update('buyerName', event.target.value)} />
          <Field label="Buyer role" value={form.businessCapacity} required disabled={locked} placeholder="e.g. Purchasing manager"
            error={errors.businessCapacity} onChange={event => update('businessCapacity', event.target.value)} />
          <Field className="is-wide" label="Why they can approve" value={form.authorityBasis} required disabled={locked}
            placeholder="e.g. Signs off all company merchandise orders" error={errors.authorityBasis}
            onChange={event => update('authorityBasis', event.target.value)} />
        </div>
      </fieldset>

      <fieldset className="quote-section">
        <legend>How and when?</legend>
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
          <Field label="Reference" value={form.evidenceReference} required disabled={locked} error={errors.evidenceReference}
            placeholder="e.g. Email “Re: Quote QTE-…” on 12 Dec" hint="Something that helps you find it later."
            onChange={event => update('evidenceReference', event.target.value)} />
        </div>
      </fieldset>

      <label className={errors.termsStillApply ? 'quote-check quote-confirm has-error' : 'quote-check quote-confirm'}>
        <input type="checkbox" checked={form.termsStillApply} disabled={locked} onChange={event => update('termsStillApply', event.target.checked)} />
        <span>The client approved this quote with its terms, prices and dates as issued.
          {errors.termsStillApply && <small className="field-error" role="alert">{errors.termsStillApply}</small>}</span>
      </label>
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
  const required = {
    buyerName: 'Add the name of the person who approved.',
    businessCapacity: 'Add their job title.',
    authorityBasis: 'Add why they can approve.',
    approvedAt: 'Add when they approved.',
    evidenceReference: 'Add a reference, like the email subject.',
  }
  for (const [key, message] of Object.entries(required)) {
    if (!String(form[key]).trim()) problems[key] = message
  }
  for (const key of ['buyerName', 'businessCapacity', 'authorityBasis', 'evidenceReference']) {
    if (!problems[key] && /[<>]/.test(form[key])) problems[key] = 'Please don’t use < or >.'
  }
  if (!problems.approvedAt && new Date(form.approvedAt) > new Date()) problems.approvedAt = 'The approval time can’t be in the future.'
  if (!form.termsStillApply) problems.termsStillApply = 'Please confirm the client approved the quote as issued.'
  return problems
}

// "2026-12-04T18:30" in the user's local time, for the datetime input.
function localNow() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
