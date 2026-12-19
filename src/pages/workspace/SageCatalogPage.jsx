import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useSageAction } from '../../hooks/useSageAction'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { useSageExpiry } from '../../hooks/useSageExpiry'
import { useListView } from '../../hooks/useListView'
import { ListViewSwitch } from '../../components/common/ListViewSwitch'
import { ButtonLink } from '../../components/common/ButtonLink'
import { askBeforeClose } from '../../components/common/dialogEvents'
import { sageCapabilities, sagePath, sageProductLink } from '../../services/sage'
import { customProductPaths } from '../../services/customProductApi'
import { Action, Dialog, Empty, ErrorNotice, Field, PageHeader, PermissionDenied } from '../../components/workspace/Elements'
import { Pagination } from '../../components/workspace/Pagination'
import { SageCandidate, SageFeedback, SageLocalOptions, SagePictureSelection, SageThumbnail } from '../../components/sage/SageShared'
import { SageOperation } from '../../components/sage/SageOperation'
import { SAGE_BULK_LIMIT, SageBulkImport } from '../../components/sage/SageBulkImport'
import '../../styles/sage.css'

// Keywords sit in the main search row; the rest are in the collapsible filter panel.
const filterFields = [
  ['itemNum', 'Item number', 'e.g. 5000'], ['itemName', 'Product name', 'e.g. Softstyle T-Shirt'],
  ['spc', 'SAGE product code'], ['suppId', 'SAGE supplier ID', 'e.g. 50018'],
  ['categories', 'Category'], ['themes', 'Themes'],
  ['colors', 'Colors', 'e.g. red, navy'], ['quickSearch', 'Quick search'],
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
  const [showFilters, setShowFilters] = useState(false)
  const hasQuery = Object.values(filters).some(value => value?.trim())
  const activeFilters = Object.entries(filters).filter(([key, value]) => key !== 'keywords' && value?.trim()).length
  const [query, setQuery] = useState(null)
  const [results, setResults] = useState(null)
  const [history, setHistory] = useState([])
  const [selected, setSelected] = useState(null)
  const [view, setView] = useListView('sage-results-view', 'cards')
  // Products ticked for import without a preview, kept across result pages.
  const [picked, setPicked] = useState({})
  const [bulk, setBulk] = useState(null)
  const busy = search.pending || preview.pending || lists.pending
  const pickedItems = Object.values(picked)
  const pickFull = pickedItems.length >= SAGE_BULK_LIMIT
  const pageItems = results?.items || []
  const pagePicked = pageItems.length > 0 && pageItems.every(item => picked[item.providerProductId])
  function togglePick(item, checked) {
    setPicked(current => {
      const next = { ...current }
      if (!checked) delete next[item.providerProductId]
      else if (Object.keys(next).length < SAGE_BULK_LIMIT) next[item.providerProductId] = item
      return next
    })
  }
  function togglePage(checked) {
    setPicked(current => {
      const next = { ...current }
      for (const item of pageItems) {
        if (!checked) delete next[item.providerProductId]
        else if (Object.keys(next).length < SAGE_BULK_LIMIT) next[item.providerProductId] = item
      }
      return next
    })
  }
  const pickBox = item => capability.import && <input type="checkbox" className="sage-pick" aria-label={`Select ${item.name}`}
    checked={Boolean(picked[item.providerProductId])} disabled={!capability.browse || (pickFull && !picked[item.providerProductId])}
    onChange={event => togglePick(item, event.target.checked)} />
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
      setPicked({})
      void find({ filters: values, limit: 25 }, [])
    }}><fieldset disabled={!capability.browse || busy}><legend>Search SAGE</legend>
      <div className="sage-search-main">
        <Field className="sage-search-keywords" label="Keywords" icon={<Search />} placeholder="Search by keyword, e.g. cotton t-shirt" maxLength={200}
          value={filters.keywords || ''} onChange={event => setFilters({ ...filters, keywords: event.target.value })} />
        <Action variant="secondary" aria-expanded={showFilters} aria-controls="sage-filter-panel" onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal size={16} aria-hidden="true" />Filters{activeFilters > 0 && <span className="sage-filter-count" aria-label={`${activeFilters} active`}>{activeFilters}</span>}
          <ChevronDown size={14} aria-hidden="true" className={showFilters ? 'sage-chevron is-open' : 'sage-chevron'} />
        </Action>
        <Action type="submit" disabled={!hasQuery}><Search size={16} aria-hidden="true" />{search.pending ? 'Searching…' : 'Search SAGE'}</Action>
      </div>
      <div id="sage-filter-panel" className="sage-filter-panel" hidden={!showFilters}>
      <div className="sage-filter-grid">{filterFields.map(([key, label, placeholder]) => <div key={key} className={`sage-filter-field sage-filter-field--${key}`}>
        {choices[key] ? <Field label={label} value={filters[key] || ''} onChange={event => setFilters({ ...filters, [key]: event.target.value })}>
          <option value="">Any {label.toLowerCase()}</option>
          {filters[key] && !choices[key].some(choice => choice.id === filters[key]) && <option value={filters[key]}>Current filter: {filters[key]}</option>}
          {choices[key].map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </Field> : <Field label={label} value={filters[key] || ''} type={key === 'suppId' ? 'number' : 'text'} placeholder={placeholder}
          min={key === 'suppId' ? 1 : undefined} step={key === 'suppId' ? 1 : undefined} maxLength={key === 'spc' ? 11 : 200}
          onChange={event => setFilters({ ...filters, [key]: event.target.value })} />}
        {['categories', 'themes'].includes(key) && !choices[key] && <button type="button" className="sage-filter-load" aria-label={`Load ${label.toLowerCase()} choices`} onClick={async () => {
          const result = await lists.run(sagePath(workspace.base, `/lists?listType=${key}`), undefined, 'get')
          if (result) setChoices({ ...choices, [key]: result })
        }}>Load choices</button>}
      </div>)}</div>
        <label className="check-label"><input type="checkbox" checked={exact} disabled={!filters.itemNum} onChange={event => setExact(event.target.checked)} />Match item number exactly</label>
      </div>
      <div className="sage-search-footer">
        <span className="muted">Searches and previews use your workspace’s SAGE allowance.</span>
        {hasQuery && <Action variant="text-button" onClick={() => { setFilters({}); setExact(false) }}><X size={14} aria-hidden="true" />Clear all</Action>}
      </div>
    </fieldset></form></section>
    <ErrorNotice error={search.error || preview.error || lists.error} />
    {results && <section className="panel sage-stack sage-results">
      <div className="sage-results-heading"><h2>Search results</h2>{results.items.length > 0 && <ListViewSwitch view={view} onChange={setView} label="Result view" />}</div>
      {capability.import && (results.items.length > 0 || pickedItems.length > 0) && <div className="sage-bulk-bar">
        {results.items.length > 0 && <label className="check-label"><input type="checkbox" checked={pagePicked} disabled={!capability.browse || (pickFull && !pagePicked)}
          onChange={event => togglePage(event.target.checked)} />Select all on this page</label>}
        <span className="muted" role="status">{pickedItems.length ? `${pickedItems.length} selected${pickFull ? ` (maximum ${SAGE_BULK_LIMIT})` : ''}` : 'Tick products to import them without opening the preview.'}</span>
        {pickedItems.length > 0 && <div className="actions">
          <Action variant="text-button" onClick={() => setPicked({})}>Clear</Action>
          <Action disabled={busy || !capability.browse} onClick={() => setBulk(pickedItems)}>Import selected</Action>
        </div>}
      </div>}
      {results.items.length ? view === 'cards' ? <ul className="sage-card-grid">{results.items.map(item => <li key={item.providerProductId} className={`sage-card${picked[item.providerProductId] ? ' is-picked' : ''}`}>
          {pickBox(item)}
          <SageThumbnail src={item.thumbnailUrl} size="card" />
          <div className="sage-card-body">
            <strong title={item.name}>{item.name}</strong>
            <dl><div><dt>Item</dt><dd>{item.supplierItemCode || '—'}</dd></div><div><dt>SAGE code</dt><dd>{item.accountProductCode || '—'}</dd></div></dl>
            <Action variant="secondary" aria-label={`Preview ${item.name}`} disabled={busy || !capability.browse} onClick={() => open(item)}>Preview</Action>
          </div>
        </li>)}</ul> : <div className="sage-table-wrap"><table className="sage-table"><thead><tr>{capability.import && <th className="sage-pick-cell"><span className="sr-only">Select</span></th>}<th>Product</th><th>Item number</th><th>SAGE code</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>{results.items.map(item => <tr key={item.providerProductId} className={picked[item.providerProductId] ? 'is-picked' : ''}>
          {capability.import && <td className="sage-pick-cell">{pickBox(item)}</td>}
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
    {bulk && <SageBulkImport items={bulk} close={() => setBulk(null)}
      onImported={id => setPicked(current => { const next = { ...current }; delete next[id]; return next })} />}
  </div>
}

// The details scroll; the buttons stay in view at the bottom.
function SageImportPreview({ preview, close }) {
  const workspace = useWorkspace()
  const capability = sageCapabilities(workspace)
  const action = useSageAction()
  const [category, setCategory] = useState('')
  const [images, setImages] = useState([])
  const [operation, setOperation] = useState(null)
  const form = useRef(null)
  const expired = useSageExpiry(preview.expiresAt)
  useDraftGuard(action.uncertain)
  const { candidate } = preview
  const canImport = capability.import && Boolean(preview.token)
  function accepted(result) {
    if (!result) return
    form.current?.reset()
    setOperation(result)
  }
  // The server finds or adds the supplier from the SAGE product, so none is chosen here.
  async function submit(event) {
    event.preventDefault()
    accepted(await action.run(sagePath(workspace.base, '/import'), {
      token: preview.token, providerProductId: candidate.providerProductId, categoryId: category || null, images,
    }))
  }
  return <Dialog title={operation ? 'SAGE product imported' : 'Review SAGE product'} className="sage-preview-dialog" size="lg" close={close} locked={action.blocked}
    description={operation ? 'It is saved as a draft in your products. Finish its setup before you sell it.' : 'Check the details, then import it as a draft.'}>
    <form ref={form} className="sage-preview" onSubmit={submit}>
      <div className="sage-preview-body">
        <SageCandidate candidate={candidate} cost={workspace.canViewCosts && !operation} brief={Boolean(operation)} thumbnailUrl={preview.thumbnailUrl} />
        {operation ? <SageOperation initial={operation} />
          : canImport ? <fieldset className="sage-import-form" disabled={action.blocked || expired}><legend>Import into your catalog</legend>
            <div className="sage-import-fields">
              <SageLocalOptions path={customProductPaths.categoryOptions(workspace.base)} label="Category" value={category} onChange={setCategory} disabled={action.blocked} />
              <p className="sage-import-supplier">The supplier is set automatically from SAGE.</p>
            </div>
            <SagePictureSelection pictures={candidate.pictures} selected={images} change={setImages} disabled={action.blocked} />
          </fieldset>
          : <p className="notice">Import requires SAGE Add, Product Add and access to product costs. Your workspace owner can review these permissions.</p>}
      </div>
      {expired && !operation && <p className="notice">This preview expired. Close it and preview the product again.</p>}
      <SageFeedback action={action} retry={async () => accepted(await action.retry())} />
      <div className="dialog-footer sage-preview-footer">
        {operation ? <ButtonLink to={sageProductLink(operation.productId, candidate.providerProductId, operation.id)}>Open product and continue setup</ButtonLink> : <>
          {canImport && <p className="sage-preview-note">Saved as a draft. You check colors, sizes, images and prices before it goes live.</p>}
          <Action variant="secondary" disabled={action.blocked} onClick={event => askBeforeClose(event, close)}>{canImport ? 'Cancel' : 'Close'}</Action>
          {canImport && <Action type="submit" disabled={action.blocked || expired}>{action.pending ? 'Importing…' : 'Import as draft'}</Action>}
        </>}
      </div>
    </form>
  </Dialog>
}
