import { useState } from 'react'
import { AlertTriangle, ClipboardCheck, Download, FileText, MessageSquareWarning, Pencil, RotateCcw, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { reopenQuoteRequest, withdrawQuoteRequest } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { MoreMenu } from '../../common/MoreMenu'
import { Action, ErrorNotice } from '../../workspace/Elements'
import { formatMoney } from './money'
import { QuoteDocument } from './QuoteDocument'
import { ReasonDialog } from './ReasonDialog'
import { statusTone, validityLabel } from './quoteForm'
import { useQuotePdf } from './useQuotePdf'

const statusWords = { active: 'With your client', expired: 'Expired', withdrawn: 'Withdrawn' }

/**
 * The quote your client has: its number and total, and the one thing to do next.
 * Everything used less often is behind "More".
 *   approval  { canRecord, record, response, askedForChanges }  the client's answer
 *   send      the buttons that get the quote to the client
 *   change    opens the form for a new version (null while it is open)
 *   waiting   saved changes the client doesn't have yet
 */
export function QuoteCard({ reference, quote, issued, canEdit, waiting = false, approval, send, change, changed, children }) {
  const workspace = useWorkspace()
  const pdf = useQuotePdf(reference, issued)
  const [dialog, setDialog] = useState(null) // 'withdraw' | 'reopen'
  const [showDocument, setShowDocument] = useState(false)
  const { status } = quote
  const active = status === 'active'
  const { document } = issued
  // The client asked for something else: changing the quote is then the next thing to do.
  const changeFirst = active && approval.askedForChanges && change
  const editing = canEdit && !change

  return <section className={active ? 'quote-issued' : 'quote-issued is-closed'} aria-label="Shared quote">
    <div className="quote-issued-head">
      <div>
        <span className="muted">Quote · version {document?.issuedRevision}</span>
        <h3>{quote.quoteNumber}</h3>
      </div>
      <Badge tone={statusTone(status)}>{statusWords[status] || status}</Badge>
    </div>

    <dl className="quote-facts">
      <div><dt>{document?.quotedChargesTotal ? 'Total' : 'Charges'}</dt>
        <dd>{formatMoney(document?.quotedChargesTotal || document?.knownQuotedCharges)}</dd></div>
      <div><dt>Client</dt><dd>{document?.customer?.name || '—'}</dd></div>
      <div><dt>Valid until</dt><dd>{validityLabel(issued.effectiveValidity || document?.validity)}</dd></div>
    </dl>

    {active && approval.askedForChanges && <div className="quote-callout is-warning">
      <MessageSquareWarning size={16} aria-hidden="true" />
      <p><strong>Your client asked for changes</strong>{approval.response?.recordedAt ? ` on ${dateLabel(approval.response.recordedAt)}` : ''}.
        {approval.response?.note ? <> They wrote: “{approval.response.note}”</> : ' They didn’t add a note.'}</p>
    </div>}
    {waiting && active && <div className="quote-callout is-warning">
      <AlertTriangle size={16} aria-hidden="true" />
      <p>You changed this quote after sharing it. Your client still has version {document?.issuedRevision}. Share it again below to send them the new one.</p>
    </div>}
    {status === 'withdrawn' && <p className="muted">This quote was withdrawn. Change it and share it again if your client still needs one.</p>}
    {status === 'expired' && <p className="muted">This quote has expired. Reopen it with a new date, or change it and share it again.</p>}

    <div className="quote-step-actions">
      {changeFirst && <Action onClick={change}><Pencil size={16} aria-hidden="true" />Change the quote</Action>}
      {active && !editing && approval.canRecord && <Action variant={changeFirst ? 'secondary' : ''} onClick={approval.record}>
        <ClipboardCheck size={16} aria-hidden="true" />Record client approval
      </Action>}
      {active && !editing && send}
      {canEdit && status === 'expired' && <Action onClick={() => setDialog('reopen')}><RotateCcw size={16} aria-hidden="true" />Reopen quote</Action>}
      {!active && change && <Action variant={status === 'expired' ? 'secondary' : ''} onClick={change}><Pencil size={16} aria-hidden="true" />Change the quote</Action>}
      <MoreMenu items={[
        active && { label: pdf.busy ? 'Preparing PDF…' : 'Download PDF', icon: Download, disabled: pdf.busy, onClick: pdf.download },
        { label: showDocument ? 'Hide quote' : 'View quote', icon: FileText, onClick: () => setShowDocument(value => !value) },
        active && change && !changeFirst && { label: 'Change the quote', icon: Pencil, onClick: change },
        active && editing && approval.canRecord && { label: 'Record client approval', icon: ClipboardCheck, onClick: approval.record },
        canEdit && (active || status === 'expired') && { label: 'Withdraw quote', icon: XCircle, danger: true, onClick: () => setDialog('withdraw') },
      ]} />
      {pdf.busy && <span className="muted quote-issued-hint" role="status">Preparing PDF…</span>}
    </div>
    <ErrorNotice error={pdf.error} />
    {children}
    {showDocument && <QuoteDocument document={document} validity={issued.effectiveValidity} />}

    {dialog === 'withdraw' && <ReasonDialog title="Withdraw quote?" actionLabel="Withdraw quote"
      description={`${quote.quoteNumber} will no longer be valid for the client.`}
      buildRequest={reason => withdrawQuoteRequest(workspace.base, reference, quote.quoteRevision, issued.issuedRevisionId, reason)}
      close={() => setDialog(null)} done={() => { setDialog(null); changed('Quote withdrawn.') }} />}
    {dialog === 'reopen' && <ReasonDialog title="Reopen quote" actionLabel="Reopen quote" askForDate
      description="Same quote number and prices, with a new valid-until date."
      buildRequest={(reason, validity) => reopenQuoteRequest(workspace.base, reference, quote.quoteRevision, issued.issuedRevisionId, reason, validity)}
      close={() => setDialog(null)} done={() => { setDialog(null); changed('Quote reopened.') }} />}
  </section>
}
