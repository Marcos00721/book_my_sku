import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { api } from '../../services/api'
import { sageError, sagePath, sageProductLink } from '../../services/sage'
import { customProductPaths } from '../../services/customProductApi'
import { Action, Dialog } from '../workspace/Elements'
import { SageLocalOptions, SageThumbnail } from './SageShared'

export const SAGE_BULK_LIMIT = 25

// Errors that will fail every remaining product too, so the run stops early.
const stopCodes = new Set([
  'SAGE_DISABLED', 'SAGE_SCHEMA_REQUIRED', 'SAGE_CONNECTION_REQUIRED', 'SAGE_CONNECTION_CHANGED',
  'SAGE_ENTITLEMENT_REQUIRED', 'SAGE_QUERY_BUDGET_EXHAUSTED',
])

const labels = {
  waiting: 'Waiting', working: 'Importing…', done: 'Imported as draft',
  failed: 'Not imported', unconfirmed: 'Couldn’t confirm',
}

/**
 * Import several SAGE search results as drafts without opening each preview.
 * Products are imported one at a time: a preview token is requested, then used
 * straight away. No images are selected; they can be added from the product later.
 */
export function SageBulkImport({ items: initialItems, close, onImported }) {
  const workspace = useWorkspace()
  const [items] = useState(initialItems)
  const [supplier, setSupplier] = useState('')
  const [category, setCategory] = useState('')
  const [rows, setRows] = useState({})
  const [running, setRunning] = useState(false)
  const [started, setStarted] = useState(false)
  const [stopped, setStopped] = useState(false)
  // An import whose outcome is unknown keeps its exact body and key for the retry.
  const intents = useRef({})
  const active = useRef(true)
  const controller = useRef(null)
  useEffect(() => {
    active.current = true
    return () => { active.current = false; controller.current?.abort() }
  }, [])

  const state = item => rows[item.providerProductId]?.state || 'waiting'
  const remaining = items.filter(item => state(item) !== 'done')
  const doneCount = items.length - remaining.length
  const unconfirmed = items.some(item => state(item) === 'unconfirmed')
  useDraftGuard(running || unconfirmed)

  function mark(id, value) {
    setRows(current => ({ ...current, [id]: value }))
  }

  async function run(targets) {
    setStarted(true)
    setRunning(true)
    setStopped(false)
    controller.current = new AbortController()
    const signal = controller.current.signal
    for (const item of targets) {
      const id = item.providerProductId
      mark(id, { state: 'working' })
      try {
        if (!intents.current[id]) {
          const preview = (await api.post(sagePath(workspace.base, '/preview'), { providerProductId: id }, { signal })).data
          intents.current[id] = {
            key: crypto.randomUUID(),
            body: { token: preview.token, supplierId: supplier, categoryId: category || null, images: [] },
          }
        }
        const intent = intents.current[id]
        const result = (await api.post(sagePath(workspace.base, '/import'), intent.body, { signal, idempotencyKey: intent.key })).data
        if (!active.current) return
        delete intents.current[id]
        mark(id, { state: 'done', productId: result.productId, operationId: result.id })
        onImported?.(id)
      } catch (cause) {
        if (!active.current) return
        const error = sageError(cause)
        const offline = !error.status || error.status >= 500 || error.status === 429
        const uncertain = Boolean(intents.current[id]) && offline
        if (!uncertain) delete intents.current[id]
        mark(id, { state: uncertain ? 'unconfirmed' : 'failed', message: error.message, code: error.code, requestId: error.requestId })
        // A server error can be specific to one product, so only stop when the
        // rest are certain to fail: no connection, rate limited, or a workspace-level block.
        if (stopCodes.has(error.code) || !error.status || error.status === 429) { setStopped(true); break }
      }
    }
    if (active.current) setRunning(false)
  }

  const finished = started && !running
  return <Dialog title="Import selected SAGE products" size="lg" close={close} locked={running}
    description={`${items.length} ${items.length === 1 ? 'product' : 'products'} selected. Each one is saved as a product draft.`}>
    <form className="sage-stack" onSubmit={event => { event.preventDefault(); void run(remaining) }}>
      {!started && <div className="sage-bulk-setup">
        <div className="sage-bulk-fields">
          <SageLocalOptions path={customProductPaths.supplierOptions(workspace.base)} label="Supplier" required value={supplier} onChange={setSupplier} />
          <SageLocalOptions path={customProductPaths.categoryOptions(workspace.base)} label="Category" value={category} onChange={setCategory} />
        </div>
        <p className="sage-bulk-note">Applies to every selected product. Images aren’t imported here — add them later from the product, or use Preview to choose them.</p>
      </div>}
      <ul className="sage-bulk-list" aria-label="Selected products">{items.map(item => {
        const row = rows[item.providerProductId] || { state: 'waiting' }
        return <li key={item.providerProductId} className={`sage-bulk-row sage-bulk-row--${row.state}`}>
          <SageThumbnail src={item.thumbnailUrl} />
          <div className="sage-bulk-row-copy"><strong>{item.name}</strong>
            {row.message && <small>{row.message}{row.code || row.requestId ? ` (${[row.code, row.requestId && `ref ${row.requestId}`].filter(Boolean).join(' · ')})` : ''}</small>}</div>
          {row.state === 'done' && row.productId
            ? <Link className="app-link" to={sageProductLink(row.productId, item.providerProductId, row.operationId)}>Open product</Link>
            : started && <span className="sage-bulk-state">{labels[row.state]}</span>}
        </li>
      })}</ul>
      <p className="sage-bulk-summary" role="status">
        {running && `Importing… ${doneCount} of ${items.length} done.`}
        {finished && `${doneCount} of ${items.length} imported.`}
        {finished && stopped && ' The import stopped early because the remaining products would fail the same way.'}
        {finished && !stopped && remaining.length > 0 && !unconfirmed && ' You can retry the ones that failed.'}
        {finished && unconfirmed && ' Retry to check the product we couldn’t confirm before doing anything else.'}
      </p>
      {finished && doneCount > 0 && <p className="muted">Review variants, units, images and pricing on each draft before activation.</p>}
      <div className="actions">
        {(!started || remaining.length > 0) && <Action type="submit" disabled={running || !supplier}>
          {running ? 'Importing…' : started ? `Retry ${remaining.length} remaining` : `Import ${items.length} as ${items.length === 1 ? 'draft' : 'drafts'}`}
        </Action>}
        <Action variant="secondary" disabled={running} onClick={close}>{started ? 'Close' : 'Cancel'}</Action>
      </div>
    </form>
  </Dialog>
}
