import { expect, test } from '@playwright/test'
import { openProjectStep } from './helpers/projectSteps'
import { clientAddress, decoratorAddress, decoratorId, mockProcurementApi, orderUrl, placementId, redSel, reference, supplierId } from './helpers/procurementMock'

// Purchase orders step: the delivery details, and one row per supplier order. Against a mocked API.

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

async function openStep(page) {
  await openProjectStep(page, reference, 'Purchase orders')
  await expect(page.getByRole('heading', { name: 'Order from your suppliers' })).toBeVisible()
}

async function fillDates(page) {
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByLabel('Client needs it by').fill('2026-12-18')
  await page.getByText(/^Time zone: /).click()
  await page.getByRole('textbox', { name: 'Time zone' }).fill('America/Chicago')
}

const created = page => expect(page.getByRole('status').filter({ hasText: 'Your purchase orders are ready.' })).toBeVisible()
const row = (page, supplier) => page.locator('.po-row').filter({ hasText: supplier })

const lastPost = (requests, path, predicate = () => true) => requests.filter(item => item.method === 'POST' && item.path === path && predicate(item.body)).at(-1)

test('creating a purchasing plan builds the route, groups it into POs and saves it with one button', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page)
  await openStep(page)

  // Defaults are filled in: the client's default shipping address and the decorator's receiving dock.
  await expect(page.getByRole('button', { name: 'Deliver to', exact: true })).toContainText('Warehouse, 1 Main St')
  // Only one receiving address: nothing to choose, so it isn't asked.
  await expect(page.getByRole('button', { name: 'Print Partner receives goods at' })).toHaveCount(0)
  await fillDates(page)
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await created(page)

  // Two purchase orders: products from Shirt Co, decoration from Print Partner.
  await expect(page.locator('.po-row')).toHaveCount(2)
  await expect(row(page, 'Shirt Co')).toContainText('Crew tee · 150 pcs')
  await expect(row(page, 'Shirt Co')).toContainText(/Ships (Dec 10, 2026|10 Dec 2026) to client, Austin/)
  await expect(row(page, 'Shirt Co')).toContainText('Not ordered yet')
  await page.getByRole('button', { name: 'Show items from Print Partner' }).click()
  await expect(row(page, 'Print Partner')).toContainText('Red · Screen print, front')

  const apply = lastPost(requests, `${orderUrl}/procurement-plan`)
  const intent = apply.body.intent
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

  expect(apply.body).toMatchObject({ action: 'apply', expectedPlanRevision: 0 })
  expect(apply.body).not.toHaveProperty('expectedReviewDigest')
  expect(apply.body.drafts).toHaveLength(2)
  // The server was asked once how the work splits into POs, and never to review the whole plan.
  const reviews = requests.filter(item => item.path === `${orderUrl}/procurement-review`).map(item => item.body)
  expect(reviews.filter(body => body.steps)).toHaveLength(1)
  expect(reviews.some(body => body.intent)).toBe(false)
  expect(apply.key).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.getByText(/^Client needs it by (Dec 18, 2026|18 Dec 2026)$/)).toBeVisible()
  expect(errors).toEqual([])
})

test('editing a saved plan keeps every ID and sends the saved revision', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page)
  await openStep(page)
  await fillDates(page)
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await created(page)
  const savedPlan = structuredClone(state.plan)

  await page.getByRole('button', { name: 'Change delivery' }).click()
  await expect(page.getByLabel('Decorator ships on')).toHaveValue('2026-12-14')
  await page.getByLabel('Decorator ships on').fill('2026-12-15')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(row(page, 'Print Partner')).toContainText(/Ships (Dec 15, 2026|15 Dec 2026)/)

  const envelope = lastPost(requests, `${orderUrl}/procurement-plan`, body => body.action === 'apply').body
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

test('a supplier or address that changed since is pointed out by itself', async ({ page }) => {
  const { state } = await mockProcurementApi(page)
  await openStep(page)
  await fillDates(page)
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await created(page)
  state.attention = { state: 'review_needed', blockers: [] }
  await page.reload()
  await expect(page.getByText('A supplier, address or product changed since this was saved.')).toBeVisible()
})

test('the planner explains missing dates before asking the server', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await openStep(page)
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await expect(page.getByText('Please add the supplier ship date, the decorator ship date.')).toBeVisible()
  expect(requests.some(item => item.path === `${orderUrl}/procurement-review` && item.body?.steps)).toBe(false)
  expect(requests.some(item => item.path === `${orderUrl}/procurement-plan` && item.method === 'POST')).toBe(false)
})

test('a new plan starts with the date the client asked for, and shows who each order would be emailed to', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { suggestions: {
    arrival: { arrivalDate: '2026-12-20', arrivalTimezone: 'America/New_York', source: 'project_requested_in_hands' },
    suppliers: [
      { supplierId, contact: { id: 'c1', revision: 2, name: 'Order desk', email: 'orders@shirtco.test' }, reasonCode: null },
      { supplierId: decoratorId, contact: null, reasonCode: 'SUPPLIER_PRIMARY_CONTACT_REQUIRED' },
    ],
  } })
  await openStep(page)
  // Wait until the plan has loaded before counting its requests.
  await expect(page.getByLabel('Client needs it by')).toBeVisible()
  // The starting values come with the plan itself: one request, asked for by name.
  expect(requests.filter(item => item.method === 'GET' && item.path === `${orderUrl}/procurement-plan`).map(item => item.query.get('includeSuggestions'))).toEqual(['true'])
  await expect(page.getByLabel('Client needs it by')).toHaveValue('2026-12-20')
  await expect(page.getByText('From the project.')).toBeVisible()
  await expect(page.getByText('Time zone: America/New_York')).toBeVisible()
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await page.getByRole('button', { name: 'Show items from Shirt Co' }).click()
  await page.getByRole('button', { name: 'Show items from Print Partner' }).click()
  await expect(row(page, 'Shirt Co')).toContainText('Order contact: Order desk · orders@shirtco.test')
  await expect(row(page, 'Print Partner')).toContainText('No main contact with an email yet.')
  expect(lastPost(requests, `${orderUrl}/procurement-plan`).body.intent.allocations[0]).toMatchObject({ arrivalDate: '2026-12-20', arrivalTimezone: 'America/New_York' })
})

test('a server from before starting values and one-step saving still works', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { olderServer: true })
  await openStep(page)
  await fillDates(page)
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await created(page)
  // It refused the short way once, was asked for a review, and then saved with that review.
  expect(lastPost(requests, `${orderUrl}/procurement-plan`).body).toMatchObject({ action: 'apply', expectedReviewDigest: 'r'.repeat(64) })
  await expect(page.locator('.po-row')).toHaveCount(2)
})
