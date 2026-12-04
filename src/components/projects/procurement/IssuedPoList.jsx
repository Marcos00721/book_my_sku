import { useState } from 'react'
import { Download, FileCheck2, XCircle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { downloadPoPdf, planEnvelope, preparePoDocuments, readPoPrintViews, reviewProcurement, withdrawPosRequest } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Badge } from '../../common/Badge'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'

/** Owner-only list of issued purchase orders with PDF download and withdraw. */
export function IssuedPoList({ reference, orderId, plan, issuedPOs, canEdit, changed }) {
  const [withdrawing, setWithdrawing] = useState(null)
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
        <PdfButton reference={reference} orderId={orderId} po={po} />
        {canEdit && po.status !== 'withdrawn' && <Action variant="text-button" className="project-line-remove" onClick={() => setWithdrawing(po)}>
          <XCircle size={15} aria-hidden="true" />Withdraw
        </Action>}
      </li>)}
    </ul>
    {withdrawing && <WithdrawDialog reference={reference} orderId={orderId} plan={plan} po={withdrawing}
      close={() => setWithdrawing(null)} done={() => { setWithdrawing(null); changed(`${withdrawing.documentNumber} withdrawn.`) }} />}
  </div>
}

function totalText(po) {
  const totals = po.document?.totals
  if (!totals) return ''
  return formatMoney(totals.reviewedCostTotal || totals.knownCostSubtotal)
}

// Make (or reuse) the PDF, then download it. Withdrawn POs get a "historical" copy.
function PdfButton({ reference, orderId, po }) {
  const workspace = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function download() {
    setBusy(true)
    setError(null)
    try {
      const views = await readPoPrintViews(workspace.base, reference, orderId, [po.id])
      const view = views.documentViews[0]
      const request = {
        poId: po.id, expectedPayloadHash: view.payloadHash, expectedHtmlSha256: view.htmlSha256,
        selection: po.status === 'withdrawn' ? 'historical' : 'current',
      }
      let manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      // An interrupted render can be retried once, explicitly naming the artifact.
      if (manifest.readiness !== 'ready' && manifest.retryAllowed) {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId,
          [{ ...request, retry: { artifactId: manifest.artifactId, expectedArtifactRevision: manifest.artifactRevision } }])).documents[0]
      } else if (manifest.readiness === 'recover_exact_bytes') {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      }
      if (manifest.readiness !== 'ready' || !manifest.downloadPath) throw new Error('The PDF isn’t ready yet. Please try again in a minute.')
      saveFile(await downloadPoPdf(manifest.downloadPath), manifest.filename || `${po.documentNumber}.pdf`)
    } catch (problem) {
      setError(problem)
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

function WithdrawDialog({ reference, orderId, plan, po, close, done }) {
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
