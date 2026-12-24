import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { theme } from '@/crm-theme'
import { isSafeImageSrc, isSafeLinkUrl } from '../../utils/richText'
import { Button } from './Button'
import { TextField } from './TextField'

const TEXT_COLORS = [
  { name: 'Red', value: '#dc2626' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Amber', value: '#ca8a04' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Teal', value: '#0d9488' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Purple', value: '#9333ea' },
  { name: 'Pink', value: '#db2777' },
  { name: 'Gray', value: '#6b7280' },
]
const HIGHLIGHT_COLORS = [
  { name: 'Yellow', value: '#fef08a' },
  { name: 'Green', value: '#bbf7d0' },
  { name: 'Blue', value: '#bfdbfe' },
  { name: 'Purple', value: '#e9d5ff' },
  { name: 'Pink', value: '#fbcfe8' },
  { name: 'Red', value: '#fecaca' },
  { name: 'Orange', value: '#fed7aa' },
  { name: 'Gray', value: '#e5e7eb' },
]

/** Saved HTML may hold `rgb(r, g, b)` or short hex; compare colors as `#rrggbb`. */
function toHex(color) {
  const value = (color || '').trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(value)) return value
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${[...value.slice(1)].map((digit) => digit + digit).join('')}`
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(value)
  return rgb ? `#${rgb.slice(1, 4).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0')).join('')}` : ''
}

/** Enter applies and Escape closes, without reaching the surrounding form or dialog. */
function panelKeys(apply, close) {
  return (event) => {
    if (event.key === 'Enter' && apply && event.target.tagName === 'INPUT') {
      event.preventDefault()
      event.stopPropagation()
      apply()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }
}

function PanelActions({ disabled, applyLabel, onApply, close }) {
  return (
    <div className="text-editor-link-actions">
      <Button size="sm" disabled={disabled} onClick={onApply}>{applyLabel}</Button>
      <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
    </div>
  )
}

export function LinkPanel({ draft, editor, disabled, close }) {
  const [url, setUrl] = useState(draft.href)
  const [error, setError] = useState('')

  function apply() {
    if (disabled) return
    const href = url.trim()
    if (!isSafeLinkUrl(href)) {
      setError('Enter a full http:// or https:// URL, mailto: email, tel: number, or relative link.')
      return
    }
    const chain = editor.chain().focus().setTextSelection(draft.selection).extendMarkRange('link')
    if (draft.selection.from === draft.selection.to && !draft.href) {
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      chain.setLink({ href }).run()
    }
    close()
  }

  return (
    <div className="text-editor-link-panel" role="group" aria-label="Link details" onKeyDown={panelKeys(apply, close)}>
      <TextField label="Link URL" value={url} autoFocus disabled={disabled} placeholder="https://example.com" error={error}
        onChange={(event) => { setUrl(event.target.value); setError('') }} />
      <PanelActions disabled={disabled} applyLabel="Apply link" onApply={apply} close={close} />
    </div>
  )
}

export function ImagePanel({ disabled, onFiles, onUrl, close }) {
  const fileInput = useRef(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  function insertUrl() {
    if (!onUrl) return
    const src = url.trim()
    if (!/^https?:\/\//i.test(src) || !isSafeImageSrc(src)) {
      setError('Enter a full http:// or https:// image address.')
      return
    }
    onUrl(src)
    close()
  }

  return (
    <div className="text-editor-link-panel text-editor-image-panel" role="group" aria-label="Insert image" onKeyDown={panelKeys(insertUrl, close)}>
      <div className="text-editor-image-upload">
        <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="Choose images" disabled={disabled}
          onChange={(event) => {
            const files = Array.from(event.target.files || [])
            event.target.value = ''
            if (!files.length) return
            onFiles(files)
            close()
          }} />
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => fileInput.current?.click()}>
          <Upload size={16} aria-hidden="true" /> Upload from computer
        </Button>
        <p className="text-editor-panel-hint">Tip: you can also paste a screenshot or drag pictures straight into the editor.</p>
      </div>
      {/* Pictures kept as files (client notes) are uploaded; a web address can't be saved there. */}
      {onUrl ? (
        <>
          <TextField label="Or image web address" value={url} disabled={disabled} placeholder="https://example.com/photo.jpg" error={error}
            onChange={(event) => { setUrl(event.target.value); setError('') }} />
          <PanelActions disabled={disabled} applyLabel="Insert image" onApply={insertUrl} close={close} />
        </>
      ) : (
        <div className="text-editor-link-actions">
          <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
        </div>
      )}
    </div>
  )
}

export function ImageDescriptionPanel({ editor, initial, disabled, close }) {
  const [alt, setAlt] = useState(initial || '')

  function apply() {
    if (disabled) return
    editor.chain().focus().updateAttributes('image', { alt: alt.trim() || null }).run()
    close()
  }

  return (
    <div className="text-editor-link-panel" role="group" aria-label="Image description" onKeyDown={panelKeys(apply, close)}>
      <TextField label="Image description" value={alt} autoFocus disabled={disabled} placeholder="e.g. Blue tote bag with front logo"
        hint="Read aloud by screen readers and shown if the picture cannot load." onChange={(event) => setAlt(event.target.value)} />
      <PanelActions disabled={disabled} applyLabel="Save description" onApply={apply} close={close} />
    </div>
  )
}

export function ColorPanel({ kind, editor, current, disabled, close }) {
  const highlight = kind === 'highlight'
  const colors = highlight ? HIGHLIGHT_COLORS : TEXT_COLORS
  const selected = toHex(current)
  const [custom, setCustom] = useState(selected || colors[0].value)

  function apply(value) {
    if (disabled) return
    const chain = editor.chain().focus()
    if (highlight) (value ? chain.setBackgroundColor(value) : chain.unsetBackgroundColor()).run()
    else (value ? chain.setColor(value) : chain.unsetColor()).run()
    close()
  }

  return (
    <div className="text-editor-link-panel text-editor-color-panel" role="group" aria-label={highlight ? 'Highlight color' : 'Text color'}
      onKeyDown={panelKeys(null, close)}>
      <div className="text-editor-swatches">
        {colors.map(({ name, value }) => (
          <button key={value} type="button" className={theme.cx('text-editor-swatch', selected === value && 'is-active')}
            style={{ '--swatch': value }} aria-label={name} aria-pressed={selected === value} disabled={disabled}
            onMouseDown={(event) => event.preventDefault()} onClick={() => apply(value)} />
        ))}
      </div>
      <label className="text-editor-custom-color">
        <span>Custom</span>
        <input type="color" value={custom} disabled={disabled} aria-label={highlight ? 'Custom highlight color' : 'Custom text color'}
          onChange={(event) => setCustom(event.target.value)} />
      </label>
      <div className="text-editor-link-actions">
        <Button size="sm" disabled={disabled} onClick={() => apply(custom)}>Use custom</Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={() => apply(null)}>{highlight ? 'No highlight' : 'Default color'}</Button>
        <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
      </div>
    </div>
  )
}
