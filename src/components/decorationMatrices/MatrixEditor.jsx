import { useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { chargeIdFromName, chargeName, chargeTypes, occurrenceLabels, quantityBasisLabels } from '../../utils/decorationRules'
import { Action, Dialog, Field, SaveFooter } from '../workspace/Elements'
import { ConflictReview, ReferenceSelect } from '../workspace/RecordTools'
import { MAX_CHARGES, MAX_ROWS, blankContent, checkForm, newCharge, newRow, toContent, toForm } from './matrixForm'
import { chargeIcons } from './chargeIcons'

const chargeHints = {
  color: 'Per-piece price by quantity and number of colors.',
  stitch: 'Per-piece price by quantity and stitch count.',
  setup: 'A one-off fee per design, location, batch or order.',
  extra: 'A per-piece add-on, like a rush or fold-and-bag fee.',
}

function Step({ number, children }) {
  return <legend><span className="matrix-step" aria-hidden="true">{number}</span>{children}</legend>
}

/** Create a decoration matrix, or edit one when `matrix` is passed. Always saves a draft. */
export function MatrixEditor({ base, matrix, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [initial] = useState(() => toForm(matrix?.content || blankContent))
  const [form, setForm] = useState(initial)
  const [revision, setRevision] = useState(matrix?.revision)
  const [problem, setProblem] = useState('')
  const locked = mutation.pending || mutation.uncertain

  function change(patch) {
    setForm(current => ({ ...current, ...patch }))
    setProblem('')
  }
  function changeCharge(key, patch) {
    change({ charges: form.charges.map(charge => (charge.key === key ? { ...charge, ...patch } : charge)) })
  }

  async function submit(event) {
    event.preventDefault()
    const found = checkForm(form)
    if (found) {
      setProblem(found)
      return
    }
    const content = toContent(form)
    const result = matrix
      ? await mutation.run('patch', `${base}/${matrix.id}`, { expectedRevision: revision, content })
      : await mutation.run('post', base, { content })
    if (result) saved(result.data)
  }

  const full = form.charges.length >= MAX_CHARGES

  return <Dialog title={matrix ? 'Edit decoration matrix' : 'New decoration matrix'} size="lg" className="matrix-dialog"
    description="Set what a decorator charges. You can save now and finish later."
    close={close} locked={locked} hasUnsavedChanges={form !== initial || mutation.uncertain}>
    <form onSubmit={submit} className="matrix-form">
      <fieldset className="matrix-form-section" disabled={locked}>
        <Step number={1}>Basics</Step>
        <Field label="Name" required maxLength={120} value={form.name} placeholder="e.g. Screen print – Acme Decorators"
          onChange={event => change({ name: event.target.value })} />
        <div className="matrix-form-pair">
          <ReferenceSelect compact label="Decorator"
            path={workspace.can('suppliers.view') ? `${workspace.base}/suppliers` : null}
            value={form.supplierId} onChange={value => change({ supplierId: value || null })}
            emptyLabel="Choose later"
            filter={item => item.capabilities?.some(value => ['supplier', 'decorator'].includes(value))} />
          <ReferenceSelect compact label="Decoration method"
            path={`${workspace.base}/master-data/decoration_method`}
            value={form.methodId} onChange={value => change({ methodId: value || null })}
            emptyLabel="Choose later" />
        </div>
      </fieldset>

      <fieldset className="matrix-form-section" disabled={locked}>
        <Step number={2}>Charges</Step>
        {form.charges.length === 0 && <p className="muted matrix-form-hint">
          Add the charges this decorator has. Most matrices have one price table and a setup charge.
        </p>}

        {form.charges.map(charge => <ChargeCard key={charge.key} charge={charge} currency={form.currency}
          change={patch => changeCharge(charge.key, patch)}
          remove={() => change({ charges: form.charges.filter(item => item.key !== charge.key) })} />)}

        <div className="matrix-add">
          <p className="matrix-add-label">{form.charges.length ? 'Add another charge' : 'Add a charge'}</p>
          <div className="matrix-add-grid">
            {Object.entries(chargeTypes).map(([type, labels]) => {
              const Icon = chargeIcons[type] || Plus
              return <button key={type} type="button" className="matrix-add-option" disabled={full}
                aria-label={`Add ${labels.title.toLowerCase()}`}
                onClick={() => change({ charges: [...form.charges, newCharge(type, form.charges)] })}>
                <span className="matrix-charge-icon" aria-hidden="true"><Icon size={16} /></span>
                <span>
                  <strong>{labels.title}</strong>
                  <small>{chargeHints[type]}</small>
                </span>
              </button>
            })}
          </div>
        </div>
        {full && <p className="muted matrix-form-hint">A matrix can have up to {MAX_CHARGES} charges.</p>}
      </fieldset>

      {problem && <p className="field-error matrix-form-problem" role="alert">{problem}</p>}
      {matrix && <ConflictReview error={mutation.error} path={`${base}/${matrix.id}`}
        values={{ Name: form.name, Charges: form.charges.length }}
        project={current => ({ Name: current.content?.name, Charges: current.content?.rules?.length })}
        onReview={current => setRevision(current.revision)} />}
      <SaveFooter mutation={mutation} close={close} label="Save" />
    </form>
  </Dialog>
}

function ChargeCard({ charge, currency, change, remove }) {
  const labels = chargeTypes[charge.type]
  const setup = charge.type === 'setup'
  const basisOptions = setup ? occurrenceLabels : quantityBasisLabels

  const Icon = chargeIcons[charge.type] || Plus

  return <section className="panel matrix-charge" aria-label={labels.title}>
    <header className="matrix-charge-head">
      <span className="matrix-charge-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="matrix-charge-title"><h3>{labels.title}</h3></div>
      <Action variant="text-button" className="matrix-remove" onClick={remove}>
        <Trash2 size={15} aria-hidden="true" />Remove
      </Action>
    </header>

    <div className="matrix-form-pair">
      <Field label="Charge name" required maxLength={64} value={charge.id ? chargeName(charge.id) : ''}
        onChange={event => change({ id: chargeIdFromName(event.target.value) })} />
      <Field label={setup ? 'How often it’s charged' : 'Which pieces are charged'} value={charge.basis}
        onChange={event => change({ basis: event.target.value })}>
        <option value="">Choose later</option>
        {Object.entries(basisOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Field>
    </div>

    {labels.unit
      ? <PriceRows charge={charge} unit={labels.unit} currency={currency} change={change} />
      : <div className="matrix-form-pair">
          <RateField label={`Your cost (${currency})`} value={charge.cost} onChange={cost => change({ cost })} />
          <RateField label={`Client price (${currency})`} value={charge.sale} onChange={sale => change({ sale })} />
        </div>}
  </section>
}

function RateField({ label, value, onChange }) {
  return <Field label={label} inputMode="decimal" placeholder="0.00" value={value}
    onChange={event => onChange(cleanRate(event.target.value))} />
}

/** One row per price break: a quantity range, a colors/stitches range, and the price per piece. */
function PriceRows({ charge, unit, currency, change }) {
  const rows = charge.rows
  const lower = unit.toLowerCase()
  function changeRow(key, patch) {
    change({ rows: rows.map(row => (row.key === key ? { ...row, ...patch } : row)) })
  }

  return <div className="matrix-rows">
    <p className="muted matrix-form-hint">
      One row per price. Leave the second box empty for “and up”. Prices are per piece.
    </p>
    {rows.length > 0 && <div className="matrix-grid-rows" role="group" aria-label="Price rows">
      <div className="matrix-row matrix-row-head" aria-hidden="true">
        <span>Quantity</span>
        <span>{unit}</span>
        <span>Your cost</span>
        <span>Client price</span>
        <span />
      </div>
      {rows.map((row, index) => {
        const n = index + 1
        const number = (field, label, placeholder) => <input inputMode="numeric" placeholder={placeholder}
          aria-label={`Row ${n}: ${label}`} value={row[field]}
          onChange={event => changeRow(row.key, { [field]: event.target.value.replace(/\D/g, '').slice(0, 7) })} />
        // "From" and "to" sit in one box so each range reads as a single thing: 1 – 99.
        const range = (from, to, label) => <div className="matrix-range">
          {number(from, `${label} from`, '1')}
          <span aria-hidden="true">–</span>
          {number(to, `${label} to`, 'up')}
        </div>
        const rate = (field, label) => <div className="matrix-money">
          <span aria-hidden="true">{currency === 'USD' ? '$' : currency}</span>
          <input inputMode="decimal" aria-label={`Row ${n}: ${label}`} placeholder="0.00"
            value={row[field]} onChange={event => changeRow(row.key, { [field]: cleanRate(event.target.value) })} />
        </div>
        return <div className="matrix-row" key={row.key}>
          {range('qtyFrom', 'qtyTo', 'quantity')}
          {range('unitFrom', 'unitTo', lower)}
          {row.offered
            ? <>{rate('cost', 'your cost')}{rate('sale', 'client price')}</>
            // Rows saved as "not offered" stay that way until the user gives them a price.
            : <p className="matrix-not-offered">
                Not offered · <button type="button" className="app-link" onClick={() => changeRow(row.key, { offered: true })}>Set a price</button>
              </p>}
          <button type="button" className="matrix-row-remove" aria-label={`Remove row ${n}`} title="Remove row"
            onClick={() => change({ rows: rows.filter(item => item.key !== row.key) })}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      })}
    </div>}
    <Action variant="secondary" disabled={rows.length >= MAX_ROWS}
      onClick={() => change({ rows: [...rows, newRow(rows, charge.type)] })}>
      <Plus size={15} aria-hidden="true" />Add row
    </Action>
  </div>
}

// Digits and one decimal point only, so the field never holds "1,25" or "$5".
function cleanRate(value) {
  const [whole, ...rest] = value.replace(/[^0-9.]/g, '').split('.')
  return rest.length ? `${whole}.${rest.join('').slice(0, 6)}` : whole
}
