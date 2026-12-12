import { selectionLabel } from '../lineLabels'
import { blockerMessage, formatMoney, sumMoney } from './money'

/**
 * Table of priced products: one row per option with quantity, unit price and amount.
 * Each amount shows its sum ("100 × $2.00") so the total is easy to follow.
 * Works for saved prices and for a fresh calculation (items share the same shape).
 * `scheduleCell(item)` adds a column to choose which pricing a product uses.
 */
export function PricedLinesTable({ items, scheduleCell, scheduleHeader = 'Pricing used', busy = false }) {
  const subtotal = sumMoney(items.map(item => item.estimate?.goodsSale ?? null))
  return <div className="quote-table-wrap" aria-busy={busy || undefined}>
    <table className="quote-table">
      <thead><tr>
        <th scope="col">Product</th>
        {scheduleCell && <th scope="col">{scheduleHeader}</th>}
        <th scope="col" className="is-number">Qty</th>
        <th scope="col" className="is-number">Unit price</th>
        <th scope="col" className="is-number">Amount</th>
      </tr></thead>
      <tbody>
        {items.map(item => <LineRows key={item.lineId} item={item} scheduleCell={scheduleCell} />)}
      </tbody>
      <tfoot><tr>
        <td colSpan={scheduleCell ? 4 : 3}>Products subtotal</td>
        <td className="is-number">{subtotal ? formatMoney(subtotal) : 'Incomplete'}</td>
      </tr></tfoot>
    </table>
  </div>
}

function LineRows({ item, scheduleCell }) {
  const selections = item.selections || []
  // In price estimates, component.lineId holds the *selection* id.
  const priceFor = selection => item.estimate?.components?.find(component => component.lineId === selection.id)
  const problems = (item.blockers || []).map(blockerMessage)
  const rowCount = Math.max(selections.length, 1)

  return <>
    {(selections.length ? selections : [null]).map((selection, index) => {
      const price = selection && priceFor(selection)
      const quantity = selection?.demandEach
      return <tr key={selection?.id || 'empty'}>
        <td>
          {index === 0 && <strong>{item.catalog?.productName || 'Product'}</strong>}
          {selection && <small>{selectionLabel(selection)}</small>}
          {index === 0 && problems.map(text => <span key={text} className="quote-problem">{text}</span>)}
        </td>
        {scheduleCell && index === 0 && <td rowSpan={rowCount}>{scheduleCell(item)}</td>}
        <td className="is-number">{quantity != null ? quantity.toLocaleString() : '—'}</td>
        <td className="is-number">{formatMoney(price?.saleRate)}</td>
        <td className="is-number">
          {formatMoney(price?.sale)}
          {price?.sale && price?.saleRate && quantity != null && <small>{quantity.toLocaleString()} × {formatMoney(price.saleRate)}</small>}
        </td>
      </tr>
    })}
  </>
}
