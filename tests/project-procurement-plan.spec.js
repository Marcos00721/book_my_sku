import { expect, test } from '@playwright/test'
import { openProjectStep } from './helpers/projectSteps'
import { clientAddress, decoratorAddress, decoratorId, mockProcurementApi, orderUrl, placementId, redSel, reference, supplierId } from './helpers/procurementMock'

// Purchasing plan inside a Sales Order (simple planner), against a mocked API.

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

async function openOrder(page) {
  await openProjectStep(page, reference, 'Approval')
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

test('creating a purchasing plan builds the route, groups it into POs and saves it with one button', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page)
  await openOrder(page)
  await expect(page.getByText('No purchasing plan yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Create plan' }).click()

  // Defaults are filled in: the client's default shipping address and the decorator's receiving dock.
  await expect(page.getByRole('button', { name: 'Deliver to', exact: true })).toContainText('Warehouse, 1 Main St')
  await expect(page.getByRole('button', { name: 'Print Partner receives goods at' })).toContainText('Dock, 9 Dock Rd')
  await fillDates(page)
  // One button: no review step first, and no second request to check the plan.
  await expect(page.getByRole('button', { name: 'Review plan' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()

  // Two purchase orders: products from Shirt Co, decoration from Print Partner.
  await expect(page.locator('.po-card')).toHaveCount(2)
  await expect(page.locator('.po-card').filter({ hasText: 'Shirt Co' })).toContainText('Ships 2026-12-10')
  await expect(page.locator('.po-card').filter({ hasText: 'Print Partner' })).toContainText('Screen print · Front')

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
  await expect(page.getByText('Up to date')).toBeVisible()
  await expect(page.getByText('Version 1')).toBeVisible()
  expect(errors).toEqual([])
})

test('editing a saved plan keeps every ID and sends the saved revision', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await fillDates(page)
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
  const savedPlan = structuredClone(state.plan)

  await page.getByRole('button', { name: 'Edit plan' }).click()
  await expect(page.getByLabel('Decorator ships on')).toHaveValue('2026-12-14')
  await page.getByLabel('Decorator ships on').fill('2026-12-15')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.locator('.po-card').filter({ hasText: 'Print Partner' })).toContainText('Ships 2026-12-15')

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

test('check for changes records an inspection and reports the result', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await fillDates(page)
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByText('Up to date')).toBeVisible()
  await page.getByRole('button', { name: 'Check for changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Something changed. Review the plan.' })).toBeVisible()
  await expect(page.getByText('Something changed since this plan was saved.')).toBeVisible()
  const inspect = lastPost(requests, `${orderUrl}/procurement-plan`, body => body.action === 'inspect')
  expect(inspect.body).toEqual({ action: 'inspect', expectedPlanRevision: 1 })
  expect(inspect.key).toMatch(/^[0-9a-f-]{36}$/)
})

test('the planner explains missing dates before asking the server', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await page.getByRole('button', { name: 'Save plan' }).click()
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
  await openOrder(page)
  // Wait until the plan has loaded before counting its requests.
  await expect(page.getByRole('button', { name: 'Create plan' })).toBeVisible()
  // The starting values come with the plan itself: one request, asked for by name.
  expect(requests.filter(item => item.method === 'GET' && item.path === `${orderUrl}/procurement-plan`).map(item => item.query.get('includeSuggestions'))).toEqual(['true'])
  await page.getByRole('button', { name: 'Create plan' }).click()
  await expect(page.getByLabel('In-hands date')).toHaveValue('2026-12-20')
  await expect(page.getByText('From the project: when the client asked for the goods.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Time zone' })).toHaveValue('America/New_York')
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.locator('.po-card').filter({ hasText: 'Shirt Co' })).toContainText('Order contact: Order desk · orders@shirtco.test')
  await expect(page.locator('.po-card').filter({ hasText: 'Print Partner' })).toContainText('No main contact with an email yet.')
  expect(lastPost(requests, `${orderUrl}/procurement-plan`).body.intent.allocations[0]).toMatchObject({ arrivalDate: '2026-12-20', arrivalTimezone: 'America/New_York' })
})

test('a server from before starting values and one-step saving still works', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { olderServer: true })
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await fillDates(page)
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
  // It refused the short way once, was asked for a review, and then saved with that review.
  expect(lastPost(requests, `${orderUrl}/procurement-plan`).body).toMatchObject({ action: 'apply', expectedReviewDigest: 'r'.repeat(64) })
  await expect(page.locator('.po-card')).toHaveCount(2)
})
