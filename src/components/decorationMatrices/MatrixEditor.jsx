import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Info, Plus, Trash2, Undo2 } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { basisLabels, chargeIdFromName, chargeName, chargeTypes, projectBasis } from '../../utils/decorationRules'
import { Action, Dialog, Field, SaveFooter } from '../workspace/Elements'
import { ConflictReview, ReferenceSelect } from '../workspace/RecordTools'
import { MAX_CHARGES, cleanRate, newCharge, scaleCharge, tableHints, targets } from './matrixForm'
import { PriceGridEditor, PriceListEditor } from './PriceGridEditor'
import { useMatrixDraft } from './useMatrixDraft'
import { chargeIcons } from './chargeIcons'
import '../../styles/decoration-matrices.css'

const chargeHints = {
  color: 'Per-piece price by quantity and number of colors.',
  stitch: 'Per-piece price by quantity and stitch count.',
  setup: 'A one-off fee per design, location, batch or order.',
  extra: 'A per-piece add-on, like a rush or fold-and-bag fee.',
}
const isTable = charge => Boolean(chargeTypes[charge.type].unit)

/**
 * Create a decoration matrix in a pop-up, or edit one when `matrix` is passed.
 *   publish  opened from a project: the prices are checked, saved and published in one go,
 *            so the project can use them right away. Otherwise only a draft is saved.
 *   intro    what the user should do here, shown above the form
 */
export function MatrixEditor({ base, matrix, publish = false, intro, close, saved }) {
  const draft = useMatrixDraft({ base, matrix, forProjects: publish })
  const { mutation, target } = draft

  async function submit(event) {
    event.preventDefault()
    const result = await draft.save()
    if (result) saved(result)
  }

  // On top of a project a pop-up message would cover the save button, so it is shown above it.
  const serverProblem = publish && mutation.error
    ? [mutation.error.message, ...(mutation.error.fields || []).map(field => field.message)].filter(Boolean).join(' ') : ''

  const words = publish
    ? {
        title: matrix ? `Price of ${matrix.content.name}` : 'New logo method',
        description: 'You can use these prices as soon as you save. Quotes you already made don’t change.',
        save: 'Save and use',
      }
    : {
        title: matrix ? 'Edit decoration matrix' : 'New decoration matrix',
        description: 'Set what a decorator charges. You can save now and finish later.',
        save: 'Save',
      }

  return <Dialog title={words.title} size="lg" className="matrix-dialog"
    description={words.description}
    close={close} locked={draft.locked} hasUnsavedChanges={draft.dirty || mutation.uncertain}>
    <form onSubmit={submit} className="matrix-form" noValidate>
      <div className="matrix-form-body">
        <MatrixFields draft={draft} intro={intro} />
      </div>
      <MatrixNotice draft={draft} />
      {serverProblem && <p className="field-error matrix-form-problem" role="alert">{serverProblem}</p>}
      {target && <MatrixConflict base={base} draft={draft} />}
      <SaveFooter mutation={publish ? { ...mutation, error: null } : mutation} close={close} label={words.save} />
    </form>
  </Dialog>
}

/** Shown when someone else saved the matrix while it was being edited here. */
export function MatrixConflict({ base, draft }) {
  const { form, mutation, target } = draft
  return <ConflictReview error={mutation.error} path={`${base}/${target.id}`}
    values={{ Name: form.name, Charges: form.charges.length }}
    project={current => ({ Name: current.content?.name, Charges: current.content?.rules?.length })}
    onReview={draft.review} />
}

/** What the last big change did ("Removed quantity 50–99."), with Undo. */
export function MatrixNotice({ draft }) {
  if (!draft.notice) return null
  return <p className="matrix-notice" role="status">
    {draft.notice.text}
    <Action variant="text-button" onClick={draft.undo}><Undo2 size={15} aria-hidden="true" />Undo</Action>
  </p>
}

/**
 * The matrix form itself: the basics, then one card per price table, then the setup
 * and extra charges. Used inside the pop-up editor and on the matrix page.
 */
export function MatrixFields({ draft, intro }) {
  const workspace = useWorkspace()
  const body = useRef(null)
  const { form, change, changeCharge, act, problems, locked, failed } = draft
  const full = form.charges.length >= MAX_CHARGES
  const tables = form.charges.filter(isTable)
  const others = form.charges.filter(charge => !isTable(charge))

  // A save that was stopped shows the first thing to fix.
  useEffect(() => {
    if (!failed) return
    const first = body.current?.querySelector('[aria-invalid="true"], [role="alert"]')
    first?.scrollIntoView({ block: 'center' })
    if (first?.matches('input')) first.focus()
  }, [failed])

  const remove = useCallback(charge => act(`Removed “${chargeName(charge.id)}”.`,
    current => ({ ...current, charges: current.charges.filter(item => item.key !== charge.key) })), [act])

  // Enter moves around the price table; it never saves the whole form by surprise.
  return <div ref={body} className="matrix-fields"
    onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}>
    {intro && <p className="matrix-intro"><Info size={17} aria-hidden="true" />{intro}</p>}

    <fieldset className="matrix-form-section matrix-basics" disabled={locked}>
      <Field label="Name" required maxLength={120} value={form.name} placeholder="e.g. Screen print – Acme Decorators"
        error={problems.get('name')} onChange={event => change({ name: event.target.value })} />
      <ReferenceSelect compact label="Decorator"
        path={workspace.can('suppliers.view') ? `${workspace.base}/suppliers` : null}
        value={form.supplierId} onChange={value => change({ supplierId: value || null })}
        emptyLabel="Choose later" error={problems.get('supplier')}
        filter={item => item.capabilities?.some(value => ['supplier', 'decorator'].includes(value))} />
      <ReferenceSelect compact label="Decoration method"
        path={`${workspace.base}/master-data/decoration_method`}
        value={form.methodId} onChange={value => change({ methodId: value || null })}
        emptyLabel="Choose later" error={problems.get('method')} />
    </fieldset>

    <fieldset className="matrix-form-section" disabled={locked}>
      {tables.map(charge => <TableCharge key={charge.key} charge={charge} currency={form.currency} problems={problems}
        changeCharge={changeCharge} act={act} remove={remove} />)}

      {others.length > 0 && <section className="panel matrix-charge" aria-label="Setup and extra charges">
        <header className="matrix-charge-head">
          <span className="matrix-charge-icon" aria-hidden="true"><chargeIcons.setup size={18} /></span>
          <div className="matrix-charge-title">
            <h3>Setup and extra charges</h3>
            <ul className="matrix-chips"><li>Added on top of the price table</li></ul>
          </div>
        </header>
        {others.map(charge => <FlatCharge key={charge.key} charge={charge} currency={form.currency} problems={problems}
          changeCharge={changeCharge} remove={remove} />)}
      </section>}

      <div className="matrix-add">
        <p className="matrix-add-label">{form.charges.length ? 'Add another charge' : 'What does this decorator charge? Pick one to start.'}</p>
        <div className={`matrix-add-grid${form.charges.length ? ' is-compact' : ''}`}>
          {Object.entries(chargeTypes).map(([type, labels]) => {
            const Icon = chargeIcons[type] || Plus
            return <button key={type} type="button" className="matrix-add-option" disabled={full}
              aria-label={`Add ${labels.title.toLowerCase()}`}
              onClick={() => change({ charges: [...form.charges, newCharge(type, form.charges)] })}>
              <span className="matrix-charge-icon" aria-hidden="true"><Icon size={16} /></span>
              <span>
                <strong>{labels.title}</strong>
                {!form.charges.length && <small>{chargeHints[type]}</small>}
              </span>
            </button>
          })}
        </div>
        {problems.get('charges') && <p className="field-error" role="alert">{problems.get('charges')}</p>}
      </div>
      {full && <p className="muted matrix-form-hint">A matrix can have up to {MAX_CHARGES} charges.</p>}
    </fieldset>
  </div>
}

function BasisField({ charge, problems, change }) {
  const setup = charge.type === 'setup'
  const options = basisLabels(charge.type)
  const forProjects = projectBasis(charge.type)
  return <Field label={setup ? 'How often it’s charged' : 'Which pieces are charged'} value={charge.basis}
    error={problems.get(targets.charge(charge, 'basis'))}
    hint={charge.basis !== forProjects ? `Projects can only use “${options[forProjects]}”.` : undefined}
    onChange={event => change(current => ({ ...current, basis: event.target.value }))}>
    <option value="">Choose later</option>
    {Object.entries(options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </Field>
}

function NameField({ charge, problems, change }) {
  return <Field label="Charge name" required maxLength={64} value={charge.id ? chargeName(charge.id) : ''}
    error={problems.get(targets.charge(charge, 'name'))}
    onChange={event => change(current => ({ ...current, id: chargeIdFromName(event.target.value) }))} />
}

/** One price table: the grid, what to look at, and the settings most people never change. */
const TableCharge = memo(function TableCharge({ charge, currency, problems, changeCharge, act, remove }) {
  const labels = chargeTypes[charge.type]
  const Icon = chargeIcons[charge.type] || Plus
  const change = update => changeCharge(charge.key, update)
  const actHere = (text, update) => act(text, form => ({ ...form, charges: form.charges.map(item => (item.key === charge.key ? update(item) : item)) }))
  const basis = basisLabels(charge.type)[charge.basis]
  const needsLook = !charge.basis || charge.basis !== projectBasis(charge.type)
  const settingsProblem = problems.get(targets.charge(charge, 'name')) || problems.get(targets.charge(charge, 'basis'))
  const [open, setOpen] = useState(needsLook)
  const [percent, setPercent] = useState('')
  const [which, setWhich] = useState('sale')

  // Problems inside the table are said once, under it; the boxes themselves are outlined.
  const inTable = [...problems].filter(([target]) => target.startsWith(`${charge.key}/`) && !/\/(name|basis)$/.test(target)).map(([, message]) => message)
  const tableProblems = [...new Set(inTable)].reverse()
  const hints = tableHints(charge)
  const Editor = charge.layout === 'list' ? PriceListEditor : PriceGridEditor
  const validPercent = /^-?\d{1,3}(\.\d{1,2})?$/.test(percent) && Number(percent) !== 0 && Number(percent) > -100

  return <section className="panel matrix-charge" aria-label={chargeName(charge.id)}>
    <header className="matrix-charge-head">
      <span className="matrix-charge-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="matrix-charge-title">
        <h3>{chargeName(charge.id)}</h3>
        <ul className="matrix-chips">
          <li>{labels.title}</li>
          <li className={basis ? undefined : 'is-warning'}>{basis || 'Pieces charged: not chosen'}</li>
        </ul>
      </div>
      <Action variant="text-button" className="matrix-remove" onClick={() => remove(charge)}>
        <Trash2 size={15} aria-hidden="true" />Remove
      </Action>
    </header>

    <Editor charge={charge} currency={currency} update={change} act={actHere} problems={problems} />
    {tableProblems.length > 0 && <p className="field-error matrix-table-problem" role="alert">
      {tableProblems[0]}{tableProblems.length > 1 ? ` (and ${tableProblems.length - 1} more)` : ''}
    </p>}
    {hints.length > 0 && !tableProblems.length && <ul className="matrix-hints">{hints.map(hint => <li key={hint}>{hint}</li>)}</ul>}

    <details className="matrix-advanced" open={open || Boolean(settingsProblem)} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary><ChevronRight size={16} aria-hidden="true" />Advanced options</summary>
      <div className="matrix-advanced-body">
        <div className="matrix-form-pair">
          <NameField charge={charge} problems={problems} change={change} />
          <BasisField charge={charge} problems={problems} change={change} />
        </div>
        <div className="matrix-scale">
          <Field label="Raise or lower" value={which} onChange={event => setWhich(event.target.value)}>
            <option value="sale">Client prices</option>
            <option value="cost">Your costs</option>
            <option value="both">Both</option>
          </Field>
          <Field label="By percent" inputMode="decimal" placeholder="e.g. 5 or -5" value={percent}
            hint="Use a minus to lower."
            onChange={event => setPercent(event.target.value.replace(/[^0-9.-]/g, '').slice(0, 7))} />
          <Action variant="secondary" disabled={!validPercent} onClick={() => {
            const fields = which === 'both' ? ['sale', 'cost'] : [which]
            const said = `${Number(percent) > 0 ? 'Raised' : 'Lowered'} ${which === 'both' ? 'all prices and costs' : which === 'sale' ? 'all client prices' : 'all costs'} in “${chargeName(charge.id)}” by ${Math.abs(Number(percent))}%. Check them before you save.`
            actHere(said, current => scaleCharge(current, fields, percent))
            setPercent('')
          }}>Apply to this table</Action>
        </div>
      </div>
    </details>
  </section>
})

/** A setup or extra charge is one line: its name, how it is charged, and the two prices. */
const FlatCharge = memo(function FlatCharge({ charge, currency, problems, changeCharge, remove }) {
  const change = update => changeCharge(charge.key, update)
  const rate = (field, label) => <Field label={`${label} (${currency})`} inputMode="decimal" placeholder="0.00" value={charge[field]}
    error={problems.get(targets.charge(charge, field))}
    onChange={event => change(current => ({ ...current, [field]: cleanRate(event.target.value) }))} />
  return <div className="matrix-flat-row" role="group" aria-label={`${chargeTypes[charge.type].title}: ${chargeName(charge.id)}`}>
    <NameField charge={charge} problems={problems} change={change} />
    <BasisField charge={charge} problems={problems} change={change} />
    {rate('cost', 'Your cost')}
    {rate('sale', 'Client price')}
    <Action variant="text-button" className="matrix-remove" onClick={() => remove(charge)}
      aria-label={`Remove ${chargeName(charge.id)}`}>
      <Trash2 size={15} aria-hidden="true" />Remove
    </Action>
  </div>
})
