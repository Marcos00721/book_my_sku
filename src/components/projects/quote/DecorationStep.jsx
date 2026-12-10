import { useState } from 'react'
import { AlertTriangle, Calculator, Info, Paintbrush, Plus, Save, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { useResource } from '../../../hooks/useResource'
import { decorationLocationsPath, decorationPricingPaths, loadDecorationOptions, reviewDecorationPricing, saveDecorationPricingRequest } from '../../../api/projects'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { AddDecorationDialog } from './AddDecorationDialog'
import { optionLabel } from './quoteHelpers'
import { DecorationChargesTable } from './DecorationChargesTable'
import { DecorationMockups } from './DecorationMockups'
import { HistoryPanel } from './HistoryPanel'

/** Step 2: decoration (printing, embroidery, setup) prices. A quote needs at least one. */
export function DecorationStep({ reference, project, lines, decoration, canEdit, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [editing, setEditing] = useState(false)
  const [options, setOptions] = useState([])
  const [placements, setPlacements] = useState([]) // what the user picked (no server versions)
  const [adding, setAdding] = useState(false)
  const [review, setReview] = useState(null) // { body, result }
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState('')
  const locations = useResource(editing ? decorationLocationsPath(workspace.base) : null)
  const savedRevision = decoration.revision

  async function startEditing() {
    setEditing(true)
    setReview(null)
    setError(null)
    setBusy('loading')
    try {
      setOptions(await loadDecorationOptions(workspace.base, reference))
      setPlacements((savedRevision?.placements || []).map(intentFromSaved))
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy('')
    }
  }

  function changePlacements(next) {
    setPlacements(next)
    setReview(null)
    setProblem('')
  }

  async function calculate() {
    const built = buildBody({ placements, lines, options, locations: locations.data?.items || [], project, decoration })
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
      saved('Decoration prices saved.')
    }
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

  const activeLines = lines.items.filter(line => line.selections.some(selection => selection.demandEach > 0))

  // Mockups follow the saved decoration, one per placement.
  const mockupPlacements = (savedRevision?.placements || []).map(placement => ({
    placementId: placement.placementId,
    designKey: placement.designKey,
    lineId: placement.lineId,
    title: describeSaved(placement.placementId) || 'Decoration',
    location: savedRevision.evidence?.find(item => item.placementId === placement.placementId)?.location?.label || '',
  }))

  return <section className="quote-step" aria-label="Decoration prices">
    <div className="quote-step-head">
      <div>
        <h2>Decoration</h2>
        <p className="muted">Add the printing or embroidery for each product. A quote needs at least one decoration.</p>
      </div>
      {canEdit && !editing && <Action onClick={startEditing} disabled={!activeLines.length}>
        <Paintbrush size={16} aria-hidden="true" />{savedRevision ? 'Edit decoration' : 'Add decoration'}
      </Action>}
    </div>

    {!activeLines.length && <Empty title="Add products with quantities first">Decoration is priced per product and quantity.</Empty>}
    {!editing && decoration.draftComparison === 'changed' && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>The project or its products changed after decoration was saved. Edit the decoration and calculate again.</p></div>}
    <ErrorNotice error={error} retry={editing ? calculate : undefined} />
    <ErrorNotice error={locations.error} retry={locations.reload} />

    {!editing && (savedRevision
      ? <DecorationChargesTable components={savedRevision.components} total={savedRevision.decorationSale} describePlacement={describeSaved} />
      : activeLines.length > 0 && <div className="quote-callout"><Info size={16} aria-hidden="true" /><p>No decoration saved yet.</p></div>)}

    {editing && (busy === 'loading' || locations.loading) && <ListSkeleton variant="list" label="Loading decoration choices…" />}
    {editing && busy !== 'loading' && !locations.loading && <>
      {!options.length && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>No published decoration price lists were found. Publish one under Decoration first.</p></div>}

      {placements.length > 0
        ? <ul className="quote-placement-list">
            {placements.map(placement => <li key={placement.placementId}>
              <div>
                <strong>{placementTitle(placement, lines.items, locations.data?.items)}</strong>
                <span className="muted">{placementDetails(placement, options)}</span>
              </div>
              <Action variant="icon-button" aria-label="Remove this decoration" title="Remove"
                onClick={() => changePlacements(placements.filter(item => item.placementId !== placement.placementId))}>
                <Trash2 size={16} aria-hidden="true" />
              </Action>
            </li>)}
          </ul>
        : <p className="muted">No decoration added yet.</p>}

      <div>
        <Action variant="secondary" onClick={() => setAdding(true)} disabled={!options.length || !(locations.data?.items || []).length}>
          <Plus size={16} aria-hidden="true" />Add decoration
        </Action>
      </div>

      {problem && <p className="field-error project-line-error" role="alert">{problem}</p>}
      {review && <DecorationChargesTable components={review.result.components} total={review.result.decorationSale} describePlacement={describeReviewed} />}
      {review && !review.result.reviewDigest && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
        <p>Some decoration can’t be priced. Fix the problems shown in red, then calculate again.</p></div>}
      <ErrorNotice error={mutation.error} />

      <div className="quote-step-actions">
        <Action variant="secondary" onClick={() => { setEditing(false); setReview(null); mutation.reset() }} disabled={mutation.pending}>Cancel</Action>
        <Action variant="secondary" onClick={calculate} disabled={!placements.length || busy === 'calculating' || mutation.pending}>
          <Calculator size={16} aria-hidden="true" />{busy === 'calculating' ? 'Calculating…' : 'Calculate'}
        </Action>
        <Action onClick={save} disabled={!review?.result.reviewDigest || mutation.pending}>
          <Save size={16} aria-hidden="true" />{mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save decoration'}
        </Action>
      </div>
    </>}

    {adding && <AddDecorationDialog lines={activeLines} options={options} locations={locations.data?.items || []}
      close={() => setAdding(false)}
      add={placement => { setAdding(false); changePlacements([...placements, placement]) }} />}

    {!editing && mockupPlacements.length > 0 && <DecorationMockups reference={reference} placements={mockupPlacements}
      lines={lines.items} canEdit={canEdit} />}

    {savedRevision && <HistoryPanel path={decorationPricingPaths(workspace.base, reference).history} title="Decoration history"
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
    if (!line) return 'A decorated product was removed from the project. Remove its decoration and try again.'
    if (!option) return 'A decoration price list is no longer published. Remove that decoration and add it again.'
    if (!location) return 'A decoration location is no longer active. Remove that decoration and add it again.'
    const selectionIds = intent.selectionIds.filter(id => line.selections.some(selection => selection.id === id))
    if (!selectionIds.length) return `The options chosen for ${line.catalog.productName} changed. Remove that decoration and add it again.`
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
  return `${line?.catalog.productName || 'Removed product'} · ${location?.label || 'Unknown location'}`
}

function placementDetails(placement, options) {
  const option = options.find(item => item.matrixId === placement.matrixId)
  const rule = option?.rules?.find(item => item.id === placement.runRuleId)
  const count = rule?.type === 'stitch'
    ? `${Number(placement.parameter).toLocaleString()} stitches`
    : `${placement.parameter} color${placement.parameter === 1 ? '' : 's'}`
  const extras = [placement.setupRuleId && 'with setup', placement.extraRuleId && 'with extra charge'].filter(Boolean)
  return [option ? optionLabel(option) : 'Unavailable decoration', count, ...extras].join(' · ')
}
