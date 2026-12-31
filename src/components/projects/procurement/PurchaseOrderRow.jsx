import { useState } from 'react'
import { ChevronDown, Download, Mail, Package, Paintbrush, RotateCcw, Truck, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { calendarDateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { MoreMenu } from '../../common/MoreMenu'
import { DocumentEmailButton } from '../../mail/DocumentEmailButton'
import { Action, ErrorNotice } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import {
  canEmail, destinationText, draftShipment, hasDecoration, hasGoods, lineInfo, poBadge, poState, supplierOf, trackingChoices, trackingKinds,
} from './poStatus'
import { usePoPdf } from './usePoPdf'

/**
 * One purchase order on one line: supplier, what, when, cost, and the one next thing to do.
 *   owner     may see prices, place the order, and get its PDF and email
 *   actions   { order, orderAgain, withdraw, track(kind) }; a missing one isn't offered
 *   contact   who the order would be emailed to
 */
export function PurchaseOrderRow({ reference, orderId, plan, draft, po, progress, owner, contact, busy, actions }) {
  const workspace = useWorkspace()
  const [open, setOpen] = useState(false)
  const pdf = usePoPdf(reference, orderId, po)
  const supplier = draft ? supplierOf(plan, draft) : { name: po.document?.vendor?.name || 'Supplier' }
  const lines = draft ? draft.lines.map(line => ({ id: line.id, ...lineInfo(plan, line) })) : []
  const shipment = draft && draftShipment(plan, draft)
  const pieces = lines.reduce((sum, line) => sum + line.quantity, 0)
  const names = [...new Set(lines.map(line => line.name))]
  const badge = poBadge(po)
  const state = poState(po)
  const live = po && state !== 'withdrawn'
  const totals = po?.document?.totals
  const total = totals && (totals.reviewedCostTotal || totals.knownCostSubtotal)
  const Icon = draft && hasDecoration(plan, draft) && !hasGoods(plan, draft) ? Paintbrush : Package

  // The one next thing to do. Everything else is under "More".
  const tracking = live && actions.track ? trackingChoices(po, progress) : []
  const emailable = Boolean(owner && live && canEmail(po) && workspace.canWrite('mail.add'))
  const next = !po ? 'order' : !live ? 'again' : emailable ? 'email' : tracking.length ? 'track' : 'pdf'

  return <li className={live ? 'po-row is-placed' : 'po-row'}>
    <div className="po-row-main">
      <span className="po-row-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="po-row-text">
        <div className="po-row-title"><strong>{supplier.name}</strong><Badge tone={badge.tone}>{badge.label}</Badge></div>
        <span className="muted">{[po?.documentNumber, names.length > 2 ? `${names[0]} +${names.length - 1} more` : names.join(', '),
          pieces ? `${pieces.toLocaleString()} pcs` : ''].filter(Boolean).join(' · ')}</span>
        {shipment && <span className="muted po-row-ship"><Truck size={14} aria-hidden="true" />{shipment.method === 'internal'
          ? 'Stays with the same supplier for the next step'
          : `Ships ${shipment.date ? calendarDateLabel(shipment.date) : '(no date)'} to ${destinationText(plan, draft)}`}</span>}
      </div>
      {total && <strong className="po-row-total">{formatMoney(total)}</strong>}
      <div className="po-row-actions">
        {next === 'order' && actions.order && <Action onClick={actions.order} aria-label={`Order from ${supplier.name}`}>Order</Action>}
        {next === 'again' && actions.orderAgain && <Action variant="secondary" disabled={busy} onClick={actions.orderAgain}>
          <RotateCcw size={15} aria-hidden="true" />{busy ? 'Preparing…' : 'Order again'}
        </Action>}
        {emailable && <DocumentEmailButton project={{ reference }} label="Email to supplier" variant="" request={emailRequest(po.id)} />}
        {next === 'track' && <Action onClick={() => actions.track(tracking[0])}>{trackingKinds[tracking[0]].action}</Action>}
        {next === 'pdf' && owner && <Action variant="secondary" disabled={pdf.busy} onClick={pdf.download} aria-label={`Download PDF for ${po.documentNumber}`}>
          <Download size={15} aria-hidden="true" />{pdf.busy ? 'Preparing…' : 'Download PDF'}
        </Action>}
        <MoreMenu name={po?.documentNumber || supplier.name} items={po ? [
          owner && next !== 'pdf' && { label: 'Download PDF', icon: Download, disabled: pdf.busy, onClick: pdf.download },
          ...tracking.slice(next === 'track' ? 1 : 0).map(kind => ({ label: trackingKinds[kind].action, icon: Truck, onClick: () => actions.track(kind) })),
          live && actions.withdraw && { label: 'Withdraw order', icon: XCircle, danger: true, onClick: actions.withdraw },
        ] : []} />
        {lines.length > 0 && <button type="button" className="po-row-toggle" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} items from ${supplier.name}`}
          onClick={() => setOpen(value => !value)}><ChevronDown size={18} aria-hidden="true" /></button>}
      </div>
    </div>
    {pdf.busy && next !== 'pdf' && <p className="muted po-row-note" role="status">Preparing PDF…</p>}
    <ErrorNotice error={pdf.error} />
    {open && <div className="po-row-details">
      <ul>{lines.map(line => <li key={line.id}><span><strong>{line.name}</strong>{line.detail && <span className="muted">{line.detail}</span>}</span>
        <span>{line.quantity.toLocaleString()} pcs</span></li>)}</ul>
      {contact && <p className="muted"><Mail size={14} aria-hidden="true" />{contact.contact
        ? `Order contact: ${[contact.contact.name, contact.contact.email].filter(Boolean).join(' · ')}`
        : 'No main contact with an email yet. Choose one on the supplier page to email this order.'}</p>}
    </div>}
  </li>
}

// One object per PO, kept the same between renders: the email button asks again when it changes.
const emailRequests = new Map()
function emailRequest(poId) {
  if (!emailRequests.has(poId)) emailRequests.set(poId, { kind: 'purchase_order', poIds: [poId] })
  return emailRequests.get(poId)
}
