import { EntityDataTable } from '../workspace/Elements'
import { productColumns } from './productColumns'

export function CustomProductTable({ products }) {
  return <EntityDataTable columns={productColumns} rows={products} rowKey={(product) => product.id} />
}
