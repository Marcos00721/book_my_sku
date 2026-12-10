import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useSageAction } from '../../hooks/useSageAction'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { useSageExpiry } from '../../hooks/useSageExpiry'
import { completionPath, sageCapabilities, sagePath } from '../../services/sage'
import { Action, Field } from '../workspace/Elements'
import { RichText } from '../common/RichText'
import { PackagingFields } from '../customProducts/PackagingFields'
import { SageCandidate, SageFeedback, SagePictureSelection, SageWarnings } from './SageShared'
import { SageOperation } from './SageOperation'
import { SagePricing } from './SagePricing'
import '../../styles/sage.css'

export function SageProductTab({ product, changed, showTab, onBusyChange }) {
  const workspace = useWorkspace()
  const [params] = useSearchParams()
  const capability = sageCapabilities(workspace)
  const [view, setView] = useState('setup')
  const [busy, setBusy] = useState(false)
  useEffect(() => { onBusyChange(busy); return () => onBusyChange(false) }, [busy, onBusyChange])
  if (!capability.view) return null
  return <div className="sage-stack"><div className="section-heading"><div><h2>SAGE product</h2><p>Complete an imported product or review changes from its SAGE source.</p></div>
    <Link className="app-link" to="/app/products/sage">Browse SAGE</Link></div>
    {params.get('sageOperation') && (capability.import || capability.refresh) && <SageOperation key={params.get('sageOperation')} operationId={params.get('sageOperation')} />}
    <div className="actions" aria-label="SAGE product actions">
      <Action disabled={busy} variant={view === 'setup' ? '' : 'secondary'} onClick={() => setView('setup')}>Product setup</Action>
      {capability.refresh && <Action disabled={busy} variant={view === 'refresh' ? '' : 'secondary'} onClick={() => setView('refresh')}>Review SAGE updates</Action>}
    </div>
    {view === 'refresh' ? <SageRefresh product={product} initialProviderId={params.get('sageProduct') || ''} changed={changed} onBusyChange={setBusy} />
      : <SageSetup product={product} changed={changed} showTab={showTab} onBusyChange={setBusy} />}
  </div>
}

function SageRefresh({ product, initialProviderId, changed, onBusyChange }) {
  const workspace = useWorkspace()
  const [params, setParams] = useSearchParams()
  const reader = useSageAction({ idempotent: false })
  const action = useSageAction()
  const [providerId, setProviderId] = useState(initialProviderId)
  const [preview, setPreview] = useState(null)
  const [fields, setFields] = useState([])
  const [images, setImages] = useState([])
  const expired = useSageExpiry(preview?.expiresAt)
  const blocked = action.blocked || reader.pending
  useEffect(() => { onBusyChange(blocked); return () => onBusyChange(false) }, [blocked, onBusyChange])
  useDraftGuard(action.uncertain)
  function accepted(result) {
    if (!result) return
    setPreview(null); setFields([]); setImages([])
    const next = new URLSearchParams(params)
    next.set('sageProduct', providerId)
    next.set('sageOperation', result.id)
    setParams(next, { replace: true })
    changed('Selected SAGE changes saved.')
  }
  return <section className="sage-section sage-stack"><h3>Review source updates</h3>
    <form onSubmit={async event => {
      event.preventDefault()
      setPreview(null); setFields([]); setImages([])
      const result = await reader.run(sagePath(workspace.base, '/preview'), { providerProductId: providerId, productId: product.id })
      if (result) setPreview(result)
    }}><fieldset disabled={blocked}><legend>SAGE source</legend><Field label="SAGE product ID" value={providerId} required pattern="[1-9][0-9]{0,15}" maxLength={16}
      hint="Use the source ID from your SAGE catalog preview. The server checks that it matches this imported product." onChange={event => { setProviderId(event.target.value); setPreview(null) }} />
      <div className="actions"><Action type="submit">Load update preview</Action></div></fieldset></form>
    <SageFeedback action={reader} />
    {preview && <><SageCandidate candidate={preview.candidate} cost={workspace.canViewCosts} />
      <form onSubmit={async event => { event.preventDefault(); accepted(await action.run(sagePath(workspace.base, '/refresh'), { token: preview.token, fields, images })) }}>
        <fieldset disabled={blocked} className="sage-stack"><legend>Choose changes to apply</legend>
          {preview.changes.map(change => <section className="sage-change" key={change.field}>
            <label className="check-label"><input type="checkbox" checked={fields.includes(change.field)} disabled={!['safe', 'unchanged'].includes(change.state)}
              onChange={event => setFields(event.target.checked ? [...fields, change.field] : fields.filter(field => field !== change.field))} />{change.field === 'supplierItemCode' ? 'Supplier item code' : change.field} · {change.state.replaceAll('_', ' ')}</label>
            <div className="sage-comparison">{[['Previously accepted', change.accepted], ['Current product', change.local], ['SAGE update', change.incoming]].map(([label, value]) => <div key={label}><strong>{label}</strong>
              {change.field === 'description' ? <RichText value={value} /> : <p>{value ?? '—'}</p>}</div>)}</div>
            {['conflict', 'local_override'].includes(change.state) && <p>Local edits are preserved. Review them in the product editor before requesting another preview.</p>}
          </section>)}
          <SagePictureSelection pictures={preview.candidate.pictures} selected={images} change={setImages} disabled={blocked} />
          <Action type="submit" disabled={!fields.length || expired}>Apply selected updates</Action>
        </fieldset>
      </form></>}
    <SageFeedback action={action} retry={async () => accepted(await action.retry())} />
  </section>
}

function SageSetup({ product, changed, showTab, onBusyChange }) {
  const workspace = useWorkspace()
  const capability = sageCapabilities(workspace)
  const reader = useSageAction({ idempotent: false })
  const action = useSageAction()
  const [preview, setPreview] = useState(null)
  const [selected, setSelected] = useState([])
  const expired = useSageExpiry(preview?.expiresAt)
  const [codes, setCodes] = useState({})
  const [asset, setAsset] = useState('')
  const [variant, setVariant] = useState('')
  const [pricing, setPricing] = useState(false)
  const [pricingBusy, setPricingBusy] = useState(false)
  const [units, setUnits] = useState({ unitsEnabled: false, salesUnit: '', procurementUnit: '', salesUnitsPerProcurementUnit: '', procurementMinimum: '', procurementMultiple: '' })
  const path = completionPath(workspace.base, product.id)
  const blocked = action.blocked || reader.pending || pricingBusy
  useEffect(() => { onBusyChange(blocked); return () => onBusyChange(false) }, [blocked, onBusyChange])
  useDraftGuard(action.uncertain)
  function accepted(result) { if (result) { setPreview(null); changed('SAGE product setup saved. Load a fresh preview for the next step.') } }
  async function command(kind, body) { accepted(await action.run(`${path}/${kind}`, body)) }
  const selectionKey = selections => JSON.stringify(selections.map(({ dimensionId, valueId }) => ({ dimensionId, valueId })).sort((a, b) => a.dimensionId.localeCompare(b.dimensionId)))
  const alreadyExists = candidate => preview?.variants.some(row => row.status === 'selectable' && selectionKey(row.selections) === selectionKey(candidate.selections))
  const candidateLabel = candidate => candidate.selections.map(selection => {
    const dimension = preview.source.configuration.dimensions.find(row => row.id === selection.dimensionId)
    return `${dimension?.label}: ${dimension?.values.find(row => row.id === selection.valueId)?.label}`
  }).join(' / ')
  const sourceReady = Boolean(preview?.source.configuration) && preview.source.blockers.length === 0
  if (product.status !== 'draft') return <p className="notice">Guided SAGE setup is available for product drafts. Use the existing Variants, Images and Pricing tabs for this product.</p>
  return <section className="sage-section sage-stack"><h3>Complete imported product</h3>
    <p>Load a source preview, tick the supplier variants you sell and save. Options and variants are saved together.</p>
    {!capability.complete && <p className="notice">Setup requires SAGE Add and Product Edit with workspace changes available.</p>}
    <div className="actions"><Action disabled={blocked || !capability.complete} onClick={async () => {
      setPreview(null); setSelected([]); setCodes({}); setAsset(''); setVariant(''); setPricing(false)
      const result = await reader.run(`${path}/preview`, {})
      if (result) setPreview(result)
    }}>{reader.pending ? 'Loading setup…' : 'Load setup preview'}</Action>
      <Action variant="secondary" onClick={() => showTab('configuration')} disabled={action.blocked}>Edit variants manually</Action>
    </div>
    <SageFeedback action={reader} />
    {preview && <>{expired && <p className="notice">This setup preview expired. Load a fresh preview to continue.</p>}<SageWarnings items={preview.blockers} />
      <section className="sage-section"><h3>Configuration</h3><p>Current configuration: {preview.product.configuration.mode}</p>
        {preview.source.configuration?.dimensions.map(dimension => <p key={dimension.id}><strong>{dimension.label}:</strong> {dimension.values.map(value => value.label).join(', ')}</p>)}
        {/* One catalog save carries the source options; with no source variants to pick it carries only those. */}
        <div className="actions">{preview.source.candidates.length === 0 && <Action disabled={blocked || expired || !sourceReady || preview.product.configuration.mode !== 'unresolved'} onClick={() => command('catalog', { token: preview.token, origin: 'provider', candidates: [] })}>Use SAGE configuration</Action>}
          <Action variant="secondary" disabled={blocked} onClick={() => showTab('configuration')}>Keep or edit local configuration</Action></div>
      </section>
      {preview.source.candidates.length > 0 && <form className="sage-section" onSubmit={event => {
        event.preventDefault()
        const confirmedUnits = units.unitsEnabled ? {
          baseUnit: 'item', salesUnit: units.salesUnit, procurementUnit: units.procurementUnit,
          salesUnitsPerProcurementUnit: Number(units.salesUnitsPerProcurementUnit),
          ...(units.procurementMinimum ? { procurementMinimum: Number(units.procurementMinimum) } : {}),
          ...(units.procurementMultiple ? { procurementMultiple: Number(units.procurementMultiple) } : {}),
        } : null
        void command('catalog', { token: preview.token, origin: 'provider', candidates: selected.map(id => ({ id, ...(codes[id] ? { partCode: codes[id] } : {}), ...(confirmedUnits ? { units: confirmedUnits } : {}) })) })
      }}><fieldset className="sage-stack" disabled={blocked || expired || !sourceReady}><legend>Select source variants</legend>
        <p>Tick the supplier combinations you sell. Saving also applies the SAGE colors and sizes shown above.</p>
        <Action variant="text-button" onClick={() => setSelected(preview.source.candidates.filter(candidate => !alreadyExists(candidate)).map(candidate => candidate.id))}>Select all</Action>
        {preview.source.candidates.map(candidate => <div key={candidate.id} className="sage-variant-row"><label className="check-label"><input type="checkbox" checked={selected.includes(candidate.id)} disabled={alreadyExists(candidate)}
          onChange={event => setSelected(event.target.checked ? [...selected, candidate.id] : selected.filter(id => id !== candidate.id))} />{candidateLabel(candidate)}{alreadyExists(candidate) ? ' (already added)' : ''}</label>
          {selected.includes(candidate.id) && <Field label={`Supplier part code for ${candidateLabel(candidate)}`} value={codes[candidate.id] || ''} maxLength={120} onChange={event => setCodes({ ...codes, [candidate.id]: event.target.value })} />}</div>)}
        <PackagingFields values={units} change={patch => setUnits({ ...units, ...patch })} />
        <p>Packaging details apply to every selected variant. Add variants separately when their units differ.</p>
        <Action type="submit" disabled={!selected.length}>Add selected variants</Action>
      </fieldset></form>}
      <section className="sage-section"><h3>Ready images</h3>
        <fieldset disabled={blocked || expired}><div className="form-grid"><Field label="Ready image" value={asset} onChange={event => setAsset(event.target.value)}><option value="">Choose an image</option>{(preview.images?.items || []).filter(image => image.state === 'ready').map((image, index) => <option value={image.id} key={image.id}>{image.name || image.filename || `Ready image ${index + 1}`}</option>)}</Field>
          <Field label="Image placement" value={variant} onChange={event => setVariant(event.target.value)}><option value="">Product cover</option>{preview.variants.filter(row => row.status === 'selectable').map(row => <option key={row.id} value={row.id}>{row.partCode || row.id}</option>)}</Field></div>
          <Action disabled={!asset} onClick={() => command('associate', { token: preview.token, assetId: asset, ...(variant ? { variantId: variant } : {}) })}>Associate selected image</Action></fieldset>
        <Action variant="text-button" disabled={blocked} onClick={() => showTab('images')}>Open Images tab</Action>
      </section>
    </>}
    <SageFeedback action={action} retry={async () => accepted(await action.retry())} />
    {capability.complete && workspace.canViewCosts && <section className="sage-section"><h3>Source pricing</h3><p>Review supplier tiers and confirm units before creating a new pricing draft.</p>
      <Action variant="secondary" disabled={blocked} onClick={() => setPricing(!pricing)}>{pricing ? 'Close source pricing' : 'Review SAGE pricing'}</Action>
      {pricing && <SagePricing product={product} showPricing={() => showTab('pricing')} onBusyChange={setPricingBusy} />}
    </section>}
  </section>
}
