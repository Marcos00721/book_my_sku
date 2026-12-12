import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Layers, ReceiptText, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { previewQuoteDraft, quoteDraftPaths, reviewQuoteDraft, saveQuoteDraftRequest } from '../../../api/projects'
import { Action, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { useUnsavedChanges } from '../journey/journeyGuard'
import { chargeName, draftUsesCurrentPrices } from './quoteHelpers'
import { HistoryPanel } from './HistoryPanel'
import { formatMoney, sumMoney } from './money'

const SEPARATE = 'charge_separately'
const INCLUDED = 'included_in_goods'

/**
 * Step 5: how customization shows on the quote (the "quote draft" in the API).
 * Two simple choices apply to every charge; each charge can still be set on its own.
 */
export function CombineStep({ reference, project, lines, goods, decoration, draft, canEdit, saved, goToStep }) {
  const ready = Boolean(goods.latestRevisionId && decoration.latestRevisionId)
  if (!ready) {
    return <section className="quote-step">
      <div className="quote-callout"><Info size={16} aria-hidden="true" />
        <p>Save the product prices (step 3) and printing & embroidery (step 4) first. Then choose here how to charge for it.</p></div>
      <div className="quote-step-actions">
        {!goods.latestRevisionId && <Action variant="secondary" onClick={() => goToStep('prices')}>Go to step 3</Action>}
        {!decoration.latestRevisionId && <Action variant="secondary" onClick={() => goToStep('customize')}>Go to step 4</Action>}
      </div>
    </section>
  }
  return <CombineEditor reference={reference} project={project} lines={lines} goods={goods} decoration={decoration}
    draft={draft} canEdit={canEdit} saved={saved} />
}

function CombineEditor({ reference, project, lines, goods, decoration, draft, canEdit, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const draftMatches = draftUsesCurrentPrices(draft, goods, decoration)
  const [treatments, setTreatments] = useState(() => draftMatches ? treatmentMap(draft.revision.treatments) : {})
  const [preview, setPreview] = useState(null) // { key, result } or { key, error }
  const [reviewing, setReviewing] = useState(false)

  const body = {
    expectedProjectRevision: project.revision,
    expectedSetRevision: lines.setRevision,
    goods: { revisionId: goods.latestRevisionId, expectedPricingRevision: goods.pricingRevision },
    decoration: { revisionId: decoration.latestRevisionId, expectedDecorationRevision: decoration.decorationRevision },
    treatments: Object.entries(treatments).map(([componentId, treatment]) => ({ componentId, treatment })),
  }
  const bodyKey = JSON.stringify(body)

  // Re-calculate the totals whenever a choice changes. Older answers are ignored.
  useEffect(() => {
    let cancelled = false
    previewQuoteDraft(workspace.base, reference, JSON.parse(bodyKey))
      .then(result => { if (!cancelled) setPreview({ key: bodyKey, result }) })
      .catch(error => { if (!cancelled) setPreview({ key: bodyKey, error }) })
    return () => { cancelled = true }
  }, [workspace.base, reference, bodyKey])

  const result = preview?.result
  const updating = preview?.key !== bodyKey
  const charges = result?.decoration || []
  const allChosen = charges.length > 0 && charges.every(charge => treatments[charge.id])
  const alreadySaved = draftMatches && sameTreatments(draft.revision.treatments, treatments)
  const productName = lineId => lines.items.find(line => line._id === lineId)?.catalog.productName || 'Product'
  const mode = chargeMode(charges, treatments)
  const customizationTotal = sumMoney(charges.map(charge => charge.recordedSale ?? charge.sale ?? null))
  const [showEach, setShowEach] = useState(false)
  useUnsavedChanges(canEdit && Object.keys(treatments).length > 0 && !alreadySaved)

  function choose(componentId, treatment) {
    setTreatments(current => ({ ...current, [componentId]: treatment }))
  }

  function chooseAll(treatment) {
    setTreatments(Object.fromEntries(charges.map(charge => [charge.id, treatment])))
  }

  async function save() {
    setReviewing(true)
    try {
      const saveBody = { ...body, expectedDraftRevision: draft.draftRevision }
      const review = await reviewQuoteDraft(workspace.base, reference, saveBody)
      const response = await mutation.run(...saveQuoteDraftRequest(workspace.base, reference, saveBody, review.reviewDigest))
      if (response) saved('Charging choice saved.')
    } catch (error) {
      setPreview({ key: bodyKey, result, error })
    } finally {
      setReviewing(false)
    }
  }

  return <section className="quote-step" aria-label="How to charge for customization">
    <ErrorNotice error={preview?.error} />
    {result?.coverage?.uncoveredActiveLineIds?.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Some products have no saved price: {result.coverage.uncoveredActiveLineIds.map(productName).join(', ')}. Update prices in step 3.</p></div>}

    {!result ? <ListSkeleton variant="list" label="Loading customization costs…" /> : <>
      <fieldset className="charge-choices" disabled={!canEdit}>
        <legend className="sr-only">How to charge for customization</legend>
        <ChargeChoice value={SEPARATE} mode={mode} onSelect={chooseAll} icon={<ReceiptText size={20} aria-hidden="true" />}
          title="Charge separately"
          body="Printing and embroidery appear as their own lines on the quote, so your client sees exactly what customization costs."
          example={<>Quote shows products {formatMoney(result.goodsSale)} <strong>+</strong> customization {formatMoney(customizationTotal)}</>} />
        <ChargeChoice value={INCLUDED} mode={mode} onSelect={chooseAll} icon={<Layers size={20} aria-hidden="true" />}
          title="Include in product price"
          body="No separate customization lines. Your product prices are treated as already covering it, so the quote total doesn’t go up."
          example={<>Quote shows products {formatMoney(result.goodsSale)}, customization inside</>} />
      </fieldset>
      {mode === 'mixed' && <p className="muted quote-mixed-note"><Info size={15} aria-hidden="true" />You’ve mixed both choices. Each charge is set on its own below.</p>}

      <details className="quote-history charge-each" open={showEach || mode === 'mixed'} onToggle={event => setShowEach(event.currentTarget.open)}>
        <summary><span>Mix and match: choose for each charge ({charges.length})</span><ChevronDown size={16} aria-hidden="true" /></summary>
        <div className="quote-table-wrap">
          <table className="quote-table">
            <thead><tr><th scope="col">Customization cost</th><th scope="col" className="is-number">Amount</th><th scope="col">How to charge</th></tr></thead>
            <tbody>
              {charges.map(charge => <tr key={charge.id}>
                <td>
                  <strong>{chargeName(charge)}</strong>
                  <small>{[...new Set((charge.contributors || []).map(item => productName(item.lineId)))].join(', ')}</small>
                </td>
                <td className="is-number">{formatMoney(charge.recordedSale ?? charge.sale)}</td>
                <td>
                  <div className="quote-toggle" role="group" aria-label={`How to charge ${chargeName(charge)}`}>
                    <button type="button" aria-pressed={treatments[charge.id] === SEPARATE} disabled={!canEdit}
                      onClick={() => choose(charge.id, SEPARATE)}>Charge separately</button>
                    <button type="button" aria-pressed={treatments[charge.id] === INCLUDED} disabled={!canEdit}
                      onClick={() => choose(charge.id, INCLUDED)}>Included</button>
                  </div>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </details>

      <dl className="quote-summary-grid" aria-busy={updating}>
        <div><dt>Products</dt><dd>{formatMoney(result.goodsSale)}</dd></div>
        <div><dt>Customization charged separately</dt><dd>{formatMoney(result.separatelyChargedDecorationSale)}</dd></div>
        <div><dt>Customization included in product price</dt><dd>{formatMoney(result.includedDecorationReferenceSale)}</dd></div>
      </dl>
      <div className="quote-total" aria-live="polite">
        <span>{allChosen ? 'Subtotal (products + customization charged)' : 'Choose an option above to see the subtotal'}</span>
        <strong>{allChosen && result.selectedChargesSubtotal ? formatMoney(result.selectedChargesSubtotal) : '—'}</strong>
      </div>
      <p className="muted">Tax and delivery charges are added in the next step.</p>

      <ErrorNotice error={mutation.error} />
      {canEdit && <div className="quote-step-actions">
        {alreadySaved
          ? <span className="quote-saved-badge"><CheckCircle2 size={16} aria-hidden="true" />Saved</span>
          : <Action onClick={save} disabled={!allChosen || updating || reviewing || mutation.pending}>
              <Save size={16} aria-hidden="true" />{reviewing || mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save and continue'}
            </Action>}
      </div>}
    </>}

    {draft.latestRevisionId && <HistoryPanel path={quoteDraftPaths(workspace.base, reference).history} title="Charging history"
      describe={item => `Version ${item.draftRevision}`} />}
  </section>
}

function ChargeChoice({ value, mode, onSelect, icon, title, body, example }) {
  const checked = mode === value
  return <label className={checked ? 'charge-choice is-checked' : 'charge-choice'}>
    <input type="radio" name="charge-mode" value={value} checked={checked} onChange={() => onSelect(value)} />
    <span className="charge-choice-icon">{icon}</span>
    <span className="charge-choice-text">
      <strong>{title}</strong>
      <span>{body}</span>
      <small>{example}</small>
    </span>
    <span className="charge-choice-check" aria-hidden="true"><CheckCircle2 size={20} /></span>
  </label>
}

// 'charge_separately' | 'included_in_goods' when every charge agrees, 'mixed' when they differ, null before any choice.
function chargeMode(charges, treatments) {
  if (!charges.length) return null
  const chosen = charges.map(charge => treatments[charge.id])
  if (chosen.every(item => item === SEPARATE)) return SEPARATE
  if (chosen.every(item => item === INCLUDED)) return INCLUDED
  return chosen.some(Boolean) ? 'mixed' : null
}

function treatmentMap(list = []) {
  return Object.fromEntries(list.map(item => [item.componentId, item.treatment]))
}

function sameTreatments(savedList, current) {
  const savedMap = treatmentMap(savedList)
  const keys = new Set([...Object.keys(savedMap), ...Object.keys(current)])
  return [...keys].every(key => savedMap[key] === current[key])
}
