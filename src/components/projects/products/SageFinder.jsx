import { useState } from 'react'
import { Search } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useSageAction } from '../../../hooks/useSageAction'
import { sagePath } from '../../../services/sage'
import { SageThumbnail } from '../../sage/SageShared'
import { Action, Dialog, ErrorNotice, Field } from '../../workspace/Elements'
import { NewProductDialog } from './NewProductDialog'
import '../../../styles/sage.css'

/**
 * Find a product in the SAGE catalog and add it without leaving the project.
 * Choosing one opens the "New product" form, filled in from SAGE.
 */
export function SageFinder({ keywords = '', projectReference = null, close, saved }) {
  const workspace = useWorkspace()
  const search = useSageAction({ idempotent: false })
  const preview = useSageAction({ idempotent: false })
  const [text, setText] = useState(keywords)
  const [results, setResults] = useState(null) // { items, next, query }
  const [opening, setOpening] = useState('')
  const [chosen, setChosen] = useState(null)
  const busy = search.pending || preview.pending

  async function find(query, earlier = []) {
    const data = await search.run(sagePath(workspace.base, '/search'), query)
    if (data) setResults({ items: [...earlier, ...data.items], next: data.next, query })
  }

  async function choose(item) {
    setOpening(item.providerProductId)
    const data = await preview.run(sagePath(workspace.base, '/preview'), { providerProductId: item.providerProductId })
    setOpening('')
    if (data) setChosen({ ...data, thumbnailUrl: item.thumbnailUrl })
  }

  if (chosen) return <NewProductDialog sage={chosen} projectReference={projectReference} close={() => setChosen(null)} saved={saved} />
  return <Dialog title="Search SAGE" description="Find a supplier product and add it to this project." size="xl" className="product-picker" close={close}>
    <form className="sage-finder-search" onSubmit={event => {
      event.preventDefault()
      if (text.trim()) find({ filters: { keywords: text.trim() }, limit: 25 })
    }}>
      <Field label="What are you looking for?" icon={<Search />} value={text} maxLength={200} autoFocus placeholder="e.g. cotton t-shirt" onChange={event => setText(event.target.value)} />
      <Action type="submit" disabled={busy || !text.trim()}>{search.pending ? 'Searching…' : 'Search'}</Action>
    </form>
    <ErrorNotice error={search.error || preview.error} />

    <div className="product-picker-results" aria-busy={busy}>
      {results && (results.items.length
        ? <ul className="product-picker-grid" aria-label="SAGE products">
            {results.items.map(item => <li key={item.providerProductId}>
              <button type="button" className="product-pick" disabled={busy} onClick={() => choose(item)}>
                <SageThumbnail src={item.thumbnailUrl} size="card" />
                <strong>{item.name}</strong>
                <small>{opening === item.providerProductId ? 'Opening…' : item.supplierItemCode || ''}</small>
              </button>
            </li>)}
          </ul>
        : <p className="product-picker-empty">Nothing found. Try another word.</p>)}
      {results?.next && <Action variant="secondary" className="product-picker-more" disabled={busy}
        onClick={() => find({ ...results.query, after: results.next }, results.items)}>{search.pending ? 'Loading…' : 'Show more products'}</Action>}
    </div>
    <div className="dialog-footer"><Action variant="secondary" disabled={busy} onClick={close}>Back to your products</Action></div>
  </Dialog>
}
