import { useCallback, useMemo, useState } from 'react'
import { ChevronDown, Download, FileText, Info, Pencil, Plus, ReceiptText, RefreshCw, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { mutate } from '../../../services/workspace'
import {
  deleteInvoiceDraft, downloadInvoicePdf, invoiceListPath, invoicePath, invoiceProposalMissing, loadAllBefore, prepareInvoicePdf, proposeInvoiceRequest,
  proposesInvoices, readInvoice, salesOrdersRootPath,
} from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { askConfirm } from '../../common/confirm'
import { Badge } from '../../common/Badge'
import { DocumentEmailButton } from '../../mail/DocumentEmailButton'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { formatMoney } from '../quote/money'
import { InvoiceDialog } from './InvoiceDialog'
import { InvoiceDocument } from './InvoiceDocument'
import { calendarDate, dueText, friendlyInvoiceError, invoiceBlockerText, invoiceStatus } from './invoiceHelpers'
import '../../../styles/project-quote.css'

const requiredGrants = {
  'invoices.view': 'Invoices', 'products.view': 'Products', 'master_data.view': 'Master data', 'clients.view': 'Clients',
}

/**
 * Step 8: bill the client for a confirmed order (Sales Order in the API).
 * `onChanged` runs when invoices change so the project steps can update.
 */
export function ProjectInvoices({ project, goToOrders, onChanged }) {
  const workspace = useWorkspace()
  const missing = Object.entries(requiredGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  if (missing.length) {
    return <Empty title="Invoice access is limited" icon={<ReceiptText size={27} aria-hidden="true" />}>
      To see invoices you also need view access to: {missing.join(', ')}. Ask your workspace owner.
    </Empty>
  }
  return <InvoicesWorkspace project={project} goToOrders={goToOrders} onChanged={onChanged} />
}

function InvoicesWorkspace({ project, goToOrders, onChanged }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const invoices = useResource(invoiceListPath(workspace.base, reference), { load: loadAllBefore, retainDataOnError: true })
  const orders = useResource(salesOrdersRootPath(workspace.base, reference), { load: loadAllBefore })
  const [dialog, setDialog] = useState(null) // { draftId?, review? }
  const [openId, setOpenId] = useState(null)
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])
  const canAdd = workspace.canWrite('invoices.add')
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)

  const items = invoices.data?.items || []
  const orderItems = (orders.data?.items || []).filter(order => order.status !== 'cancelled')
  const orderNumber = id => (orders.data?.items || []).find(order => order._id === id)?.orderNumber
  const loading = invoices.loading || orders.loading
  const issuedItems = items.filter(item => item.status === 'issued')
  const draftItems = items.filter(item => item.status !== 'issued')

  function refresh() {
    invoices.reload()
    orders.reload()
  }

  // One click makes the invoice for everything left on the order. When nothing is missing it
  // opens ready to check and issue; otherwise it opens on what still has to be filled in.
  // With a draft already waiting, or on an older server, the invoice is filled in by hand.
  async function start() {
    if (draftItems.length || !proposesInvoices(workspace.base)) return setDialog({})
    setStarting(true)
    setStartError(null)
    try {
      const receipt = await mutate(...proposeInvoiceRequest(workspace.base, reference))
      invoices.reload()
      onChanged?.()
      setDialog({ draftId: receipt.draftId, review: Boolean(receipt.review?.issueAllowed) })
    } catch (error) {
      if (invoiceProposalMissing(workspace.base, error)) setDialog({})
      else setStartError(friendlyInvoiceError(error))
    } finally {
      setStarting(false)
    }
    return undefined
  }
  const createLabel = starting ? 'Preparing the invoice…' : <><Plus size={16} aria-hidden="true" />Create invoice</>

  return <div className="project-quote">
    <SuccessNotice message={flash} onClose={clearFlash} />

    <section className="panel quote-step" aria-label="Invoices">
      <div className="quote-step-head">
        <div>
          <h2>Invoices</h2>
          <p className="muted">Each invoice bills part or all of a confirmed order. Drafts are saved, so you can finish them later.</p>
        </div>
        <div className="quote-step-actions">
          <Action variant="text-button" onClick={refresh} aria-label="Refresh invoices"><RefreshCw size={15} aria-hidden="true" />Refresh</Action>
          {canAdd && orderItems.length > 0 && items.length > 0 && <Action onClick={start} disabled={loading || starting}>{createLabel}</Action>}
        </div>
      </div>

      <ErrorNotice error={friendlyInvoiceError(invoices.error)} retry={invoices.reload} />
      <ErrorNotice error={orders.error} retry={orders.reload} />
      <ErrorNotice error={startError} />

      {loading ? <ListSkeleton variant="list" label="Loading invoices…" /> : <>
        {orderItems.length === 0 && !orders.error && <div className="quote-callout"><Info size={16} aria-hidden="true" />
          <p>You can create an invoice once your client approves the quote. Record their approval first; that creates the order.</p>
          <Action variant="text-button" onClick={goToOrders}>Go to approval</Action>
        </div>}

        {items.length > 0
          ? <ul className="order-list">
              {[...draftItems, ...issuedItems].map(item => <li key={item.draftId}>
                <InvoiceRow item={item} orderNumber={orderNumber(item.source?.orderId)} open={openId === item.draftId}
                  toggle={() => setOpenId(current => current === item.draftId ? null : item.draftId)} />
                {openId === item.draftId && (item.status === 'issued'
                  ? <IssuedInvoice project={project} draftId={item.draftId} />
                  : <DraftInvoice reference={reference} item={item}
                      edit={() => setDialog({ draftId: item.draftId })}
                      review={() => setDialog({ draftId: item.draftId, review: true })}
                      removed={() => { setOpenId(null); setFlash('Draft invoice deleted.'); invoices.reload(); onChanged?.() }} />)}
              </li>)}
            </ul>
          : orderItems.length > 0 && !invoices.error && <Empty title="No invoices yet" icon={<ReceiptText size={27} aria-hidden="true" />}
              action={canAdd && <Action onClick={start} disabled={starting}>{createLabel}</Action>}>
              Bill your client for the confirmed order. Everything still to bill is filled in for you; check the invoice before it’s issued.
            </Empty>}
      </>}
    </section>

    {dialog && <InvoiceDialog reference={reference} orders={orderItems} invoices={items}
      draftId={dialog.draftId} startWithReview={Boolean(dialog.review)}
      close={() => { setDialog(null); invoices.reload(); onChanged?.() }}
      saved={() => invoices.reload()}
      done={receipt => {
        setDialog(null)
        setFlash(`Invoice ${receipt.invoiceNumber} issued for ${formatMoney(receipt.invoiceTotal)}. ${pdfNote[receipt.pdf?.state] || 'Download the PDF to send it to your client.'}`)
        setOpenId(receipt.draftId)
        invoices.reload()
        onChanged?.()
      }} />}
  </div>
}

// Issuing an invoice also prepares its PDF; the answer says how far that got.
const pdfNote = {
  ready: 'Its PDF is ready: download it or email it to your client.',
  pending: 'Its PDF isn’t finished yet: press “Finish PDF” below.',
  unavailable: 'Its PDF couldn’t be made right now: press “Download PDF” below to try again.',
}

function InvoiceRow({ item, orderNumber, open, toggle }) {
  const issued = item.status === 'issued'
  const status = invoiceStatus(item)
  return <button type="button" className="order-row" aria-expanded={open} onClick={toggle}>
    <ReceiptText size={18} aria-hidden="true" />
    <span className="order-row-main">
      <strong>{issued ? item.invoiceNumber : 'Draft invoice'}</strong>
      <span className="muted">{[orderNumber && `Order ${orderNumber}`, `${issued ? 'Issued' : 'Updated'} ${dateLabel(item.updatedAt)}`].filter(Boolean).join(' · ')}</span>
    </span>
    <span className="invoice-row-amount">
      <strong>{formatMoney(issued ? item.invoiceTotal : item.selectedGoodsAmount)}</strong>
      {!issued && <small className="muted">products so far</small>}
    </span>
    <Badge tone={status.tone}>{status.label}</Badge>
    <ChevronDown size={16} aria-hidden="true" className="order-row-chevron" />
  </button>
}

// A draft: what still needs doing, plus Continue / Delete.
function DraftInvoice({ reference, item, edit, review, removed }) {
  const workspace = useWorkspace()
  const detail = useResource(invoicePath(workspace.base, reference, item.draftId))
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState(null)
  const canEdit = workspace.canWrite('invoices.edit')
  const canDelete = workspace.canWrite('invoices.delete')

  async function remove() {
    const ok = await askConfirm({
      title: 'Delete this draft?', message: 'The draft invoice will be removed. Nothing was sent to the client.',
      confirmLabel: 'Delete draft', cancelLabel: 'Keep', tone: 'danger',
    })
    if (!ok) return
    setDeleting(true)
    setError(null)
    try {
      await deleteInvoiceDraft(workspace.base, reference, item.draftId, detail.data?.revision ?? item.revision)
      removed()
    } catch (problem) {
      setError(friendlyInvoiceError(problem))
    } finally {
      setDeleting(false)
    }
  }

  if (detail.loading) return <div className="order-detail"><ListSkeleton variant="list" label="Loading draft…" /></div>
  const data = detail.data
  const blockers = data?.blockers || []
  return <div className="order-detail">
    <ErrorNotice error={friendlyInvoiceError(detail.error)} retry={detail.reload} />
    {data && <>
      <dl className="quote-summary-grid">
        <div><dt>Invoice date</dt><dd>{calendarDate(data.commercial?.invoiceDate)}</dd></div>
        <div><dt>Due</dt><dd>{dueText(data.commercial?.invoiceDate, data.commercial?.dueDate)}</dd></div>
        <div><dt>Total so far</dt><dd>{formatMoney(data.invoiceTotal ?? data.provisionalTotal)}</dd></div>
      </dl>
      {blockers.length > 0
        ? <div className="quote-callout is-warning"><Info size={16} aria-hidden="true" />
            <div><p><strong>To finish this invoice</strong></p>
              <ul>{blockers.map(blocker => <li key={blocker.code || blocker}>{invoiceBlockerText(blocker)}</li>)}</ul></div>
          </div>
        : <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>This draft is ready to issue.</p></div>}
    </>}
    <ErrorNotice error={error} />
    <div className="quote-step-actions">
      {canEdit && <Action onClick={data?.issueAllowed ? review : edit} disabled={deleting}>
        {data?.issueAllowed ? 'Review and issue' : 'Continue draft'}
      </Action>}
      {canEdit && data?.issueAllowed && <Action variant="secondary" onClick={edit} disabled={deleting}><Pencil size={16} aria-hidden="true" />Edit</Action>}
      {!canEdit && <Action variant="secondary" onClick={review}><FileText size={16} aria-hidden="true" />View draft</Action>}
      {canDelete && <Action variant="text-button" className="project-line-remove" onClick={remove} disabled={deleting}>
        <Trash2 size={16} aria-hidden="true" />{deleting ? 'Deleting…' : 'Delete draft'}
      </Action>}
    </div>
  </div>
}

// An issued invoice: the frozen document, payment status, PDF and the email to the client.
function IssuedInvoice({ project, draftId }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const detail = useResource(invoicePath(workspace.base, reference, draftId))
  const [showDocument, setShowDocument] = useState(false)
  const invoiceId = detail.data?.invoiceId
  const emailRequest = useMemo(() => ({ kind: 'invoice', invoiceId }), [invoiceId])

  if (detail.loading) return <div className="order-detail"><ListSkeleton variant="list" label="Loading invoice…" /></div>
  if (!detail.data) return <div className="order-detail"><ErrorNotice error={friendlyInvoiceError(detail.error)} retry={detail.reload} /></div>
  const invoice = detail.data
  const document = invoice.document
  const balance = invoice.payment?.balance
  const status = invoiceStatus({ status: 'issued' }, invoice)

  return <div className="order-detail">
    <dl className="quote-summary-grid">
      <div><dt>Invoice total</dt><dd>{formatMoney(invoice.invoiceTotal)}</dd></div>
      {balance && <div><dt>Paid</dt><dd>{formatMoney(balance.confirmedApplied)}</dd></div>}
      {balance && <div><dt>Balance due</dt><dd>{formatMoney(balance.outstanding)}</dd></div>}
      <div><dt>Due</dt><dd>{dueText(document.invoiceDate, document.dueDate)}
        {status.label !== 'Issued' && <> <Badge tone={status.tone}>{status.label}</Badge></>}</dd></div>
    </dl>
    <div className="quote-step-actions">
      <InvoicePdfButton reference={reference} invoice={invoice} reload={detail.reload} />
      {invoiceId && workspace.canWrite('invoices.edit') && <DocumentEmailButton project={project} request={emailRequest} label="Email invoice" />}
      <Action variant="text-button" onClick={() => setShowDocument(value => !value)}>
        <FileText size={16} aria-hidden="true" />{showDocument ? 'Hide invoice' : 'View invoice'}
      </Action>
    </div>
    {showDocument && <InvoiceDocument invoice={document} />}
  </div>
}

// Issuing prepares the PDF, so it is usually ready and one click downloads it. A PDF that
// stopped part-way is finished first ("Finish PDF"); that can take a few seconds.
function InvoicePdfButton({ reference, invoice }) {
  const workspace = useWorkspace()
  const canPrepare = workspace.canWrite('invoices.edit')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const artifacts = invoice.artifact?.artifacts || []
  const existing = artifacts.find(item => item.readiness === 'ready')
  const unfinished = existing ? null : artifacts.find(item => item.retryable)
  if (!existing && !canPrepare) return null

  async function download() {
    setBusy(true)
    setError(null)
    try {
      let artifact = existing || await prepareInvoicePdf(workspace.base, reference, invoice,
        unfinished ? { artifactId: unfinished.artifactId, expectedArtifactRevision: unfinished.artifactRevision } : undefined)
      for (let tries = 0; artifact.readiness !== 'ready' && tries < 15; tries += 1) {
        await wait(2000)
        const fresh = await readInvoice(workspace.base, reference, invoice.draftId)
        artifact = (fresh.artifact?.artifacts || []).find(item => item.artifactId === artifact.artifactId) || artifact
      }
      if (artifact.readiness !== 'ready' && artifact.retryable && canPrepare) {
        // The first attempt stopped part-way: start it again once.
        artifact = await prepareInvoicePdf(workspace.base, reference, invoice, { artifactId: artifact.artifactId, expectedArtifactRevision: artifact.artifactRevision })
        for (let tries = 0; artifact.readiness !== 'ready' && tries < 15; tries += 1) {
          await wait(2000)
          const fresh = await readInvoice(workspace.base, reference, invoice.draftId)
          artifact = (fresh.artifact?.artifacts || []).find(item => item.artifactId === artifact.artifactId) || artifact
        }
      }
      if (artifact.readiness !== 'ready') throw new Error('The PDF is still being prepared. Please try again in a minute.')
      const blob = await downloadInvoicePdf(workspace.base, reference, artifact.artifactId)
      saveFile(blob, artifact.filename || `${invoice.invoiceNumber}.pdf`)
    } catch (problem) {
      setError(friendlyInvoiceError(problem))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Action onClick={download} disabled={busy}><Download size={16} aria-hidden="true" />{busy ? 'Preparing PDF…' : unfinished ? 'Finish PDF' : 'Download PDF'}</Action>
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
