import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { recordProgressRequest, reviewProcurement } from '../../../api/projects'
import { useMutation } from '../../../hooks/useMutation'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { lineInfo, openLines, trackingKinds } from './poStatus'

const copy = {
  acknowledgement: { title: 'Supplier confirmed', when: 'When did they confirm?', who: 'Who confirmed?', reference: 'How do you know?', example: 'e.g. Email from Sam' },
  shipment: { title: 'Goods shipped', when: 'When did it ship?', who: 'Who told you?', reference: 'How do you know?', example: 'e.g. Shipping email' },
  receipt: { title: 'Goods received', when: 'When did it arrive?', who: 'Who received it?', reference: 'Delivery note or proof', example: 'e.g. Delivery note 1042' },
}

/**
 * Write down what the supplier or the warehouse said: confirmed, shipped or received.
 * One click records it. The server asks for a second look only when something is unusual.
 */
export function TrackingDialog({ reference, orderId, plan, po, kind, progress, supplierName, close, done }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const text = copy[kind]
  const lines = openLines(progress, po.id, kind)
  const counted = kind !== 'acknowledgement'
  const [initial] = useState(() => ({ when: localNow(), party: kind === 'receipt' ? '' : supplierName, reference: '', tracking: '',
    quantities: Object.fromEntries(lines.map(line => [line.lineId, String(line.open)])) }))
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  const [eventIds] = useState(() => Object.fromEntries(lines.map(line => [line.lineId, crypto.randomUUID()])))
  const [review, setReview] = useState(null) // { progress, digest }: waiting for a second look
  const [checking, setChecking] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const locked = checking || mutation.pending || mutation.uncertain
  const planLines = Object.fromEntries(plan.drafts.flatMap(draft => draft.lines).map(line => [line.id, line]))

  function patch(values) {
    setForm(current => ({ ...current, ...values }))
    setErrors({})
    setReview(null)
    setReviewError(null)
    mutation.reset()
  }

  function build() {
    const found = {}
    if (!form.when) found.when = 'Add the date and time.'
    else if (new Date(form.when) > new Date()) found.when = 'This can’t be in the future.'
    if (!form.party.trim()) found.party = 'Add a name.'
    if (!form.reference.trim()) found.reference = 'Add a short note.'
    const picked = lines.map(line => ({ ...line, quantity: counted ? form.quantities[line.lineId].trim() : String(line.open) }))
    if (picked.some(line => !/^\d+$/.test(line.quantity) || Number(line.quantity) > line.open)) found.quantities = 'Use whole numbers, up to what is still open.'
    const chosen = picked.filter(line => Number(line.quantity) > 0)
    if (!found.quantities && !chosen.length) found.quantities = 'Add how many.'
    setErrors(found)
    if (Object.keys(found).length) return null
    return {
      expectedVersions: [{ poId: po.id, revision: progress.versions.find(item => item.poId === po.id).revision }],
      changes: chosen.map(line => {
        const quantityEach = String(Number(line.quantity))
        return { mode: 'record', event: {
          eventId: eventIds[line.lineId], poId: po.id, lineId: line.lineId, kind, occurredAt: new Date(form.when).toISOString(),
          party: form.party.trim(), reference: form.reference.trim(), quantityEach,
          ...(kind === 'acknowledgement' ? { response: 'accepted' } : {}),
          ...(kind === 'shipment' && form.tracking.trim() ? { tracking: form.tracking.trim() } : {}),
          ...(kind === 'receipt' ? { usableEach: quantityEach, heldEach: '0', rejectedEach: '0' } : {}),
        } }
      }),
    }
  }

  async function save(event) {
    event.preventDefault()
    const body = review?.progress || build()
    if (!body) return
    setReviewError(null)
    const answer = await mutation.run(...recordProgressRequest(workspace.base, reference, orderId, body, review?.digest))
    if (answer) done(`${po.documentNumber} is marked as ${trackingKinds[kind].done}.`)
  }

  // Late, partial or repeated news: the server shows what changes first, then it is confirmed.
  const needsReview = mutation.error?.code === 'PO_PROGRESS_REVIEW_REQUIRED' && !review
  async function check() {
    const body = build()
    if (!body) return
    setChecking(true)
    setReviewError(null)
    try {
      const result = await reviewProcurement(workspace.base, reference, orderId, { progress: body })
      if (!result.progress?.reviewDigest) throw new Error('This can’t be recorded as it is. Check the numbers and try again.')
      setReview({ progress: body, digest: result.progress.reviewDigest })
      mutation.reset()
    } catch (problem) {
      setReviewError(problem)
    } finally {
      setChecking(false)
    }
  }

  return <Dialog title={`${text.title} · ${po.documentNumber}`} size="lg" close={close} locked={locked}
    hasUnsavedChanges={JSON.stringify(form) !== JSON.stringify(initial)}>
    <form onSubmit={needsReview ? event => { event.preventDefault(); check() } : save} className="project-line-form" noValidate>
      <div className="po-order-row">
        <Field label={text.when} type="datetime-local" value={form.when} max={localNow()} required disabled={locked} error={errors.when}
          onChange={event => patch({ when: event.target.value })} />
        <Field label={text.who} value={form.party} required disabled={locked} error={errors.party} onChange={event => patch({ party: event.target.value })} />
        <Field label={text.reference} value={form.reference} required disabled={locked} error={errors.reference} placeholder={text.example}
          onChange={event => patch({ reference: event.target.value })} />
        {kind === 'shipment' && <Field label="Tracking number" value={form.tracking} disabled={locked} hint="Optional" onChange={event => patch({ tracking: event.target.value })} />}
      </div>
      {counted && <ul className="po-cost-lines">
        {lines.map(line => {
          const info = planLines[line.lineId] ? lineInfo(plan, planLines[line.lineId]) : { name: 'Item', detail: '', options: '' }
          return <li key={line.lineId}>
            <div><strong>{info.name}</strong><span className="muted">{[info.detail, `${line.open.toLocaleString()} open`].filter(Boolean).join(' · ')}</span></div>
            <div className="po-cost-input"><input inputMode="numeric" value={form.quantities[line.lineId]} disabled={locked}
              aria-label={`How many ${info.name} ${info.options}`.trim()}
              onChange={event => patch({ quantities: { ...form.quantities, [line.lineId]: event.target.value } })} /></div>
          </li>
        })}
      </ul>}
      {errors.quantities && <p className="field-error project-line-error" role="alert">{errors.quantities}</p>}
      {(needsReview || review) && <div className="quote-callout is-warning" role="alert"><AlertTriangle size={16} aria-hidden="true" />
        <p>{review ? 'Checked. Press “Save anyway” if this is really what happened.' : 'This is unusual: for example late, or not the full amount. Check the details, then continue.'}</p></div>}
      <ErrorNotice error={reviewError || (needsReview ? null : mutation.error)} />
      <div className="dialog-footer">
        <Action variant="secondary" onClick={close} disabled={locked}>Cancel</Action>
        <Action type="submit" disabled={checking || mutation.pending}>
          {checking ? 'Checking…' : mutation.pending ? 'Saving…' : mutation.uncertain ? 'Try again' : review ? 'Save anyway' : needsReview ? 'Continue' : 'Save'}
        </Action>
      </div>
    </form>
  </Dialog>
}

// "2026-12-04T18:30" in the user's local time, for the datetime input.
function localNow() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
