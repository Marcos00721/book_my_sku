import { useState } from 'react'
import { AlertCircle, Image as ImageIcon, LayoutGrid, List, LoaderCircle, Star, X } from 'lucide-react'
import { Button, Tooltip } from '../common'
import { formatFileSize } from '../common/uploader/formatFileSize'
import { ProgressBar } from '../common/uploader/ProgressBar'
import '../../styles/product-media.css'

const VIEW_KEY = 'product-images-view'

function ImageThumbnail({ item, onPreview, onDimensions }) {
  const [failedUrl, setFailedUrl] = useState(null)
  const available = item.previewUrl && failedUrl !== item.previewUrl
  return (
    <button type="button" className="product-image-thumb" disabled={!available}
      aria-label={`Preview ${item.name}`} title={available ? 'See full size' : undefined} onClick={() => onPreview?.(item)}>
      {available ? (
        <img src={item.previewUrl} alt={item.name} loading="lazy" decoding="async"
          referrerPolicy="no-referrer" onError={() => setFailedUrl(item.previewUrl)}
          onLoad={(event) => onDimensions(item.id, `${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight} px`)} />
      ) : <ImageIcon size={20} aria-hidden="true" />}
    </button>
  )
}

/** Why a photo can't be used yet, in plain words. Ready photos have no state. */
function imageState(item) {
  if (item.status === 'uploaded') return null
  if (item.status === 'failed') {
    return { tone: 'danger', text: item.remote ? 'Couldn’t use this file. Upload it again.' : 'Upload failed' }
  }
  if (item.status === 'uploading') {
    const percent = uploadPercent(item)
    return { tone: 'busy', text: percent >= 100 ? 'Finishing…' : `Uploading ${percent}%` }
  }
  return { tone: 'busy', text: item.remote ? 'Processing…' : 'Waiting to upload' }
}

function uploadPercent(item) {
  return Math.max(0, Math.min(100, Math.round(item.progress || 0)))
}

/** Every byte is sent and the server is saving the photo: too late to cancel. */
function canCancel(item) {
  return item.status === 'uploading' && uploadPercent(item) < 100
}

function ImageState({ item }) {
  const state = imageState(item)
  if (!state) return null
  const Icon = state.tone === 'danger' ? AlertCircle : LoaderCircle
  return (
    <span className={`product-image-state is-${state.tone}`} title={item.remote ? undefined : item.error}>
      <Icon size={14} aria-hidden="true" className={state.tone === 'busy' ? 'motion-safe:animate-spin' : undefined} />
      {state.text}
    </span>
  )
}

function ImageCoverAction({ item, disabled, showCoverAction, onSetCover }) {
  if (item.status !== 'uploaded') return null
  if (item.isCover) return (
    <Tooltip content={item.inherited ? 'This variant uses the product cover' : 'This is the cover'}>
      <span className="product-image-cover">
        <Star size={14} fill="currentColor" aria-hidden="true" /> {item.inherited ? 'Product cover' : 'Cover'}
      </span>
    </Tooltip>
  )
  if (!showCoverAction) return null
  return (
    <Button size="sm" variant="secondary" className="product-image-set-cover"
      aria-label="Set as cover" title="Set as cover" disabled={disabled || item.actionsDisabled}
      onClick={() => onSetCover?.(item)}>
      <Star size={14} aria-hidden="true" /><span>Set as cover</span>
    </Button>
  )
}

/** The star over a card's photo: filled on the cover; on other photos, a button that makes it the cover. */
function CoverStar({ item, disabled, showCoverAction, onSetCover }) {
  if (item.status !== 'uploaded') return null
  if (item.isCover) return (
    <Tooltip content={item.inherited ? 'This variant uses the product cover' : 'This is the cover'}>
      <span className="product-image-star is-cover" role="img" aria-label={item.inherited ? 'Product cover' : 'Cover'}>
        <Star size={16} fill="currentColor" aria-hidden="true" />
      </span>
    </Tooltip>
  )
  if (!showCoverAction) return null
  return (
    <Tooltip content="Set as cover">
      <button type="button" className="product-image-star" aria-label="Set as cover"
        disabled={disabled || item.actionsDisabled} onClick={() => onSetCover?.(item)}>
        <Star size={16} aria-hidden="true" />
      </button>
    </Tooltip>
  )
}

function ImageActions({ item, disabled, showCoverAction, onSetCover, onRemove, onRetry, onCancel }) {
  const blocked = disabled || item.actionsDisabled
  return (
    <div className="product-image-actions">
      <ImageCoverAction item={item} disabled={disabled} showCoverAction={showCoverAction} onSetCover={onSetCover} />
      {item.status === 'failed' && !item.remote && (
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onRetry?.(item)}>Retry upload</Button>
      )}
      {canCancel(item) && (
        <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onCancel?.(item)}>Cancel upload</Button>
      )}
      {onRemove && item.status !== 'uploading' && (!item.remote || item.canRemove) && (
        <Button size="sm" variant="ghost" disabled={blocked} aria-label={`${item.removeLabel || 'Remove'} ${item.name}`}
          onClick={() => onRemove(item)}>
          <X size={14} aria-hidden="true" /> {item.removeLabel || 'Remove'}
        </Button>
      )}
      {item.remote && !showCoverAction ? <span className="muted">View only</span> : null}
    </div>
  )
}

/** Keep management controls in the full preview, leaving the library compact. */
export function ProductImagePreviewContent({ item, ...actions }) {
  if (!item) return null
  return <div className="product-image-preview-controls">
    <ImageFeedback item={item} />
    <ImageActions item={item} {...actions} />
  </div>
}

function ImageFeedback({ item }) {
  return <>
    {item.status === 'uploading' && <ProgressBar value={item.progress} label={`Uploading ${item.name}`} />}
    {item.error && <p className="field-error" role="alert">{item.error}</p>}
  </>
}

/** Size and dimensions, when known. The server doesn't send a file size, so it only shows for new uploads. */
function imageFacts(item, dimensions) {
  return [dimensions, item.size > 0 ? formatFileSize(item.size) : null].filter(Boolean).join(' · ')
}

/** A new photo on its way up: a thin bar along the photo's bottom edge, and a cancel button in its corner. */
function UploadOverlay({ item, disabled, onCancel }) {
  const percent = item.status === 'uploading' ? uploadPercent(item) : 0
  return <>
    <div className={`product-image-progress${percent >= 100 ? ' is-finishing' : ''}`} role="progressbar"
      aria-label={`Uploading ${item.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: `${percent}%` }} />
    </div>
    {canCancel(item) && (
      <Tooltip content="Cancel upload">
        <button type="button" className="product-image-cancel" aria-label="Cancel upload"
          disabled={disabled} onClick={() => onCancel?.(item)}>
          <X size={16} aria-hidden="true" />
        </button>
      </Tooltip>
    )}
  </>
}

function tileClass(item, sending) {
  let name = 'product-image-tile'
  if (item.isCover) name += ' is-cover'
  if (sending) name += ' is-uploading'
  if (item.status === 'failed') name += ' is-failed'
  return name
}

/** One photo as a square tile: the photo with its cover star on top, and what is known about it. */
function ImageTile({ item, thumbnail, dimensions, actions }) {
  const ready = item.status === 'uploaded'
  const sending = !item.remote && (item.status === 'pending' || item.status === 'uploading')
  const failedHere = !item.remote && item.status === 'failed'
  return (
    <article className={tileClass(item, sending)} aria-label={item.name}>
      <div className="product-image-tile-media">
        {thumbnail(item)}
        {sending && <UploadOverlay item={item} disabled={actions.disabled} onCancel={actions.onCancel} />}
        <CoverStar item={item} {...actions} />
      </div>
      <div className="product-image-tile-body">
        {ready ? (
          <p className="product-image-tile-facts">{imageFacts(item, dimensions) || 'Size unknown'}</p>
        ) : failedHere ? (
          <>
            {item.error
              ? <p className="field-error product-image-tile-error" role="alert">{item.error}</p>
              : <ImageState item={item} />}
            <ImageActions item={item} {...actions} />
          </>
        ) : <ImageState item={item} />}
      </div>
    </article>
  )
}

/**
 * The product's photos as tiles (the default) or a compact table, with the cover button in both.
 * `note` is a short line under the heading, such as which cover a variant uses.
 */
export function ProductImageList({ items, empty, onPreview, toolbar, note, ...actions }) {
  const [view, setView] = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards' }
    catch { return 'cards' }
  })
  const [dimensions, setDimensions] = useState({})
  function changeView(value) {
    setView(value)
    try { localStorage.setItem(VIEW_KEY, value) }
    catch { /* Layout switching also works when browser storage is unavailable. */ }
  }
  function recordDimensions(id, value) {
    setDimensions((current) => current[id] === value ? current : { ...current, [id]: value })
  }
  const thumbnail = (item) => <ImageThumbnail item={item} onPreview={onPreview} onDimensions={recordDimensions} />
  const showSize = items.some((item) => item.size > 0)
  const failedUploads = items.filter((item) => !item.remote && item.status === 'failed' && item.error)

  return (
    <section className="product-image-library" aria-label="Product image library">
      <div className="product-image-toolbar">
        <div className="product-image-toolbar-title">
          <h3>Image library <span className="muted">({items.length})</span></h3>
          {note ? <p className="muted">{note}</p> : null}
        </div>
        {items.length > 0 && (
          <div className="product-image-toolbar-controls">
            {toolbar}
            <div className="product-image-view-switch" role="group" aria-label="Image view">
              <Button size="sm" aria-label="Cards" title="Card view" variant={view === 'cards' ? 'secondary' : 'ghost'} aria-pressed={view === 'cards'} onClick={() => changeView('cards')}>
                <LayoutGrid size={16} aria-hidden="true" /><span className="product-image-view-label">Cards</span>
              </Button>
              <Button size="sm" aria-label="Table" title="Table view" variant={view === 'table' ? 'secondary' : 'ghost'} aria-pressed={view === 'table'} onClick={() => changeView('table')}>
                <List size={16} aria-hidden="true" /><span className="product-image-view-label">Table</span>
              </Button>
            </div>
          </div>
        )}
      </div>
      {!items.length ? (
        <div className="product-image-empty"><ImageIcon size={24} aria-hidden="true" />{empty}</div>
      ) : view === 'table' ? (
        <>
          <div className="product-image-table-scroll" role="region" aria-label="Images table" tabIndex={0}>
            <table className={`product-image-table${showSize ? ' has-size' : ''}`}>
              <caption className="sr-only">Product images, file sizes and dimensions</caption>
              <thead><tr>
                <th scope="col" className="product-image-col-image">Image</th>
                {showSize && <th scope="col" className="product-image-col-size">File size</th>}
                <th scope="col" className="product-image-col-dimensions">Dimensions</th>
                <th scope="col">Cover</th>
              </tr></thead>
              <tbody>{items.map((item) => (
                <tr key={item.id}>
                  <td><div className="product-image-cell">{thumbnail(item)}<ImageState item={item} /></div></td>
                  {showSize && <td>{item.size > 0 ? formatFileSize(item.size) : '—'}</td>}
                  <td>{dimensions[item.id] || '—'}</td>
                  <td>{item.remote || item.status === 'uploaded'
                    ? <ImageCoverAction item={item} {...actions} />
                    : <ImageActions item={item} {...actions} />}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {failedUploads.map((item) => (
            <p className="field-error" role="alert" key={item.id}>{item.name}: {item.error}</p>
          ))}
        </>
      ) : (
        <div className="product-image-grid">{items.map((item) => (
          <ImageTile key={item.id} item={item} thumbnail={thumbnail} dimensions={dimensions[item.id]} actions={actions} />
        ))}</div>
      )}
    </section>
  )
}
