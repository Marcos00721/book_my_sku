import { useCallback, useState } from 'react'
import { ChevronDown, ClipboardCheck, Info, ReceiptText, ShoppingCart } from 'lucide-react'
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

/** "Order" tab: record the client's approval of the quote, and see Sales Orders. */
export function ProjectOrders({ project, goToQuote, goToInvoices }) {
  const workspace = useWorkspace()
  const missing = Object.entries(requiredGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  if (missing.length) {
    return <Empty title="Order access is limited">
      To see orders you also need view access to: {missing.join(', ')}. Ask your workspace owner.
    </Empty>
  }
  return <OrdersWorkspace project={project} goToQuote={goToQuote} goToInvoices={goToInvoices} />
}

function OrdersWorkspace({ project, goToQuote, goToInvoices }) {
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
  const hasOrderForQuote = issued && items.some(order => order.issuedRevisionId === issued.issuedRevisionId)

  return <div className="project-quote">
    <SuccessNotice message={flash} onClose={clearFlash} />
    <ErrorNotice error={quote.error} retry={quote.reload} />

    {!quote.loading && !hasOrderForQuote && <section className="panel quote-step">
      {quoteActive
        ? <div className="quote-step-head">
            <div>
              <h2>Client approved {quote.data.quote.quoteNumber}?</h2>
              <p className="muted">Record who approved it and how. This creates a Sales Order.</p>
            </div>
            {canEdit && <Action onClick={() => setRecording(true)}><ClipboardCheck size={16} aria-hidden="true" />Record client approval</Action>}
          </div>
        : <div className="quote-callout"><Info size={16} aria-hidden="true" />
            <p>{issued ? `Quote ${quote.data.quote.quoteNumber} is ${quote.data.quote.status}. Reopen or issue a new version to record approval.` : 'Issue a quote first. When the client approves it, record the approval here.'}</p>
            <Action variant="text-button" onClick={goToQuote}>Go to quote</Action>
          </div>}
    </section>}

    <section className="panel quote-step" aria-label="Sales orders">
      <div className="quote-step-head"><div><h2>Sales orders</h2></div></div>
      <ErrorNotice error={orders.error} retry={orders.reload} />
      {orders.loading ? <ListSkeleton variant="list" label="Loading orders…" /> : !orders.error && (items.length
        ? <ul className="order-list">
            {items.map(order => <li key={order._id}>
              <button type="button" className="order-row" aria-expanded={openOrderId === order._id}
                onClick={() => setOpenOrderId(current => current === order._id ? null : order._id)}>
                <ShoppingCart size={18} aria-hidden="true" />
                <span className="order-row-main"><strong>{order.orderNumber}</strong><span className="muted">Confirmed {dateLabel(order.createdAt)}</span></span>
                <Badge tone="success">{order.status === 'confirmed' ? 'Confirmed' : order.status}</Badge>
                <ChevronDown size={16} aria-hidden="true" className="order-row-chevron" />
              </button>
              {openOrderId === order._id && <OrderDetail reference={reference} orderId={order._id} />}
            </li>)}
          </ul>
        : <Empty title="No orders yet" icon={<ShoppingCart size={27} aria-hidden="true" />}>
            When the client approves a quote, record it above to create a Sales Order.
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
        <h2>Next: bill the client</h2>
        <p className="muted">Create an invoice from the confirmed order — for everything, or just part of it.</p>
      </div>
      <Action variant="secondary" onClick={goToInvoices}><ReceiptText size={16} aria-hidden="true" />Go to invoices</Action>
    </section>}

    {recording && issued && <AcceptanceDialog reference={reference} clientId={project.clientId} issued={issued}
      close={() => setRecording(false)}
      done={receipt => {
        setRecording(false)
        setFlash(`Order ${receipt.orderNumber} created.`)
        setPages([])
        orders.reload()
        quote.reload()
        setOpenOrderId(receipt.orderId)
      }} />}
  </div>
}

function OrderDetail({ reference, orderId }) {
  const workspace = useWorkspace()
  const order = useResource(salesOrderPath(workspace.base, reference, orderId))
  if (order.loading) return <ListSkeleton variant="list" label="Loading order…" />
  if (!order.data) return <ErrorNotice error={order.error} retry={order.reload} />
  const { acceptance, document } = order.data
  const evidence = acceptance.evidence
  return <div className="order-detail">
    <QuoteDocument document={document} />
    <details className="quote-history">
      <summary><ClipboardCheck size={16} aria-hidden="true" /><span>Client approval</span><ChevronDown size={16} aria-hidden="true" /></summary>
      <dl className="quote-summary-grid quote-history-body">
        <div><dt>Approved by</dt><dd>{evidence.buyerName} · {evidence.businessCapacity}</dd></div>
        <div><dt>How</dt><dd>{methodLabels[evidence.method] || evidence.method}</dd></div>
        <div><dt>When</dt><dd>{dateLabel(evidence.approvalReceivedAt)}</dd></div>
        <div><dt>Reference</dt><dd>{evidence.evidenceReference}</dd></div>
        <div><dt>Why they can approve</dt><dd>{evidence.authorityBasis}</dd></div>
        <div><dt>Recorded</dt><dd>{dateLabel(acceptance.recordedAt)}</dd></div>
      </dl>
    </details>
    <PurchasingPlan reference={reference} order={order.data} />
  </div>
}
