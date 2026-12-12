import { useEffect, useState } from 'react'
import { AlertTriangle, Calculator, Info, RefreshCw, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { goodsPricingPaths, loadPricingChoices, reviewGoodsPricing, saveGoodsPricingRequest } from '../../../api/projects'
import { Action, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { useUnsavedChanges } from '../journey/journeyGuard'
import { HistoryPanel } from './HistoryPanel'
import { PricedLinesTable } from './PricedLinesTable'

const MAX_LINES = 20 // The API prices up to 20 products per request.

/**
 * Step 3: the sale price of each product, taken from the product's own pricing.
 * With nothing saved yet the prices are fetched as soon as the step opens,
 * so the user only has to check them and save.
 */
export function GoodsPricingStep({ reference, project, lines, goods, canEdit, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const items = lines.items
  const savedRevision = goods.revision
  const tooMany = items.length > MAX_LINES
  const autoStart = canEdit && !savedRevision && items.length > 0 && !tooMany
  const [editing, setEditing] = useState(autoStart)
  const [choices, setChoices] = useState({}) // productId -> [{ key, label, pricing }]
  const [picked, setPicked] = useState({}) // lineId -> choice key
  const [review, setReview] = useState(null) // { body, result }
  const [busy, setBusy] = useState(autoStart ? 'loading' : '') // '' | 'loading' | 'calculating'
  const [error, setError] = useState(null)
  // Prices fetched automatically can be fetched again, so leaving only asks
  // once the user has chosen different pricing and not saved it.
  const [chose, setChose] = useState(false)
  useUnsavedChanges(editing && chose)

  function startPricing() {
    setEditing(true)
    setReview(null)
    setError(null)
    setBusy('loading')
    loadAndCalculate({ cancelled: false })
  }

  // Find each product's pricing; when there is nothing to choose, calculate straight away.
  async function loadAndCalculate(control) {
    try {
      const productIds = [...new Set(items.map(line => line.productId))]
      const lists = await Promise.all(productIds.map(id => loadPricingChoices(workspace.base, id)))
      if (control.cancelled) return
      const byProduct = Object.fromEntries(productIds.map((id, index) => [id, lists[index]]))
      // Pre-select the pricing used last time, otherwise the first one available.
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
      if (!tooMany && items.every(line => nextPicked[line._id])) await calculate(byProduct, nextPicked, control)
    } catch (problem) {
      if (control.cancelled) return
      setError(problem)
      setBusy('')
    }
  }

  useEffect(() => {
    if (!autoStart) return undefined
    const control = { cancelled: false }
    loadAndCalculate(control)
    return () => { control.cancelled = true }
    // Runs once, when the step opens with no saved prices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function calculate(currentChoices = choices, currentPicked = picked, control = { cancelled: false }) {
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
      if (!control.cancelled) setReview({ body, result })
    } catch (problem) {
      if (!control.cancelled) setError(problem)
    } finally {
      if (!control.cancelled) setBusy('')
    }
  }

  async function save() {
    const response = await mutation.run(...saveGoodsPricingRequest(workspace.base, reference, review.body, review.result.reviewDigest))
    if (response) {
      setEditing(false)
      setReview(null)
      setChose(false)
      saved('Product prices saved.')
    }
  }

  // Choosing different pricing for a product recalculates right away.
  function pick(lineId, key) {
    const nextPicked = { ...picked, [lineId]: key }
    setPicked(nextPicked)
    setChose(true)
    setReview(null)
    if (items.every(line => nextPicked[line._id])) calculate(choices, nextPicked)
  }

  function cancel() {
    setEditing(false)
    setReview(null)
    setChose(false)
    mutation.reset()
  }

  if (!items.length) {
    return <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>Add products in step 2 first. Their prices appear here.</p></div>
  }

  const blocked = review && !review.result.reviewDigest

  return <section className="quote-step" aria-label="Product prices">
    <div className="quote-step-toolbar">
      <p className="quote-how">
        <Calculator size={16} aria-hidden="true" />
        <span>How it’s worked out: <strong>quantity × unit price = amount</strong> for each option. The amounts add up to the products subtotal.</span>
      </p>
      {canEdit && !editing && <Action variant={savedRevision ? 'secondary' : ''} onClick={startPricing} disabled={tooMany}>
        <RefreshCw size={16} aria-hidden="true" />{savedRevision ? 'Refresh prices' : 'Get prices'}
      </Action>}
    </div>

    {tooMany && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>This project has {items.length} products. Prices can be worked out for up to {MAX_LINES} products at a time.</p></div>}
    {!editing && goods.draftComparison === 'changed' && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Your products or project changed after these prices were saved. Click “Refresh prices” to update them.</p></div>}

    <ErrorNotice error={error} retry={editing ? () => calculate() : undefined} />

    {!editing && (savedRevision
      ? <PricedLinesTable items={savedRevision.items} />
      : <div className="quote-callout"><Info size={16} aria-hidden="true" />
          <p>{canEdit ? 'No prices saved yet. Click “Get prices” to fetch them from your product pricing.' : 'No prices saved yet.'}</p></div>)}

    {editing && busy === 'loading' && <ListSkeleton variant="list" label="Getting your prices…" />}
    {editing && busy !== 'loading' && <>
      <PricedLinesTable
        busy={busy === 'calculating'}
        items={review ? review.result.items : items.map(line => ({ ...line, lineId: line._id, blockers: [] }))}
        scheduleCell={item => <ScheduleSelect options={choices[item.productId || item.catalog?.productId] || []}
          value={picked[item.lineId] || ''} disabled={busy === 'calculating' || mutation.pending}
          onChange={key => pick(item.lineId, key)} />} />
      {busy === 'calculating' && <p className="muted quote-busy" role="status">Working out prices…</p>}
      {blocked && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>Some products can’t be priced yet. Fix the problems shown in red, then try again.</p>
        <Action variant="text-button" onClick={() => calculate()}>Try again</Action></div>}
      <ErrorNotice error={mutation.error} />
      <div className="quote-step-actions">
        {savedRevision && <Action variant="secondary" onClick={cancel} disabled={mutation.pending}>Cancel</Action>}
        <Action onClick={save} disabled={!review?.result.reviewDigest || busy === 'calculating' || mutation.pending}>
          <Save size={16} aria-hidden="true" />{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save prices'}
        </Action>
      </div>
    </>}

    {savedRevision && <HistoryPanel path={goodsPricingPaths(workspace.base, reference).history} title="Price history"
      describe={item => `Version ${item.pricingRevision}`} />}
  </section>
}

function ScheduleSelect({ options, value, onChange, disabled }) {
  if (!options.length) return <span className="quote-problem">This product has no current pricing. Add pricing on the product page.</span>
  if (options.length === 1) return <span>{options[0].label}</span>
  return <Field label="Pricing" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    {options.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
  </Field>
}
