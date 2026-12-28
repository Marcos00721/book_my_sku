import { useState } from 'react'
import { Check, ClipboardCheck, Copy, Download, FileText, Link2, Link2Off, Mail, RotateCcw, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import {
  createClientLinkRequest, downloadQuotePdf, readQuotePdf, reopenQuoteRequest, requestQuotePdf, turnOffClientLinkRequest, withdrawQuoteRequest,
} from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { Action, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from './money'
import { QuoteDocument } from './QuoteDocument'
import { ReasonDialog } from './ReasonDialog'
import { statusLabel, statusTone, validityLabel } from './quoteForm'
import { quoteLinkError } from './clientLink'

/** The finalized ("issued") quote: number, status, document, PDF, email, withdraw and reopen. */
export function IssuedQuoteCard({ reference, quote, issued, canEdit, changed, goToOrders, goToEmail }) {
  const [dialog, setDialog] = useState(null) // 'withdraw' | 'reopen' | null
  const [showDocument, setShowDocument] = useState(false)
  const status = quote.status
  const workspace = useWorkspace()

  return <section className="quote-issued" aria-label="Issued quote">
    <div className="quote-issued-head">
      <div>
        <span className="muted">Final quote · version {issued.document.issuedRevision}</span>
        <h3>{quote.quoteNumber}</h3>
      </div>
      <Badge tone={statusTone(status)}>{statusLabel(status)}</Badge>
    </div>

    <dl className="quote-summary-grid">
      <div><dt>Valid until</dt><dd>{validityLabel(issued.effectiveValidity || issued.document.validity)}</dd></div>
      <div><dt>{issued.document.quotedChargesTotal ? 'Quote total' : 'Quoted charges'}</dt>
        <dd>{formatMoney(issued.document.quotedChargesTotal || issued.document.knownQuotedCharges)}</dd></div>
      <div><dt>Customer</dt><dd>{issued.document.customer?.name}</dd></div>
    </dl>

    <div className="quote-step-actions">
      {status === 'active' && <PdfButton reference={reference} issued={issued} />}
      {status === 'active' && goToEmail && workspace.can('mail.view') && <Action variant="secondary" onClick={goToEmail}>
        <Mail size={16} aria-hidden="true" />Email to client
      </Action>}
      {status === 'active' && goToOrders && <Action variant="secondary" onClick={goToOrders}>
        <ClipboardCheck size={16} aria-hidden="true" />Client approved? Record it
      </Action>}
      <Action variant="text-button" onClick={() => setShowDocument(value => !value)}>
        <FileText size={16} aria-hidden="true" />{showDocument ? 'Hide quote' : 'View quote'}
      </Action>
      {canEdit && status === 'expired' && <Action variant="secondary" onClick={() => setDialog('reopen')}>
        <RotateCcw size={16} aria-hidden="true" />Reopen quote
      </Action>}
      {canEdit && (status === 'active' || status === 'expired') && <Action variant="text-button" className="project-line-remove" onClick={() => setDialog('withdraw')}>
        <XCircle size={16} aria-hidden="true" />Withdraw
      </Action>}
    </div>
    {status === 'active' && goToOrders && <p className="muted quote-issued-hint">Send it to your client: download the PDF{goToEmail && workspace.can('mail.view') ? ' or email it straight from here' : ''}. When they say yes, record their approval.</p>}
    {status === 'withdrawn' && <p className="muted">This quote was withdrawn. Make a new version if your client still needs one.</p>}
    {status === 'expired' && <p className="muted">This quote has expired. Reopen it with a new date, or make a new version.</p>}

    {status === 'active' && canEdit && goToOrders && <ClientLink reference={reference} issued={issued} />}

    {showDocument && <QuoteDocument document={issued.document} />}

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

/**
 * A private link where the client sees this quote, approves it with a code sent to their
 * email, or asks for changes. Making a new link turns off the old one. The server shows a
 * link only when it is made, so after a reload the user makes a fresh one.
 */
function ClientLink({ reference, issued }) {
  const workspace = useWorkspace()
  const create = useMutation()
  const turnOff = useMutation()
  const [link, setLink] = useState(null)
  const [copied, setCopied] = useState(false)

  async function make() {
    const result = await create.run(...createClientLinkRequest(workspace.base, reference, issued))
    if (result) {
      setLink(result.data)
      setCopied(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function stop() {
    const result = await turnOff.run(...turnOffClientLinkRequest(workspace.base, reference, link))
    if (result) setLink({ ...link, ...result.data, url: null, revoked: true })
  }

  const busy = create.pending || turnOff.pending
  const live = link?.url && !link.revoked
  return <div className="quote-client-link">
    <div className="quote-client-link-head">
      <Link2 size={16} aria-hidden="true" />
      <div>
        <strong>Approval link for your client</strong>
        <p className="muted">They can see this quote, approve it with a code sent to their email, or ask for changes. No login needed.</p>
      </div>
    </div>
    {live && <div className="quote-client-link-row">
      <Field className="quote-client-link-field" label="Approval link" value={link.url} readOnly onFocus={event => event.target.select()} />
      <Action variant="secondary" onClick={copy}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}</Action>
      <Action variant="text-button" className="project-line-remove" disabled={busy} onClick={stop}><Link2Off size={16} aria-hidden="true" />Turn off</Action>
    </div>}
    {live && <p className="muted quote-client-link-note">Works until {dateLabel(link.expiresAt)}. Anyone with the link can see the quote, so send it only to your client.</p>}
    {link?.revoked && <p className="muted quote-client-link-note">The link is off. Your client can’t open it any more.</p>}
    {!live && <Action variant="secondary" disabled={busy} onClick={make}>
      <Link2 size={16} aria-hidden="true" />{create.pending ? 'Making link…' : create.uncertain ? 'Retry' : link ? 'Make a new link' : 'Make approval link'}
    </Action>}
    <ErrorNotice error={quoteLinkError(create.error || turnOff.error)} />
  </div>
}

// Generating a PDF can take a few seconds, so we ask the server a few times.
export function PdfButton({ reference, issued, variant }) {
  const workspace = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function download() {
    setBusy(true)
    setError(null)
    try {
      let artifact = await requestQuotePdf(workspace.base, reference, issued)
      for (let tries = 0; artifact.readiness !== 'ready' && tries < 15; tries += 1) {
        await wait(2000)
        artifact = await readQuotePdf(workspace.base, reference, artifact.artifactId)
      }
      if (artifact.readiness !== 'ready') throw new Error('The PDF is still being prepared. Please try again in a minute.')
      const blob = await downloadQuotePdf(artifact.downloadPath)
      saveFile(blob, artifact.filename || 'quote.pdf')
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Action variant={variant} onClick={download} disabled={busy}><Download size={16} aria-hidden="true" />{busy ? 'Preparing PDF…' : 'Download PDF'}</Action>
    <ErrorNotice error={error} />
  </>
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
