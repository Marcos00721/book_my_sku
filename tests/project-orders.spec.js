import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { openProjectStep } from './helpers/projectSteps'

// Step 3 (Approval): record the client's approval of an issued quote and view Sales Orders.
const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const contactId = '507f1f77bcf86cd7994390e1'
const reference = 'PRJ-7K9M2X4A'
const base = `/api/v1/organizations/${orgId}`
const projectUrl = `${base}/projects/${reference}`
const grants = ['projects.view', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view']
const project = { _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' }
const line = { _id: '507f1f77bcf86cd799439071', revision: 2, productId: '507f1f77bcf86cd799439051', state: 'active', blockers: [], selections: [{ id: '507f1f77bcf86cd799439081', demandEach: 100 }] }
const issued = {
  issuedRevisionId: '507f1f77bcf86cd7994391d1', documentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d2',
  disposition: 'active', effectiveValidity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
  document: {
    quoteNumber: 'QTE-ABCD1234', issuedRevision: 1,
    customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin' } },
    goods: [{ line: 1, description: 'Crew tee', selections: [{ selection: 1, attributes: [{ value: 'Red' }], quantityEach: 100, unitRate: '2.00', amount: '200.00' }] }],
    decoration: [], selectedGoodsDecorationSubtotal: '200.00', tax: { kind: 'supplied_amount', amount: '16.00' },
    freight: { kind: 'supplied_amount', amount: '20.00' }, knownQuotedCharges: '236.00', quotedChargesTotal: '236.00',
    validity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
  },
}

async function mockOrdersApi(page, { quoteIssued = true, business, orders = [], withContact = false } = {}) {
  const requests = []
  const state = { orders }
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const body = method === 'GET' ? null : req.postDataJSON()
    requests.push({ path, method, body, key: req.headers()['idempotency-key'] })
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })

    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: true, grants: grants.map(key => ({ key, scope: 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', status: 'active', __v: 7 })
    if (path === `${base}/clients/${clientId}/contacts`) return reply({ items: [{ _id: contactId, name: 'Morgan Lee', __v: 4 }], next: null })
    if (path === `${base}/clients/${clientId}/addresses`) return reply({ items: [], next: null })
    if (path === projectUrl && method === 'PATCH') {
      const value = body.operationalTracking
      return reply({ ...project, revision: project.revision + 1, business: { ...business, operationalTracking: { value, revision: 2, updatedAt: '2026-12-05T10:00:00.000Z' } } })
    }
    if (path === `${projectUrl}/quote/customer-preview`) {
      const link = { grantId: '507f1f77bcf86cd7994393b1', expiresAt: '2030-01-10T00:00:00.000Z' }
      return reply(body.action === 'create'
        ? { ...link, revision: 1, url: 'https://app.example.com/quote-preview#secret', revoked: false }
        : { ...link, revision: 2, url: null, revoked: true }, body.action === 'create' ? 201 : 200)
    }
    if (path === projectUrl) return reply({ ...project, ...(withContact ? { contactId } : {}), ...(business ? { business } : {}) })
    if (path === `${projectUrl}/lines`) return reply({ setRevision: 4, items: [line], next: null })
    // Saved prices, so the Products step is done.
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply({ pricingRevision: 1, latestRevisionId: 'g1', draftComparison: 'same', revision: { _id: 'g1', items: [] } })
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 1, latestRevisionId: 'd1', draftComparison: 'same', revision: { _id: 'd1', components: [], evidence: [] } })
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 1, latestRevisionId: 'q1', revision: { _id: 'q1', treatments: [], goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' } } })
    if (path === `${projectUrl}/quote/issued-revisions`) return reply({ items: [], next: null })
    if (path === `${projectUrl}/quote`) return reply({
      issuerPreparation: { availability: 'unavailable' },
      quote: quoteIssued ? { quoteNumber: 'QTE-ABCD1234', quoteRevision: 2, status: 'active', preparation: {} } : null,
      issued: quoteIssued ? issued : null,
    })
    if (path === `${projectUrl}/quote/acceptance-review`) return reply({ reviewDigest: '7'.repeat(64), document: issued.document, existingOrder: null, acceptanceKind: 'staff_recorded' })
    if (path === `${projectUrl}/quote/acceptances`) {
      state.orders = [{ _id: '507f1f77bcf86cd7994392a1', orderNumber: 'SO-ZX81QW55', status: 'confirmed', issuedRevisionId: issued.issuedRevisionId, createdAt: '2026-12-04T12:00:00.000Z' }]
      return reply({ orderId: '507f1f77bcf86cd7994392a1', orderNumber: 'SO-ZX81QW55', issuedRevisionId: issued.issuedRevisionId }, 201)
    }
    if (path === `${projectUrl}/sales-orders`) return reply({ items: state.orders, next: null })
    if (path === `${projectUrl}/sales-orders/507f1f77bcf86cd7994392a1`) return reply({
      orderId: '507f1f77bcf86cd7994392a1', orderNumber: 'SO-ZX81QW55', status: 'confirmed', document: issued.document,
      acceptance: { kind: 'staff_recorded', recordedAt: '2026-12-04T12:00:00.000Z', evidence: requests.find(item => item.path.endsWith('/acceptances')).body.evidence },
    })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests }
}

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

async function openOrders(page) {
  await openProjectStep(page, reference, 'Approval')
}

test('recording client approval reviews the exact quote and creates a Sales Order', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockOrdersApi(page, { withContact: true })
  await openOrders(page)
  await expect(page.getByRole('heading', { name: 'Did your client say yes?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Client approved QTE-ABCD1234?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No orders yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Record client approval' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record client approval' })
  // The name starts as the project's contact, the time at now, and email is the default way.
  await expect(dialog.getByRole('textbox', { name: 'Who approved it?' })).toHaveValue('Morgan Lee')
  await expect(dialog.getByLabel('When they approved')).not.toHaveValue('')
  await expect(dialog.getByRole('radio', { name: 'Email' })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Who approved it?' }).fill('Jane Buyer')
  await dialog.getByText('Phone call').click()
  await dialog.getByLabel('When they approved').fill('2026-12-01T09:30')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()

  // Only who, how and when: the server refuses any other approval detail.
  const review = requests.find(item => item.path.endsWith('/quote/acceptance-review')).body
  expect(review).toEqual({
    issuedRevisionId: issued.issuedRevisionId, expectedDocumentHash: issued.documentHash, validityOperationId: issued.validityOperationId,
    conversionKind: 'initial_confirmation',
    evidence: { buyerName: 'Jane Buyer', method: 'phone', approvalReceivedAt: expect.stringMatching(/^2026-12-0[12]T\d\d:\d\d:00\.000Z$/) },
  })

  const confirm = page.getByRole('dialog', { name: 'Confirm client approval' })
  await expect(confirm.getByText('$236.00')).toBeVisible()
  await confirm.getByRole('button', { name: 'Confirm and create order' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Confirmed order SO-ZX81QW55 created.' })).toBeVisible()
  const record = requests.find(item => item.path.endsWith('/quote/acceptances'))
  expect(record.body).toEqual({ ...review, expectedReviewDigest: '7'.repeat(64) })
  expect(record.key).toMatch(/^[0-9a-f-]{36}$/)

  // The new order opens with its document; approval details are collapsed.
  await expect(page.getByRole('button', { name: /SO-ZX81QW55/ })).toHaveAttribute('aria-expanded', 'true')
  await page.getByText('Client approval', { exact: true }).click()
  await expect(page.getByText('Jane Buyer', { exact: true })).toBeVisible()
  await expect(page.getByText('Phone call', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Record client approval' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the approval form explains missing details before calling the API', async ({ page }) => {
  const { requests } = await mockOrdersApi(page)
  await openOrders(page)
  await page.getByRole('button', { name: 'Record client approval' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record client approval' })
  await dialog.getByRole('textbox', { name: 'Who approved it?' }).fill('')
  await dialog.getByLabel('When they approved').fill('')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  // Each missing detail is explained next to its field.
  await expect(dialog.getByText('Please fill in the highlighted fields.')).toBeVisible()
  await expect(dialog.getByText('Add the name of the person who approved.')).toBeVisible()
  await expect(dialog.getByText('Add when they approved.')).toBeVisible()
  expect(requests.some(item => item.path.endsWith('/acceptance-review'))).toBe(false)
})

const quoteState = { issuedRevisionId: issued.issuedRevisionId, documentHash: issued.documentHash, validityOperationId: issued.validityOperationId, active: true }
const businessBase = {
  lifecycleStatus: 'active', displayStatus: 'active', acceptedBasis: null, operationalTracking: null,
  commercial: { revision: 1, phase: 'unaccepted', pendingQuoteId: null },
  allowedActions: { editCommercial: true, unlockQuote: false, recordApproval: true, operationalTracking: [], lifecycleReview: false },
}

test('when the client asks for changes, the approval step shows their note', async ({ page }) => {
  await mockOrdersApi(page, { business: { ...businessBase, commercialStatus: 'changes_requested',
    quote: { ...quoteState, changesRequested: true, lastResponse: { kind: 'request_change', note: 'Please make it blue.', recordedAt: '2026-12-03T10:00:00.000Z' } } } })
  await openOrders(page)
  await expect(page.getByText('Your client asked for changes')).toBeVisible()
  await expect(page.getByText('They wrote: “Please make it blue.”')).toBeVisible()
})

test('a revised quote after an order asks to update that order', async ({ page }) => {
  const orders = [{ _id: '507f1f77bcf86cd7994392a1', orderNumber: 'SO-ZX81QW55', status: 'confirmed', issuedRevisionId: '507f1f77bcf86cd7994391c1', createdAt: '2026-12-02T12:00:00.000Z' }]
  await mockOrdersApi(page, { orders, business: { ...businessBase, commercialStatus: 'waiting_for_client',
    acceptedBasis: { orderId: orders[0]._id, orderNumber: 'SO-ZX81QW55', issuedRevisionId: '507f1f77bcf86cd7994391c1', active: true },
    commercial: { revision: 3, phase: 'preparing_revision', pendingQuoteId: null },
    quote: { ...quoteState, changesRequested: false, lastResponse: null } } })
  await openOrders(page)
  await expect(page.getByRole('heading', { name: 'Client approved the revised quote QTE-ABCD1234?' })).toBeVisible()
  await page.getByRole('button', { name: 'Record client approval' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record client approval' })
  await dialog.getByRole('textbox', { name: 'Who approved it?' }).fill('Jane Buyer')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Confirm client approval' }).getByRole('button', { name: 'Confirm and update order' })).toBeVisible()
})

test('without a final quote the approval step can’t be opened, and its link opens the quote', async ({ page }) => {
  await mockOrdersApi(page, { quoteIssued: false })
  await page.goto(`/app/projects/${reference}?step=approval`)
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await expect(page).toHaveURL(/step=quote/)
  const steps = page.getByRole('navigation', { name: 'Project progress' })
  await expect(steps.getByRole('button', { name: /^Step 3: Approval \(not yet available: finish “quote” first\)/ })).toBeDisabled()
})

test('the issued quote card links to recording approval', async ({ page }) => {
  await mockOrdersApi(page)
  await openProjectStep(page, reference, 'Quote')
  await page.getByRole('button', { name: 'Client approved? Record it' }).click()
  await expect(page.getByRole('heading', { name: 'Client approved QTE-ABCD1234?' })).toBeVisible()
})

test('the team sets the work stage from the project header', async ({ page }) => {
  const { requests } = await mockOrdersApi(page, { business: { ...businessBase, commercialStatus: 'waiting_for_client', displayStatus: 'Waiting for client',
    quote: { ...quoteState, changesRequested: false, lastResponse: null },
    allowedActions: { ...businessBase.allowedActions, operationalTracking: ['planning', 'sourcing', 'production', 'delivery'] } } })
  await openOrders(page)
  // Where the quote stands sits beside the project name; the work stage is on the line under it.
  await expect(page.locator('.page-title-row').getByText('Waiting for client')).toBeVisible()
  await page.locator('.project-summary-line').getByRole('button', { name: /Work stage/ }).click()
  await page.getByRole('option', { name: 'Production' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Work stage set to production.' })).toBeVisible()
  const patch = requests.find(item => item.method === 'PATCH' && item.path === projectUrl)
  expect(patch.body).toEqual({ expectedRevision: 3, operationalTracking: 'production' })
})

test('an approval link for the client can be made, copied and turned off', async ({ page }) => {
  const { requests } = await mockOrdersApi(page)
  await openProjectStep(page, reference, 'Quote')
  await page.getByRole('button', { name: 'Make approval link' }).click()
  await expect(page.getByRole('textbox', { name: 'Approval link' })).toHaveValue('https://app.example.com/quote-preview#secret')
  const links = () => requests.filter(item => item.path.endsWith('/quote/customer-preview')).map(item => item.body)
  expect(links()).toEqual([{ action: 'create', issuedRevisionId: issued.issuedRevisionId, expectedDocumentHash: issued.documentHash, validityOperationId: issued.validityOperationId }])
  await page.getByRole('button', { name: 'Turn off' }).click()
  await expect(page.getByText('The link is off. Your client can’t open it any more.')).toBeVisible()
  expect(links()[1]).toEqual({ action: 'revoke', grantId: '507f1f77bcf86cd7994393b1', expectedRevision: 1 })
  await expect(page.getByRole('textbox', { name: 'Approval link' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Make a new link' })).toBeVisible()
})
