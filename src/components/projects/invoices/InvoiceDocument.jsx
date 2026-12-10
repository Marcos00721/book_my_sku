import { formatMoney } from '../quote/money'
import { calendarDate, chargeTitle, dueText, optionText } from './invoiceHelpers'

/**
 * Read-only invoice: who it's for, dates, items, charges and total.
 * `invoice` is either an issued invoice document or a draft preview in the same shape.
 */
export function InvoiceDocument({ invoice, draft = false }) {
  const customer = invoice.customer || {}
  const total = invoice.invoiceTotal ?? invoice.provisionalTotal
  return <div className="quote-document invoice-document">
    <dl className="quote-summary-grid">
      <div><dt>Bill to</dt><dd>{customer.name || '—'}</dd></div>
      {customer.contact && <div><dt>Contact</dt><dd>{customer.contact.name}</dd></div>}
      <div><dt>Invoice date</dt><dd>{calendarDate(invoice.invoiceDate)}</dd></div>
      <div><dt>Due</dt><dd>{dueText(invoice.invoiceDate, invoice.dueDate)}</dd></div>
    </dl>

    <div className="quote-table-wrap">
      <table className="quote-table">
        <thead><tr><th scope="col">Item</th><th scope="col" className="is-number">Qty</th><th scope="col" className="is-number">Amount</th></tr></thead>
        <tbody>
          {(invoice.goods || []).map(item => <tr key={`${item.line}-${item.selection}`}>
            <td><strong>{item.description || `Product ${item.line}`}</strong><small>{optionText(item.display)}</small></td>
            <td className="is-number">{Number(item.quantityEach).toLocaleString()}</td>
            <td className="is-number">{formatMoney(item.amount)}</td>
          </tr>)}
          {(invoice.charges || []).map(charge => <tr key={charge.id}>
            <td><strong>{chargeTitle(charge)}</strong>{charge.explanation && <small>{charge.explanation}</small>}</td>
            <td />
            <td className="is-number">{formatMoney(charge.amount)}</td>
          </tr>)}
        </tbody>
        <tfoot>
          <tr><td colSpan={2}>Products</td><td className="is-number">{formatMoney(invoice.selectedGoodsAmount)}</td></tr>
          <tr><td colSpan={2}>Charges</td><td className="is-number">{formatMoney(invoice.selectedChargeAmount || '0.00')}</td></tr>
        </tfoot>
      </table>
    </div>

    <div className="quote-total">
      <span>{draft ? 'Invoice total (draft)' : 'Invoice total'}</span>
      <strong>{formatMoney(total)}</strong>
    </div>

    {invoice.terms && <div>
      <h3 className="quote-subheading">Terms</h3>
      <p className="quote-terms">{invoice.terms}</p>
    </div>}
  </div>
}
