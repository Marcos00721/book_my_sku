import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ArrowLeft, CircleCheck, Copy, Grid3x3, Plus, Save, Send, Undo2 } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { queryPath } from '../../services/workspace'
import { chargeName, describeChanges } from '../../utils/decorationRules'
import { Badge } from '../../components/common/Badge'
import { TextLink } from '../../components/common/TextLink'
import { askConfirm } from '../../components/common/confirm'
import { MatrixConflict, MatrixFields, MatrixNotice } from '../../components/decorationMatrices/MatrixEditor'
import { publishChecklist, toContent } from '../../components/decorationMatrices/matrixForm'
import { useMatrixDraft } from '../../components/decorationMatrices/useMatrixDraft'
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

const LIST = '/app/decoration-matrices'

function MatrixState({ matrix, changed = false }) {
  if (matrix.status === 'archived') return <Badge>Archived</Badge>
  if (!matrix.publishedVersion) return <Badge tone="warning">Draft</Badge>
  return changed ? <Badge tone="warning">Changes not published</Badge> : <Badge tone="success">Published</Badge>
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
  // The filter lives in the address, so coming back from a matrix shows the same list.
  const [params, setParams] = useSearchParams()
  const status = ['archived', 'all'].includes(params.get('show')) ? params.get('show') : 'active'
  const [pages, setPages] = useState([])
  const [find, setFind] = useState('')
  const [copying, setCopying] = useState(null)
  const resource = useResource(queryPath(base, { status, limit: 50, after: pages.at(-1) }))
  const items = resource.data?.items || []
  const wanted = find.trim().toLowerCase()
  const shown = wanted ? items.filter(matrix => matrix.content.name.toLowerCase().includes(wanted)) : items
  const morePages = pages.length > 0 || Boolean(resource.data?.next)
  const columns = ['Name', 'Priced by', 'Charges', 'Status', ...(workspace.writesAllowed ? ['Actions'] : [])]

  const createButton = workspace.writesAllowed && <Action onClick={() => navigate(`${LIST}/new`)}>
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
              setParams(value === 'active' ? {} : { show: value }, { replace: true })
              setPages([])
            }}>{label}</button>)}
        </div>
        {(items.length > 0 || wanted) && <Field label="Find by name" className="matrix-list-find" maxLength={120} value={find}
          placeholder="Type a name" hint={morePages ? 'Looks through this page of the list.' : undefined}
          onChange={event => setFind(event.target.value)} />}
      </div>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading
        ? <ListSkeleton label="Loading decoration matrices…" columns={columns} />
        : shown.length
          ? <div className="table-scroll">
              <table className="data-table matrix-list">
                <thead><tr>{columns.map(column =>
                  <th key={column}>{column === 'Actions' ? <span className="sr-only">Actions</span> : column}</th>)}</tr></thead>
                <tbody>
                  {shown.map(matrix => {
                    const rules = matrix.content.rules || []
                    const axes = [...new Set(rules.filter(rule => pricedBy[rule.type]).map(rule => pricedBy[rule.type]))]
                    const names = rules.map(rule => chargeName(rule.id)).join(', ')
                    return <tr key={matrix.id}>
                      <td>
                        <Link className="entity-link matrix-list-name" to={`${LIST}/${matrix.id}`}>
                          <span className="matrix-list-icon" aria-hidden="true"><Grid3x3 size={16} /></span>
                          {matrix.content.name}
                        </Link>
                      </td>
                      <td>{axes.length ? axes.join(', ') : <span className="muted">—</span>}</td>
                      <td className="matrix-list-charges" title={names || undefined}>
                        {rules.length ? names : <span className="muted">None yet</span>}
                      </td>
                      <td><MatrixState matrix={matrix} /></td>
                      {workspace.writesAllowed && <td className="matrix-list-actions">
                        <Action variant="text-button" onClick={() => setCopying(matrix)} aria-label={`Copy ${matrix.content.name}`}>
                          <Copy size={15} aria-hidden="true" />Copy
                        </Action>
                      </td>}
                    </tr>
                  })}
                </tbody>
              </table>
            </div>
          : !resource.error && (wanted
              ? <Empty title="No matrix with that name" icon={<Grid3x3 size={22} />}
                  action={<Action variant="secondary" onClick={() => setFind('')}>Clear the search</Action>}>
                  {morePages ? 'Nothing on this page of the list matches. Try the next page.' : 'Check the spelling, or clear the search to see them all.'}
                </Empty>
              : <Empty title={status === 'active' ? 'No decoration matrices yet' : 'Nothing here'}
                  icon={<Grid3x3 size={22} />} action={status === 'active' ? createButton : undefined}>
                  {status === 'active'
                    ? 'A matrix holds what one decorator charges for one method. Quotes take decoration prices from here.'
                    : 'No matrices match this filter.'}
                </Empty>)}
      <Pager resource={resource} pages={pages} setPages={setPages} label="matrices" />
    </section>
    {copying && <MatrixCommand base={base} matrix={copying} command="copy" close={() => setCopying(null)}
      saved={result => navigate(`${LIST}/${result.id}`)} />}
  </>
}

// ---------- One matrix ----------

export function DecorationMatrixDetailPage() {
  const workspace = useWorkspace()
  const { matrixId } = useParams()
  const base = `${workspace.base}/decoration-matrices`
  if (!workspace.owner || !workspace.can('master_data.view')) return <PermissionDenied />
  if (matrixId === 'new') return workspace.writesAllowed ? <MatrixPage base={base} matrix={null} /> : <PermissionDenied />
  return <MatrixRecord key={matrixId} base={base} id={matrixId} />
}

const savedWords = {
  draft: 'Saved as a draft.',
  published: 'Published. New quotes use these prices.',
}

function MatrixRecord({ base, id }) {
  const location = useLocation()
  const resource = useResource(`${base}/${id}`)
  const [tab, setTab] = useState('prices')
  const [flash, setFlash] = useState(location.state?.matrixSaved || null)

  if (resource.loading) return <Loading variant="detail" label="Loading decoration matrix…" backTo={LIST} backLabel="Back to decoration matrices" />
  if (resource.error) return <ErrorNotice error={resource.error} retry={resource.reload} />

  const matrix = resource.data
  // A new copy of the form after every save, so "changed" marks start again from what is saved.
  return <MatrixPage key={matrix.revision} base={base} matrix={matrix} tab={tab} setTab={setTab} flash={flash}
    afterSave={kind => {
      setFlash(kind)
      resource.reload()
    }} />
}

/** The matrix itself. The prices are edited right here; `matrix` is null for a new one. */
function MatrixPage({ base, matrix, tab = 'prices', setTab, flash, afterSave }) {
  const workspace = useWorkspace()
  const navigate = useNavigate()
  const draft = useMatrixDraft({ base, matrix })
  const [command, setCommand] = useState(null)
  const active = !matrix || matrix.status === 'active'
  const canEdit = workspace.writesAllowed && active
  const { dirty, locked } = draft
  useDraftGuard(canEdit && dirty)

  // What quotes use today, to tell saved-but-not-published changes apart.
  const live = useResource(matrix?.publishedVersion ? `${base}/${matrix.id}/versions/${matrix.publishedVersion}` : null)
  const liveContent = live.data?.content
  const waiting = liveContent ? describeChanges(liveContent, matrix.content) : []
  const changed = Boolean(liveContent) && JSON.stringify(liveContent) !== JSON.stringify(matrix.content)
  const todo = matrix ? publishChecklist(matrix.content) : []

  async function save(publish) {
    const result = await draft.save({
      publish,
      // Prices that quotes already use only change after a yes.
      confirm: publish && matrix?.publishedVersion ? () => {
        const lines = liveContent ? describeChanges(liveContent, toContent(draft.form)) : []
        return askConfirm({
          title: 'Publish these prices?',
          message: `${lines.length ? `${lines.join('. ')}. ` : ''}New quotes will use these prices. Quotes you already made keep the prices they were made with.`,
          confirmLabel: 'Publish',
          cancelLabel: 'Not yet',
        })
      } : null,
    })
    if (!result) return
    const kind = result.published ? 'published' : 'draft'
    if (matrix) afterSave(kind)
    else navigate(`${LIST}/${result.id}`, { replace: true, state: { matrixSaved: kind } })
  }

  const saveButtons = <>
    <Action variant="secondary" disabled={locked} onClick={() => save(false)}><Save size={16} aria-hidden="true" />Save draft</Action>
    <Action disabled={locked} onClick={() => save(true)}><Send size={16} aria-hidden="true" />Save and publish</Action>
  </>
  const actions = workspace.writesAllowed && <div className="actions">
    {!matrix
      ? saveButtons
      : canEdit && dirty
        ? <>
            <Action variant="text-button" disabled={locked} onClick={draft.reset}><Undo2 size={16} aria-hidden="true" />Discard changes</Action>
            {saveButtons}
          </>
        : <>
            <Action variant="text-button" onClick={() => setCommand('copy')}><Copy size={16} aria-hidden="true" />Copy</Action>
            <Action variant="text-button" onClick={() => setCommand(active ? 'archive' : 'restore')}>
              {active ? <Archive size={16} aria-hidden="true" /> : <ArchiveRestore size={16} aria-hidden="true" />}
              {active ? 'Archive' : 'Restore'}
            </Action>
            {canEdit && (!matrix.publishedVersion || changed) && <Action disabled={locked} onClick={() => save(true)}>
              <Send size={16} aria-hidden="true" />Publish
            </Action>}
          </>}
  </div>

  const statusHint = !matrix
    ? 'Set what a decorator charges. You can save a draft and finish later.'
    : !active
      ? 'Archived. Restore it to make changes or publish.'
      : dirty
        ? 'You have changes that are not saved yet.'
        : !matrix.publishedVersion
          ? `Not published yet, so quotes can’t use these prices.${todo.length ? ` Still needed: ${todo.join(' ')}` : ''}`
          : changed
            ? `Quotes still use the older prices until you publish.${waiting.length ? ` Waiting: ${waiting.slice(0, 3).join('; ')}${waiting.length > 3 ? '…' : ''}.` : ''}`
            : 'Quotes use these prices.'

  const feedback = <>
    {draft.problemCount > 0 && <p className="matrix-page-problem" role="status">
      Not saved. Fix the {draft.problemCount === 1 ? 'box' : `${draft.problemCount} things`} marked in red below.
    </p>}
    {!dirty && flash && draft.problemCount === 0 && <p className="matrix-page-saved" role="status">
      <CircleCheck size={16} aria-hidden="true" />{savedWords[flash]}
    </p>}
    <MatrixNotice draft={draft} />
  </>

  return <>
    <StickyPageChrome
      className="matrix-page"
      before={<TextLink to={LIST} className="back-link"><ArrowLeft size={16} aria-hidden="true" />Back to decoration matrices</TextLink>}
      title={matrix ? draft.form.name || matrix.content.name : 'New decoration matrix'}
      description={<span className="matrix-status-line">{matrix && <MatrixState matrix={matrix} changed={changed} />}{statusHint}</span>}
      actions={actions}
      meta={canEdit ? feedback : null}
      tabs={matrix ? {
        label: 'Matrix views', value: tab, onChange: setTab,
        items: [
          { value: 'prices', label: 'Prices' },
          { value: 'versions', label: 'Published versions' },
          { value: 'history', label: 'History' },
        ],
      } : undefined}>
      {tab !== 'prices'
        ? <MatrixEvidence key={`${tab}:${matrix.revision}`} path={`${base}/${matrix.id}`} kind={tab}
            publishedVersion={matrix.publishedVersion} />
        : canEdit
          ? <form className="matrix-form is-page" role="tabpanel" noValidate onSubmit={event => event.preventDefault()}>
              <MatrixFields draft={draft} />
              {draft.target && <MatrixConflict base={base} draft={draft} />}
              <ErrorNotice error={draft.mutation.error} />
            </form>
          : <div className="matrix-prices" role="tabpanel">
              <MatrixFacts content={matrix.content} />
              <MatrixDefinition content={matrix.content} />
            </div>}
    </StickyPageChrome>

    {command && <MatrixCommand base={base} matrix={matrix} command={command} close={() => setCommand(null)}
      saved={result => {
        setCommand(null)
        if (command === 'copy') navigate(`${LIST}/${result.id}`)
        else afterSave(null)
      }} />}
  </>
}

/** Decorator and method names for a matrix nobody can edit (the draft itself only stores their ids). */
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

// ---------- Copy / archive / restore ----------

const commandText = {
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
