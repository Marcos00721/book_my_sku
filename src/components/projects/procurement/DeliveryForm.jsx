import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, MapPin, Package, Paintbrush } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { clientAddressesPath, clientPath, readSupplier, readSupplierReceivingAddresses, reviewProcurement, savePlan } from '../../../api/projects'
import { Action, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { buildIntent, composeDrafts, decoratorIds, formFromSavedPlan, idsFromSavedPlan, vendorIds } from './planBuilder'

/**
 * The few things suppliers need to know: where the goods go and when. Saving splits the
 * order into one purchase order per supplier; nothing is ordered yet.
 *   suggestions  starting values from the server for a new plan (the project's in-hands date)
 *   retired      planned orders that were withdrawn: their items go on new purchase orders
 *   close        leaves the form (null when there is no plan to go back to)
 */
export function DeliveryForm({ reference, order, savedPlan, suggestions, retired, close, saved }) {
  const workspace = useWorkspace()
  const [planning, setPlanning] = useState(null) // { source, vendors, receiving }
  const [loadError, setLoadError] = useState(null)
  // A new plan starts with the date the client asked for; a saved plan keeps its own.
  const suggested = !savedPlan && suggestions?.arrival?.arrivalDate ? suggestions.arrival : null
  const [form, setForm] = useState(() => {
    const values = formFromSavedPlan(savedPlan)
    return {
      ...values,
      arrivalDate: values.arrivalDate || suggested?.arrivalDate || '',
      timezone: values.timezone || suggested?.arrivalTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    }
  })
  // key -> UUID map; kept for the whole editing session so IDs stay the same between saves.
  const [ids] = useState(() => idsFromSavedPlan(savedPlan, retired))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  // After an unclear answer the very same plan is sent again, so it is never saved twice.
  const [uncertain, setUncertain] = useState(false)
  const unconfirmed = useRef(null)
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
  const locked = saving || uncertain

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setProblem('')
  }

  function updateReceiving(decoratorId, value) {
    setForm(current => ({ ...current, receiving: { ...current.receiving, [decoratorId]: value } }))
  }

  // The plan built from the form, or nothing (with the reason shown) when something is missing.
  function buildPlanIntent() {
    const missing = []
    if (!addressId) missing.push('a delivery address')
    if (!form.supplierShipDate) missing.push('the supplier ship date')
    if (decorators.length && !form.decoratorShipDate) missing.push('the decorator ship date')
    if (decorators.some(id => !receivingFor(id))) missing.push('a receiving address for each decorator')
    const found = missing.length ? `Please add ${missing.join(', ')}.`
      : decorators.length && form.decoratorShipDate < form.supplierShipDate ? 'The decorator can’t ship before the supplier.'
        : form.arrivalDate && form.arrivalDate < (form.decoratorShipDate || form.supplierShipDate) ? 'The in-hands date is before the last ship date.' : ''
    setProblem(found)
    if (found) return null

    const address = shippingOptions.find(item => item.id === addressId)
    const receivingAddresses = Object.fromEntries(decorators.map(id => {
      const item = receiving[id].items.find(entry => entry._id === receivingFor(id))
      return [id, { id: item._id, revision: item.revision }]
    }))
    return buildIntent({ order, source, form, vendors, address: { id: address.id, revision: address.revision }, receiving: receivingAddresses, ids })
  }

  async function save() {
    let envelope = uncertain ? unconfirmed.current : null
    const intent = envelope ? null : buildPlanIntent()
    if (!envelope && !intent) return
    setSaving(true)
    setSaveError(null)
    try {
      if (!envelope) {
        // The server says how the work splits into purchase orders; the plan is saved with those.
        const route = await reviewProcurement(workspace.base, reference, order.orderId, intent)
        const drafts = composeDrafts({ groups: route.groups, savedDrafts: savedPlan?.drafts, ids, retired, vendorName: id => vendors[id]?.name || 'Supplier' })
        envelope = { intent, expectedPlanRevision: savedPlan?.revision ?? 0, drafts }
      }
      unconfirmed.current = envelope
      await savePlan(workspace.base, reference, order.orderId, envelope)
      unconfirmed.current = null
      saved(savedPlan ? 'Delivery details saved.' : 'Your purchase orders are ready. Now place each order.')
    } catch (error) {
      // No answer, or a server fault: the plan may have been saved. Anything else is a clear "no".
      const unclear = Boolean(unconfirmed.current) && (!error.status || error.status >= 500 || error.status === 429)
      if (!unclear) unconfirmed.current = null
      setUncertain(unclear)
      setSaveError(error)
      setSaving(false)
    }
  }

  const goodsSuppliers = [...new Set(source.selections.map(selection => vendors[selection.supplier.id]?.name || selection.supplier.name))]
  // Asked only when there is something to choose.
  const askReceiving = decorators.filter(id => receiving[id].items.length > 1 || (receiving[id].items.length === 1 && !receivingFor(id)))

  return <form className="quote-step po-delivery" noValidate onSubmit={event => { event.preventDefault(); save() }}>
    <ol className="po-route" aria-label="How the goods travel">
      <li><Package size={16} aria-hidden="true" />{goodsSuppliers.join(', ')}</li>
      {decorators.map(id => <li key={id}><ArrowRight size={14} aria-hidden="true" /><Paintbrush size={16} aria-hidden="true" />{vendors[id]?.name || 'Decorator'}</li>)}
      <li><ArrowRight size={14} aria-hidden="true" /><MapPin size={16} aria-hidden="true" />{client.data?.name || 'Your client'}</li>
    </ol>
    <div className="po-delivery-grid">
      <Field className="is-address" label="Deliver to" value={addressId} required disabled={locked} onChange={event => update('addressId', event.target.value)}>
        <option value="">Choose a client address</option>
        {shippingOptions.map(address => <option key={address.id} value={address.id}>{addressText(address)}</option>)}
      </Field>
      <Field label="Supplier ships on" type="date" value={form.supplierShipDate} required disabled={locked}
        onChange={event => update('supplierShipDate', event.target.value)} />
      {decorators.length > 0 && <Field label="Decorator ships on" type="date" value={form.decoratorShipDate} required disabled={locked}
        onChange={event => update('decoratorShipDate', event.target.value)} />}
      <Field label="Client needs it by" type="date" value={form.arrivalDate} disabled={locked}
        hint={suggested && form.arrivalDate === suggested.arrivalDate ? 'From the project.' : 'Optional'}
        onChange={event => update('arrivalDate', event.target.value)} />
      {askReceiving.map(id => <Field key={id} className="is-address" label={`${vendors[id]?.name || 'Decorator'} receives goods at`} value={receivingFor(id)} required
        disabled={locked} onChange={event => updateReceiving(id, event.target.value)}>
        <option value="">Choose an address</option>
        {receiving[id].items.map(item => <option key={item._id} value={item._id}>{[item.label, item.address?.line1, item.address?.city].filter(Boolean).join(', ')}</option>)}
      </Field>)}
    </div>

    {!shippingOptions.length && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>This client has no complete shipping address. Add one on the client page first.</p></div>}
    {decorators.some(id => !receiving[id].items.length) && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>A decorator has no receiving address. Add one on the supplier page first.</p></div>}
    {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
    {uncertain && <p className="notice">We couldn’t confirm that this was saved. Try again: it’s safe, and nothing is saved twice.</p>}
    <ErrorNotice error={saveError} />

    <div className="quote-step-actions">
      <Action type="submit" disabled={saving}>
        {saving ? 'Saving…' : uncertain ? 'Try again' : savedPlan ? 'Save changes' : 'Create purchase orders'}
      </Action>
      {close && <Action variant="secondary" onClick={close} disabled={saving}>Cancel</Action>}
      <details className="po-timezone">
        <summary>Time zone: {form.timezone}</summary>
        <Field label="Time zone" value={form.timezone} disabled={locked} hint="All dates use this time zone."
          onChange={event => update('timezone', event.target.value)} />
      </details>
    </div>
  </form>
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
