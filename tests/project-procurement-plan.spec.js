import { expect, test } from '@playwright/test'
import { clientAddress, decoratorAddress, decoratorId, mockProcurementApi, orderUrl, placementId, redSel, reference, supplierId } from './helpers/procurementMock'

// Purchasing plan inside a Sales Order (simple planner), against a mocked API.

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
  const { requests } = await mockProcurementApi(page)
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
  const { requests, state } = await mockProcurementApi(page)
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
  const { requests } = await mockProcurementApi(page)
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
  const { requests } = await mockProcurementApi(page)
  await openOrder(page)
  await page.getByRole('button', { name: 'Create plan' }).click()
  await page.getByRole('button', { name: 'Review plan' }).click()
  await expect(page.getByText('Please add the supplier ship date, the decorator ship date.')).toBeVisible()
  expect(requests.some(item => item.path === `${orderUrl}/procurement-review` && item.body?.steps)).toBe(false)
})
