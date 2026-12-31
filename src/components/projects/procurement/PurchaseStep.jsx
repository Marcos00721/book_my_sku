import { useCallback, useRef, useState } from 'react'
import { AlertTriangle, CalendarClock, History, Info } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { planEnvelope, salesOrderPath, savePlan, teamHandlesPos } from '../../../api/projects'
import { calendarDateLabel } from '../../../utils/format'
import { Action, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { DeliveryForm } from './DeliveryForm'
import { OrderDialog } from './OrderDialog'
import { PurchaseOrderRow } from './PurchaseOrderRow'
import { TrackingDialog } from './TrackingDialog'
import { WithdrawDialog } from './WithdrawDialog'
import { planBlockerMessages, reorderEnvelope } from './planBuilder'
import { purchaseRows, retiredDrafts, supplierOf, withdrawAllowed } from './poStatus'

/**
 * Order from the suppliers: say where and when once, then place each supplier's order.
 *   order       the approved order (a Sales Order in the API)
 *   purchasing  its purchasing plan with the purchase orders (useResource)
 */
export function PurchaseStep({ reference, order, purchasing, onChanged }) {
  const workspace = useWorkspace()
  const canEdit = workspace.canWrite('projects.edit')
  const owner = workspace.owner
  const canOrder = owner && workspace.writesAllowed
  const data = purchasing.data
  const plan = data?.plan
  const [changing, setChanging] = useState(false)
  // The delivery form needs the order's own details; the rows don't.
  const needsForm = Boolean(data) && canEdit && (!plan || changing)
  const detail = useResource(needsForm ? salesOrderPath(workspace.base, reference, order._id) : null)
  const [ordering, setOrdering] = useState(null) // { draftId, carry }
  const [withdrawing, setWithdrawing] = useState(null)
  const [tracking, setTracking] = useState(null) // { po, kind }
  const [ownerOnly, setOwnerOnly] = useState(false)
  const [again, setAgain] = useState({ draftId: null, error: null })
  const unconfirmed = useRef({}) // draftId -> plan sent without a clear answer
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])

  function changed(message) {
    setFlash(message)
    setChanging(false)
    purchasing.reload()
    onChanged?.()
  }

  if (purchasing.error && !data) return <section className="panel journey-body"><ErrorNotice error={purchasing.error} retry={purchasing.reload} /></section>

  const issuedPOs = data?.issuedPOs || []
  const suggestions = data?.suggestions

  if (!plan || changing) {
    return <section className="panel journey-body" aria-label="Purchase orders">
      {!canEdit
        ? <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>No purchase orders yet. Someone with edit access to projects can create them.</p></div>
        : detail.data
          ? <DeliveryForm reference={reference} order={detail.data} savedPlan={plan} suggestions={suggestions} retired={plan ? retiredDrafts(plan, issuedPOs) : undefined}
              close={plan ? () => setChanging(false) : null} saved={changed} />
          : detail.error ? <ErrorNotice error={detail.error} retry={detail.reload} /> : <ListSkeleton variant="list" label="Loading the order…" />}
    </section>
  }

  const { rows, withdrawn } = purchaseRows(plan, issuedPOs)
  const contacts = Object.fromEntries((suggestions?.suppliers || []).map(item => [item.supplierId, item]))
  const arrival = plan.intent.allocations.find(item => item.arrivalDate)?.arrivalDate
  const problems = planBlockerMessages(plan.blockers)
  const stale = data.attention?.state === 'review_needed'
  const orderedDraft = ordering && plan.drafts.find(draft => draft.id === ordering.draftId && draft.lines.length)
  const waitsForOwner = !owner && rows.some(row => !row.po)
  // The server says who may withdraw; an older one lets us find out by trying.
  const mayWithdraw = po => canEdit && !ownerOnly && (withdrawAllowed(po) ?? (owner || teamHandlesPos(workspace.base)))

  // A withdrawn order can't be placed again as it was: its items move to a new one, with the same costs.
  async function orderAgain(draft) {
    const envelope = unconfirmed.current[draft.id] || reorderEnvelope(planEnvelope(plan), draft.id)
    unconfirmed.current[draft.id] = envelope
    setAgain({ draftId: draft.id, error: null })
    try {
      await savePlan(workspace.base, reference, order._id, envelope)
      delete unconfirmed.current[draft.id]
      const next = envelope.drafts.at(-1)
      setAgain({ draftId: null, error: null })
      setOrdering({ draftId: next.id, carry: { from: draft.id, lines: Object.fromEntries(next.lines.map((line, index) => [line.id, draft.lines[index].id])) } })
      purchasing.reload()
      onChanged?.()
    } catch (error) {
      if (error.status && error.status < 500 && error.status !== 429) delete unconfirmed.current[draft.id]
      setAgain({ draftId: null, error })
    }
  }

  return <section className="panel journey-body" aria-label="Purchase orders">
    <SuccessNotice message={flash} onClose={clearFlash} />
    <div className="po-plan-line">
      <p><CalendarClock size={16} aria-hidden="true" /><span>{arrival ? <>Client needs it by <strong>{calendarDateLabel(arrival)}</strong></> : 'No delivery deadline set'}</span></p>
      {canEdit && <Action variant="text-button" onClick={() => setChanging(true)}>Change delivery</Action>}
    </div>
    {(stale || problems.length > 0) && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <div><p>{stale ? 'A supplier, address or product changed since this was saved. Open “Change delivery” and save it again.' : 'To fix before ordering:'}</p>
        {problems.length > 0 && <ul>{problems.map(text => <li key={text}>{text}</li>)}</ul>}</div></div>}
    {waitsForOwner && <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>The workspace owner places these orders, because they show cost prices.</p></div>}
    {ownerOnly && <p className="muted" role="status">Only the workspace owner can withdraw purchase orders in this workspace.</p>}
    <ErrorNotice error={again.error} />

    <ul className="po-rows">
      {rows.map(({ draft, po }) => <PurchaseOrderRow key={draft?.id || po.id} reference={reference} orderId={order._id} plan={plan} draft={draft} po={po}
        progress={data.operationalProgress} owner={owner} contact={draft ? contacts[supplierOf(plan, draft).id] : null} busy={Boolean(again.draftId)}
        actions={{
          order: canOrder ? () => setOrdering({ draftId: draft.id, carry: null }) : null,
          orderAgain: canOrder && draft ? () => orderAgain(draft) : null,
          withdraw: po && mayWithdraw(po) ? () => setWithdrawing(po) : null,
          track: kind => setTracking({ po, kind }),
        }} />)}
    </ul>

    {withdrawn.length > 0 && <details className="quote-history">
      <summary><History size={16} aria-hidden="true" /><span>Withdrawn orders ({withdrawn.length})</span></summary>
      <ul className="po-rows quote-history-body">
        {withdrawn.map(po => <PurchaseOrderRow key={po.id} reference={reference} orderId={order._id} plan={plan} draft={null} po={po} owner={owner} actions={{}} />)}
      </ul>
    </details>}

    {orderedDraft && <OrderDialog key={orderedDraft.id} reference={reference} orderId={order._id} plan={plan} costDraft={data.costDraft} draft={orderedDraft}
      supplier={supplierOf(plan, orderedDraft)} carry={ordering.carry}
      close={costsSaved => { setOrdering(null); if (costsSaved) purchasing.reload() }}
      done={number => { setOrdering(null); changed(`${number || 'The purchase order'} is ready. Now send it to ${supplierOf(plan, orderedDraft).name}.`) }} />}
    {withdrawing && <WithdrawDialog reference={reference} orderId={order._id} plan={plan} po={withdrawing} owner={owner}
      close={() => setWithdrawing(null)} done={() => { setWithdrawing(null); changed(`${withdrawing.documentNumber} withdrawn.`) }}
      refused={() => { setWithdrawing(null); setOwnerOnly(true) }} />}
    {tracking && <TrackingDialog reference={reference} orderId={order._id} plan={plan} po={tracking.po} kind={tracking.kind} progress={data.operationalProgress}
      supplierName={supplierOfPo(plan, tracking.po)} close={() => setTracking(null)} done={message => { setTracking(null); changed(message) }} />}
  </section>
}

function supplierOfPo(plan, po) {
  const draft = plan.drafts.find(item => item.id === po.draftId && item.lines.length)
  return draft ? supplierOf(plan, draft).name : po.document?.vendor?.name || ''
}
