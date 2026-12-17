import { Link } from 'react-router-dom'
import { dateLabel } from '../../utils/format'
import { Status } from '../workspace/Elements'
import { CustomProductThumbnail } from './CustomProductThumbnail'
import { optionSummary } from './productSummary'

const muted = (text) => <span className="muted">{text}</span>

// The product list columns. The loading skeleton reads the labels, so both show the same columns.
export const productColumns = [
  {
    key: 'product',
    label: 'Product',
    className: 'product-col-name',
    render: (product) => (
      <div className="product-cell">
        <CustomProductThumbnail product={product} />
        <div>
          <Link className="product-cell-link" to={`/app/products/${product.id}`}>{product.name}</Link>
          <span className="product-cell-sub">{product.productCode}</span>
        </div>
      </div>
    ),
  },
  {
    key: 'supplier',
    label: 'Supplier',
    className: 'product-col-supplier',
    render: (product) => (
      <div>
        {product.supplier?.name || muted('Supplier unavailable')}
        {product.supplierItemCode && <span className="product-cell-sub">{product.supplierItemCode}</span>}
      </div>
    ),
  },
  {
    key: 'options',
    label: 'Colors & sizes',
    className: 'product-col-options',
    render: (product) => optionSummary(product.configuration) || muted('Not set up'),
  },
  {
    key: 'category',
    label: 'Category',
    className: 'product-col-category',
    render: (product) => product.category?.label || muted('—'),
  },
  {
    key: 'status',
    label: 'Status',
    className: 'product-col-status',
    render: (product) => <Status value={product.status} />,
  },
  {
    key: 'added',
    label: 'Added',
    className: 'product-col-added',
    render: (product) => muted(dateLabel(product.createdAt)),
  },
]
