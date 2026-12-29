import { useCallback, useEffect, useRef, useState } from 'react'
import { GripVertical, Lock, PackagePlus, Plus, ShieldAlert } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useDraftGuard } from '../../../hooks/useDraftGuard'
import { decorationPricingPaths, goodsPricingPaths, quoteDraftPaths, removeLine, reorderLines } from '../../../api/projects'
import { askConfirm } from '../../common/confirm'
import { Action, Dialog, Empty, ErrorNotice } from '../../workspace/Elements'
import { useUnsavedChanges } from '../journey/journeyGuard'
import { CombineStep } from '../quote/CombineStep'
import { isBlankDraft } from '../quote/quoteHelpers'
import { DecorationMockups } from '../quote/DecorationMockups'
import { HistoryPanel } from '../quote/HistoryPanel'
import { sumMoney } from '../quote/money'
import { LogoDialog } from './LogoDialog'
import { PriceDialog } from './PriceDialog'
import { ProductCard } from './ProductCard'
import { ProductPicker } from './ProductPicker'
import { SortableList } from './SortableList'
import { QuoteSoFar } from './QuoteSoFar'
import { chargeChoices, chargeMode, countLabel, currentLogos, logoAmount, logoCharges, logosOnQuote, orderedSelectionIds } from './logoHelpers'
import { buildOptions, estimateAmount, lineChanged, optionName, savedQuantities, totalQuantity } from './productHelpers'
import { QuoteProblem, friendlyError, loadLogoChoices, logoPricesOutdated, savePrices, saveLogos, saveQuantities, saveSubtotal, updateOutdatedLines } from './quoteSaving'
import { useProductCatalog } from './useProductCatalog'
import '../../../styles/project-products.css'

/**
 * The first screen of a project: pick products, type quantities, add logos, see the total.
 * Everything saves by itself: quantities and notes a moment after typing stops, the rest
 * straight away. "See the quote" works out the prices and opens the quote.
 *   lines, goods, decoration, draft   resources shared with the other steps
 *   refresh()                         reloads all of them quietly
 *   lock                              null, or { title, text, unlock, unlockLabel } when nothing can change
 *   keepStep()                        stay on this screen while its data changes
 */
export function ProductsStep({ reference, project, lines, goods, decoration, draft, canEdit, showPrices, missingAccess, lock, refresh, keepStep, notify, openQuote }) {
  const workspace = useWorkspace()
  const { base } = workspace
  const items = lines.data.items
  const readOnly = !canEdit || Boolean(lock)
  const [edits, setEdits] = useState({}) // lineId -> { quantities, note }: what is typed but not saved
  const [picks, setPicks] = useState({}) // lineId -> price list key, when a product has more than one
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState(null) // { message, lineId }
  const [error, setError] = useState(null)
  const [logoChoices, setLogoChoices] = useState({ data: null, error: null })
  // The lines the saved logos were made for: a logo on every size follows sizes added later.
  const [logoLines, setLogoLines] = useState(items)

  const canPrice = showPrices && workspace.can('products.view')
  const canSetPrices = workspace.owner && workspace.canViewCosts && workspace.canWrite('products.edit')
  const catalog = useProductCatalog(base, readOnly || !workspace.can('products.view') ? [] : items.map(line => line.productId), { prices: canPrice })
  const { entryFor, reload: reloadProduct } = catalog
  const productFor = useCallback(productId => entryFor(productId)?.product, [entryFor])

  const dirty = !readOnly && items.some(line => lineChanged(line, edits[line._id]))
  // Typing saves by itself. `auto.failedFor` holds the typed values a save couldn't store.
  const [auto, setAuto] = useState({ pending: false, saved: false, failedFor: null })
  const [blurs, setBlurs] = useState(0)
  const [asking, setAsking] = useState(false)
  const autosaving = useRef(null)
  const running = useRef(false)
  // A button pressed while typed values were being saved: { name, args }. It runs right after.
  const queued = useRef(null)
  // The latest lines and typed values, for saves that start or finish between two renders.
  const live = useRef({ lines: lines.data, edits, autosave: null })
  useUnsavedChanges(dirty)
  useDraftGuard(dirty)

  // ---------- What is on screen ----------

  const savedPrices = new Map((goods.data?.revision?.items || []).map(item => [item.lineId, item]))
  const pickChoice = (line, choices) => choices.find(choice => choice.key === picks[line._id])
    || choices.find(choice => choice.pricing.versionId === savedPrices.get(line._id)?.pricingVersionId) || choices[0]
  const choiceFor = line => pickChoice(line, entryFor(line.productId)?.choices || [])
  const quantitiesOf = line => edits[line._id]?.quantities || savedQuantities(line)

  const logosCurrent = Boolean(decoration.data?.latestRevisionId) && decoration.data.draftComparison !== 'changed'
  const components = decoration.data?.revision?.components || []
  const logos = currentLogos(decoration.data, items, logoLines)
  const charging = chargeChoices(components, draft.data?.revision?.treatments)

  const cards = items.map(line => {
    const entry = catalog.entries[line.productId]
    const choices = entry?.choices || []
    const choice = pickChoice(line, choices)
    const quantities = quantitiesOf(line)
    const changed = lineChanged(line, edits[line._id])
    return {
      line, entry, choices, choice, quantities,
      amount: productAmount({ line, entry, choice, quantities, saved: !changed && savedPrices.get(line._id), readOnly }),
      logos: logos.filter(logo => logo.lineId === line._id)
        .map(logo => describeLogo(logo, line, decoration.data.revision, logosCurrent && !changed)),
    }
  })
  const typedOverLogo = cards.some(card => card.logos.length && lineChanged(card.line, edits[card.line._id]))
  const logoPricesKnown = logos.length > 0 && logosCurrent && !typedOverLogo
  const withQuantity = cards.filter(card => card.amount.state !== 'empty')
  const goodsTotal = withQuantity.length ? sumMoney(withQuantity.map(card => card.amount.amount)) : null
  const logosTotal = logoPricesKnown ? logosOnQuote(components, charging) : null
  const missing = whatIsMissing(cards, canPrice)
  const pricesSaved = Boolean(goods.data?.latestRevisionId) && goods.data.draftComparison !== 'changed'

  // ---------- Saving ----------

  // Everything that talks to the server goes through here: one thing at a time, the
  // main button says what is happening, and the latest data is loaded when it fails.
  async function run(label, work) {
    if (running.current) return
    running.current = true
    keepStep()
    setBusy(label)
    setProblem(null)
    setError(null)
    try {
      await autosaving.current
      await work()
    } catch (failure) {
      const friendly = friendlyError(failure)
      if (friendly instanceof QuoteProblem) showProblem(friendly.message, friendly.lineId)
      else setError(failure)
      await refresh()
    } finally {
      running.current = false
      setBusy('')
    }
  }

  // Every button comes through here. One pressed while typed values are being saved
  // waits for that save, so it works with what was saved and not with what was on screen before.
  const actions = { seeQuote, saveAgain, handleRemove, handleReorder, openLogo, handleRemoveLogo }
  function press(name, ...args) {
    if (!autosaving.current) return actions[name](...args)
    queued.current = { name, args }
    setBusy('Saving…')
    return undefined
  }

  function resume({ name, args }) {
    setBusy('')
    actions[name](...args)
  }

  // Typed values are not saved behind an open question: its answer is about what is on screen.
  async function ask(options) {
    setAsking(true)
    try {
      return await askConfirm(options)
    } finally {
      setAsking(false)
    }
  }

  function showProblem(message, lineId = null) {
    setProblem({ message, lineId })
    if (lineId) showCard(lineId)
  }

  const shared = { base, reference, project, productFor, reloadProduct }

  // Save the typed quantities and notes. Returns the lines as they are now.
  async function saveTyped(updated) {
    let current = await saveQuantities({ ...shared, lines: live.current.lines, edits: live.current.edits, updated })
    current = await updateOutdatedLines({ ...shared, lines: current, updated })
    live.current = { ...live.current, lines: current, edits: {} }
    lines.accept(current)
    setEdits({})
    return current
  }

  // Save typed quantities and notes without locking anything: what is typed during the
  // save goes into the next one.
  async function autosave() {
    const { lines: before, edits: typed } = live.current
    keepStep()
    setAuto(current => ({ ...current, pending: true }))
    try {
      const current = await saveQuantities({ ...shared, lines: before, edits: typed })
      const untouched = now => Object.fromEntries(Object.entries(now).filter(([lineId, value]) => value !== typed[lineId]))
      live.current = { ...live.current, lines: current, edits: untouched(live.current.edits) }
      lines.accept(current)
      // The saved prices were worked out for the quantities before this save.
      if (goods.data?.latestRevisionId) goods.accept({ ...goods.data, draftComparison: 'changed' })
      if (decoration.data?.latestRevisionId) decoration.accept({ ...decoration.data, draftComparison: 'changed' })
      setEdits(untouched)
      // Keep the logo prices in step, so the total stays right. If that isn't possible yet, "See the quote" explains why.
      const next = currentLogos(decoration.data, current.items, logoLines)
      if (next.length && next.every(logo => logo.selectionIds.length)) await saveLogoPrices(current, next).catch(() => {})
      setAuto({ pending: false, saved: true, failedFor: null })
    } catch (failure) {
      const friendly = friendlyError(failure)
      if (friendly instanceof QuoteProblem) setProblem({ message: friendly.message, lineId: friendly.lineId })
      else setError(failure)
      // Some products may have been saved before the one that failed: show what the server has now.
      await refresh()
      setAuto({ pending: false, saved: false, failedFor: typed })
    }
  }

  useEffect(() => {
    live.current = { lines: lines.data, edits, autosave }
    if (!queued.current || autosaving.current) return
    const next = queued.current
    queued.current = null
    resume(next)
  })

  useEffect(() => {
    if (readOnly || !dirty || busy || asking || dialog || auto.pending || auto.failedFor === edits) return undefined
    const timer = setTimeout(() => {
      // Not while the cursor sits in an empty box: the next digit is probably coming.
      const active = document.activeElement
      if (active?.classList.contains('quantity-input') && !active.value) return
      autosaving.current = live.current.autosave().finally(() => { autosaving.current = null })
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [readOnly, dirty, busy, asking, dialog, auto.pending, auto.failedFor, edits, blurs])

  async function saveLogoPrices(current, logosToSave) {
    const next = await saveLogos({ ...shared, lines: current, decoration: decoration.data, logos: logosToSave })
    decoration.accept(next)
    setLogoLines(current.items)
    return next
  }

  // Product prices must be saved again when quantities, the project or a price list changed.
  function pricesOutdated(current) {
    return !pricesSaved || current.items.some(line => savedPrices.get(line._id)?.pricingVersionId !== choiceFor(line)?.pricing.versionId)
  }

  async function seeQuote() {
    if (!items.length) return setDialog({ kind: 'picker' })
    if (missing) return showProblem(missing.message, missing.lineId || cards[0].line._id)
    // No logos at all: the products are quoted blank. Ask once, so a forgotten logo isn't quoted by mistake.
    const blank = !logos.length
    if (blank && !isBlankDraft(draft.data)) {
      const ok = await ask({
        title: 'Quote without logos?',
        message: 'These products will be quoted blank, with no logo or decoration. You can still add logos later.',
        confirmLabel: 'Quote without logos',
        cancelLabel: 'Add a logo',
      })
      if (!ok) return undefined
    }
    return run('Saving quantities…', async () => {
      const updated = new Set()
      let current = await saveTyped(updated)
      const changed = current !== lines.data
      let nextGoods = goods.data
      if (changed || pricesOutdated(current)) {
        setBusy('Working out prices…')
        const result = await savePrices({ ...shared, lines: current, goods: goods.data, choiceFor, updated })
        if (result.lines !== current) lines.accept(result.lines)
        current = result.lines
        nextGoods = result.goods
        goods.accept(nextGoods)
      }
      let nextDecoration = decoration.data
      if (!blank && (changed || !logosCurrent)) {
        setBusy('Working out logo prices…')
        nextDecoration = await saveLogoPrices(current, currentLogos(decoration.data, current.items, logoLines))
      }
      setBusy('Opening the quote…')
      const subtotal = () => saveSubtotal({ ...shared, lines: current, goods: nextGoods, decoration: nextDecoration, draft: draft.data, blank })
      let message = updatedMessage(updated)
      try {
        await subtotal()
      } catch (failure) {
        if (blank || !logoPricesOutdated(failure) || nextDecoration !== decoration.data) throw failure
        setBusy('Working out logo prices…')
        nextDecoration = await saveLogoPrices(current, currentLogos(decoration.data, current.items, logoLines))
        await subtotal()
        message = ['The logo prices changed, so we worked them out again. Check the total.', message].filter(Boolean).join(' ')
      }
      await refresh()
      openQuote(message)
    })
  }

  // Only offered after a save by itself failed.
  function saveAgain() {
    return run('Saving…', async () => {
      const updated = new Set()
      await saveTyped(updated)
      setAuto({ pending: false, saved: true, failedFor: null })
      await refresh()
      if (updated.size) notify(updatedMessage(updated))
    })
  }

  // ---------- Products ----------

  async function handleRemove(line) {
    const ok = await ask({
      title: 'Remove product?', message: `Remove “${line.catalog.productName}” from this project?`, confirmLabel: 'Remove', tone: 'danger',
    })
    if (!ok) return
    await run('Removing…', async () => {
      const current = live.current.lines
      await removeLine(base, reference, current.items.find(item => item._id === line._id) || line, current.setRevision)
      setEdits(current => Object.fromEntries(Object.entries(current).filter(([lineId]) => lineId !== line._id)))
      await refresh()
      notify('Product removed.')
    })
  }

  // A product was dragged to a new place. `done` tells the list the order on screen is the
  // saved one again: the new order, or the old one when it couldn't be saved.
  function handleReorder(ids, done) {
    return run('Saving the order…', async () => {
      await reorderLines(base, reference, ids, live.current.lines.setRevision)
      await refresh()
    }).finally(done)
  }
  const reorder = ordered => new Promise(resolve => { press('handleReorder', ordered.map(card => card.line._id), resolve) })

  // ---------- Logos ----------

  const reloadLogoChoices = useCallback(async () => {
    try {
      const data = await loadLogoChoices(base, reference)
      setLogoChoices({ data, error: null })
      return data
    } catch (failure) {
      setLogoChoices(current => ({ ...current, error: failure }))
      return null
    }
  }, [base, reference])

  function openLogo(line, logoId = null) {
    if (!totalQuantity(quantitiesOf(line))) return showProblem('Enter a quantity first. The logo price depends on it.', line._id)
    return run('Saving…', async () => {
      const current = await saveTyped()
      if (!orderedSelectionIds(current.items.find(item => item._id === line._id)).length) return
      setLogoChoices(previous => ({ ...previous, error: null }))
      setDialog({ kind: 'logo', lineId: line._id, logoId })
      reloadLogoChoices()
    })
  }

  // Used by the logo dialog when a product changed in the catalog in the meantime.
  // Says whether anything had to be brought up to date.
  const acceptLines = lines.accept
  const currentLines = lines.data
  const updateProducts = useCallback(async () => {
    for (const productId of new Set(currentLines.items.map(line => line.productId))) await reloadProduct(productId)
    const next = await updateOutdatedLines({ base, reference, lines: currentLines, productFor })
    acceptLines(next)
    return next !== currentLines
  }, [acceptLines, base, currentLines, productFor, reference, reloadProduct])

  async function handleRemoveLogo(line, logoId) {
    if (logos.length === 1) {
      return showProblem('This is the only logo in the project, and a quote needs at least one. Change it instead, or add another one first.', line._id)
    }
    const ok = await ask({ title: 'Remove logo?', message: `Remove this logo from “${line.catalog.productName}”?`, confirmLabel: 'Remove', tone: 'danger' })
    if (!ok) return undefined
    return run('Removing…', async () => {
      await saveLogoPrices(live.current.lines, logos.filter(logo => logo.placementId !== logoId))
      await refresh()
      notify('Logo removed.')
    })
  }

  // ---------- Screen ----------

  const editing = dialog?.kind === 'logo' ? items.find(line => line._id === dialog.lineId) : null
  const addButton = variant => <Action variant={variant} onClick={() => setDialog({ kind: 'picker' })} disabled={Boolean(busy)}>
    <Plus size={17} aria-hidden="true" />Add products
  </Action>
  const mockups = logosCurrent && !readOnly ? decoration.data.revision.placements.map(placement => {
    const place = placeOf(decoration.data.revision, placement.placementId)
    return {
      placementId: placement.placementId, designKey: placement.designKey, lineId: placement.lineId, location: place,
      title: [items.find(line => line._id === placement.lineId)?.catalog.productName, place].filter(Boolean).join(' · '),
    }
  }) : []

  return <section className="products-step" aria-label="Products">
    {lock && <div className="products-lock" role="status">
      <Lock size={18} aria-hidden="true" />
      <div><strong>{lock.title}</strong><p>{lock.text}</p></div>
      {lock.unlock && canEdit && <Action variant="secondary" onClick={lock.unlock}>{lock.unlockLabel || 'Change this quote'}</Action>}
    </div>}
    {!showPrices && <div className="products-lock"><ShieldAlert size={18} aria-hidden="true" />
      <div><strong>Prices are hidden</strong><p>To see prices and make the quote, ask your workspace owner for view access to: {missingAccess.join(', ')}.</p></div>
    </div>}
    <ErrorNotice error={error} />

    {!items.length
      ? <Empty title="Add your first product" icon={<PackagePlus size={27} aria-hidden="true" />} action={readOnly ? null : addButton()}>
          {readOnly ? 'Products added to this project will show here.' : 'Pick everything your client wants. You can choose many products at once.'}
        </Empty>
      : <div className="products-layout">
          <div className="products-main">
            <header className="product-cards-heading">
              <h3>{items.length === 1 ? '1 product' : `${items.length} products`}</h3>
              {!readOnly && items.length > 1 && <p className="muted"><GripVertical size={14} aria-hidden="true" />Drag a product to change the order on the quote.</p>}
            </header>
            <SortableList className="product-cards" aria-busy={Boolean(busy)} onBlur={() => { if (dirty) setBlurs(count => count + 1) }}
              items={cards} getId={cardId} getLabel={cardName} disabled={readOnly || Boolean(busy)} onReorder={reorder}
              renderItem={card => <ProductCard key={card.line._id} line={card.line} entry={card.entry} quantities={card.quantities}
                note={edits[card.line._id]?.note ?? card.line.note ?? ''} amount={card.amount} logos={card.logos}
                choices={card.choices} choiceKey={card.choice?.key || ''} showPrices={showPrices}
                problem={problem?.lineId === card.line._id ? problem.message : ''}
                busy={Boolean(busy)} readOnly={readOnly}
                onQuantities={quantities => {
                  setProblem(null)
                  setEdits(current => ({ ...current, [card.line._id]: { ...current[card.line._id], quantities } }))
                }}
                onNote={note => setEdits(current => ({ ...current, [card.line._id]: { ...current[card.line._id], note } }))}
                onChoice={key => setPicks(current => ({ ...current, [card.line._id]: key }))}
                onAddLogo={() => press('openLogo', card.line)} onEditLogo={logoId => press('openLogo', card.line, logoId)}
                onRemoveLogo={logoId => press('handleRemoveLogo', card.line, logoId)}
                onRemove={() => press('handleRemove', card.line)}
                onRetry={() => reloadProduct(card.line.productId).catch(() => {})}
                onChangePrice={canSetPrices ? () => setDialog({ kind: 'price', product: card.entry.product }) : null} />} />
            {!readOnly && addButton('secondary')}
          </div>

          <QuoteSoFar showPrices={showPrices} busy={busy} canContinue={showPrices && !readOnly}
            saveState={readOnly ? '' : auto.pending ? 'saving' : dirty ? (auto.failedFor === edits ? 'failed' : 'typing') : auto.saved ? 'saved' : ''}
            rows={cards.map(card => ({ id: card.line._id, name: card.line.catalog.productName, pieces: card.amount.pieces, amount: card.amount.amount }))}
            goodsTotal={goodsTotal} logosTotal={logosTotal} charging={chargeMode(charging)}
            logosText={!logos.length ? 'None yet' : !logoPricesKnown ? 'Updates in a moment' : chargeMode(charging) === 'included' ? 'Included' : ''}
            total={goodsTotal && logosTotal ? sumMoney([goodsTotal, logosTotal]) : logos.length ? null : goodsTotal}
            nextStep={missing?.message || ''}
            onCharging={!readOnly && !dirty && pricesSaved && logoPricesKnown ? () => setDialog({ kind: 'charging' }) : null}
            onContinue={() => press('seeQuote')} onSave={() => press('saveAgain')} />

          <div className="products-extras">
            {mockups.length > 0 && <DecorationMockups reference={reference} placements={mockups} lines={items} canEdit={canEdit} />}
            {showPrices && goods.data?.latestRevisionId && <div className="products-history">
              <HistoryPanel path={goodsPricingPaths(base, reference).history} title="Product price history" describe={item => `Version ${item.pricingRevision}`} />
              {decoration.data?.latestRevisionId && <HistoryPanel path={decorationPricingPaths(base, reference).history} title="Logo price history"
                describe={item => `Version ${item.decorationRevision}`} />}
              {draft.data?.latestRevisionId && <HistoryPanel path={quoteDraftPaths(base, reference).history} title="Charging history" describe={item => `Version ${item.draftRevision}`} />}
            </div>}
          </div>
        </div>}

    {dialog?.kind === 'picker' && <ProductPicker reference={reference} setRevision={lines.data.setRevision} inProject={items.map(line => line.productId)}
      close={() => setDialog(null)}
      added={async count => {
        keepStep()
        setDialog(null)
        await refresh()
        notify(count === 1 ? 'Product added. Now enter how many.' : `${count} products added. Now enter how many of each.`)
      }} />}

    {editing && <LogoDialog key={`${dialog.lineId}:${dialog.logoId}`} reference={reference} project={project} lines={lines.data} line={editing}
      decoration={decoration.data} logo={logos.find(logo => logo.placementId === dialog.logoId) || null}
      others={logos.filter(logo => logo.placementId !== dialog.logoId)}
      choices={logoChoices.data} choicesError={logoChoices.error} reloadChoices={reloadLogoChoices} updateProducts={updateProducts}
      close={() => setDialog(null)}
      saved={(next, message) => {
        decoration.accept(next)
        setLogoLines(lines.data.items)
        setDialog(null)
        setProblem(null)
        notify(message)
      }} />}

    {dialog?.kind === 'price' && <PriceDialog product={dialog.product} close={() => setDialog(null)}
      saved={() => {
        setDialog(null)
        setProblem(null)
        reloadProduct(dialog.product.id).catch(() => {})
        notify('Price saved.')
      }} />}

    {dialog?.kind === 'charging' && <Dialog title="How should logos show on the quote?" size="lg" close={() => setDialog(null)}>
      <CombineStep reference={reference} project={project} lines={lines.data} goods={goods.data} decoration={decoration.data} draft={draft.data} canEdit={canEdit}
        saved={async message => {
          keepStep()
          setDialog(null)
          await refresh()
          notify(message)
        }} />
    </Dialog>}
  </section>
}

// ---------- plain helpers ----------

const cardId = card => card.line._id
const cardName = card => card.line.catalog.productName

// How long typing has to stop before quantities and notes are saved.
const AUTOSAVE_MS = 1200

// Live amounts follow the typing. Locked screens show the prices that were saved.
function productAmount({ line, entry, choice, quantities, saved, readOnly }) {
  const savedAmount = saved?.estimate?.goodsSale
    ? { state: 'ok', pieces: totalQuantity(quantities), amount: saved.estimate.goodsSale, rate: sameRate(saved.estimate.components) } : null
  if (readOnly) return savedAmount || { state: 'unknown', pieces: totalQuantity(quantities), amount: null }
  const live = estimateAmount(buildOptions(line, entry?.variants), quantities, choice)
  return live.state === 'unknown' && savedAmount ? savedAmount : live
}

function sameRate(components = []) {
  return components.length && components.every(component => component.saleRate === components[0].saleRate) ? components[0].saleRate : null
}

function placeOf(revision, placementId) {
  return revision?.evidence?.find(item => item.placementId === placementId)?.location?.label || 'Logo'
}

function describeLogo(logo, line, revision, priced) {
  const charges = logoCharges(revision.components, logo.placementId)
  const run = charges.find(charge => charge.type === 'run')
  const ordered = orderedSelectionIds(line)
  const without = ordered.filter(id => !logo.selectionIds.includes(id))
  return {
    id: logo.placementId,
    title: placeOf(revision, logo.placementId),
    detail: run ? countLabel(run.parameter, run.parameterUnit) : '',
    amount: priced ? logoAmount(revision.components, logo.placementId) : null,
    partial: without.length
      ? line.selections.filter(selection => logo.selectionIds.includes(selection.id)).map(selection => optionName(selection.display?.tuple || [])).join(', ') || 'no size or color'
      : '',
  }
}

// The first thing the user still has to do before there can be a quote.
function whatIsMissing(cards, canPrice) {
  if (!cards.length) return { message: 'Add your first product.' }
  const name = card => card.line.catalog.productName
  const empty = cards.find(card => card.amount.state === 'empty')
  if (empty) return { message: `Enter how many ${name(empty)} you need.`, lineId: empty.line._id }
  if (canPrice) {
    const noPrice = cards.find(card => card.entry?.choices && !card.choices.length)
    if (noPrice) return { message: `Add a selling price to ${name(noPrice)}.`, lineId: noPrice.line._id }
    const unpriced = cards.find(card => card.amount.state === 'unpriced')
    if (unpriced) return { message: `${name(unpriced)} has no price for this quantity.`, lineId: unpriced.line._id }
  }
  return null
}

function updatedMessage(updated) {
  return updated.size ? `We updated ${[...updated].join(' and ')} with the latest details from your product list.` : ''
}

function showCard(lineId) {
  requestAnimationFrame(() => {
    const card = document.getElementById(`card-${lineId}`)
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    card?.querySelector('.quantity-input')?.focus({ preventScroll: true })
  })
}
