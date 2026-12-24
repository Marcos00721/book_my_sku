import { useCallback, useState } from 'react'
import { ChevronDown, ClipboardCheck, Hourglass, Info, MessageSquareWarning, ReceiptText, ShoppingCart } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { customerQuotePath, salesOrderPath, salesOrdersPath } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { PaginationNav } from '../../workspace/Pagination'
import { SuccessNotice } from '../SuccessNotice'
import { QuoteDocument } from '../quote/QuoteDocument'
import { AcceptanceDialog } from './AcceptanceDialog'
import { PurchasingPlan } from '../procurement/PurchasingPlan'
import '../../../styles/project-quote.css'

const requiredGrants = { 'products.view': 'Products', 'master_data.view': 'Master data', 'clients.view': 'Clients' }
const methodLabels = { email: 'Email', phone: 'Phone call', in_person: 'In person' }

/**
 * Step 7: record the client's approval of the quote. That creates a confirmed order
 * (a Sales Order in the API), where purchasing is planned.
 * `onChanged` runs after an order is created so the project steps can update.
 */
export function ProjectOrders({ project, goToQuote, goToInvoices, onChanged }) {
  const workspace = useWorkspace()
  const missing = Object.entries(requiredGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  if (missing.length) {
    return <Empty title="Order access is limited">
      To see orders you also need view access to: {missing.join(', ')}. Ask your workspace owner.
    </Empty>
  }
  return <OrdersWorkspace project={project} goToQuote={goToQuote} goToInvoices={goToInvoices} onChanged={onChanged} />
}

function OrdersWorkspace({ project, goToQuote, goToInvoices, onChanged }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const quote = useResource(customerQuotePath(workspace.base, reference))
  const [pages, setPages] = useState([])
  const orders = useResource(salesOrdersPath(workspace.base, reference, pages.at(-1)))
  const [recording, setRecording] = useState(false)
  const [openOrderId, setOpenOrderId] = useState(null)
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])
  const canEdit = workspace.canWrite('projects.edit')

  const issued = quote.data?.issued
  const quoteActive = quote.data?.quote?.status === 'active'
  const items = orders.data?.items || []
  // The server says where the quote stands (project.business); older servers don't, so fall back.
  const business = project.business
  const accepted = business?.acceptedBasis
  const revisedWaiting = Boolean(accepted?.active && business.quote && business.quote.issuedRevisionId !== accepted.issuedRevisionId)
  const hasOrderForQuote = business
    ? Boolean(accepted) && !revisedWaiting
    : issued && items.some(order => order.issuedRevisionId === issued.issuedRevisionId)
  const canRecord = business ? Boolean(business.allowedActions?.recordApproval) : canEdit
  const response = business?.quote?.lastResponse

  return <div className="project-quote">
    <SuccessNotice message={flash} onClose={clearFlash} />
    <ErrorNotice error={quote.error} retry={quote.reload} />

    {business?.commercialStatus === 'agreement_cancelled' && <div className="quote-callout is-warning"><Info size={16} aria-hidden="true" />
      <p>The approved order was cancelled, so this quote can’t be approved or changed any more.</p></div>}

    {!quote.loading && !hasOrderForQuote && business?.commercialStatus !== 'agreement_cancelled' && <section className="panel quote-step">
      {business?.commercialStatus === 'changes_requested' && <div className="quote-callout is-warning">
        <MessageSquareWarning size={16} aria-hidden="true" />
        <p><strong>Your client asked for changes</strong>{response?.recordedAt ? ` on ${dateLabel(response.recordedAt)}` : ''}.
          {response?.note ? <> They wrote: “{response.note}”</> : ' They didn’t add a note.'} Change the quote and send the new version.</p>
        <Action variant="text-button" onClick={goToQuote}>Go to quote</Action>
      </div>}
      {quoteActive
        ? <div className="approval-waiting">
            <span className="approval-waiting-icon" aria-hidden="true"><Hourglass size={20} /></span>
            <div>
              <h2>{revisedWaiting ? `Client approved the revised quote ${quote.data.quote.quoteNumber}?` : `Client approved ${quote.data.quote.quoteNumber}?`}</h2>
              <p className="muted">{revisedWaiting
                ? `Write down who said yes and how. Order ${accepted.orderNumber} is updated to match. This is not a payment.`
                : 'Write down who said yes and how (email, phone or in person). We’ll create the confirmed order for you. This is not a payment.'}</p>
            </div>
            {canRecord && <Action onClick={() => setRecording(true)}><ClipboardCheck size={16} aria-hidden="true" />Record client approval</Action>}
          </div>
        : <div className="quote-callout"><Info size={16} aria-hidden="true" />
            <p>{issued
              ? `Quote ${quote.data.quote.quoteNumber} is ${quote.data.quote.status === 'expired' ? 'expired' : 'no longer active'}. Reopen it or make a new version to record approval.`
              : 'Finalize the quote first. When your client approves it, record the approval here.'}</p>
            <Action variant="text-button" onClick={goToQuote}>Go to quote</Action>
          </div>}
    </section>}

    <section className="panel quote-step" aria-label="Confirmed orders">
      <div className="quote-step-head"><div><h2>Confirmed orders</h2></div></div>
      <ErrorNotice error={orders.error} retry={orders.reload} />
      {orders.loading ? <ListSkeleton variant="list" label="Loading orders…" /> : !orders.error && (items.length
        ? <ul className="order-list">
            {items.map(order => <li key={order._id}>
              <button type="button" className="order-row" aria-expanded={openOrderId === order._id}
                onClick={() => setOpenOrderId(current => current === order._id ? null : order._id)}>
                <ShoppingCart size={18} aria-hidden="true" />
                <span className="order-row-main"><strong>{order.orderNumber}</strong><span className="muted">Confirmed {dateLabel(order.createdAt)} · open to see the order and plan purchasing</span></span>
                <Badge tone="success">{order.status === 'confirmed' ? 'Confirmed' : order.status}</Badge>
                <ChevronDown size={16} aria-hidden="true" className="order-row-chevron" />
              </button>
              {openOrderId === order._id && <OrderDetail reference={reference} orderId={order._id} />}
            </li>)}
          </ul>
        : <Empty title="No orders yet" icon={<ShoppingCart size={27} aria-hidden="true" />}>
            When your client approves the quote, record it above. The confirmed order appears here.
          </Empty>)}
      {(pages.length > 0 || orders.data?.next) && <div className="quote-history-pager">
        <PaginationNav label="Sales order pages" page={pages.length + 1} previousLabel="Newer" nextLabel="Older"
          hasPrevious={pages.length > 0} hasNext={Boolean(orders.data?.next)}
          onPrevious={() => setPages(current => current.slice(0, -1))}
          onNext={() => setPages(current => [...current, orders.data.next])} />
      </div>}
    </section>

    {items.length > 0 && goToInvoices && workspace.can('invoices.view') && <section className="panel project-next-step">
      <div>
        <h2>Next: create the invoice</h2>
        <p className="muted">Bill your client for the confirmed order: everything at once, or just part of it.</p>
      </div>
      <Action onClick={goToInvoices}><ReceiptText size={16} aria-hidden="true" />Create invoice</Action>
    </section>}

    {recording && issued && <AcceptanceDialog reference={reference} clientId={project.clientId} contactId={project.contactId} issued={issued}
      revised={revisedWaiting}
      close={() => setRecording(false)}
      done={receipt => {
        setRecording(false)
        setFlash(revisedWaiting
          ? `Order ${receipt.orderNumber || accepted.orderNumber} is updated to the revised quote.`
          : `Confirmed order ${receipt.orderNumber} created. You can now plan purchasing below and create the invoice.`)
        setPages([])
        orders.reload()
        quote.reload()
        setOpenOrderId(receipt.orderId)
        onChanged?.()
      }} />}
  </div>
}

function OrderDetail({ reference, orderId }) {
  const workspace = useWorkspace()
  const order = useResource(salesOrderPath(workspace.base, reference, orderId))
  if (order.loading) return <ListSkeleton variant="list" label="Loading order…" />
  if (!order.data) return <ErrorNotice error={order.error} retry={order.reload} />
  const { acceptance, document } = order.data
  const evidence = acceptance.evidence || {}
  // The client approved on the quote link, with a code sent to their email.
  const online = acceptance.kind === 'customer_email_otp'
  return <div className="order-detail">
    <QuoteDocument document={document} />
    <details className="quote-history">
      <summary><ClipboardCheck size={16} aria-hidden="true" /><span>Client approval</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <dl className="quote-summary-grid quote-history-body">
        <div><dt>Approved by</dt><dd>{[evidence.buyerName, evidence.businessCapacity].filter(Boolean).join(' · ') || '—'}</dd></div>
        <div><dt>How</dt><dd>{online ? 'Online, with a code sent to their email' : methodLabels[evidence.method] || evidence.method || '—'}</dd></div>
        {evidence.approvalReceivedAt && <div><dt>When</dt><dd>{dateLabel(evidence.approvalReceivedAt)}</dd></div>}
        {/* Older approvals also kept these. */}
        {evidence.evidenceReference && <div><dt>Reference</dt><dd>{evidence.evidenceReference}</dd></div>}
        {evidence.authorityBasis && <div><dt>Why they can approve</dt><dd>{evidence.authorityBasis}</dd></div>}
        <div><dt>Recorded</dt><dd>{dateLabel(acceptance.recordedAt)}</dd></div>
      </dl>
    </details>
    <PurchasingPlan reference={reference} order={order.data} />
  </div>
}
