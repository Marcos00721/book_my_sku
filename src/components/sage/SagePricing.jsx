import { useEffect, useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useSageAction } from '../../hooks/useSageAction'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { useSageExpiry } from '../../hooks/useSageExpiry'
import { completionPath } from '../../services/sage'
import { Action, Field } from '../workspace/Elements'
import { RateSummary } from '../productPricing/RateSummary'
import { ScheduleDetail } from '../productPricing/ScheduleDetail'
import { SageCommercial, SageFeedback, SageWarnings } from './SageShared'

export function SagePricing({ product, showPricing, onBusyChange }) {
  const workspace = useWorkspace()
  const reader = useSageAction({ idempotent: false })
  const mapper = useSageAction({ idempotent: false })
  const action = useSageAction()
  const [preview, setPreview] = useState(null)
  const expired = useSageExpiry(preview?.expiresAt)
  const [tiers, setTiers] = useState([])
  const [padded, setPadded] = useState([])
  const [variants, setVariants] = useState({})
  const [basis, setBasis] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [end, setEnd] = useState('')
  const [descriptors, setDescriptors] = useState({ agreementId: '', accountId: '', warehouseId: '' })
  const [review, setReview] = useState(null)
  const [created, setCreated] = useState(null)
  const [openDraft, setOpenDraft] = useState(false)
  const path = completionPath(workspace.base, product.id)
  const blocked = action.blocked || reader.pending || mapper.pending
  useEffect(() => { onBusyChange?.(blocked); return () => onBusyChange?.(false) }, [blocked, onBusyChange])
  useDraftGuard(action.uncertain)
  if (!workspace.canViewCosts || !workspace.canWrite('products.edit') || !workspace.canWrite('sage.add')) return null
  function invalidate() { setReview(null) }
  function accepted(result) { if (result) { setCreated(result); setReview(null); setPreview(null); setOpenDraft(true) } }
  return <div className="sage-stack">
    <Action disabled={blocked} onClick={async () => {
      setPreview(null); setReview(null); setCreated(null); setTiers([]); setPadded([]); setVariants({}); setConfirmed(false); setBasis(''); setEnd('')
      const result = await reader.run(`${path}/pricing-preview`, {})
      if (result) setPreview(result)
    }}>Load source pricing</Action>
    <SageFeedback action={reader} />
    {preview && <>{expired && <p className="notice">This pricing preview expired. Load fresh source pricing to continue.</p>}<SageCommercial commercial={preview.commercial} exact /><SageWarnings items={preview.blockers} />
      <form onSubmit={async event => {
        event.preventDefault()
        setReview(null)
        const body = {
          token: preview.token, tierPositions: tiers, ignoredPaddedPositions: padded,
          quantityBasis: 'base_item', quantityBasisConfirmed: confirmed, netBasis: basis,
          finalMaxExclusive: Number(end), ...descriptors,
          variants: Object.entries(variants).map(([id, values]) => ({ id, netPremium: values.netPremium, sale: values.sale === '' ? null : values.sale })),
        }
        const result = await mapper.run(`${path}/pricing-mapping`, body)
        if (result) setReview({ result, body })
      }}><fieldset disabled={blocked || expired} className="sage-stack"><legend>Map source pricing</legend>
        <div className="sage-section"><h4>Source tiers</h4>
          {preview.commercial.tiers.map(tier => <label key={tier.sourceIndex} className="check-label"><input type="checkbox"
            checked={(tier.quantity > 0 ? tiers : padded).includes(tier.sourceIndex)}
            onChange={event => {
              const current = tier.quantity > 0 ? tiers : padded
              const next = event.target.checked ? [...current, tier.sourceIndex] : current.filter(index => index !== tier.sourceIndex)
              if (tier.quantity > 0) setTiers(next); else setPadded(next)
              invalidate()
            }} />{tier.quantity > 0 ? `Use tier at ${tier.quantity} items` : `Confirm omission of padded tier ${tier.sourceIndex + 1}`}</label>)}
        </div>
        <div className="form-grid"><Field label="Supplier cost basis" required value={basis} onChange={event => { setBasis(event.target.value); invalidate() }}><option value="">Choose cost basis</option><option value="base_item">Per individual item</option><option value="procurement_unit">Per purchase unit</option></Field>
          <Field label="Final tier ends before quantity" type="number" min="1" max="100000001" step="1" required value={end} onChange={event => { setEnd(event.target.value); invalidate() }} />
          {Object.entries(descriptors).map(([key, value]) => <Field key={key} label={key === 'agreementId' ? 'Agreement reference' : key === 'accountId' ? 'Account reference' : 'Warehouse reference'} required pattern="[a-zA-Z0-9_-]+" maxLength={64} value={value} onChange={event => { setDescriptors({ ...descriptors, [key]: event.target.value }); invalidate() }} />)}</div>
        <label className="check-label"><input type="checkbox" required checked={confirmed} onChange={event => { setConfirmed(event.target.checked); invalidate() }} />I confirm quantities count individual items and the selected variants have the correct purchase units and minimums.</label>
        <section className="sage-section"><h4>Variants and selling prices</h4>
          {preview.variants.filter(variant => variant.status === 'selectable').map(variant => <div className="sage-variant-row" key={variant.id}>
            <label className="check-label"><input type="checkbox" checked={Boolean(variants[variant.id])} onChange={event => {
              const next = { ...variants }
              if (event.target.checked) next[variant.id] = { netPremium: '', sale: '' }; else delete next[variant.id]
              setVariants(next); invalidate()
            }} />{variant.partCode || variant.id}</label>
            {variants[variant.id] && <div className="form-grid">
              <Field label={`Extra supplier cost for ${variant.partCode || variant.id}`} required inputMode="decimal" pattern="(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?" value={variants[variant.id].netPremium} hint="Enter 0 explicitly when there is no premium." onChange={event => { setVariants({ ...variants, [variant.id]: { ...variants[variant.id], netPremium: event.target.value } }); invalidate() }} />
              <Field label={`Selling price for ${variant.partCode || variant.id}`} inputMode="decimal" pattern="(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?" value={variants[variant.id].sale} hint="Leave blank when selling price is not decided." onChange={event => { setVariants({ ...variants, [variant.id]: { ...variants[variant.id], sale: event.target.value } }); invalidate() }} />
            </div>}
          </div>)}
        </section>
        <Action type="submit" disabled={!tiers.length || !Object.keys(variants).length || !confirmed}>Review pricing mapping</Action>
      </fieldset></form>
    </>}
    <SageFeedback action={mapper} />
    {review && <section className="sage-section"><h3>Review new pricing draft</h3><SageWarnings items={review.result.blockers} />
      {review.result.rules && <RateSummary schedule={{ rules: review.result.rules }} cost />}
      <Action disabled={blocked || expired || !review.result.applyAvailable} onClick={async () => accepted(await action.run(`${path}/pricing-apply`, review.body))}>Create pricing draft</Action>
    </section>}
    <SageFeedback action={action} retry={async () => accepted(await action.retry())} />
    {created && <div className="notice" role="status"><p>New pricing draft saved. Review and publish it from Pricing when ready.</p>
      <div className="actions"><Action variant="secondary" onClick={() => setOpenDraft(true)}>Open new pricing draft</Action><Action variant="secondary" onClick={showPricing}>Open Pricing tab</Action></div></div>}
    {created && openDraft && <ScheduleDetail path={`${workspace.base}/products/${product.id}`} id={created.id} kind="draft" cost editable close={() => setOpenDraft(false)} saved={() => setOpenDraft(false)} />}
  </div>
}
