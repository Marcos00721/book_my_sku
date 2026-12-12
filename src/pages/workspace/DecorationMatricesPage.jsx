import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Archive, ArchiveRestore, Copy, Grid3x3, Pencil, Plus, Send } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { chargeName } from '../../utils/decorationRules'
import { Badge } from '../../components/common/Badge'
import { MatrixEditor } from '../../components/decorationMatrices/MatrixEditor'
import { MatrixDefinition, MatrixSummary } from '../../components/decorationMatrices/MatrixView'
import { MatrixEvidence } from '../../components/decorationMatrices/MatrixEvidence'
import {
  Action,
  Dialog,
  Empty,
  ErrorNotice,
  Field,
  Loading,
  ListSkeleton,
  PageHeader,
  PermissionDenied,
  SaveFooter,
  StickyPageChrome,
} from '../../components/workspace/Elements'
import { ConflictReview, Pager } from '../../components/workspace/RecordTools'
import '../../styles/decoration-matrices.css'

function MatrixState({ matrix }) {
  if (matrix.status === 'archived') return <Badge>Archived</Badge>
  return matrix.publishedVersion ? <Badge tone="success">Published</Badge> : <Badge tone="warning">Draft</Badge>
}

const pricedBy = { color: 'Number of colors', stitch: 'Stitch count' }

// ---------- List ----------

export function DecorationMatricesPage() {
  const workspace = useWorkspace()
  if (!workspace.owner || !workspace.can('master_data.view')) return <PermissionDenied />
  return <MatrixDirectory />
}

function MatrixDirectory() {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const base = `${workspace.base}/decoration-matrices`
  const [status, setStatus] = useState('active')
  const [pages, setPages] = useState([])
  const [creating, setCreating] = useState(false)
  const resource = useResource(queryPath(base, { status, limit: 25, after: pages.at(-1) }))
  const items = resource.data?.items || []

  const createButton = workspace.writesAllowed && <Action onClick={() => setCreating(true)}>
    <Plus size={17} aria-hidden="true" />New matrix
  </Action>

  return <>
    <PageHeader title="Decoration matrices"
      description="Price charts for decoration: what each decorator charges by quantity, colors or stitches, plus setup and extra charges."
      actions={createButton} />
    <section className="panel">
      <div className="matrix-list-toolbar">
        <div className="matrix-segmented" role="group" aria-label="Show matrices">
          {[['active', 'Active'], ['archived', 'Archived'], ['all', 'All']].map(([value, label]) =>
            <button key={value} type="button" aria-pressed={status === value} onClick={() => {
              setStatus(value)
              setPages([])
            }}>{label}</button>)}
        </div>
      </div>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading
        ? <ListSkeleton label="Loading decoration matrices…" columns={['Name', 'Priced by', 'Charges', 'Status']} />
        : items.length
          ? <div className="table-scroll">
              <table className="data-table matrix-list">
                <thead><tr><th>Name</th><th>Priced by</th><th>Charges</th><th>Status</th></tr></thead>
                <tbody>
                  {items.map(matrix => {
                    const rules = matrix.content.rules || []
                    const axes = [...new Set(rules.filter(rule => pricedBy[rule.type]).map(rule => pricedBy[rule.type]))]
                    const names = rules.map(rule => chargeName(rule.id)).join(', ')
                    return <tr key={matrix.id}>
                      <td>
                        <Link className="entity-link matrix-list-name" to={`/app/decoration-matrices/${matrix.id}`}>
                          <span className="matrix-list-icon" aria-hidden="true"><Grid3x3 size={16} /></span>
                          {matrix.content.name}
                        </Link>
                      </td>
                      <td>{axes.length ? axes.join(', ') : <span className="muted">—</span>}</td>
                      <td className="matrix-list-charges" title={names || undefined}>
                        {rules.length ? names : <span className="muted">None yet</span>}
                      </td>
                      <td><MatrixState matrix={matrix} /></td>
                    </tr>
                  })}
                </tbody>
              </table>
            </div>
          : !resource.error && <Empty title={status === 'active' ? 'No decoration matrices yet' : 'Nothing here'}
              icon={<Grid3x3 size={22} />} action={status === 'active' ? createButton : undefined}>
              {status === 'active'
                ? 'Create one for each decorator and method you use. Quotes pull decoration prices from here.'
                : 'No matrices match this filter.'}
            </Empty>}
      <Pager resource={resource} pages={pages} setPages={setPages} label="matrices" />
    </section>
    {creating && <MatrixEditor base={base} close={() => setCreating(false)}
      saved={result => navigate(`/app/decoration-matrices/${result.id}`)} />}
  </>
}

// ---------- One matrix ----------

export function DecorationMatrixDetailPage() {
  const workspace = useWorkspace()
  const { matrixId } = useParams()
  if (!workspace.owner || !workspace.can('master_data.view')) return <PermissionDenied />
  return <MatrixRecord key={matrixId} base={`${workspace.base}/decoration-matrices`} id={matrixId} />
}

function MatrixRecord({ base, id }) {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const resource = useResource(`${base}/${id}`)
  const [editor, setEditor] = useState(false)
  const [command, setCommand] = useState(null)
  const [tab, setTab] = useState('prices')

  if (resource.loading) return <Loading variant="detail" label="Loading decoration matrix…" backTo="/app/decoration-matrices" backLabel="Back to decoration matrices" />
  if (resource.error) return <ErrorNotice error={resource.error} retry={resource.reload} />

  const matrix = resource.data
  const active = matrix.status === 'active'
  const todo = publishChecklist(matrix.content)

  const actions = workspace.writesAllowed && <div className="actions">
    {active && <>
      <Action onClick={() => setEditor(true)}><Pencil size={16} aria-hidden="true" />Edit</Action>
      <Action variant="secondary" disabled={todo.length > 0} onClick={() => setCommand('publish')}
        title={todo.length ? 'Finish the items listed below first' : undefined}>
        <Send size={16} aria-hidden="true" />Publish
      </Action>
    </>}
    <Action variant="secondary" onClick={() => setCommand('copy')}><Copy size={16} aria-hidden="true" />Copy</Action>
    <Action variant="secondary" onClick={() => setCommand(active ? 'archive' : 'restore')}>
      {active ? <Archive size={16} aria-hidden="true" /> : <ArchiveRestore size={16} aria-hidden="true" />}
      {active ? 'Archive' : 'Restore'}
    </Action>
  </div>

  const statusHint = !active
    ? 'Archived. Restore it to make changes or publish.'
    : matrix.publishedVersion
      ? 'Edits stay in a draft until you publish again.'
      : 'Not published yet. Publish it to use these prices in quotes.'

  return <>
    <StickyPageChrome
      className="matrix-page"
      before={<Link className="back-link" to="/app/decoration-matrices">← Back to decoration matrices</Link>}
      title={matrix.content.name}
      description={<span className="matrix-status-line"><MatrixState matrix={matrix} />{statusHint}</span>}
      actions={actions}
      tabs={{
        label: 'Matrix views', value: tab, onChange: setTab,
        items: [
          { value: 'prices', label: 'Prices' },
          { value: 'versions', label: 'Published versions' },
          { value: 'history', label: 'History' },
        ],
      }}>
      {tab === 'prices'
        ? <div className="matrix-prices" role="tabpanel">
            {active && todo.length > 0 && <div className="matrix-callout" role="status">
              <span className="matrix-callout-icon" aria-hidden="true"><AlertTriangle size={18} /></span>
              <div>
                <strong>Finish {todo.length === 1 ? 'this' : `these ${todo.length} things`} before publishing</strong>
                <ul>{todo.map(text => <li key={text}>{text}</li>)}</ul>
              </div>
              {workspace.writesAllowed && <Action variant="secondary" onClick={() => setEditor(true)}>
                <Pencil size={16} aria-hidden="true" />Fix in editor
              </Action>}
            </div>}
            <MatrixFacts content={matrix.content} />
            <MatrixDefinition content={matrix.content} />
          </div>
        : <MatrixEvidence key={`${tab}:${matrix.revision}`} path={`${base}/${id}`} kind={tab}
            publishedVersion={matrix.publishedVersion} />}
    </StickyPageChrome>

    {editor && <MatrixEditor base={base} matrix={matrix} close={() => setEditor(false)}
      saved={() => {
        setEditor(false)
        resource.reload()
      }} />}
    {command && <MatrixCommand base={base} matrix={matrix} command={command} close={() => setCommand(null)}
      saved={result => {
        setCommand(null)
        if (command === 'copy') navigate(`/app/decoration-matrices/${result.id}`)
        else resource.reload()
      }} />}
  </>
}

/** What is still missing before the matrix can be published, in plain words. */
function publishChecklist(content) {
  const result = []
  if (!content.supplierId) result.push('Choose the decorator.')
  if (!content.methodId) result.push('Choose the decoration method.')
  if (!content.rules.length) result.push('Add at least one charge.')
  for (const rule of content.rules) {
    const name = chargeName(rule.id)
    if (rule.type === 'setup' ? !rule.occurrence : !rule.quantityBasis) {
      result.push(`${name}: choose ${rule.type === 'setup' ? 'how often it’s charged' : 'which pieces are charged'}.`)
    }
    if (rule.cells && !rule.cells.length) result.push(`${name}: add at least one price row.`)
  }
  return result
}

/** Decorator and method names for the current draft (the draft itself only stores their ids). */
function MatrixFacts({ content }) {
  const workspace = useWorkspace()
  const canSeeSuppliers = workspace.can('suppliers.view')
  const supplier = useResource(content.supplierId && canSeeSuppliers ? `${workspace.base}/suppliers/${content.supplierId}` : null)
  const methods = useResource(content.methodId ? queryPath(`${workspace.base}/master-data/decoration_method`, { limit: 50 }) : null)
  const method = methods.data?.items?.find(item => item.id === content.methodId)

  const name = (id, resource, value) => {
    if (!id) return <span className="muted">Not chosen yet</span>
    if (resource.loading) return <span className="muted">Loading…</span>
    return value || 'Selected'
  }
  return <MatrixSummary supplier={name(content.supplierId, supplier, supplier.data?.name)}
    method={name(content.methodId, methods, method?.label || method?.name)} currency={content.currency}
    rules={content.rules} />
}

// ---------- Publish / copy / archive / restore ----------

const commandText = {
  publish: {
    title: 'Publish this matrix?',
    body: 'These prices become available for quotes. Quotes you already made keep the prices they were made with.',
    confirm: 'Publish',
  },
  copy: {
    title: 'Copy this matrix',
    body: 'You get a separate copy to change freely. The copy starts as a draft.',
    confirm: 'Make a copy',
  },
  archive: {
    title: 'Archive this matrix?',
    body: 'It moves out of your active list. Nothing is deleted, and you can restore it any time.',
    confirm: 'Archive',
  },
  restore: {
    title: 'Restore this matrix?',
    body: 'It moves back to your active list.',
    confirm: 'Restore',
  },
}

function MatrixCommand({ base, matrix, command, close, saved }) {
  const [name, setName] = useState(`${matrix.content.name} copy`)
  const [revision, setRevision] = useState(matrix.revision)
  const mutation = useMutation()
  const text = commandText[command]
  const locked = mutation.pending || mutation.uncertain

  async function submit(event) {
    event.preventDefault()
    const result = await mutation.run('post', `${base}/${matrix.id}/${command}`, {
      expectedRevision: revision,
      ...(command === 'copy' ? { name: name.trim() } : {}),
    })
    if (result) saved(result.data)
  }

  return <Dialog title={text.title} description={text.body} close={close} locked={locked}>
    <form onSubmit={submit}>
      {command === 'copy' && <Field label="Name for the copy" required maxLength={120} value={name} disabled={locked}
        onChange={event => setName(event.target.value)} />}
      <ConflictReview error={mutation.error} path={`${base}/${matrix.id}`}
        values={{ Name: matrix.content.name }} project={current => ({ Name: current.content?.name })}
        onReview={current => setRevision(current.revision)} />
      <SaveFooter mutation={mutation} close={close} label={text.confirm} />
    </form>
  </Dialog>
}
