import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { customProductPaths } from '../../../services/customProductApi'
import { ProductPricing } from '../../productPricing/ProductPricing'
import { Dialog } from '../../workspace/Elements'

/** The product's own price table, opened from a project. Closes once the new price can be used. */
export function PriceDialog({ product, close, saved }) {
  const workspace = useWorkspace()
  return <Dialog title={`Price of ${product.name}`} description="This changes the price in your product list, for new quotes everywhere." size="xl" close={close}>
    <ProductPricing path={customProductPaths.detail(workspace.base, product.id)} product={product}
      onSaved={result => { if (result.outcome === 'current' && result.current) saved() }} />
  </Dialog>
}
