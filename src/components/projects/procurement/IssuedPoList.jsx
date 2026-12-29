import { useState } from 'react'
import { Download, FileCheck2, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import {
  downloadPoPdf, planEnvelope, posAreOwnerOnly, preparePoDocuments, readPoDocuments, readPoPrintViews, reviewProcurement, withdrawPosRequest,
} from '../../../api/projects'
import { ApiError } from '../../../services/api'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { DocumentEmailButton } from '../../mail/DocumentEmailButton'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'

/**
 * Issued purchase orders. The Owner (`owner`) also gets the PDF and the email to the
 * supplier: both show cost prices. The team sees which POs exist and can withdraw one
 * that was never sent, when the server lets the team handle POs.
 */
export function IssuedPoList({ reference, orderId, plan, issuedPOs, canEdit, changed, owner = false }) {
  const [withdrawing, setWithdrawing] = useState(null)
  const [ownerOnly, setOwnerOnly] = useState(false)
  if (!issuedPOs.length) return null
  return <div className="quote-step">
    <h4 className="quote-subheading">Issued purchase orders</h4>
    <ul className="order-list">
      {issuedPOs.map(po => <li key={po.id} className="issued-po">
        <FileCheck2 size={18} aria-hidden="true" />
        <div className="order-row-main">
          <strong>{po.documentNumber}</strong>
          <span className="muted">{[po.document?.vendor?.name, `issued ${dateLabel(po.issuedAt)}`, totalText(po)].filter(Boolean).join(' · ')}</span>
        </div>
        <Badge tone={po.status === 'withdrawn' ? 'danger' : 'success'}>{po.status === 'withdrawn' ? 'Withdrawn' : 'Approved · not sent'}</Badge>
        {owner && <PdfButton reference={reference} orderId={orderId} po={po} />}
        {owner && po.status !== 'withdrawn' && <DocumentEmailButton project={{ reference }} label="Email to supplier"
          request={emailRequest(po.id)} />}
        {canEdit && !ownerOnly && po.status !== 'withdrawn' && <Action variant="text-button" className="project-line-remove" onClick={() => setWithdrawing(po)}>
          <XCircle size={15} aria-hidden="true" />Withdraw
        </Action>}
      </li>)}
    </ul>
    {ownerOnly && <p className="muted" role="status">Only the workspace owner can withdraw purchase orders in this workspace.</p>}
    {withdrawing && <WithdrawDialog reference={reference} orderId={orderId} plan={plan} po={withdrawing} owner={owner}
      close={() => setWithdrawing(null)} done={() => { setWithdrawing(null); changed(`${withdrawing.documentNumber} withdrawn.`) }}
      refused={() => { setWithdrawing(null); setOwnerOnly(true) }} />}
  </div>
}

// One object per PO, kept the same between renders: the email button asks again when it changes.
const emailRequests = new Map()
function emailRequest(poId) {
  if (!emailRequests.has(poId)) emailRequests.set(poId, { kind: 'purchase_order', poIds: [poId] })
  return emailRequests.get(poId)
}

function totalText(po) {
  const totals = po.document?.totals
  if (!totals) return ''
  return formatMoney(totals.reviewedCostTotal || totals.knownCostSubtotal)
}

// Download the PDF. Issuing a PO prepares it, so it is usually there already: one request
// finds it. Otherwise it is made (or finished) first. Withdrawn POs get a "historical" copy.
function PdfButton({ reference, orderId, po }) {
  const workspace = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const selection = po.status === 'withdrawn' ? 'historical' : 'current'

  async function download() {
    setBusy(true)
    setError(null)
    try {
      const stored = await readPoDocuments(workspace.base, reference, orderId, [po.id]).catch(() => null)
      const ready = (stored?.poDocuments || []).find(item => item.selection === selection && item.readiness === 'ready' && item.downloadPath)
      if (ready) return saveFile(await downloadPoPdf(ready.downloadPath), ready.filename || `${po.documentNumber}.pdf`)

      const views = await readPoPrintViews(workspace.base, reference, orderId, [po.id])
      const view = views.documentViews[0]
      const request = { poId: po.id, expectedPayloadHash: view.payloadHash, expectedHtmlSha256: view.htmlSha256, selection }
      let manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      // An interrupted render can be retried once, explicitly naming the artifact.
      if (manifest.readiness !== 'ready' && manifest.retryAllowed) {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId,
          [{ ...request, retry: { artifactId: manifest.artifactId, expectedArtifactRevision: manifest.artifactRevision } }])).documents[0]
      } else if (manifest.readiness === 'recover_exact_bytes') {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      }
      if (manifest.readiness !== 'ready' || !manifest.downloadPath) throw new Error('The PDF isn’t ready yet. Please try again in a minute.')
      return saveFile(await downloadPoPdf(manifest.downloadPath), manifest.filename || `${po.documentNumber}.pdf`)
    } catch (problem) {
      return setError(problem)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <Action variant="secondary" onClick={download} disabled={busy} aria-label={`Download PDF for ${po.documentNumber}`}>
      <Download size={15} aria-hidden="true" />{busy ? 'Preparing…' : 'PDF'}
    </Action>
    <ErrorNotice error={error} />
  </>
}

function WithdrawDialog({ reference, orderId, plan, po, owner, close, done, refused }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [reason, setReason] = useState('')
  const [notSent, setNotSent] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState('')
  const locked = checking || mutation.pending || mutation.uncertain

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) return setProblem('Please add a short reason.')
    if (/[<>]/.test(reason)) return setProblem('Please don’t use < or > in the reason.')
    if (!notSent) return setProblem('Please confirm this PO was not sent to the supplier.')
    const withdrawal = { poIds: [po.id], reason: reason.trim(), noExternalSubmission: true }
    setChecking(true)
    setError(null)
    try {
      // Review first (read-only), then withdraw with the reviewed digest.
      const review = await reviewProcurement(workspace.base, reference, orderId, { ...planEnvelope(plan), withdrawal })
        .catch(failure => {
          // The server keeps POs with the Owner: say so once and take the button away.
          if (owner || failure.status !== 403) throw failure
          posAreOwnerOnly(workspace.base)
          refused()
          throw new ApiError('Only the workspace owner can withdraw purchase orders.', { status: 403, code: failure.code })
        })
      setChecking(false)
      const response = await mutation.run(...withdrawPosRequest(workspace.base, reference, orderId,
        { expectedReviewDigest: review.withdrawal.reviewDigest, withdrawal }))
      if (response) done()
    } catch (problem) {
      setError(problem)
    } finally {
      setChecking(false)
    }
  }

  return <Dialog title={`Withdraw ${po.documentNumber}?`} description="The PO number stays in history. Its quantities become free to order again."
    close={close} locked={mutation.pending || mutation.uncertain} hasUnsavedChanges={Boolean(reason)}>
    <form onSubmit={submit} className="project-line-form" noValidate>
      <Field label="Reason" value={reason} required disabled={locked} placeholder="e.g. Supplier can’t meet the date"
        onChange={event => { setReason(event.target.value); setProblem('') }} />
      <label className="quote-check">
        <input type="checkbox" checked={notSent} disabled={locked} onChange={event => { setNotSent(event.target.checked); setProblem('') }} />
        <span>I confirm this PO was not sent to the supplier.</span>
      </label>
      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      <ErrorNotice error={error} />
      <ErrorNotice error={mutation.error} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={mutation.pending}>Cancel</Action>
        <Action type="submit" variant="danger-button" disabled={locked && !mutation.uncertain}>
          {checking || mutation.pending ? 'Withdrawing…' : mutation.uncertain ? 'Retry withdraw' : 'Withdraw PO'}
        </Action>
      </div>
    </form>
  </Dialog>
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
