import { useCallback, useState } from 'react'
import { AlertTriangle, Calculator, FileCheck2, Info } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { Badge } from '../../common/Badge'
import { Action } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { formatMoney } from '../quote/money'
import { activeDrafts, costBlockerMessages } from './costForm'
import { CostEditor } from './CostEditor'
import { IssuePoDialog } from './IssuePoDialog'
import { IssuedPoList } from './IssuedPoList'

// Issuing a PO also prepares its PDF; the answer says how far that got.
const pdfNote = {
  ready: ' Its PDF is ready to download.',
  pending: ' Its PDF isn’t finished yet: press “PDF” to finish it.',
  unavailable: ' Its PDF couldn’t be made right now: press “PDF” to try again.',
}

/**
 * Owner-only part of the purchasing plan: costs, issuing POs, PDFs and withdrawing.
 * `data` is GET /procurement-plan?includeCosts=true.
 */
export function OwnerPurchasing({ reference, orderId, data, reload }) {
  const workspace = useWorkspace()
  const [editingCosts, setEditingCosts] = useState(false)
  const [issuing, setIssuing] = useState(null) // draft
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])
  const plan = data.plan
  const costDraft = data.costDraft
  const issuedPOs = data.issuedPOs || []
  const canEdit = workspace.owner && workspace.writesAllowed
  const costRevision = costDraft?.currentRevision ?? costDraft?.revision ?? 0

  const issuedDraftIds = new Set(issuedPOs.filter(po => po.status !== 'withdrawn').map(po => po.draftId))
  const readyDrafts = activeDrafts(plan).filter(draft => !issuedDraftIds.has(draft.id))
  const costFor = Object.fromEntries((costDraft?.result?.drafts || []).map(item => [item.draftId, item]))
  // How the Owner said each PO is paid for, saved with the costs. Issuing doesn't ask again.
  const fundingFor = Object.fromEntries((costDraft?.input?.drafts || []).map(item => [item.draftId, item.fundingApproval || null]))
  const costGaps = costBlockerMessages(costDraft?.result?.blockers || [])
  const vendorOf = draft => {
    const step = plan.intent.steps.find(item => item.id === draft.lines[0].stepId)
    return { id: step?.supplier.id, name: plan.review?.evidence?.steps?.[draft.lines[0].stepId]?.name || 'Supplier' }
  }

  function changed(message) {
    setFlash(message)
    reload()
  }

  return <section className="owner-purchasing" aria-label="Costs and purchase orders">
    <div className="quote-step-head">
      <div>
        <h4 className="quote-subheading">Costs & purchase orders <Badge tone="warning">Owner only</Badge></h4>
        <p className="muted">Enter what each supplier charges, then issue the purchase orders. Issued POs are not sent anywhere automatically.</p>
      </div>
      {canEdit && !editingCosts && <Action variant="secondary" onClick={() => setEditingCosts(true)}>
        <Calculator size={16} aria-hidden="true" />{costDraft ? 'Edit costs' : 'Add costs'}
      </Action>}
    </div>
    <SuccessNotice message={flash} onClose={clearFlash} />

    {editingCosts
      ? <CostEditor reference={reference} orderId={orderId} plan={plan} costDraft={costDraft} close={() => setEditingCosts(false)}
          saved={message => { setEditingCosts(false); changed(message) }} />
      : <>
          {costDraft?.attention === 'review_needed' && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
            <p>The plan changed after the costs were saved. Edit the costs to review them.</p></div>}
          {!costDraft && <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>Add costs before issuing purchase orders.</p></div>}
          {costGaps.length > 0 && readyDrafts.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
            <div><p>To finish in the costs before issuing:</p><ul>{costGaps.map(text => <li key={text}>{text}</li>)}</ul></div></div>}

          {readyDrafts.length > 0 && <ul className="order-list">
            {readyDrafts.map(draft => <li key={draft.id} className="issued-po">
              <FileCheck2 size={18} aria-hidden="true" />
              <div className="order-row-main">
                <strong>{draft.label}</strong>
                <span className="muted">{vendorOf(draft).name} · {costFor[draft.id]
                  ? `${formatMoney(costFor[draft.id].knownCostSubtotal)}${costFor[draft.id].reviewedCostTotal ? '' : ' known so far'}`
                  : 'no costs yet'}</span>
              </div>
              {canEdit && <Action onClick={() => setIssuing(draft)} disabled={!costDraft}>Issue PO</Action>}
            </li>)}
          </ul>}
        </>}

    <IssuedPoList owner reference={reference} orderId={orderId} plan={plan} issuedPOs={issuedPOs} canEdit={canEdit} changed={changed} />

    {issuing && <IssuePoDialog reference={reference} orderId={orderId} plan={plan} costRevision={costRevision} draft={issuing}
      savedFunding={fundingFor[issuing.id] || null}
      vendorId={vendorOf(issuing).id} vendorName={vendorOf(issuing).name} close={() => setIssuing(null)}
      done={(number, pdf) => { setIssuing(null); changed(`${number ? `Purchase order ${number} issued.` : 'Purchase order issued.'}${pdfNote[pdf] || ''}`) }} />}
  </section>
}
