import { CalendarClock, Package, Stamp } from 'lucide-react'
import { formatMoney, sumMoney } from './money'
import { validityLabel } from './quoteForm'

/**
 * The quote as the client reads it: who it is from and for, one card for each product with
 * its options and its own decoration, then the totals and terms. The staff preview, the
 * shared quote and the client's link page all show this same view, so they never differ.
 *   validity  the date that counts now, when it differs from the one in the document
 */
export function QuoteDocument({ document, validity }) {
  const goods = document.goods || []
  const decoration = document.decoration || []
  const issuer = document.issuer || {}
  const customer = document.customer || {}
  const contact = customer.contact
  const total = document.quotedChargesTotal
  // Decoration for one product is listed with that product; the rest gets its own list.
  const ownerOf = item => (item.goodsLines?.length === 1 ? goods.find(line => line.line === item.goodsLines[0]) : null)
  const shared = decoration.filter(item => !ownerOf(item))
  const pieces = goods.reduce((sum, line) => sum + piecesOf(line), 0)
  const website = hostOf(issuer.website)

  return <article className="quote-doc" aria-label={document.quoteNumber ? `Quote ${document.quoteNumber}` : 'Quote'}>
    <header className="quote-doc-head">
      {issuer.name && <div className="quote-doc-issuer">
        <span className="quote-doc-monogram" aria-hidden="true">{issuer.name.trim().charAt(0)}</span>
        <div>
          <strong>{issuer.name}</strong>
          {postalLines(issuer.address).map(text => <span key={text}>{text}</span>)}
          {website && <span>{website}</span>}
        </div>
      </div>}
      <div className="quote-doc-id">
        <span className="quote-doc-kicker">Quote</span>
        {document.quoteNumber && <strong>{document.quoteNumber}</strong>}
        {document.issuedAt && <span>
          {document.issuedRevision > 1 ? `Version ${document.issuedRevision} · ` : ''}{dateText(document.issuedAt)}
        </span>}
        <span className="quote-doc-valid"><CalendarClock size={14} aria-hidden="true" />Valid until {validityLabel(validity || document.validity)}</span>
      </div>
    </header>

    <section className="quote-doc-parties" aria-label="Client details">
      <div>
        <h3>Prepared for</h3>
        <strong>{customer.name || '—'}</strong>
        {contact && <span>{[contact.name, contact.jobTitle].filter(Boolean).join(' · ')}</span>}
        {contact?.email && <span>{contact.email}</span>}
      </div>
      <div>
        <h3>Billing address</h3>
        {postalLines(customer.billingAddress).map(text => <span key={text}>{text}</span>)}
        {!customer.billingAddress && <span>—</span>}
      </div>
      {customer.shippingAddress && <div>
        <h3>Shipping address</h3>
        {postalLines(customer.shippingAddress).map(text => <span key={text}>{text}</span>)}
      </div>}
    </section>

    <section className="quote-doc-section" aria-label="Products">
      <div className="quote-doc-section-head">
        <h3>Products</h3>
        <span>{countText(goods.length, 'product')} · {countText(pieces, 'piece')}</span>
      </div>
      <ol className="quote-doc-products">
        {goods.map(line => {
          const selections = line.selections || []
          const extras = decoration.filter(item => ownerOf(item) === line)
          return <li key={line.line} className="quote-doc-product">
            <div className="quote-doc-product-head">
              <span className="quote-doc-photo" aria-hidden="true"><Package size={22} /></span>
              <div className="quote-doc-product-title">
                <h4>{line.description}</h4>
                <p>{countText(piecesOf(line), 'piece')}{selections.length > 1 ? ` · ${selections.length} options` : ''}</p>
              </div>
              <strong className="quote-doc-product-amount">{formatMoney(line.amount ?? sumMoney(selections.map(item => item.amount)))}</strong>
            </div>
            <table className="quote-doc-options">
              <thead><tr>
                <th scope="col">Option</th>
                <th scope="col" className="is-number">Qty</th>
                <th scope="col" className="is-number">Unit price</th>
                <th scope="col" className="is-number">Amount</th>
              </tr></thead>
              <tbody>
                {selections.map(selection => <tr key={selection.selection}>
                  <td>
                    <span className="quote-doc-chips">
                      {(selection.attributes || []).map((attribute, index) => <span key={index} className="quote-doc-chip">
                        {attribute.name && <small>{attribute.name}</small>}{attribute.value}
                      </span>)}
                      {!(selection.attributes || []).length && <span className="quote-doc-chip">Standard option</span>}
                    </span>
                    {selection.partCode && <small className="quote-doc-code">Code {selection.partCode}</small>}
                  </td>
                  <td className="is-number" data-label="Qty">{Number(selection.quantityEach).toLocaleString()}</td>
                  <td className="is-number" data-label="Unit price">{formatMoney(selection.unitRate)}</td>
                  <td className="is-number" data-label="Amount">{formatMoney(selection.amount)}</td>
                </tr>)}
              </tbody>
            </table>
            {extras.length > 0 && <ul className="quote-doc-extras" aria-label={`Decoration for ${line.description}`}>
              {extras.map(item => <DecorationRow key={item.component} item={item} />)}
            </ul>}
          </li>
        })}
      </ol>
    </section>

    {shared.length > 0 && <section className="quote-doc-section" aria-label="Decoration">
      <div className="quote-doc-section-head"><h3>Decoration</h3></div>
      <ul className="quote-doc-extras is-shared">
        {shared.map(item => <DecorationRow key={item.component} item={item}
          products={(item.goodsLines || []).map(number => goods.find(line => line.line === number)?.description).filter(Boolean)} />)}
      </ul>
    </section>}

    <section className="quote-doc-bottom">
      <div className="quote-doc-notes">
        {document.terms && <>
          <h3>Terms</h3>
          <p className="quote-doc-terms">{document.terms}</p>
        </>}
        {document.currency && <p className="quote-doc-fine">All prices are in {document.currency}.</p>}
      </div>
      <dl className="quote-doc-totals">
        <div><dt>Subtotal</dt><dd>{formatMoney(document.selectedGoodsDecorationSubtotal)}</dd></div>
        <div><dt>Tax</dt><dd>{chargeText(document.tax)}</dd></div>
        <div><dt>Freight</dt><dd>{chargeText(document.freight)}</dd></div>
        <div className="quote-doc-total">
          <dt>{total ? 'Quote total' : <>Total of quoted charges <small>(some charges not included)</small></>}</dt>
          <dd>{formatMoney(total || document.knownQuotedCharges)}</dd>
        </div>
      </dl>
    </section>
  </article>
}

/** One decoration charge: its name, whether it is in the product prices, and its amount. */
function DecorationRow({ item, products }) {
  const included = item.treatment === 'included_in_goods'
  return <li>
    <span className="quote-doc-extra-icon" aria-hidden="true"><Stamp size={15} /></span>
    <span className="quote-doc-extra-text">
      <strong>{capitalize(item.description)}</strong>
      <small>
        {products?.length > 0 && `For ${products.join(', ')} · `}
        {included ? 'Included in product prices' : 'Charged separately'}
      </small>
    </span>
    <span className={included ? 'quote-doc-extra-amount is-included' : 'quote-doc-extra-amount'}>
      {included ? 'Included' : formatMoney(item.additionalAmount)}
    </span>
  </li>
}

const piecesOf = line => (line.selections || []).reduce((sum, item) => sum + (Number(item.quantityEach) || 0), 0)
const countText = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`

function chargeText(charge) {
  if (!charge) return '—'
  if (charge.kind === 'supplied_amount') return formatMoney(charge.amount)
  if (charge.kind === 'explicitly_excluded') return charge.explanation || 'Not included'
  if (charge.kind === 'exempt') return charge.explanation || 'Tax exempt'
  return 'Not decided'
}

// A postal address as the lines of an envelope.
function postalLines(address) {
  if (!address) return []
  return [
    address.line1,
    address.line2,
    [address.city, [address.region || address.stateCode, address.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    address.country,
  ].filter(Boolean)
}

// "https://www.acme.com/" -> "acme.com". Shown as text only, never as a link.
function hostOf(website) {
  if (!website) return ''
  return String(website).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '')
}

function dateText(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

function capitalize(text = '') {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
