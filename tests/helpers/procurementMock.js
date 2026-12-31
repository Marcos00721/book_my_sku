// Shared mock backend for the purchasing plan and purchase order tests.
import { mockSignedIn } from './auth'

export const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
export const reference = 'PRJ-7K9M2X4A'
const base = `/api/v1/organizations/${orgId}`
const projectUrl = `${base}/projects/${reference}`
const orderId = '507f1f77bcf86cd7994392a1'
export const orderUrl = `${projectUrl}/sales-orders/${orderId}`
export const supplierId = '507f1f77bcf86cd7994393a1'
export const decoratorId = '507f1f77bcf86cd7994393b1'
export const decoratorAddress = '507f1f77bcf86cd7994393b2'
export const clientAddress = '507f1f77bcf86cd7994393c1'
export const redSel = '507f1f77bcf86cd799439081'
const blueSel = '507f1f77bcf86cd799439082'
export const placementId = '11111111-1111-4111-8111-111111111111'
const grants = ['projects.view', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view', 'suppliers.view']
const document = {
  customer: { name: 'Acme Studio' }, goods: [], decoration: [], selectedGoodsDecorationSubtotal: '300.00',
  tax: { kind: 'supplied_amount', amount: '0.00' }, freight: { kind: 'supplied_amount', amount: '0.00' }, knownQuotedCharges: '300.00', quotedChargesTotal: '300.00',
  validity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
}
const source = {
  clientId,
  selections: [
    { selectionId: redSel, lineId: 'l1', description: 'Crew tee', attributes: [{ name: 'Color', value: 'Red' }], partCode: null, quantityEach: 100, supplier: { id: supplierId, revision: 3, name: 'Shirt Co' } },
    { selectionId: blueSel, lineId: 'l1', description: 'Crew tee', attributes: [{ name: 'Color', value: 'Blue' }], partCode: null, quantityEach: 50, supplier: { id: supplierId, revision: 3, name: 'Shirt Co' } },
  ],
  placements: [{
    id: placementId, lineId: 'l1', selectionIds: [redSel, blueSel], quantities: [{ selectionId: redSel, quantityEach: 100 }, { selectionId: blueSel, quantityEach: 50 }],
    decorator: { id: decoratorId, name: 'Print Partner', revision: 1 }, method: { label: 'Screen print' }, location: { label: 'Front' },
  }],
}
const names = { [supplierId]: 'Shirt Co', [decoratorId]: 'Print Partner' }
export const poId = '507f1f77bcf86cd7994394a1'
const artifactId = '507f1f77bcf86cd7994394b1'
// One Outlook account to send from, known on this device.
const mail = `${base}/mail`
const connectionId = '507f1f77bcf86cd799439051'
const senderId = '507f1f77bcf86cd799439052'
export const mailDraftId = '507f1f77bcf86cd799439055'
const reviewId = '507f1f77bcf86cd799439056'
const outboundId = '507f1f77bcf86cd799439057'
const created = '2026-12-01T10:00:00.000Z'

// A tiny stand-in for the backend review: one group per vendor/role/date/method.
function flatReview(intent) {
  const steps = Object.fromEntries(intent.steps.map(step => [step.id, step]))
  const groups = {}
  for (const shipment of intent.shipments) {
    const from = steps[shipment.fromStepId]
    const key = [from.supplier.id, from.kind, shipment.date, shipment.method].join('|')
    groups[key] ||= { id: key.replace(/[^a-z0-9]/gi, '').padEnd(64, 'a').slice(0, 64), vendorId: from.supplier.id, role: from.kind, date: shipment.date || null, method: shipment.method, lines: [] }
    groups[key].lines.push({ shipmentId: shipment.id, stepId: from.id, selectionId: from.selectionId, quantityEach: shipment.quantityEach })
  }
  return {
    source, groups: Object.values(groups), blockers: [], eligibleForDraftPlanning: true,
    evidence: { steps: Object.fromEntries(intent.steps.map(step => [step.id, { id: step.supplier.id, name: names[step.supplier.id] }])) },
  }
}

function enrichDrafts(drafts, intent) {
  const shipments = Object.fromEntries(intent.shipments.map(shipment => [shipment.id, shipment]))
  const steps = Object.fromEntries(intent.steps.map(step => [step.id, step]))
  return drafts.map(draft => ({
    ...draft, status: 'draft',
    lines: draft.lines.map(line => ({ ...line, stepId: shipments[line.shipmentId].fromStepId, selectionId: steps[shipments[line.shipmentId].fromStepId].selectionId })),
    destinationSchedule: draft.lines.map(line => ({ shipmentId: line.shipmentId, location: { kind: 'client_address', address: { line1: '1 Main St', city: 'Austin' } } })),
  }))
}

// Where every line of the issued orders stands, from the events recorded so far.
function progressOf(state) {
  const total = (lineId, kind) => (state.events || []).filter(event => event.lineId === lineId && event.kind === kind).reduce((sum, event) => sum + Number(event.quantityEach), 0)
  return {
    versions: state.issuedPOs.map(po => ({ poId: po.id, revision: String((state.events || []).length) })),
    entries: state.issuedPOs.flatMap(po => (state.plan.drafts.find(draft => draft.id === po.draftId)?.lines || []).map(line => ({
      poId: po.id, lineId: line.id, quantityEach: String(line.quantityEach), destination: { method: 'ship' },
      shippedEach: String(total(line.id, 'shipment')), outstandingUsableEach: String(line.quantityEach - total(line.id, 'receipt')),
      supplierResponses: total(line.id, 'acknowledgement') ? [{ response: 'accepted' }] : [],
    }))),
  }
}

/**
 * Options:
 *   owner        the signed-in person is the workspace Owner (default true)
 *   suggestions  starting values the plan read returns when asked with includeSuggestions=true
 *   olderServer  a server from before one-step saves, starting values and stored PO PDFs
 *   teamPos      the team may withdraw purchase orders (PROJECT_PO_HANDLERS_ENABLED)
 *   pdfState     how far the PDF got when the PO was issued: ready | pending | unavailable
 *   tracking     the server tells who may do what and follows each order (confirmed, shipped, received)
 *   mailAccount  the person has an email account to send from
 */
export async function mockProcurementApi(page, { owner = true, suggestions = null, olderServer = false, teamPos = false, pdfState = 'ready', mailAccount = false, tracking = false } = {}) {
  const requests = []
  const state = { plan: null, attention: null, unusual: false, costDraft: null, issuedPOs: [], mailDraft: null }
  await mockSignedIn(page)
  if (mailAccount) await page.addInitScript(({ key, value }) => localStorage.setItem(key, value),
    { key: `bms.mail.senders.${orgId}`, value: JSON.stringify({ [connectionId]: [senderId] }) })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const body = method === 'GET' ? null : req.postDataJSON()
    requests.push({ path, method, body, key: req.headers()['idempotency-key'], query: url.searchParams })
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const refuse = (status, code, fields) => route.fulfill({ status, json: { error: { code, message: code, ...(fields ? { fields } : {}) } } })
    const allGrants = mailAccount ? [...grants, 'mail.view', 'mail.add', 'mail.edit'] : grants

    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner, grants: allGrants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === projectUrl) return reply({ _id: 'p1', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', __v: 7, defaultShippingAddressId: clientAddress })
    if (path === `${base}/clients/${clientId}/addresses`) return reply({ items: [{ id: clientAddress, revision: 3, label: 'Warehouse', usage: 'shipping', address: { line1: '1 Main St', city: 'Austin' }, readiness: { complete: true } }], next: null })
    if (path === `${projectUrl}/quote`) return reply({ issuerPreparation: { availability: 'unavailable' }, quote: { quoteNumber: 'QTE-ABCD1234', status: 'active', quoteRevision: 2 }, issued: { issuedRevisionId: 'i1' } })
    // One product line and saved pricing, so the project steps up to the quote are done.
    if (path === `${projectUrl}/lines`) return reply({ setRevision: 4, items: [{ _id: 'l1', revision: 2, productId: 'pr1', state: 'active', blockers: [], selections: [{ id: redSel, demandEach: 100 }] }], next: null })
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply({ pricingRevision: 1, latestRevisionId: 'g1', draftComparison: 'same', revision: { _id: 'g1', items: [] } })
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 1, latestRevisionId: 'd1', draftComparison: 'same', revision: { _id: 'd1', components: [], evidence: [] } })
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 1, latestRevisionId: 'q1', revision: { _id: 'q1', treatments: [], goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' } } })
    if (path === `${projectUrl}/sales-orders`) return reply({ items: [{ _id: orderId, orderNumber: 'SO-ZX81QW55', status: 'confirmed', issuedRevisionId: 'i1', createdAt: '2026-12-04T12:00:00.000Z' }], next: null })
    if (path === orderUrl) return reply({
      orderId, orderNumber: 'SO-ZX81QW55', orderRevisionId: '507f1f77bcf86cd7994392a2', documentHash: '6'.repeat(64), clientId, status: 'confirmed', document,
      acceptance: { evidence: { buyerName: 'Jane', businessCapacity: 'Buyer', method: 'email', evidenceReference: 'x', authorityBasis: 'y', approvalReceivedAt: '2026-12-01T09:00:00.000Z' }, recordedAt: '2026-12-01T10:00:00.000Z' },
    })
    if (path === `${base}/suppliers/${supplierId}`) return reply({ _id: supplierId, name: 'Shirt Co', revision: 5 })
    if (path === `${base}/suppliers/${decoratorId}`) return reply({ _id: decoratorId, name: 'Print Partner', revision: 2 })
    if (path === `${base}/suppliers/${decoratorId}/addresses`) return reply({ items: [{
      _id: decoratorAddress, label: 'Dock', revision: 4, purposes: ['receiving'], address: { line1: '9 Dock Rd', city: 'Dallas' },
      readiness: { complete: true, purposes: { receiving: { complete: true } } },
    }], next: null })
    // Same shape as the server: the pointers sit inside `defaults`.
    if (path === `${base}/suppliers/${decoratorId}/defaults`) return reply({ defaults: { receivingAddressId: decoratorAddress, revision: 1 }, supplierRevision: 2 })
    // ---------- Owner-only purchase order commands ----------
    if (path === `${orderUrl}/procurement-review` && body.costReview) {
      const drafts = body.costReview.drafts.map(draft => {
        const amounts = draft.lineCosts.map(item => item.charge.amount ?? null)
        const known = amounts.filter(Boolean).reduce((sum, value) => sum + Number(value), 0) + (draft.freight.amount ? Number(draft.freight.amount) : 0)
        return { draftId: draft.draftId, knownCostSubtotal: known.toFixed(2), reviewedCostTotal: amounts.every(Boolean) ? known.toFixed(2) : null }
      })
      const complete = drafts.every(draft => draft.reviewedCostTotal)
      return reply({ costReview: { drafts, knownCostSubtotal: drafts.reduce((sum, draft) => sum + Number(draft.knownCostSubtotal), 0).toFixed(2),
        blockers: complete ? [] : [{ code: 'COST_AMOUNT_REQUIRED', target: 'x' }], saveAllowed: true, saveReviewDigest: 'c'.repeat(64) } })
    }
    if (path === `${orderUrl}/procurement-review` && body.issue) return reply({ issue: {
      reviewDigest: 'i'.repeat(64), issueAllowed: true, blockers: [],
      documents: [{ payload: { lines: [{ line: 1, description: 'Crew tee', attributes: [{ value: 'Red' }], quantityEach: 100, lineAmount: { status: 'supplied', amount: '200.00' } }], totals: { reviewedCostTotal: '215.00' } } }],
    } })
    if (path === `${orderUrl}/procurement-review` && body.withdrawal && !owner && !teamPos) return refuse(403, 'COST_OWNER_REQUIRED')
    if (path === `${orderUrl}/procurement-review` && body.withdrawal) return reply({ withdrawal: { reviewDigest: 'w'.repeat(64), withdrawalAllowed: true } })
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'save_costs') {
      if (olderServer && !body.expectedReviewDigest) return refuse(400, 'VALIDATION_ERROR')
      // A payment approval that is new or changed needs the Owner's check once.
      const savedApprovals = Object.fromEntries((state.costDraft?.input.drafts || []).map(draft => [draft.draftId, JSON.stringify(draft.fundingApproval || null)]))
      const approving = body.costReview.drafts.filter(draft => draft.fundingApproval && JSON.stringify(draft.fundingApproval) !== savedApprovals[draft.draftId])
      if (approving.length && !body.expectedReviewDigest) return refuse(409, 'COST_FUNDING_REVIEW_REQUIRED', approving.map(draft => ({ target: draft.draftId })))
      const revision = (state.costDraft?.revision ?? 0) + 1
      state.costDraft = { revision, currentRevision: revision, input: body.costReview, attention: 'current',
        result: { drafts: body.costReview.drafts.map(draft => ({ draftId: draft.draftId, knownCostSubtotal: '215.00', reviewedCostTotal: '215.00' })) } }
      return reply({ costDraft: state.costDraft })
    }
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'issue_pos') {
      const po = { id: poId, draftId: body.issue.approvals[0].draftId, documentNumber: 'PO-0123456789ABCDEF', status: 'approved_not_sent',
        issuedAt: '2026-12-05T09:00:00.000Z', quantities: [], ...(tracking ? { displayStatus: 'issued', supplierEmail: { state: 'provider_accepted' }, allowedActions: {
          withdraw: { permission: 'allowed', writeAccess: 'allowed', readiness: 'blocked', mode: 'review_confirm' },
          recordProgress: { permission: 'allowed', writeAccess: 'allowed', readiness: 'ready', mode: 'direct_or_review' },
        } } : {}), document: { vendor: { name: 'Shirt Co' }, totals: { reviewedCostTotal: '215.00' } } }
      state.issuedPOs.push(po)
      return reply({ issuedPOs: [po], ...(olderServer ? {} : { documents: [{ poId, state: pdfState, code: pdfState === 'ready' ? null : 'PO_PDF_NOT_READY' }] }) })
    }
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'withdraw_pos') {
      state.issuedPOs = state.issuedPOs.map(po => body.withdrawal.poIds.includes(po.id) ? { ...po, status: 'withdrawn' } : po)
      return reply({ withdrawnPOs: [] })
    }
    if (path === `${orderUrl}/procurement-review` && body.progress) return reply({ progress: { reviewDigest: 'g'.repeat(64) } })
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'record_progress') {
      if (state.unusual && !body.expectedReviewDigest) return refuse(409, 'PO_PROGRESS_REVIEW_REQUIRED')
      const { kind } = body.progress.changes[0].event
      const next = { acknowledgement: 'supplier_confirmed', shipment: 'shipped', receipt: 'received' }[kind]
      state.issuedPOs = state.issuedPOs.map(po => ({ ...po, displayStatus: next }))
      state.events = [...(state.events || []), ...body.progress.changes.map(change => change.event)]
      return reply({ effect: 'operational_evidence_only', events: [] })
    }
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'prepare_po_documents') return reply({ documents: [{
      artifactId, readiness: 'ready', retryAllowed: false, filename: 'PO-0123456789ABCDEF.pdf',
      downloadPath: `${orderUrl}/procurement-plan?artifactId=${artifactId}&documentSelection=${body.documents[0].selection}`,
    }] })
    if (path === `${orderUrl}/procurement-plan` && url.searchParams.get('artifactId')) return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 po' })
    // The PDFs that exist already: issuing a PO makes its PDF.
    if (path === `${orderUrl}/procurement-plan` && url.searchParams.get('includePoDocuments')) {
      if (olderServer) return refuse(400, 'VALIDATION_ERROR')
      return reply({ poDocuments: state.issuedPOs.filter(po => url.searchParams.getAll('documentIds').includes(po.id)).map(po => {
        const selection = po.status === 'withdrawn' ? 'historical' : 'current'
        const ready = pdfState === 'ready'
        return { poId: po.id, selection, artifactId, readiness: ready ? 'ready' : 'pending_or_interrupted', filename: `${po.documentNumber}.pdf`,
          downloadPath: ready ? `${orderUrl}/procurement-plan?artifactId=${artifactId}&documentSelection=${selection}` : null }
      }) })
    }
    if (path === `${orderUrl}/procurement-plan` && url.searchParams.get('documentView') === 'html') return reply({ documentViews: url.searchParams.getAll('documentIds').map(poId => ({ poId, payloadHash: 'p'.repeat(64), htmlSha256: 'h'.repeat(64) })) })
    if (path === `${base}/suppliers/${supplierId}/addresses`) return reply({ items: [{ _id: 'sa1', revision: 1, purposes: ['ordering'],
      address: { line1: '1 Supplier St', city: 'Los Angeles', region: 'California', stateCode: 'US-CA', postalCode: '90001', country: 'US' } }], next: null })
    // The issue form starts from the supplier's default ordering address.
    if (path === `${base}/suppliers/${supplierId}/defaults`) return reply({ defaults: { orderingAddressId: 'sa1', revision: 2 }, supplierRevision: 5 })
    if (path === `${orderUrl}/procurement-review`) {
      if (body.intent) return reply({
        reviewDigest: 'r'.repeat(64), expectedPlanRevision: body.expectedPlanRevision, blockers: [],
        after: { intent: body.intent, review: flatReview(body.intent), drafts: enrichDrafts(body.drafts, body.intent), unallocated: [], blockers: [] },
      })
      if (body.steps) return reply(flatReview(body))
      return reply({ source, blockers: [], groups: [] })
    }
    if (path === `${orderUrl}/procurement-plan` && method === 'POST' && body.action === 'apply') {
      if (olderServer && !body.expectedReviewDigest) return refuse(400, 'VALIDATION_ERROR')
      const revision = (state.plan?.revision ?? 0) + 1
      state.plan = { id: 'plan1', revision, currentRevision: revision, intent: body.intent, drafts: enrichDrafts(body.drafts, body.intent), review: flatReview(body.intent), blockers: [], savedAt: '2026-12-04T12:30:00.000Z' }
      state.attention = { state: 'current', blockers: [] }
      return reply({ planId: 'plan1', revision, plan: state.plan, attention: state.attention })
    }

    if (path === `${orderUrl}/procurement-plan`) {
      const wantsSuggestions = url.searchParams.get('includeSuggestions')
      if (olderServer && wantsSuggestions) return refuse(400, 'VALIDATION_ERROR')
      // Cost prices are the Owner's; the team still sees which purchase orders exist.
      const issuedPOs = owner ? state.issuedPOs : state.issuedPOs.map(po => ({ ...po, document: { vendor: po.document.vendor } }))
      return reply({ plan: state.plan, attention: state.attention, costDraft: owner ? state.costDraft : null, issuedPOs, purchaseAuthorized: false,
        ...(tracking ? { operationalProgress: progressOf(state) } : {}),
        ...(wantsSuggestions && suggestions ? { suggestions } : {}) })
    }

    // ---------- Email for an issued purchase order ----------
    if (path === `${mail}/connections`) return reply({ items: mailAccount ? [{ id: connectionId, provider: 'graph', ownerKind: 'personal', state: 'connected',
      label: 'alex@acme.test', revision: 1, epoch: 1, credentialRevision: 1, createdAt: created, updatedAt: created }] : [], next: null })
    if (path === `${mail}/connections/${connectionId}/senders/${senderId}`) return reply({ id: senderId, connectionId, address: 'alex@acme.test', displayName: 'Alex Smith',
      revision: 0, connectionEpoch: 1, authorizationGeneration: 1, proofState: 'verified' })
    if (path === `${projectUrl}/email-drafts` && method === 'POST') {
      if (!mailAccount) return refuse(409, 'MAIL_SENDER_REQUIRED')
      const po = state.issuedPOs.find(item => item.id === body.poIds[0])
      state.mailDraft = {
        id: mailDraftId, revision: 0, connectionId, senderId, connectionEpoch: 1, senderRevision: 0, from: { address: 'alex@acme.test', displayName: 'Alex Smith' },
        to: [{ address: 'orders@shirtco.test', displayName: 'Order desk' }], cc: [], bcc: [],
        subject: `Purchase order ${po.documentNumber}`, text: 'Hi Order desk,\n\nPlease find our purchase order attached.', html: null,
        attachments: [{ kind: 'frozen_po_pdf', orderId, poId: po.id, artifactId, filename: `${po.documentNumber}.pdf`, documentNumber: po.documentNumber }],
        blockers: [], createdAt: created, updatedAt: created,
      }
      return reply({ drafts: [{ kind: 'purchase_order', poId: po.id, state: 'ready', code: null, draft: state.mailDraft }] }, 201)
    }
    if (path === `${mail}/drafts/${mailDraftId}` && method === 'PATCH') {
      state.mailDraft = { ...state.mailDraft, ...body.payload, revision: state.mailDraft.revision + 1 }
      return reply({ id: mailDraftId, revision: state.mailDraft.revision, epoch: 1 })
    }
    if (path === `${mail}/drafts/${mailDraftId}`) return reply(state.mailDraft)
    if (path === `${mail}/drafts/${mailDraftId}/reviews`) return reply({
      id: reviewId, revision: 0, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600000).toISOString(),
      review: { from: state.mailDraft.from, replyTo: null, payload: state.mailDraft },
      token: 'T'.repeat(43), providerEffect: 'none', canSubmit: true, untrustedContent: true,
    }, 201)
    if (path === `${mail}/reviews/${reviewId}/confirm`) return reply({ id: outboundId, revision: 0, epoch: 1 }, 201)
    if (path === `${mail}/outbound/${outboundId}`) return reply({ id: outboundId, draftId: mailDraftId, state: 'queued', revision: 0, createdAt: created, updatedAt: created,
      submissionState: 'accepted', providerEffect: 'accepted', canCancel: false, canSubmit: false })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests, state }
}

