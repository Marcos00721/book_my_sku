import { useCallback, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Lock, PartyPopper, ShieldAlert } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { readData } from '../../../services/workspace'
import {
  customerQuotePath, decorationPricingPaths, goodsPricingPaths, invoiceListPath, loadAllLines, projectLinesPath, quoteDraftPaths, salesOrdersPath,
} from '../../../api/projects'
import { askConfirm } from '../../common/confirm'
import { Badge } from '../../common/Badge'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { ProjectProducts } from '../ProjectProducts'
import { GoodsPricingStep } from '../quote/GoodsPricingStep'
import { DecorationStep } from '../quote/DecorationStep'
import { CombineStep } from '../quote/CombineStep'
import { CustomerQuoteStep } from '../quote/CustomerQuoteStep'
import { ProjectOrders } from '../orders/ProjectOrders'
import { ProjectInvoices } from '../invoices/ProjectInvoices'
import { JourneyStepper } from './JourneyStepper'
import { JourneyGuardContext } from './journeyGuard'
import { ProjectSummary } from './ProjectSummary'
import { STEP_KEYS, journeyStatus, stateLabel, stateTone } from './journeySteps'
import '../../../styles/project-quote.css'
import '../../../styles/project-journey.css'

// Read access the quote steps need, with friendly names for the "access needed" message.
const quoteGrants = { 'products.view': 'Products', 'master_data.view': 'Master data', 'clients.view': 'Clients' }

// After saving one of these steps, the user moves on to the next one.
const advancesAfterSave = new Set(['prices', 'customize', 'charging'])

// Why a step has to wait, in one short sentence.
const lockedReasons = {
  prices: 'Prices are worked out from your products and their quantities.',
  customize: 'Printing and embroidery are priced for each product and quantity.',
  charging: 'You can choose how to charge once product prices and customization are saved.',
  quote: 'The quote is built from your saved prices, customization and charging choice.',
  approval: 'Your client approves a finalized quote.',
  invoice: 'You invoice a confirmed order. It is created when you record your client’s approval.',
}

/**
 * The guided project workflow: one step bar from "Project" to "Invoice", a short
 * explanation of the step on screen, the step itself, and Back / Continue.
 * The step on screen is kept in the address (?step=prices) so the browser's
 * Back button and page refreshes keep the user's place.
 */
export function ProjectJourney({ project, owners, onEditProject, goToEmail }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const [params, setParams] = useSearchParams()
  const [flash, setFlash] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const clearFlash = useCallback(() => setFlash(''), [])
  const dirty = useRef(false)
  const markDirty = useCallback(value => { dirty.current = value }, [])

  const missingGrants = Object.entries(quoteGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  const access = { quote: missingGrants.length === 0 }
  access.invoices = access.quote && workspace.can('invoices.view')
  const canEdit = workspace.canWrite('projects.edit')

  const paths = {
    lines: projectLinesPath(workspace.base, reference),
    goods: access.quote ? goodsPricingPaths(workspace.base, reference).current : null,
    decoration: access.quote ? decorationPricingPaths(workspace.base, reference).current : null,
    draft: access.quote ? quoteDraftPaths(workspace.base, reference).current : null,
    quote: access.quote ? customerQuotePath(workspace.base, reference) : null,
  }
  const lines = useResource(paths.lines, { load: loadAllLines })
  const goods = useResource(paths.goods)
  const decoration = useResource(paths.decoration)
  const draft = useResource(paths.draft)
  const quote = useResource(paths.quote)
  // Orders only exist once a quote is final; invoices only once there is an order.
  const orders = useResource(access.quote && quote.data?.issued ? salesOrdersPath(workspace.base, reference) : null)
  const invoices = useResource(access.invoices && orders.data?.items?.length ? invoiceListPath(workspace.base, reference) : null)

  const core = access.quote ? [lines, goods, decoration, draft, quote] : [lines]
  const status = journeyStatus({
    lines: lines.data, goods: goods.data, decoration: decoration.data, draft: draft.data,
    quote: quote.data, orders: orders.data, invoices: invoices.data,
  }, access)

  const requested = STEP_KEYS.includes(params.get('step')) ? params.get('step') : null
  const current = requested || status.recommended
  const currentStep = status.steps.find(step => step.key === current)
  const index = STEP_KEYS.indexOf(current)

  const setStepParam = useCallback((key, replace) => {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (key) next.set('step', key)
      else next.delete('step')
      return next
    }, { replace })
  }, [setParams])

  async function go(key, { force = false } = {}) {
    if (key === current) return
    if (!force && dirty.current) {
      const leave = await askConfirm({
        title: 'Leave without saving?',
        message: 'You have changes on this step that aren’t saved yet. If you leave now, they will be lost.',
        confirmLabel: 'Leave without saving', cancelLabel: 'Stay on this step', tone: 'danger',
      })
      if (!leave) return
    }
    dirty.current = false
    setStepParam(key, false)
  }

  // Keep the user on this step when something changes inside it, even if the
  // suggested step moves on (for example after adding the first product).
  function pin() {
    if (!requested) setStepParam(current, true)
  }

  // Reload everything the quote steps use, then show the result.
  // Later steps are built on earlier ones, so they always refresh together.
  async function refreshQuote() {
    setRefreshing(true)
    try {
      const [lineData, goodsData, decorationData, draftData, quoteData] = await Promise.all([
        loadAllLines(paths.lines), readData(paths.goods), readData(paths.decoration), readData(paths.draft), readData(paths.quote),
      ])
      lines.accept(lineData)
      goods.accept(goodsData)
      decoration.accept(decorationData)
      draft.accept(draftData)
      quote.accept(quoteData)
    } catch {
      for (const resource of core) resource.reload()
    } finally {
      orders.reload()
      invoices.reload()
      setRefreshing(false)
    }
  }

  // A quote step was saved: say so, refresh, and move on where that makes sense.
  function saved(message) {
    setFlash(message)
    dirty.current = false
    if (advancesAfterSave.has(current)) setStepParam(STEP_KEYS[index + 1], false)
    else pin()
    refreshQuote()
  }

  function productsChanged() {
    pin()
    for (const resource of [goods, decoration, draft, quote]) resource.reload()
  }

  const firstLoad = core.some(resource => resource.loading && !resource.data)
  const coreError = core.find(resource => resource.error)?.error
  if (firstLoad) return <div className="journey"><ListSkeleton variant="list" label="Loading your project steps…" /></div>
  if (coreError && core.some(resource => !resource.data)) {
    return <div className="journey"><ErrorNotice error={coreError} retry={() => core.forEach(resource => resource.reload())} /></div>
  }

  // Wait for the step's own data (orders, invoices) before showing it.
  const contentReady = !refreshing && (requested ? currentStep.state !== 'loading' : !status.loading)
  const shared = { reference, project, lines: lines.data, canEdit, saved, goToStep: key => go(key) }
  const nextKey = STEP_KEYS[index + 1]
  const prevKey = STEP_KEYS[index - 1]
  const stepByKey = key => status.steps.find(step => step.key === key)
  const finished = status.allDone && current === 'invoice'

  let content
  if (!contentReady) content = <section className="panel"><ListSkeleton variant="list" label="Loading this step…" /></section>
  else if (currentStep.state === 'no-access') {
    content = <Empty title="You need more access for this step" icon={<ShieldAlert size={27} aria-hidden="true" />}>
      {current === 'invoice' && access.quote
        ? 'Ask your workspace owner for view access to Invoices.'
        : `Ask your workspace owner for view access to: ${missingGrants.join(', ')}.`}
    </Empty>
  } else if (currentStep.state === 'locked') {
    content = <LockedStep step={currentStep} blocker={stepByKey(currentStep.blockedBy)} go={go} />
  } else {
    content = {
      project: <ProjectSummary project={project} owners={owners} canEdit={canEdit} onEdit={onEditProject} />,
      products: <section className="panel journey-body">
        <ProjectProducts embedded reference={reference} lines={lines} onChanged={productsChanged} />
      </section>,
      prices: <section className="panel journey-body"><GoodsPricingStep {...shared} goods={goods.data} /></section>,
      customize: <section className="panel journey-body"><DecorationStep {...shared} decoration={decoration.data} /></section>,
      charging: <section className="panel journey-body">
        <CombineStep {...shared} goods={goods.data} decoration={decoration.data} draft={draft.data} />
      </section>,
      quote: <section className="panel journey-body">
        <CustomerQuoteStep {...shared} goods={goods.data} decoration={decoration.data} draft={draft.data} quoteData={quote.data}
          draftReady={stepByKey('charging').state === 'done'}
          goToOrders={() => go('approval')} goToEmail={goToEmail} />
      </section>,
      approval: <ProjectOrders project={project} goToQuote={() => go('quote')} goToInvoices={() => go('invoice')}
        onChanged={() => { pin(); quote.reload(); orders.reload() }} />,
      invoice: <ProjectInvoices project={project} goToOrders={() => go('approval')}
        onChanged={() => { pin(); invoices.reload() }} />,
    }[current]
  }

  return <JourneyGuardContext.Provider value={markDirty}>
    <div className="journey">
      <section className="journey-card" aria-labelledby="journey-step-title">
        <JourneyStepper steps={status.steps} current={current} recommended={status.recommended} onSelect={key => go(key)} />
        <div className={finished ? 'journey-guide is-finished' : 'journey-guide'}>
          <div className="journey-guide-text">
            <p className="journey-eyebrow">
              {finished ? 'All 8 steps done' : `Step ${currentStep.number} of ${STEP_KEYS.length} · ${currentStep.label}`}
            </p>
            <h2 id="journey-step-title">
              {finished && <PartyPopper size={22} aria-hidden="true" />}
              {finished ? 'All set! This project is quoted, approved and invoiced.' : currentStep.title}
            </h2>
            <p className="journey-hint">
              {finished ? 'You can still create more invoices, download PDFs or plan purchasing from the confirmed order.' : currentStep.hint}
            </p>
            {currentStep.state === 'done' && currentStep.detail && !finished && <p className="journey-detail">
              <CheckCircle2 size={16} aria-hidden="true" />{currentStep.detail}
            </p>}
            {currentStep.state === 'attention' && currentStep.detail && <p className="journey-detail is-attention">{currentStep.detail}</p>}
          </div>
          <Badge tone={stateTone(currentStep)} className="journey-state">{stateLabel(currentStep)}</Badge>
        </div>
      </section>

      <SuccessNotice message={flash} onClose={clearFlash} />
      {content}

      <nav className="journey-footer" aria-label="Step navigation">
        {prevKey
          ? <Action variant="secondary" onClick={() => go(prevKey)}>
              <ArrowLeft size={16} aria-hidden="true" /><span>Back<span className="journey-footer-name"> to {stepByKey(prevKey).label}</span></span>
            </Action>
          : <span />}
        {nextKey && <Action variant={currentStep.state === 'done' ? '' : 'secondary'} onClick={() => go(nextKey)}>
          <span>Continue<span className="journey-footer-name"> to {stepByKey(nextKey).label}</span></span><ArrowRight size={16} aria-hidden="true" />
        </Action>}
      </nav>
    </div>
  </JourneyGuardContext.Provider>
}

function LockedStep({ step, blocker, go }) {
  return <section className="panel journey-locked">
    <span className="journey-locked-icon" aria-hidden="true"><Lock size={20} /></span>
    <div>
      <h3>First, finish step {blocker.number}: {blocker.label}</h3>
      <p className="muted">{lockedReasons[step.key]}</p>
    </div>
    <Action onClick={() => go(blocker.key)}>Go to step {blocker.number}</Action>
  </section>
}
