// Plain helpers for Owner costs on purchase orders (no React here).
//
// The owner types ONE amount per PO line (for the line's whole quantity),
// plus tax and freight per PO and one amount per shared setup.

import { normalizeAmount } from '../quote/quoteForm'

/** Drafts that still have lines (empty drafts carry no cost). */
export function activeDrafts(plan) {
  return plan.drafts.filter(draft => draft.lines.length)
}

/** Every setup occurrence used by the plan, with the drafts that share it. */
export function setupOccurrences(plan) {
  const map = {}
  for (const draft of activeDrafts(plan)) {
    for (const occurrenceId of draft.setupOccurrenceIds || []) {
      map[occurrenceId] ||= []
      map[occurrenceId].push(draft.id)
    }
  }
  return Object.entries(map).map(([occurrenceId, draftIds]) => ({ occurrenceId, draftIds }))
}

// Form state: { lines: {lineId: '12.50'}, charges: {draftId: {tax: charge, freight: charge}}, setups: {occurrenceId: '50'},
// funding: {draftId: { kind, reference }} } where charge = { kind, amount, note }.
export function costFormFromSaved(plan, savedInput) {
  const form = { lines: {}, charges: {}, setups: {}, funding: {} }
  const savedDrafts = Object.fromEntries((savedInput?.drafts || []).map(draft => [draft.draftId, draft]))
  for (const draft of activeDrafts(plan)) {
    const saved = savedDrafts[draft.id]
    for (const line of draft.lines) {
      const charge = saved?.lineCosts?.find(item => item.lineId === line.id)?.charge
      form.lines[line.id] = charge?.kind === 'supplied_amount' ? charge.amount : ''
    }
    form.charges[draft.id] = { tax: chargeToForm(saved?.tax), freight: chargeToForm(saved?.freight) }
    form.funding[draft.id] = { kind: saved?.fundingApproval?.kind || '', reference: saved?.fundingApproval?.reference || '' }
  }
  for (const setup of savedInput?.setups || []) {
    form.setups[setup.occurrenceId] = setup.total?.kind === 'supplied_amount' ? setup.total.amount : ''
  }
  return form
}

/**
 * The saved costs, for one purchase order. A withdrawn order that is placed again (`carry`)
 * has a new ID and new line IDs, but costs the same.
 */
export function savedCostsFor(savedInput, draftId, carry) {
  if (!savedInput || !carry) return savedInput
  const old = savedInput.drafts?.find(draft => draft.draftId === carry.from)
  if (!old) return savedInput
  const lineCosts = Object.entries(carry.lines)
    .map(([lineId, oldId]) => ({ lineId, charge: old.lineCosts?.find(item => item.lineId === oldId)?.charge }))
    .filter(item => item.charge)
  // How the old order was paid for doesn't carry over: that is asked again.
  const moved = { draftId, lineCosts, tax: old.tax, freight: old.freight }
  return { ...savedInput, drafts: [...savedInput.drafts.filter(draft => draft.draftId !== draftId), moved] }
}

function chargeToForm(charge) {
  return { kind: charge?.kind || 'unknown', amount: charge?.amount || '', note: charge?.explanation || '' }
}

function formToCharge(value) {
  if (value.kind === 'supplied_amount') {
    const charge = { kind: 'supplied_amount', amount: normalizeAmount(value.amount) }
    if (value.note.trim()) charge.explanation = value.note.trim()
    return charge
  }
  if (value.kind === 'explicitly_excluded') return { kind: 'explicitly_excluded', explanation: value.note.trim() }
  return { kind: 'unknown' }
}

// Blank line amount = not known yet.
function lineCharge(amount) {
  return String(amount || '').trim() ? { kind: 'supplied_amount', amount: normalizeAmount(amount) } : { kind: 'unknown' }
}

/**
 * Build the API `costReview` object.
 * A shared setup is charged in full on the first PO that uses it; the others carry 0.00.
 */
export function buildCostReview(plan, form) {
  const drafts = activeDrafts(plan).map(draft => {
    const funding = form.funding?.[draft.id]
    const reference = funding?.reference?.trim()
    return {
      draftId: draft.id,
      ...(funding?.kind ? { fundingApproval: { kind: funding.kind, ...(reference ? { reference } : {}) } } : {}),
      lineCosts: draft.lines.map(line => ({ lineId: line.id, charge: lineCharge(form.lines[line.id]) })),
      tax: formToCharge(form.charges[draft.id].tax),
      freight: formToCharge(form.charges[draft.id].freight),
    }
  })
  const setups = setupOccurrences(plan).map(({ occurrenceId, draftIds }) => {
    const total = lineCharge(form.setups[occurrenceId])
    return {
      occurrenceId,
      total,
      allocations: draftIds.map((draftId, index) => ({
        draftId,
        treatment: 'separate',
        charge: index === 0
          ? total
          : { kind: 'supplied_amount', amount: '0.00', explanation: 'Setup charged on another purchase order' },
      })),
    }
  })
  return { currency: 'USD', drafts, ...(setups.length ? { setups } : {}) }
}

// Issue blockers (missing information before a PO can be issued).
const issueBlockerText = {
  PO_VENDOR_BUSINESS_ADDRESS_REQUIRED: 'The supplier’s business address is incomplete.',
  PO_FUNDING_UNRESOLVED: 'Choose how this order is paid for.',
  PO_SUPPLIER_DEFAULTS_CONFIRMATION_REQUIRED: 'Confirm the supplier’s saved details for this order.',
  PO_SUPPLIER_APPROVAL_CHANGED: 'The supplier’s saved details changed. Save the delivery details again, then try once more.',
  PO_OWNER_FUNDING_APPROVAL_REQUIRED: 'The workspace owner needs to say how this order is paid for.',
  PO_FUNDING_APPROVAL_CHANGED: 'The payment note doesn’t match the one the owner approved.',
  PO_PROOF_UNRESOLVED: 'Choose the artwork proof status (decorated items need a proof decision).',
  PO_SUPPLIER_HOLD_UNSUPPORTED: 'This supplier doesn’t support holding production for a proof.',
  PO_COST_UNRESOLVED: 'A cost is still missing.',
  PO_SETUP_COST_UNRESOLVED: 'A setup cost is still unknown.',
  PO_TAX_UNRESOLVED: 'Tax is still “not known yet”.',
  PO_FREIGHT_UNRESOLVED: 'Freight is still “not known yet”.',
  PO_ISSUER_UNAVAILABLE: 'Your company setup isn’t complete.',
  PO_RECEIVER_NAME_REQUIRED: 'A receiver name is missing.',
  PO_LOCATION_REQUIRED: 'A delivery address is missing.',
  PO_ALREADY_ISSUED: 'This purchase order was already issued.',
  PO_ACCEPTED_CAPACITY_EXCEEDED: 'This would order more than the client accepted.',
  PO_SHARED_SETUP_UNRESOLVED: 'A shared setup charge needs a decision.',
  PO_EXCEPTION_RECONCILIATION_REQUIRED: 'An open problem on this order must be resolved first.',
}

export function issueBlockerMessages(blockers = []) {
  return [...new Set(blockers.map(blocker => issueBlockerText[blocker.code] || blocker.code.replaceAll('_', ' ').toLowerCase()))]
}
