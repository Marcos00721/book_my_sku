import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, Save } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { previewQuoteDraft, quoteDraftPaths, reviewQuoteDraft, saveQuoteDraftRequest } from '../../../api/projects'
import { Action, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { chargeName, draftUsesCurrentPrices } from './quoteHelpers'
import { HistoryPanel } from './HistoryPanel'
import { formatMoney } from './money'

/** Step 3: decide how each decoration charge appears, then save the quote draft. */
export function CombineStep({ reference, project, lines, goods, decoration, draft, canEdit, saved, goToStep }) {
  const ready = Boolean(goods.latestRevisionId && decoration.latestRevisionId)
  if (!ready) {
    return <section className="quote-step">
      <div className="quote-callout"><Info size={16} aria-hidden="true" />
        <p>Save the product prices (step 1) and decoration (step 2) first. Then choose here how decoration is charged.</p></div>
      <div className="quote-step-actions">
        {!goods.latestRevisionId && <Action variant="secondary" onClick={() => goToStep('goods')}>Go to step 1</Action>}
        {!decoration.latestRevisionId && <Action variant="secondary" onClick={() => goToStep('decoration')}>Go to step 2</Action>}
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
      if (response) saved('Quote draft saved.')
    } catch (error) {
      setPreview({ key: bodyKey, result, error })
    } finally {
      setReviewing(false)
    }
  }

  return <section className="quote-step" aria-label="Combine prices">
    <div className="quote-step-head">
      <div>
        <h2>Combine</h2>
        <p className="muted">For each decoration charge, choose whether it is a separate line on the quote or already included in the product price.</p>
      </div>
      {alreadySaved && <span className="quote-saved-badge"><CheckCircle2 size={16} aria-hidden="true" />Draft saved</span>}
    </div>

    <ErrorNotice error={preview?.error} />
    {result?.coverage?.uncoveredActiveLineIds?.length > 0 && <div className="quote-callout is-warning"><AlertTriangle size={16} aria-hidden="true" />
      <p>Some products have no saved price: {result.coverage.uncoveredActiveLineIds.map(productName).join(', ')}. Update prices in step 1.</p></div>}

    {!result ? <ListSkeleton variant="list" label="Loading charges…" /> : <>
      <dl className="quote-summary-grid" aria-busy={updating}>
        <div><dt>Products</dt><dd>{formatMoney(result.goodsSale)}</dd></div>
        <div><dt>Decoration charged separately</dt><dd>{formatMoney(result.separatelyChargedDecorationSale)}</dd></div>
        <div><dt>Decoration included in products</dt><dd>{formatMoney(result.includedDecorationReferenceSale)}</dd></div>
      </dl>

      {canEdit && charges.length > 1 && <div className="quote-step-actions">
        <span className="muted">Set all:</span>
        <Action variant="text-button" onClick={() => chooseAll('charge_separately')}>Charge separately</Action>
        <Action variant="text-button" onClick={() => chooseAll('included_in_goods')}>Included</Action>
      </div>}

      <div className="quote-table-wrap">
        <table className="quote-table">
          <thead><tr><th scope="col">Decoration charge</th><th scope="col" className="is-number">Amount</th><th scope="col">How to charge</th></tr></thead>
          <tbody>
            {charges.map(charge => <tr key={charge.id}>
              <td>
                <strong>{chargeName(charge)}</strong>
                <small>{[...new Set((charge.contributors || []).map(item => productName(item.lineId)))].join(', ')}</small>
              </td>
              <td className="is-number">{formatMoney(charge.recordedSale ?? charge.sale)}</td>
              <td>
                <div className="quote-toggle" role="group" aria-label={`How to charge ${chargeName(charge)}`}>
                  <button type="button" aria-pressed={treatments[charge.id] === 'charge_separately'} disabled={!canEdit}
                    onClick={() => choose(charge.id, 'charge_separately')}>Charge separately</button>
                  <button type="button" aria-pressed={treatments[charge.id] === 'included_in_goods'} disabled={!canEdit}
                    onClick={() => choose(charge.id, 'included_in_goods')}>Included</button>
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>

      <div className="quote-total" aria-live="polite">
        <span>{allChosen ? 'Products + decoration subtotal' : 'Choose an option for every charge to see the subtotal'}</span>
        <strong>{allChosen && result.selectedChargesSubtotal ? formatMoney(result.selectedChargesSubtotal) : '—'}</strong>
      </div>
      <p className="muted">Tax and freight are added in the next step.</p>

      <ErrorNotice error={mutation.error} />
      {canEdit && <div className="quote-step-actions">
        <Action onClick={save} disabled={!allChosen || updating || reviewing || mutation.pending || alreadySaved}>
          <Save size={16} aria-hidden="true" />{reviewing || mutation.pending ? 'Saving…' : mutation.uncertain ? 'Retry save' : 'Save draft'}
        </Action>
      </div>}
    </>}

    {draft.latestRevisionId && <HistoryPanel path={quoteDraftPaths(workspace.base, reference).history} title="Draft history"
      describe={item => `Version ${item.draftRevision}`} />}
  </section>
}

function treatmentMap(list = []) {
  return Object.fromEntries(list.map(item => [item.componentId, item.treatment]))
}

function sameTreatments(savedList, current) {
  const savedMap = treatmentMap(savedList)
  const keys = new Set([...Object.keys(savedMap), ...Object.keys(current)])
  return [...keys].every(key => savedMap[key] === current[key])
}
