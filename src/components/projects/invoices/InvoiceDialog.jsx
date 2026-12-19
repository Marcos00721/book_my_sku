import { useEffect, useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { readData } from '../../../services/workspace'
import {
  clientContactsPath, createInvoiceRequest, issueInvoiceRequest, readInvoice, salesOrderPath, updateInvoiceRequest,
} from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { InvoiceDocument } from './InvoiceDocument'
import {
  addDays, chargeTitle, friendlyInvoiceError, invoiceBlockerText, normalizeAmount, optionText, orderDocument, orderIsActive, orderSource, todayIso,
} from './invoiceHelpers'

const key = (line, selection) => `${line}:${selection}`

/**
 * Create or edit an invoice in two simple steps:
 *   1) pick what to bill (products, charges, dates),
 *   2) check the invoice and issue it.
 * Saving step 1 keeps a draft, so the user can stop and come back later.
 */
export function InvoiceDialog({ reference, orders, invoices, draftId: initialDraftId, startWithReview = false, close, saved, done }) {
  const workspace = useWorkspace()
  const save = useMutation()
  const issue = useMutation()
  const canEdit = workspace.canWrite('invoices.edit')

  const [draft, setDraft] = useState(initialDraftId ? { draftId: initialDraftId } : null)
  // New invoices start from the first order; a draft always keeps its own order.
  const [orderId, setOrderId] = useState(initialDraftId ? null : orders[0]?._id || null)
  // Keep the list we opened with, so reloading the page list never resets this form.
  const [invoiceList] = useState(invoices)
  const [context, setContext] = useState(null) // order, document, what was billed before, contacts
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [savedBody, setSavedBody] = useState(null)
  const [problem, setProblem] = useState('')
  const [step, setStep] = useState('form')
  const [review, setReview] = useState(null)
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [reloadToken, setReloadToken] = useState(0)

  // Load the draft (when editing), the sales order and what was billed before.
  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoadError(null)
      try {
        const detail = initialDraftId ? await readInvoice(workspace.base, reference, initialDraftId) : null
        const targetOrder = detail ? detail.source.orderId : orderId
        if (!targetOrder) return
        const next = await loadContext(workspace.base, reference, targetOrder, invoiceList, initialDraftId)
        if (cancelled) return
        const start = initialForm(next, detail)
        setContext(next)
        setForm(start)
        setBaseline(JSON.stringify(buildBody(next, start)))
        if (detail) setDraft({ draftId: detail.draftId, revision: detail.revision })
        if (detail && startWithReview) {
          setReview(detail)
          setStep('review')
        }
      } catch (error) {
        if (!cancelled) setLoadError(friendlyInvoiceError(error))
      }
    }
    load()
    return () => { cancelled = true }
  }, [workspace.base, reference, orderId, initialDraftId, invoiceList, startWithReview, reloadToken])

  const busy = save.pending || save.uncertain || issue.pending || issue.uncertain || reviewing
  const dirty = Boolean(form && (savedBody ?? baseline) !== JSON.stringify(buildBody(context, form)))

  function update(patch) {
    setForm(current => ({ ...current, ...patch }))
    setProblem('')
  }

  async function openReview(targetDraftId) {
    setReviewing(true)
    setReviewError(null)
    try {
      const detail = await readInvoice(workspace.base, reference, targetDraftId)
      setDraft({ draftId: detail.draftId, revision: detail.revision })
      setReview(detail)
      setStep('review')
    } catch (error) {
      setReviewError(friendlyInvoiceError(error))
    } finally {
      setReviewing(false)
    }
  }

  async function saveAndReview(event) {
    event.preventDefault()
    const message = validate(context, form)
    if (message) return setProblem(message)
    const body = buildBody(context, form)
    const text = JSON.stringify(body)
    let current = draft
    if (!current?.revision || text !== savedBody) {
      const request = current?.revision
        ? updateInvoiceRequest(workspace.base, reference, current.draftId, current.revision, body)
        : createInvoiceRequest(workspace.base, reference, body)
      const response = await save.run(...request)
      if (!response) return
      current = response.data
      setDraft(current)
      setSavedBody(text)
      saved?.()
    }
    await openReview(current.draftId)
  }

  async function issueNow() {
    const response = await issue.run(...issueInvoiceRequest(workspace.base, reference, review))
    if (response) done(response.data)
  }

  const title = review?.status === 'issued' ? 'Invoice' : draft ? 'Draft invoice' : 'Create invoice'

  if (loadError) {
    return <Dialog title={title} size="md" close={close}>
      <ErrorNotice error={loadError} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close}>Close</Action>
        <Action onClick={() => setReloadToken(value => value + 1)}>Try again</Action>
      </div>
    </Dialog>
  }

  if (!context || !form) {
    return <Dialog title={title} size="lg" close={close}><ListSkeleton variant="list" label="Loading the order…" /></Dialog>
  }

  // ---------- Step 2: check and issue ----------
  if (step === 'review' && review) {
    const preview = previewFromReview(review, context.document)
    const blockers = review.blockers || []
    return <Dialog title="Check the invoice" size="xl" close={close} locked={issue.pending || issue.uncertain}
      description={blockers.length ? 'A few things need fixing before this invoice can be issued.' : 'This is exactly what the client will be billed.'}>
      {blockers.length > 0 && <div className="quote-callout is-warning" role="status"><AlertTriangle size={16} aria-hidden="true" />
        <div><p><strong>Before you can issue</strong></p>
          <ul>{blockers.map(blocker => <li key={blocker.code || blocker}>{invoiceBlockerText(blocker)}</li>)}</ul></div>
      </div>}
      <InvoiceDocument invoice={preview} draft />
      {blockers.length === 0 && <div className="quote-callout"><Info size={16} aria-hidden="true" />
        <p>Issuing gives this invoice its number and locks it. It doesn’t email the client or take a payment.</p></div>}
      <ErrorNotice error={friendlyInvoiceError(issue.error)} />
      <div className="dialog-footer">
        {canEdit && <Action variant="secondary" onClick={() => { setStep('form'); issue.reset() }} disabled={issue.pending || issue.uncertain}>Back to edit</Action>}
        <Action variant="secondary" onClick={close} disabled={issue.pending || issue.uncertain}>{canEdit ? 'Save draft and close' : 'Close'}</Action>
        {canEdit && <Action onClick={issueNow} disabled={issue.pending || !review.issueAllowed}>
          {issue.pending ? 'Issuing…' : issue.uncertain ? 'Retry issue' : 'Issue invoice'}
        </Action>}
      </div>
    </Dialog>
  }

  // ---------- Step 1: what to bill ----------
  const { document } = context
  const goods = goodsRows(context)
  const charges = chargeRows(context)
  const open = goods.filter(row => row.remaining > 0)
  const anyBilled = goods.some(row => row.billed > 0)
  const allChecked = open.length > 0 && open.every(row => form.checked[row.key])
  const order = orders.find(item => item._id === context.order.orderId)
  const terms = orderTerms(document)
  const dues = dueChoices(terms)
  const dueChoice = form.invoiceDate ? dues.find(choice => form.dueDate === addDays(form.invoiceDate, choice.days)) : undefined

  // Moving the invoice date moves a quick-pick due date with it (Net 30 stays Net 30).
  // A due date the user typed by hand stays as it is.
  function changeInvoiceDate(value) {
    update(dueChoice && value ? { invoiceDate: value, dueDate: addDays(value, dueChoice.days) } : { invoiceDate: value })
  }

  return <Dialog title={title} size="xl" close={close} locked={busy} hasUnsavedChanges={dirty}
    description={order ? `Bill the client for order ${order.orderNumber}. You’ll check everything before it’s issued.` : 'Choose what to bill.'}>
    <form onSubmit={saveAndReview} className="project-line-form invoice-form" noValidate>
      {!orderIsActive(context.order) && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>This order was changed or cancelled, so it can’t be invoiced right now.</p></div>}

      {!draft && orders.length > 1 && <Field label="Sales order" value={orderId} disabled={busy}
        onChange={event => { setContext(null); setForm(null); setOrderId(event.target.value) }}>
        {orders.map(item => <option key={item._id} value={item._id}>{item.orderNumber}</option>)}
      </Field>}

      <fieldset className="quote-fieldset">
        <legend>Products</legend>
        <div className="quote-table-wrap">
          <table className="quote-table invoice-pick-table">
            <thead><tr>
              <th scope="col" className="invoice-pick-check">
                <input type="checkbox" aria-label="Bill all products" checked={allChecked} disabled={busy || open.length === 0}
                  onChange={event => update({ checked: Object.fromEntries(open.map(row => [row.key, event.target.checked])) })} />
              </th>
              <th scope="col">Product</th>
              <th scope="col" className="is-number">Ordered</th>
              {anyBilled && <th scope="col" className="is-number">Already billed</th>}
              <th scope="col" className="is-number">Bill now</th>
            </tr></thead>
            <tbody>
              {goods.map(row => <tr key={row.key} className={row.remaining === 0 ? 'is-muted' : ''}>
                <td className="invoice-pick-check">
                  <input type="checkbox" aria-label={`Bill ${row.description}`} checked={Boolean(form.checked[row.key])}
                    disabled={busy || row.remaining === 0}
                    onChange={event => update({ checked: { ...form.checked, [row.key]: event.target.checked } })} />
                </td>
                <td>{row.first && <strong>{row.description}</strong>}<small>{optionText(row.display)}</small></td>
                <td className="is-number">{row.ordered.toLocaleString()}</td>
                {anyBilled && <td className="is-number">{row.billed ? row.billed.toLocaleString() : '—'}</td>}
                <td className="is-number">
                  {row.remaining === 0
                    ? <span className="muted">Fully billed</span>
                    : <input type="number" className="invoice-qty" min={1} max={row.remaining} step={1} inputMode="numeric"
                        aria-label={`Quantity to bill for ${row.description}`} value={form.quantities[row.key] ?? ''}
                        disabled={busy || !form.checked[row.key]}
                        onChange={event => update({ quantities: { ...form.quantities, [row.key]: event.target.value } })} />}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </fieldset>

      {charges.length > 0 && <fieldset className="quote-fieldset">
        <legend>Other charges</legend>
        <ul className="invoice-charge-list">
          {charges.map(charge => <li key={charge.id}>
            <label className="quote-check">
              <input type="checkbox" checked={Boolean(form.charges[charge.id])} disabled={busy || Boolean(charge.billedOn)}
                onChange={event => update({ charges: { ...form.charges, [charge.id]: event.target.checked } })} />
              <span>
                <strong>{chargeTitle(charge)}</strong>
                {charge.billedOn
                  ? <small className="muted">Already billed on {charge.billedOn}</small>
                  : charge.needsAmount
                    ? <small className="muted">Not set on the quote. Enter the amount to bill (0.00 if none).</small>
                    : charge.exempt
                      ? <small className="muted">{exemptText(charge.explanation)}. Set on the approved quote.</small>
                      : charge.explanation && <small className="muted">{charge.explanation}</small>}
              </span>
            </label>
            {charge.needsAmount && !charge.billedOn
              ? <div className="invoice-charge-inputs">
                  <Field label="Amount (USD)" inputMode="decimal" placeholder="0.00" value={form[charge.id].amount} disabled={busy}
                    onChange={event => update({ [charge.id]: { ...form[charge.id], amount: event.target.value } })} />
                  <Field label="Note" placeholder={charge.id === 'tax' ? 'e.g. Sales tax 8.25%' : 'e.g. UPS ground'} value={form[charge.id].explanation} disabled={busy}
                    onChange={event => update({ [charge.id]: { ...form[charge.id], explanation: event.target.value } })} />
                </div>
              : <strong className="invoice-charge-amount">{formatMoney(charge.amount)}</strong>}
          </li>)}
        </ul>
      </fieldset>}

      <fieldset className="quote-fieldset">
        <legend>Dates</legend>
        <div className="quote-form-grid">
          <Field label="Invoice date" type="date" value={form.invoiceDate} required disabled={busy}
            onChange={event => changeInvoiceDate(event.target.value)} />
          <Field label="Due date" type="date" value={form.dueDate} required disabled={busy} min={form.invoiceDate || undefined}
            onChange={event => update({ dueDate: event.target.value })} />
        </div>
        <div className="invoice-due-shortcuts" role="group" aria-label="Quick due dates">
          <span className="muted">Due:</span>
          {dues.map(choice => <button type="button" key={`${choice.days}:${choice.label}`}
            className={choice.client ? 'invoice-chip is-client' : 'invoice-chip'} disabled={busy || !form.invoiceDate}
            aria-pressed={choice === dueChoice}
            aria-label={choice.client ? `${choice.label}, the client’s payment terms` : undefined}
            onClick={() => update({ dueDate: addDays(form.invoiceDate, choice.days) })}>{choice.label}</button>)}
        </div>
        {terms && <p className="invoice-terms-note muted">
          {dueChoice?.client
            ? `Due by the client’s payment terms: ${terms.label}.`
            : form.dueDate
              ? `The client’s payment terms are ${terms.label}. This invoice uses a different due date.`
              : `The client’s payment terms are ${terms.label}.`}
        </p>}
      </fieldset>

      {document.customer?.contact && <ContactChoice context={context} form={form} busy={busy} update={update} />}

      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <ErrorNotice error={friendlyInvoiceError(save.error)} />
      <ErrorNotice error={reviewError} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={busy}>Cancel</Action>
        <Action type="submit" disabled={busy || !orderIsActive(context.order)}>
          {save.pending ? 'Saving…' : reviewing ? 'Checking…' : save.uncertain ? 'Retry save' : 'Next: check invoice'}
        </Action>
      </div>
    </form>
  </Dialog>
}

// The order's contact is copied onto the invoice. We match it to the client's
// current contact so the server can confirm it hasn't changed.
function ContactChoice({ context, form, busy, update }) {
  const frozen = context.document.customer.contact
  const matched = context.contacts.find(item => item._id === form.contactId)
  if (matched && sameContact(matched, frozen)) {
    return <p className="muted invoice-contact">Contact on the invoice: <strong>{frozen.name}</strong></p>
  }
  return <Field label="Client contact" hint={`The order was approved with ${frozen.name}. Choose them again.`} value={form.contactId}
    disabled={busy} onChange={event => update({ contactId: event.target.value })}>
    <option value="">Choose a contact</option>
    {context.contacts.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
  </Field>
}

function sameContact(contact, frozen) {
  return contact.name === frozen.name && (contact.email ?? null) === (frozen.email ?? null) && (contact.jobTitle ?? null) === (frozen.jobTitle ?? null)
}

async function loadContext(base, reference, orderId, invoices, editingDraftId) {
  const order = await readData(salesOrderPath(base, reference, orderId))
  const document = orderDocument(order)
  // Add up what earlier issued invoices for this order already billed.
  const issued = invoices.filter(item => item.status === 'issued' && item.source?.orderId === orderId && item.draftId !== editingDraftId)
  const details = await Promise.all(issued.map(item => readInvoice(base, reference, item.draftId)))
  const billed = new Map()
  const billedCharges = new Map()
  const resolutions = {}
  for (const invoice of details) {
    for (const item of invoice.document?.goods || []) {
      const id = key(item.line, item.selection)
      billed.set(id, (billed.get(id) || 0) + Number(item.quantityEach))
    }
    for (const charge of invoice.document?.charges || []) {
      billedCharges.set(charge.id, invoice.invoiceNumber)
      if (charge.provenance === 'invoice_resolution') resolutions[charge.id] = { amount: charge.amount, explanation: charge.explanation || '' }
    }
  }
  let contacts = []
  if (document.customer?.contact) {
    const list = await readData(clientContactsPath(base, order.clientId)).catch(() => null)
    contacts = list?.items || []
  }
  return { order, document, source: orderSource(order), billed, billedCharges, resolutions, contacts }
}

function goodsRows({ document, billed }) {
  return (document.goods || []).flatMap(line => (line.selections || []).map((selection, index) => {
    const id = key(line.line, selection.selection)
    const ordered = Number(selection.quantityEach)
    const done = billed.get(id) || 0
    return {
      key: id, line: line.line, selection: selection.selection, first: index === 0,
      description: line.description, display: selection,
      ordered, billed: done, remaining: Math.max(0, ordered - done),
    }
  }))
}

function chargeRows({ document, billedCharges, resolutions }) {
  const rows = []
  for (const item of document.decoration || []) {
    if (item.treatment !== 'charge_separately') continue
    const id = `decoration:${item.component}`
    rows.push({ id, kind: 'decoration', description: item.description, amount: item.additionalAmount, billedOn: billedCharges.get(id) })
  }
  for (const name of ['tax', 'freight']) {
    const accepted = document[name]
    const supplied = accepted?.kind === 'supplied_amount'
    // A tax-exempt order bills 0.00 tax. The server fixes it, so we never send an amount.
    const exempt = name === 'tax' && accepted?.kind === 'exempt'
    const earlier = resolutions[name]
    rows.push({
      id: name, kind: name, billedOn: billedCharges.get(name), exempt,
      amount: exempt ? '0.00' : supplied ? accepted.amount : earlier?.amount ?? null,
      explanation: supplied || exempt ? accepted.explanation : earlier?.explanation,
      needsAmount: !supplied && !exempt,
    })
  }
  return rows
}

// "Tax exempt", or "Tax exempt: resale certificate on file".
function exemptText(explanation) {
  const note = (explanation || '').trim()
  if (!note || /exempt/i.test(note)) return note || 'Tax exempt'
  return `Tax exempt: ${note}`
}

// Quick due dates. The client's own payment terms (copied onto the order) come first in line by days.
function dueChoices(terms) {
  const standard = [{ label: 'On receipt', days: 0 }, { label: 'Net 15', days: 15 }, { label: 'Net 30', days: 30 }]
  if (!terms) return standard
  return [...standard.filter(choice => choice.days !== terms.days), { label: terms.label, days: terms.days, client: true }]
    .sort((a, b) => a.days - b.days)
}

function orderTerms(document) {
  const terms = document?.commercialSnapshot?.paymentTerms
  return terms && Number.isInteger(terms.days) && terms.label ? terms : null
}

function initialForm(context, detail) {
  const goods = goodsRows(context)
  const charges = chargeRows(context)
  const selected = new Map((detail?.selections || []).map(item => [key(item.line, item.selection), item.quantityEach]))
  const commercial = detail?.commercial || {}
  const chosen = detail ? new Set(commercial.components || []) : null
  const resolution = name => {
    const saved = commercial[name] || context.resolutions[name]
    return { amount: saved?.amount || '', explanation: saved?.explanation || '' }
  }
  const frozen = context.document.customer?.contact
  const contact = commercial.contact
    ? context.contacts.find(item => item._id === commercial.contact.id)
    : frozen && (context.contacts.find(item => sameContact(item, frozen)) || context.contacts.find(item => item.name === frozen.name))
  const invoiceDate = commercial.invoiceDate || todayIso()
  // A new invoice is due by the client's payment terms when the order has them.
  const terms = orderTerms(context.document)
  const dueDate = commercial.dueDate || (!detail && terms ? addDays(invoiceDate, terms.days) : '')
  return {
    checked: Object.fromEntries(goods.map(row => [row.key, detail ? selected.has(row.key) : row.remaining > 0])),
    quantities: Object.fromEntries(goods.map(row => [row.key, String(selected.get(row.key) ?? row.remaining)])),
    charges: Object.fromEntries(charges.map(row => [row.id, !row.billedOn && (chosen ? chosen.has(row.id) : true)])),
    tax: resolution('tax'),
    freight: resolution('freight'),
    invoiceDate,
    dueDate,
    contactId: contact?._id || '',
  }
}

function validate(context, form) {
  if (!form.invoiceDate || !form.dueDate) return 'Choose the invoice date and the due date.'
  if (form.dueDate < form.invoiceDate) return 'The due date must be on or after the invoice date.'
  const rows = goodsRows(context).filter(row => form.checked[row.key])
  if (!rows.length) return 'Choose at least one product to bill.'
  for (const row of rows) {
    const value = Number(form.quantities[row.key])
    if (!Number.isInteger(value) || value < 1) return `Enter a whole number to bill for ${row.description}.`
    if (value > row.remaining) return `Only ${row.remaining.toLocaleString()} of ${row.description} are left to bill.`
  }
  for (const charge of chargeRows(context)) {
    if (!charge.needsAmount || charge.billedOn) continue
    const label = charge.id === 'tax' ? 'tax' : 'freight'
    if (normalizeAmount(form[charge.id].amount) === null) return `Enter the ${label} amount, like 25.00 (use 0.00 if there is none).`
    if (!form[charge.id].explanation.trim()) return `Add a short note for the ${label}, like “No tax – resale certificate”.`
    if (/[<>]/.test(form[charge.id].explanation)) return 'Please don’t use < or > in notes.'
  }
  if (context.document.customer?.contact) {
    const contact = context.contacts.find(item => item._id === form.contactId)
    if (!contact) return context.contacts.length ? 'Choose the client contact for this invoice.' : 'You need access to client contacts to invoice this order.'
  }
  return ''
}

function buildBody(context, form) {
  if (!context || !form) return null
  const selections = goodsRows(context)
    .filter(row => form.checked[row.key] && row.remaining > 0)
    .map(row => ({ line: row.line, selection: row.selection, quantityEach: Number(form.quantities[row.key]) }))
  const charges = chargeRows(context)
  const commercial = {
    components: charges.filter(row => form.charges[row.id] && !row.billedOn).map(row => row.id).sort(),
    invoiceDate: form.invoiceDate || undefined,
    dueDate: form.dueDate || undefined,
  }
  for (const charge of charges) {
    if (!charge.needsAmount) continue
    // An earlier invoice already fixed this amount: repeat it exactly.
    const value = charge.billedOn ? context.resolutions[charge.id] : form[charge.id]
    const amount = normalizeAmount(value?.amount)
    if (amount !== null && value.explanation?.trim()) commercial[charge.id] = { amount, explanation: value.explanation.trim() }
  }
  const contact = context.contacts.find(item => item._id === form.contactId)
  if (context.document.customer?.contact && contact) commercial.contact = { id: contact._id, revision: contact.__v }
  return { source: context.source, selections, commercial }
}

// The draft review in the same shape as an issued invoice document.
function previewFromReview(review, document) {
  const describe = item => {
    const line = (document.goods || []).find(entry => entry.line === item.line)
    return { ...item, description: line?.description, display: line?.selections?.find(entry => entry.selection === item.selection) }
  }
  return {
    customer: review.customer,
    invoiceDate: review.commercial?.invoiceDate,
    dueDate: review.commercial?.dueDate,
    goods: (review.goods || []).map(describe),
    charges: (review.components || []).filter(item => item.selected),
    selectedGoodsAmount: review.selectedGoodsAmount,
    selectedChargeAmount: review.selectedChargeAmount,
    invoiceTotal: review.invoiceTotal,
    provisionalTotal: review.provisionalTotal,
    terms: review.terms,
  }
}
