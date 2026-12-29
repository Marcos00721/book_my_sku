import { useRef, useState } from 'react'
import { AlertTriangle, Save, ShieldCheck } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { planEnvelope, reviewProcurement, saveCostsRequest } from '../../../api/projects'
import { mutate } from '../../../services/workspace'
import { Action, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { activeDrafts, buildCostReview, checkCostForm, costBlockerMessages, costChoices, costFormFromSaved, fundingApprovalChoices, setupOccurrences } from './costForm'

/**
 * Owner-only: what each purchase order will cost. Saving costs doesn't order anything.
 * One button saves. The server asks for a check first in one case only: a payment approval
 * that is new or changed, because the team can then issue that PO without the Owner.
 */
export function CostEditor({ reference, orderId, plan, costDraft, close, saved }) {
  const workspace = useWorkspace()
  const [form, setForm] = useState(() => costFormFromSaved(plan, costDraft?.input))
  // The checked costs waiting for a second click: { costReview, result, approving: [draft ids] }
  const [review, setReview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [problems, setProblems] = useState([])
  // After an unclear answer the very same costs are sent again, so they are never saved twice.
  const [uncertain, setUncertain] = useState(false)
  const unconfirmed = useRef(null)
  const costRevision = costDraft?.currentRevision ?? costDraft?.revision ?? 0
  const locked = saving || uncertain
  const setups = setupOccurrences(plan)

  function change(update) {
    setForm(current => update(structuredClone(current)))
    setReview(null)
    setProblems([])
  }

  async function save() {
    let body = uncertain ? unconfirmed.current : null
    if (!body) {
      const found = checkCostForm(plan, form)
      if (found.length) return setProblems(found)
      body = {
        expectedPlanRevision: plan.revision,
        expectedCostRevision: costRevision,
        ...(review ? { expectedReviewDigest: review.result.saveReviewDigest } : {}),
        costReview: review?.costReview || buildCostReview(plan, form),
      }
    }
    setSaving(true)
    setError(null)
    unconfirmed.current = body
    try {
      await mutate(...saveCostsRequest(workspace.base, reference, orderId, body))
      unconfirmed.current = null
      return saved('Costs saved.')
    } catch (failure) {
      const unclear = !failure.status || failure.status >= 500 || failure.status === 429
      if (!unclear) unconfirmed.current = null
      setUncertain(unclear)
      // A payment approval needs the Owner's check; so does every save on a server from
      // before one-step saving. Get the check and show it: the next click saves.
      const approving = failure.code === 'COST_FUNDING_REVIEW_REQUIRED'
      const olderServer = [400, 422].includes(failure.status) && !String(failure.code || '').startsWith('COST_')
      if (body.expectedReviewDigest || !(approving || olderServer)) {
        setError(failure)
      } else {
        try {
          const result = await reviewProcurement(workspace.base, reference, orderId,
            { ...planEnvelope(plan), costReview: body.costReview, costDraft: { expectedRevision: costRevision } })
          setReview({ costReview: body.costReview, result: result.costReview, approving: approving ? (failure.fields || []).map(field => field.target) : null })
        } catch (reviewFailure) {
          setError(reviewFailure)
        }
      }
    }
    setSaving(false)
    return undefined
  }

  const totals = Object.fromEntries((review?.result.drafts || []).map(item => [item.draftId, item]))
  const blockerText = review ? costBlockerMessages(review.result.blockers) : []
  // The purchase orders whose payment approval is being confirmed.
  const approvals = review?.approving
    ? review.costReview.drafts.filter(item => item.fundingApproval && (!review.approving.length || review.approving.includes(item.draftId)))
    : []
  const draftLabel = id => plan.drafts.find(draft => draft.id === id)?.label || 'Purchase order'
  const approvalLabel = kind => fundingApprovalChoices.find(choice => choice.value === kind)?.label || kind

  return <div className="quote-step">
    {activeDrafts(plan).map(draft => <div key={draft.id} className="po-card">
      <div className="po-card-head"><div className="po-card-title"><strong>{draft.label}</strong>
        <span className="muted">Enter the total for each line (all units), not the price per unit.</span></div></div>
      <div className="quote-table-wrap">
        <table className="quote-table">
          <thead><tr><th scope="col">Item</th><th scope="col" className="is-number">Qty</th><th scope="col" className="is-number">Line total (USD)</th></tr></thead>
          <tbody>{draft.lines.map(line => <tr key={line.id}>
            <td><strong>{itemName(plan, line)}</strong><small>{optionName(plan, line)}</small></td>
            <td className="is-number">{Number(line.quantityEach).toLocaleString()}</td>
            <td className="is-number"><input className="project-qty-input" inputMode="decimal" placeholder="0.00" disabled={locked}
              aria-label={`Line total for ${itemName(plan, line)} ${optionName(plan, line)}`} value={form.lines[line.id] || ''}
              onChange={event => change(next => { next.lines[line.id] = event.target.value; return next })} /></td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="quote-form-grid">
        {['tax', 'freight'].map(name => <ChargeInput key={name} label={name === 'tax' ? 'Tax' : 'Freight'} value={form.charges[draft.id][name]} disabled={locked}
          onChange={value => change(next => { next.charges[draft.id][name] = value; return next })} />)}
      </div>
      <div className="quote-form-grid">
        <Field label="Payment approval" value={form.funding?.[draft.id]?.kind || ''} disabled={locked} searchable={false}
          hint="Lets your team issue this PO without you. Saving costs alone doesn’t approve it."
          onChange={event => change(next => { next.funding[draft.id] = { ...next.funding[draft.id], kind: event.target.value }; return next })}>
          {fundingApprovalChoices.map(choice => <option key={choice.value || 'none'} value={choice.value}>{choice.label}</option>)}
        </Field>
        {form.funding?.[draft.id]?.kind && <Field label="Payment note" value={form.funding[draft.id].reference} disabled={locked}
          required={form.funding[draft.id].kind === 'payment_requirement_resolved'} placeholder="e.g. Deposit paid by card on 12 Dec"
          hint={form.funding[draft.id].kind === 'payment_requirement_resolved' ? undefined : 'Optional'}
          onChange={event => change(next => { next.funding[draft.id] = { ...next.funding[draft.id], reference: event.target.value }; return next })} />}
      </div>
      {totals[draft.id] && <p className="po-card-ship">Known total {formatMoney(totals[draft.id].knownCostSubtotal)}
        {totals[draft.id].reviewedCostTotal ? ' · complete' : ' · some costs still unknown'}</p>}
    </div>)}

    {setups.length > 0 && <div className="quote-form-grid">
      {setups.map((setup, index) => <Field key={setup.occurrenceId} label={`Setup charge ${setups.length > 1 ? index + 1 : ''} (USD)`.replace('  ', ' ')}
        inputMode="decimal" placeholder="0.00" value={form.setups[setup.occurrenceId] || ''} disabled={locked}
        hint={setup.draftIds.length > 1 ? 'Shared by several purchase orders; charged once on the first.' : undefined}
        onChange={event => change(next => { next.setups[setup.occurrenceId] = event.target.value; return next })} />)}
    </div>}

    {problems.length > 0 && <ul className="quote-problems" role="alert">{problems.map(text => <li key={text}>{text}</li>)}</ul>}
    <ErrorNotice error={error} />
    {review && <div className="quote-total"><span>Known cost of all purchase orders</span><strong>{formatMoney(review.result.knownCostSubtotal)}</strong></div>}
    {approvals.length > 0 && <div className="quote-callout" role="status"><ShieldCheck size={16} aria-hidden="true" />
      <div><p><strong>Check the payment approval, then save.</strong> Your team can then issue {approvals.length === 1 ? 'this purchase order' : 'these purchase orders'} without you.</p>
        <ul>{approvals.map(item => <li key={item.draftId}>{draftLabel(item.draftId)}: {approvalLabel(item.fundingApproval.kind)}{item.fundingApproval.reference ? ` · ${item.fundingApproval.reference}` : ''}</li>)}</ul></div></div>}
    {review && blockerText.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <div><p>{review.result.saveAllowed ? 'You can save, but before issuing:' : 'Please fix before saving:'}</p><ul>{blockerText.map(text => <li key={text}>{text}</li>)}</ul></div></div>}
    {uncertain && <p className="notice">We couldn’t confirm that the costs were saved. Retry: it’s safe, and they won’t be saved twice.</p>}

    <div className="quote-step-actions">
      <Action variant="secondary" onClick={close} disabled={saving}>Cancel</Action>
      <Action onClick={save} disabled={saving || (review && !review.result.saveAllowed)}>
        <Save size={16} aria-hidden="true" />{saving ? 'Saving…' : uncertain ? 'Retry save' : approvals.length ? 'Approve and save' : 'Save costs'}
      </Action>
    </div>
  </div>
}

function ChargeInput({ label, value, onChange, disabled }) {
  return <fieldset className="quote-fieldset">
    <legend>{label}</legend>
    <Field label={`${label} choice`} value={value.kind} disabled={disabled} onChange={event => onChange({ ...value, kind: event.target.value })}>
      {costChoices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </Field>
    {value.kind === 'supplied_amount' && <Field label={`${label} amount (USD)`} inputMode="decimal" value={value.amount} disabled={disabled}
      onChange={event => onChange({ ...value, amount: event.target.value })} />}
    {value.kind === 'explicitly_excluded' && <Field label={`${label} note`} value={value.note} disabled={disabled} placeholder="e.g. Included in line prices"
      onChange={event => onChange({ ...value, note: event.target.value })} />}
  </fieldset>
}

function selectionFor(plan, line) {
  return plan.review?.source?.selections?.find(item => item.selectionId === line.selectionId)
}

function itemName(plan, line) {
  return selectionFor(plan, line)?.description || 'Item'
}

function optionName(plan, line) {
  const kind = plan.intent.steps.find(step => step.id === line.stepId)?.kind
  const options = (selectionFor(plan, line)?.attributes || []).map(item => item.value).join(' / ')
  return [options, kind === 'decoration' ? 'decoration' : null].filter(Boolean).join(' · ')
}
