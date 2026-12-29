import { useCallback, useState } from 'react'
import { AlertTriangle, CheckCircle2, ClipboardList, Info, RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { inspectPlan, loadProcurementPlan, procurementPlanPath, teamHandlesPos } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Action, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { PlanEditor } from './PlanEditor'
import { PurchaseOrderCards } from './PurchaseOrderCards'
import { IssuedPoList } from './IssuedPoList'
import { OwnerPurchasing } from './OwnerPurchasing'
import { planBlockerMessages } from './planBuilder'

// Access the purchasing plan needs on top of the order screens.
const requiredGrants = ['suppliers.view', 'projects.edit']

/** "Purchasing plan" section inside an opened Sales Order. */
export function PurchasingPlan({ reference, order }) {
  const workspace = useWorkspace()
  if (!requiredGrants.every(grant => workspace.can(grant))) {
    return <div className="quote-callout"><Info size={16} aria-hidden="true" />
      <p>Purchasing plans need Suppliers view and Projects edit access. Ask your workspace owner.</p></div>
  }
  return <PlanSection reference={reference} order={order} />
}

function PlanSection({ reference, order }) {
  const workspace = useWorkspace()
  const [viewRevision, setViewRevision] = useState('')
  const canEdit = workspace.canWrite('projects.edit')
  // The Owner also gets costs and issued PO documents. People who can edit also get starting
  // values in the same answer: the project's in-hands date and each supplier's main contact.
  const plan = useResource(procurementPlanPath(workspace.base, reference, order.orderId, viewRevision || undefined,
    { includeCosts: workspace.owner, includeSuggestions: canEdit }), { load: loadProcurementPlan })
  const [editing, setEditing] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState(null)
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])

  const saved = plan.data?.plan
  const attention = plan.data?.attention
  const showingOld = Boolean(viewRevision) && saved && saved.revision !== saved.currentRevision
  const contacts = Object.fromEntries((plan.data?.suggestions?.suppliers || []).map(item => [item.supplierId, item]))
  const issuedPOs = plan.data?.issuedPOs || []

  async function checkForChanges() {
    setChecking(true)
    setCheckError(null)
    try {
      const result = await inspectPlan(workspace.base, reference, order.orderId, saved.currentRevision)
      setFlash(result.attention.state === 'current' ? 'Nothing has changed. The plan is up to date.' : 'Something changed. Review the plan.')
      plan.reload()
    } catch (error) {
      setCheckError(error)
    } finally {
      setChecking(false)
    }
  }

  return <section className="purchasing-plan" aria-label="Purchasing plan">
    <div className="quote-step-head">
      <div>
        <h3 className="quote-subheading">Purchasing plan</h3>
        <p className="muted">Which supplier makes what, where it ships and when. Saving a plan doesn’t order anything yet.</p>
      </div>
      {!editing && canEdit && !plan.loading && !showingOld && <div className="quote-step-actions">
        {saved && <Action variant="text-button" onClick={checkForChanges} disabled={checking}>
          <RefreshCw size={15} aria-hidden="true" />{checking ? 'Checking…' : 'Check for changes'}
        </Action>}
        <Action onClick={() => setEditing(true)}><ClipboardList size={16} aria-hidden="true" />{saved ? 'Edit plan' : 'Create plan'}</Action>
      </div>}
    </div>

    <SuccessNotice message={flash} onClose={clearFlash} />
    <ErrorNotice error={plan.error} retry={plan.reload} />
    <ErrorNotice error={checkError} />

    {editing
      ? <PlanEditor reference={reference} order={order} savedPlan={plan.data?.plan && !showingOld ? plan.data.plan : null}
          suggestions={plan.data?.suggestions}
          close={() => setEditing(false)}
          saved={message => { setEditing(false); setViewRevision(''); setFlash(message); plan.reload() }} />
      : plan.loading
        ? <ListSkeleton variant="list" label="Loading purchasing plan…" />
        : !saved
          ? !plan.error && <div className="quote-callout"><Info size={16} aria-hidden="true" />
              <p>No purchasing plan yet. Create one to split this order into supplier purchase orders.</p></div>
          : <>
              <div className="po-plan-status">
                {attention?.state === 'review_needed'
                  ? <span className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />Something changed since this plan was saved. Edit the plan to review it.</span>
                  : <span className="quote-saved-badge"><CheckCircle2 size={16} aria-hidden="true" />Up to date</span>}
                <span className="muted">Version {saved.revision}{saved.savedAt ? ` · saved ${dateLabel(saved.savedAt)}` : ''}</span>
                {saved.currentRevision > 1 && <Field label="Show version" value={viewRevision || String(saved.currentRevision)}
                  onChange={event => setViewRevision(event.target.value === String(saved.currentRevision) ? '' : event.target.value)}>
                  {Array.from({ length: saved.currentRevision }, (_, index) => saved.currentRevision - index).map(number =>
                    <option key={number} value={String(number)}>Version {number}{number === saved.currentRevision ? ' (current)' : ''}</option>)}
                </Field>}
              </div>
              {showingOld && <p className="muted">You are looking at an older version. Switch back to the current version to edit.</p>}
              <PurchaseOrderCards drafts={saved.drafts} intent={saved.intent} review={saved.review} contacts={contacts} />
              {planBlockerMessages(saved.blockers).length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
                <div><p>To fix before ordering:</p><ul>{planBlockerMessages(saved.blockers).map(text => <li key={text}>{text}</li>)}</ul></div></div>}
              {workspace.owner && !showingOld && <OwnerPurchasing reference={reference} orderId={order.orderId} data={plan.data} reload={plan.reload} />}
              {/* The team sees which POs exist, without prices or PDFs, and can take back one that was never sent. */}
              {!workspace.owner && !showingOld && issuedPOs.length > 0 && <IssuedPoList reference={reference} orderId={order.orderId} plan={saved}
                issuedPOs={issuedPOs} canEdit={canEdit && teamHandlesPos(workspace.base)}
                changed={message => { setFlash(message); plan.reload() }} />}
            </>}
  </section>
}
