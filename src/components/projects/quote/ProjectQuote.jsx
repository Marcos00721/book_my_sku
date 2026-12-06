import { useCallback, useState } from 'react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { customerQuotePath, decorationPricingPaths, goodsPricingPaths, loadAllLines, projectLinesPath, quoteDraftPaths } from '../../../api/projects'
import { Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { ProjectProducts } from '../ProjectProducts'
import { QuoteSteps } from './QuoteSteps'
import { GoodsPricingStep } from './GoodsPricingStep'
import { DecorationStep } from './DecorationStep'
import { CombineStep } from './CombineStep'
import { draftUsesCurrentPrices } from './quoteHelpers'
import { CustomerQuoteStep } from './CustomerQuoteStep'
import '../../../styles/project-quote.css'

// Read access the quote screens need, with friendly names for the message below.
const requiredGrants = {
  'products.view': 'Products',
  'master_data.view': 'Master data',
  'clients.view': 'Clients',
}

/** "Quote" tab: 1 Products & prices → 2 Decoration → 3 Combine → 4 Quote. */
export function ProjectQuote({ project, goToOrders }) {
  const workspace = useWorkspace()
  const missing = Object.entries(requiredGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  if (missing.length) {
    // Without full quote access the product list is still worth showing.
    return <div className="project-quote">
      <ProjectProducts reference={project.reference} />
      <Empty title="Quote access is limited">
        To price and send quotes you also need view access to: {missing.join(', ')}. Ask your workspace owner.
      </Empty>
    </div>
  }
  return <QuoteWorkspace project={project} goToOrders={goToOrders} />
}

function QuoteWorkspace({ project, goToOrders }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const lines = useResource(projectLinesPath(workspace.base, reference), { load: loadAllLines })
  const goods = useResource(goodsPricingPaths(workspace.base, reference).current)
  const decoration = useResource(decorationPricingPaths(workspace.base, reference).current)
  const draft = useResource(quoteDraftPaths(workspace.base, reference).current)
  const quote = useResource(customerQuotePath(workspace.base, reference))
  const [step, setStep] = useState(null)
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])
  const canEdit = workspace.canWrite('projects.edit')

  const resources = [lines, goods, decoration, draft]
  const firstError = resources.find(resource => resource.error)?.error
  if (resources.some(resource => resource.loading)) return <ListSkeleton variant="list" label="Loading quote…" />
  if (firstError) return <ErrorNotice error={firstError} retry={() => resources.forEach(resource => resource.reload())} />

  const draftReady = draftUsesCurrentPrices(draft.data, goods.data, decoration.data)
  const steps = [
    { key: 'goods', label: 'Products & prices', done: Boolean(goods.data.latestRevisionId) && goods.data.draftComparison !== 'changed' },
    { key: 'decoration', label: 'Decoration', done: Boolean(decoration.data.latestRevisionId) && decoration.data.draftComparison !== 'changed' },
    { key: 'combine', label: 'Combine', done: draftReady },
    { key: 'quote', label: 'Quote', done: quote.data?.quote?.status === 'active' },
  ]
  // Until the user picks a step, open the first one that isn't finished.
  const current = step || (steps.find(item => !item.done) || steps.at(-1)).key

  // After any save: show a message and reload everything (later steps depend on earlier ones).
  function saved(message) {
    setFlash(message)
    for (const resource of [lines, goods, decoration, draft, quote]) resource.reload()
  }

  // Products are added and edited inside step 1; everything priced from them must refresh.
  function productsChanged() {
    for (const resource of [goods, decoration, draft, quote]) resource.reload()
  }

  const shared = { reference, project, lines: lines.data, canEdit, saved, goToStep: setStep }

  return <div className="project-quote">
    <QuoteSteps steps={steps} current={current} onSelect={setStep} />
    <SuccessNotice message={flash} onClose={clearFlash} />
    <section className="panel">
      {current === 'goods' && <GoodsPricingStep {...shared} goods={goods.data} linesResource={lines} productsChanged={productsChanged} />}
      {current === 'decoration' && <DecorationStep {...shared} decoration={decoration.data} />}
      {current === 'combine' && <CombineStep {...shared} goods={goods.data} decoration={decoration.data} draft={draft.data} />}
      {current === 'quote' && (quote.loading
        ? <ListSkeleton variant="list" label="Loading quote…" />
        : quote.error
          ? <ErrorNotice error={quote.error} retry={quote.reload} />
          : <CustomerQuoteStep {...shared} draft={draft.data} draftReady={draftReady} quoteData={quote.data} goToOrders={goToOrders} />)}
    </section>
  </div>
}
