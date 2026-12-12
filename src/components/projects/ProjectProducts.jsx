import { useCallback, useState } from 'react'
import { ArrowDown, ArrowUp, DownloadCloud, Package, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { loadAllLines, projectLinesPath, removeLine, reorderLines } from '../../api/projects'
import { askConfirm } from '../common/confirm'
import { Badge } from '../common/Badge'
import { ButtonLink } from '../common/ButtonLink'
import { sageCapabilities } from '../../services/sage'
import { RichText } from '../common/RichText'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../workspace/Elements'
import { LineDialog } from './LineDialog'
import { SuccessNotice } from './SuccessNotice'
import { formatQuantity, lineWarnings, selectionLabel } from './lineLabels'

/**
 * The project's products: what the client wants, and how many.
 * Shown in step 2 of the project steps, which passes its own `lines` resource and
 * an `onChanged` callback so prices refresh after every change. `readOnly` hides
 * the add / edit actions.
 */
export function ProjectProducts({ reference, lines: sharedLines, onChanged, readOnly = false, embedded = false }) {
  const workspace = useWorkspace()
  const ownLines = useResource(sharedLines ? null : projectLinesPath(workspace.base, reference), { load: loadAllLines })
  const lines = sharedLines || ownLines
  const [dialog, setDialog] = useState(null) // null | { line?: savedLine }
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])

  const items = lines.data?.items || []
  const setRevision = lines.data?.setRevision ?? 0
  const totalItems = items.reduce((sum, line) => sum + (Number(line.quantityEach) || 0), 0)
  const canEdit = workspace.canWrite('projects.edit') && !readOnly
  const canAdd = canEdit && workspace.can('products.view')

  function reloadAll() {
    lines.reload()
    onChanged?.()
  }

  // Shared wrapper for quick actions (remove / reorder): lock buttons, show errors, reload.
  async function runAction(work, successMessage) {
    setBusy(true)
    setActionError(null)
    try {
      await work()
      setFlash(successMessage)
    } catch (error) {
      setActionError(error)
    } finally {
      setBusy(false)
      reloadAll()
    }
  }

  async function handleRemove(line) {
    const ok = await askConfirm({
      title: 'Remove product?',
      message: `Remove “${line.catalog.productName}” from this project? This can’t be undone.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (ok) runAction(() => removeLine(workspace.base, reference, line, setRevision), 'Product removed.')
  }

  function handleMove(index, direction) {
    const ids = items.map(line => line._id)
    const target = index + direction
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    runAction(() => reorderLines(workspace.base, reference, ids, setRevision), 'Order updated.')
  }

  const addButton = canAdd && <Action onClick={() => setDialog({})} disabled={busy || lines.loading}>
    <Plus size={17} aria-hidden="true" />Add product
  </Action>
  // SAGE products are imported into the catalog first, then added here once active.
  const sageButton = canAdd && sageCapabilities(workspace).view && <ButtonLink variant="secondary" to="/app/products/sage">
    <DownloadCloud size={17} aria-hidden="true" />Add from SAGE
  </ButtonLink>

  return <section className={embedded ? 'project-products is-embedded' : 'panel project-products'} aria-label="Project products">
    <div className="project-results-heading">
      <div>
        <h2>Products</h2>
        {items.length > 0 && <span className="project-filter-count">{items.length}</span>}
      </div>
      <div className="project-products-actions">
        <Action variant="text-button" onClick={reloadAll} disabled={busy}><RefreshCw size={15} aria-hidden="true" />Refresh</Action>
        {sageButton}
        {items.length > 0 && addButton}
      </div>
    </div>

    <SuccessNotice message={flash} onClose={clearFlash} />
    <ErrorNotice error={actionError} retry={lines.reload} />
    <ErrorNotice error={lines.error} retry={lines.reload} />

    {lines.loading
      ? <ListSkeleton variant="list" label="Loading products…" />
      : !lines.error && (items.length
        ? <>
            <ol className="project-line-list" aria-busy={busy}>
              {items.map((line, index) => <ProductLineCard key={line._id} line={line}
                canEdit={canEdit} busy={busy}
                isFirst={index === 0} isLast={index === items.length - 1}
                onEdit={() => setDialog({ line })}
                onRemove={() => handleRemove(line)}
                onMoveUp={() => handleMove(index, -1)}
                onMoveDown={() => handleMove(index, 1)} />)}
            </ol>
            <p className="project-products-summary">
              <span>In total</span>
              <strong>{items.length.toLocaleString()} product{items.length === 1 ? '' : 's'} · {totalItems.toLocaleString()} item{totalItems === 1 ? '' : 's'}</strong>
            </p>
          </>
        : <Empty title="No products yet" icon={<Package size={27} aria-hidden="true" />} action={addButton}>
            {canAdd ? 'Search your catalog, pick a product, then enter how many of each size or color your client needs.' : 'Products added to this project will show here.'}
          </Empty>)}

    {dialog && <LineDialog reference={reference} setRevision={setRevision} line={dialog.line}
      close={() => setDialog(null)}
      saved={message => {
        setDialog(null)
        setFlash(message)
        reloadAll()
      }} />}
  </section>
}

function ProductLineCard({ line, canEdit, busy, isFirst, isLast, onEdit, onRemove, onMoveUp, onMoveDown }) {
  const warnings = lineWarnings(line)
  return <li className="project-line-card">
    <div className="project-line-head">
      <span className="project-list-icon"><Package size={18} aria-hidden="true" /></span>
      <div className="project-line-title">
        <strong>{line.catalog.productName}</strong>
        <span className="muted">{line.catalog.supplierName}</span>
      </div>
      <div className="project-line-total">
        <span className="muted">Total</span>
        <strong>{formatQuantity(line.quantityEach)}</strong>
      </div>
    </div>

    {warnings.length > 0 && <div className="project-line-warnings">
      {warnings.map(text => <Badge key={text} tone="warning">{text}</Badge>)}
    </div>}

    {line.selections.length > 0 && <table className="project-line-table">
      <thead><tr><th scope="col">Option</th><th scope="col">Quantity</th></tr></thead>
      <tbody>
        {line.selections.map(selection => <tr key={selection.id}>
          <td>{selectionLabel(selection)}</td>
          <td>{formatQuantity(selection.demandEach)}</td>
        </tr>)}
      </tbody>
    </table>}

    {line.note && <div className="project-line-note"><RichText value={line.note} /></div>}

    {canEdit && <div className="project-line-actions">
      <Action variant="secondary" onClick={onEdit} disabled={busy}><Pencil size={15} aria-hidden="true" />Edit</Action>
      <Action variant="icon-button" onClick={onMoveUp} disabled={busy || isFirst} aria-label={`Move ${line.catalog.productName} up`} title="Move up">
        <ArrowUp size={16} aria-hidden="true" />
      </Action>
      <Action variant="icon-button" onClick={onMoveDown} disabled={busy || isLast} aria-label={`Move ${line.catalog.productName} down`} title="Move down">
        <ArrowDown size={16} aria-hidden="true" />
      </Action>
      <Action variant="text-button" className="project-line-remove" onClick={onRemove} disabled={busy}>
        <Trash2 size={15} aria-hidden="true" />Remove
      </Action>
    </div>}
  </li>
}
