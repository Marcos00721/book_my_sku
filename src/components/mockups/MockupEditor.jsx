import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Download, Redo2, Save, Undo2 } from 'lucide-react'
import { Dialog } from '../workspace/Elements'
import { Button } from '../common/Button'
import { Loader } from '../common/Loader'
import { TextField } from '../common/TextField'
import { askConfirm } from '../common/confirm'
import { MockupCanvas } from './MockupCanvas'
import { MockupPanel } from './MockupPanel'
import { useHistory } from './useHistory'
import {
  createLayer,
  DEFAULT_TEXT,
  fileProblem,
  LOGO_TYPES,
  placeByPreset,
  printArea,
  SHAPES,
} from './mockupModel'
import { downloadBlob, encodeCanvas, imageFromBlob, rasterize, renderText } from './mockupImages'
import '../../styles/mockups.css'

// three.js is large: load it only when a 3D mockup is opened.
const Mockup3DView = lazy(() => import('./Mockup3DView'))

const LOGO_EDGE = 1400

async function rasterFor(blob) {
  return rasterize(await imageFromBlob(blob), LOGO_EDGE, 1000)
}

function textName(text) {
  return text.value.trim().split('\n')[0].slice(0, 28) || 'Text'
}

/**
 * Full mockup editor. `initial` is a mockup record without its preview:
 * { id?, name, mode: 'photo' | '3d', surface, base, product, layers, link, createdAt? }.
 * `onSave(record, { addToProduct })` stores it; the caller closes the editor.
 */
export default function MockupEditor({ initial, presetId = 'center', canAddToProduct = false, onSave, close }) {
  const mode = initial.mode
  const history = useHistory(initial.layers)
  const { set: setLayers, undo, redo } = history
  const layers = history.present
  const [name, setName] = useState(initial.name)
  const [selectedId, setSelectedId] = useState(initial.layers.at(-1)?.id ?? null)
  const [product, setProduct] = useState(initial.product)
  const [surface, setSurface] = useState(initial.surface)
  const [baseImage, setBaseImage] = useState(null)
  const [rasters, setRasters] = useState({})
  const [design, setDesign] = useState(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState('')
  const [addToProduct, setAddToProduct] = useState(false)
  const canvasRef = useRef(null)
  const viewRef = useRef(null)
  const dirty = history.canUndo || product !== initial.product || name !== initial.name

  // Decode the photo and any saved logos once.
  useEffect(() => {
    let live = true
    if (initial.base) {
      imageFromBlob(initial.base.blob).then(
        (image) => live && setBaseImage(image),
        (error) => live && setProblem(error.message),
      )
    }
    const logos = initial.layers.filter((layer) => layer.kind === 'logo')
    Promise.all(logos.map(async (layer) => [layer.id, await rasterFor(layer.logo.blob)])).then(
      (entries) => live && setRasters((current) => ({ ...Object.fromEntries(entries), ...current })),
      (error) => live && setProblem(error.message),
    )
    return () => {
      live = false
    }
  }, [initial])

  const update = useCallback((id, patch, mergeKey) => {
    setLayers((current) => current.map((layer) => (
      layer.id === id ? { ...layer, ...(typeof patch === 'function' ? patch(layer) : patch) } : layer
    )), mergeKey)
  }, [setLayers])

  function add(layer, raster) {
    if (raster) setRasters((current) => ({ ...current, [layer.id]: raster }))
    setLayers((current) => [...current, layer])
    setSelectedId(layer.id)
  }

  const startPreset = mode === '3d' ? 'center' : presetId

  async function addLogo(file) {
    const issue = fileProblem(file, LOGO_TYPES)
    if (issue) return setProblem(issue)
    setProblem('')
    setBusy('logo')
    try {
      const raster = await rasterFor(file)
      add(createLayer({
        kind: 'logo',
        name: file.name.replace(/\.[^.]+$/, '') || 'Logo',
        logo: { blob: file, name: file.name },
        aspect: raster.width / raster.height,
        surface,
        presetId: startPreset,
      }), raster)
    } catch (error) {
      setProblem(error.message)
    } finally {
      setBusy('')
    }
  }

  function addText() {
    const canvas = renderText(DEFAULT_TEXT)
    add(createLayer({
      kind: 'text',
      name: textName(DEFAULT_TEXT),
      text: DEFAULT_TEXT,
      aspect: canvas.width / canvas.height,
      surface,
      presetId: startPreset,
    }))
  }

  function remove(id) {
    const index = layers.findIndex((layer) => layer.id === id)
    const rest = layers.filter((layer) => layer.id !== id)
    setLayers(rest)
    setSelectedId(rest[Math.min(index, rest.length - 1)]?.id ?? null)
  }

  const actions = {
    addLogo,
    addText,
    remove,
    update,
    select: setSelectedId,
    updateText(id, text, mergeKey) {
      const canvas = renderText(text)
      const aspect = canvas.width / canvas.height
      update(id, (layer) => ({ text, name: textName(text), width: layer.height * aspect }), mergeKey)
    },
    resize(id, fraction) {
      update(id, (layer) => {
        const width = Math.max(12, surface.width * fraction)
        return { width, height: width / (layer.width / layer.height) }
      }, `size-${id}`)
    },
    applyPreset(id, preset) {
      update(id, (layer) => placeByPreset(preset, surface, layer.width / layer.height))
    },
    center(id, axis) {
      update(id, axis === 'x' ? { x: surface.width / 2 } : { y: surface.height / 2 })
    },
    move(id, direction) {
      setLayers((current) => {
        const index = current.findIndex((layer) => layer.id === id)
        const target = index + direction
        if (index < 0 || target < 0 || target >= current.length) return current
        const next = [...current]
        ;[next[index], next[target]] = [next[target], next[index]]
        return next
      })
    },
    duplicate(id) {
      const layer = layers.find((item) => item.id === id)
      if (!layer) return
      const offset = surface.width * 0.03
      add({ ...layer, id: crypto.randomUUID(), name: `${layer.name} copy`, x: layer.x + offset, y: layer.y + offset }, rasters[id])
    },
  }

  // 3D: switching product keeps the design in the same place on the new print area.
  function changeProduct(next) {
    if (next.shape !== product.shape) {
      const area = printArea(next.shape)
      const sx = area.width / surface.width
      const sy = area.height / surface.height
      setLayers((current) => current.map((layer) => ({
        ...layer,
        x: layer.x * sx,
        y: layer.y * sy,
        width: layer.width * sy,
        height: layer.height * sy,
      })))
      setSurface(area)
    }
    setProduct(next)
  }

  function keyDown(event) {
    if (event.target.closest('input, textarea, select')) return
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
      return
    }
    if (!selectedId) return
    if (key === 'delete' || key === 'backspace') {
      event.preventDefault()
      remove(selectedId)
      return
    }
    const step = (event.shiftKey ? 0.02 : 0.002) * surface.width
    const moves = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }
    if (!moves[key]) return
    event.preventDefault()
    const [dx, dy] = moves[key]
    update(selectedId, (layer) => ({ x: layer.x + dx, y: layer.y + dy }), `nudge-${selectedId}`)
  }

  async function renderImage() {
    if (mode === '3d') {
      const shot = await viewRef.current?.snapshot()
      if (shot) return shot
    }
    return encodeCanvas(canvasRef.current.exportCanvas())
  }

  async function save() {
    if (!layers.length) return setProblem('Add a logo or text first.')
    setBusy('save')
    setProblem('')
    try {
      const preview = await renderImage()
      const now = new Date().toISOString()
      await onSave({
        id: initial.id || crypto.randomUUID(),
        name: name.trim() || 'Mockup',
        mode,
        surface,
        base: initial.base || null,
        product: mode === '3d' ? product : null,
        layers,
        link: initial.link || null,
        createdAt: initial.createdAt || now,
        updatedAt: now,
        preview,
      }, { addToProduct })
    } catch (error) {
      setProblem(error.message || 'The mockup could not be saved. Try again.')
      setBusy('')
    }
  }

  async function download() {
    setBusy('download')
    setProblem('')
    try {
      downloadBlob(await renderImage(), name.trim() || 'mockup')
    } catch (error) {
      setProblem(error.message || 'The image could not be created.')
    } finally {
      setBusy('')
    }
  }

  async function cancel() {
    if (dirty && !(await askConfirm({
      title: 'Discard this mockup?',
      message: 'Your changes to this mockup will be lost.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      tone: 'danger',
    }))) return
    close()
  }

  return (
    <Dialog
      title={initial.id ? 'Edit mockup' : 'New mockup'}
      description={mode === '3d'
        ? 'Arrange the design on the flat print area, then turn the product to check it.'
        : 'Drag the logo to move it, pull a corner to resize and use the round handle to rotate.'}
      size="xl"
      className="mockup-dialog"
      close={close}
      locked={busy === 'save'}
      hasUnsavedChanges={dirty}
    >
      <div className="mockup-editor" onKeyDown={keyDown}>
        <div className="mockup-workspace">
          <div className="mockup-toolbar">
            <TextField label="Mockup name" value={name} maxLength={80} className="mockup-name"
              onChange={(event) => setName(event.target.value)} />
            <div className="mockup-history" role="group" aria-label="Undo and redo">
              <Button variant="icon" size="sm" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={undo}>
                <Undo2 size={16} aria-hidden="true" />
              </Button>
              <Button variant="icon" size="sm" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!history.canRedo} onClick={redo}>
                <Redo2 size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>

          {mode === '3d' && (
            <Suspense fallback={<Loader label="Loading 3D preview…" variant="inline" />}>
              <Mockup3DView ref={viewRef} shape={product.shape} color={product.color} design={design} />
            </Suspense>
          )}
          {mode === '3d' && (
            <p className="muted mockup-caption">Print area: the dashed “Front” line is the side facing you.</p>
          )}

          <MockupCanvas
            ref={canvasRef}
            mode={mode}
            surface={surface}
            baseImage={baseImage}
            layers={layers}
            rasters={rasters}
            selectedId={selectedId}
            guides={mode === '3d' ? SHAPES[product.shape].guides : undefined}
            onSelect={setSelectedId}
            onChange={update}
            onDesignChange={mode === '3d' ? setDesign : undefined}
          />
          {busy === 'logo' && <p className="muted" role="status">Adding logo…</p>}
          {problem && <p className="field-error mockup-problem" role="alert">{problem}</p>}
        </div>

        <MockupPanel
          mode={mode}
          surface={surface}
          layers={layers}
          selectedId={selectedId}
          product={product}
          onProduct={changeProduct}
          actions={actions}
        />
      </div>

      <div className="dialog-footer mockup-footer">
        {canAddToProduct && (
          <label className="mockup-check mockup-footer-option">
            <input type="checkbox" checked={addToProduct} onChange={(event) => setAddToProduct(event.target.checked)} />
            <span>Also add to product images</span>
          </label>
        )}
        <Button variant="secondary" onClick={cancel} disabled={busy === 'save'}>Cancel</Button>
        <Button variant="secondary" onClick={download} disabled={Boolean(busy) || !layers.length}>
          <Download size={16} aria-hidden="true" />{busy === 'download' ? 'Preparing…' : 'Download image'}
        </Button>
        <Button onClick={save} disabled={Boolean(busy)}>
          <Save size={16} aria-hidden="true" />{busy === 'save' ? 'Saving…' : 'Save mockup'}
        </Button>
      </div>
    </Dialog>
  )
}
