import { useEffect, useState } from 'react'
import { AlertTriangle, Info, Paintbrush, Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { readData } from '../../../services/workspace'
import { decorationLocationsPath, decorationPricingPaths, loadDecorationOptions, reviewDecorationPricing, saveDecorationPricingRequest } from '../../../api/projects'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { useUnsavedChanges } from '../journey/journeyGuard'
import { AddDecorationDialog } from './AddDecorationDialog'
import { optionLabel } from './quoteHelpers'
import { DecorationChargesTable } from './DecorationChargesTable'
import { DecorationMockups } from './DecorationMockups'
import { HistoryPanel } from './HistoryPanel'

/**
 * Step 4: printing, embroidery and other customization (decoration pricing in the API).
 * A quote needs at least one. With nothing saved yet the step opens ready to add one,
 * and the cost is worked out every time something is added or removed.
 */
export function DecorationStep({ reference, project, lines, decoration, canEdit, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const savedRevision = decoration.revision
  const activeLines = lines.items.filter(line => line.selections.some(selection => selection.demandEach > 0))
  const autoStart = canEdit && !savedRevision && activeLines.length > 0
  const [editing, setEditing] = useState(autoStart)
  const [options, setOptions] = useState([])
  const [placements, setPlacements] = useState([]) // what the user picked (no server versions)
  const [adding, setAdding] = useState(false)
  const [review, setReview] = useState(null) // { body, result }
  const [busy, setBusy] = useState(autoStart ? 'loading' : '')
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshingOptions, setRefreshingOptions] = useState(false)
  const locations = useResource(editing ? decorationLocationsPath(workspace.base) : null)

  const savedIds = (savedRevision?.placements || []).map(placement => placement.placementId).join()
  useUnsavedChanges(editing && placements.map(placement => placement.placementId).join() !== savedIds)

  function startEditing() {
    setEditing(true)
    setReview(null)
    setError(null)
    setNotice('')
    setBusy('loading')
    loadOptions({ cancelled: false })
  }

  async function loadOptions(control) {
    try {
      const list = await loadDecorationOptions(workspace.base, reference)
      if (control.cancelled) return
      setOptions(list)
      setPlacements((savedRevision?.placements || []).map(intentFromSaved))
    } catch (problem) {
      if (!control.cancelled) setError(problem)
    } finally {
      if (!control.cancelled) setBusy('')
    }
  }

  useEffect(() => {
    if (!autoStart) return undefined
    const control = { cancelled: false }
    loadOptions(control)
    return () => { control.cancelled = true }
    // Runs once, when the step opens with nothing saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function reloadOptions() {
    setRefreshingOptions(true)
    setError(null)
    try {
      setOptions(await loadDecorationOptions(workspace.base, reference))
    } catch (problem) {
      setError(problem)
    } finally {
      setRefreshingOptions(false)
    }
  }

  async function reloadLocations() {
    locations.accept(await readData(decorationLocationsPath(workspace.base)))
  }

  // Every change prices the full list again, so the cost on screen is always current.
  function changePlacements(next) {
    setPlacements(next)
    setReview(null)
    setProblem('')
    if (next.length) calculate(next)
  }

  async function calculate(list = placements) {
    const built = buildBody({ placements: list, lines, options, locations: locations.data?.items || [], project, decoration })
    if (typeof built === 'string') return setProblem(built)
    setProblem('')
    setBusy('calculating')
    setError(null)
    try {
      const result = await reviewDecorationPricing(workspace.base, reference, built)
      setReview({ body: built, result })
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy('')
    }
  }

  async function save() {
    const response = await mutation.run(...saveDecorationPricingRequest(workspace.base, reference, review.body, review.result.reviewDigest))
    if (response) {
      setEditing(false)
      setReview(null)
      saved('Printing & embroidery saved.')
    }
  }

  function cancel() {
    setEditing(false)
    setReview(null)
    setNotice('')
    mutation.reset()
  }

  // Text like "Crew tee · Front" for a placement, from saved or freshly calculated data.
  function describeSaved(placementId) {
    const evidence = savedRevision?.evidence?.find(item => item.placementId === placementId)
    return evidence ? `${evidence.product?.name} · ${evidence.location?.label}` : ''
  }
  function describeReviewed(placementId) {
    const placement = review?.result.placements?.find(item => item.placementId === placementId)
    return placement ? `${placement.currentSource?.productName || 'Product'} · ${placement.location?.label || 'Location'}` : ''
  }

  // Mockups follow the saved decoration, one per placement.
  const mockupPlacements = (savedRevision?.placements || []).map(placement => ({
    placementId: placement.placementId,
    designKey: placement.designKey,
    lineId: placement.lineId,
    title: describeSaved(placement.placementId) || 'Customization',
    location: savedRevision.evidence?.find(item => item.placementId === placement.placementId)?.location?.label || '',
  }))
  const canAddMore = options.length > 0 && (locations.data?.items || []).length > 0
  const addButton = (label, variant) => <Action variant={variant} onClick={() => setAdding(true)} disabled={!canAddMore || mutation.pending}>
    <Plus size={16} aria-hidden="true" />{label}
  </Action>

  return <section className="quote-step" aria-label="Printing and embroidery">
    {!activeLines.length && <Empty title="Add products with quantities first">Printing and embroidery are priced for each product and quantity.</Empty>}
    {!editing && decoration.draftComparison === 'changed' && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Your products or project changed after this was saved. Click “Edit” below, check it, and save again.</p></div>}
    <ErrorNotice error={error} retry={editing && placements.length ? () => calculate() : undefined} />
    <ErrorNotice error={locations.error} retry={locations.reload} />

    {!editing && (savedRevision
      ? <>
          <DecorationChargesTable components={savedRevision.components} total={savedRevision.decorationSale} describePlacement={describeSaved} />
          {canEdit && <div className="quote-step-actions">
            <Action variant="secondary" onClick={startEditing}><Pencil size={16} aria-hidden="true" />Edit printing & embroidery</Action>
          </div>}
        </>
      : activeLines.length > 0 && <div className="quote-callout"><Info size={16} aria-hidden="true" />
          <p>No printing or embroidery saved yet.</p>
          {canEdit && <Action variant="text-button" onClick={startEditing}>Add printing or embroidery</Action>}
        </div>)}

    {editing && (busy === 'loading' || locations.loading) && <ListSkeleton variant="list" label="Loading printing and embroidery choices…" />}
    {editing && busy !== 'loading' && !locations.loading && <>
      {!options.length && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>No printing or embroidery price lists are published yet. {workspace.owner
          ? 'Add one with the + button in the next window, or under Decoration matrices.'
          : 'Ask your workspace owner to publish one under Decoration matrices.'}</p></div>}

      {placements.length > 0
        ? <ul className="quote-placement-list" aria-label="Printing and embroidery on this quote">
            {placements.map(placement => <li key={placement.placementId}>
              <span className="quote-placement-icon" aria-hidden="true"><Paintbrush size={16} /></span>
              <div>
                <strong>{placementTitle(placement, lines.items, locations.data?.items)}</strong>
                <span className="muted">{placementDetails(placement, options)}</span>
              </div>
              <Action variant="icon-button" aria-label={`Remove ${placementTitle(placement, lines.items, locations.data?.items)}`} title="Remove"
                disabled={mutation.pending}
                onClick={() => { setNotice(''); changePlacements(placements.filter(item => item.placementId !== placement.placementId)) }}>
                <Trash2 size={16} aria-hidden="true" />
              </Action>
            </li>)}
          </ul>
        : <div className="quote-empty-choice">
            <span className="quote-empty-icon" aria-hidden="true"><Paintbrush size={22} /></span>
            <div>
              <strong>Nothing added yet</strong>
              <p className="muted">For example: a 2-color print on the front of a T-shirt, or an embroidered logo on the left chest.</p>
            </div>
            {addButton('Add printing or embroidery')}
          </div>}

      {placements.length > 0 && <div>{addButton('Add another', 'secondary')}</div>}
      {notice && <p className="quote-added" role="status">{notice}</p>}

      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      {busy === 'calculating' && <p className="muted quote-busy" role="status">Working out the cost…</p>}
      {review && <DecorationChargesTable components={review.result.components} total={review.result.decorationSale} describePlacement={describeReviewed} />}
      {review && !review.result.reviewDigest && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>Some customization can’t be priced. Fix the problems shown in red, then try again.</p>
        <Action variant="text-button" onClick={() => calculate()}>Try again</Action></div>}
      <ErrorNotice error={mutation.error} />

      <div className="quote-step-actions">
        {savedRevision && <Action variant="secondary" onClick={cancel} disabled={mutation.pending}>Cancel</Action>}
        <Action onClick={save} disabled={!review?.result.reviewDigest || busy === 'calculating' || mutation.pending}>
          <Save size={16} aria-hidden="true" />{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save printing & embroidery'}
        </Action>
      </div>
    </>}

    {adding && <AddDecorationDialog lines={activeLines} options={options} locations={locations.data?.items || []}
      optionsBusy={refreshingOptions}
      reloadOptions={reloadOptions} reloadLocations={reloadLocations}
      close={() => setAdding(false)}
      add={(placement, label) => {
        setAdding(false)
        setNotice(`Added: ${label}. The cost is updated below.`)
        changePlacements([...placements, placement])
      }} />}

    {!editing && mockupPlacements.length > 0 && <DecorationMockups reference={reference} placements={mockupPlacements}
      lines={lines.items} canEdit={canEdit} />}

    {savedRevision && <HistoryPanel path={decorationPricingPaths(workspace.base, reference).history} title="Printing & embroidery history"
      describe={item => `Version ${item.decorationRevision}`} />}
  </section>
}

// ---------- plain helpers ----------

// A saved placement holds old server versions; keep only what the user chose.
function intentFromSaved(placement) {
  return {
    placementId: placement.placementId,
    designKey: placement.designKey,
    designRevision: placement.designRevision,
    lineId: placement.lineId,
    selectionIds: placement.selectionIds,
    matrixId: placement.matrixId,
    locationId: placement.locationId,
    runRuleId: placement.runRuleId,
    parameter: placement.parameter,
    extraRuleId: placement.extraRuleId,
    setupRuleId: placement.setup?.ruleId,
    occurrenceId: placement.setup?.occurrenceId,
  }
}

// Add the current server versions to each choice. Returns a message string if something is missing.
function buildBody({ placements, lines, options, locations, project, decoration }) {
  const built = []
  for (const intent of placements) {
    const line = lines.items.find(item => item._id === intent.lineId)
    const option = options.find(item => item.matrixId === intent.matrixId)
    const location = locations.find(item => item.id === intent.locationId)
    if (!line) return 'A customized product was removed from the project. Remove its printing or embroidery and try again.'
    if (!option) return 'A printing or embroidery price list is no longer published. Remove that item and add it again.'
    if (!location) return 'A position on the product is no longer available. Remove that item and add it again.'
    const selectionIds = intent.selectionIds.filter(id => line.selections.some(selection => selection.id === id))
    if (!selectionIds.length) return `The sizes or colors chosen for ${line.catalog.productName} changed. Remove that item and add it again.`
    const placement = {
      placementId: intent.placementId,
      lineId: line._id,
      expectedLineRevision: line.revision,
      expectedSourceDigest: line.catalog.sourceDigest,
      selectionIds,
      matrixId: option.matrixId,
      expectedMatrixRevision: option.expectedMatrixRevision,
      versionId: option.versionId,
      expectedVersionRevision: option.expectedVersionRevision,
      expectedDecoratorRevision: option.decorator.revision,
      expectedMethodRevision: option.method.revision,
      locationId: location.id,
      expectedLocationRevision: location.revision,
      designKey: intent.designKey,
      designRevision: intent.designRevision || 1,
      runRuleId: intent.runRuleId,
      parameter: intent.parameter,
    }
    if (intent.extraRuleId) placement.extraRuleId = intent.extraRuleId
    if (intent.setupRuleId) placement.setup = { ruleId: intent.setupRuleId, occurrenceId: intent.occurrenceId }
    built.push(placement)
  }
  return {
    expectedProjectRevision: project.revision,
    expectedSetRevision: lines.setRevision,
    expectedDecorationRevision: decoration.decorationRevision,
    coverage: 'selected_rules',
    placements: built,
  }
}

function placementTitle(placement, lines, locations = []) {
  const line = lines.find(item => item._id === placement.lineId)
  const location = locations.find(item => item.id === placement.locationId)
  return `${line?.catalog.productName || 'Removed product'} · ${location?.label || 'Unknown position'}`
}

function placementDetails(placement, options) {
  const option = options.find(item => item.matrixId === placement.matrixId)
  const rule = option?.rules?.find(item => item.id === placement.runRuleId)
  const count = rule?.type === 'stitch'
    ? `${Number(placement.parameter).toLocaleString()} stitches`
    : `${placement.parameter} color${placement.parameter === 1 ? '' : 's'}`
  const extras = [placement.setupRuleId && 'with setup fee', placement.extraRuleId && 'with extra charge'].filter(Boolean)
  return [option ? optionLabel(option) : 'Unavailable price list', count, ...extras].join(' · ')
}
