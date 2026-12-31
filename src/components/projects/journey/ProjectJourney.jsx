import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, PartyPopper, ShieldAlert } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { readData } from '../../../services/workspace'
import {
  customerQuotePath, decorationPricingPaths, goodsPricingPaths, invoiceListPath, loadAllLines, projectLinesPath, quoteDraftPaths, revisingQuote,
  loadProcurementPlan, procurementPlanPath, salesOrdersPath, sharesQuoteDirectly, unlockQuoteRequest,
} from '../../../api/projects'
import { askConfirm } from '../../common/confirm'
import { Action, Empty, ErrorNotice, ListSkeleton } from '../../workspace/Elements'
import { SuccessNotice } from '../SuccessNotice'
import { ProductsStep } from '../products/ProductsStep'
import { AcceptanceDialog } from '../quote/AcceptanceDialog'
import { ApprovedQuote } from '../quote/ApprovedQuote'
import { CustomerQuoteStep } from '../quote/CustomerQuoteStep'
import { QuoteStep } from '../quote/QuoteStep'
import { ReasonDialog } from '../quote/ReasonDialog'
import { PurchaseStep } from '../procurement/PurchaseStep'
import { ProjectInvoices } from '../invoices/ProjectInvoices'
import { JourneyStepper } from './JourneyStepper'
import { JourneyGuardContext } from './journeyGuard'
import { STEP_KEYS, journeyStatus, stepFromAddress } from './journeySteps'
import '../../../styles/project-quote.css'
import '../../../styles/project-purchase.css'
import '../../../styles/project-journey.css'

// Read access prices and quotes need, with friendly names for the "access needed" message.
const quoteGrants = { 'products.view': 'Products', 'master_data.view': 'Master data', 'clients.view': 'Clients' }

/**
 * The guided project: one step bar from "Products" to "Invoice", one line saying what to
 * do, and the step itself. The step on screen is kept in the address (?step=quote) so the
 * browser's Back button and page refreshes keep the user's place.
 */
export function ProjectJourney({ project, reloadProject, goToEmail }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const [params, setParams] = useSearchParams()
  const [flash, setFlash] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [changingQuote, setChangingQuote] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const [recording, setRecording] = useState(false)
  const clearFlash = useCallback(() => setFlash(''), [])
  const dirty = useRef(false)
  const markDirty = useCallback(value => { dirty.current = value }, [])

  const missingGrants = Object.entries(quoteGrants).filter(([grant]) => !workspace.can(grant)).map(([, name]) => name)
  const access = { quote: missingGrants.length === 0 }
  access.invoices = access.quote && workspace.can('invoices.view')
  const canEdit = workspace.canWrite('projects.edit')
  access.purchase = access.quote && workspace.can('suppliers.view') && workspace.can('projects.edit')
  // Placing an order shows cost prices, so only the owner does it.
  access.issue = workspace.owner
  // An approved quote that was opened for changes: products, prices and the quote can change
  // again, and the order stays as approved until the client approves the new version.
  const revising = revisingQuote(project)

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
  const order = orders.data?.items?.[0]
  // The owner also gets costs and PO documents; people who can edit also get starting values.
  const purchasing = useResource(access.purchase && order ? procurementPlanPath(workspace.base, reference, order._id, undefined,
    { includeCosts: workspace.owner, includeSuggestions: canEdit }) : null, { load: loadProcurementPlan, retainDataOnError: true })

  // Where the client's answer stands (project.business); older servers don't say, so fall back.
  const business = project.business
  const accepted = business?.acceptedBasis
  const issued = quote.data?.issued
  const revisedWaiting = Boolean(accepted?.active && issued && issued.issuedRevisionId !== accepted.issuedRevisionId)

  const core = access.quote ? [lines, goods, decoration, draft, quote] : [lines]
  const status = journeyStatus({
    lines: lines.data, goods: goods.data, decoration: decoration.data, draft: draft.data,
    quote: quote.data, orders: orders.data, invoices: invoices.data,
    purchasing: purchasing.data || (purchasing.error ? { failed: true } : null), revising, beingChanged: revising && !revisedWaiting,
  }, access)

  const requested = stepFromAddress(params.get('step'))
  // A link can ask for a step that still waits for an earlier one. Open the step
  // to finish first, instead of a screen that only says "go back".
  const asked = requested && status.steps.find(step => step.key === requested)
  const waitsFor = asked?.state === 'locked' && !status.loading ? asked.blockedBy : null
  const current = waitsFor || requested || status.recommended
  const currentStep = status.steps.find(step => step.key === current)
  const index = STEP_KEYS.indexOf(current)

  const setStepParam = useCallback((key, replace) => {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      next.set('step', key)
      return next
    }, { replace })
  }, [setParams])

  // Keep the address on the step that is really shown, so the user stays on it
  // while they work and Back does not return to the waiting step.
  useEffect(() => {
    if (waitsFor) setStepParam(waitsFor, true)
  }, [waitsFor, setStepParam])

  async function go(key) {
    if (key === current) return
    if (dirty.current) {
      const leave = await askConfirm({
        title: 'Leave without saving?',
        message: 'You have changes here that aren’t saved yet. If you leave now, they will be lost.',
        confirmLabel: 'Leave without saving', cancelLabel: 'Stay here', tone: 'danger',
      })
      if (!leave) return
    }
    openStep(key)
  }

  function openStep(key) {
    dirty.current = false
    setChangingQuote(false)
    setStepParam(key, false)
    window.scrollTo({ top: 0 })
  }

  // Keep the user on this step when something changes inside it, even if the
  // suggested step moves on (for example after the last quantity is saved).
  function pin() {
    if (!requested) setStepParam(current, true)
  }

  // Reload everything the steps share. Later steps are built on earlier ones,
  // so they always refresh together.
  async function refreshAll() {
    try {
      const reads = [loadAllLines(paths.lines)]
      if (access.quote) reads.push(readData(paths.goods), readData(paths.decoration), readData(paths.draft), readData(paths.quote))
      const results = await Promise.all(reads)
      core.forEach((resource, position) => resource.accept(results[position]))
    } catch {
      for (const resource of core) resource.reload()
    } finally {
      orders.reload()
      invoices.reload()
      purchasing.reload()
    }
  }

  // Editing the project (name, dates, client contact) affects saved prices and quotes.
  const latestRefresh = useRef(null)
  useEffect(() => { latestRefresh.current = refreshAll })
  const revision = useRef(project.revision)
  useEffect(() => {
    if (revision.current === project.revision) return
    revision.current = project.revision
    latestRefresh.current()
  }, [project.revision])

  // The quote changed: say so and show the fresh version.
  async function saved(message) {
    setFlash(message)
    dirty.current = false
    pin()
    setRefreshing(true)
    await refreshAll()
    setRefreshing(false)
  }

  // Previewing saves the quote first, which gives it a new version. Read it again
  // without closing the form the user is working in.
  async function refreshQuote() {
    pin()
    quote.accept(await readData(paths.quote))
  }

  // A quote save answers with everything the next save needs, so nothing is read again.
  const latestQuote = useRef(null)
  useEffect(() => { latestQuote.current = quote.data })
  const acceptQuote = quote.accept
  const quoteSaved = useCallback(result => {
    const current = latestQuote.current
    if (!current) return
    const { preparation, changedSinceIssue = false, draft: pins, readiness, unfinished, draftSave, replayed, ...receipt } = result
    void draftSave
    void replayed
    const next = {
      ...current,
      quote: { status: 'unissued', ...current.quote, ...receipt, preparation, changedSinceIssue },
      draft: pins ?? current.draft, readiness: readiness ?? current.readiness, unfinished: unfinished ?? null,
    }
    latestQuote.current = next
    acceptQuote(next)
  }, [acceptQuote])

  const firstLoad = core.some(resource => resource.loading && !resource.data)
  const coreError = core.find(resource => resource.error)?.error
  if (firstLoad) return <div className="journey"><ListSkeleton variant="list" label="Loading your project…" /></div>
  if (coreError && core.some(resource => !resource.data)) {
    return <div className="journey"><ErrorNotice error={coreError} retry={() => core.forEach(resource => resource.reload())} /></div>
  }

  // Wait for the step's own data (orders, invoices) before showing it.
  const contentReady = !refreshing && (requested ? currentStep.state !== 'loading' : !status.loading)
  const nextKey = STEP_KEYS[index + 1]
  const prevKey = STEP_KEYS[index - 1]
  const stepByKey = key => status.steps.find(step => step.key === key)
  const finished = status.allDone && current === 'invoice'
  const lockedByOrder = Boolean(order) && !revising

  const unlockOrder = business?.allowedActions?.unlockQuote ? () => { pin(); setUnlocking(true) } : null
  // Recording a "yes": the server decides when it knows this version of the quote.
  const serverKnows = business?.quote && business.quote.issuedRevisionId === issued?.issuedRevisionId
  const approval = {
    canRecord: Boolean(issued) && quote.data.quote.status === 'active' && !lockedByOrder && (!revising || revisedWaiting)
      && (serverKnows ? Boolean(business.allowedActions?.recordApproval) : canEdit),
    record: () => setRecording(true),
    askedForChanges: business?.commercialStatus === 'changes_requested' && serverKnows,
    response: business?.quote?.lastResponse,
  }
  // The shared quote changed: the project itself knows who may do what next.
  const quoteChanged = async message => {
    reloadProject?.()
    await saved(message)
  }
  const lateError = [orders, invoices].find(resource => resource.error && !resource.data)

  let content
  // A waiting step is only here for a moment, until the step before it has loaded.
  if (!contentReady && lateError) content = <section className="panel"><ErrorNotice error={lateError.error} retry={lateError.reload} /></section>
  else if (!contentReady || currentStep.state === 'locked') content = <section className="panel"><ListSkeleton variant="list" label="Loading this step…" /></section>
  else if (currentStep.state === 'no-access') {
    content = <Empty title="You need more access for this step" icon={<ShieldAlert size={27} aria-hidden="true" />}>
      {current === 'invoice' && access.quote
        ? 'Ask your workspace owner for view access to Invoices.'
        : current === 'purchase' && access.quote
          ? 'Ask your workspace owner for view access to Suppliers and edit access to Projects.'
          : `Ask your workspace owner for view access to: ${missingGrants.join(', ')}.`}
    </Empty>
  } else {
    content = {
      products: () => <ProductsStep reference={reference} project={project} lines={lines} goods={goods} decoration={decoration} draft={draft}
        canEdit={canEdit} showPrices={access.quote} missingAccess={missingGrants}
        lock={productsLock({
          quote: quote.data, orders: orders.data, order: lockedByOrder ? order : null, changing: changingQuote || revising,
          unlock: () => { pin(); setChangingQuote(true) },
          unlockOrder,
        })}
        refresh={refreshAll} keepStep={pin} notify={setFlash}
        openQuote={message => { setFlash(message); openStep('quote') }} />,
      quote: () => <section className="panel journey-body">
        {/* After approval the quote is only shown: a new version would create a second order. */}
        {lockedByOrder
          ? <ApprovedQuote reference={reference} order={order} quoteData={quote.data} unlock={unlockOrder}
              cancelled={business?.commercialStatus === 'agreement_cancelled'} />
          : sharesQuoteDirectly(quote.data)
            ? <QuoteStep reference={reference} project={project} lines={lines.data} goods={goods.data} decoration={decoration.data} draft={draft.data}
                quoteData={quote.data} draftReady={stepByKey('products').state === 'done'} canEdit={canEdit} approval={approval}
                revising={revising} saved={quoteChanged} quoteSaved={quoteSaved} refreshQuote={refreshQuote} goToProducts={() => go('products')} />
            // A server that still finalizes quotes in a separate step.
            : <CustomerQuoteStep reference={reference} project={project} lines={lines.data} goods={goods.data} decoration={decoration.data} draft={draft.data}
                quoteData={quote.data} draftReady={stepByKey('products').state === 'done'} canEdit={canEdit} approval={approval}
                revising={revising} saved={quoteChanged} refreshQuote={refreshQuote} goToProducts={() => go('products')} goToEmail={goToEmail} />}
      </section>,
      purchase: () => <PurchaseStep reference={reference} order={order} purchasing={purchasing} onChanged={pin} />,
      invoice: () => <ProjectInvoices project={project} goToQuote={() => go('quote')}
        onChanged={() => { pin(); invoices.reload() }} />,
    }[current]()
  }

  return <JourneyGuardContext.Provider value={markDirty}>
    <div className="journey">
      <section className="journey-card" aria-labelledby="journey-step-title">
        <JourneyStepper steps={status.steps} current={current} recommended={status.recommended} onSelect={key => go(key)} />
        <div className={finished ? 'journey-guide is-finished' : 'journey-guide'}>
          <h2 id="journey-step-title">
            {finished && <PartyPopper size={22} aria-hidden="true" />}
            {finished ? 'All done! This project is quoted, approved and invoiced.' : currentStep.title}
          </h2>
          <p className="journey-hint">
            {finished ? 'You can still create more invoices, download PDFs and follow your supplier orders.' : currentStep.hint}
          </p>
          {currentStep.state === 'attention' && currentStep.detail && <p className="journey-detail is-attention">{currentStep.detail}</p>}
        </div>
      </section>

      <SuccessNotice message={flash} onClose={clearFlash} />
      {revising && current !== 'purchase' && current !== 'invoice' && <div className="quote-callout is-warning journey-revising">
        <ShieldAlert size={16} aria-hidden="true" />
        <p>You’re changing the approved quote. Order {order?.orderNumber || ''} stays as approved until your client approves the new version.</p>
      </div>}
      {content}
      {unlocking && <ReasonDialog title="Change the approved quote?"
        description="Your products, prices and quote open for changes. The approved order stays as it is until your client approves the new version."
        actionLabel="Open for changes" buildRequest={reason => unlockQuoteRequest(workspace.base, project, reason)}
        close={() => setUnlocking(false)}
        done={() => {
          setUnlocking(false)
          setFlash('The quote is open for changes. Change the products, then make the new version of the quote.')
          reloadProject?.()
        }} />}

      {recording && issued && <AcceptanceDialog reference={reference} clientId={project.clientId} contactId={project.contactId}
        quoteNumber={quote.data.quote.quoteNumber} issued={issued} revised={revisedWaiting} close={() => setRecording(false)}
        done={receipt => {
          setRecording(false)
          quoteChanged(revisedWaiting
            ? `Order ${receipt.orderNumber || accepted.orderNumber} is updated to the new quote.`
            : `Approved! Order ${receipt.orderNumber} is confirmed.`)
        }} />}

      {prevKey && <nav className="journey-footer" aria-label="Step navigation">
        <Action variant="text-button" onClick={() => go(prevKey)}>
          <ArrowLeft size={16} aria-hidden="true" />Back to {stepByKey(prevKey).label.toLowerCase()}
        </Action>
        {nextKey && (currentStep.state === 'done' || (current === 'purchase' && stepByKey('invoice').state !== 'locked')) && <Action variant={currentStep.state === 'done' ? '' : 'secondary'} onClick={() => go(nextKey)}>
          Continue to {stepByKey(nextKey).label.toLowerCase()}<ArrowRight size={16} aria-hidden="true" />
        </Action>}
      </nav>}
    </div>
  </JourneyGuardContext.Provider>
}

/**
 * Products can't change once there is an order. With a final quote they can, but only
 * after the user says so, because the client has already seen those prices.
 */
function productsLock({ quote, orders, order, changing, unlock, unlockOrder }) {
  if (order) {
    return unlockOrder
      ? {
          title: `Order ${order.orderNumber} is approved`,
          text: 'Products and prices are locked, so the quote, the order and the invoice match. If your client wants changes, open the quote for changes.',
          unlock: unlockOrder,
          unlockLabel: 'Change approved quote',
        }
      : {
          title: `Order ${order.orderNumber} is approved`,
          text: 'Products and prices are locked, so the quote, the order and the invoice always match. For something extra, start a new project.',
        }
  }
  if (!quote?.issued || quote.quote.status !== 'active' || changing) return null
  return {
    title: `Quote ${quote.quote.quoteNumber} is final`,
    text: 'Your client has these products and prices. If they want something different, change it and make a new version of the quote.',
    // Wait until we know there is no order yet.
    unlock: orders ? unlock : null,
  }
}
