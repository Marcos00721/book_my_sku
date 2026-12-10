import { useId, useRef } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ImagePlus,
  Trash2,
  Type,
} from 'lucide-react'
import { Button } from '../common/Button'
import {
  BLEND_MODES,
  FONTS,
  LOGO_TYPES,
  PLACEMENT_PRESETS,
  PRODUCT_COLORS,
  SHAPES,
} from './mockupModel'

function Range({ label, value, min, max, step = 1, suffix = '', onChange }) {
  const id = useId()
  return (
    <div className="mockup-range">
      <label htmlFor={id}>
        <span>{label}</span>
        <output htmlFor={id}>{Math.round(value)}{suffix}</output>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        onChange={(event) => onChange(Number(event.target.value))} />
    </div>
  )
}

function Check({ label, checked, onChange }) {
  return (
    <label className="mockup-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

function Select({ label, value, onChange, children }) {
  const id = useId()
  return (
    <div className="mockup-select">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  )
}

function ProductSection({ product, onProduct }) {
  return (
    <section className="mockup-panel-section" aria-label="Product">
      <h3>Product</h3>
      <div className="mockup-segmented" role="group" aria-label="Product shape">
        {Object.entries(SHAPES).map(([id, shape]) => (
          <button key={id} type="button" aria-pressed={product.shape === id}
            onClick={() => onProduct({ ...product, shape: id })}>{shape.label}</button>
        ))}
      </div>
      <div className="mockup-swatches" role="group" aria-label="Product color">
        {PRODUCT_COLORS.map((swatch) => (
          <button key={swatch.value} type="button" className="mockup-swatch" title={swatch.label}
            aria-label={swatch.label} aria-pressed={product.color === swatch.value}
            style={{ '--swatch': swatch.value }} onClick={() => onProduct({ ...product, color: swatch.value })} />
        ))}
      </div>
    </section>
  )
}

function LayerList({ layers, selectedId, actions }) {
  if (!layers.length) {
    return <p className="muted mockup-empty-layers">Add a logo or text to start.</p>
  }
  // Top layer first, like most design tools.
  return (
    <ul className="mockup-layers" aria-label="Layers">
      {[...layers].reverse().map((layer) => (
        <li key={layer.id} className={layer.id === selectedId ? 'is-selected' : ''}>
          <button type="button" className="mockup-layer-select" aria-pressed={layer.id === selectedId}
            onClick={() => actions.select(layer.id)}>
            {layer.kind === 'text' ? <Type size={14} aria-hidden="true" /> : <ImageIcon size={14} aria-hidden="true" />}
            <span>{layer.name}</span>
          </button>
          <Button variant="icon" size="sm" aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
            title={layer.visible ? 'Hide' : 'Show'} onClick={() => actions.update(layer.id, { visible: !layer.visible })}>
            {layer.visible ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
          </Button>
        </li>
      ))}
    </ul>
  )
}

function TextFields({ layer, actions }) {
  const id = useId()
  const change = (patch, mergeKey) => actions.updateText(layer.id, { ...layer.text, ...patch }, mergeKey)
  return (
    <>
      <div className="mockup-select">
        <label htmlFor={id}>Text</label>
        <textarea id={id} rows={2} value={layer.text.value} maxLength={120}
          onChange={(event) => change({ value: event.target.value }, `text-${layer.id}`)} />
      </div>
      <div className="mockup-row">
        <Select label="Font" value={layer.text.font} onChange={(font) => change({ font })}>
          {FONTS.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
        </Select>
        <label className="mockup-color">
          <span>Color</span>
          <input type="color" value={layer.text.color} onChange={(event) => change({ color: event.target.value }, `color-${layer.id}`)} />
        </label>
      </div>
      <div className="mockup-row">
        <Check label="Bold" checked={layer.text.bold} onChange={(bold) => change({ bold })} />
        <Check label="Italic" checked={layer.text.italic} onChange={(italic) => change({ italic })} />
      </div>
    </>
  )
}

function LogoFields({ layer, actions }) {
  const update = (patch, mergeKey) => actions.update(layer.id, patch, mergeKey)
  return (
    <>
      <Check label="Remove white background" checked={layer.removeWhite} onChange={(removeWhite) => update({ removeWhite })} />
      {layer.removeWhite && (
        <Range label="Strength" value={layer.whiteLevel} min={2} max={60}
          onChange={(whiteLevel) => update({ whiteLevel }, `white-${layer.id}`)} />
      )}
      <div className="mockup-row">
        <Check label="One ink color" checked={Boolean(layer.tint)} onChange={(on) => update({ tint: on ? '#1d1d1f' : '' })} />
        {layer.tint && (
          <label className="mockup-color">
            <span className="sr-only">Ink color</span>
            <input type="color" value={layer.tint} onChange={(event) => update({ tint: event.target.value }, `tint-${layer.id}`)} />
          </label>
        )}
      </div>
    </>
  )
}

function SelectedLayer({ layer, mode, surface, actions }) {
  const update = (patch, mergeKey) => actions.update(layer.id, patch, mergeKey)
  const sizePercent = (layer.width / surface.width) * 100
  return (
    <section className="mockup-panel-section" aria-label={`Selected layer: ${layer.name}`}>
      <h3>Selected: <span className="mockup-selected-name">{layer.name}</span></h3>
      {layer.kind === 'text' ? <TextFields layer={layer} actions={actions} /> : <LogoFields layer={layer} actions={actions} />}

      {mode === 'photo' && (
        <Select label="Place at" value="" onChange={(presetId) => presetId && actions.applyPreset(layer.id, presetId)}>
          <option value="">Choose a position…</option>
          {PLACEMENT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </Select>
      )}

      <Range label="Size" value={sizePercent} min={2} max={100} suffix="%"
        onChange={(value) => actions.resize(layer.id, value / 100)} />
      <Range label="Rotation" value={layer.rotation} min={-180} max={180} suffix="°"
        onChange={(rotation) => update({ rotation }, `rotation-${layer.id}`)} />
      <Range label="Opacity" value={layer.opacity * 100} min={10} max={100} suffix="%"
        onChange={(value) => update({ opacity: value / 100 }, `opacity-${layer.id}`)} />

      {mode === 'photo' && (
        <details className="mockup-details" open={Boolean(layer.curve || layer.wrap || layer.tilt || layer.blend !== 'source-over')}>
          <summary>Make it look printed</summary>
          <Select label="Print look" value={layer.blend} onChange={(blend) => update({ blend })}>
            {BLEND_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
          </Select>
          <Range label="Curve" value={layer.curve} min={-100} max={100}
            onChange={(curve) => update({ curve }, `curve-${layer.id}`)} />
          <Range label="Wrap around (mugs, bottles)" value={layer.wrap} min={0} max={100}
            onChange={(wrap) => update({ wrap }, `wrap-${layer.id}`)} />
          <Range label="Tilt" value={layer.tilt} min={-100} max={100}
            onChange={(tilt) => update({ tilt }, `tilt-${layer.id}`)} />
          <Button size="sm" variant="ghost" onClick={() => update({ curve: 0, wrap: 0, tilt: 0, blend: 'source-over' })}>
            Reset look
          </Button>
        </details>
      )}

      <div className="mockup-arrange" role="group" aria-label="Arrange">
        <Button variant="icon" size="sm" title="Center left to right" aria-label="Center left to right" onClick={() => actions.center(layer.id, 'x')}>
          <AlignCenterVertical size={16} aria-hidden="true" />
        </Button>
        <Button variant="icon" size="sm" title="Center top to bottom" aria-label="Center top to bottom" onClick={() => actions.center(layer.id, 'y')}>
          <AlignCenterHorizontal size={16} aria-hidden="true" />
        </Button>
        <Button variant="icon" size="sm" title="Bring forward" aria-label="Bring forward" onClick={() => actions.move(layer.id, 1)}>
          <ArrowUp size={16} aria-hidden="true" />
        </Button>
        <Button variant="icon" size="sm" title="Send backward" aria-label="Send backward" onClick={() => actions.move(layer.id, -1)}>
          <ArrowDown size={16} aria-hidden="true" />
        </Button>
        <Button variant="icon" size="sm" title="Duplicate" aria-label="Duplicate layer" onClick={() => actions.duplicate(layer.id)}>
          <Copy size={16} aria-hidden="true" />
        </Button>
        <Button variant="icon" size="sm" title="Delete" aria-label="Delete layer" onClick={() => actions.remove(layer.id)}>
          <Trash2 size={16} aria-hidden="true" />
        </Button>
      </div>
    </section>
  )
}

export function MockupPanel({ mode, surface, layers, selectedId, product, onProduct, actions }) {
  const fileRef = useRef(null)
  const selected = layers.find((layer) => layer.id === selectedId)
  return (
    <aside className="mockup-panel" aria-label="Mockup settings">
      {mode === '3d' && product && <ProductSection product={product} onProduct={onProduct} />}

      <section className="mockup-panel-section" aria-label="Add to the design">
        <h3>Design</h3>
        <div className="mockup-add">
          <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={16} aria-hidden="true" />Add logo
          </Button>
          <Button variant="secondary" size="sm" onClick={actions.addText}>
            <Type size={16} aria-hidden="true" />Add text
          </Button>
          <input ref={fileRef} type="file" hidden accept={LOGO_TYPES.join(',')} aria-label="Logo file"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) actions.addLogo(file)
            }} />
        </div>
        <p className="muted mockup-hint">PNG, JPG, WebP or SVG up to 10 MB. A transparent PNG gives the cleanest print.</p>
        <LayerList layers={layers} selectedId={selectedId} actions={actions} />
      </section>

      {selected && <SelectedLayer layer={selected} mode={mode} surface={surface} actions={actions} />}
    </aside>
  )
}
