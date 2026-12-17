import { useMemo } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, Images } from 'lucide-react'
import { useResource } from '../../hooks/useResource'
import { dateLabel } from '../../utils/format'
import { hasRichTextContent } from '../../utils/richText'
import { RichText } from '../common/RichText'
import { Action } from '../workspace/Elements'
import { CustomProductThumbnail } from './CustomProductThumbnail'
import { productNeeds } from './productNeeds'
import { startingPrice } from './productSummary'

/**
 * The product's Details tab: what is still missing, then the picture, key facts and texts.
 * `edit` opens the edit window and `openTab` switches tabs (`edit` is null when the user can't edit).
 * `pricesPath` reads the current prices (null for archived products, which have none to show).
 */
export function ProductOverview({ product, pricesPath, edit, canActivate, openTab, showHistory }) {
  const price = usePriceFact(pricesPath, edit && (() => openTab('pricing')))
  const facts = price ? [price, ...productFacts(product)] : productFacts(product)
  return (
    <div className="product-overview">
      <ProductNeeds product={product} edit={edit} canActivate={canActivate} openTab={openTab} />
      <div className="product-overview-main">
        <ProductPicture product={product} open={() => openTab('images')} />
        <dl className="product-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || <span className="muted">Not added</span>}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="product-texts">
        <ProductText title="Description" value={product.description} empty="No description yet." />
        <ProductText title="Private notes" hint="Only your team sees these." value={product.privateNotes} empty="No private notes yet." />
      </div>
      <p className="product-overview-footer">
        {product.createdAt && <>Added {dateLabel(product.createdAt)}<span aria-hidden="true">·</span></>}
        <Action variant="text-button" onClick={showHistory}>View history</Action>
      </p>
    </div>
  )
}

// The price clients pay for one piece. Left out when it can't be read (no access, older price format).
function usePriceFact(path, addPrices) {
  const { data, loading, error } = useResource(path)
  if (!path || error) return null
  if (loading) return ['Price', <span className="product-fact-loading" role="status" aria-label="Loading price" />]
  // `current` is null until a price is saved; prices in the older format aren't summed up here.
  if (data?.blocker || !Array.isArray(data?.eligibleVariantIds)) return null
  const price = startingPrice(data.current)
  if (price) return ['Price', `${price.from ? 'From ' : ''}${price.amount} each`]
  return ['Price', (
    <span className="product-fact-missing">
      <span className="muted">Not set</span>
      {addPrices && <Action variant="text-button" onClick={addPrices}>Add prices</Action>}
    </span>
  )]
}

// What the user still has to do, with a button to the place where it is done.
function ProductNeeds({ product, edit, canActivate, openTab }) {
  const needs = productNeeds(product, { canActivate })
  if (!needs) return null
  const ready = needs.tone === 'ready'
  const Icon = ready ? CheckCircle2 : AlertTriangle
  return (
    <section className={`product-needs${ready ? ' is-ready' : ''}`} aria-labelledby="product-needs-title">
      <h2 id="product-needs-title">
        <Icon size={17} aria-hidden="true" />
        {needs.title}
      </h2>
      {needs.items.length > 0 && (
        <ol>
          {needs.items.map((item, index) => (
            <li key={item.code}>
              <span className="product-needs-step" aria-hidden="true">{index + 1}</span>
              <div>
                <strong>{item.label}</strong>
                <p>{item.help}</p>
                {edit && item.button && (
                  <Action variant="text-button" onClick={item.tab ? () => openTab(item.tab) : edit}>
                    {item.button}
                    <ArrowRight size={14} aria-hidden="true" />
                  </Action>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {needs.note && <p className="product-needs-note">{needs.note}</p>}
    </section>
  )
}

function ProductPicture({ product, open }) {
  const { id, name, revision } = product
  // The picture loads again when it gets a new object, so keep the same one.
  const picture = useMemo(() => ({ id, name, revision }), [id, name, revision])
  return (
    <button type="button" className="product-picture" onClick={open} aria-label="Open product images">
      <CustomProductThumbnail product={picture} />
      <span className="product-picture-label"><Images size={14} aria-hidden="true" />Images</span>
    </button>
  )
}

function ProductText({ title, hint, value, empty }) {
  return (
    <section className="product-text" aria-label={title}>
      <h3>{title}{hint && <span>{hint}</span>}</h3>
      {hasRichTextContent(value) ? <RichText value={value} /> : <p className="muted">{empty}</p>}
    </section>
  )
}

// Supplier, code and category, then one fact for each option (Color, Size, …).
function productFacts(product) {
  const { mode, dimensions = [] } = product.configuration || {}
  const options = dimensions.filter(({ values }) => values?.length)
    .map(({ label, values }) => [label, values.map(value => value.label).join(', ')])
  return [
    ['Supplier', product.supplier?.name],
    ['Supplier item code', product.supplierItemCode],
    ['Category', product.category?.label],
    ...(options.length ? options : [['Colors and sizes', mode === 'single' ? 'One version only' : null]]),
  ]
}
