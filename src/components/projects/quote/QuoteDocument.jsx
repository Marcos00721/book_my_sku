import { formatMoney } from './money'
import { validityLabel } from './quoteForm'

/** Read-only view of a quote document (the preview before issuing, or an issued quote). */
export function QuoteDocument({ document }) {
  const total = document.quotedChargesTotal
  return <div className="quote-document">
    <dl className="quote-summary-grid">
      <div><dt>Customer</dt><dd>{document.customer?.name || '—'}</dd></div>
      <div><dt>Billing address</dt><dd>{postalLine(document.customer?.billingAddress)}</dd></div>
      {document.customer?.contact && <div><dt>Contact</dt><dd>{document.customer.contact.name}</dd></div>}
      <div><dt>Valid until</dt><dd>{validityLabel(document.validity)}</dd></div>
    </dl>

    <div className="quote-table-wrap">
      <table className="quote-table">
        <thead><tr><th scope="col">Product</th><th scope="col" className="is-number">Qty</th><th scope="col" className="is-number">Unit price</th><th scope="col" className="is-number">Amount</th></tr></thead>
        <tbody>
          {(document.goods || []).flatMap(line => (line.selections || []).map((selection, index) => <tr key={`${line.line}-${selection.selection}`}>
            <td>
              {index === 0 && <strong>{line.description}</strong>}
              <small>{optionText(selection)}</small>
            </td>
            <td className="is-number">{Number(selection.quantityEach).toLocaleString()}</td>
            <td className="is-number">{formatMoney(selection.unitRate)}</td>
            <td className="is-number">{formatMoney(selection.amount)}</td>
          </tr>))}
          {(document.decoration || []).map(item => <tr key={`decoration-${item.component}`}>
            <td>
              <strong>{capitalize(item.description)}</strong>
              <small>{item.treatment === 'included_in_goods' ? 'Included in product prices' : 'Charged separately'}</small>
            </td>
            <td />
            <td />
            <td className="is-number">{item.treatment === 'included_in_goods' ? <span className="muted">Included</span> : formatMoney(item.additionalAmount)}</td>
          </tr>)}
        </tbody>
        <tfoot>
          <tr><td colSpan={3}>Subtotal</td><td className="is-number">{formatMoney(document.selectedGoodsDecorationSubtotal)}</td></tr>
          <tr><td colSpan={3}>Tax</td><td className="is-number">{chargeText(document.tax)}</td></tr>
          <tr><td colSpan={3}>Freight</td><td className="is-number">{chargeText(document.freight)}</td></tr>
        </tfoot>
      </table>
    </div>

    <div className="quote-total">
      <span>{total ? 'Quote total' : 'Total of quoted charges (some charges not included)'}</span>
      <strong>{formatMoney(total || document.knownQuotedCharges)}</strong>
    </div>

    {document.terms && <div>
      <h3 className="quote-subheading">Terms</h3>
      <p className="quote-terms">{document.terms}</p>
    </div>}
  </div>
}

function optionText(selection) {
  const options = (selection.attributes || []).map(attribute => attribute.value).join(' / ')
  return [options || 'Standard option', selection.partCode].filter(Boolean).join(' · ')
}

function chargeText(charge) {
  if (!charge) return '—'
  if (charge.kind === 'supplied_amount') return formatMoney(charge.amount)
  if (charge.kind === 'explicitly_excluded') return charge.explanation || 'Not included'
  if (charge.kind === 'exempt') return charge.explanation || 'Tax exempt'
  return 'Not decided'
}

function postalLine(address) {
  if (!address) return '—'
  return [address.line1, address.city, address.region || address.stateCode, address.postalCode, address.country].filter(Boolean).join(', ')
}

function capitalize(text = '') {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
