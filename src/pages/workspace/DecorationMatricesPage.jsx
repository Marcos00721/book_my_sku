import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Archive, ArchiveRestore, Copy, Pencil, Plus, Send } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { queryPath } from '../../services/workspace'
import { chargeName, chargeTypes, occurrenceLabels, quantityBasisLabels, rangeLabel, rateLabel } from '../../utils/decorationRules'
import { Badge } from '../../components/common/Badge'
import { MatrixEditor } from '../../components/decorationMatrices/MatrixEditor'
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
      <div className="matrix-list-filter">
        <Field label="Show" value={status} onChange={event => {
          setStatus(event.target.value)
          setPages([])
        }}>
          <option value="active">Active</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </Field>
      </div>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading
        ? <ListSkeleton label="Loading decoration matrices…" columns={['Name', 'Status']} />
        : items.length
          ? <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Status</th></tr></thead>
                <tbody>
                  {items.map(matrix => <tr key={matrix.id}>
                    <td><Link className="entity-link" to={`/app/decoration-matrices/${matrix.id}`}>{matrix.content.name}</Link></td>
                    <td><MatrixState matrix={matrix} /></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          : !resource.error && <Empty title="No decoration matrices yet" action={status === 'active' ? createButton : undefined}>
              {status === 'active'
                ? 'Create one for each decorator and method you use. Quotes pull decoration prices from here.'
                : 'Nothing matches this filter.'}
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

  return <>
    <StickyPageChrome
      before={<Link className="back-link" to="/app/decoration-matrices">← Back to decoration matrices</Link>}
      title={matrix.content.name}
      description={matrix.publishedVersion
        ? 'Published. Edits stay in a draft until you publish again.'
        : 'Draft. Publish it to use these prices in quotes.'}
      actions={actions}
      meta={<MatrixState matrix={matrix} />}
      tabs={{
        label: 'Matrix views', value: tab, onChange: setTab,
        items: [
          { value: 'prices', label: 'Prices' },
          { value: 'versions', label: 'Published versions' },
          { value: 'history', label: 'History' },
        ],
      }}>
      {tab === 'prices' && active && todo.length > 0 && <div className="matrix-callout" role="status">
        <AlertTriangle size={17} aria-hidden="true" />
        <div>
          <strong>Finish these before publishing</strong>
          <ul>{todo.map(text => <li key={text}>{text}</li>)}</ul>
        </div>
      </div>}
      <section className="panel" role="tabpanel">
        {tab === 'prices'
          ? <>
              <MatrixFacts content={matrix.content} />
              <MatrixDefinition content={matrix.content} />
            </>
          : <MatrixEvidence key={`${tab}:${matrix.revision}`} path={`${base}/${id}`} kind={tab} />}
      </section>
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
  return <FactList supplier={name(content.supplierId, supplier, supplier.data?.name)}
    method={name(content.methodId, methods, method?.label || method?.name)} currency={content.currency} />
}

function FactList({ supplier, method, currency }) {
  return <dl className="matrix-facts">
    <div><dt>Decorator</dt><dd>{supplier}</dd></div>
    <div><dt>Method</dt><dd>{method}</dd></div>
    <div><dt>Currency</dt><dd>{currency}</dd></div>
  </dl>
}

/** Read-only view of every charge in a matrix. */
function MatrixDefinition({ content }) {
  if (!content.rules.length) {
    return <Empty title="No charges yet">Click Edit to add a price table, a setup charge or an extra charge.</Empty>
  }
  return <div className="matrix-charges">
    {content.rules.map(rule => {
      const labels = chargeTypes[rule.type] || { title: rule.type }
      const basis = rule.type === 'setup' ? occurrenceLabels[rule.occurrence] : quantityBasisLabels[rule.quantityBasis]
      return <article className="matrix-charge" key={rule.id}>
        <header className="matrix-charge-head">
          <div>
            <h3>{chargeName(rule.id)}</h3>
            <p className="muted">{labels.title} · {basis || 'Not decided yet'}</p>
          </div>
          {!rule.cells && <dl className="matrix-flat-price">
            <div><dt>Your cost</dt><dd>{rateLabel(rule.cost, content.currency)}</dd></div>
            <div><dt>Price to client</dt><dd>{rateLabel(rule.sale, content.currency)}</dd></div>
          </dl>}
        </header>
        {rule.cells && (rule.cells.length
          ? <PriceGrid cells={rule.cells} unit={labels.unit || 'Units'} currency={content.currency} />
          : <p className="muted">No price rows yet.</p>)}
      </article>
    })}
  </div>
}

/** Quantity down the side, colors/stitches across the top, client price (and cost) in each box. */
function PriceGrid({ cells, unit, currency }) {
  const key = range => `${range.min}:${range.maxExclusive}`
  const unique = ranges => [...new Map(ranges.map(range => [key(range), range])).values()]
    .sort((a, b) => a.min - b.min || a.maxExclusive - b.maxExclusive)
  const quantities = unique(cells.map(cell => cell.quantity))
  const units = unique(cells.map(cell => cell.parameter))
  const find = (quantity, parameter) => cells.find(cell => key(cell.quantity) === key(quantity) && key(cell.parameter) === key(parameter))

  return <div className="table-scroll">
    <table className="matrix-grid">
      <thead>
        <tr>
          <th scope="col">Quantity</th>
          {units.map(range => <th scope="col" key={key(range)}>{rangeLabel(range)} {unit.toLowerCase()}</th>)}
        </tr>
      </thead>
      <tbody>
        {quantities.map(quantity => <tr key={key(quantity)}>
          <th scope="row">{rangeLabel(quantity)}</th>
          {units.map(parameter => {
            const cell = find(quantity, parameter)
            if (!cell) return <td key={key(parameter)} className="is-empty">—</td>
            if (!cell.available) return <td key={key(parameter)} className="is-empty">Not offered</td>
            return <td key={key(parameter)}>
              <strong>{rateLabel(cell.sale, currency)}</strong>
              <small>cost {rateLabel(cell.cost, currency)}</small>
            </td>
          })}
        </tr>)}
      </tbody>
    </table>
    <p className="muted matrix-grid-note">Price to client per piece, with your cost underneath.</p>
  </div>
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

// ---------- Published versions and history ----------

const sentence = value => {
  const text = String(value || 'Change').replaceAll('_', ' ')
  return text[0].toUpperCase() + text.slice(1)
}

function MatrixEvidence({ path, kind }) {
  const [pages, setPages] = useState([])
  const [version, setVersion] = useState(null)
  const resource = useResource(queryPath(`${path}/${kind}`, { limit: 25, after: pages.at(-1) }))
  const detail = useResource(version ? `${path}/versions/${version}` : null)
  const items = resource.data?.items || []

  return <>
    <h2 className="matrix-section-title">{kind === 'history' ? 'History' : 'Published versions'}</h2>
    <p className="muted matrix-form-hint">
      {kind === 'history' ? 'Every change made to this matrix.' : 'Each time you publish, the prices are saved here and never change.'}
    </p>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.loading
      ? <ListSkeleton label="Loading…" variant="list" rows={4} />
      : items.length
        ? <ul className="matrix-log">
            {items.map(item => kind === 'versions'
              ? <li key={item.id}>
                  <div>
                    <strong>Published {new Date(item.publishedAt).toLocaleString()}</strong>
                  </div>
                  <Action variant="secondary" onClick={() => setVersion(item.id)}>View prices</Action>
                </li>
              : <li key={item.id}>
                  <div>
                    <strong>{sentence(item.action)}</strong>
                    <span className="muted">{item.actor?.label || 'Someone'} · {new Date(item.occurredAt).toLocaleString()}</span>
                    {item.before && <details><summary>Before</summary><MatrixDefinition content={item.before} /></details>}
                    {item.after && <details><summary>After</summary><MatrixDefinition content={item.after} /></details>}
                  </div>
                </li>)}
          </ul>
        : !resource.error && <Empty title={kind === 'history' ? 'No changes yet' : 'Not published yet'}>
            {kind === 'history' ? 'Changes to this matrix will show here.' : 'Published prices will show here.'}
          </Empty>}
    <Pager resource={resource} pages={pages} setPages={setPages} label={kind === 'history' ? 'changes' : 'versions'} />

    {version && <Dialog title="Published prices" size="lg" className="matrix-dialog" close={() => setVersion(null)}>
      <ErrorNotice error={detail.error} retry={detail.reload} />
      {detail.loading ? <Loading /> : detail.data && <>
        <FactList supplier={detail.data.supplier?.name || '—'} method={detail.data.method?.label || '—'}
          currency={detail.data.content.currency} />
        <MatrixDefinition content={detail.data.content} />
      </>}
    </Dialog>}
  </>
}
