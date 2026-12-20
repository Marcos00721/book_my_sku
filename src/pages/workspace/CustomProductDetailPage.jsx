import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, History, Info } from 'lucide-react'
import { CustomProductCopy } from '../../components/customProducts/CustomProductCopy'
import { CustomProductForm } from '../../components/customProducts/CustomProductForm'
import { ProductOverview } from '../../components/customProducts/ProductOverview'
import { useFromSage } from '../../components/customProducts/useFromSage'
import { SuccessNotice } from '../../components/projects/SuccessNotice'
import { TextLink } from '../../components/common/TextLink'
import { askConfirm } from '../../components/common/confirm'
import {
  Action,
  Dialog,
  ErrorNotice,
  Loading,
  PermissionDenied,
  Status,
  StickyPageChrome,
} from '../../components/workspace/Elements'
import {
  ActivityHistory,
  MutationRetry,
} from '../../components/workspace/RecordTools'
import { useCustomProducts } from '../../hooks/useCustomProducts'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { customProductPaths } from '../../services/customProductApi'
import { queryPath } from '../../services/workspace'
import { ProductConfiguration } from './ProductConfiguration'
import { ProductMedia } from './ProductMedia'
import { MockupsButton, ProductMockups } from './ProductMockups'
import { ProductPricing } from '../../components/productPricing/ProductPricing'
import { SageProductTab } from '../../components/sage/SageProductTab'
import '../../styles/projects.css'

export function CustomProductDetailPage() {
  const workspace = useWorkspace()
  const { productId } = useParams()
  if (!workspace.can('products.view')) return <PermissionDenied />
  return <ProductRecord key={productId} id={productId} />
}

/** The product's saved changes, with supplier and category names in place of their ids. */
function ProductHistory({ base, product }) {
  const categories = useResource(queryPath(customProductPaths.categoryOptions(base), { limit: 50 }))
  const nameFor = (field, value) => {
    if (field === 'supplierId') return value === product.supplierId ? product.supplier?.name : null
    if (value === product.categoryId && product.category?.label) return product.category.label
    const match = categories.data?.items?.find((item) => (item.id || item._id) === value)
    return match?.label || match?.name || null
  }
  return <ActivityHistory title="Changes" path={customProductPaths.activity(base, product.id)} nameFor={nameFor} />
}

function ProductRecord({ id }) {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const productsBase = workspace.base
  const path = customProductPaths.detail(productsBase, id)
  const resource = useResource(path)
  const { saveProduct } = useCustomProducts({ autoFetch: false })
  const [flash, setFlash] = useState(location.state?.flash || '')
  const clearFlash = useCallback(() => setFlash(''), [])
  const [chosenTab, setTab] = useState(searchParams.get('tab') === 'sage' && workspace.can('sage.view') ? 'sage' : 'details')
  // The SAGE tab is only for products imported from SAGE. While that is being
  // checked, a link straight to the SAGE tab (as after an import) keeps it open.
  const fromSage = useFromSage(productsBase, id, workspace.can('sage.view'))
  const showSageTab = fromSage === true || (fromSage === null && chosenTab === 'sage')
  const tab = chosenTab === 'sage' && !showSageTab ? 'details' : chosenTab
  const [sageBusy, setSageBusy] = useState(false)
  // The Images tab shows the photos, or the mockups in their place.
  const [showingMockups, setShowingMockups] = useState(false)
  function changeTab(value) {
    if (sageBusy) return
    setTab(value)
    setShowingMockups(false)
    const next = new URLSearchParams(searchParams)
    if (value === 'sage') next.set('tab', 'sage'); else next.delete('tab')
    setSearchParams(next, { replace: true })
  }
  const [editing, setEditing] = useState(false)
  const [copying, setCopying] = useState(false)
  const [showingHistory, setShowingHistory] = useState(false)
  const mutation = useMutation()

  useEffect(() => {
    if (!location.state?.flash) return
    navigate(location.pathname, { replace: true, state: {} })
  }, [location.pathname, location.state, navigate])

  useEffect(() => {
    if (resource.data?.id) saveProduct(resource.data)
  }, [resource.data, saveProduct])

  // A draft turns active by itself when a save leaves nothing missing, so say so when it happens.
  const status = resource.data?.status
  const lastStatus = useRef(status)
  useEffect(() => {
    if (!status) return
    if (lastStatus.current === 'draft' && status === 'active')
      setFlash('The product is now active. It can be added to quotes.')
    lastStatus.current = status
  }, [status])

  if (resource.loading) return <Loading variant="detail" label="Loading product…" backTo="/app/products" backLabel="Back to products" />
  if (resource.error)
    return <ErrorNotice error={resource.error} retry={resource.reload} />

  const product = resource.data
  const isArchived = product.status === 'archived'
  const activationBlockers = product.readiness?.activationBlockers || []
  const writable = workspace.writesAllowed && !sageBusy
  const canEdit = writable && !isArchived && workspace.can('products.edit')
  const canCopy = writable && workspace.can('products.add')
  const openCopy = canCopy ? () => setCopying(true) : null

  async function activate() {
    const ok = await askConfirm({
      title: 'Activate product?',
      message: `${product.name} can then be added to quotes. Activating doesn’t order anything.`,
      confirmLabel: 'Activate',
      cancelLabel: 'Cancel',
    })
    if (ok && await mutation.run('post', `${path}/activate`, { expectedRevision: product.revision })) resource.reload()
  }

  async function lifecycle() {
    const action = isArchived ? 'restore' : 'archive'
    const ok = await askConfirm({
      title: isArchived ? 'Restore product?' : 'Archive product?',
      message: `${isArchived ? 'Restore' : 'Archive'} ${product.name}? History and identifiers are retained.`,
      confirmLabel: isArchived ? 'Restore' : 'Archive',
      cancelLabel: 'Cancel',
      tone: isArchived ? 'primary' : 'danger',
    })
    if (!ok) return
    const result = await mutation.run(
      'post',
      customProductPaths[action](productsBase, product.id),
      { expectedRevision: product.revision },
    )
    if (result?.data) {
      saveProduct(result.data)
      resource.reload()
      // A restored product with nothing missing comes back active.
      setFlash(!isArchived ? 'Product archived.'
        : result.data.status === 'active' ? 'Product restored. It’s active again.' : 'Product restored as draft.')
    }
  }

  // Mockups open from the Images tab and the history from the header, so there are fewer tabs.
  const tabItems = [
    { value: 'details', label: 'Details' },
    { value: 'configuration', label: 'Variants' },
    { value: 'images', label: 'Images' },
    ...(showSageTab ? [{ value: 'sage', label: 'SAGE' }] : []),
    { value: 'pricing', label: 'Pricing' },
  ]

  return (
    <>
      <StickyPageChrome
        className="product-page"
        before={
          <TextLink to="/app/products" className="back-link">
            <ArrowLeft size={16} />
            Back to products
          </TextLink>
        }
        title={product.name}
        description={
          <span className="product-page-code">
            {product.productCode}
            <Status value={product.status} />
          </span>
        }
        // Quiet actions first, the one main action last.
        actions={
          <div className="actions product-page-actions">
            <Action variant="text-button" onClick={() => setShowingHistory(true)}>
              <History size={16} aria-hidden="true" />History
            </Action>
            {openCopy && (
              <Action variant="text-button" onClick={openCopy}>Copy product</Action>
            )}
            {writable && workspace.can(isArchived ? 'products.edit' : 'products.delete') && (
              <Action
                variant="text-button"
                disabled={mutation.pending || mutation.uncertain || (isArchived && product.readiness?.restoreBlockers?.length > 0)}
                onClick={lifecycle}
              >
                {isArchived ? 'Restore product' : 'Archive product'}
              </Action>
            )}
            {canEdit && (
              <Action variant="secondary" onClick={() => setEditing(true)}>Edit</Action>
            )}
            {/* Saving a finished draft makes it active, so this is only for a ready draft not saved since. */}
            {writable && workspace.owner && workspace.can('products.edit') && product.status === 'draft' && activationBlockers.length === 0 && (
              <Action
                disabled={mutation.pending || mutation.uncertain}
                onClick={activate}
              >
                Activate product
              </Action>
            )}
          </div>
        }
        meta={
          <>
            {product.status === 'active' && (
              <p className="product-page-note">
                <Info size={14} aria-hidden="true" />
                Changes here don’t alter quotes, orders or invoices already sent.
              </p>
            )}
            <ErrorNotice error={mutation.error} retry={resource.reload} />
            <MutationRetry mutation={mutation} saved={resource.reload} />
          </>
        }
        tabs={{
          label: 'Product information',
          value: tab,
          onChange: changeTab,
          items: tabItems.map(item => ({ ...item, disabled: sageBusy && item.value !== tab })),
        }}
      >
        <section className="panel" role="tabpanel">
          {tab === 'sage' ? (
            <SageProductTab product={product} changed={(message) => { setFlash(message); resource.reload() }} showTab={changeTab} onBusyChange={setSageBusy} />
          ) : tab === 'configuration' ? (
            <ProductConfiguration path={path} product={product} changed={resource.reload} />
          ) : tab === 'images' ? (
            showingMockups ? (
              <ProductMockups path={path} product={product} back={() => setShowingMockups(false)} />
            ) : (
              <ProductMedia
                path={path}
                product={product}
                changed={resource.reload}
                actions={<MockupsButton product={product} onClick={() => setShowingMockups(true)} />}
              />
            )
          ) : tab === 'pricing' ? (
            <ProductPricing path={path} product={product} />
          ) : (
            <ProductOverview
              product={product}
              pricesPath={isArchived ? null : `${path}/pricing/tables`}
              edit={canEdit ? () => setEditing(true) : null}
              canActivate={workspace.owner}
              openTab={changeTab}
              showHistory={() => setShowingHistory(true)}
            />
          )}
        </section>
      </StickyPageChrome>
      {showingHistory && (
        <Dialog title="History" description={`Every saved change to ${product.name}.`} size="lg" close={() => setShowingHistory(false)}>
          <ProductHistory base={productsBase} product={product} />
        </Dialog>
      )}
      <div className="product-toast"><SuccessNotice message={flash} onClose={clearFlash} /></div>
      {editing ? (
        <CustomProductForm
          productsBase={productsBase}
          product={product}
          close={() => setEditing(false)}
          saved={(updated) => {
            saveProduct(updated)
            setEditing(false)
            resource.reload()
            setFlash('Product updated successfully.')
          }}
        />
      ) : null}
      {copying ? (
        <CustomProductCopy
          productsBase={productsBase}
          product={product}
          close={() => setCopying(false)}
          saved={(copy) => {
            saveProduct(copy)
            navigate(`/app/products/${copy.id}`, {
              state: { flash: 'Product copy created.' },
            })
          }}
        />
      ) : null}
    </>
  )
}
