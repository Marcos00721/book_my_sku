import { lazy, Suspense, useState } from 'react'
import { Loader } from '../common/Loader'
import { MockupStartDialog } from './MockupStartDialog'
import { useProductImages } from './useProductImages'

// Konva and the editor load only when someone opens a mockup.
const MockupEditor = lazy(() => import('./MockupEditor'))

function editable(record) {
  return {
    id: record.id,
    name: record.name,
    mode: record.mode,
    surface: record.surface,
    base: record.base,
    product: record.product,
    layers: record.layers,
    link: record.link,
    createdAt: record.createdAt,
  }
}

/**
 * Opens an existing mockup in the editor, or asks what to start from first.
 * request: { record?, name, presetId?, link? }
 */
export function MockupFlow({ request, productPath, canAddToProduct = false, onSave, close }) {
  const [initial, setInitial] = useState(() => (request.record ? editable(request.record) : null))
  const images = useProductImages(!initial && productPath ? productPath : null)

  if (!initial) {
    return (
      <MockupStartDialog
        images={productPath ? images : null}
        close={close}
        start={(picked) => setInitial({ name: request.name, layers: [], link: request.link || null, ...picked })}
      />
    )
  }
  return (
    <Suspense fallback={<Loader label="Opening the mockup editor…" variant="inline" />}>
      <MockupEditor
        initial={initial}
        presetId={request.presetId}
        canAddToProduct={canAddToProduct}
        onSave={onSave}
        close={close}
      />
    </Suspense>
  )
}
