import { useState } from 'react'
import { ImageOff, TriangleAlert } from 'lucide-react'
import { Action, ErrorNotice, Field } from '../workspace/Elements'
import { RichText } from '../common/RichText'
import { queryPath } from '../../services/workspace'
import { sageRead } from '../../services/sage'
import { formatMoney } from '../projects/quote/money'
import { splitValues } from '../projects/products/newProductForm'
import { useResource } from '../../hooks/useResource'

export function SageFeedback({ action, retry }) {
  return <>
    <ErrorNotice error={action.uncertain ? null : action.error} />
    {action.uncertain && (
      <div className="sage-retry-notice" role="status">
        <div className="sage-retry-copy">
          <TriangleAlert size={22} aria-hidden="true" />
          <div>
            <strong>We couldn’t confirm your change</strong>
            <p>Retry the same request to check the result before making another change.</p>
            {action.error?.retryAfterMs > 0 && <p>Wait {Math.ceil(action.error.retryAfterMs / 1000)} seconds before retrying.</p>}
            {action.error?.code && <details className="sage-retry-details"><summary>Error details</summary><p>{action.error.message}</p><p>{action.error.code}{action.error.requestId ? ` · Support reference: ${action.error.requestId}` : ''}</p></details>}
          </div>
        </div>
        <Action variant="secondary" disabled={action.pending} onClick={retry}>Retry same request</Action>
      </div>
    )}
  </>
}

// SAGE-hosted image. Only web URLs are rendered; a broken image falls back to a placeholder.
export function SageThumbnail({ src, alt = '', size = 'sm' }) {
  const [failed, setFailed] = useState(null)
  const usable = typeof src === 'string' && /^https?:\/\//i.test(src) && failed !== src
  return <span className={`sage-thumbnail sage-thumbnail--${size}`}>
    {usable ? <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      : <ImageOff size={size === 'sm' ? 16 : 24} aria-hidden="true" />}
  </span>
}

function warningText(value) {
  const text = String(value).replaceAll('_', ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function SageWarnings({ items = [], title }) {
  if (!items.length) return null
  return <div className="sage-warning-box" role="note">
    <TriangleAlert size={16} aria-hidden="true" />
    {title && <strong>{title}</strong>}
    <ul className="sage-warnings">{[...new Set(items)].map(value => <li key={value}>{warningText(value)}</li>)}</ul>
  </div>
}

// "8.950000" → "$8.95". Extra digits are kept, so nothing is lost: "0.123450" → "$0.12345".
function sourceAmount(value, currency) {
  if (value === null || value === undefined || value === '') return '—'
  const text = String(value)
  if (!/^-?\d+(\.\d+)?$/.test(text)) return text
  const [whole, fraction = ''] = text.split('.')
  const cents = fraction.replace(/0+$/, '').padEnd(2, '0')
  if (currency === 'USD') return formatMoney(`${whole}.${cents}`)
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`
}

const sourceCount = value => value === null || value === undefined ? 'Unspecified' : Number(value).toLocaleString('en-US')

/** `exact` shows the amounts exactly as SAGE sends them, for the pricing review. */
export function SageCommercial({ commercial, exact = false }) {
  if (!commercial) return null
  const amount = value => exact ? value ?? '—' : sourceAmount(value, commercial.currency)
  return <section className="sage-card-section"><header><h3>Source pricing <span>{commercial.currency}</span></h3>
    <p>Review supplier costs and units before creating a local pricing draft.</p></header>
    <div className="sage-table-wrap"><table className="sage-table sage-price-table"><thead><tr><th>Quantity</th><th>Pieces per unit</th><th>Returned price</th><th>Catalog price</th><th>Net cost</th></tr></thead>
      <tbody>{commercial.tiers.map(tier => <tr key={tier.sourceIndex}><td>{exact ? tier.quantity ?? 'Unspecified' : sourceCount(tier.quantity)}</td><td>{tier.piecesPerUnit ?? 'Unspecified'}</td><td>{amount(tier.returnedPrice)}</td><td>{amount(tier.catalogPrice)}</td><td>{amount(tier.netCost)}</td></tr>)}</tbody></table></div>
    {commercial.adjustmentMessage && <p className="sage-card-note">{commercial.adjustmentMessage}</p>}
    {commercial.options?.length > 0 && <p className="sage-card-note"><TriangleAlert size={14} aria-hidden="true" />Source options need a separate pricing review: {commercial.options.map(item => item.name).join(', ')}.</p>}
  </section>
}

const COLOR_LIMIT = 8

// SAGE sends colors as one line of text. Shown as chips; a long list is cut short
// with "+N more", so it doesn't push everything else down.
function SageColors({ value }) {
  const [open, setOpen] = useState(false)
  const colors = splitValues(String(value || ''))
  if (!colors.length) return null
  const long = colors.length > COLOR_LIMIT
  const shown = long && !open ? colors.slice(0, COLOR_LIMIT) : colors
  return <div className="sage-candidate-colors">
    <span className="sage-candidate-colors-label">Colors <small>{colors.length}</small></span>
    <ul className="sage-chips" aria-label="Colors">
      {shown.map(color => <li key={color} className="sage-chip">{color}</li>)}
      {long && <li><button type="button" className="sage-chip sage-chip-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Show less' : `+${colors.length - COLOR_LIMIT} more`}
      </button></li>}
    </ul>
  </div>
}

/** `brief` leaves out the description and prices, once the product is imported. */
export function SageCandidate({ candidate, cost, thumbnailUrl, brief = false }) {
  const [expanded, setExpanded] = useState(false)
  const profile = candidate.profile
  const image = candidate.thumbnailUrl || profile?.thumbnailUrl || thumbnailUrl || candidate.pictures?.find(picture => picture.thumbnailUrl)?.thumbnailUrl
  const facts = [
    ['Item number', profile.supplierItemCode], ['SAGE product ID', candidate.providerProductId],
    ['SAGE supplier ID', candidate.providerSupplierId], ['Category', candidate.sourceCategory],
  ]
  const long = String(profile.description || '').length > 260
  return <div className="sage-candidate">
    <div className="sage-candidate-hero">
      <SageThumbnail src={image} alt={profile.name} size="lg" />
      <div className="sage-candidate-summary">
        <h3>{profile.name}</h3>
        <dl className="sage-candidate-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
        <SageColors value={candidate.sourceColors} />
      </div>
    </div>
    {profile.description && !brief && <div className="sage-candidate-description">
      <div className={long && !expanded ? 'is-clamped' : ''}><RichText value={profile.description} /></div>
      {long && <button type="button" className="sage-text-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show full description'}</button>}
    </div>}
    <SageWarnings title="To review after import" items={candidate.warnings} />
    {cost && !brief && <SageCommercial commercial={candidate.commercial} />}
  </div>
}

export function SagePictureSelection({ pictures = [], selected, change, disabled }) {
  if (!pictures.length) return null
  return <fieldset disabled={disabled} className="sage-pictures"><legend>Images to import <span>{selected.length} of 3 selected</span></legend>
    <div className="sage-picture-grid">{pictures.map(picture => <label className="sage-picture" key={picture.index} title={picture.caption || undefined}>
      <input type="checkbox" checked={selected.includes(picture.index)}
        disabled={!selected.includes(picture.index) && selected.length >= 3}
        onChange={event => change(event.target.checked ? [...selected, picture.index] : selected.filter(value => value !== picture.index))} />
      <SageThumbnail src={picture.thumbnailUrl} size="card" /><span>{picture.caption || `Image ${picture.index + 1}`}</span></label>)}</div>
  </fieldset>
}

// Product-owned options support independent cursor paging without catalog calls.
export function SageLocalOptions({ path, label, value, onChange, required, disabled }) {
  const [pages, setPages] = useState([])
  const resource = useResource(queryPath(path, { limit: 50, after: pages.at(-1) }), { load: sageRead })
  const items = resource.data?.items || []
  return <div><Field label={label} required={required} value={value} disabled={disabled || resource.loading || Boolean(resource.error)} onChange={event => onChange(event.target.value)}>
    <option value="">{required ? `Choose a ${label.toLowerCase()}` : 'Not set'}</option>
    {value && !items.some(item => (item.id || item._id) === value) && <option value={value}>Selected on another page</option>}
    {items.map(item => <option key={item.id || item._id} value={item.id || item._id}>{item.name || item.label}</option>)}
  </Field><ErrorNotice error={resource.error} retry={resource.reload} />
    {(pages.length > 0 || resource.data?.next) && <div className="actions"><Action variant="text-button" disabled={disabled || resource.loading || !pages.length} onClick={() => setPages(pages.slice(0, -1))}>Previous {label.toLowerCase()} page</Action>
      <Action variant="text-button" disabled={disabled || resource.loading || !resource.data?.next} onClick={() => setPages([...pages, resource.data.next])}>More {label.toLowerCase()} options</Action></div>}
  </div>
}
