import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { issuePosRequest, planEnvelope, readSupplierOrderingAddress, reviewProcurement, saveCostsRequest } from '../../../api/projects'
import { mutate } from '../../../services/workspace'
import { paymentTermDays, standardTermsLabel } from '../../clients/clientText'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney, sumMoney } from '../quote/money'
import { normalizeAmount } from '../quote/quoteForm'
import { buildCostReview, costFormFromSaved, issueBlockerMessages, savedCostsFor, setupOccurrences } from './costForm'
import { hasDecoration, lineInfo } from './poStatus'

const paymentChoices = [
  { value: 'credit_terms_reviewed', label: 'On credit terms' },
  { value: 'payment_requirement_resolved', label: 'Payment arranged' },
]
const proofChoices = [
  { value: 'approved', label: 'Already approved' },
  { value: 'supplier_proof_hold', label: 'Supplier waits for our approval' },
]
const addressFields = [
  ['line1', 'Address line 1'], ['line2', 'Address line 2'], ['city', 'City'], ['region', 'State / region'],
  ['stateCode', 'State code (e.g. US-CA)'], ['postalCode', 'Postal code'], ['country', 'Country code (e.g. US)'],
]
const amountPattern = /^\d+(\.\d{1,2})?$/
const NOT_CHARGED = 'Not charged on this order'

/**
 * Place one purchase order, start to finish: what it costs, how it's paid for, done.
 * One click saves the costs and gives the order its number. Nothing is sent to the supplier.
 *   carry  { from, lines: { newLineId: oldLineId } }: a withdrawn order placed again keeps its costs
 *   close(costsSaved)
 */
export function OrderDialog({ reference, orderId, plan, costDraft, draft, supplier, carry, close, done }) {
  const workspace = useWorkspace()
  const decorated = hasDecoration(plan, draft)
  const saved = savedSupplierDetails(draft)
  const savedInput = savedCostsFor(costDraft?.input, draft.id, carry)
  // The owner already said how this one is paid for: it isn't asked again.
  const savedFunding = savedInput?.drafts?.find(item => item.draftId === draft.id)?.fundingApproval || null
  const setups = setupOccurrences(plan).filter(item => item.draftIds.includes(draft.id))
  const [initial] = useState(() => ({
    costs: costFormFromSaved(plan, savedInput), funding: '', fundingReference: '', proof: decorated ? '' : 'not_applicable', proofReference: '',
    supportsHold: false, termsChoice: '', terms: '', address: Object.fromEntries(addressFields.map(([key]) => [key, ''])),
  }))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  const [step, setStep] = useState('') // what is happening now: '' | 'costs' | 'order'
  const [error, setError] = useState(null)
  const [blockers, setBlockers] = useState([])
  const [uncertain, setUncertain] = useState(false)
  const [costsSaved, setCostsSaved] = useState(false)
  // Requests waiting for a clear answer (the very same one is sent again) and the costs already saved.
  const work = useRef({ costs: null, issue: null, savedJson: '', revision: costDraft?.currentRevision ?? costDraft?.revision ?? 0 })
  const locked = Boolean(step) || uncertain
  const costs = form.costs
  const charges = costs.charges[draft.id]

  // The supplier's address goes on the order. It comes from the supplier page when we have it.
  const needsAddress = !saved?.address
  const [lookup, setLookup] = useState(needsAddress ? 'loading' : 'done') // loading | found | missing | done
  useEffect(() => {
    if (!needsAddress) return undefined
    let cancelled = false
    readSupplierOrderingAddress(workspace.base, supplier.id).then(found => {
      if (cancelled) return
      if (found?.address) {
        const known = Object.fromEntries(addressFields.map(([key]) => [key, found.address[key] ?? '']))
        setForm(current => ({ ...current, address: known }))
      }
      setLookup(found?.address?.line1 ? 'found' : 'missing')
    })
    return () => { cancelled = true }
  }, [workspace.base, supplier.id, needsAddress])

  function patch(values, ...fields) {
    setForm(current => ({ ...current, ...values }))
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => !fields.includes(key) && !(key in values))))
    setBlockers([])
    setError(null)
  }
  const patchCosts = (part, key, value) => patch({ costs: { ...costs, [part]: { ...costs[part], [key]: value } } }, key)
  const patchCharge = (name, amount) => patchCosts('charges', draft.id, {
    ...charges, [name]: { ...charges[name], kind: amount.trim() ? 'supplied_amount' : 'unknown', amount },
  })
  const chargeAmount = name => (charges[name].kind === 'supplied_amount' ? charges[name].amount : '')

  const amounts = [
    ...draft.lines.map(line => costs.lines[line.id]), ...setups.filter(item => item.draftIds[0] === draft.id).map(item => costs.setups[item.occurrenceId]),
    chargeAmount('tax'), chargeAmount('freight'),
  ].map(value => String(value || '').trim()).filter(value => amountPattern.test(value))

  function findProblems() {
    const found = {}
    for (const line of draft.lines) {
      const value = String(costs.lines[line.id] || '').trim()
      if (!value) found[line.id] = 'Add the cost. Use 0 if it’s free.'
      else if (!amountPattern.test(value)) found[line.id] = 'Use an amount like 120.50.'
    }
    for (const name of ['tax', 'freight']) if (chargeAmount(name) && !amountPattern.test(chargeAmount(name).trim())) found[name] = 'Use an amount like 120.50.'
    for (const { occurrenceId } of setups) {
      const value = String(costs.setups[occurrenceId] || '').trim()
      if (value && !amountPattern.test(value)) found[occurrenceId] = 'Use an amount like 120.50.'
    }
    if (!savedFunding && !form.funding) found.funding = 'Choose how this order is paid for.'
    if (!savedFunding && form.funding === 'payment_requirement_resolved' && !form.fundingReference.trim()) found.fundingReference = 'Add a short note.'
    if (!form.proof) found.proof = 'Choose where the artwork proof stands.'
    if (form.proof === 'approved' && !form.proofReference.trim()) found.proofReference = 'Add how it was approved.'
    if (form.proof === 'supplier_proof_hold' && askHold && !form.supportsHold) found.supportsHold = 'Please confirm this with the supplier first.'
    if (!saved?.terms && !form.terms.trim()) found.terms = form.termsChoice === 'custom' ? 'Type the supplier’s payment terms.' : 'Choose the supplier’s payment terms.'
    if (needsAddress && !form.address.line1.trim()) found.address = 'Add the supplier’s address.'
    for (const key of ['fundingReference', 'proofReference', 'terms']) if (/[<>]/.test(form[key])) found[key] = 'Please don’t use < or >.'
    if (Object.values(form.address).some(value => /[<>]/.test(value))) found.address = 'Please don’t use < or >.'
    return found
  }
  const askHold = !saved || saved.hold === null

  // Everything typed here, plus what is saved for the other purchase orders.
  function costReview() {
    const settle = charge => (charge.kind === 'unknown' ? { kind: 'explicitly_excluded', amount: '', note: NOT_CHARGED } : charge)
    const setupAmounts = Object.fromEntries(setups.map(({ occurrenceId }) => [occurrenceId, String(costs.setups[occurrenceId] || '').trim() || '0.00']))
    return buildCostReview(plan, {
      ...costs, setups: { ...costs.setups, ...setupAmounts },
      charges: { ...costs.charges, [draft.id]: { tax: settle(charges.tax), freight: settle(charges.freight) } },
    })
  }

  async function saveCosts(review) {
    const json = JSON.stringify(review)
    if (work.current.savedJson === json) return
    const current = costDraft && !carry && costDraft.attention !== 'review_needed'
    if (current && !work.current.savedJson && json === JSON.stringify(buildCostReview(plan, costFormFromSaved(plan, costDraft.input)))) return
    const send = body => sendOnce('costs', body, value => mutate(...saveCostsRequest(workspace.base, reference, orderId, value)))
    const body = { expectedPlanRevision: plan.revision, expectedCostRevision: work.current.revision, costReview: review }
    let result
    try {
      result = await send(body)
    } catch (failure) {
      // An older server wants its own check first, and so does a payment approval it hasn't seen.
      const olderServer = [400, 422].includes(failure.status) && !String(failure.code || '').startsWith('COST_')
      if (!olderServer && failure.code !== 'COST_FUNDING_REVIEW_REQUIRED') throw failure
      const checked = await reviewProcurement(workspace.base, reference, orderId,
        { ...planEnvelope(plan), costReview: review, costDraft: { expectedRevision: work.current.revision } })
      result = await send({ ...body, expectedReviewDigest: checked.costReview.saveReviewDigest })
    }
    work.current.revision = result?.costDraft?.revision ?? work.current.revision + 1
    work.current.savedJson = json
    setCostsSaved(true)
  }

  // Sends a request and keeps it when the answer is unclear, so the next try repeats exactly that one.
  async function sendOnce(name, body, send) {
    const request = work.current[name] || body
    work.current[name] = request
    try {
      const result = await send(request)
      work.current[name] = null
      return result
    } catch (failure) {
      const unclear = !failure.status || failure.status >= 500 || failure.status === 429
      if (!unclear) work.current[name] = null
      throw failure
    }
  }

  async function reviewIssue() {
    const revision = work.current.revision
    const address = Object.fromEntries(Object.entries(form.address).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.trim()]))
    const note = (key, value) => (value.trim() ? { [key]: value.trim() } : {})
    const approval = {
      draftId: draft.id,
      ...(saved ? { confirmSupplierDefaults: true } : {}),
      ...(needsAddress ? { vendorBusinessAddress: address } : {}),
      ...(saved?.terms ? {} : note('supplierTerms', form.terms)),
      ...(askHold ? { supplierSupportsHold: form.supportsHold } : {}),
      // With a saved payment approval the server uses that one; it is left out here.
      ...(savedFunding ? {} : { funding: form.funding, ...note('fundingReference', form.fundingReference) }),
      proof: form.proof, ...note('proofReference', form.proofReference),
      ...(setups.length ? { sharedSetupBasis: 'Setup charged as saved in the costs' } : {}),
    }
    const check = approvals => reviewProcurement(workspace.base, reference, orderId,
      { ...planEnvelope(plan), issue: { expectedCostRevision: revision, approvals } })
    let approvals = [approval]
    let result
    try {
      result = await check(approvals)
    } catch (failure) {
      // A server from before saved approvals wants the payment choice in the request.
      if (!savedFunding || ![400, 422].includes(failure.status)) throw failure
      approvals = [{ ...approval, funding: savedFunding.kind, ...(savedFunding.reference ? { fundingReference: savedFunding.reference } : {}) }]
      result = await check(approvals)
    }
    return { result: result.issue, issue: { expectedCostRevision: revision, approvals } }
  }

  async function placeOrder(event) {
    event.preventDefault()
    const found = findProblems()
    setErrors(found)
    if (Object.keys(found).length) return
    setError(null)
    setBlockers([])
    try {
      if (!work.current.issue) {
        setStep('costs')
        await saveCosts(costReview())
      }
      setStep('order')
      let body = work.current.issue
      if (!body) {
        const checked = await reviewIssue()
        if (!checked.result.issueAllowed) {
          setUncertain(false)
          return setBlockers(issueBlockerMessages(checked.result.blockers))
        }
        body = { expectedPlanRevision: plan.revision, expectedReviewDigest: checked.result.reviewDigest, issue: checked.issue }
      }
      const answer = await sendOnce('issue', body, value => mutate(...issuePosRequest(workspace.base, reference, orderId, value)))
      done(answer?.issuedPOs?.[0]?.documentNumber)
    } catch (failure) {
      setUncertain(Boolean(work.current.costs || work.current.issue))
      setError(failure)
    } finally {
      setStep('')
    }
  }

  const moneyField = (label, value, onChange, key, hint) => <Field key={key} label={label} inputMode="decimal" placeholder="0.00" value={value || ''} disabled={locked}
    error={errors[key]} hint={hint} onChange={event => onChange(event.target.value)} />
  const chips = (label, name, choices) => <div className="po-choice" role="group" aria-label={label}>
    <strong>{label}</strong>
    <div className="choice-chips" role="radiogroup" aria-label={label}>
      {choices.map(choice => <label key={choice.value} className={form[name] === choice.value ? 'choice-chip is-checked' : 'choice-chip'}>
        <input type="radio" name={name} value={choice.value} checked={form[name] === choice.value} disabled={locked} onChange={() => patch({ [name]: choice.value })} />
        {choice.label}
      </label>)}
    </div>
    {errors[name] && <small className="field-error" role="alert">{errors[name]}</small>}
  </div>
  const customTerms = form.termsChoice === 'custom'
  const paidBy = savedFunding && [paymentChoices.find(choice => choice.value === savedFunding.kind)?.label, savedFunding.reference].filter(Boolean).join(' · ')

  return <Dialog title={`Order from ${supplier.name}`} size="lg" close={() => close(costsSaved)} locked={locked}
    hasUnsavedChanges={JSON.stringify({ ...form, address: null }) !== JSON.stringify({ ...initial, address: null })}
    description="This gives the order its number. Nothing is sent to the supplier yet.">
    <form onSubmit={placeOrder} className="project-line-form po-order" noValidate>
      <section className="po-order-part" aria-label="What it costs">
        <h3>What it costs <small className="muted">Total for all pieces, in USD</small></h3>
        <ul className="po-cost-lines">
          {draft.lines.map(line => {
            const info = lineInfo(plan, line)
            return <li key={line.id}>
              <div><strong>{info.name}</strong><span className="muted">{[info.detail, `${info.quantity.toLocaleString()} pcs`].filter(Boolean).join(' · ')}</span></div>
              <div className="po-cost-input">
                <input inputMode="decimal" placeholder="0.00" value={costs.lines[line.id] || ''} disabled={locked} aria-invalid={Boolean(errors[line.id]) || undefined}
                  aria-label={`Cost of ${info.name} ${info.options}`.trim()} onChange={event => patchCosts('lines', line.id, event.target.value)} />
                {errors[line.id] && <small className="field-error" role="alert">{errors[line.id]}</small>}
              </div>
            </li>
          })}
        </ul>
        <div className="po-order-row">
          {setups.map((setup, index) => moneyField(`Setup${setups.length > 1 ? ` ${index + 1}` : ''}`, costs.setups[setup.occurrenceId],
            value => patchCosts('setups', setup.occurrenceId, value), setup.occurrenceId,
            setup.draftIds.length > 1 ? 'Shared with another order; charged once.' : 'Empty = none'))}
          {moneyField('Freight', chargeAmount('freight'), value => patchCharge('freight', value), 'freight', 'Empty = not charged')}
          {moneyField('Tax', chargeAmount('tax'), value => patchCharge('tax', value), 'tax', 'Empty = not charged')}
          {!saved?.terms && <Field label="Supplier terms" value={form.termsChoice} required searchable={false} disabled={locked} error={customTerms ? undefined : errors.terms}
            onChange={event => patch({ termsChoice: event.target.value, terms: event.target.value === 'custom' ? '' : event.target.value })}>
            <option value="">Choose terms</option>
            {paymentTermDays.map(days => <option key={days} value={standardTermsLabel(days)}>{standardTermsLabel(days)}</option>)}
            <option value="custom">Other terms…</option>
          </Field>}
          {!saved?.terms && customTerms && <Field label="Other terms" value={form.terms} required autoFocus disabled={locked} error={errors.terms}
            placeholder="e.g. 50% deposit" onChange={event => patch({ terms: event.target.value })} />}
        </div>
      </section>

      <section className="po-order-part" aria-label="Payment and proof">
        <div className="po-order-pair">
          {savedFunding
            ? <div className="po-choice"><strong>How is it paid for?</strong><span>{paidBy}</span></div>
            : chips('How is it paid for?', 'funding', paymentChoices)}
          {!savedFunding && form.funding === 'payment_requirement_resolved' && <Field label="Payment note" value={form.fundingReference} required disabled={locked}
            error={errors.fundingReference} placeholder="e.g. Deposit paid by card" onChange={event => patch({ fundingReference: event.target.value })} />}
        </div>
        {decorated && <div className="po-order-pair">
          {chips('Artwork proof', 'proof', proofChoices)}
          {form.proof === 'approved' && <Field label="How was it approved?" value={form.proofReference} required disabled={locked} error={errors.proofReference}
            placeholder="e.g. Client approved proof by email" onChange={event => patch({ proofReference: event.target.value })} />}
          {form.proof === 'supplier_proof_hold' && askHold && <label className="quote-check">
            <input type="checkbox" checked={form.supportsHold} disabled={locked} onChange={event => patch({ supportsHold: event.target.checked })} />
            <span>{supplier.name} agreed to wait for our approval.
              {errors.supportsHold && <small className="field-error" role="alert">{errors.supportsHold}</small>}</span>
          </label>}
        </div>}
        {saved && <p className="muted po-order-saved">On the order: {[saved.address && postalText(saved.address), saved.terms].filter(Boolean).join(' · ') || `${supplier.name}’s saved details`}</p>}
        {needsAddress && lookup === 'loading' && <p className="muted po-order-saved" role="status">Finding the supplier’s address…</p>}
        {needsAddress && lookup !== 'loading' && <details className="po-address" open={lookup === 'missing' || Boolean(errors.address) || undefined}>
          <summary><span>Supplier address: {postalText(form.address) || 'not added yet'}</span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="quote-form-grid">
            {addressFields.map(([key, label]) => <Field key={key} label={label} value={form.address[key]} disabled={locked}
              onChange={event => patch({ address: { ...form.address, [key]: event.target.value } })} />)}
          </div>
          {errors.address && <p className="field-error" role="alert">{errors.address}</p>}
        </details>}
      </section>

      {blockers.length > 0 && <div className="quote-callout is-warning" role="alert"><AlertTriangle size={16} aria-hidden="true" />
        <div><p>Before you can place this order:</p><ul>{blockers.map(text => <li key={text}>{text}</li>)}</ul></div></div>}
      {uncertain && <p className="notice">We couldn’t confirm that this went through. Try again: it’s safe, and nothing is ordered twice.</p>}
      <ErrorNotice error={uncertain ? null : error} />

      <div className="dialog-footer po-order-footer">
        <p className="po-order-total"><span>Total</span><strong>{formatMoney(sumMoney(amounts.map(normalizeAmount)))}</strong></p>
        <Action variant="secondary" onClick={() => close(costsSaved)} disabled={locked}>Cancel</Action>
        <Action type="submit" disabled={Boolean(step) || lookup === 'loading'}>
          {step === 'costs' ? 'Saving costs…' : step ? 'Placing order…' : uncertain ? 'Try again' : 'Place order'}
        </Action>
      </div>
    </form>
  </Dialog>
}

// The supplier's saved buying details on this PO (address, terms, proof hold), or null.
// Confirming them is enough: the server fills them in, so they aren't typed again.
function savedSupplierDetails(draft) {
  const values = draft.commercialSnapshot?.values
  if (!values) return null
  return {
    address: values.vendorBusinessAddress || null,
    terms: [values.paymentTerms?.label, values.orderTerms].filter(value => typeof value === 'string' && value.length).join(' · '),
    hold: typeof values.supportsProofHold === 'boolean' ? values.supportsProofHold : null,
  }
}

function postalText(address) {
  return [address.line1, address.line2, address.city, address.region || address.stateCode, address.postalCode, address.country].filter(Boolean).join(', ')
}
