import { useState } from 'react'
import { AlertTriangle, Calculator, Info, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { goodsPricingPaths, loadPricingChoices, reviewGoodsPricing, saveGoodsPricingRequest } from '../../../api/projects'
import { Action, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { ProjectProducts } from '../ProjectProducts'
import { HistoryPanel } from './HistoryPanel'
import { PricedLinesTable } from './PricedLinesTable'

const MAX_LINES = 20 // The API prices up to 20 products per request.

/** Step 1: add the products the client needs, then work out and save their sale prices. */
export function GoodsPricingStep({ reference, project, lines, goods, canEdit, saved, linesResource, productsChanged }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [editing, setEditing] = useState(false)
  const [choices, setChoices] = useState({}) // productId -> [{ key, label, pricing }]
  const [picked, setPicked] = useState({}) // lineId -> choice key
  const [review, setReview] = useState(null) // { body, result }
  const [busy, setBusy] = useState('') // '' | 'loading' | 'calculating'
  const [error, setError] = useState(null)

  const items = lines.items
  const savedRevision = goods.revision
  const tooMany = items.length > MAX_LINES

  async function startPricing() {
    setEditing(true)
    setReview(null)
    setError(null)
    setBusy('loading')
    try {
      const productIds = [...new Set(items.map(line => line.productId))]
      const lists = await Promise.all(productIds.map(id => loadPricingChoices(workspace.base, id)))
      const byProduct = Object.fromEntries(productIds.map((id, index) => [id, lists[index]]))
      // Pre-select the schedule used last time, otherwise the first one available.
      const previous = Object.fromEntries((savedRevision?.items || []).map(item => [item.lineId, item.pricingVersionId]))
      const nextPicked = {}
      for (const line of items) {
        const options = byProduct[line.productId] || []
        const match = options.find(option => option.pricing.versionId === previous[line._id])
        nextPicked[line._id] = (match || options[0])?.key || ''
      }
      setChoices(byProduct)
      setPicked(nextPicked)
      setBusy('')
      // Nothing to choose? Calculate straight away.
      const everyLineHasOne = items.every(line => (byProduct[line.productId] || []).length === 1)
      if (everyLineHasOne && !tooMany) await calculate(byProduct, nextPicked)
    } catch (problem) {
      setError(problem)
      setBusy('')
    }
  }

  async function calculate(currentChoices = choices, currentPicked = picked) {
    setBusy('calculating')
    setError(null)
    setReview(null)
    const body = {
      expectedProjectRevision: project.revision,
      expectedPricingRevision: goods.pricingRevision,
      expectedSetRevision: lines.setRevision,
      asOf: new Date().toISOString(),
      lines: items.map(line => ({
        lineId: line._id,
        expectedLineRevision: line.revision,
        pricing: (currentChoices[line.productId] || []).find(option => option.key === currentPicked[line._id])?.pricing,
      })),
    }
    try {
      const result = await reviewGoodsPricing(workspace.base, reference, body)
      setReview({ body, result })
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy('')
    }
  }

  async function save() {
    const response = await mutation.run(...saveGoodsPricingRequest(workspace.base, reference, review.body, review.result.reviewDigest))
    if (response) {
      setEditing(false)
      setReview(null)
      saved('Product prices saved.')
    }
  }

  function pick(lineId, key) {
    setPicked(current => ({ ...current, [lineId]: key }))
    setReview(null)
  }

  const missingSchedule = items.some(line => !picked[line._id])

  // Products are managed right here. They lock while prices are being worked out,
  // so the calculation always matches the list on screen.
  const products = <ProjectProducts embedded reference={reference} lines={linesResource} onChanged={productsChanged} readOnly={editing} />

  if (!items.length) return <section className="quote-step" aria-label="Products and prices">{products}</section>

  return <section className="quote-step" aria-label="Products and prices">
    {products}
    <div className="quote-step-head quote-step-divider">
      <div>
        <h2>Prices</h2>
        <p className="muted">Prices come from each product’s current price schedule. Check them, then save.</p>
      </div>
      {canEdit && !editing && <Action onClick={startPricing} disabled={tooMany}>
        <Calculator size={16} aria-hidden="true" />{savedRevision ? 'Update prices' : 'Price products'}
      </Action>}
    </div>

    {tooMany && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>This project has {items.length} products. Prices can be worked out for up to {MAX_LINES} products at a time.</p></div>}
    {!editing && goods.draftComparison === 'changed' && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>The project or its products changed after these prices were saved. Click “Update prices” before making the quote.</p></div>}

    <ErrorNotice error={error} retry={editing ? () => calculate() : undefined} />

    {!editing && (savedRevision
      ? <PricedLinesTable items={savedRevision.items} />
      : <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>No prices saved yet. Click “Price products” to start.</p></div>)}

    {editing && busy === 'loading' && <ListSkeleton variant="list" label="Finding price schedules…" />}
    {editing && busy !== 'loading' && <>
      <PricedLinesTable
        items={review ? review.result.items : items.map(line => ({ ...line, lineId: line._id, blockers: [] }))}
        scheduleCell={item => <ScheduleSelect options={choices[item.productId || item.catalog?.productId] || []}
          value={picked[item.lineId] || ''} disabled={busy === 'calculating' || mutation.pending}
          onChange={key => pick(item.lineId, key)} />} />
      {review && !review.result.reviewDigest && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>Some products can’t be priced yet. Fix the problems shown in red, then calculate again.</p></div>}
      <ErrorNotice error={mutation.error} />
      <div className="quote-step-actions">
        <Action variant="secondary" onClick={() => { setEditing(false); setReview(null); mutation.reset() }} disabled={mutation.pending}>Cancel</Action>
        <Action variant="secondary" onClick={() => calculate()} disabled={busy === 'calculating' || missingSchedule || mutation.pending}>
          <Calculator size={16} aria-hidden="true" />{busy === 'calculating' ? 'Calculating…' : 'Calculate'}
        </Action>
        <Action onClick={save} disabled={!review?.result.reviewDigest || mutation.pending}>
          <Save size={16} aria-hidden="true" />{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save prices'}
        </Action>
      </div>
    </>}

    {savedRevision && <HistoryPanel path={goodsPricingPaths(workspace.base, reference).history} title="Price history"
      describe={item => `Version ${item.pricingRevision}`} />}
  </section>
}

function ScheduleSelect({ options, value, onChange, disabled }) {
  if (!options.length) return <span className="quote-problem">No current price schedule. Publish one on the product.</span>
  if (options.length === 1) return <span>{options[0].label}</span>
  return <Field label="Price schedule" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
  </Field>
}
