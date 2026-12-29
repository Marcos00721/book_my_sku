import { Mail, Package, Paintbrush, Truck } from 'lucide-react'
import { Badge } from '../../common/Badge'

/**
 * One card per purchase order (draft): supplier, what to make, how many, ship date and destination.
 * `intent` and `review` come from the saved plan.
 *   contacts  { [supplierId]: { contact, reasonCode } }: who the order would be emailed to
 */
export function PurchaseOrderCards({ drafts, intent, review, contacts = {} }) {
  const visible = drafts.filter(draft => draft.lines.length)
  if (!visible.length) return <p className="muted">No purchase orders yet.</p>
  return <ul className="po-card-list">
    {visible.map(draft => <PurchaseOrderCard key={draft.id} draft={draft} intent={intent} review={review} contacts={contacts} />)}
  </ul>
}

function PurchaseOrderCard({ draft, intent, review, contacts }) {
  const step = id => intent.steps.find(item => item.id === id)
  const firstStep = step(draft.lines[0].stepId)
  const recipient = contacts[firstStep?.supplier?.id]
  const firstShipment = intent.shipments.find(item => item.id === draft.lines[0].shipmentId)
  const vendor = review?.evidence?.steps?.[draft.lines[0].stepId]?.name || 'Supplier'
  const isGoods = firstStep?.kind === 'goods'

  return <li className="po-card">
    <div className="po-card-head">
      <span className="project-list-icon">{isGoods ? <Package size={18} aria-hidden="true" /> : <Paintbrush size={18} aria-hidden="true" />}</span>
      <div className="po-card-title">
        <strong>{vendor}</strong>
        <span className="muted">{draft.label}</span>
      </div>
      <Badge tone={isGoods ? 'info' : 'primary'}>{isGoods ? 'Products' : 'Decoration'}</Badge>
    </div>

    <div className="quote-table-wrap">
      <table className="quote-table">
        <thead><tr><th scope="col">Item</th><th scope="col" className="is-number">Qty</th></tr></thead>
        <tbody>
          {draft.lines.map(line => {
            const selection = review?.source?.selections?.find(item => item.selectionId === line.selectionId)
            const work = (step(line.stepId)?.placementIds || [])
              .map(id => review?.source?.placements?.find(item => item.id === id))
              .filter(Boolean)
              .map(placement => `${placement.method.label} · ${placement.location.label}`)
            return <tr key={line.id}>
              <td>
                <strong>{selection?.description || 'Product'}</strong>
                <small>{[optionText(selection), ...work].filter(Boolean).join(' · ')}</small>
              </td>
              <td className="is-number">{Number(line.quantityEach).toLocaleString()}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>

    <p className="po-card-ship"><Truck size={15} aria-hidden="true" />
      {firstShipment?.method === 'internal'
        ? 'Handed over to the next step by the same business'
        : `Ships ${firstShipment?.date || 'date not set'} to ${destinationText(draft, review)}`}
    </p>
    {recipient && <p className={recipient.contact ? 'po-card-ship' : 'po-card-ship is-missing'}><Mail size={15} aria-hidden="true" />
      {recipient.contact
        ? `Order contact: ${[recipient.contact.name, recipient.contact.email].filter(Boolean).join(' · ')}`
        : 'No main contact with an email yet. Choose one on the supplier page to email this order.'}
    </p>}
  </li>
}

function optionText(selection) {
  if (!selection) return ''
  const options = (selection.attributes || []).map(attribute => attribute.value).join(' / ')
  return [options, selection.partCode].filter(Boolean).join(' · ')
}

// "Client · 1 Main St, Austin" or the decorator's receiving address.
function destinationText(draft, review) {
  const places = (draft.destinationSchedule || []).map(entry => {
    const location = entry.location
    if (!location) return 'address missing'
    const postal = location.address ? [location.address.line1, location.address.city].filter(Boolean).join(', ') : ''
    if (location.kind === 'client_address') return ['client', postal].filter(Boolean).join(' · ')
    if (location.kind === 'supplier_address') {
      const name = Object.values(review?.evidence?.steps || {}).find(item => item.id === location.supplierId)?.name
      return [name || 'decorator', postal].filter(Boolean).join(' · ')
    }
    return postal || 'address'
  })
  return [...new Set(places)].join('; ') || 'address missing'
}
