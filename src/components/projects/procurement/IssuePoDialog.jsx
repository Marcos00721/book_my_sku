import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { issuePosRequest, planEnvelope, readSupplierOrderingAddress, reviewProcurement } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { issueBlockerMessages } from './costForm'

const fundingChoices = [
  { value: 'unresolved', label: 'Not decided yet' },
  { value: 'credit_terms_reviewed', label: 'On credit terms (reviewed)' },
  { value: 'payment_requirement_resolved', label: 'Payment arranged' },
]
const proofChoices = [
  { value: 'unresolved', label: 'Not decided yet' },
  { value: 'approved', label: 'Artwork proof approved' },
  { value: 'supplier_proof_hold', label: 'Supplier holds production until proof is approved' },
  { value: 'not_applicable', label: 'No proof needed (blank goods)' },
]
const addressFields = [
  ['line1', 'Address line 1'], ['line2', 'Address line 2'], ['city', 'City'], ['region', 'State / region'],
  ['stateCode', 'State code (e.g. US-CA)'], ['postalCode', 'Postal code'], ['country', 'Country code (e.g. US)'],
]

// The supplier's saved buying details on this PO (address, terms, proof hold), or null.
// Confirming them is enough: the server fills them in, so they aren't typed again.
function savedSupplierDetails(draft) {
  const values = draft.commercialSnapshot?.values
  if (!values) return null
  const terms = [values.paymentTerms?.label, values.orderTerms].filter(value => typeof value === 'string' && value.length).join('\n')
  return {
    address: values.vendorBusinessAddress || null,
    terms,
    hold: typeof values.supportsProofHold === 'boolean' ? values.supportsProofHold : null,
  }
}

/**
 * Approve and issue one purchase order. Nothing is sent to the supplier.
 *   savedFunding  how the Owner said this PO is paid for, saved with its costs: { kind, reference? } or null.
 *                 With one, issuing uses it and doesn't ask again.
 */
export function IssuePoDialog({ reference, orderId, plan, costRevision, draft, savedFunding, vendorId, vendorName, close, done }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const isDecoration = plan.intent.steps.find(step => step.id === draft.lines[0].stepId)?.kind === 'decoration'
  const saved = savedSupplierDetails(draft)
  const sharedSetup = Boolean(draft.setupOccurrenceIds?.length)
  const [form, setForm] = useState({
    address: { line1: '', line2: '', city: '', region: '', stateCode: '', postalCode: '', country: '' },
    supplierTerms: '', funding: 'unresolved', fundingReference: '',
    proof: isDecoration ? 'unresolved' : 'not_applicable', proofReference: '',
    supplierSupportsHold: false,
    sharedSetupBasis: sharedSetup ? 'Setup charged as saved in the costs' : '',
  })
  const [review, setReview] = useState(null) // { issue, result }
  const [reviewing, setReviewing] = useState(false)
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState('')
  const locked = reviewing || mutation.pending || mutation.uncertain

  // Pre-fill the supplier's business address from its ordering address, unless it's saved already.
  const needsAddress = !saved?.address
  useEffect(() => {
    if (!needsAddress) return undefined
    let cancelled = false
    readSupplierOrderingAddress(workspace.base, vendorId).then(found => {
      if (cancelled || !found?.address) return
      setForm(current => ({ ...current, address: { ...current.address, ...withoutNulls(found.address) } }))
    })
    return () => { cancelled = true }
  }, [workspace.base, vendorId, needsAddress])

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setReview(null)
    setProblem('')
  }

  async function runReview(event) {
    event.preventDefault()
    // Notes are needed only where they prove something: a payment, an approved proof, shared setup.
    const required = [
      [!saved?.terms, 'supplierTerms', 'supplier terms'],
      [!savedFunding && form.funding === 'payment_requirement_resolved', 'fundingReference', 'a payment note'],
      [form.proof === 'approved', 'proofReference', 'a proof note'],
      [sharedSetup, 'sharedSetupBasis', 'a setup note'],
    ]
    const missing = required.filter(([needed, key]) => needed && !form[key].trim()).map(([, , label]) => label)
    if (missing.length) return setProblem(`Please add ${missing.join(', ')}.`)
    if (Object.values(form).some(value => typeof value === 'string' && /[<>]/.test(value))) return setProblem('Please don’t use < or > in these fields.')
    const vendorBusinessAddress = Object.fromEntries(Object.entries(form.address).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.trim()]))
    const note = key => (form[key].trim() ? { [key]: form[key].trim() } : {})
    const approval = {
      draftId: draft.id,
      ...(saved ? { confirmSupplierDefaults: true } : {}),
      ...(!saved?.address && Object.keys(vendorBusinessAddress).length ? { vendorBusinessAddress } : {}),
      ...(!saved?.terms ? note('supplierTerms') : {}),
      ...(saved?.hold === null || !saved ? { supplierSupportsHold: form.supplierSupportsHold } : {}),
      // With a saved payment approval the server uses that one; it is left out here.
      ...(savedFunding ? {} : { funding: form.funding, ...note('fundingReference') }),
      proof: form.proof, ...note('proofReference'),
      ...note('sharedSetupBasis'),
    }
    const check = approvals => reviewProcurement(workspace.base, reference, orderId,
      { ...planEnvelope(plan), issue: { expectedCostRevision: costRevision, approvals } })
    setReviewing(true)
    setError(null)
    try {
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
      setReview({ issue: { expectedCostRevision: costRevision, approvals }, result: result.issue })
    } catch (problem) {
      setError(problem)
    } finally {
      setReviewing(false)
    }
  }

  async function issuePo() {
    const response = await mutation.run(...issuePosRequest(workspace.base, reference, orderId, {
      expectedPlanRevision: plan.revision, expectedReviewDigest: review.result.reviewDigest, issue: review.issue,
    }))
    // Issuing also prepares the PDF; `documents` says how far that got.
    if (response) done(response.data.issuedPOs?.[0]?.documentNumber, response.data.documents?.[0]?.state)
  }

  const preview = review?.result.documents?.[0]?.payload
  const blockers = review ? issueBlockerMessages(review.result.blockers) : []

  return <Dialog title={`Issue purchase order · ${vendorName}`} size="xl" close={close} locked={mutation.pending || mutation.uncertain}
    hasUnsavedChanges={Boolean(form.supplierTerms || form.fundingReference)}
    description="Approve this purchase order internally. It gets a PO number; nothing is sent to the supplier.">
    <form onSubmit={runReview} className="project-line-form" noValidate>
      {saved && (saved.address || saved.terms || saved.hold !== null) && <section className="po-saved-details" aria-label="Supplier’s saved details">
        <h4>From {vendorName}’s saved details</h4>
        <dl className="quote-summary-grid">
          {saved.address && <div><dt>Business address</dt><dd>{postalText(saved.address)}</dd></div>}
          {saved.terms && <div><dt>Terms</dt><dd className="po-saved-terms">{saved.terms}</dd></div>}
          {saved.hold !== null && <div><dt>Holds production for a proof</dt><dd>{saved.hold ? 'Yes' : 'No'}</dd></div>}
        </dl>
        <p className="muted">Issuing confirms these. To change them, edit the supplier, then check the plan for changes.</p>
      </section>}
      {savedFunding && <section className="po-saved-details" aria-label="Payment approved in the costs">
        <h4>Payment, approved in the costs</h4>
        <dl className="quote-summary-grid">
          <div><dt>How it’s paid for</dt><dd>{fundingChoices.find(choice => choice.value === savedFunding.kind)?.label || savedFunding.kind}</dd></div>
          {savedFunding.reference && <div><dt>Payment note</dt><dd>{savedFunding.reference}</dd></div>}
        </dl>
        <p className="muted">To change it, edit the costs.</p>
      </section>}
      {!saved?.address && <fieldset className="quote-fieldset">
        <legend>Supplier business address</legend>
        <div className="quote-form-grid">
          {addressFields.map(([key, label]) => <Field key={key} label={label} value={form.address[key]} disabled={locked}
            onChange={event => update('address', { ...form.address, [key]: event.target.value })} />)}
        </div>
      </fieldset>}
      <div className="quote-form-grid">
        {!saved?.terms && <Field className="is-wide" label="Supplier terms" value={form.supplierTerms} required disabled={locked} placeholder="e.g. Net 30"
          onChange={event => update('supplierTerms', event.target.value)} />}
        {!savedFunding && <Field label="Funding" value={form.funding} disabled={locked} onChange={event => update('funding', event.target.value)}>
          {fundingChoices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </Field>}
        {!savedFunding && <Field label="Payment note" value={form.fundingReference} required={form.funding === 'payment_requirement_resolved'} disabled={locked}
          placeholder="e.g. Deposit paid by card on 12 Dec" hint={form.funding === 'payment_requirement_resolved' ? undefined : 'Optional'}
          onChange={event => update('fundingReference', event.target.value)} />}
        <Field label="Artwork proof" value={form.proof} disabled={locked} onChange={event => update('proof', event.target.value)}>
          {proofChoices.filter(choice => !(isDecoration && choice.value === 'not_applicable')).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </Field>
        <Field label="Proof note" value={form.proofReference} required={form.proof === 'approved'} disabled={locked}
          placeholder="e.g. Client approved proof v2 by email" hint={form.proof === 'approved' ? undefined : 'Optional'}
          onChange={event => update('proofReference', event.target.value)} />
        {sharedSetup && <Field className="is-wide" label="Setup note" value={form.sharedSetupBasis} required disabled={locked}
          onChange={event => update('sharedSetupBasis', event.target.value)} />}
        {(!saved || saved.hold === null) && <label className="quote-check is-wide">
          <input type="checkbox" checked={form.supplierSupportsHold} disabled={locked} onChange={event => update('supplierSupportsHold', event.target.checked)} />
          <span>This supplier can hold production until we confirm.</span>
        </label>}
      </div>

      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <ErrorNotice error={error} />

      {preview && <div className="quote-table-wrap">
        <table className="quote-table">
          <thead><tr><th scope="col">Item</th><th scope="col" className="is-number">Qty</th><th scope="col" className="is-number">Amount</th></tr></thead>
          <tbody>{preview.lines.map(line => <tr key={line.line}>
            <td><strong>{line.description}</strong><small>{(line.attributes || []).map(item => item.value).join(' / ')}</small></td>
            <td className="is-number">{Number(line.quantityEach).toLocaleString()}</td>
            <td className="is-number">{formatMoney(line.lineAmount?.amount)}</td>
          </tr>)}</tbody>
          <tfoot><tr><td colSpan={2}>Total</td><td className="is-number">{formatMoney(preview.totals?.reviewedCostTotal || preview.totals?.knownCostSubtotal)}</td></tr></tfoot>
        </table>
      </div>}
      {review && blockers.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <div><p>Before this PO can be issued:</p><ul>{blockers.map(text => <li key={text}>{text}</li>)}</ul></div></div>}
      <ErrorNotice error={mutation.error} />

      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={mutation.pending}>Cancel</Action>
        <Action variant="secondary" type="submit" disabled={locked}>{reviewing ? 'Checking…' : 'Review'}</Action>
        <Action onClick={issuePo} disabled={!review?.result.issueAllowed || (locked && !mutation.uncertain)}>
          {mutation.pending ? 'Issuing…' : mutation.uncertain ? 'Retry issue' : 'Issue PO'}
        </Action>
      </div>
    </form>
  </Dialog>
}

function postalText(address) {
  return [address.line1, address.line2, address.city, address.region || address.stateCode, address.postalCode, address.country].filter(Boolean).join(', ')
}

function withoutNulls(address) {
  return Object.fromEntries(Object.entries(address).map(([key, value]) => [key, value ?? '']))
}
