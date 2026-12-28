import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, Eye, FileText, Info, Link2, Link2Off, Mail, Pencil, RotateCcw, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { ApiError } from '../../../services/api'
import { mutate } from '../../../services/workspace'
import {
  clientAddressesPath, clientContactsPath, clientPath, issuedQuotesPath, previewQuote, reopenQuoteRequest, saveQuotePreparationRequest,
  shareQuoteLinkRequest, startQuoteRequest, turnOffClientLinkRequest, withdrawQuoteRequest,
} from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { TextLink } from '../../common/TextLink'
import { termsDueText } from '../../clients/clientText'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { useUnsavedChanges } from '../journey/journeyGuard'
import { quoteIsOutdated } from '../journey/journeySteps'
import { QuoteSummary } from './CustomerQuoteStep'
import { HistoryPanel } from './HistoryPanel'
import { PdfButton } from './IssuedQuoteCard'
import { QuoteDocument } from './QuoteDocument'
import { ReasonDialog } from './ReasonDialog'
import { SendQuoteDialog } from './SendQuoteDialog'
import { quoteLinkError } from './clientLink'
import { formatMoney } from './money'
import {
  EXEMPT_NOTE, buildPreparation, checkFormFields, formFromPreparation, issuerVersions, preparationPins, quoteBlockerMessages, statusTone,
  validityLabel, withClientDefaults,
} from './quoteForm'

const AUTOSAVE_MS = 900
const DEFAULT_VALID_DAYS = 30
const statusWords = { unissued: 'Draft', active: 'With your client', expired: 'Expired', withdrawn: 'Withdrawn' }

/**
 * The quote: client details, tax, delivery and terms. It saves by itself while you type.
 * Sharing it (copying the client link or sending it by email) is what makes it final:
 * it gets its number and the client can approve it. There is no separate "finalize".
 *   saved(message)     the quote changed for everyone: say so and reload the steps
 *   quoteSaved(data)   a save answered: keep its new revisions without reading again
 */
export function QuoteStep({
  reference, project, lines, goods, decoration, draft, draftReady, quoteData, canEdit, ordered, revising = false,
  saved, quoteSaved, refreshQuote, goToProducts, goToOrders,
}) {
  const workspace = useWorkspace()
  const { quote, issued } = quoteData
  const outdated = !ordered && quoteIsOutdated(quoteData, draft)
  // Saved changes the client doesn't have yet: they keep the shared version until the next share.
  const waiting = Boolean(issued && quote.changedSinceIssue)
  const [editing, setEditing] = useState(!issued || outdated || waiting)
  const [sending, setSending] = useState(null) // { target, recipient } for "Send by email"
  const canSend = canEdit && workspace.can('mail.view') && workspace.canWrite('mail.add')

  function sent(result) {
    setSending(null)
    const number = result.quote.quoteNumber
    saved(result.email.queued
      ? `Quote ${number} is on its way to your client. You’ll find the email under the Email tab.`
      : `Quote ${number} is ready, but the email wasn’t sent. Copy the client link, or try the email again.`)
  }

  return <section className="quote-step" aria-label="Customer quote">
    {issued && <SharedQuote reference={reference} quote={quote} issued={issued} canEdit={canEdit} canSend={canSend} waiting={waiting}
      changed={saved} goToOrders={goToOrders}
      send={() => setSending({ target: { issuedRevisionId: issued.issuedRevisionId }, recipient: issued.document.customer?.contact })} />}

    {issued && !editing && canEdit && <div className="quote-step-actions">
      <Action variant="text-button" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden="true" />Change the quote</Action>
    </div>}

    {!draftReady && !ordered && editing && <div className="quote-callout is-warning">
      <AlertTriangle size={16} aria-hidden="true" />
      <p>Your products or prices changed. Go to Products and click “See the quote” to update the total.</p>
      <Action variant="text-button" onClick={goToProducts}>Go to products</Action>
    </div>}

    {editing && draftReady && <QuoteFormLoader reference={reference} project={project} lines={lines} goods={goods} decoration={decoration} draft={draft}
      quoteData={quoteData} canEdit={canEdit} canSend={canSend} revising={revising} saved={saved} quoteSaved={quoteSaved} refreshQuote={refreshQuote}
      send={setSending} close={issued && !outdated && !waiting ? () => setEditing(false) : null} />}

    {quote?.quoteNumber && <HistoryPanel path={issuedQuotesPath(workspace.base, reference)} title="Earlier versions"
      describe={item => `${item.quoteNumber} · version ${item.issuedRevision}`} />}

    {sending && <SendQuoteDialog reference={reference} project={project} target={sending.target} recipient={sending.recipient}
      close={() => setSending(null)} done={sent} />}
  </section>
}

// ---------- The shared quote ----------

/** The version the client has: its number, total, link, PDF and email. */
function SharedQuote({ reference, quote, issued, canEdit, canSend, waiting, changed, goToOrders, send }) {
  const workspace = useWorkspace()
  const link = useClientLink(reference)
  const [dialog, setDialog] = useState(null) // 'withdraw' | 'reopen'
  const [showDocument, setShowDocument] = useState(false)
  const status = quote.status
  const active = status === 'active'
  const document = issued.document

  return <section className="quote-issued quote-shared" aria-label="Shared quote">
    <div className="quote-issued-head">
      <div>
        <span className="muted">Quote · version {document.issuedRevision}</span>
        <h3>{quote.quoteNumber}</h3>
      </div>
      <Badge tone={statusTone(status)}>{statusWords[status] || status}</Badge>
    </div>

    <dl className="quote-summary-grid">
      <div><dt>{document.quotedChargesTotal ? 'Quote total' : 'Quoted charges'}</dt>
        <dd>{formatMoney(document.quotedChargesTotal || document.knownQuotedCharges)}</dd></div>
      <div><dt>Valid until</dt><dd>{validityLabel(issued.effectiveValidity || document.validity)}</dd></div>
      <div><dt>Client</dt><dd>{document.customer?.name}</dd></div>
    </dl>

    {waiting && active && <div className="quote-callout is-warning">
      <AlertTriangle size={16} aria-hidden="true" />
      <p>You changed this quote after sharing it. Your client still has version {document.issuedRevision}. Share it again below to send them the new one.</p>
    </div>}

    <div className="quote-step-actions">
      {active && canEdit && <Action disabled={link.busy} onClick={() => link.share({ issuedRevisionId: issued.issuedRevisionId })}>
        {link.copied ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
        {link.creating ? 'Getting the link…' : link.copied ? 'Link copied' : 'Copy client link'}
      </Action>}
      {active && canSend && <Action variant="secondary" onClick={send}><Mail size={16} aria-hidden="true" />Send by email</Action>}
      {active && <PdfButton reference={reference} issued={issued} variant="secondary" />}
      <Action variant="text-button" onClick={() => setShowDocument(value => !value)} aria-expanded={showDocument}>
        <FileText size={16} aria-hidden="true" />{showDocument ? 'Hide quote' : 'View quote'}
      </Action>
      {canEdit && status === 'expired' && <Action variant="secondary" onClick={() => setDialog('reopen')}>
        <RotateCcw size={16} aria-hidden="true" />Reopen quote
      </Action>}
      {canEdit && (active || status === 'expired') && <Action variant="text-button" className="project-line-remove" onClick={() => setDialog('withdraw')}>
        <XCircle size={16} aria-hidden="true" />Withdraw
      </Action>}
    </div>

    <ClientLinkRow link={link} />
    {active && goToOrders && !link.url && <p className="muted quote-issued-hint">
      Your client can approve it with the link, by themselves. If they tell you “yes” another way, <button type="button" className="quote-so-far-link" onClick={goToOrders}>record their approval</button>.
    </p>}
    {status === 'withdrawn' && <p className="muted">This quote was withdrawn. Change it and share it again if your client still needs one.</p>}
    {status === 'expired' && <p className="muted">This quote has expired. Reopen it with a new date, or change it and share it again.</p>}
    {showDocument && <QuoteDocument document={document} validity={issued.effectiveValidity} />}

    {dialog === 'withdraw' && <ReasonDialog title="Withdraw quote?" actionLabel="Withdraw quote"
      description={`${quote.quoteNumber} will no longer be valid for the client.`}
      buildRequest={reason => withdrawQuoteRequest(workspace.base, reference, quote.quoteRevision, issued.issuedRevisionId, reason)}
      close={() => setDialog(null)} done={() => { setDialog(null); changed('Quote withdrawn.') }} />}
    {dialog === 'reopen' && <ReasonDialog title="Reopen quote" actionLabel="Reopen quote" askForDate
      description="Same quote number and prices, with a new valid-until date."
      buildRequest={(reason, validity) => reopenQuoteRequest(workspace.base, reference, quote.quoteRevision, issued.issuedRevisionId, reason, validity)}
      close={() => setDialog(null)} done={() => { setDialog(null); changed('Quote reopened.') }} />}
  </section>
}

/**
 * The client's private link: they see the quote, approve it with a code sent to their email,
 * or ask for changes. Asking again returns the same working link, so copying is always safe.
 */
function useClientLink(reference) {
  const workspace = useWorkspace()
  const create = useMutation()
  const turnOff = useMutation()
  const [link, setLink] = useState(null)
  const [copied, setCopied] = useState(false)

  async function share(target) {
    const result = await create.run(...shareQuoteLinkRequest(workspace.base, reference, target))
    if (!result) return null
    setLink(result.data)
    const done = await copyText(result.data.url)
    setCopied(done)
    return { ...result.data, copied: done }
  }

  async function stop() {
    const result = await turnOff.run(...turnOffClientLinkRequest(workspace.base, reference, link))
    if (!result) return
    setLink({ ...link, ...result.data, url: null, revoked: true })
    setCopied(false)
  }

  async function copyAgain() {
    setCopied(await copyText(link.url))
  }

  return {
    share, stop, copyAgain, copied, creating: create.pending, busy: create.pending || turnOff.pending,
    url: link && !link.revoked ? link.url : null, expiresAt: link?.expiresAt, revoked: Boolean(link?.revoked),
    error: quoteLinkError(create.error || turnOff.error),
  }
}

function ClientLinkRow({ link }) {
  return <>
    {link.url && <div className="quote-client-link">
      <div className="quote-client-link-row">
        <Field className="quote-client-link-field" label="Client link" value={link.url} readOnly onFocus={event => event.target.select()} />
        <Action variant="secondary" onClick={link.copyAgain}>{link.copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{link.copied ? 'Copied' : 'Copy'}</Action>
        <Action variant="text-button" className="project-line-remove" disabled={link.busy} onClick={link.stop}><Link2Off size={16} aria-hidden="true" />Turn off</Action>
      </div>
      <p className="muted quote-client-link-note" role="status">
        {link.copied ? 'Copied. Paste it in a message to your client. ' : 'Copy the link and send it to your client. '}
        They approve with a code sent to their email, no login needed. Works until {dateLabel(link.expiresAt)}.
      </p>
    </div>}
    {link.revoked && <p className="muted quote-client-link-note" role="status">The link is off. Your client can’t open it any more.</p>}
    <ErrorNotice error={link.error} />
  </>
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

// ---------- The form ----------

// Load the client's addresses and contacts, and start the quote if it was never saved:
// the server then proposes the billing address, contact, terms, tax choice and validity.
function QuoteFormLoader(props) {
  const workspace = useWorkspace()
  const { project, reference, lines, draft, quoteData, canEdit, quoteSaved } = props
  const client = useResource(clientPath(workspace.base, project.clientId))
  const billing = useResource(clientAddressesPath(workspace.base, project.clientId, 'billing'))
  const shipping = useResource(clientAddressesPath(workspace.base, project.clientId, 'shipping'))
  const canSeeContacts = workspace.can('contacts.view')
  const contacts = useResource(canSeeContacts ? clientContactsPath(workspace.base, project.clientId) : null)
  const loading = client.loading || billing.loading || shipping.loading || contacts.loading

  const issuer = issuerVersions(quoteData)
  const started = useRef(false)
  const [start, setStart] = useState({ fresh: false, failed: false })
  const needsStart = canEdit && !quoteData.quote && Boolean(client.data) && !start.failed
  useEffect(() => {
    if (!needsStart || loading || started.current) return
    started.current = true
    const pins = preparationPins({ project, setRevision: lines.setRevision, draft, client: client.data, issuer })
    mutate(...startQuoteRequest(workspace.base, reference, pins))
      .then(result => {
        setStart({ fresh: true, failed: false })
        quoteSaved(result)
      })
      // The form still works without the server's suggestions.
      .catch(() => setStart({ fresh: false, failed: true }))
  }, [needsStart, loading, project, lines.setRevision, draft, client.data, issuer, workspace.base, reference, quoteSaved])

  if (loading || needsStart) return <ListSkeleton variant="list" label={needsStart ? 'Preparing your quote…' : 'Loading client details…'} />
  return <QuoteForm {...props} client={client} billing={billing} shipping={shipping} contacts={contacts} canSeeContacts={canSeeContacts}
    issuer={issuer} fresh={start.fresh || !quoteData.quote} />
}

function QuoteForm({
  reference, project, lines, goods, decoration, draft, quoteData, canEdit, canSend, revising, saved, quoteSaved, refreshQuote, send, close,
  client, billing, shipping, contacts, canSeeContacts, issuer, fresh,
}) {
  const workspace = useWorkspace()
  const quote = quoteData.quote
  const link = useClientLink(reference)
  const billingOptions = billing.data?.items || []
  const shippingOptions = shipping.data?.items || []
  const contactItems = contacts.data?.items || []
  const [initial] = useState(() => startingForm(quote?.preparation, { fresh, billingOptions, shippingOptions, contactItems, project, client: client.data }))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  // What the server has. A quote the server never saved always counts as unsaved.
  const [savedJson, setSavedJson] = useState(() => (quote ? JSON.stringify(formFromPreparation(quote.preparation)) : ''))
  const [saving, setSaving] = useState({ pending: false, error: null })
  const [working, setWorking] = useState('') // 'preview' | 'link' | 'send'
  const [preview, setPreview] = useState(null) // { document, previewDigest, quoteRevision }
  const [problem, setProblem] = useState(null) // the last preview or share that failed

  const formJson = JSON.stringify(form)
  const dirty = formJson !== savedJson
  const saveable = Object.keys(checkFormFields(form)).length === 0
  const locked = !canEdit || Boolean(working)
  const termsFromClient = Boolean(form.paymentTerms) && form.customerTerms.trim() === form.paymentTerms.label.trim()
  // Typed values that can't be saved yet (a half-typed amount) would be lost when leaving.
  useUnsavedChanges(canEdit && dirty && !saveable)

  function patch(values) {
    setForm(current => ({ ...current, ...values }))
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in values))))
    setSaving(current => (current.error ? { ...current, error: null } : current))
    setProblem(null)
  }
  const update = (field, value) => patch({ [field]: value })

  // ---------- Saving ----------

  // One save at a time; each names the revision the save before it returned.
  const live = useRef({ revision: quote?.quoteRevision ?? 0, savedJson, chain: Promise.resolve(), save: null, form, dirty, saveable })
  useEffect(() => {
    Object.assign(live.current, {
      revision: Math.max(live.current.revision, quote?.quoteRevision ?? 0), form, dirty, saveable, save: saveForm,
    })
  })

  function saveForm(values) {
    const run = async () => {
      const json = JSON.stringify(values)
      const state = live.current
      if (json === state.savedJson && state.revision > 0) return state.revision
      setSaving({ pending: true, error: null })
      try {
        const preparation = buildPreparation(values, {
          project, setRevision: lines.setRevision, draft, client: client.data, issuer,
          addresses: [...billingOptions, ...shippingOptions], contacts: contactItems,
        })
        const result = await mutate(...saveQuotePreparationRequest(workspace.base, reference, state.revision, preparation))
        state.revision = result.quoteRevision
        state.savedJson = json
        setSavedJson(json)
        setSaving({ pending: false, error: null })
        quoteSaved(result)
        return result.quoteRevision
      } catch (error) {
        setSaving({ pending: false, error })
        return null
      }
    }
    const next = live.current.chain.then(run, run)
    live.current.chain = next
    return next
  }

  // Save by itself a moment after the last change.
  useEffect(() => {
    if (!canEdit || !dirty || !saveable || saving.pending || saving.error || working) return undefined
    const timer = setTimeout(() => live.current.save(form), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [canEdit, dirty, saveable, saving.pending, saving.error, working, form])

  // Leaving the step: save what is typed, so nothing waits behind a button.
  useEffect(() => () => {
    const { form: last, dirty: unsaved, saveable: valid, save } = live.current
    if (canEdit && unsaved && valid) save(last)
  }, [canEdit])

  // Everything a quote needs before the client can see it. Returns the saved revision, or null.
  async function ready() {
    const problems = { ...checkFormFields(form, { forIssue: true, revising }), ...undecidedCharges(form) }
    if (Object.keys(problems).length) {
      setErrors(problems)
      return null
    }
    setProblem(null)
    return saveForm(form)
  }

  // ---------- Preview and share ----------

  async function openPreview() {
    setWorking('preview')
    const revision = await ready()
    if (revision !== null) {
      try {
        setPreview(await previewQuote(workspace.base, reference, revision))
      } catch (error) {
        showProblem(error)
      }
    }
    setWorking('')
  }

  // The preview the user is looking at, when there is one: the client gets exactly that.
  const targetFor = revision => (preview?.quoteRevision === revision && preview.previewDigest
    ? { expectedQuoteRevision: revision, expectedPreviewDigest: preview.previewDigest } : { expectedQuoteRevision: revision })

  async function copyLink() {
    setWorking('link')
    const revision = await ready()
    const shared = revision === null ? null : await link.share(targetFor(revision))
    setWorking('')
    if (!shared) return
    setPreview(null)
    saved(shared.copied
      ? `Quote ${shared.quote.quoteNumber} is ready and its link is copied. Paste it in a message to your client.`
      : `Quote ${shared.quote.quoteNumber} is ready. Click “Copy client link” to get its link.`)
  }

  async function sendByEmail() {
    setWorking('send')
    const revision = await ready()
    setWorking('')
    if (revision === null) return
    const contact = contactItems.find(item => item._id === form.contactId)
    send({ target: targetFor(revision), recipient: contact ? { name: contact.name, email: contact.email } : null })
    setPreview(null)
  }

  // The quote changed somewhere else (or a detail is missing): read it again so the next try can work.
  function showProblem(error) {
    setProblem(error)
    if (error?.status === 409 && !error.fields?.length) refreshQuote().catch(() => {})
  }

  const shareError = link.error || problem
  const missing = quoteBlockerMessages(shareError?.fields)
  const hasErrors = Object.values(errors).some(Boolean)
  const actions = <>
    {canSend && <Action variant="secondary" onClick={sendByEmail} disabled={locked}><Mail size={16} aria-hidden="true" />Send by email</Action>}
    <Action onClick={copyLink} disabled={locked}>
      <Link2 size={16} aria-hidden="true" />{working === 'link' ? 'Getting the link…' : 'Copy client link'}
    </Action>
  </>

  return <form className="quote-prepare" noValidate onSubmit={event => { event.preventDefault(); openPreview() }}>
    <div className="quote-prepare-main">
      <ErrorNotice error={client.error} retry={client.reload} />
      <ErrorNotice error={billing.error} retry={billing.reload} />
      {!issuer && <div className="quote-callout is-warning">
        <AlertTriangle size={16} aria-hidden="true" />
        <p>Your company setup isn’t finished, so quotes can’t be shared yet. Finish company setup first.</p>
      </div>}

      {revising && <Field className="quote-change-reason" label="Why are you changing the quote?" value={form.changeReason} required maxLength={500}
        disabled={locked} placeholder="e.g. Client asked for 50 more shirts" hint="Saved with the new version, so everyone can see what changed."
        error={errors.changeReason} onChange={event => update('changeReason', event.target.value)} />}

      <fieldset className="quote-section">
        <legend>Who is it for?</legend>
        {!billingOptions.length && <div className="quote-callout is-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <p>This client has no billing address yet. <TextLink to={`/app/clients/${project.clientId}?tab=addresses&add=billing`}>Add a billing address</TextLink>, then come back.</p>
        </div>}
        <div className="quote-form-grid quote-form-grid-three">
          <Field label="Billing address" value={form.billingAddressId} required disabled={locked} error={errors.billingAddressId}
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
          {canSeeContacts && <Field label="Contact" value={form.contactId} disabled={locked} error={errors.contactId}
            hint="They get the approval link." onChange={event => update('contactId', event.target.value)}>
            <option value="">No contact</option>
            {contactItems.map(contact => <option key={contact._id} value={contact._id}>{contact.name}</option>)}
          </Field>}
        </div>
      </fieldset>

      <fieldset className="quote-section">
        <legend>Tax and delivery</legend>
        <div className="quote-charges">
          <ChargePicker label="Tax" prefix="tax" form={form} errors={errors} patch={patch} disabled={locked}
            hint={client.data?.taxExempt ? 'This client is tax exempt.' : undefined} />
          <ChargePicker label="Freight" prefix="freight" form={form} errors={errors} patch={patch} disabled={locked} hint="Delivery or shipping." />
        </div>
      </fieldset>

      <fieldset className="quote-section">
        <legend>Terms</legend>
        <div className="quote-form-grid">
          <Field label="Valid until" type="date" value={form.validUntil} required disabled={locked} error={errors.validUntil}
            min={new Date().toISOString().slice(0, 10)} hint="The quote expires at the end of this day."
            onChange={event => update('validUntil', event.target.value)} />
          <label className="quote-textarea is-wide">
            <span>Payment and delivery terms <small className="muted">Optional</small></span>
            <textarea rows={2} value={form.customerTerms} disabled={locked} aria-invalid={Boolean(errors.customerTerms) || undefined}
              placeholder="e.g. 50% deposit on order, balance on delivery."
              onChange={event => update('customerTerms', event.target.value)} />
            {errors.customerTerms && <small className="field-error" role="alert">{errors.customerTerms}</small>}
            {!errors.customerTerms && termsFromClient && <small className="muted quote-terms-source">
              The client’s payment terms. {termsDueText(form.paymentTerms.days)}
            </small>}
            {!errors.customerTerms && !termsFromClient && form.paymentTerms && form.customerTerms.trim() && <small className="muted quote-terms-source">
              Changed from the client’s terms, so invoices won’t set their due date by themselves.
            </small>}
          </label>
        </div>
      </fieldset>

      <label className={errors.productionChargesComplete ? 'quote-check quote-confirm has-error' : 'quote-check quote-confirm'}>
        <input type="checkbox" checked={form.productionChargesComplete} disabled={locked}
          onChange={event => update('productionChargesComplete', event.target.checked)} />
        <span>
          All production charges (products, printing and embroidery, setup) are in this quote.
          {errors.productionChargesComplete && <small className="field-error" role="alert">{errors.productionChargesComplete}</small>}
        </span>
      </label>

      {hasErrors && <p className="field-error quote-form-summary" role="alert">Please fix the highlighted fields.</p>}
      {missing.length > 0 && <div className="quote-callout is-warning" role="alert">
        <AlertTriangle size={16} aria-hidden="true" />
        <div>
          <p>Before your client can see it, please:</p>
          <ul>{missing.map(text => <li key={text}>{text}</li>)}</ul>
        </div>
      </div>}
      {!preview && !missing.length && <ErrorNotice error={shareProblem(shareError)} />}
      <ErrorNotice error={saving.error} retry={saving.error?.status === 409 ? () => refreshQuote().catch(() => {}) : undefined} />

      {canEdit && <div className="quote-step-actions quote-prepare-actions">
        <span className="quote-save-state muted" role="status">
          {saving.pending ? 'Saving…' : dirty ? (saveable ? '' : 'Not saved yet') : quote ? <><Check size={14} aria-hidden="true" />Saved</> : ''}
        </span>
        {close && <Action variant="text-button" onClick={close} disabled={locked}>Close</Action>}
        <Action variant="secondary" type="submit" disabled={locked || !issuer}>
          <Eye size={16} aria-hidden="true" />{working === 'preview' ? 'Preparing…' : 'Preview'}
        </Action>
        {issuer && actions}
      </div>}
      {!canEdit && <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>You can view this quote but not change it.</p></div>}
    </div>

    <QuoteSummary reference={reference} project={project} lines={lines} goods={goods} decoration={decoration} draft={draft} form={form}
      note="Click “Preview” to see exactly what your client gets." />

    {preview && <Dialog title="This is what your client will see" size="xl" close={() => setPreview(null)} locked={Boolean(working)}
      description="Nothing has been sent yet. Share it when it looks right: your client can then approve it online.">
      <QuoteDocument document={preview.document} />
      {missing.length > 0
        ? <div className="quote-callout is-warning" role="alert"><AlertTriangle size={16} aria-hidden="true" /><p>Something is still missing. Go back to edit to see what.</p></div>
        : <ErrorNotice error={shareProblem(shareError)} />}
      <div className="dialog-footer">
        <Action variant="text-button" onClick={() => setPreview(null)} disabled={Boolean(working)}>Back to edit</Action>
        {actions}
      </div>
    </Dialog>}
  </form>
}

const chargeOptions = [
  { value: 'supplied_amount', label: 'Add an amount' },
  { value: 'exempt', label: 'Tax exempt', taxOnly: true },
  { value: 'explicitly_excluded', label: 'Not in this quote' },
]

/** Tax or freight: one tap to choose, and the note your client sees is filled in for you. */
function ChargePicker({ label, prefix, form, errors, patch, disabled, hint }) {
  const id = useId()
  const kind = form[`${prefix}Kind`]
  const note = form[`${prefix}Note`]
  const defaults = { explicitly_excluded: `${label} billed separately`, exempt: EXEMPT_NOTE, supplied_amount: '' }
  const wasDefault = !note.trim() || Object.values(defaults).includes(note.trim())

  function choose(value) {
    // Keep a note the user wrote; replace the one we filled in for another choice.
    patch({ [`${prefix}Kind`]: value, ...(wasDefault ? { [`${prefix}Note`]: defaults[value] } : {}) })
  }

  return <div className="quote-charge" role="group" aria-labelledby={id}>
    <div className="quote-charge-head">
      <strong id={id}>{label}</strong>
      {hint && <small className="muted">{hint}</small>}
    </div>
    <div className="quote-charge-pills" role="radiogroup" aria-label={`${label} choice`}>
      {chargeOptions.filter(option => !option.taxOnly || prefix === 'tax').map(option => <button key={option.value} type="button" role="radio"
        className={kind === option.value ? 'quote-charge-pill is-checked' : 'quote-charge-pill'} aria-checked={kind === option.value}
        disabled={disabled} onClick={() => choose(option.value)}>
        {option.label}
      </button>)}
    </div>
    {errors[`${prefix}Kind`] && <small className="field-error" role="alert">{errors[`${prefix}Kind`]}</small>}
    {kind !== 'unknown' && <div className="quote-charge-fields">
      {kind === 'supplied_amount' && <Field label={`${label} amount (USD)`} inputMode="decimal" placeholder="0.00" value={form[`${prefix}Amount`]}
        disabled={disabled} error={errors[`${prefix}Amount`]} onChange={event => patch({ [`${prefix}Amount`]: event.target.value })} />}
      <Field label={kind === 'explicitly_excluded' ? `${label} note (shown to client)` : `${label} note (optional)`} value={note} maxLength={300}
        disabled={disabled} error={errors[`${prefix}Note`]} onChange={event => patch({ [`${prefix}Note`]: event.target.value })} />
    </div>}
  </div>
}

// ---------- plain helpers ----------

function addressLabel(address) {
  const postal = address.address || {}
  return [address.label || address.companyName, postal.line1, postal.city, postal.postalCode].filter(Boolean).join(', ')
}

// A client can't be shown "not decided yet": each charge needs an amount or a clear "not in this quote".
function undecidedCharges(form) {
  const problems = {}
  if (form.taxKind === 'unknown') problems.taxKind = 'Choose how tax is handled.'
  if (form.freightKind === 'unknown') problems.freightKind = 'Choose how freight is handled.'
  return problems
}

// Plain words for the reasons a quote can't be shared right now.
const shareMessages = {
  QUOTE_RECIPIENT_EMAIL_REQUIRED: 'Choose a contact with an email address: your client approves with a code sent there. Or send the quote by email instead.',
  QUOTE_REVIEW_CHANGED: 'The quote changed after this preview. Preview it again to see the latest.',
  QUOTE_CHANGED: 'This quote was changed somewhere else. We loaded the latest version. Check it and try again.',
  QUOTE_ISSUER_CHANGED: 'Your company details changed. Try again to use the latest ones.',
  QUOTE_CUSTOMER_CHANGED: 'The client’s details changed. Check the addresses and contact, then try again.',
  QUOTE_DRAFT_CHANGED: 'The products or prices changed. Go to Products and click “See the quote”, then try again.',
  QUOTE_SOURCE_CHANGED: 'A price changed since the total was worked out. Go to Products and click “See the quote”, then try again.',
  QUOTE_VALIDITY_EXPIRED: 'The valid-until date has passed. Choose a later date.',
  QUOTE_CUSTOMER_PREVIEW_DISABLED: 'Client links aren’t switched on for this server yet. Send the quote by email instead.',
  PROJECT_COMMERCIAL_LOCKED: 'This quote is approved. Open it for changes first (on the Products step).',
}

function shareProblem(error) {
  if (!error) return null
  const text = shareMessages[error.code]
  return text ? new ApiError(text, { status: error.status, code: error.code, requestId: error.requestId }) : error
}

// The saved form. A quote that was just started also gets sensible choices for anything
// the server couldn't suggest: the only complete address, the project's contact, 30 days.
function startingForm(preparation, { fresh, billingOptions, shippingOptions, contactItems, project, client }) {
  const form = preparation ? formFromPreparation(preparation) : withClientDefaults(formFromPreparation({}), client)
  if (!fresh) return form
  const onlyComplete = list => {
    const complete = list.filter(address => address.readiness?.complete)
    return complete.length === 1 ? complete[0].id : ''
  }
  const validUntil = new Date()
  validUntil.setDate(validUntil.getDate() + DEFAULT_VALID_DAYS)
  const pad = value => String(value).padStart(2, '0')
  return {
    ...form,
    billingAddressId: form.billingAddressId || onlyComplete(billingOptions),
    shippingAddressId: form.shippingAddressId || onlyComplete(shippingOptions),
    contactId: form.contactId || (contactItems.some(contact => contact._id === project.contactId) ? project.contactId : ''),
    validUntil: form.validUntil || `${validUntil.getFullYear()}-${pad(validUntil.getMonth() + 1)}-${pad(validUntil.getDate())}`,
  }
}
