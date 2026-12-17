import { useEffect, useState } from 'react'
import { ArrowLeft, Info, Plus, Sparkles } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { Action, Empty, ErrorNotice, Loading } from '../../components/workspace/Elements'
import { askConfirm } from '../../components/common/confirm'
import { MockupFlow } from '../../components/mockups/MockupFlow'
import { MockupGallery } from '../../components/mockups/MockupGallery'
import { useMockups } from '../../components/mockups/useMockups'
import { listMockups, mockupScope } from '../../services/mockupStore'
import { uploadProductImage } from '../../services/productImageUpload'

/** The small "Mockups" button on the Images tab, with how many are saved in this browser. */
export function MockupsButton({ product, onClick }) {
  const workspace = useWorkspace()
  const scope = mockupScope(workspace.base, 'product', product.id)
  const [saved, setSaved] = useState({ scope: null, count: 0 })
  useEffect(() => {
    let live = true
    listMockups(scope).then((items) => live && setSaved({ scope, count: items.length })).catch(() => {})
    return () => { live = false }
  }, [scope])
  const count = saved.scope === scope ? saved.count : 0
  return (
    <Action variant="secondary" className="mockups-button" onClick={onClick}>
      <Sparkles size={16} aria-hidden="true" />Mockups
      {count > 0 && <span className="mockups-button-count">{count}</span>}
    </Action>
  )
}

/**
 * Logo mockups on product photos or 3D products. They open from the Images tab,
 * in place of the photos; `back` returns to the photos.
 */
export function ProductMockups({ path, product, back }) {
  const workspace = useWorkspace()
  const mockups = useMockups(mockupScope(workspace.base, 'product', product.id))
  const [request, setRequest] = useState(null)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState('')
  const canAddToProduct = workspace.canWrite('products.edit') && product.status !== 'archived'

  function startNew() {
    setFlash('')
    setRequest({ name: `${product.name} mockup`, presetId: 'center' })
  }

  async function addToImages(record) {
    setBusyId(record.id)
    setError(null)
    setFlash('')
    try {
      await uploadProductImage(path, record.preview)
      setFlash(`“${record.name}” was added to the product images. It appears under Images once processing finishes.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusyId('')
    }
  }

  async function save(record, { addToProduct }) {
    await mockups.save({ ...record, scope: mockupScope(workspace.base, 'product', product.id) })
    setRequest(null)
    if (addToProduct) await addToImages(record)
    else setFlash(`“${record.name}” saved.`)
  }

  async function remove(record) {
    const ok = await askConfirm({
      title: 'Delete mockup?',
      message: `Delete “${record.name}”? Copies already added to the product images stay in the image library.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await mockups.remove(record.id)
      setFlash('Mockup deleted.')
    } catch (failure) {
      setError(failure)
    }
  }

  // With nothing saved yet, the empty message holds the only "New mockup" button.
  const empty = !mockups.loading && !mockups.items.length
  const newMockup = (
    <Action onClick={startNew}>
      <Plus size={16} aria-hidden="true" />New mockup
    </Action>
  )

  return (
    <div className="product-mockups">
      <Action variant="text-button" className="product-mockups-back" onClick={back}>
        <ArrowLeft size={16} aria-hidden="true" />Back to images
      </Action>
      <div className="section-heading">
        <h2>Mockups</h2>
        {!empty && newMockup}
      </div>
      <p className="product-media-lead">
        Put a logo on a product photo, or on a 3D mug, tumbler or bottle, to show a customer how it will look.
      </p>
      <p className="mockup-local-note">
        <Info size={16} aria-hidden="true" />
        <span>Mockups are saved in this browser for now. To share one, add it to the product images or download it.</span>
      </p>

      <ErrorNotice error={mockups.error || error} />
      {flash && <p className="notice" role="status">{flash}</p>}

      {mockups.loading ? (
        <Loading label="Loading mockups…" variant="inline" />
      ) : mockups.items.length ? (
        <MockupGallery
          items={mockups.items}
          busyId={busyId}
          canEdit
          onEdit={(record) => setRequest({ record })}
          onDelete={remove}
          onAddToProduct={canAddToProduct ? addToImages : undefined}
        />
      ) : (
        <Empty
          title="No mockups yet"
          icon={<Sparkles size={22} aria-hidden="true" />}
          action={newMockup}
        >
          Start from a product photo or a 3D product, then add a logo or text.
        </Empty>
      )}

      {request && (
        <MockupFlow
          request={request}
          productPath={path}
          canAddToProduct={canAddToProduct}
          onSave={save}
          close={() => setRequest(null)}
        />
      )}
    </div>
  )
}
