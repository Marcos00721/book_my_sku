import { useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import {
  ColorSizeSummary,
  ColorSizeVariants,
} from '../../components/customProducts/ColorSizeVariants'

export function ProductConfiguration({ path, product, changed }) {
  const workspace = useWorkspace()
  const [flash, setFlash] = useState('')
  const editable =
    workspace.canWrite('products.edit') && product.status !== 'archived'
  return (
    <div className="product-variants">
      {flash && (
        <p className="notice" role="status">
          {flash}
        </p>
      )}
      {editable ? (
        <ColorSizeVariants
          // A saved product has a new revision, which starts a fresh editor.
          key={`${product.id}:${product.revision}`}
          path={path}
          product={product}
          draft={product.status === 'draft'}
          saved={() => {
            setFlash('Variants saved.')
            changed()
          }}
        />
      ) : (
        <ColorSizeSummary configuration={product.configuration} />
      )}
    </div>
  )
}
