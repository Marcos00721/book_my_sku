import { useWorkspace } from '../../hooks/WorkspaceContext'
import { NewProductDialog } from '../projects/products/NewProductDialog'
import { CustomProductForm } from './CustomProductForm'

/**
 * "New product" outside a project. Only the owner may set prices and make a product ready,
 * so the owner fills one form and the product can go on quotes straight away. Everyone else
 * saves a draft for the owner to finish.
 *   name      a first name, e.g. what was searched for
 *   saved({ id, ready })
 */
export function ProductCreateDialog({ productsBase, name = '', close, saved }) {
  const workspace = useWorkspace()
  const canFinish = workspace.owner && workspace.canViewCosts &&
    workspace.canWrite('products.add') && workspace.canWrite('products.edit')

  if (canFinish) {
    return (
      <NewProductDialog
        name={name}
        withPhoto
        submitLabel="Create product"
        description="Fill this in once and the product is ready to use in quotes."
        close={close}
        saved={(product) => saved({ ...product, ready: true })}
      />
    )
  }
  return <CustomProductForm productsBase={productsBase} initialName={name} close={close} saved={saved} />
}
