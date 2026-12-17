import { useId, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { useObjectUrl, validateFile } from '../common/uploader'

const PHOTO = { label: 'Product photo', accept: ['image/jpeg', 'image/png', 'image/webp'] }

/** A small square: pick one photo, then see it with a button to take it away. */
export function PhotoPicker({ file, onChange, disabled = false }) {
  const input = useRef(null)
  const hintId = useId()
  const preview = useObjectUrl(file)
  const [error, setError] = useState('')

  function pick(event) {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    const check = validateFile({ file: chosen, placeholder: PHOTO, maxSizeMB: 10 })
    setError(check.ok ? '' : check.error)
    if (check.ok) onChange(chosen)
  }

  return (
    <div className="photo-picker">
      {file ? (
        <div className="photo-picker-tile has-photo">
          {preview && <img src={preview} alt={`Photo: ${file.name}`} />}
          <button type="button" className="photo-picker-remove" aria-label="Remove photo" disabled={disabled} onClick={() => onChange(null)}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button type="button" className="photo-picker-tile" aria-describedby={hintId} disabled={disabled} onClick={() => input.current?.click()}>
          <ImagePlus size={20} aria-hidden="true" />
          Add photo
        </button>
      )}
      <div className="photo-picker-text">
        <strong>Photo</strong>
        {error
          ? <p className="photo-picker-error" role="alert">{error}</p>
          : <p id={hintId}>Optional. JPG, PNG or WebP, up to 10 MB. You can add more later.</p>}
      </div>
      <input ref={input} type="file" accept={PHOTO.accept.join(',')} aria-label="Product photo" tabIndex={-1} hidden onChange={pick} />
    </div>
  )
}
