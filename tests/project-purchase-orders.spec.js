import { expect, test } from '@playwright/test'
import { openProjectStep } from './helpers/projectSteps'
import { mailDraftId, mockProcurementApi, orderUrl, orgId, poId, reference } from './helpers/procurementMock'

// Placing, sending, following and withdrawing purchase orders, against a mocked API.

const poNumber = 'PO-0123456789ABCDEF'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

// Open the step and split the order into its two purchase orders (products and decoration).
async function createOrders(page) {
  await openProjectStep(page, reference, 'Purchase orders')
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByRole('button', { name: 'Create purchase orders' }).click()
  await expect(page.locator('.po-row').first()).toBeVisible()
}

const row = (page, text) => page.locator('.po-row').filter({ hasText: text })

// What the products cost: two lines, freight 15 and no tax.
async function openOrder(page, { payment = true } = {}) {
  await page.getByRole('button', { name: 'Order from Shirt Co' }).click()
  const dialog = page.getByRole('dialog', { name: 'Order from Shirt Co' })
  await expect(dialog.getByText('Supplier address: 1 Supplier St, Los Angeles')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Cost of Crew tee Red' }).fill('200')
  await dialog.getByRole('textbox', { name: 'Cost of Crew tee Blue' }).fill('100')
  await dialog.getByRole('textbox', { name: 'Freight' }).fill('15')
  await expect(dialog.locator('.po-order-total')).toContainText('$315.00')
  await dialog.getByLabel('Supplier terms').click()
  await page.getByRole('option', { name: 'Net 30' }).click()
  if (payment) await dialog.getByText('On credit terms').click()
  return dialog
}

async function placeOrder(page, options) {
  const dialog = await openOrder(page, options)
  await dialog.getByRole('button', { name: 'Place order' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${poNumber} is ready. Now send it to Shirt Co.` })).toBeVisible()
}

async function openWithdraw(page) {
  await row(page, poNumber).getByRole('button', { name: /^More/ }).click()
  await page.getByRole('menuitem', { name: 'Withdraw order' }).click()
}

const lastPost = (requests, predicate) => requests.filter(item => item.method === 'POST' && item.path.startsWith(orderUrl) && predicate(item.body || {})).at(-1)
const issuedPo = {
  id: poId, draftId: 'draft-1', documentNumber: poNumber, status: 'approved_not_sent', issuedAt: '2026-12-05T09:00:00.000Z', quantities: [],
  document: { vendor: { name: 'Shirt Co' }, totals: { reviewedCostTotal: '215.00' } },
}

test('the owner places an order in one go, downloads its PDF and withdraws it', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page)
  await createOrders(page)
  await placeOrder(page)

  // One click saved the costs, checked the order and placed it.
  const saves = requests.filter(item => item.body?.action === 'save_costs').map(item => item.body)
  expect(saves).toHaveLength(1)
  expect(saves[0]).toMatchObject({ expectedPlanRevision: 1, expectedCostRevision: 0 })
  expect(saves[0]).not.toHaveProperty('expectedReviewDigest')
  const [products, decoration] = saves[0].costReview.drafts
  expect(products.lineCosts.map(item => item.charge)).toEqual([{ kind: 'supplied_amount', amount: '200.00' }, { kind: 'supplied_amount', amount: '100.00' }])
  expect(products.tax).toEqual({ kind: 'explicitly_excluded', explanation: 'Not charged on this order' })
  expect(products.freight).toEqual({ kind: 'supplied_amount', amount: '15.00' })
  // The other supplier's order is still open: its costs stay unknown.
  expect(decoration.tax).toEqual({ kind: 'unknown' })
  const issue = lastPost(requests, body => body.action === 'issue_pos').body
  expect(issue).toMatchObject({ expectedPlanRevision: 1, expectedReviewDigest: 'i'.repeat(64), issue: { expectedCostRevision: 1 } })
  expect(issue.issue.approvals).toEqual([{
    draftId: products.draftId, supplierTerms: 'Net 30', funding: 'credit_terms_reviewed', proof: 'not_applicable', supplierSupportsHold: false,
    vendorBusinessAddress: { line1: '1 Supplier St', city: 'Los Angeles', region: 'California', stateCode: 'US-CA', postalCode: '90001', country: 'US' },
  }])
  await expect(page.getByRole('navigation', { name: 'Project progress' })).toContainText('1 of 2 ordered')

  // PDF: it exists already, so one read finds it and the file downloads. Nothing is made again.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
  const pdfRead = requests.find(item => item.method === 'GET' && item.query.get('includePoDocuments'))
  expect(pdfRead.query.getAll('documentIds')).toEqual([poId])
  expect(lastPost(requests, body => body.action === 'prepare_po_documents')).toBeUndefined()
  // No email account on this person: no email button.
  await expect(page.getByRole('button', { name: 'Email to supplier' })).toHaveCount(0)

  // Withdraw needs a reason and confirmation that nothing was sent.
  await openWithdraw(page)
  const withdraw = page.getByRole('dialog', { name: `Withdraw ${poNumber}?` })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Supplier can’t meet the date')
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(withdraw.getByText('Please confirm this PO was not sent to the supplier.')).toBeVisible()
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${poNumber} withdrawn.` })).toBeVisible()
  expect(lastPost(requests, body => body.action === 'withdraw_pos').body).toEqual({
    action: 'withdraw_pos', expectedReviewDigest: 'w'.repeat(64),
    withdrawal: { poIds: [poId], reason: 'Supplier can’t meet the date', noExternalSubmission: true },
  })
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible()

  // Ordering again moves the items to a new purchase order and keeps the costs.
  await page.getByRole('button', { name: 'Order again' }).click()
  const again = page.getByRole('dialog', { name: 'Order from Shirt Co' })
  await expect(again.getByRole('textbox', { name: 'Cost of Crew tee Red' })).toHaveValue('200.00')
  await expect(again.getByRole('textbox', { name: 'Freight' })).toHaveValue('15.00')
  const plan = lastPost(requests, body => body.action === 'apply').body
  expect(plan.expectedPlanRevision).toBe(1)
  expect(plan.drafts.find(draft => draft.id === products.draftId).lines).toEqual([])
  const moved = plan.drafts.at(-1)
  expect(moved.id).not.toBe(products.draftId)
  expect(moved.lines).toHaveLength(2)
  expect(moved.lines.some(line => products.lineCosts.some(cost => cost.lineId === line.id))).toBe(false)
  await expect(page.getByText('Withdrawn orders (1)')).toBeVisible()
  expect(errors).toEqual([])
})

test('the order form says what is missing next to each field, before asking the server', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await createOrders(page)
  await page.getByRole('button', { name: 'Order from Print Partner' }).click()
  const dialog = page.getByRole('dialog', { name: 'Order from Print Partner' })
  await dialog.getByRole('button', { name: 'Place order' }).click()
  await expect(dialog.getByText('Add the cost. Use 0 if it’s free.')).toHaveCount(2)
  await expect(dialog.getByText('Choose how this order is paid for.')).toBeVisible()
  await expect(dialog.getByText('Choose where the artwork proof stands.')).toBeVisible()
  await expect(dialog.getByText('Choose the supplier’s payment terms.')).toBeVisible()
  // Terms that are not in the list can be typed.
  await dialog.getByLabel('Supplier terms').click()
  await page.getByRole('option', { name: 'Other terms…' }).click()
  await dialog.getByRole('button', { name: 'Place order' }).click()
  await expect(dialog.getByText('Type the supplier’s payment terms.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Other terms' }).fill('50% deposit')
  await expect(dialog.getByText('Type the supplier’s payment terms.')).toBeHidden()
  expect(requests.some(item => item.body?.costReview || item.body?.issue)).toBe(false)
})

test('an unclear answer is repeated exactly, so nothing is ordered twice', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await createOrders(page)
  let lost = 1
  await page.route(`**${orderUrl}/procurement-plan`, route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'issue_pos' && lost) {
      lost -= 1
      requests.push({ method: 'POST', path: orderUrl, body: route.request().postDataJSON(), key: route.request().headers()['idempotency-key'] })
      return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Try later' } } })
    }
    return route.fallback()
  })
  const dialog = await openOrder(page)
  await dialog.getByRole('button', { name: 'Place order' }).click()
  await expect(dialog.getByText('nothing is ordered twice')).toBeVisible()
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${poNumber} is ready.` })).toBeVisible()
  const issues = requests.filter(item => item.body?.action === 'issue_pos')
  expect(issues).toHaveLength(2)
  expect(issues[1].body).toEqual(issues[0].body)
  expect(issues[1].key).toBe(issues[0].key)
  expect(requests.filter(item => item.body?.action === 'save_costs')).toHaveLength(1)
})

test('a PDF that was not finished when the PO was issued is finished on download', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { pdfState: 'pending' })
  await createOrders(page)
  await placeOrder(page)
  // Print view hashes → prepare → authenticated download.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
  expect(lastPost(requests, body => body.action === 'prepare_po_documents').body.documents).toEqual([{
    poId, expectedPayloadHash: 'p'.repeat(64), expectedHtmlSha256: 'h'.repeat(64), selection: 'current',
  }])
})

test('a server from before one-step saving still places the order with one click', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { olderServer: true })
  await createOrders(page)
  await placeOrder(page)
  // It wants a check before saving costs: we ask for it and save again, without bothering the user.
  expect(lastPost(requests, body => body.action === 'save_costs').body.expectedReviewDigest).toBe('c'.repeat(64))
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
})

test('an order is followed from confirmed to received, one button at a time', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page, { tracking: true })
  await createOrders(page)
  await placeOrder(page)
  const order = row(page, poNumber)
  await order.getByRole('button', { name: 'Mark as confirmed' }).click()
  const confirmed = page.getByRole('dialog', { name: `Supplier confirmed · ${poNumber}` })
  await expect(confirmed.getByRole('textbox', { name: 'Who confirmed?' })).toHaveValue('Shirt Co')
  await confirmed.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(confirmed.getByText('Add a short note.')).toBeVisible()
  await confirmed.getByRole('textbox', { name: 'How do you know?' }).fill('Email from Sam')
  await confirmed.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(order).toContainText('Confirmed')
  const progress = lastPost(requests, body => body.action === 'record_progress').body
  expect(progress).not.toHaveProperty('expectedReviewDigest')
  expect(progress.progress.expectedVersions).toEqual([{ poId, revision: '0' }])
  expect(progress.progress.changes[0]).toMatchObject({ mode: 'record', event: { poId, kind: 'acknowledgement', response: 'accepted', quantityEach: '100', party: 'Shirt Co', reference: 'Email from Sam' } })

  // Unusual news (late, partial) is looked at twice.
  state.unusual = true
  await order.getByRole('button', { name: 'Mark as shipped' }).click()
  const shipped = page.getByRole('dialog', { name: `Goods shipped · ${poNumber}` })
  await shipped.getByRole('textbox', { name: 'How do you know?' }).fill('Shipping email')
  await shipped.getByRole('textbox', { name: 'Tracking number' }).fill('1Z999')
  await shipped.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(shipped.getByText('This is unusual')).toBeVisible()
  await shipped.getByRole('button', { name: 'Continue' }).click()
  await shipped.getByRole('button', { name: 'Save anyway' }).click()
  await expect(order).toContainText('Shipped')
  expect(lastPost(requests, body => body.action === 'record_progress').body).toMatchObject({ expectedReviewDigest: 'g'.repeat(64),
    progress: { changes: [{ event: { kind: 'shipment', tracking: '1Z999' } }, { event: { kind: 'shipment' } }] } })
  await expect(order.getByRole('button', { name: 'Mark as received' })).toBeVisible()
  // The server says this one can't be withdrawn: it isn't offered.
  await order.getByRole('button', { name: /^More/ }).click()
  await expect(page.getByRole('menuitem', { name: 'Withdraw order' })).toHaveCount(0)
})

test('the owner emails an issued PO to the supplier from a ready draft', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page, { mailAccount: true })
  await createOrders(page)
  await placeOrder(page)

  // One request fills the email: who it goes to, the text and the PDF.
  await page.getByRole('button', { name: 'Email to supplier' }).click()
  const compose = page.getByRole('dialog', { name: 'Edit email' })
  await expect(compose.getByRole('textbox', { name: 'Subject' })).toHaveValue(`Purchase order ${poNumber}`)
  await expect(compose.getByRole('textbox', { name: 'Message' })).toHaveValue(/Please find our purchase order attached\./)
  await expect(compose).toContainText('Order desk')
  await expect(compose.locator('.mail-attachment')).toContainText(`${poNumber}.pdf`)
  await expect(compose.locator('.mail-attachment')).toContainText('Purchase order PDF')
  const prepared = requests.filter(item => item.path.endsWith('/email-drafts'))
  expect(prepared).toHaveLength(1)
  expect(prepared[0].body).toEqual({ kind: 'purchase_order', poIds: [poId] })
  expect(prepared[0].key).toMatch(uuid)

  // Sending keeps the same PDF on the draft, named by its IDs.
  await compose.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Email sent.' })).toBeVisible()
  const save = requests.find(item => item.method === 'PATCH' && item.path.endsWith(`/mail/drafts/${mailDraftId}`))
  expect(save.body.poDocuments).toEqual([{ orderId: orderUrl.split('/').at(-1), poId, artifactId: '507f1f77bcf86cd7994394b1' }])
  expect(save.body).not.toHaveProperty('quoteDocuments')
  expect(save.body.payload.to).toEqual([{ address: 'orders@shirtco.test', displayName: 'Order desk' }])
  expect(requests.find(item => item.path.endsWith('/confirm')).body).toMatchObject({ authorizeDispatch: true })
  expect(requests.some(item => item.path === `/api/v1/organizations/${orgId}/mail/drafts` && item.method === 'POST')).toBe(false)
  expect(errors).toEqual([])
})

test('people who are not the Owner see the orders without costs, and can’t place them', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { owner: false })
  await createOrders(page)
  await expect(page.locator('.po-row')).toHaveCount(2)
  await expect(page.getByText('The workspace owner places these orders')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Order from/ })).toHaveCount(0)
  expect(requests.some(item => item.query?.get('includeCosts'))).toBe(false)
})

test('the team can withdraw a PO that was never sent, without prices, PDF or email', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page, { owner: false, teamPos: true, mailAccount: true })
  state.issuedPOs.push(issuedPo)
  await createOrders(page)
  const order = row(page, poNumber)
  await expect(order).toContainText('Shirt Co')
  await expect(order).not.toContainText('$')
  await expect(order.getByRole('button', { name: `Download PDF for ${poNumber}` })).toHaveCount(0)
  await expect(order.getByRole('button', { name: 'Email to supplier' })).toHaveCount(0)

  await openWithdraw(page)
  const withdraw = page.getByRole('dialog', { name: `Withdraw ${poNumber}?` })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Ordered by mistake')
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${poNumber} withdrawn.` })).toBeVisible()
  expect(lastPost(requests, body => body.action === 'withdraw_pos').body.withdrawal).toEqual({ poIds: [poId], reason: 'Ordered by mistake', noExternalSubmission: true })
  await expect(page.getByText('Withdrawn orders (1)')).toBeVisible()
})

test('where only the Owner handles POs, the team is told so and the button goes away', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page, { owner: false })
  state.issuedPOs.push(issuedPo)
  await createOrders(page)
  await openWithdraw(page)
  const withdraw = page.getByRole('dialog', { name: `Withdraw ${poNumber}?` })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Ordered by mistake')
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByText('Only the workspace owner can withdraw purchase orders in this workspace.')).toBeVisible()
  await expect(withdraw).toHaveCount(0)
  await expect(row(page, poNumber).getByRole('button', { name: /^More/ })).toHaveCount(0)
  expect(requests.some(item => item.body?.action === 'withdraw_pos')).toBe(false)
})
