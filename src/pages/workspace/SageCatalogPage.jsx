import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useSageAction } from '../../hooks/useSageAction'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { useSageExpiry } from '../../hooks/useSageExpiry'
import { useListView } from '../../hooks/useListView'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { sageCapabilities, sagePath, sageProductLink } from '../../services/sage'
import { customProductPaths } from '../../services/customProductApi'
import { Action, Dialog, Empty, ErrorNotice, Field, PageHeader, PermissionDenied } from '../../components/workspace/Elements'
import { Pagination } from '../../components/workspace/Pagination'
import { SageCandidate, SageFeedback, SageLocalOptions, SagePictureSelection, SageThumbnail } from '../../components/sage/SageShared'
import { SageOperation } from '../../components/sage/SageOperation'
import '../../styles/sage.css'

const searchFields = [
  ['keywords', 'Keywords'], ['itemNum', 'Item number'], ['itemName', 'Product name'],
  ['spc', 'SAGE product code'], ['categories', 'Category'], ['colors', 'Colors'],
  ['themes', 'Themes'], ['quickSearch', 'Quick search'], ['suppId', 'SAGE supplier ID'],
]

export function SageCatalogPage() {
  const workspace = useWorkspace()
  if (!sageCapabilities(workspace).view) return <PermissionDenied />
  return <SageCatalog key={workspace.base} />
}

function SageCatalog() {
  const workspace = useWorkspace()
  const capability = sageCapabilities(workspace)
  const search = useSageAction({ idempotent: false })
  const preview = useSageAction({ idempotent: false })
  const lists = useSageAction({ idempotent: false })
  const [choices, setChoices] = useState({})
  const [filters, setFilters] = useState({})
  const [exact, setExact] = useState(false)
  const [query, setQuery] = useState(null)
  const [results, setResults] = useState(null)
  const [history, setHistory] = useState([])
  const [selected, setSelected] = useState(null)
  const [view, setView] = useListView('sage-results-view', 'cards')
  const busy = search.pending || preview.pending || lists.pending
  async function find(body, pages) {
    setSelected(null)
    const data = await search.run(sagePath(workspace.base, '/search'), body)
    if (data) { setResults(data); setQuery(body); setHistory(pages) }
  }
  async function open(item) {
    const data = capability.import
      ? await preview.run(sagePath(workspace.base, '/preview'), { providerProductId: item.providerProductId })
      : await preview.run(sagePath(workspace.base, `/products/${item.providerProductId}`), undefined, 'get')
    if (data) setSelected({ ...(capability.import ? data : { candidate: data }), thumbnailUrl: item.thumbnailUrl })
  }
  return <div className="sage-stack"><PageHeader title="SAGE catalog" description="Search supplier products and review each import before adding it to your catalog."
    actions={<div className="actions"><Link className="app-link" to="/app/products">My products</Link>{workspace.owner && <Link className="app-link" to="/app/integrations/sage">SAGE connection</Link>}</div>} />
    {!capability.browse && <p className="notice">Catalog requests are paused. Review workspace billing before searching SAGE.</p>}
    <section className="panel sage-search"><form onSubmit={event => {
      event.preventDefault()
      const values = Object.fromEntries(Object.entries(filters).filter(([, value]) => value?.trim()).map(([key, value]) => [key, key === 'suppId' ? Number(value) : key === 'itemNum' ? value : value.trim()]))
      if (values.itemNum) values.itemNumExact = exact
      void find({ filters: values, limit: 25 }, [])
    }}><fieldset disabled={!capability.browse || busy}><legend>Search SAGE</legend>
      <div className="sage-filter-grid">{searchFields.map(([key, label]) => <div key={key} className={`sage-filter-field sage-filter-field--${key}`}>
        {choices[key] ? <Field label={label} value={filters[key] || ''} onChange={event => setFilters({ ...filters, [key]: event.target.value })}>
          <option value="">Any {label.toLowerCase()}</option>
          {filters[key] && !choices[key].some(choice => choice.id === filters[key]) && <option value={filters[key]}>Current filter: {filters[key]}</option>}
          {choices[key].map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </Field> : <Field label={label} value={filters[key] || ''} type={key === 'suppId' ? 'number' : 'text'}
          min={key === 'suppId' ? 1 : undefined} step={key === 'suppId' ? 1 : undefined} maxLength={key === 'spc' ? 11 : 200}
          onChange={event => setFilters({ ...filters, [key]: event.target.value })} />}
        {['categories', 'themes'].includes(key) && !choices[key] && <button type="button" className="sage-filter-load" aria-label={`Load ${label.toLowerCase()} choices`} onClick={async () => {
          const result = await lists.run(sagePath(workspace.base, `/lists?listType=${key}`), undefined, 'get')
          if (result) setChoices({ ...choices, [key]: result })
        }}>Load choices</button>}
      </div>)}</div>
      <div className="sage-search-footer">
        <label className="check-label"><input type="checkbox" checked={exact} disabled={!filters.itemNum} onChange={event => setExact(event.target.checked)} />Match item number exactly</label>
        <span className="muted">Searches and previews use your workspace’s SAGE allowance.</span>
        <Action type="submit" disabled={!Object.values(filters).some(value => value?.trim())}><Search size={16} aria-hidden="true" />{search.pending ? 'Searching…' : 'Search SAGE'}</Action>
      </div>
    </fieldset></form></section>
    <ErrorNotice error={search.error || preview.error || lists.error} />
    {results && <section className="panel sage-stack sage-results">
      <div className="sage-results-heading"><h2>Search results</h2>{results.items.length > 0 && <ListViewSwitch view={view} onChange={setView} label="Result view" />}</div>
      {results.items.length ? view === 'cards' ? <ul className="sage-card-grid">{results.items.map(item => <li key={item.providerProductId} className="sage-card">
          <SageThumbnail src={item.thumbnailUrl} size="card" />
          <div className="sage-card-body">
            <strong title={item.name}>{item.name}</strong>
            <dl><div><dt>Item</dt><dd>{item.supplierItemCode || '—'}</dd></div><div><dt>SAGE code</dt><dd>{item.accountProductCode || '—'}</dd></div></dl>
            <Action variant="secondary" aria-label={`Preview ${item.name}`} disabled={busy || !capability.browse} onClick={() => open(item)}>Preview</Action>
          </div>
        </li>)}</ul> : <div className="sage-table-wrap"><table className="sage-table"><thead><tr><th>Product</th><th>Item number</th><th>SAGE code</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>{results.items.map(item => <tr key={item.providerProductId}>
          <td><div className="sage-result-product"><SageThumbnail src={item.thumbnailUrl} /><span>{item.name}</span></div></td>
          <td>{item.supplierItemCode || '—'}</td><td>{item.accountProductCode || '—'}</td>
          <td className="sage-result-action"><Action variant="secondary" aria-label={`Preview ${item.name}`} disabled={busy || !capability.browse} onClick={() => open(item)}>Preview</Action></td></tr>)}</tbody></table></div>
        : <Empty title="No matching SAGE products">Try another item number or change the search filters.</Empty>}
      <Pagination summary={`${results.totalFound} matching ${results.totalFound === 1 ? 'product' : 'products'}`} page={history.length + 1}
        disabled={busy || !capability.browse} hasPrevious={history.length > 0} hasNext={Boolean(results.next)}
        previousLabel="Previous results" nextLabel="Next results"
        onPrevious={() => find(history.at(-1), history.slice(0, -1))}
        onNext={() => find({ ...query, after: results.next }, [...history, query])} />
    </section>}
    {selected && <SageImportPreview key={selected.token || selected.candidate.providerProductId} preview={selected} close={() => setSelected(null)} />}
  </div>
}

function SageImportPreview({ preview, close }) {
  const workspace = useWorkspace()
  const capability = sageCapabilities(workspace)
  const action = useSageAction()
  const [supplier, setSupplier] = useState('')
  const [category, setCategory] = useState('')
  const [images, setImages] = useState([])
  const [operation, setOperation] = useState(null)
  const form = useRef(null)
  const expired = useSageExpiry(preview.expiresAt)
  useDraftGuard(action.uncertain)
  const canImport = capability.import && Boolean(preview.token)
  function accepted(result) {
    if (!result) return
    form.current?.reset()
    setOperation(result)
  }
  return <Dialog title={operation ? 'SAGE product imported' : 'Review SAGE product'} close={close} size="lg" locked={action.blocked}>
    <SageCandidate candidate={preview.candidate} cost={workspace.canViewCosts} thumbnailUrl={preview.thumbnailUrl} />
    {operation ? <><SageOperation initial={operation} />
      <Link className="app-link" to={sageProductLink(operation.productId, preview.candidate.providerProductId, operation.id)}>Open product and continue setup</Link></> : <>
      {canImport ? <form ref={form} onSubmit={async event => {
        event.preventDefault()
        const result = await action.run(sagePath(workspace.base, '/import'), { token: preview.token, supplierId: supplier, categoryId: category || null, images })
        accepted(result)
      }}><fieldset className="sage-stack" disabled={action.blocked || expired}><legend>Import into your catalog</legend>
        <SageLocalOptions path={customProductPaths.supplierOptions(workspace.base)} label="Supplier" required value={supplier} onChange={setSupplier} disabled={action.blocked} />
        <SageLocalOptions path={customProductPaths.categoryOptions(workspace.base)} label="Category" value={category} onChange={setCategory} disabled={action.blocked} />
        <SagePictureSelection pictures={preview.candidate.pictures} selected={images} change={setImages} disabled={action.blocked} />
        <p>Import saves a product draft. Review variants, units, images and pricing before activation.</p>
        {expired && <p className="notice">This preview expired. Close it and preview the product again.</p>}
        <div className="actions"><Action type="submit" disabled={!supplier}>Import as draft</Action></div>
      </fieldset></form> : <p className="notice">Import requires SAGE Add, Product Add and access to product costs. Your workspace owner can review these permissions.</p>}
      <SageFeedback action={action} retry={async () => accepted(await action.retry())} />
    </>}
  </Dialog>
}
