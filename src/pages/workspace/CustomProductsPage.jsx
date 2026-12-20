import { useDeferredValue, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { DownloadCloud, Package, Plus } from 'lucide-react'
import { ButtonLink } from '../../components/common/ButtonLink'
import { CustomProductTable } from '../../components/customProducts/CustomProductTable'
import { productColumns } from '../../components/customProducts/productColumns'
import { ProductCreateDialog } from '../../components/customProducts/ProductCreateDialog'
import { ProductListFilters } from '../../components/customProducts/ProductListFilters'
import {
  categoryOptions,
  filterProducts,
  filtersFromParams,
  paramsWith,
  supplierOptions,
} from '../../components/customProducts/productFilters'
import {
  Action,
  Empty,
  ErrorNotice,
  ListSkeleton,
  OffsetPager,
  PageHeader,
  PermissionDenied,
} from '../../components/workspace/Elements'
import { useCustomProducts } from '../../hooks/useCustomProducts'
import { useWorkspace } from '../../hooks/WorkspaceContext'

const PAGE_SIZE = 25

export function CustomProductsPage() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const canView = workspace.can('products.view')
  const { products, loading, loaded, error, refetch, saveProduct } = useCustomProducts({ autoFetch: canView })
  // Filters live in the page address, so coming back from a product keeps them.
  const [params, setParams] = useSearchParams()
  const filters = filtersFromParams(params)
  const { status, supplier, category } = filters
  // Typing stays smooth on long lists: the table follows a moment later.
  const search = useDeferredValue(filters.search)
  const [creating, setCreating] = useState(null)

  const { items, counts } = useMemo(
    () => filterProducts(products, { ...filtersFromParams(params), search }),
    [products, params, search],
  )
  const suppliers = useMemo(() => supplierOptions(products), [products])
  const categories = useMemo(() => categoryOptions(products), [products])

  if (!canView) return <PermissionDenied />

  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  const page = Math.min(filters.page, pageCount - 1)
  const pageItems = items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const typed = filters.search.trim()
  const narrowed = Boolean(typed || supplier || category || status !== 'all')
  const canCreate = workspace.canWrite('products.add')

  const change = (update) => setParams(paramsWith(params, update), { replace: true })
  const reset = () => change({ search: '', supplier: '', category: '' })
  const create = (name = '') => setCreating({ name })

  const newProduct = canCreate && (
    <Action onClick={() => create()}>
      <Plus size={17} aria-hidden="true" />New product
    </Action>
  )

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything you sell, with its supplier, colors, sizes and prices."
        actions={<div className="actions">
          {workspace.can('sage.view') && (
            <ButtonLink variant="secondary" to="/app/products/sage">
              <DownloadCloud size={17} aria-hidden="true" />Add from SAGE
            </ButtonLink>
          )}
          {newProduct}
        </div>}
      />
      <section className="panel product-list" aria-label="Product list">
        <ProductListFilters
          filters={filters}
          change={change}
          reset={reset}
          suppliers={suppliers}
          categories={categories}
          counts={counts}
          refreshing={loading}
          refresh={() => refetch()}
        />
        <div className="product-results">
          <ErrorNotice error={error ? { message: error } : null} retry={() => refetch()} />
          {loading || (!loaded && !error) ? (
            <ListSkeleton label="Loading products…" columns={productColumns.map((column) => column.label)} thumbnail />
          ) : pageItems.length ? (
            <>
              <CustomProductTable products={pageItems} />
              <OffsetPager
                total={items.length}
                page={page}
                pageCount={pageCount}
                onPageChange={(next) => change({ page: next })}
                label="product"
                matchingLabel={narrowed ? ' match' : ''}
              />
            </>
          ) : !error && (
            narrowed ? (
              <Empty
                title="No products match"
                icon={<Package size={26} aria-hidden="true" />}
                action={<div className="actions">
                  <Action variant="secondary" onClick={() => change({ search: '', supplier: '', category: '', status: 'all' })}>Clear filters</Action>
                  {canCreate && typed && (
                    <Action onClick={() => create(typed)}>
                      <Plus size={17} aria-hidden="true" />Create “{typed}”
                    </Action>
                  )}
                </div>}
              >
                Try another name or code, or clear the filters.
              </Empty>
            ) : (
              <Empty title="No products yet" icon={<Package size={26} aria-hidden="true" />} action={newProduct}>
                Add what you sell once, then use it in any quote.
              </Empty>
            )
          )}
        </div>
      </section>
      {creating && workspace.base && (
        <ProductCreateDialog
          productsBase={workspace.base}
          name={creating.name}
          close={() => setCreating(null)}
          saved={(product) => {
            setCreating(null)
            // A draft comes back whole; a ready product is read again on its own page.
            if (!product.ready) saveProduct(product)
            navigate(`/app/products/${product.id}`, {
              // A saved draft with nothing missing is already active.
              state: { flash: product.ready || product.status === 'active' ? 'Product created. It’s ready to use in quotes.' : 'Product draft saved.' },
            })
          }}
        />
      )}
    </>
  )
}
