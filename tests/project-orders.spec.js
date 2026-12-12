import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { openProjectStep } from './helpers/projectSteps'

// Step 7 (Approval): record the client's approval of an issued quote and view Sales Orders.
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

async function mockOrdersApi(page, { quoteIssued = true } = {}) {
  const requests = []
  const state = { orders: [] }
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
    if (path === projectUrl) return reply(project)
    if (path === `${projectUrl}/lines`) return reply({ setRevision: 4, items: [line], next: null })
    // Saved pricing heads so steps 3–5 are done.
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply({ pricingRevision: 1, latestRevisionId: 'g1', draftComparison: 'same', revision: { _id: 'g1', items: [] } })
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 1, latestRevisionId: 'd1', draftComparison: 'same', revision: { _id: 'd1', components: [], evidence: [] } })
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 1, latestRevisionId: 'q1', revision: { _id: 'q1', treatments: [], goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' } } })
    if (path === `${projectUrl}/quote/issued-revisions`) return reply({ items: [], next: null })
    if (path === `${projectUrl}/quote`) return reply({
      selectionContext: { issuer: null },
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

async function fillApproval(dialog) {
  await dialog.getByRole('textbox', { name: 'Buyer name' }).fill('Jane Buyer')
  await dialog.getByRole('textbox', { name: 'Buyer role' }).fill('Purchasing manager')
  await dialog.getByRole('textbox', { name: 'Why they can approve' }).fill('Approves company merchandise orders')
  await dialog.getByLabel('When they approved').fill('2026-12-01T09:30')
  await dialog.getByRole('textbox', { name: 'Reference' }).fill('Email: Re QTE-ABCD1234')
  await dialog.getByRole('checkbox', { name: /approved this quote with its terms/ }).check()
}

test('recording client approval reviews the exact quote and creates a Sales Order', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockOrdersApi(page)
  await openOrders(page)
  await expect(page.getByRole('heading', { name: 'Great! Has your client approved the quote?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Client approved QTE-ABCD1234?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No orders yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Record client approval' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record client approval' })
  // "When they approved" starts at now and email is the default way.
  await expect(dialog.getByLabel('When they approved')).not.toHaveValue('')
  await expect(dialog.getByRole('radio', { name: 'Email' })).toBeChecked()
  await fillApproval(dialog)
  await dialog.getByRole('button', { name: 'Contact', exact: false }).first().click()
  await page.getByRole('option', { name: 'Morgan Lee' }).click()
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()

  const review = requests.find(item => item.path.endsWith('/quote/acceptance-review')).body
  expect(review).toMatchObject({
    issuedRevisionId: issued.issuedRevisionId, expectedDocumentHash: issued.documentHash, validityOperationId: issued.validityOperationId,
    conversionKind: 'initial_confirmation',
    evidence: { buyerName: 'Jane Buyer', businessCapacity: 'Purchasing manager', authorityBasis: 'Approves company merchandise orders',
      method: 'email', evidenceReference: 'Email: Re QTE-ABCD1234', termsStillApply: true, contact: { id: contactId, revision: 4 } },
  })
  expect(review.evidence.approvalReceivedAt).toMatch(/^2026-12-0[12]T\d\d:\d\d:00\.000Z$/)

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
  await expect(page.getByText('Jane Buyer · Purchasing manager')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Record client approval' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the approval form explains missing details before calling the API', async ({ page }) => {
  const { requests } = await mockOrdersApi(page)
  await openOrders(page)
  await page.getByRole('button', { name: 'Record client approval' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record client approval' })
  await dialog.getByRole('textbox', { name: 'Buyer name' }).fill('Jane Buyer')
  await dialog.getByLabel('When they approved').fill('')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  // Each missing detail is explained next to its field.
  await expect(dialog.getByText('Please fill in the highlighted fields.')).toBeVisible()
  await expect(dialog.getByText('Add their job title.')).toBeVisible()
  await expect(dialog.getByText('Add why they can approve.')).toBeVisible()
  await expect(dialog.getByText('Add when they approved.')).toBeVisible()
  await expect(dialog.getByText('Add a reference, like the email subject.')).toBeVisible()
  await expect(dialog.getByText('Please confirm the client approved the quote as issued.')).toBeVisible()
  expect(requests.some(item => item.path.endsWith('/acceptance-review'))).toBe(false)
})

test('without a final quote the approval step points back to the quote', async ({ page }) => {
  await mockOrdersApi(page, { quoteIssued: false })
  await openOrders(page)
  await expect(page.getByRole('heading', { name: 'First, finish step 6: Quote' })).toBeVisible()
  await page.getByRole('button', { name: 'Go to step 6' }).click()
  await expect(page.getByRole('heading', { name: 'Your quote is almost ready!' })).toBeVisible()
})

test('the issued quote card links to recording approval', async ({ page }) => {
  await mockOrdersApi(page)
  await openProjectStep(page, reference, 'Quote')
  await page.getByRole('button', { name: 'Client approved? Record it' }).click()
  await expect(page.getByRole('heading', { name: 'Client approved QTE-ABCD1234?' })).toBeVisible()
})
