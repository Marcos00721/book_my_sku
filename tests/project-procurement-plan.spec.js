import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// Purchasing plan inside a Sales Order (simple planner), against a mocked API.
const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const reference = 'PRJ-7K9M2X4A'
const base = `/api/v1/organizations/${orgId}`
const projectUrl = `${base}/projects/${reference}`
const orderId = '507f1f77bcf86cd7994392a1'
const orderUrl = `${projectUrl}/sales-orders/${orderId}`
const supplierId = '507f1f77bcf86cd7994393a1'
const decoratorId = '507f1f77bcf86cd7994393b1'
const decoratorAddress = '507f1f77bcf86cd7994393b2'
const clientAddress = '507f1f77bcf86cd7994393c1'
const redSel = '507f1f77bcf86cd799439081'
const blueSel = '507f1f77bcf86cd799439082'
const placementId = '11111111-1111-4111-8111-111111111111'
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

async function mockApi(page) {
  const requests = []
  const state = { plan: null, attention: null }
  await mockSignedIn(page)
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

    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: true, grants: grants.map(key => ({ key, scope: 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === projectUrl) return reply({ _id: 'p1', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', __v: 7, defaultShippingAddressId: clientAddress })
    if (path === `${base}/clients/${clientId}/addresses`) return reply({ items: [{ id: clientAddress, revision: 3, label: 'Warehouse', usage: 'shipping', address: { line1: '1 Main St', city: 'Austin' }, readiness: { complete: true } }], next: null })
    if (path === `${projectUrl}/quote`) return reply({ selectionContext: { issuer: null }, quote: { quoteNumber: 'QTE-ABCD1234', status: 'active', quoteRevision: 2 }, issued: { issuedRevisionId: 'i1' } })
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
    if (path === `${base}/suppliers/${decoratorId}/defaults`) return reply({ receivingAddressId: decoratorAddress })
    if (path === `${orderUrl}/procurement-review`) {
      if (body.intent) return reply({
        reviewDigest: 'r'.repeat(64), expectedPlanRevision: body.expectedPlanRevision, blockers: [],
        after: { intent: body.intent, review: flatReview(body.intent), drafts: enrichDrafts(body.drafts, body.intent), unallocated: [], blockers: [] },
      })
      if (body.steps) return reply(flatReview(body))
      return reply({ source, blockers: [], groups: [] })
    }
    if (path === `${orderUrl}/procurement-plan` && method === 'POST') {
      if (body.action === 'inspect') {
        state.attention = { state: 'review_needed', blockers: [] }
        return reply({ planId: 'plan1', revision: state.plan.revision, attention: state.attention })
      }
      const revision = (state.plan?.revision ?? 0) + 1
      state.plan = { id: 'plan1', revision, currentRevision: revision, intent: body.intent, drafts: enrichDrafts(body.drafts, body.intent), review: flatReview(body.intent), blockers: [], savedAt: '2026-12-04T12:30:00.000Z' }
      state.attention = { state: 'current', blockers: [] }
      return reply({ planId: 'plan1', revision, plan: state.plan, attention: state.attention })
    }
    if (path === `${orderUrl}/procurement-plan`) return reply({ plan: state.plan, attention: state.attention, issuedPOs: [], purchaseAuthorized: false })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests, state }
}

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

async function openOrder(page) {
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('tab', { name: 'Order', exact: true }).click()
  await page.getByRole('button', { name: /SO-ZX81QW55/ }).click()
  await expect(page.getByRole('heading', { name: 'Purchasing plan' })).toBeVisible()
}

async function fillDates(page) {
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByLabel('In-hands date').fill('2026-12-18')
  await page.getByRole('textbox', { name: 'Time zone' }).fill('America/Chicago')
}

const lastPost = (requests, path, predicate = () => true) => requests.filter(item => item.method === 'POST' && item.path === path && predicate(item.body)).at(-1)

test('creating a purchasing plan builds the route, groups it into POs and saves it', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockApi(page)
  await openOrder(page)
  await expect(page.getByText('No purchasing plan yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Create plan' }).click()

  // Defaults are filled in: the client's default shipping address and the decorator's receiving dock.
  await expect(page.getByRole('button', { name: 'Deliver to', exact: true })).toContainText('Warehouse, 1 Main St')
  await expect(page.getByRole('button', { name: 'Print Partner receives goods at' })).toContainText('Dock, 9 Dock Rd')
  await fillDates(page)
  await page.getByRole('button', { name: 'Review plan' }).click()

  // Two purchase orders: products from Shirt Co, decoration from Print Partner.
  await expect(page.getByRole('heading', { name: 'Purchase orders in this plan' })).toBeVisible()
  await expect(page.locator('.po-card')).toHaveCount(2)
  await expect(page.locator('.po-card').filter({ hasText: 'Shirt Co' })).toContainText('Ships 2026-12-10')
  await expect(page.locator('.po-card').filter({ hasText: 'Print Partner' })).toContainText('Screen print · Front')

  const intent = lastPost(requests, `${orderUrl}/procurement-review`, body => Boolean(body.intent)).body.intent
  expect(intent.orderRevisionId).toBe('507f1f77bcf86cd7994392a2')
  const goods = intent.steps.find(step => step.kind === 'goods' && step.selectionId === redSel)
  const decoration = intent.steps.find(step => step.kind === 'decoration' && step.selectionId === redSel)
  expect(goods.supplier).toEqual({ id: supplierId, revision: 5 }) // current revision, not the quote-time one
  expect(decoration).toMatchObject({ supplier: { id: decoratorId, revision: 2 }, placementIds: [placementId],
    receivingLocation: { kind: 'supplier_address', supplierId: decoratorId, id: decoratorAddress, revision: 4 } })
  const delivery = intent.allocations.find(item => item.selectionId === redSel)
  expect(delivery).toMatchObject({ quantityEach: 100, arrivalDate: '2026-12-18', arrivalTimezone: 'America/Chicago',
    receiver: { kind: 'client', location: { kind: 'client_address', id: clientAddress, revision: 3 } } })
  expect(intent.shipments.find(item => item.fromStepId === goods.id)).toMatchObject({ toStepId: decoration.id, method: 'ship', date: '2026-12-10', timezone: 'America/Chicago', quantityEach: 100 })
  expect(intent.shipments.find(item => item.fromStepId === decoration.id)).toMatchObject({ allocationId: delivery.id, method: 'ship', date: '2026-12-14' })

  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
  const apply = lastPost(requests, `${orderUrl}/procurement-plan`)
  expect(apply.body).toMatchObject({ action: 'apply', expectedReviewDigest: 'r'.repeat(64), expectedPlanRevision: 0 })
  expect(apply.body.drafts).toHaveLength(2)
  expect(apply.key).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.getByText('Up to date')).toBeVisible()
  await expect(page.getByText('Version 1')).toBeVisible()
  expect(errors).toEqual([])
})

test('editing a saved plan keeps every ID and sends the saved revision', async ({ page }) => {
  const { requests, state } = await mockApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await fillDates(page)
  await page.getByRole('button', { name: 'Review plan' }).click()
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
  const savedPlan = state.plan

  await page.getByRole('button', { name: 'Edit plan' }).click()
  await expect(page.getByLabel('Decorator ships on')).toHaveValue('2026-12-14')
  await page.getByLabel('Decorator ships on').fill('2026-12-15')
  await page.getByRole('button', { name: 'Review plan' }).click()
  await expect(page.locator('.po-card').filter({ hasText: 'Print Partner' })).toContainText('Ships 2026-12-15')

  const envelope = lastPost(requests, `${orderUrl}/procurement-review`, body => Boolean(body.intent)).body
  expect(envelope.expectedPlanRevision).toBe(1)
  expect(envelope.intent.steps.map(step => step.id).sort()).toEqual(savedPlan.intent.steps.map(step => step.id).sort())
  expect(envelope.intent.shipments.map(item => item.id).sort()).toEqual(savedPlan.intent.shipments.map(item => item.id).sort())
  expect(envelope.intent.allocations.map(item => item.id).sort()).toEqual(savedPlan.intent.allocations.map(item => item.id).sort())
  const savedLineIds = savedPlan.drafts.flatMap(draft => draft.lines.map(line => line.id)).sort()
  expect(envelope.drafts.flatMap(draft => draft.lines.map(line => line.id)).sort()).toEqual(savedLineIds)
  // The decoration PO keeps its id and name even though its date changed.
  const savedDecorationDraft = savedPlan.drafts.find(draft => draft.label.includes('Decoration'))
  expect(envelope.drafts.find(draft => draft.id === savedDecorationDraft.id)?.label).toBe(savedDecorationDraft.label)
})

test('check for changes records an inspection and reports the result', async ({ page }) => {
  const { requests } = await mockApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await fillDates(page)
  await page.getByRole('button', { name: 'Review plan' }).click()
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByText('Up to date')).toBeVisible()
  await page.getByRole('button', { name: 'Check for changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Something changed. Review the plan.' })).toBeVisible()
  await expect(page.getByText('Something changed since this plan was saved.')).toBeVisible()
  const inspect = lastPost(requests, `${orderUrl}/procurement-plan`, body => body.action === 'inspect')
  expect(inspect.body).toEqual({ action: 'inspect', expectedPlanRevision: 1 })
  expect(inspect.key).toMatch(/^[0-9a-f-]{36}$/)
})

test('the planner explains missing dates before calling the review', async ({ page }) => {
  const { requests } = await mockApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await page.getByRole('button', { name: 'Review plan' }).click()
  await expect(page.getByText('Please add the supplier ship date, the decorator ship date.')).toBeVisible()
  expect(requests.some(item => item.path === `${orderUrl}/procurement-review` && item.body?.steps)).toBe(false)
})
