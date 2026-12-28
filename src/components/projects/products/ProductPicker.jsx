import { useEffect, useRef, useState } from 'react'
import { Check, PackagePlus, Search } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useDebouncedValue } from '../../../hooks/useDebouncedValue'
import { addLineRequest, linesRouteMissing, pickableProductsPath, productPath, projectLinesPath, saveLinesRequest, savesLinesTogether } from '../../../api/projects'
import { sageCapabilities } from '../../../services/sage'
import { mutate, readData } from '../../../services/workspace'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { NewProductDialog } from './NewProductDialog'
import { ProductPhoto } from './ProductPhoto'
import { SageFinder } from './SageFinder'
import { friendlyError } from './quoteSaving'

/**
 * Pick one or many products and add them all at once. Quantities come after, on the
 * product cards. A product that isn't in the list can be created or found in SAGE from here.
 *   inProject  the product ids already in the project
 */
export function ProductPicker({ reference, setRevision, inProject, close, added }) {
  const workspace = useWorkspace()
  const [search, setSearch] = useState('')
  const query = useDebouncedValue(search.trim(), 300)
  const [list, setList] = useState({ query: null, items: [], next: null, error: null })
  const [loadingMore, setLoadingMore] = useState(false)
  const [picked, setPicked] = useState([]) // products, in the order they were picked
  const [progress, setProgress] = useState(null) // { done, total } while adding
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const revision = useRef(setRevision)
  const [finding, setFinding] = useState('') // '' | 'new' | 'sage'
  const [addedNow, setAddedNow] = useState([]) // products added to the project from this window
  const loading = list.query !== query && !list.error

  useEffect(() => {
    const controller = new AbortController()
    readData(pickableProductsPath(workspace.base, { search: query }), { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setList({ query, items: data.items || [], next: data.next || null, error: null }) })
      .catch(failure => { if (!controller.signal.aborted) setList({ query, items: [], next: null, error: failure }) })
    return () => controller.abort()
  }, [workspace.base, query, attempt])

  async function showMore() {
    setLoadingMore(true)
    try {
      const data = await readData(pickableProductsPath(workspace.base, { search: query, after: list.next }))
      setList(current => current.query === query ? { ...current, items: [...current.items, ...(data.items || [])], next: data.next || null } : current)
    } catch (failure) {
      setError(failure)
    } finally {
      setLoadingMore(false)
    }
  }

  function toggle(product) {
    setError(null)
    setPicked(current => current.some(item => item.id === product.id)
      ? current.filter(item => item.id !== product.id) : [...current, product])
  }

  function finish() {
    if (addedNow.length) added(addedNow.length)
    else close()
  }

  async function addToProject(item) {
    const product = await readData(productPath(workspace.base, item.id))
    const send = () => mutate(...addLineRequest(workspace.base, reference, {
      expectedSetRevision: revision.current,
      productId: item.id,
      expectedProductRevision: product.revision,
      expectedSupplierRevision: product.supplier?.revision ?? 0,
      selections: [],
    }))
    let receipt
    try {
      receipt = await send()
    } catch (failure) {
      if (failure.code !== 'LINE_SET_CHANGED') throw failure
      // Someone else changed the list of products. Adding one more is still fine.
      revision.current = (await readData(projectLinesPath(workspace.base, reference))).setRevision
      receipt = await send()
    }
    revision.current = receipt.setRevision
  }

  // All picked products in one request: every one is added, or none is.
  // Says false when this server can only add them one at a time.
  async function addTogether() {
    if (picked.length < 2 || !savesLinesTogether(workspace.base)) return false
    setProgress({ done: 0, total: picked.length, together: true })
    try {
      const products = await Promise.all(picked.map(item => readData(productPath(workspace.base, item.id))))
      const rows = products.map((product, index) => ({
        action: 'add', productId: picked[index].id, expectedProductRevision: product.revision,
        expectedSupplierRevision: product.supplier?.revision ?? 0, selections: [],
      }))
      const send = () => mutate(...saveLinesRequest(workspace.base, reference, revision.current, rows))
      let receipt
      try {
        receipt = await send()
      } catch (failure) {
        if (failure.code !== 'LINE_SET_CHANGED') throw failure
        // Someone else changed the list of products. Adding more is still fine.
        revision.current = (await readData(projectLinesPath(workspace.base, reference))).setRevision
        receipt = await send()
      }
      revision.current = receipt.setRevision
      added(addedNow.length + picked.length)
    } catch (failure) {
      if (linesRouteMissing(workspace.base, failure)) return false
      setProgress(null)
      setError(new Error(notAddedMessage(failure, picked)))
    }
    return true
  }

  // An older server adds one product at a time. When one fails, the ones before it stay added
  // and the rest stay picked, so pressing the button again continues where it stopped.
  async function add() {
    setError(null)
    if (await addTogether()) return
    const total = picked.length
    for (const [index, item] of picked.entries()) {
      setProgress({ done: index, total })
      try {
        await addToProject(item)
        setAddedNow(current => [...current, item])
        setPicked(current => current.filter(row => row.id !== item.id))
      } catch (failure) {
        setProgress(null)
        setError(new Error(`${item.name} wasn’t added. ${friendlyError(failure).message}`))
        return
      }
    }
    added(addedNow.length + total)
  }

  // A product made in "New product" or found in SAGE goes straight into the project.
  async function addNew(product) {
    setFinding('')
    setError(null)
    setProgress({ done: 0, total: 1 })
    try {
      await addToProject(product)
      setAddedNow(current => [...current, product])
    } catch (failure) {
      setError(new Error(`${product.name} is in your product list, but it wasn’t added to the project. ${friendlyError(failure).message}`))
    }
    setProgress(null)
    setAttempt(value => value + 1) // show it in the list
  }

  const busy = Boolean(progress)
  // Only the owner can see costs and make a new product ready to sell.
  const canCreate = workspace.owner && workspace.canWrite('products.add') && workspace.canWrite('products.edit') && workspace.canViewCosts
  const canUseSage = canCreate && sageCapabilities(workspace).import
  return <Dialog title="Add products" description="Choose every product your client wants. You’ll enter how many next." size="xl" className="product-picker"
    close={finish} locked={busy}>
    <Field label="Search your products" icon={<Search />} value={search} maxLength={80} autoFocus disabled={busy} placeholder="Type a name, e.g. t-shirt"
      onChange={event => setSearch(event.target.value)} />
    <ErrorNotice error={list.error} retry={() => setAttempt(value => value + 1)} />

    <div className="product-picker-results" aria-busy={loading}>
      {loading && !list.items.length ? <ListSkeleton variant="list" label="Loading products…" />
        : list.items.length ? <ul className="product-picker-grid" aria-label="Products">
          {list.items.map(product => {
            const isPicked = picked.some(item => item.id === product.id)
            return <li key={product.id}>
              <button type="button" className={isPicked ? 'product-pick is-picked' : 'product-pick'} aria-pressed={isPicked} disabled={busy} onClick={() => toggle(product)}>
                <span className="product-pick-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
                <ProductPhoto id={product.id} name={product.name} revision={product.revision} thumbnail={product.thumbnail} className="is-large" />
                <strong>{product.name}</strong>
                <small>{[product.productCode, (inProject.includes(product.id) || addedNow.some(item => item.id === product.id)) && 'Already in this project'].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          })}
        </ul>
          : !list.error && <p className="product-picker-empty">{query ? `No product called “${query}”.` : 'You have no products yet. Make your first one below.'}</p>}
      {list.next && !loading && <Action variant="secondary" className="product-picker-more" disabled={loadingMore || busy} onClick={showMore}>
        {loadingMore ? 'Loading…' : 'Show more products'}
      </Action>}
    </div>
    <div className="product-picker-missing">
      <strong>Can’t find it?</strong>
      {canCreate ? <>
        <Action variant="secondary" disabled={busy} onClick={() => setFinding('new')}><PackagePlus size={16} aria-hidden="true" />New product</Action>
        {canUseSage && <Action variant="secondary" disabled={busy} onClick={() => setFinding('sage')}><Search size={16} aria-hidden="true" />Search SAGE</Action>}
      </> : <span className="muted">Ask your workspace owner to add it to your product list.</span>}
    </div>

    {error && <p className="field-error product-picker-error" role="alert">{error.message}</p>}
    <div className="dialog-footer">
      <span className="product-picker-count" role="status">
        {progress ? (progress.together ? `Adding ${progress.total} products…` : `Adding ${progress.done + 1} of ${progress.total}…`)
          : [addedNow.length && `Added: ${addedNow.map(item => item.name).join(', ')}`, picked.length && `${picked.length} selected`].filter(Boolean).join(' · ')}
      </span>
      <Action variant="secondary" onClick={finish} disabled={busy}>{addedNow.length ? 'Done' : 'Cancel'}</Action>
      <Action onClick={add} disabled={busy || !picked.length}>
        {busy ? 'Adding…' : picked.length > 1 ? `Add ${picked.length} products` : 'Add product'}
      </Action>
    </div>

    {finding === 'new' && <NewProductDialog name={list.items.length ? '' : search.trim()} projectReference={reference} close={() => setFinding('')} saved={addNew} />}
    {finding === 'sage' && <SageFinder keywords={search.trim()} projectReference={reference} close={() => setFinding('')} saved={addNew} />}
  </Dialog>
}

// Nothing was added: name the products that stopped it, so the user can untick them.
function notAddedMessage(failure, picked) {
  if (failure.code !== 'PROJECT_LINES_NOT_SAVED' || !failure.fields?.length) return `Nothing was added. ${friendlyError(failure).message}`
  const reasons = failure.fields.map(field => {
    const name = picked.find(item => item.id === field.productId)?.name || picked[Number(/^lines\.(\d+)/.exec(field.field || '')?.[1])]?.name
    return name ? `${name}: ${field.message}` : field.message
  })
  return `Nothing was added. ${[...new Set(reasons)].join(' ')} Untick it and add the others.`
}
