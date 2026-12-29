import { useMemo, useState } from 'react'
import { AlertTriangle, GripVertical, Paintbrush, Pencil, Plus, StickyNote, Trash2, X } from 'lucide-react'
import { richTextToPlainText } from '../../../utils/richText'
import { Badge } from '../../common/Badge'
import { RichText } from '../../common/RichText'
import { TextEditor } from '../../common/TextEditor'
import { Action, Field, ListSkeleton } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { ProductPhoto } from './ProductPhoto'
import { QuantityGrid } from './QuantityGrid'
import { useSortableItem } from './useSortableItem'
import { buildGrid, buildOptions, pieces } from './productHelpers'

/**
 * One product: its photo, how many of each size and color, its logos and what it costs.
 * Everything is on the card, so there is nothing to open before typing quantities.
 * The card is put in order by dragging its handle (see SortableList).
 *   entry    what the catalog says (see useProductCatalog), undefined while loading
 *   amount   { state, pieces, amount, rate, names, startsAt } from estimateAmount
 *   logos    [{ id, title, detail, amount, partial }]
 */
export function ProductCard({
  line, entry, quantities, note, amount, logos, choices, choiceKey, problem, busy, readOnly, showPrices,
  onQuantities, onNote, onChoice, onAddLogo, onEditLogo, onRemoveLogo, onRemove, onRetry, onChangePrice,
}) {
  const name = line.catalog.productName
  const { attach, attachHandle, handleProps, dragging, sortable } = useSortableItem(line._id, name)
  const [showNote, setShowNote] = useState(false)
  const product = entry?.product
  const richDescription = product?.description || ''
  const description = useMemo(() => (richDescription ? richTextToPlainText(richDescription).replace(/\s+/g, ' ') : ''), [richDescription])
  const grid = useMemo(() => buildGrid(buildOptions(line, entry?.variants), entry?.product?.configuration), [line, entry])
  const loading = !readOnly && !entry
  const noOptions = Boolean(entry?.variants) && !grid.rows[0]?.cells.length && !grid.retired.length
  const titleId = `product-${line._id}`

  const className = ['product-card', problem && 'has-problem', dragging && 'is-dragging'].filter(Boolean).join(' ')
  return <li ref={attach} className={className} id={`card-${line._id}`} aria-labelledby={titleId}>
    <div className="product-card-head">
      {!readOnly && sortable && <button ref={attachHandle} className="product-drag-handle" {...handleProps}><GripVertical size={18} aria-hidden="true" /></button>}
      <ProductPhoto id={line.productId} name={name} revision={product?.revision ?? line.catalog.productRevision} />
      <div className="product-card-title">
        <h3 id={titleId}>{name}</h3>
        <p className="product-card-meta">
          <span>{line.catalog.supplierName}</span>
          {product?.productCode && <Badge>{product.productCode}</Badge>}
          {product?.status && product.status !== 'active' && <Badge tone="warning">{product.status === 'archived' ? 'Archived' : 'Not active'}</Badge>}
        </p>
        {description && <p className="product-card-description" title={description}>{description}</p>}
      </div>
      <div className="product-card-total" aria-live="polite">
        {showPrices && amount.state === 'ok' && <strong>{formatMoney(amount.amount)}</strong>}
        <span className="muted">
          {pieces(amount.pieces)}{showPrices && amount.rate && ` × ${formatMoney(amount.rate)}`}
        </span>
      </div>
    </div>

    {problem && <p className="product-problem" role="alert"><AlertTriangle size={16} aria-hidden="true" />{problem}</p>}

    {loading ? <ListSkeleton variant="list" label={`Loading sizes and colors for ${name}…`} />
      : entry?.error ? <div className="product-message">
          <p>We couldn’t load the sizes and prices of this product.</p>
          <Action variant="secondary" onClick={onRetry}>Try again</Action>
        </div>
        : noOptions ? <div className="product-message"><p>This product has no sizes or colors set up yet. Finish it in your product list first.</p></div>
          : <QuantityGrid productName={name} grid={grid} quantities={quantities} onChange={onQuantities} disabled={busy} readOnly={readOnly} />}

    {showPrices && !readOnly && entry?.choices && !entry.choices.length && <div className="product-message is-warning">
      <p>This product has no price yet.{!onChangePrice && ' Ask your workspace owner to add one.'}</p>
      {onChangePrice && <Action variant="secondary" disabled={busy} onClick={onChangePrice}>Add a price</Action>}
    </div>}
    {showPrices && !readOnly && amount.state === 'unpriced' && <div className="product-message is-warning">
      <p role="status">{amount.startsAt
        ? `The price${grid.kind === 'single' ? '' : ` for ${listNames(amount.names)}`} starts at ${amount.startsAt.toLocaleString()} pieces.`
        : `There is no price for ${grid.kind === 'single' ? 'this quantity' : listNames(amount.names)}.`}</p>
      {onChangePrice && <Action variant="secondary" disabled={busy} onClick={onChangePrice}>Change the price</Action>}
    </div>}
    {choices.length > 1 && !readOnly && <Field className="product-price-list" label="Price list" value={choiceKey} disabled={busy}
      onChange={event => onChoice(event.target.value)}>
      {choices.map(choice => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
    </Field>}

    {showPrices && (logos.length > 0 || !readOnly) && <div className="product-logos">
      <span className="product-logos-label"><Paintbrush size={16} aria-hidden="true" />Logo</span>
      {logos.map(logo => <span key={logo.id} className="product-logo">
        <span className="product-logo-text">
          <strong>{logo.title}</strong>
          <span>{[logo.detail, logo.amount && formatMoney(logo.amount)].filter(Boolean).join(' · ')}</span>
          {logo.partial && <small>Only on: {logo.partial}</small>}
        </span>
        {!readOnly && <>
          <button type="button" disabled={busy} aria-label={`Change logo ${logo.title} on ${name}`} title="Change" onClick={() => onEditLogo(logo.id)}>
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button type="button" disabled={busy} aria-label={`Remove logo ${logo.title} from ${name}`} title="Remove" onClick={() => onRemoveLogo(logo.id)}>
            <X size={15} aria-hidden="true" />
          </button>
        </>}
      </span>)}
      {!readOnly && <Action variant="secondary" className="product-logo-add" disabled={busy || loading} onClick={onAddLogo}
        aria-label={logos.length ? `Add another logo to ${name}` : `Add a logo to ${name}`}>
        <Plus size={15} aria-hidden="true" />{logos.length ? 'Add another' : 'Add a logo'}
      </Action>}
    </div>}

    {(showNote || (readOnly && line.note)) && (readOnly
      ? <div className="product-note"><RichText value={line.note} /></div>
      : <TextEditor label="Note for your team" value={note} onChange={event => onNote(event.target.value)} rows={2} compactToolbar disabled={busy}
          placeholder="Anything your team should know about this product" />)}

    {!readOnly && <div className="product-card-tools">
      <Action variant="text-button" onClick={() => setShowNote(value => !value)} aria-expanded={showNote}>
        <StickyNote size={15} aria-hidden="true" />{showNote ? 'Hide note' : line.note || note ? 'View note' : 'Add a note'}
      </Action>
      <Action variant="text-button" className="product-remove" disabled={busy} aria-label={`Remove ${name}`} onClick={onRemove}>
        <Trash2 size={15} aria-hidden="true" />Remove
      </Action>
    </div>}
  </li>
}

function listNames(names) {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}
