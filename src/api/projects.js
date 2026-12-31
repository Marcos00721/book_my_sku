// All Project module API calls live here.
// `base` is the organization URL from the workspace, e.g. `/organizations/<id>`.
// Reads return plain paths for `useResource(path)`; writes call `mutate`,
// which adds the Idempotency-Key header and safely retries uncertain saves.
import { api, downloadBytes } from '../services/api'
import { mutate, queryPath, readData } from '../services/workspace'

// ---------- Projects ----------

export function projectListPath(base, filters) {
  return queryPath(`${base}/projects`, { limit: 25, ...filters })
}

export function projectPath(base, reference) {
  return `${base}/projects/${reference}`
}

// One request opens a project with its summary: client name, people, totals, payment.
// A server from before that summary refuses the extra word; it is then asked the old way.
const withoutOverview = new Set()
export async function readProjectWithOverview(path, options) {
  const base = path.split('/projects/')[0]
  if (!withoutOverview.has(base)) {
    try {
      return await readData(`${path}?view=overview`, options)
    } catch (error) {
      if (![400, 422].includes(error.status)) throw error
      withoutOverview.add(base)
    }
  }
  return readData(path, options)
}

export function projectActivityPath(base, reference, beforeRevision) {
  return queryPath(`${projectPath(base, reference)}/activity`, { limit: 25, beforeRevision })
}

// People who can be assigned as owner / representatives.
export function assignmentOptionsPath(base, clientId) {
  return queryPath(`${base}/assignment-options`, { purpose: 'project', clientId, limit: 50 })
}

// Used with useMutation().run(...) so the dialog can show "Retry same request".
export function createProjectRequest(base, payload) {
  return ['post', `${base}/projects`, payload]
}

export function updateProjectRequest(base, reference, payload) {
  return ['patch', projectPath(base, reference), payload]
}

// ---------- Project status (backend docs project-ux-api.md) ----------
// `project.business` says where the quote stands and what the user may do next.

export const workStages = { planning: 'Planning', sourcing: 'Sourcing', production: 'Production', delivery: 'Delivery' }

// Only a note for the team: it doesn't approve, ship, bill or close anything.
export function workStageRequest(base, project, stage) {
  return ['patch', projectPath(base, project.reference), { expectedRevision: project.revision, operationalTracking: stage }]
}

// Opens an approved quote for changes. The approved order stays as it is until the
// client approves the revised quote.
export function unlockQuoteRequest(base, project, reason) {
  return ['patch', projectPath(base, project.reference), {
    expectedRevision: project.revision,
    commercial: { action: 'unlock_quote', expectedCommercialRevision: project.business.commercial.revision, reason: reason.trim() },
  }]
}

// True while an approved quote is open for changes.
export const revisingQuote = project => project?.business?.commercial?.phase === 'preparing_revision'

// ---------- Project products (line items) ----------

function linesPath(base, reference) {
  return `${projectPath(base, reference)}/lines`
}

export function projectLinesPath(base, reference) {
  return linesPath(base, reference)
}

// A project can hold up to 100 lines and the API pages 50 at a time,
// so we read every page and return one combined list.
export async function loadAllLines(path, { signal } = {}) {
  let before
  let items = []
  let data
  do {
    data = await readData(queryPath(path, { limit: 50, before }), { signal })
    items = items.concat(data.items || [])
    before = data.next || undefined
  } while (before)
  return { ...data, items, next: null }
}

export function addLineRequest(base, reference, payload) {
  return ['post', linesPath(base, reference), payload]
}

export function editLineRequest(base, reference, lineId, payload) {
  return ['patch', `${linesPath(base, reference)}/${lineId}`, payload]
}

// Adds, edits and removes several products in one save: all of them or none.
// Each row is { action: 'add' | 'edit' | 'remove', … } with the fields of its single
// request, without expectedSetRevision. A server without this route answers 404.
export function saveLinesRequest(base, reference, setRevision, rows) {
  return ['patch', linesPath(base, reference), { expectedSetRevision: setRevision, lines: rows }]
}

// Servers that answered "no such route" once are not asked again.
const withoutBulkLines = new Set()
export const savesLinesTogether = base => !withoutBulkLines.has(base)
export function linesRouteMissing(base, error) {
  // The project itself was just read, so a plain 404 here means the route doesn't exist yet.
  const missing = (error?.status === 404 && (!error.code || ['NOT_FOUND', 'REQUEST_FAILED'].includes(error.code))) || error?.status === 405
  if (missing) withoutBulkLines.add(base)
  return missing
}

export function removeLine(base, reference, line, setRevision) {
  return mutate('delete', `${linesPath(base, reference)}/${line._id}`, {
    expectedSetRevision: setRevision,
    expectedLineRevision: line.revision,
  })
}

export function reorderLines(base, reference, lineIds, setRevision) {
  return mutate('put', `${linesPath(base, reference)}/order`, {
    expectedSetRevision: setRevision,
    lineIds,
  })
}

// The product changed in the catalog after it was added: bring the line up to date.
// Quantities and prices stay as they are. Returns the new `setRevision`.
export async function updateLineFromCatalog(base, reference, line, setRevision, product) {
  const path = `${linesPath(base, reference)}/${line._id}`
  const source = { expectedProductRevision: product.revision, expectedSupplierRevision: product.supplier?.revision ?? 0 }
  const preview = (await api.post(`${path}/refresh-preview`, source)).data
  return mutate('post', `${path}/refresh`, {
    expectedSetRevision: setRevision,
    expectedLineRevision: preview.lineRevision,
    ...source,
    expectedSourceDigest: preview.catalog.sourceDigest,
  })
}

// ---------- Catalog reads used by the product picker ----------

// Products that can be added to a project, a page at a time.
export function pickableProductsPath(base, { search, after } = {}) {
  return queryPath(`${base}/products`, { status: 'active', search, limit: 24, after })
}

export function productPath(base, productId) {
  return `${base}/products/${productId}`
}

export function productVariantsPath(base, productId) {
  return queryPath(`${productPath(base, productId)}/variants`, { status: 'selectable' })
}

// Variants come 50 per page; read them all so the user sees every option.
export async function loadAllVariants(path, { signal } = {}) {
  let after
  let items = []
  let data
  do {
    data = await readData(queryPath(path, { limit: 50, after }), { signal })
    items = items.concat(data.items || [])
    after = data.next || undefined
  } while (after)
  return { ...data, items, next: null }
}

// ---------- Customer quote (step 4) ----------
// Every quote write needs `expectedQuoteRevision`: the current quote.quoteRevision,
// or 0 before the quote is first saved.

function quotePath(base, reference) {
  return `${projectPath(base, reference)}/quote`
}

export function customerQuotePath(base, reference) {
  return quotePath(base, reference)
}

export function issuedQuotesPath(base, reference) {
  return `${quotePath(base, reference)}/issued-revisions`
}

// Saves the whole preparation form. The API replaces it, it does not merge.
export function saveQuotePreparationRequest(base, reference, expectedQuoteRevision, preparation) {
  return ['put', `${quotePath(base, reference)}/preparation`, { expectedQuoteRevision, preparation }]
}

// ---------- Quote: save, preview, share (backend docs customer-quotes-api.md) ----------
// A server with this contract adds `readiness` to GET /quote. A quote is issued when it
// is shared: by copying the client link or by sending it by email. Nothing else issues it.

export const sharesQuoteDirectly = quoteData => Boolean(quoteData?.readiness)

// The first save of a quote: the server proposes the billing address, contact, terms, tax
// choice and a 30-day validity for whatever is left out. `timezone` is only used for that
// validity while the workspace has no timezone of its own.
export function startQuoteRequest(base, reference, preparation) {
  return ['put', `${quotePath(base, reference)}/preparation`, {
    expectedQuoteRevision: 0,
    preparation,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }]
}

// The exact document the client would get. Read-only: no number, link or email.
export async function previewQuote(base, reference, expectedQuoteRevision) {
  const response = await api.post(`${quotePath(base, reference)}/preview`, { expectedQuoteRevision })
  return response.data
}

// `target` names what to share: { expectedQuoteRevision } for the quote as saved (it is
// issued if needed), or { issuedRevisionId } for exactly one version already issued.
export function shareQuoteLinkRequest(base, reference, target) {
  return ['post', `${quotePath(base, reference)}/customer-preview`, { action: 'create', ...target }]
}

// Issues the quote if needed, puts the approval link in the PDF and queues one email.
export function sendQuoteRequest(base, reference, body) {
  return ['post', `${quotePath(base, reference)}/send`, { ...body, authorizeDispatch: true }]
}

// Read-only check that returns the customer document preview and a review digest.
export async function reviewQuoteForIssue(base, reference, expectedQuoteRevision) {
  const response = await api.post(`${quotePath(base, reference)}/issue-review`, { expectedQuoteRevision })
  return response.data
}

export function issueQuoteRequest(base, reference, expectedQuoteRevision, expectedReviewDigest) {
  return ['post', issuedQuotesPath(base, reference), { expectedQuoteRevision, expectedReviewDigest }]
}

export function withdrawQuoteRequest(base, reference, expectedQuoteRevision, issuedRevisionId, reason) {
  return ['post', `${quotePath(base, reference)}/withdraw`, { expectedQuoteRevision, issuedRevisionId, reason }]
}

export function reopenQuoteRequest(base, reference, expectedQuoteRevision, issuedRevisionId, reason, validity) {
  return ['post', `${quotePath(base, reference)}/reopen`, { expectedQuoteRevision, issuedRevisionId, reason, validity }]
}

// ---------- Quote PDF ----------

// Creates the PDF for the current issued quote, or returns the one that already exists.
// Answers right away; `readiness` is "ready" or "pending_or_interrupted".
export function requestQuotePdf(base, reference, issued) {
  return mutate('post', `${quotePath(base, reference)}/pdf-artifacts`, {
    issuedRevisionId: issued.issuedRevisionId,
    expectedDocumentHash: issued.documentHash,
    validityOperationId: issued.validityOperationId,
    selection: 'current',
  })
}

export function readQuotePdf(base, reference, artifactId) {
  return readData(`${quotePath(base, reference)}/pdf-artifacts/${artifactId}`)
}

// `downloadPath` from the API already starts with /api/v1; our client adds that itself.
export function downloadQuotePdf(downloadPath) {
  return downloadBytes(downloadPath.replace(/^\/api\/v1/, ''))
}

// ---------- Client details used by the quote form ----------

export function clientPath(base, clientId) {
  return `${base}/clients/${clientId}`
}

export function clientAddressesPath(base, clientId, usage) {
  return queryPath(`${clientPath(base, clientId)}/addresses`, { usage, state: 'active', limit: 50 })
}

export function clientContactsPath(base, clientId) {
  return queryPath(`${clientPath(base, clientId)}/contacts`, { state: 'active', limit: 50 })
}

// ---------- Step 1: product prices ----------
// "Review" calls are read-only checks that return a reviewDigest.
// "Save" sends the same body again (without reviewForSave) plus that digest.

function pricingHeadPaths(base, reference, kind) {
  const root = `${projectPath(base, reference)}/${kind}`
  return { current: `${root}/current`, history: root }
}

export const goodsPricingPaths = (base, reference) => pricingHeadPaths(base, reference, 'goods-pricing-revisions')
export const decorationPricingPaths = (base, reference) => pricingHeadPaths(base, reference, 'decoration-pricing-revisions')
export const quoteDraftPaths = (base, reference) => pricingHeadPaths(base, reference, 'quote-draft-revisions')

export async function reviewGoodsPricing(base, reference, body) {
  const response = await api.post(`${linesPath(base, reference)}/goods-preview`, { ...body, reviewForSave: true })
  return response.data
}

export function saveGoodsPricingRequest(base, reference, body, reviewDigest) {
  return ['post', goodsPricingPaths(base, reference).history, { ...body, expectedReviewDigest: reviewDigest }]
}

/**
 * Price schedules a product can be priced with right now. Each choice is
 * { key, label, pricing, rates } where `pricing` is the selector the API expects and
 * `rates` holds the selling prices per option, so totals can follow the user's typing:
 * { [variantId]: [{ from, until, price }] }, or null when the API doesn't give them.
 */
export async function loadPricingChoices(base, productId, now = new Date()) {
  const root = `${productPath(base, productId)}/pricing`
  const choices = []

  const tables = await readData(`${root}/tables`).catch(() => null)
  const tableVersionId = tables?.source?.current?.versionId
  if (tableVersionId) {
    choices.push({
      key: `tables:${tableVersionId}`, label: 'Price tables',
      pricing: { kind: 'price-tables', versionId: tableVersionId }, rates: tables.current ? tableRates(tables.current) : null,
    })
    // Without this blocker the product has no older kind of price list to look for.
    if (tables.blocker === null) return choices
  }

  // Published schedules include old versions too, so keep only the one active now.
  let after
  do {
    const page = await readData(queryPath(`${root}/schedules`, { kind: 'published', limit: 50, after }))
    for (const item of page.items || []) {
      const started = new Date(item.start) <= now
      const notEnded = !item.end || now < new Date(item.end)
      if (!started || !notEnded) continue
      if (item.pricingMode === 'basic') {
        choices.push({ key: `basic:${item.id}`, label: 'Basic pricing', pricing: { kind: 'basic', versionId: item.id }, rates: scheduleRates(item) })
      } else {
        const { agreementId, accountId, warehouseId } = item
        choices.push({
          key: `manual:${item.id}`,
          label: `Price list · ${[agreementId, accountId, warehouseId].join(' / ')}`,
          pricing: { versionId: item.id, agreementId, accountId, warehouseId },
          rates: scheduleRates(item),
        })
      }
    }
    after = page.next || undefined
  } while (after)
  return choices
}

function tableRates(tables) {
  const rates = {}
  for (const table of tables) {
    const bands = table.breaks.map(row => ({ from: row.from, until: row.maxExclusive ?? null, price: row.price ?? null }))
    for (const id of table.variantIds) rates[id] = bands
  }
  return rates
}

// Owners get the full rules, everyone else only the selling prices.
function scheduleRates(item) {
  const rows = item.sales || item.rules?.variants
  if (!rows) return null
  const rates = {}
  for (const row of rows) {
    rates[row.id] = row.saleBands
      ? row.saleBands.map(band => ({ from: band.min, until: band.maxExclusive ?? null, price: band.sale ?? null }))
      : [{ from: 1, until: null, price: row.sale ?? null }]
  }
  return rates
}

// ---------- Step 2: decoration prices ----------

export async function loadDecorationOptions(base, reference) {
  let before
  let items = []
  do {
    const page = await readData(queryPath(`${projectPath(base, reference)}/decoration-options`, { limit: 20, before }))
    items = items.concat(page.items || [])
    before = page.next || undefined
  } while (before)
  return items
}

export function decorationLocationsPath(base) {
  return queryPath(`${base}/master-data/decoration_location`, { status: 'active', limit: 50 })
}

export async function reviewDecorationPricing(base, reference, body) {
  const response = await api.post(`${linesPath(base, reference)}/decoration-preview`, { ...body, reviewForSave: true })
  return response.data
}

export function saveDecorationPricingRequest(base, reference, body, reviewDigest) {
  return ['post', decorationPricingPaths(base, reference).history, { ...body, expectedReviewDigest: reviewDigest }]
}

// ---------- Step 3: combine into a quote draft ----------

// Plain preview: works even before every charge has a choice, and lists all charges.
export async function previewQuoteDraft(base, reference, body) {
  const response = await api.post(`${projectPath(base, reference)}/quote-draft-preview`, body)
  return response.data
}

export async function reviewQuoteDraft(base, reference, body) {
  const response = await api.post(`${projectPath(base, reference)}/quote-draft-preview`, { ...body, reviewForSave: true })
  return response.data
}

export function saveQuoteDraftRequest(base, reference, body, reviewDigest) {
  return ['post', quoteDraftPaths(base, reference).history, { ...body, expectedReviewDigest: reviewDigest }]
}

// ---------- Client approval and Sales Orders ----------

// A private link where the client can see the issued quote, approve it with a code
// sent to their email, or ask for changes. Making a new link turns off the old one.
export function createClientLinkRequest(base, reference, issued) {
  return ['post', `${quotePath(base, reference)}/customer-preview`, {
    action: 'create',
    issuedRevisionId: issued.issuedRevisionId,
    expectedDocumentHash: issued.documentHash,
    validityOperationId: issued.validityOperationId,
  }]
}

export function turnOffClientLinkRequest(base, reference, link) {
  return ['post', `${quotePath(base, reference)}/customer-preview`, { action: 'revoke', grantId: link.grantId, expectedRevision: link.revision }]
}

// Read-only check of the approval details against the issued quote.
export async function reviewAcceptance(base, reference, body) {
  const response = await api.post(`${quotePath(base, reference)}/acceptance-review`, body)
  return response.data
}

// Confirms the approval and creates the Sales Order (same body + review digest).
export function recordAcceptanceRequest(base, reference, body, reviewDigest) {
  return ['post', `${quotePath(base, reference)}/acceptances`, { ...body, expectedReviewDigest: reviewDigest }]
}

export function salesOrdersPath(base, reference, before) {
  return queryPath(`${projectPath(base, reference)}/sales-orders`, { limit: 10, before })
}

// Without a page size, for loadAllBefore.
export function salesOrdersRootPath(base, reference) {
  return `${projectPath(base, reference)}/sales-orders`
}

export function salesOrderPath(base, reference, orderId) {
  return `${projectPath(base, reference)}/sales-orders/${orderId}`
}

// ---------- Purchasing plan (procurement) ----------
// One plan per Sales Order. "Review" is read-only; "apply" saves the reviewed plan.

function procurementPath(base, reference, orderId) {
  return salesOrderPath(base, reference, orderId)
}

// Read-only review. With only { orderRevisionId, expectedDocumentHash } it returns the
// order's products and decorations (`source`). With { intent, expectedPlanRevision, drafts }
// it reviews a full plan and returns a reviewDigest for saving.
export async function reviewProcurement(base, reference, orderId, body) {
  const response = await api.post(`${procurementPath(base, reference, orderId)}/procurement-review`, body)
  return response.data
}

// `includeCosts: true` adds the Owner-only costs and issued PO documents.
// `includeSuggestions: true` adds starting values: the project's in-hands date and each
// supplier's main contact. Nothing of that is saved; it only fills the form.
const withoutPlanSuggestions = new Set()
export function procurementPlanPath(base, reference, orderId, revision, { includeCosts, includeSuggestions } = {}) {
  return queryPath(`${procurementPath(base, reference, orderId)}/procurement-plan`, {
    revision,
    includeCosts: includeCosts ? 'true' : undefined,
    includeSuggestions: includeSuggestions ? 'true' : undefined,
  })
}

// Reads the plan. A server from before the starting values refuses that word; it is then
// asked without it, and not asked with it again.
export async function loadProcurementPlan(path, options) {
  if (!path.includes('includeSuggestions=true')) return readData(path, options)
  const base = path.split('/projects/')[0]
  const plain = path.replace(/([?&])includeSuggestions=true&?/, '$1').replace(/[?&]$/, '')
  if (withoutPlanSuggestions.has(base)) return readData(plain, options)
  try {
    return await readData(path, options)
  } catch (error) {
    if (![400, 422].includes(error.status)) throw error
    withoutPlanSuggestions.add(base)
    return readData(plain, options)
  }
}

// Saves the plan in one request: the server checks it while saving. A server from before
// that wants a review first; it then gets one, and is not asked the short way again.
// Sending the same plan again after an unclear answer repeats the same save.
const withoutDirectPlanSave = new Set()
export async function savePlan(base, reference, orderId, envelope) {
  const path = `${procurementPath(base, reference, orderId)}/procurement-plan`
  if (!withoutDirectPlanSave.has(base)) {
    try {
      return await mutate('post', path, { ...envelope, action: 'apply' })
    } catch (error) {
      if (![400, 422].includes(error.status) || String(error.code || '').startsWith('PROCUREMENT_')) throw error
      withoutDirectPlanSave.add(base)
    }
  }
  const review = await reviewProcurement(base, reference, orderId, envelope)
  return mutate('post', path, { ...envelope, action: 'apply', expectedReviewDigest: review.reviewDigest })
}

// ---------- Suppliers (for the purchasing plan) ----------

export function readSupplier(base, supplierId) {
  return readData(`${base}/suppliers/${supplierId}`)
}

export async function readSupplierReceivingAddresses(base, supplierId) {
  const [list, defaults] = await Promise.all([
    readData(queryPath(`${base}/suppliers/${supplierId}/addresses`, { purpose: 'receiving', status: 'active', limit: 50 })),
    readData(`${base}/suppliers/${supplierId}/defaults`).catch(() => null),
  ])
  // GET /defaults answers `{ defaults: { receivingAddressId, … }, supplierRevision }`.
  return { items: list.items || [], defaultId: defaults?.defaults?.receivingAddressId || null }
}

// ---------- Purchase orders (Owner only) ----------
// Costs, issuing and withdrawing reuse the review endpoint with the saved plan "envelope".

// The saved plan in the exact shape the review endpoint accepts.
export function planEnvelope(plan) {
  return {
    intent: plan.intent,
    expectedPlanRevision: plan.revision,
    drafts: plan.drafts.map(draft => ({
      id: draft.id,
      label: draft.label,
      lines: draft.lines.map(line => ({ id: line.id, shipmentId: line.shipmentId, quantityEach: line.quantityEach })),
    })),
  }
}

function planCommandPath(base, reference, orderId) {
  return `${procurementPath(base, reference, orderId)}/procurement-plan`
}

export function saveCostsRequest(base, reference, orderId, body) {
  return ['post', planCommandPath(base, reference, orderId), { action: 'save_costs', ...body }]
}

export function issuePosRequest(base, reference, orderId, body) {
  return ['post', planCommandPath(base, reference, orderId), { action: 'issue_pos', ...body }]
}

export function withdrawPosRequest(base, reference, orderId, body) {
  return ['post', planCommandPath(base, reference, orderId), { action: 'withdraw_pos', ...body }]
}

// What the supplier or the warehouse said about issued POs (confirmed, shipped, received).
// The digest is only needed after the server asked for a review.
export function recordProgressRequest(base, reference, orderId, progress, digest) {
  return ['post', planCommandPath(base, reference, orderId), { action: 'record_progress', progress, ...(digest ? { expectedReviewDigest: digest } : {}) }]
}

// Team members who may issue a PO may also withdraw one that was never sent, when the
// server allows the team to handle POs at all. It doesn't say so beforehand, so the first
// "only the Owner" answer is remembered and the button goes away.
const ownerOnlyPos = new Set()
export const teamHandlesPos = base => !ownerOnlyPos.has(base)
export function posAreOwnerOnly(base) {
  ownerOnlyPos.add(base)
}

// Printable HTML views of issued POs; their hashes are needed to make the PDF.
export function readPoPrintViews(base, reference, orderId, poIds) {
  const query = new URLSearchParams({ includeCosts: 'true', documentView: 'html' })
  for (const id of poIds) query.append('documentIds', id)
  return readData(`${planCommandPath(base, reference, orderId)}?${query}`)
}

// The PDFs that already exist for these POs, each with its state and download link.
// Issuing a PO prepares its PDF, so this is usually all a download needs.
export function readPoDocuments(base, reference, orderId, poIds) {
  const query = new URLSearchParams({ includePoDocuments: 'true' })
  for (const id of poIds) query.append('documentIds', id)
  return readData(`${planCommandPath(base, reference, orderId)}?${query}`)
}

export function preparePoDocuments(base, reference, orderId, documents) {
  return mutate('post', planCommandPath(base, reference, orderId), { action: 'prepare_po_documents', documents })
}

// `downloadPath` from the API already starts with /api/v1; our client adds that itself.
export function downloadPoPdf(downloadPath) {
  return downloadBytes(downloadPath.replace(/^\/api\/v1/, ''))
}

// The supplier's default ordering address (chosen on the supplier page), else its first ordering address.
export async function readSupplierOrderingAddress(base, supplierId) {
  try {
    const [list, defaults] = await Promise.all([
      readData(queryPath(`${base}/suppliers/${supplierId}/addresses`, { purpose: 'ordering', status: 'active', limit: 50 })),
      readData(`${base}/suppliers/${supplierId}/defaults`).catch(() => null),
    ])
    const items = list.items || []
    const chosen = defaults?.defaults?.orderingAddressId
    return items.find(item => item._id === chosen) || items[0] || null
  } catch {
    return null
  }
}

// ---------- Customer invoices ----------
// An invoice starts as a draft built from a Sales Order. "Issue" gives it its
// number (INV-<project>-A, -B, …) and freezes it. Drafts reserve nothing.

function invoicesPath(base, reference) {
  return `${projectPath(base, reference)}/invoice-drafts`
}

export function invoiceListPath(base, reference) {
  return invoicesPath(base, reference)
}

export function invoicePath(base, reference, draftId) {
  return `${invoicesPath(base, reference)}/${draftId}`
}

// Reads every page of a list that pages with `before`/`next`.
export async function loadAllBefore(path, { signal, limit = 20 } = {}) {
  let before
  let items = []
  let data
  do {
    data = await readData(queryPath(path, { limit, before }), { signal })
    items = items.concat(data.items || [])
    before = data.next || undefined
  } while (before)
  return { ...data, items, next: null }
}

export function readInvoice(base, reference, draftId) {
  return readData(invoicePath(base, reference, draftId))
}

export function createInvoiceRequest(base, reference, body) {
  return ['post', invoicesPath(base, reference), body]
}

// One request makes the invoice for everything still to bill on the approved order:
// products, charges, contact and dates are proposed by the server.
export function proposeInvoiceRequest(base, reference) {
  return ['post', invoicesPath(base, reference), { proposeDefaults: true }]
}

// A server from before that request refuses it; the invoice is then filled in by hand.
const withoutInvoiceProposal = new Set()
export const proposesInvoices = base => !withoutInvoiceProposal.has(base)
export function invoiceProposalMissing(base, error) {
  const missing = [400, 404, 405, 422].includes(error?.status) && !String(error?.code || '').startsWith('INVOICE_')
  if (missing) withoutInvoiceProposal.add(base)
  return missing
}

export function updateInvoiceRequest(base, reference, draftId, expectedRevision, body) {
  return ['patch', invoicePath(base, reference, draftId), { ...body, expectedRevision }]
}

export function deleteInvoiceDraft(base, reference, draftId, expectedRevision) {
  return mutate('delete', invoicePath(base, reference, draftId), { expectedRevision })
}

// `review` is the current draft detail: its revision, source and reviewDigest.
export function issueInvoiceRequest(base, reference, review) {
  return ['post', `${invoicePath(base, reference, review.draftId)}/issue`, {
    expectedRevision: review.revision,
    expectedSource: review.source,
    expectedReviewDigest: review.reviewDigest,
  }]
}

// Makes (or returns) the PDF of an issued invoice. 200 = ready, 202 = still preparing.
export function prepareInvoicePdf(base, reference, invoice, retry) {
  return mutate('post', `${projectPath(base, reference)}/invoice-pdf-artifacts`, {
    invoiceId: invoice.invoiceId,
    expectedDocumentHash: invoice.documentHash,
    ...(retry ? { retry } : {}),
  })
}

export function downloadInvoicePdf(base, reference, artifactId) {
  return downloadBytes(`${projectPath(base, reference)}/invoice-pdf-artifacts/${artifactId}/download`)
}

// ---------- Ready emails for issued documents (backend docs mail-ready-drafts-api.md) ----------
// One request fills a private email draft for an issued quote, invoice or purchase order:
// recipient, text and the PDF. Nothing is sent; the user edits and sends the draft.
//   body  { kind: 'quote' } | { kind: 'invoice', invoiceId } | { kind: 'purchase_order', poIds }
//         plus an optional `sender`.
// The same request must keep its key until every document has its draft, so a second
// try finishes the rest and never makes a second draft. The keys live in memory only.
const emailDraftKeys = new Map()
const emailDraftId = (base, reference, body) => JSON.stringify([base, reference, body])
// These need a new request: the document or the sender is not the one that was asked for.
const startAgainCodes = ['MAIL_DRAFT_SOURCE_CHANGED', 'MAIL_SENDER_UNAVAILABLE']

export async function prepareEmailDrafts(base, reference, body) {
  const id = emailDraftId(base, reference, body)
  if (!emailDraftKeys.has(id)) emailDraftKeys.set(id, crypto.randomUUID())
  try {
    const response = await api.post(`${projectPath(base, reference)}/email-drafts`, body, { idempotencyKey: emailDraftKeys.get(id) })
    if ((response.data.drafts || []).some(entry => startAgainCodes.includes(entry.code))) emailDraftKeys.delete(id)
    return response.data
  } catch (error) {
    // A clear "no" frees the key. Damaged company templates are fixed by support, and the
    // same request then goes on.
    const answered = error.status > 0 && error.status < 500 && error.status !== 429
    if (answered && error.code !== 'MASTER_DATA_SEED_SUPPORT_REQUIRED') emailDraftKeys.delete(id)
    throw error
  }
}

// The email went out (or the user wants another one): the next request starts a new draft.
export function forgetEmailDrafts(base, reference, body) {
  emailDraftKeys.delete(emailDraftId(base, reference, body))
}
