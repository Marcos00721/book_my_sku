import { useState } from 'react'
import { Box, Download, Image as ImageIcon, ImagePlus, Pencil, Trash2 } from 'lucide-react'
import { Button } from '../common/Button'
import { mockupSummary } from './mockupModel'
import { downloadBlob } from './mockupImages'
import '../../styles/mockups.css'

export function MockupThumb({ item }) {
  const [failed, setFailed] = useState(false)
  if (!item?.previewUrl || failed) {
    return item?.mode === '3d' ? <Box size={22} aria-hidden="true" /> : <ImageIcon size={22} aria-hidden="true" />
  }
  return <img src={item.previewUrl} alt="" onError={() => setFailed(true)} />
}

/** Saved mockups as cards with edit, download, add-to-images and delete. */
export function MockupGallery({ items, busyId, canEdit, onEdit, onDelete, onAddToProduct }) {
  return (
    <ul className="mockup-gallery" aria-label="Saved mockups">
      {items.map((item) => (
        <li key={item.id} className="mockup-card">
          <button type="button" className="mockup-card-thumb" disabled={!canEdit} aria-label={`Open ${item.name}`}
            onClick={() => onEdit(item)}>
            <MockupThumb item={item} />
          </button>
          <div className="mockup-card-body">
            <strong title={item.name}>{item.name}</strong>
            <span className="muted">{mockupSummary(item)}</span>
          </div>
          <div className="mockup-card-actions">
            {canEdit && (
              <Button size="sm" variant="secondary" onClick={() => onEdit(item)}>
                <Pencil size={14} aria-hidden="true" />Edit
              </Button>
            )}
            <Button size="sm" variant="ghost" title="Download" aria-label={`Download ${item.name}`}
              onClick={() => downloadBlob(item.preview, item.name)}>
              <Download size={14} aria-hidden="true" />
            </Button>
            {onAddToProduct && (
              <Button size="sm" variant="ghost" title="Add to product images" aria-label={`Add ${item.name} to product images`}
                disabled={Boolean(busyId)} onClick={() => onAddToProduct(item)}>
                <ImagePlus size={14} aria-hidden="true" />{busyId === item.id ? 'Adding…' : ''}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="ghost" title="Delete" aria-label={`Delete ${item.name}`} onClick={() => onDelete(item)}>
                <Trash2 size={14} aria-hidden="true" />
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
