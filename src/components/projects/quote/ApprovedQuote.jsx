import { useState } from 'react'
import { CheckCircle2, Download, FileText, Info, Pencil } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { issuedQuotesPath, salesOrderPath } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { MoreMenu } from '../../common/MoreMenu'
import { Action, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { HistoryPanel } from './HistoryPanel'
import { QuoteDocument } from './QuoteDocument'
import { formatMoney } from './money'
import { useQuotePdf } from './useQuotePdf'

const methodWords = { email: 'by email', phone: 'on a phone call', in_person: 'in person' }

/**
 * The client said yes: who, how and when, with the approved quote and its order number.
 * `unlock` opens the approved quote for changes; null when that isn't possible.
 */
export function ApprovedQuote({ reference, order, quoteData, cancelled = false, unlock }) {
  const workspace = useWorkspace()
  const detail = useResource(salesOrderPath(workspace.base, reference, order._id))
  const { quote, issued } = quoteData
  const pdf = useQuotePdf(reference, issued)
  const [showDocument, setShowDocument] = useState(false)
  if (detail.loading) return <ListSkeleton variant="list" label="Loading the approval…" />
  if (!detail.data) return <ErrorNotice error={detail.error} retry={detail.reload} />

  const { acceptance = {}, document } = detail.data
  const evidence = acceptance.evidence || {}
  // The client approved on the quote link, with a code sent to their email.
  const online = acceptance.kind === 'customer_email_otp'
  const how = online ? 'online' : methodWords[evidence.method] || ''
  const who = [evidence.buyerName, evidence.businessCapacity].filter(Boolean).join(', ')

  return <section className="quote-step" aria-label="Approved quote">
    <div className={cancelled ? 'quote-issued is-closed' : 'quote-issued is-approved'}>
      <div className="quote-approved">
        {cancelled ? <Info size={24} aria-hidden="true" /> : <CheckCircle2 size={24} aria-hidden="true" />}
        <div>
          <h3>{cancelled ? 'The approved order was cancelled' : `Approved${who ? ` by ${who}` : ''}`}</h3>
          <p className="muted">{cancelled
            ? 'This quote can’t be approved or changed any more.'
            : [how && `${how[0].toUpperCase()}${how.slice(1)}`, dateLabel(evidence.approvalReceivedAt || acceptance.recordedAt)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <dl className="quote-facts">
        <div><dt>{document?.quotedChargesTotal ? 'Total' : 'Charges'}</dt><dd>{formatMoney(document?.quotedChargesTotal || document?.knownQuotedCharges)}</dd></div>
        <div><dt>Quote</dt><dd>{quote.quoteNumber}</dd></div>
        <div><dt>Order</dt><dd>{order.orderNumber}</dd></div>
      </dl>
      <div className="quote-step-actions">
        <Action variant="secondary" aria-expanded={showDocument} onClick={() => setShowDocument(value => !value)}>
          <FileText size={16} aria-hidden="true" />{showDocument ? 'Hide quote' : 'View quote'}
        </Action>
        <MoreMenu items={[
          quote.status === 'active' && { label: 'Download PDF', icon: Download, disabled: pdf.busy, onClick: pdf.download },
          unlock && { label: 'Change approved quote', icon: Pencil, onClick: unlock },
        ]} />
        {pdf.busy && <span className="muted quote-issued-hint" role="status">Preparing PDF…</span>}
      </div>
      <ErrorNotice error={pdf.error} />
      {showDocument && <QuoteDocument document={document} />}
    </div>
    <HistoryPanel path={issuedQuotesPath(workspace.base, reference)} title="Earlier versions"
      describe={item => `${item.quoteNumber} · version ${item.issuedRevision}`} />
  </section>
}
