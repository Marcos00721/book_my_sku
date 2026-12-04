import { useEffect, useState } from 'react'
import { AlertTriangle, ClipboardList, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { applyPlanRequest, clientAddressesPath, clientPath, readSupplier, readSupplierReceivingAddresses, reviewProcurement } from '../../../api/projects'
import { Action, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { PurchaseOrderCards } from './PurchaseOrderCards'
import { buildIntent, composeDrafts, decoratorIds, formFromSavedPlan, idsFromSavedPlan, planBlockerMessages, vendorIds } from './planBuilder'

/**
 * Simple purchasing planner for one Sales Order:
 * deliver to one client address, with one supplier ship date and one decorator ship date.
 */
export function PlanEditor({ reference, order, savedPlan, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [planning, setPlanning] = useState(null) // { source, vendors, receiving }
  const [loadError, setLoadError] = useState(null)
  const [form, setForm] = useState(() => {
    const values = formFromSavedPlan(savedPlan)
    return { ...values, timezone: values.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }
  })
  // key -> UUID map; kept for the whole editing session so IDs stay the same between reviews.
  const [ids] = useState(() => idsFromSavedPlan(savedPlan))
  const [proposal, setProposal] = useState(null) // { envelope, result }
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState(null)
  const [problem, setProblem] = useState('')
  const addresses = useResource(clientAddressesPath(workspace.base, order.clientId, 'shipping'))
  const client = useResource(clientPath(workspace.base, order.clientId))

  // Load what the order contains, plus the current supplier records and decorator addresses.
  useEffect(() => {
    let cancelled = false
    loadPlanningData(workspace.base, reference, order)
      .then(data => { if (!cancelled) setPlanning(data) })
      .catch(error => { if (!cancelled) setLoadError(error) })
    return () => { cancelled = true }
  }, [workspace.base, reference, order])

  if (loadError) return <ErrorNotice error={loadError} />
  if (!planning || addresses.loading || client.loading) return <ListSkeleton variant="list" label="Loading the order’s products and suppliers…" />

  const { source, vendors, receiving } = planning
  const shippingOptions = (addresses.data?.items || []).filter(address => address.readiness?.complete)
  const decorators = decoratorIds(source)
  const addressId = form.addressId
    || (shippingOptions.some(address => address.id === client.data?.defaultShippingAddressId) ? client.data.defaultShippingAddressId : shippingOptions[0]?.id)
    || ''
  const receivingFor = decoratorId => {
    const list = receiving[decoratorId]
    const usable = list.items.filter(item => item.readiness?.purposes?.receiving?.complete ?? item.readiness?.complete)
    return form.receiving[decoratorId] || (usable.some(item => item._id === list.defaultId) ? list.defaultId : usable[0]?._id) || ''
  }
  const locked = reviewing || mutation.pending || mutation.uncertain

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setProposal(null)
    setProblem('')
  }

  function updateReceiving(decoratorId, value) {
    setForm(current => ({ ...current, receiving: { ...current.receiving, [decoratorId]: value } }))
    setProposal(null)
  }

  async function review() {
    const missing = []
    if (!addressId) missing.push('a delivery address')
    if (!form.supplierShipDate) missing.push('the supplier ship date')
    if (decorators.length && !form.decoratorShipDate) missing.push('the decorator ship date')
    if (decorators.some(id => !receivingFor(id))) missing.push('a receiving address for each decorator')
    if (missing.length) return setProblem(`Please add ${missing.join(', ')}.`)
    if (decorators.length && form.decoratorShipDate < form.supplierShipDate) return setProblem('The decorator can’t ship before the supplier.')
    if (form.arrivalDate && form.arrivalDate < (form.decoratorShipDate || form.supplierShipDate)) return setProblem('The in-hands date is before the last ship date.')

    const address = shippingOptions.find(item => item.id === addressId)
    const receivingAddresses = Object.fromEntries(decorators.map(id => {
      const item = receiving[id].items.find(entry => entry._id === receivingFor(id))
      return [id, { id: item._id, revision: item.revision }]
    }))
    const intent = buildIntent({ order, source, form, vendors, address: { id: address.id, revision: address.revision }, receiving: receivingAddresses, ids })

    setReviewing(true)
    setReviewError(null)
    try {
      // 1) Ask the backend how it would group the work into purchase orders.
      const route = await reviewProcurement(workspace.base, reference, order.orderId, intent)
      const drafts = composeDrafts({ groups: route.groups, savedDrafts: savedPlan?.drafts, ids, vendorName: id => vendors[id]?.name || 'Supplier' })
      // 2) Review the full plan with those purchase orders; this gives the digest we save with.
      const envelope = { intent, expectedPlanRevision: savedPlan?.revision ?? 0, drafts }
      setProposal({ envelope, result: await reviewProcurement(workspace.base, reference, order.orderId, envelope) })
    } catch (error) {
      setReviewError(error)
    } finally {
      setReviewing(false)
    }
  }

  async function save() {
    const response = await mutation.run(...applyPlanRequest(workspace.base, reference, order.orderId, proposal.envelope, proposal.result.reviewDigest))
    if (response) saved('Purchasing plan saved.')
  }

  const problems = proposal ? planBlockerMessages(proposal.result.blockers) : []
  const unallocated = (proposal?.result.after?.unallocated || []).filter(item => item.quantityEach !== '0')

  return <div className="quote-step">
    <div className="quote-table-wrap">
      <table className="quote-table">
        <thead><tr><th scope="col">Product</th><th scope="col">Supplier</th><th scope="col">Decoration</th><th scope="col" className="is-number">Qty</th></tr></thead>
        <tbody>{source.selections.map(selection => {
          const placements = source.placements.filter(placement => placement.selectionIds.includes(selection.selectionId))
          return <tr key={selection.selectionId}>
            <td><strong>{selection.description}</strong><small>{(selection.attributes || []).map(item => item.value).join(' / ')}</small></td>
            <td>{vendors[selection.supplier.id]?.name || selection.supplier.name}</td>
            <td>{placements.length ? placements.map(placement => `${placement.decorator.name} (${placement.location.label})`).join(', ') : <span className="muted">None</span>}</td>
            <td className="is-number">{selection.quantityEach.toLocaleString()}</td>
          </tr>
        })}</tbody>
      </table>
    </div>

    <div className="quote-form-grid">
      <Field label="Deliver to" value={addressId} required disabled={locked} onChange={event => update('addressId', event.target.value)}>
        <option value="">Choose a client address</option>
        {shippingOptions.map(address => <option key={address.id} value={address.id}>{addressText(address)}</option>)}
      </Field>
      <Field label="In-hands date" type="date" value={form.arrivalDate} disabled={locked} hint="Optional · When the client needs the goods."
        onChange={event => update('arrivalDate', event.target.value)} />
      <Field label="Supplier ships on" type="date" value={form.supplierShipDate} required disabled={locked}
        onChange={event => update('supplierShipDate', event.target.value)} />
      {decorators.length > 0 && <Field label="Decorator ships on" type="date" value={form.decoratorShipDate} required disabled={locked}
        onChange={event => update('decoratorShipDate', event.target.value)} />}
      {decorators.map(id => <Field key={id} label={`${vendors[id]?.name || 'Decorator'} receives goods at`} value={receivingFor(id)} required
        disabled={locked} onChange={event => updateReceiving(id, event.target.value)}>
        <option value="">Choose an address</option>
        {receiving[id].items.map(item => <option key={item._id} value={item._id}>{[item.label, item.address?.line1, item.address?.city].filter(Boolean).join(', ')}</option>)}
      </Field>)}
      <Field label="Time zone" value={form.timezone} disabled={locked} hint="All dates use this time zone."
        onChange={event => update('timezone', event.target.value)} />
    </div>

    {!shippingOptions.length && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>This client has no complete shipping address. Add one on the client page first.</p></div>}
    {decorators.some(id => !receiving[id].items.length) && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>A decorator has no receiving address. Add one on the supplier page first.</p></div>}
    {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
    <ErrorNotice error={reviewError} />

    {proposal && <>
      <h3 className="quote-subheading">Purchase orders in this plan</h3>
      <PurchaseOrderCards drafts={proposal.result.after.drafts} intent={proposal.result.after.intent} review={proposal.result.after.review} />
      {problems.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <div><p>You can save this plan, but these need fixing before ordering:</p><ul>{problems.map(text => <li key={text}>{text}</li>)}</ul></div></div>}
      {unallocated.length > 0 && <p className="muted">Some quantities are not on any purchase order yet.</p>}
    </>}
    <ErrorNotice error={mutation.error} />

    <div className="quote-step-actions">
      <Action variant="secondary" onClick={close} disabled={mutation.pending}>Cancel</Action>
      <Action variant="secondary" onClick={review} disabled={locked}>
        <ClipboardList size={16} aria-hidden="true" />{reviewing ? 'Reviewing…' : 'Review plan'}
      </Action>
      <Action onClick={save} disabled={!proposal || locked && !mutation.uncertain}>
        <Save size={16} aria-hidden="true" />{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save plan'}
      </Action>
    </div>
  </div>
}

async function loadPlanningData(base, reference, order) {
  const discovery = await reviewProcurement(base, reference, order.orderId, {
    orderRevisionId: order.orderRevisionId,
    expectedDocumentHash: order.documentHash,
  })
  const source = discovery.source
  const vendorList = await Promise.all(vendorIds(source).map(id => readSupplier(base, id)))
  const vendors = Object.fromEntries(vendorList.map(vendor => [String(vendor._id || vendor.id), { name: vendor.name, revision: vendor.revision }]))
  const decorators = decoratorIds(source)
  const receivingLists = await Promise.all(decorators.map(id => readSupplierReceivingAddresses(base, id)))
  const receiving = Object.fromEntries(decorators.map((id, index) => [id, receivingLists[index]]))
  return { source, vendors, receiving }
}

function addressText(address) {
  const postal = address.address || {}
  return [address.label || address.companyName, postal.line1, postal.city, postal.postalCode].filter(Boolean).join(', ')
}
