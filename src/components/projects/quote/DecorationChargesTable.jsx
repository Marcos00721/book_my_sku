import { blockerMessage, formatMoney } from './money'
import { chargeName } from './quoteHelpers'

/**
 * Customization costs: printing / embroidery, extras and setup fees.
 * `describePlacement(placementId)` returns e.g. "Crew tee · Front".
 */
export function DecorationChargesTable({ components, total, describePlacement }) {
  return <div className="quote-table-wrap">
    <table className="quote-table">
      <thead><tr>
        <th scope="col">Customization cost</th>
        <th scope="col" className="is-number">Qty</th>
        <th scope="col" className="is-number">Rate</th>
        <th scope="col" className="is-number">Amount</th>
      </tr></thead>
      <tbody>
        {components.map(component => <tr key={component.id}>
          <td>
            <strong>{chargeName(component)}</strong>
            <small>{[...new Set((component.placementIds || []).map(describePlacement))].join(', ')}</small>
            {(component.blockers || []).map(code => <span key={code} className="quote-problem">{blockerMessage(code)}</span>)}
          </td>
          <td className="is-number">{component.quantity != null ? component.quantity.toLocaleString() : '—'}</td>
          <td className="is-number">{formatMoney(component.saleRate)}</td>
          <td className="is-number">{formatMoney(component.sale)}</td>
        </tr>)}
      </tbody>
      <tfoot><tr><td colSpan={3}>Customization total</td><td className="is-number">{total ? formatMoney(total) : 'Incomplete'}</td></tr></tfoot>
    </table>
  </div>
}
