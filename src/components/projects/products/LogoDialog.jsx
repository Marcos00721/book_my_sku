import { useEffect, useId, useRef, useState } from 'react'
import { Check, Minus, Plus, Shirt, TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { chargeName as ruleName, chargeTypes } from '../../../utils/decorationRules'
import { ReferenceEntryEditor } from '../../masterData/ReferenceEntryEditor'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'
import { formatMoney, sumMoney } from '../quote/money'
import { chargeName } from '../quote/quoteHelpers'
import { InlineError } from './InlineError'
import { countLabel, keepRules, logoCharges, methodProblem, needsPrice, orderedSelectionIds, printRules, rulesOf, startingMethod, startingRules } from './logoHelpers'
import { MethodPriceDialog } from './MethodPriceDialog'
import { optionName, pieces } from './productHelpers'
import { friendlyError, logoProblem, reviewLogos, saveReviewedLogos } from './quoteSaving'

// Up to this many choices are shown as buttons; longer lists become a dropdown.
const MAX_BUTTONS = 8

// Positions are stored as "decoration locations" in master data.
const positionCategory = { label: 'Logo positions', singular: 'position', article: 'a' }

/**
 * Put a logo on a product, or change one. The user picks where it goes and how many colors
 * it has; anything with only one possible answer is filled in. The cost follows every choice.
 *   logo     the logo being changed, or null for a new one
 *   others   the project's other logos; the server prices and saves all logos together
 *   choices  { options, locations } or null while loading
 */
export function LogoDialog({ reference, project, lines, line, decoration, logo, others, choices, choicesError, reloadChoices, updateProducts, close, saved }) {
  const name = line.catalog.productName
  return <Dialog title={logo ? 'Change logo' : 'Add a logo'} description={name} className="logo-dialog" close={close}>
    <ErrorNotice error={choicesError} retry={reloadChoices} />
    {choices
      ? <LogoForm {...{ reference, project, lines, line, decoration, logo, others, choices, reloadChoices, updateProducts, close, saved }} />
      : !choicesError && <ListSkeleton variant="list" label="Loading logo choices…" />}
  </Dialog>
}

function LogoForm({ reference, project, lines, line, decoration, logo, others, choices, reloadChoices, updateProducts, close, saved }) {
  const workspace = useWorkspace()
  const { options, locations } = choices
  const ordered = orderedSelectionIds(line)
  const [ids] = useState(() => ({ placementId: crypto.randomUUID(), designKey: crypto.randomUUID(), occurrenceId: crypto.randomUUID() }))
  const [locationId, setLocationId] = useState(logo?.locationId || (locations.length === 1 ? locations[0].id : ''))
  const [matrixId, setMatrixId] = useState(logo?.matrixId || startingMethod(options)?.matrixId || '')
  const [methodChoices, setMethodChoices] = useState(() => logo
    ? { runRuleId: logo.runRuleId, setupRuleId: logo.setupRuleId || '', extraRuleId: logo.extraRuleId || '' }
    : startingRules(startingMethod(options)))
  const [count, setCount] = useState(logo ? String(logo.parameter) : '1')
  const [selectionIds, setSelectionIds] = useState(() => logo?.selectionIds.length ? logo.selectionIds : ordered)
  const [choosingSizes, setChoosingSizes] = useState(() => Boolean(logo) && ordered.some(id => !logo.selectionIds.includes(id)))
  const [price, setPrice] = useState(null) // { key, review } or { key, error }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [showMissing, setShowMissing] = useState(false)
  const [opened, setOpened] = useState(null) // 'position' | { matrixId, intro } while adding or fixing one
  const updated = useRef(false)

  const option = options.find(item => item.matrixId === matrixId)
  const { runRuleId, setupRuleId, extraRuleId } = methodChoices
  const runRules = printRules(option)
  const setupRules = rulesOf(option, ['setup'])
  const extraRules = rulesOf(option, ['extra'])
  const runRule = runRules.find(rule => rule.id === runRuleId)
  const stitches = runRule?.type === 'stitch'
  const methodIssue = methodProblem(option)
  const canFix = workspace.owner && workspace.writesAllowed

  const missing = !locationId ? 'Choose where the logo goes.'
    : !option ? 'Choose how the logo is applied.'
      : !runRule ? 'Choose how it is priced.'
        : !(Number(count) >= 1) ? (stitches ? 'Enter the number of stitches.' : 'Enter the number of colors.')
          : !selectionIds.length ? 'Choose at least one size or color.' : ''
  const choice = missing ? null : {
    placementId: logo?.placementId || ids.placementId,
    designKey: logo?.designKey || ids.designKey,
    designRevision: logo?.designRevision || 1,
    lineId: line._id, selectionIds, matrixId, locationId, runRuleId,
    parameter: Number(count),
    extraRuleId: extraRuleId || undefined,
    setupRuleId: setupRuleId || undefined,
    occurrenceId: setupRuleId ? logo?.occurrenceId || ids.occurrenceId : undefined,
  }

  // The cost follows every change. Older answers are ignored.
  const request = choice && { base: workspace.base, reference, project, lines, decoration, logos: [...others, choice], choices }
  const key = choice ? JSON.stringify([choice, others, lines.setRevision, decoration.decorationRevision, options, locations]) : ''
  const latestRequest = useRef(null)
  useEffect(() => { latestRequest.current = request })
  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const review = await reviewLogos(latestRequest.current)
        if (!cancelled) setPrice({ key, review })
      } catch (failure) {
        if (cancelled) return
        if (failure.code !== 'LINE_SOURCE_CHANGED' || updated.current) return setPrice({ key, error: friendlyError(failure) })
        // A product changed in the catalog: bring it up to date, then this runs again.
        updated.current = true
        try {
          const changed = await updateProducts()
          if (!changed && !cancelled) setPrice({ key, error: friendlyError(failure) })
        } catch (updateFailure) {
          if (!cancelled) setPrice({ key, error: friendlyError(updateFailure) })
        }
      }
      return undefined
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [key, updateProducts])

  const current = price?.key === key ? price : null
  const review = current?.review
  const charges = choice && review ? logoCharges(review.result.components, choice.placementId) : []
  const blocked = review && !review.result.reviewDigest ? logoProblem(review, lines) : null
  const priceGap = blocked && needsPrice(charges) ? pricedFor(charges, count, stitches) : ''
  const total = charges.length ? sumMoney(charges.map(charge => charge.sale ?? null)) : null

  function chooseMethod(value) {
    setMatrixId(value)
    setMethodChoices(startingRules(options.find(item => item.matrixId === value)))
  }

  async function reloadAfter(change) {
    setOpened(null)
    const next = await reloadChoices()
    if (next) change(next)
  }

  // A method was added, or its prices were changed: choose it and fill in what is new.
  function chooseSaved(id) {
    return reloadAfter(next => {
      const after = next.options.find(item => item.matrixId === id)
      setMatrixId(after ? id : '')
      setMethodChoices(current => id === matrixId ? keepRules(current, option, after) : startingRules(after))
      setShowMissing(false)
    })
  }

  const fixPrice = intro => canFix ? () => setOpened({ matrixId, intro }) : null

  function toggleSelection(id) {
    setSelectionIds(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])
  }

  async function submit(event) {
    event.preventDefault()
    if (missing) return setShowMissing(true)
    if (!review?.result.reviewDigest) return undefined
    setSaving(true)
    setError(null)
    try {
      saved(await saveReviewedLogos({ base: workspace.base, reference, lines, review }), logo ? 'Logo updated.' : 'Logo added.')
    } catch (failure) {
      setError(friendlyError(failure))
      setSaving(false)
    }
    return undefined
  }

  const location = locations.find(item => item.id === locationId)
  const sizes = line.selections.filter(selection => selection.demandEach > 0)
  const chosenPieces = sizes.filter(selection => selectionIds.includes(selection.id)).reduce((sum, selection) => sum + selection.demandEach, 0)
  const countValid = Number(count) >= 1
  const changeCount = by => setCount(value => String(Math.max(1, Math.min(9999999, (Number(value) || 0) + by))))
  const addButton = (label, onClick) => canFix && <Action variant="text-button" className="logo-step-add" disabled={saving} onClick={onClick}>
    <Plus size={14} aria-hidden="true" />{label}
  </Action>
  const hasExtras = !methodIssue?.blocking && (setupRules.length > 0 || extraRules.length > 0)

  // The windows to add a position or a method stay outside this form: saving one of them
  // must not press "Add logo".
  return <>
  <form className="logo-form" onSubmit={submit} noValidate>
    <div className="logo-layout">
      <div className="logo-steps">
        <Step number={1} title="Where does it go?" done={Boolean(location)} action={addButton('New position', () => setOpened('position'))}>
          <Choices label="Where does it go?" shortLabel="Position" name="logo-position" value={locationId} onChange={setLocationId} disabled={saving}
            items={locations.map(item => ({ id: item.id, label: item.label }))} placeholder="Choose a position" />
          {!locations.length && <p className="logo-step-empty">{canFix ? 'No positions yet. Click “New position” to add one, such as Front or Left sleeve.' : 'No positions are set up yet. Ask your workspace owner to add one.'}</p>}
        </Step>

        <Step number={2} title="How is it applied?" done={Boolean(option && runRule)} action={addButton('New method', () => setOpened({ matrixId: null }))}>
          <Choices cards label="How is it applied?" shortLabel="Method" name="logo-method" value={matrixId} onChange={chooseMethod} disabled={saving}
            items={options.map(item => ({ id: item.matrixId, label: item.name, detail: printRules(item).length ? [item.method?.label, item.decorator?.name].filter(Boolean).join(' · ') : 'Needs a price' }))}
            placeholder="Choose a method" />
          {!options.length && <p className="logo-step-empty is-warning">{canFix
            ? 'No logo prices are set up yet. Click “New method” to add your first one.'
            : 'No logo prices are set up yet. Ask your workspace owner to add one.'}</p>}
          {methodIssue && <PriceProblem text={methodIssue.text} blocking={methodIssue.blocking} label="Fix the price" onFix={fixPrice(methodIssue.fix)} disabled={saving} />}
          {runRules.length > 1 && <Choices sub label="Priced by" shortLabel="Priced by" name="logo-pricing" value={runRuleId} disabled={saving}
            onChange={value => setMethodChoices(current => ({ ...current, runRuleId: value }))}
            items={runRules.map(rule => ({ id: rule.id, label: ruleName(rule.id), detail: chargeTypes[rule.type].short }))} placeholder="Choose how it is priced" />}
        </Step>

        {runRule && <Step number={3} title="Logo details" done={countValid}>
          <div className={hasExtras ? 'logo-details has-extras' : 'logo-details'}>
            <CountInput label={stitches ? 'Number of stitches' : 'How many colors in the logo?'} stepper={!stitches}
              hint={stitches ? 'Your decorator can tell you this from the logo file.' : 'Count each ink color.'}
              value={count} disabled={saving} onChange={setCount} step={changeCount} />
            {hasExtras && <div className="logo-extras">
              {setupRules.length === 1
                ? <label className="quote-check logo-toggle"><input type="checkbox" checked={Boolean(setupRuleId)} disabled={saving}
                    onChange={event => setMethodChoices(current => ({ ...current, setupRuleId: event.target.checked ? setupRules[0].id : '' }))} />
                    <span>Add the one-time setup fee</span></label>
                : setupRules.length > 1 && <Field label="Setup fee" value={setupRuleId} disabled={saving}
                    onChange={event => setMethodChoices(current => ({ ...current, setupRuleId: event.target.value }))}>
                    <option value="">No setup fee</option>
                    {setupRules.map(rule => <option key={rule.id} value={rule.id}>{ruleName(rule.id)}</option>)}
                  </Field>}
              {extraRules.length > 0 && <Field label="Extra charge" value={extraRuleId} disabled={saving} hint="Optional"
                onChange={event => setMethodChoices(current => ({ ...current, extraRuleId: event.target.value }))}>
                <option value="">No extra charge</option>
                {extraRules.map(rule => <option key={rule.id} value={rule.id}>{ruleName(rule.id)}</option>)}
              </Field>}
            </div>}
          </div>
        </Step>}

        {ordered.length > 1 && <Step number={runRule ? 4 : 3} title="Which sizes and colors?" done={selectionIds.length > 0}>
          {choosingSizes
            ? <fieldset className="logo-sizes" disabled={saving}>
                <legend className="sr-only">Which ones get the logo?</legend>
                {sizes.map(selection => <label key={selection.id} className={selectionIds.includes(selection.id) ? 'is-checked' : ''}>
                  <input type="checkbox" checked={selectionIds.includes(selection.id)} onChange={() => toggleSelection(selection.id)} />
                  <span>{optionName(selection.display?.tuple || [])} <small>{pieces(selection.demandEach)}</small></span>
                </label>)}
              </fieldset>
            : <p className="logo-all-sizes">
                <Check size={15} aria-hidden="true" /><span>On every size and color.</span>
                <Action variant="text-button" disabled={saving} onClick={() => setChoosingSizes(true)}>Choose only some</Action>
              </p>}
        </Step>}
      </div>

      <aside className="logo-summary" aria-label="This logo">
        <div className="logo-summary-head">
          <span className="logo-summary-icon" aria-hidden="true"><Shirt size={20} /></span>
          <div><strong>{line.catalog.productName}</strong>
            <small>{selectionIds.length ? `${pieces(chosenPieces)} get this logo` : 'No size or color chosen'}</small></div>
        </div>
        <dl className="logo-summary-facts">
          <div><dt>Position</dt><dd className={location ? '' : 'is-empty'}>{location?.label || 'Not chosen'}</dd></div>
          <div><dt>Method</dt><dd className={option ? '' : 'is-empty'}>{option?.name || 'Not chosen'}</dd></div>
          {runRule && <div><dt>{stitches ? 'Stitches' : 'Colors'}</dt><dd className={countValid ? '' : 'is-empty'}>{countValid ? countLabel(count, runRule.type) : 'Not entered'}</dd></div>}
        </dl>

        {priceGap && <PriceProblem text={`There is no price yet for ${priceGap}.`} blocking label="Add the price" disabled={saving}
          onFix={fixPrice(`Add a client price for ${priceGap}, then save.`)} />}
        {!methodIssue?.blocking && !priceGap && <div className="logo-cost" aria-live="polite" aria-busy={Boolean(choice && !current)}>
          {missing ? <p className={showMissing ? 'field-error' : 'muted'} role={showMissing ? 'alert' : undefined}>{showMissing ? missing : 'The cost shows here as soon as the logo is filled in.'}</p>
            : !current ? <p className="muted">Working out the cost…</p>
              : current.error ? <p className="field-error" role="alert">{current.error.message}</p>
                : blocked ? <p className="field-error" role="alert">{blocked.message}</p>
                  : <dl>
                      {groupCharges(charges).map(charge => <div key={charge.name}>
                        <dt>{charge.name}{charge.detail && <small>{charge.detail}</small>}</dt><dd>{formatMoney(charge.amount)}</dd>
                      </div>)}
                      <div className="is-total"><dt>Logo total</dt><dd>{formatMoney(total)}</dd></div>
                    </dl>}
        </div>}
      </aside>
    </div>

    <InlineError error={error} />
    <div className="dialog-footer">
      {/* On a phone the cost is below the fold, so the total also sits beside the buttons. */}
      {total !== null && !missing && !blocked && !priceGap && <span className="logo-footer-total" aria-hidden="true">Total <strong>{formatMoney(total)}</strong></span>}
      <Action variant="secondary" onClick={close} disabled={saving}>Cancel</Action>
      <Action type="submit" disabled={saving || Boolean(methodIssue?.blocking) || (!missing && !review?.result.reviewDigest)}>{saving ? 'Saving…' : logo ? 'Save logo' : 'Add logo'}</Action>
    </div>
  </form>

  {opened === 'position' && <ReferenceEntryEditor base={`${workspace.base}/master-data/decoration_location`} entry={{}} category={positionCategory}
    close={() => setOpened(null)} saved={entry => reloadAfter(() => { if (entry?.id) setLocationId(entry.id) })} />}
  {opened && opened !== 'position' && <MethodPriceDialog matrixId={opened.matrixId} intro={opened.intro}
    close={() => setOpened(null)} saved={method => chooseSaved(method.id)} />}
  </>
}

// One question of the window: its number (a tick once answered), its title and the answer.
function Step({ number, title, done, action, children }) {
  const id = useId()
  return <section className={done ? 'logo-step is-done' : 'logo-step'} aria-labelledby={id}>
    <header className="logo-step-head">
      <span className="logo-step-number" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : number}</span>
      <h3 id={id}>{title}</h3>
      {action}
    </header>
    {children}
  </section>
}

// A number box; for colors it has − and + beside it, because the answer is nearly always 1 to 6.
function CountInput({ label, hint, value, onChange, step, stepper, disabled }) {
  const id = useId()
  return <div className="logo-count">
    <label htmlFor={id}>{label}</label>
    <div className={stepper ? 'logo-stepper' : 'logo-stepper is-plain'}>
      {stepper && <button type="button" aria-label="One color fewer" disabled={disabled || Number(value) <= 1} onClick={() => step(-1)}><Minus size={15} aria-hidden="true" /></button>}
      <input id={id} inputMode="numeric" maxLength={7} value={value} disabled={disabled} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.target.value.replace(/\D/g, ''))} />
      {stepper && <button type="button" aria-label="One more color" disabled={disabled} onClick={() => step(1)}><Plus size={15} aria-hidden="true" /></button>}
    </div>
    <small id={`${id}-hint`}>{hint}</small>
  </div>
}

// A price that can't be used, with the button that solves it.
function PriceProblem({ text, blocking, label, onFix, disabled }) {
  return <div className={blocking ? 'product-message is-warning' : 'product-message'} role={blocking ? 'alert' : undefined}>
    {blocking && <TriangleAlert size={17} aria-hidden="true" />}
    <p>{text}{!onFix && ' Ask your workspace owner to fix it.'}</p>
    {onFix && <Action variant="secondary" disabled={disabled} onClick={onFix}>{label}</Action>}
  </div>
}

// A short list of choices as buttons; a long one as a dropdown. The step shows the question,
// so the buttons carry it only for screen readers. `cards` gives each choice room for a second line.
function Choices({ label, shortLabel, name, items, value, onChange, disabled, placeholder, cards = false, sub = false }) {
  if (!items.length) return null
  if (items.length > MAX_BUTTONS) {
    return <Field label={shortLabel} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {items.map(item => <option key={item.id} value={item.id}>{[item.label, item.detail].filter(Boolean).join(' · ')}</option>)}
    </Field>
  }
  return <fieldset className={`choice-buttons${cards ? ' is-cards' : ''}${sub ? ' is-sub' : ''}`} disabled={disabled}>
    <legend className={sub ? '' : 'sr-only'}>{label}</legend>
    {items.map(item => <label key={item.id} className={item.id === value ? 'is-checked' : ''}>
      <input type="radio" name={name} value={item.id} checked={item.id === value} onChange={() => onChange(item.id)} />
      <span>{item.label}{item.detail && <small>{item.detail}</small>}</span>
      {cards && <i className="choice-mark" aria-hidden="true">{item.id === value && <Check size={12} strokeWidth={3} />}</i>}
    </label>)}
  </fieldset>
}

// ---------- plain helpers ----------

// "250 pieces with 3 colors": what the price list has no price for.
function pricedFor(charges, count, stitches) {
  const gap = charges.find(charge => needsPrice([charge]))
  if (gap.type === 'setup') return 'the setup charge'
  if (gap.type === 'extra') return 'the extra charge'
  return `${pieces(gap.quantity)} with ${Number(count).toLocaleString()} ${stitches ? 'stitches' : Number(count) === 1 ? 'color' : 'colors'}`
}

// One line per kind of charge: the server prices every size and color on its own.
function groupCharges(charges) {
  const groups = new Map()
  for (const charge of charges) {
    const name = chargeName(charge)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(charge)
  }
  return [...groups].map(([name, list]) => {
    const quantity = list.reduce((sum, charge) => sum + (charge.quantity || 0), 0)
    const sameRate = list.every(charge => charge.saleRate === list[0].saleRate)
    return {
      name,
      amount: sumMoney(list.map(charge => charge.sale ?? null)),
      detail: list[0].type !== 'setup' && sameRate && list[0].saleRate ? `${pieces(quantity)} × ${formatMoney(list[0].saleRate)}` : '',
    }
  })
}
