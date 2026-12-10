import { useRef, useState } from 'react'
import { Coffee, CupSoda, Image as ImageIcon, Milk, Upload } from 'lucide-react'
import { Action, Dialog, ErrorNotice } from '../workspace/Elements'
import { Loader } from '../common/Loader'
import { blobFromUrl, imageFromBlob } from './mockupImages'
import { fileProblem, PHOTO_TYPES, PRODUCT_COLORS, printArea, SHAPES, surfaceForPhoto } from './mockupModel'
import '../../styles/mockups.css'

const SHAPE_ICONS = { mug: Coffee, tumbler: CupSoda, bottle: Milk }

function PhotoLibrary({ images, busyId, open }) {
  if (images.loading) return <Loader label="Loading product photos…" variant="inline" />
  if (images.error) return <ErrorNotice error={images.error} retry={images.reload} />
  const items = images.data?.items || []
  if (!items.length) return <p className="muted">This product has no ready photos yet. Upload one below.</p>
  return (
    <ul className="mockup-photo-grid">
      {items.map((item) => (
        <li key={item.id}>
          <button type="button" className="mockup-photo" disabled={Boolean(busyId)} aria-busy={busyId === item.id}
            aria-label={`Use ${item.name}`} onClick={() => open(item.id, async () => ({
              blob: await blobFromUrl(item.url),
              name: item.name,
              assetId: item.id,
            }))}>
            <img src={item.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
            <span>{busyId === item.id ? 'Opening…' : item.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * First step of a new mockup: a product photo (from the library or the computer)
 * or a 3D product. `images` is a useProductImages() result, or null without a product.
 */
export function MockupStartDialog({ images, close, start }) {
  const fileRef = useRef(null)
  const [busyId, setBusyId] = useState('')
  const [problem, setProblem] = useState('')

  async function open(id, load) {
    setBusyId(id)
    setProblem('')
    try {
      const { blob, name, assetId } = await load()
      const image = await imageFromBlob(blob)
      start({
        mode: 'photo',
        surface: surfaceForPhoto(image.naturalWidth, image.naturalHeight),
        base: { blob, name, ...(assetId ? { assetId } : {}) },
        product: null,
      })
    } catch (error) {
      setProblem(error.message)
      setBusyId('')
    }
  }

  return (
    <Dialog title="Start a mockup" description="Choose what to put your logo on." size="lg" className="mockup-start-dialog" close={close}>
      <div className="mockup-start">
        {images && (
          <section aria-labelledby="mockup-start-photos">
            <h3 id="mockup-start-photos">Product photos</h3>
            <PhotoLibrary images={images} busyId={busyId} open={open} />
          </section>
        )}

        <section aria-labelledby="mockup-start-upload">
          <h3 id="mockup-start-upload">{images ? 'Or use another photo' : 'Use a photo'}</h3>
          <Action variant="secondary" disabled={Boolean(busyId)} onClick={() => fileRef.current?.click()}>
            <Upload size={16} aria-hidden="true" />{busyId === 'upload' ? 'Opening…' : 'Upload a photo'}
          </Action>
          <input ref={fileRef} type="file" hidden accept={PHOTO_TYPES.join(',')} aria-label="Product photo file"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              const issue = fileProblem(file, PHOTO_TYPES)
              if (issue) return setProblem(issue)
              open('upload', async () => ({ blob: file, name: file.name }))
            }} />
          <p className="muted mockup-hint">JPG, PNG or WebP up to 10 MB. A plain, front-facing photo works best.</p>
        </section>

        <section aria-labelledby="mockup-start-3d">
          <h3 id="mockup-start-3d">3D products</h3>
          <ul className="mockup-shape-grid">
            {Object.entries(SHAPES).map(([id, shape]) => {
              const Icon = SHAPE_ICONS[id] || ImageIcon
              return (
                <li key={id}>
                  <button type="button" className="mockup-shape" disabled={Boolean(busyId)}
                    onClick={() => start({ mode: '3d', surface: printArea(id), base: null, product: { shape: id, color: PRODUCT_COLORS[0].value } })}>
                    <Icon size={28} aria-hidden="true" />
                    <span>3D {shape.label.toLowerCase()}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {problem && <p className="field-error" role="alert">{problem}</p>}
      </div>
    </Dialog>
  )
}
