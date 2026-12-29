import { expect, test } from '@playwright/test'
import { openProjectStep } from './helpers/projectSteps'
import { mailDraftId, mockProcurementApi, orderUrl, orgId, poId, reference } from './helpers/procurementMock'

// Costs, issuing, PDF, email and withdrawing purchase orders, against a mocked API.

const poNumber = 'PO-0123456789ABCDEF'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

// Open the order and save a simple plan (two POs: products and decoration).
async function savePlan(page) {
  await openProjectStep(page, reference, 'Approval')
  await page.getByRole('button', { name: /SO-ZX81QW55/ }).click()
  await page.getByRole('button', { name: 'Create plan' }).click()
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
}

// One total per line; on the first PO tax is not charged and freight is 15.
async function fillCosts(page) {
  await expect(page.getByRole('heading', { name: /Costs & purchase orders/ })).toBeVisible()
  await page.getByRole('button', { name: 'Add costs' }).click()
  const amounts = page.getByRole('textbox', { name: /^Line total for/ })
  await expect(amounts).toHaveCount(4)
  for (const [index, value] of ['200', '100', '60.5', '30'].entries()) await amounts.nth(index).fill(value)
  const firstPo = page.locator('.owner-purchasing .po-card').first()
  await firstPo.getByRole('button', { name: 'Tax choice' }).click()
  await page.getByRole('option', { name: 'Not charged' }).click()
  await firstPo.getByRole('textbox', { name: 'Tax note' }).fill('Tax exempt')
  await firstPo.getByRole('button', { name: 'Freight choice' }).click()
  await page.getByRole('option', { name: 'Amount' }).click()
  await firstPo.getByRole('textbox', { name: 'Freight amount (USD)' }).fill('15')
  return firstPo
}

async function saveCosts(page) {
  await fillCosts(page)
  await page.getByRole('button', { name: 'Save costs' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Costs saved.' })).toBeVisible()
}

// Issue the products PO. `funding` is asked only when the costs hold no payment approval.
async function issuePo(page, { funding = true } = {}) {
  await page.getByRole('button', { name: 'Issue PO' }).first().click()
  const dialog = page.getByRole('dialog', { name: /Issue purchase order/ })
  await expect(dialog.getByRole('textbox', { name: 'Address line 1' })).toHaveValue('1 Supplier St')
  await dialog.getByRole('textbox', { name: 'Supplier terms' }).fill('Net 30')
  if (funding) {
    await dialog.getByRole('button', { name: 'Funding', exact: true }).click()
    await page.getByRole('option', { name: 'On credit terms (reviewed)' }).click()
    await dialog.getByRole('textbox', { name: 'Payment note' }).fill('Credit account reviewed')
  }
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(dialog.getByText('$215.00')).toBeVisible()
  await dialog.getByRole('button', { name: 'Issue PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Purchase order ${poNumber} issued.` })).toBeVisible()
}

const lastPost = (requests, predicate) => requests.filter(item => item.method === 'POST' && item.path.startsWith(orderUrl) && predicate(item.body || {})).at(-1)
const issuedPo = {
  id: poId, draftId: 'draft-1', documentNumber: poNumber, status: 'approved_not_sent', issuedAt: '2026-12-05T09:00:00.000Z', quantities: [],
  document: { vendor: { name: 'Shirt Co' }, totals: { reviewedCostTotal: '215.00' } },
}

test('the owner adds costs, issues a PO, downloads its PDF and withdraws it', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page)
  await savePlan(page)

  // Costs: one click saves them. Nothing is reviewed first.
  await saveCosts(page)
  expect(requests.some(item => item.body?.costReview && item.path.endsWith('/procurement-review'))).toBe(false)
  const saved = lastPost(requests, body => body.action === 'save_costs').body
  expect(saved).toMatchObject({ expectedPlanRevision: 1, expectedCostRevision: 0 })
  expect(saved).not.toHaveProperty('expectedReviewDigest')
  const firstDraft = saved.costReview.drafts[0]
  expect(firstDraft.lineCosts.map(item => item.charge)).toEqual([{ kind: 'supplied_amount', amount: '200.00' }, { kind: 'supplied_amount', amount: '100.00' }])
  expect(firstDraft.tax).toEqual({ kind: 'explicitly_excluded', explanation: 'Tax exempt' })
  expect(firstDraft.freight).toEqual({ kind: 'supplied_amount', amount: '15.00' })
  expect(firstDraft).not.toHaveProperty('fundingApproval')
  expect(saved.costReview.drafts[1].lineCosts[0].charge).toEqual({ kind: 'supplied_amount', amount: '60.50' })

  // Issue the products PO; the supplier address is pre-filled from its ordering address.
  await issuePo(page)
  // Issuing made the PDF too, and the message says so.
  await expect(page.getByRole('status').filter({ hasText: 'Its PDF is ready to download.' })).toBeVisible()
  const issue = lastPost(requests, body => body.action === 'issue_pos').body
  expect(issue).toMatchObject({ expectedPlanRevision: 1, expectedReviewDigest: 'i'.repeat(64), issue: { expectedCostRevision: 1 } })
  expect(issue.issue.approvals[0]).toMatchObject({
    vendorBusinessAddress: { line1: '1 Supplier St', city: 'Los Angeles', region: 'California', stateCode: 'US-CA', postalCode: '90001', country: 'US' },
    supplierTerms: 'Net 30', funding: 'credit_terms_reviewed', fundingReference: 'Credit account reviewed', proof: 'not_applicable', supplierSupportsHold: false,
  })
  expect(issue.issue.approvals[0].vendorBusinessAddress).not.toHaveProperty('line2')

  // PDF: it exists already, so one read finds it and the file downloads. Nothing is made again.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
  const pdfRead = requests.find(item => item.method === 'GET' && item.query.get('includePoDocuments'))
  expect(pdfRead.query.getAll('documentIds')).toEqual([poId])
  expect(requests.some(item => item.query?.get('documentView'))).toBe(false)
  expect(lastPost(requests, body => body.action === 'prepare_po_documents')).toBeUndefined()

  // No email account on this person: no email button.
  await expect(page.getByRole('button', { name: 'Email to supplier' })).toHaveCount(0)

  // Withdraw needs a reason and confirmation that nothing was sent.
  await page.getByRole('button', { name: 'Withdraw' }).click()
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
  expect(errors).toEqual([])
})

test('a payment approval is checked once with the costs, and issuing does not ask again', async ({ page }) => {
  const { requests } = await mockProcurementApi(page)
  await savePlan(page)
  const firstPo = await fillCosts(page)
  await firstPo.getByRole('button', { name: /^Payment approval/ }).click()
  await page.getByRole('option', { name: 'On credit terms (reviewed)' }).click()
  await firstPo.getByRole('textbox', { name: 'Payment note' }).fill('Credit account reviewed')

  // The first click is refused for the approval alone: it is shown to check, then saved.
  await page.getByRole('button', { name: 'Save costs' }).click()
  await expect(page.getByText('Check the payment approval, then save.')).toBeVisible()
  await expect(page.locator('.quote-callout').filter({ hasText: 'Check the payment approval' })).toContainText('On credit terms (reviewed) · Credit account reviewed')
  await expect(page.getByText('Known cost of all purchase orders')).toBeVisible()
  await page.getByRole('button', { name: 'Approve and save' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Costs saved.' })).toBeVisible()
  const saves = requests.filter(item => item.body?.action === 'save_costs').map(item => item.body)
  expect(saves).toHaveLength(2)
  expect(saves[0]).not.toHaveProperty('expectedReviewDigest')
  expect(saves[1].expectedReviewDigest).toBe('c'.repeat(64))
  expect(saves[1].costReview).toEqual(saves[0].costReview)
  expect(saves[1].costReview.drafts[0].fundingApproval).toEqual({ kind: 'credit_terms_reviewed', reference: 'Credit account reviewed' })

  // Issuing shows the saved approval and sends no payment choice of its own.
  await page.getByRole('button', { name: 'Issue PO' }).first().click()
  const dialog = page.getByRole('dialog', { name: /Issue purchase order/ })
  const approved = dialog.getByRole('region', { name: 'Payment approved in the costs' })
  await expect(approved).toContainText('On credit terms (reviewed)')
  await expect(approved).toContainText('Credit account reviewed')
  await expect(dialog.getByRole('button', { name: 'Funding', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: 'Payment note' })).toHaveCount(0)
  await dialog.getByRole('textbox', { name: 'Supplier terms' }).fill('Net 30')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  await dialog.getByRole('button', { name: 'Issue PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: `Purchase order ${poNumber} issued.` })).toBeVisible()
  const approval = lastPost(requests, body => body.action === 'issue_pos').body.issue.approvals[0]
  expect(approval).not.toHaveProperty('funding')
  expect(approval).not.toHaveProperty('fundingReference')
})

test('a PDF that was not finished when the PO was issued is finished on download', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { pdfState: 'pending' })
  await savePlan(page)
  await saveCosts(page)
  await issuePo(page)
  await expect(page.getByRole('status').filter({ hasText: 'Its PDF isn’t finished yet: press “PDF” to finish it.' })).toBeVisible()

  // Print view hashes → prepare → authenticated download.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
  expect(lastPost(requests, body => body.action === 'prepare_po_documents').body.documents).toEqual([{
    poId, expectedPayloadHash: 'p'.repeat(64), expectedHtmlSha256: 'h'.repeat(64), selection: 'current',
  }])
})

test('a server from before one-step saving still saves costs and makes the PDF', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { olderServer: true })
  await savePlan(page)
  await fillCosts(page)
  // It wants a check first: the totals show, and the same button then saves.
  await page.getByRole('button', { name: 'Save costs' }).click()
  await expect(page.getByText('Known cost of all purchase orders')).toBeVisible()
  await expect(page.getByText('Check the payment approval')).toHaveCount(0)
  await page.getByRole('button', { name: 'Save costs' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Costs saved.' })).toBeVisible()
  expect(lastPost(requests, body => body.action === 'save_costs').body.expectedReviewDigest).toBe('c'.repeat(64))

  await issuePo(page)
  await expect(page.getByRole('status').filter({ hasText: 'Its PDF' })).toHaveCount(0)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download PDF for ${poNumber}` }).click()
  expect((await downloadPromise).suggestedFilename()).toBe(`${poNumber}.pdf`)
  expect(lastPost(requests, body => body.action === 'prepare_po_documents').body.documents).toHaveLength(1)
})

test('the owner emails an issued PO to the supplier from a ready draft', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page, { mailAccount: true })
  await savePlan(page)
  await saveCosts(page)
  await issuePo(page)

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

test('people who are not the Owner never see costs or purchase orders', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { owner: false })
  await savePlan(page)
  await expect(page.locator('.po-card')).toHaveCount(2)
  await expect(page.getByRole('heading', { name: /Costs & purchase orders/ })).toHaveCount(0)
  expect(requests.some(item => item.query?.get('includeCosts'))).toBe(false)
})

test('the team can withdraw a PO that was never sent, without prices, PDF or email', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page, { owner: false, teamPos: true, mailAccount: true })
  state.issuedPOs.push(issuedPo)
  await savePlan(page)
  const row = page.locator('.issued-po').filter({ hasText: poNumber })
  await expect(row).toContainText('Shirt Co')
  await expect(row).not.toContainText('$')
  await expect(row.getByRole('button', { name: `Download PDF for ${poNumber}` })).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Email to supplier' })).toHaveCount(0)

  await row.getByRole('button', { name: 'Withdraw' }).click()
  const withdraw = page.getByRole('dialog', { name: `Withdraw ${poNumber}?` })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Ordered by mistake')
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: `${poNumber} withdrawn.` })).toBeVisible()
  expect(lastPost(requests, body => body.action === 'withdraw_pos').body.withdrawal).toEqual({ poIds: [poId], reason: 'Ordered by mistake', noExternalSubmission: true })
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible()
})

test('where only the Owner handles POs, the team is told so and the button goes away', async ({ page }) => {
  const { requests, state } = await mockProcurementApi(page, { owner: false })
  state.issuedPOs.push(issuedPo)
  await savePlan(page)
  await page.getByRole('button', { name: 'Withdraw' }).click()
  const withdraw = page.getByRole('dialog', { name: `Withdraw ${poNumber}?` })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Ordered by mistake')
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByText('Only the workspace owner can withdraw purchase orders in this workspace.')).toBeVisible()
  await expect(withdraw).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0)
  expect(requests.some(item => item.body?.action === 'withdraw_pos')).toBe(false)
})
