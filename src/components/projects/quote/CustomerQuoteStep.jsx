import { useState } from 'react'
import { AlertTriangle, FileCheck2, Info, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { clientAddressesPath, clientContactsPath, clientPath, issuedQuotesPath, issueQuoteRequest, reviewQuoteForIssue, saveQuotePreparationRequest } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { HistoryPanel } from './HistoryPanel'
import { IssuedQuoteCard } from './IssuedQuoteCard'
import { QuoteDocument } from './QuoteDocument'
import { buildPreparation, chargeChoices, checkForm, formFromPreparation, quoteBlockerMessages } from './quoteForm'

/** Step 4: customer details, tax/freight, terms and dates; then review and issue. */
export function CustomerQuoteStep({ reference, project, lines, draft, draftReady, quoteData, canEdit, saved, goToStep, goToOrders }) {
  const workspace = useWorkspace()
  const quote = quoteData.quote
  const issued = quoteData.issued
  // After issuing, the form is hidden until the user chooses to make a new version.
  const [showForm, setShowForm] = useState(!issued)

  return <section className="quote-step" aria-label="Customer quote">
    <div className="quote-step-head">
      <div>
        <h2>Customer quote</h2>
        <p className="muted">Add the client details, tax, freight and terms. Then review and issue the quote.</p>
      </div>
      {issued && !showForm && canEdit && <Action variant="secondary" onClick={() => setShowForm(true)}>Make a new version</Action>}
    </div>

    {issued && <IssuedQuoteCard reference={reference} quote={quote} issued={issued} canEdit={canEdit} changed={saved} goToOrders={goToOrders} />}

    {!draftReady && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Save the quote draft in step 3 first. The quote is built from that draft.</p>
      <Action variant="text-button" onClick={() => goToStep('combine')}>Go to step 3</Action></div>}

    {showForm && draftReady && <QuoteForm reference={reference} project={project} lines={lines} draft={draft}
      quoteData={quoteData} canEdit={canEdit} saved={message => { setShowForm(false); saved(message) }}
      cancel={issued ? () => setShowForm(false) : null} />}

    {quote?.quoteNumber && <HistoryPanel path={issuedQuotesPath(workspace.base, reference)} title="Issued versions"
      describe={item => `${item.quoteNumber} · version ${item.issuedRevision}`} />}
  </section>
}

function QuoteForm({ reference, project, lines, draft, quoteData, canEdit, saved, cancel }) {
  const workspace = useWorkspace()
  const quote = quoteData.quote
  const issuer = quoteData.selectionContext?.issuer
  const saveMutation = useMutation()
  const issueMutation = useMutation()
  const [form, setForm] = useState(() => formFromPreparation(quote?.preparation))
  const [problems, setProblems] = useState([])
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [review, setReview] = useState(null) // issue review result: { document, reviewDigest, quoteRevision }

  const client = useResource(clientPath(workspace.base, project.clientId))
  const billing = useResource(clientAddressesPath(workspace.base, project.clientId, 'billing'))
  const shipping = useResource(clientAddressesPath(workspace.base, project.clientId, 'shipping'))
  const canSeeContacts = workspace.can('contacts.view')
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, project.clientId) : null)
  const loading = client.loading || billing.loading || shipping.loading || contacts.loading
  const allAddresses = [...(billing.data?.items || []), ...(shipping.data?.items || [])]
  const locked = !canEdit || saveMutation.pending || reviewing || issueMutation.pending

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setProblems([])
  }

  // Save the form. Returns the new quote revision, or null if it failed.
  async function saveForm() {
    const formProblems = checkForm(form)
    if (formProblems.length) {
      setProblems(formProblems)
      return null
    }
    const preparation = buildPreparation(form, {
      project, setRevision: lines.setRevision, draft, client: client.data, issuer,
      addresses: allAddresses, contacts: contacts.data?.items || [],
    })
    const result = await saveMutation.run(...saveQuotePreparationRequest(workspace.base, reference, quote?.quoteRevision ?? 0, preparation))
    return result ? result.data.quoteRevision : null
  }

  async function saveOnly() {
    const revision = await saveForm()
    if (revision !== null) saved('Quote details saved.')
  }

  // Save, then ask the server for the exact document that would be issued.
  async function reviewForIssue() {
    setReviewError(null)
    const revision = await saveForm()
    if (revision === null) return
    setReviewing(true)
    try {
      setReview(await reviewQuoteForIssue(workspace.base, reference, revision))
    } catch (error) {
      setReviewError(error)
    } finally {
      setReviewing(false)
    }
  }

  async function issue() {
    const result = await issueMutation.run(...issueQuoteRequest(workspace.base, reference, review.quoteRevision, review.reviewDigest))
    if (result) {
      setReview(null)
      saved(`Quote ${result.data.quoteNumber} issued.`)
    }
  }

  if (loading) return <ListSkeleton variant="list" label="Loading client details…" />

  const missing = quoteBlockerMessages(reviewError?.fields)
  const billingOptions = billing.data?.items || []
  const shippingOptions = shipping.data?.items || []

  return <form className="quote-step" onSubmit={event => { event.preventDefault(); reviewForIssue() }} noValidate>
    <ErrorNotice error={client.error} retry={client.reload} />
    <ErrorNotice error={billing.error} retry={billing.reload} />
    {!issuer && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Your company setup isn’t complete, so quotes can’t be issued yet. Finish company setup first.</p></div>}
    {!billingOptions.length && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>This client has no billing address. Add one on the client page first.</p></div>}

    <div className="quote-form-grid">
      <Field label="Billing address" value={form.billingAddressId} required disabled={locked}
        onChange={event => update('billingAddressId', event.target.value)}>
        <option value="">Choose a billing address</option>
        {billingOptions.map(address => <option key={address.id} value={address.id} disabled={!address.readiness?.complete}>
          {addressLabel(address)}{address.readiness?.complete ? '' : ' (incomplete)'}
        </option>)}
      </Field>
      <Field label="Shipping address" value={form.shippingAddressId} disabled={locked} hint="Optional"
        onChange={event => update('shippingAddressId', event.target.value)}>
        <option value="">No shipping address</option>
        {shippingOptions.map(address => <option key={address.id} value={address.id} disabled={!address.readiness?.complete}>
          {addressLabel(address)}{address.readiness?.complete ? '' : ' (incomplete)'}
        </option>)}
      </Field>
      {canSeeContacts && <Field label="Contact" value={form.contactId} disabled={locked} hint="Optional"
        onChange={event => update('contactId', event.target.value)}>
        <option value="">No contact</option>
        {(contacts.data?.items || []).map(contact => <option key={contact._id} value={contact._id}>{contact.name}</option>)}
      </Field>}
      <Field label="Valid until" type="date" value={form.validUntil} required disabled={locked}
        min={new Date().toISOString().slice(0, 10)} hint="The quote expires at the end of this day."
        onChange={event => update('validUntil', event.target.value)} />

      <ChargeFields label="Tax" prefix="tax" form={form} update={update} disabled={locked} />
      <ChargeFields label="Freight" prefix="freight" form={form} update={update} disabled={locked} />

      <label className="quote-textarea is-wide">
        <span>Customer terms</span>
        <textarea rows={4} value={form.customerTerms} disabled={locked} placeholder="e.g. 50% deposit on order, balance on delivery."
          onChange={event => update('customerTerms', event.target.value)} />
      </label>
      <label className="quote-check is-wide">
        <input type="checkbox" checked={form.productionChargesComplete} disabled={locked}
          onChange={event => update('productionChargesComplete', event.target.checked)} />
        <span>I confirm all production charges (products, decoration, setup) are included in this quote.</span>
      </label>
    </div>

    {problems.length > 0 && <ul className="quote-problems" role="alert">{problems.map(text => <li key={text}>{text}</li>)}</ul>}
    {missing.length > 0 && <div className="quote-callout is-warning" role="alert"><AlertTriangle size={16} aria-hidden="true" />
      <div><p>Before issuing, please:</p><ul>{missing.map(text => <li key={text}>{text}</li>)}</ul></div></div>}
    {reviewError && !missing.length && <ErrorNotice error={reviewError} />}
    <ErrorNotice error={saveMutation.error} />

    {canEdit && <div className="quote-step-actions">
      {cancel && <Action variant="secondary" onClick={cancel} disabled={locked}>Cancel</Action>}
      <Action variant="secondary" onClick={saveOnly} disabled={locked}>
        <Save size={16} aria-hidden="true" />{saveMutation.pending && !reviewing ? 'Saving…' : 'Save details'}
      </Action>
      <Action type="submit" disabled={locked || !issuer}>
        <FileCheck2 size={16} aria-hidden="true" />{reviewing ? 'Checking…' : 'Review & issue'}
      </Action>
    </div>}
    {!canEdit && <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>You can view this quote but not change it.</p></div>}

    {review && <Dialog title="Review quote" description="This is exactly what the client will get. Check it, then issue."
      size="xl" close={() => setReview(null)} locked={issueMutation.pending || issueMutation.uncertain}>
      <QuoteDocument document={review.document} />
      <ErrorNotice error={issueMutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={() => setReview(null)} disabled={issueMutation.pending}>Back to edit</Action>
        <Action onClick={issue} disabled={issueMutation.pending}>
          {issueMutation.pending ? 'Issuing…' : issueMutation.uncertain ? 'Retry issue' : 'Issue quote'}
        </Action>
      </div>
    </Dialog>}
  </form>
}

function ChargeFields({ label, prefix, form, update, disabled }) {
  const kind = form[`${prefix}Kind`]
  return <fieldset className="quote-fieldset">
    <legend>{label}</legend>
    <Field label={`${label} choice`} value={kind} disabled={disabled} onChange={event => update(`${prefix}Kind`, event.target.value)}>
      {chargeChoices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </Field>
    {kind === 'supplied_amount' && <Field label={`${label} amount (USD)`} inputMode="decimal" placeholder="0.00" value={form[`${prefix}Amount`]}
      disabled={disabled} onChange={event => update(`${prefix}Amount`, event.target.value)} />}
    {kind !== 'unknown' && <Field label={kind === 'explicitly_excluded' ? `${label} note (shown to client)` : `${label} note (optional)`}
      value={form[`${prefix}Note`]} maxLength={300} disabled={disabled}
      placeholder={kind === 'explicitly_excluded' ? `${label} billed separately` : ''}
      onChange={event => update(`${prefix}Note`, event.target.value)} />}
  </fieldset>
}

function addressLabel(address) {
  const postal = address.address || {}
  return [address.label || address.companyName, postal.line1, postal.city, postal.postalCode].filter(Boolean).join(', ')
}
