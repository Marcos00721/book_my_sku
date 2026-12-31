// Plain helpers for the purchase order rows (no React here).

const words = {
  draft: ['Not ordered yet', 'default'],
  issued: ['Ordered · not sent', 'warning'],
  sent: ['Sent to supplier', 'info'],
  supplier_confirmed: ['Confirmed', 'info'],
  shipped: ['Shipped', 'primary'],
  partly_received: ['Partly received', 'warning'],
  received: ['Received', 'success'],
  closed: ['Closed', 'success'],
  withdrawn: ['Withdrawn', 'danger'],
}

/** Where a purchase order stands. Older servers only say issued or withdrawn. */
export function poState(po) {
  if (!po) return 'draft'
  if (po.status === 'withdrawn' || po.displayStatus === 'withdrawn') return 'withdrawn'
  return words[po.displayStatus] ? po.displayStatus : 'issued'
}

export function poBadge(po) {
  const state = poState(po)
  // Without tracking the server doesn't know whether the supplier has it.
  if (state === 'issued' && !po.displayStatus) return { label: 'Ordered', tone: 'success' }
  if (state === 'issued' && ['queued', 'submitting'].includes(po.supplierEmail?.state)) return { label: 'Sending email', tone: 'info' }
  const [label, tone] = words[state]
  return { label, tone }
}

/** The email to the supplier still has to go out (older servers don't say). */
export function canEmail(po) {
  return !['withdrawn', 'closed', 'received'].includes(poState(po))
    && (!po.supplierEmail || ['not_sent', 'rejected', 'not_submitted'].includes(po.supplierEmail.state))
}

/** May this person withdraw it? `undefined` when the server doesn't say. */
export function withdrawAllowed(po) {
  const action = po.allowedActions?.withdraw
  if (!action) return undefined
  return usable(action)
}

function usable(action) {
  return action?.permission === 'allowed' && action.writeAccess === 'allowed' && ['ready', 'review_required'].includes(action.readiness)
}

const count = value => Number(value || 0)

// What can be written down about a line: how many are still open for each kind of news.
const openEach = {
  acknowledgement: entry => (entry.supplierResponses?.some(item => item.response === 'accepted') ? 0 : count(entry.quantityEach)),
  shipment: entry => (entry.destination?.method === 'ship' ? Math.max(0, count(entry.quantityEach) - count(entry.shippedEach)) : 0),
  receipt: entry => (entry.destination?.method === 'internal' ? 0 : count(entry.outstandingUsableEach)),
}

export const trackingKinds = {
  acknowledgement: { action: 'Mark as confirmed', done: 'confirmed by the supplier' },
  shipment: { action: 'Mark as shipped', done: 'shipped' },
  receipt: { action: 'Mark as received', done: 'received' },
}

export function openLines(progress, poId, kind) {
  return (progress?.entries || []).filter(entry => entry.poId === poId)
    .map(entry => ({ lineId: entry.lineId, open: openEach[kind](entry) }))
    .filter(line => line.open > 0)
}

/** The news that can still be recorded for this PO, in the order it happens. */
export function trackingChoices(po, progress) {
  if (!usable(po.allowedActions?.recordProgress)) return []
  if (['withdrawn', 'closed', 'received'].includes(poState(po))) return []
  if (!progress?.versions?.some(item => item.poId === po.id)) return []
  // Once goods are on their way or here, "confirmed" is old news.
  const started = ['shipped', 'partly_received'].includes(poState(po))
  return Object.keys(trackingKinds).filter(kind => !(started && kind === 'acknowledgement') && openLines(progress, po.id, kind).length)
}

// ---------- what is on a purchase order ----------

const stepOf = (plan, line) => plan.intent.steps.find(step => step.id === line.stepId)

export function supplierOf(plan, draft) {
  const line = draft.lines[0]
  return { id: stepOf(plan, line)?.supplier.id, name: plan.review?.evidence?.steps?.[line.stepId]?.name || 'Supplier' }
}

export function hasDecoration(plan, draft) {
  return draft.lines.some(line => stepOf(plan, line)?.kind === 'decoration')
}

export function hasGoods(plan, draft) {
  return draft.lines.some(line => stepOf(plan, line)?.kind === 'goods')
}

/** One line in words: { name, detail, quantity }. */
export function lineInfo(plan, line) {
  const selection = plan.review?.source?.selections?.find(item => item.selectionId === line.selectionId)
  const step = stepOf(plan, line)
  const options = (selection?.attributes || []).map(item => item.value).join(' / ')
  const work = (step?.placementIds || []).map(id => plan.review?.source?.placements?.find(item => item.id === id)).filter(Boolean)
    .map(placement => `${placement.method.label}, ${placement.location.label.toLowerCase()}`)
  return {
    name: selection?.description || 'Product',
    options,
    detail: [options, selection?.partCode, ...work, step?.kind === 'decoration' && !work.length ? 'decoration' : ''].filter(Boolean).join(' · '),
    quantity: count(line.quantityEach),
  }
}

export function draftShipment(plan, draft) {
  return plan.intent.shipments.find(item => item.id === draft.lines[0]?.shipmentId)
}

/** Where the goods go: "client, Austin" or "Print Partner, Dallas". */
export function destinationText(plan, draft) {
  const places = (draft.destinationSchedule || []).map(({ location }) => {
    if (!location) return 'address missing'
    const city = location.address?.city
    if (location.kind === 'client_address') return ['client', city].filter(Boolean).join(', ')
    if (location.kind === 'supplier_address') {
      const name = Object.values(plan.review?.evidence?.steps || {}).find(item => item.id === location.supplierId)?.name
      return [name || 'decorator', city].filter(Boolean).join(', ')
    }
    return city || 'address'
  })
  return [...new Set(places)].join('; ') || 'address missing'
}

/**
 * The rows on the screen: one per planned order with the PO placed for it (the live one, else
 * the last withdrawn one), and separately the withdrawn POs that were ordered again.
 */
export function purchaseRows(plan, issuedPOs = []) {
  const drafts = plan.drafts.filter(draft => draft.lines.length)
  const rows = drafts.map(draft => {
    const own = issuedPOs.filter(po => po.draftId === draft.id)
    return { draft, po: own.find(po => poState(po) !== 'withdrawn') || own.at(-1) || null }
  })
  const shown = new Set(rows.map(row => row.po?.id))
  const others = issuedPOs.filter(po => !shown.has(po.id))
  return {
    rows: [...rows, ...others.filter(po => poState(po) !== 'withdrawn').map(po => ({ draft: null, po }))],
    withdrawn: others.filter(po => poState(po) === 'withdrawn'),
  }
}

/** Planned orders that were withdrawn: the server doesn't let the same one be placed again. */
export function retiredDrafts(plan, issuedPOs = []) {
  const live = new Set(issuedPOs.filter(po => poState(po) !== 'withdrawn').map(po => po.draftId))
  return new Set(issuedPOs.filter(po => poState(po) === 'withdrawn' && !live.has(po.draftId)).map(po => po.draftId))
}
