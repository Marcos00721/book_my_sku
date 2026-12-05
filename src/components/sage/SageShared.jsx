import { useState } from 'react'
import { ImageOff, TriangleAlert } from 'lucide-react'
import { Action, ErrorNotice, Field } from '../workspace/Elements'
import { RichText } from '../common/RichText'
import { queryPath } from '../../services/workspace'
import { sageRead } from '../../services/sage'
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

export function SageWarnings({ items = [] }) {
  if (!items.length) return null
  return <ul className="sage-warnings">{[...new Set(items)].map(value => <li key={value}>{String(value).replaceAll('_', ' ').toLowerCase()}</li>)}</ul>
}

export function SageCommercial({ commercial }) {
  if (!commercial) return null
  return <section className="sage-section"><h3>Source pricing ({commercial.currency})</h3>
    <p>Review supplier costs and units before creating a local pricing draft.</p>
    <div className="sage-table-wrap"><table className="sage-table"><thead><tr><th>Quantity</th><th>Pieces per unit</th><th>Returned price</th><th>Catalog price</th><th>Net cost</th></tr></thead>
      <tbody>{commercial.tiers.map(tier => <tr key={tier.sourceIndex}><td>{tier.quantity ?? 'Unspecified'}</td><td>{tier.piecesPerUnit ?? 'Unspecified'}</td><td>{tier.returnedPrice ?? '—'}</td><td>{tier.catalogPrice ?? '—'}</td><td>{tier.netCost ?? '—'}</td></tr>)}</tbody></table></div>
    {commercial.adjustmentMessage && <p>{commercial.adjustmentMessage}</p>}
    {commercial.options?.length > 0 && <p className="notice">Source options need a separate pricing review: {commercial.options.map(item => item.name).join(', ')}.</p>}
  </section>
}

export function SageCandidate({ candidate, cost, thumbnailUrl }) {
  const image = candidate.thumbnailUrl || candidate.profile?.thumbnailUrl || thumbnailUrl || candidate.pictures?.find(picture => picture.thumbnailUrl)?.thumbnailUrl
  return <div className="sage-stack">{image && <SageThumbnail src={image} alt={candidate.profile.name} size="lg" />}<dl className="detail-list">
    <div><dt>Product name</dt><dd>{candidate.profile.name}</dd></div>
    <div><dt>Supplier item number</dt><dd>{candidate.profile.supplierItemCode || '—'}</dd></div>
    <div><dt>SAGE product ID</dt><dd>{candidate.providerProductId}</dd></div>
    <div><dt>SAGE supplier ID</dt><dd>{candidate.providerSupplierId}</dd></div>
    <div><dt>Category</dt><dd>{candidate.sourceCategory || '—'}</dd></div>
    <div><dt>Colors</dt><dd>{candidate.sourceColors || '—'}</dd></div>
    <div><dt>Description</dt><dd><RichText value={candidate.profile.description} /></dd></div>
  </dl><SageWarnings items={candidate.warnings} />{cost && <SageCommercial commercial={candidate.commercial} />}</div>
}

export function SagePictureSelection({ pictures = [], selected, change, disabled }) {
  if (!pictures.length) return null
  return <fieldset disabled={disabled} className="sage-section"><legend>Images to import</legend><p>Select up to three images. You can retrieve and associate them after import.</p>
    {pictures.map(picture => <label className="check-label" key={picture.index}><input type="checkbox" checked={selected.includes(picture.index)}
      disabled={!selected.includes(picture.index) && selected.length >= 3}
      onChange={event => change(event.target.checked ? [...selected, picture.index] : selected.filter(value => value !== picture.index))} />
      {picture.thumbnailUrl && <SageThumbnail src={picture.thumbnailUrl} />}{picture.caption || `Image ${picture.index + 1}`}</label>)}
  </fieldset>
}

// Product-owned options support independent cursor paging without catalog calls.
export function SageLocalOptions({ path, label, value, onChange, required, disabled }) {
  const [pages, setPages] = useState([])
  const resource = useResource(queryPath(path, { limit: 50, after: pages.at(-1) }), { load: sageRead })
  const items = resource.data?.items || []
  return <div><Field label={label} required={required} value={value} disabled={disabled || resource.loading || Boolean(resource.error)} onChange={event => onChange(event.target.value)}>
    <option value="">{required ? 'Choose a supplier' : 'Not set'}</option>
    {value && !items.some(item => (item.id || item._id) === value) && <option value={value}>Selected on another page</option>}
    {items.map(item => <option key={item.id || item._id} value={item.id || item._id}>{item.name || item.label}</option>)}
  </Field><ErrorNotice error={resource.error} retry={resource.reload} />
    <div className="actions"><Action variant="text-button" disabled={disabled || resource.loading || !pages.length} onClick={() => setPages(pages.slice(0, -1))}>Previous {label.toLowerCase()} page</Action>
      <Action variant="text-button" disabled={disabled || resource.loading || !resource.data?.next} onClick={() => setPages([...pages, resource.data.next])}>More {label.toLowerCase()} options</Action></div>
  </div>
}
