import { expect, test } from '@playwright/test'
import { mockProcurementApi, orderUrl, reference } from './helpers/procurementMock'

// Owner-only costs, issuing, PDF and withdrawing purchase orders, against a mocked API.

function trackConsoleErrors(page) {
  const errors = []
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

// Open the order and save a simple plan (two POs: products and decoration).
async function savePlan(page) {
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('tab', { name: 'Order', exact: true }).click()
  await page.getByRole('button', { name: /SO-ZX81QW55/ }).click()
  await page.getByRole('button', { name: 'Create plan' }).click()
  await page.getByLabel('Supplier ships on').fill('2026-12-10')
  await page.getByLabel('Decorator ships on').fill('2026-12-14')
  await page.getByRole('button', { name: 'Review plan' }).click()
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchasing plan saved.' })).toBeVisible()
}

const lastPost = (requests, predicate) => requests.filter(item => item.method === 'POST' && item.path.startsWith(orderUrl) && predicate(item.body || {})).at(-1)

test('the owner adds costs, issues a PO, downloads its PDF and withdraws it', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProcurementApi(page)
  await savePlan(page)

  // Costs: one total per line, tax not charged, freight 15.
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
  await page.getByRole('button', { name: 'Review costs' }).click()
  await expect(page.getByText('Known cost of all purchase orders')).toBeVisible()
  await page.getByRole('button', { name: 'Save costs' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Costs saved.' })).toBeVisible()

  const saveCosts = lastPost(requests, body => body.action === 'save_costs').body
  expect(saveCosts).toMatchObject({ expectedPlanRevision: 1, expectedCostRevision: 0, expectedReviewDigest: 'c'.repeat(64) })
  const firstDraft = saveCosts.costReview.drafts[0]
  expect(firstDraft.lineCosts.map(item => item.charge)).toEqual([{ kind: 'supplied_amount', amount: '200.00' }, { kind: 'supplied_amount', amount: '100.00' }])
  expect(firstDraft.tax).toEqual({ kind: 'explicitly_excluded', explanation: 'Tax exempt' })
  expect(firstDraft.freight).toEqual({ kind: 'supplied_amount', amount: '15.00' })
  expect(saveCosts.costReview.drafts[1].lineCosts[0].charge).toEqual({ kind: 'supplied_amount', amount: '60.50' })

  // Issue the products PO; the supplier address is pre-filled from its ordering address.
  await page.getByRole('button', { name: 'Issue PO' }).first().click()
  const dialog = page.getByRole('dialog', { name: /Issue purchase order/ })
  await expect(dialog.getByRole('textbox', { name: 'Address line 1' })).toHaveValue('1 Supplier St')
  await dialog.getByRole('textbox', { name: 'Supplier terms' }).fill('Net 30')
  await dialog.getByRole('button', { name: 'Funding', exact: true }).click()
  await page.getByRole('option', { name: 'On credit terms (reviewed)' }).click()
  await dialog.getByRole('textbox', { name: 'Funding note' }).fill('Credit account reviewed')
  await dialog.getByRole('button', { name: 'Review', exact: true }).click()
  await expect(dialog.getByText('$215.00')).toBeVisible()
  await dialog.getByRole('button', { name: 'Issue PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Purchase order PO-0123456789ABCDEF issued.' })).toBeVisible()

  const issue = lastPost(requests, body => body.action === 'issue_pos').body
  expect(issue).toMatchObject({ expectedPlanRevision: 1, expectedReviewDigest: 'i'.repeat(64), issue: { expectedCostRevision: 1 } })
  expect(issue.issue.approvals[0]).toMatchObject({
    vendorBusinessAddress: { line1: '1 Supplier St', city: 'Los Angeles', region: 'California', stateCode: 'US-CA', postalCode: '90001', country: 'US' },
    supplierTerms: 'Net 30', funding: 'credit_terms_reviewed', fundingReference: 'Credit account reviewed', proof: 'not_applicable', supplierSupportsHold: false,
  })
  expect(issue.issue.approvals[0].vendorBusinessAddress).not.toHaveProperty('line2')

  // PDF: print view hashes → prepare → authenticated download.
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF for PO-0123456789ABCDEF' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('PO-0123456789ABCDEF.pdf')
  expect(lastPost(requests, body => body.action === 'prepare_po_documents').body.documents).toEqual([{
    poId: '507f1f77bcf86cd7994394a1', expectedPayloadHash: 'p'.repeat(64), expectedHtmlSha256: 'h'.repeat(64), selection: 'current',
  }])

  // Withdraw needs a reason and confirmation that nothing was sent.
  await page.getByRole('button', { name: 'Withdraw' }).click()
  const withdraw = page.getByRole('dialog', { name: 'Withdraw PO-0123456789ABCDEF?' })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Supplier can’t meet the date')
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(withdraw.getByText('Please confirm this PO was not sent to the supplier.')).toBeVisible()
  await withdraw.getByRole('checkbox').check()
  await withdraw.getByRole('button', { name: 'Withdraw PO' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'PO-0123456789ABCDEF withdrawn.' })).toBeVisible()
  expect(lastPost(requests, body => body.action === 'withdraw_pos').body).toEqual({
    action: 'withdraw_pos', expectedReviewDigest: 'w'.repeat(64),
    withdrawal: { poIds: ['507f1f77bcf86cd7994394a1'], reason: 'Supplier can’t meet the date', noExternalSubmission: true },
  })
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('people who are not the Owner never see costs or purchase orders', async ({ page }) => {
  const { requests } = await mockProcurementApi(page, { owner: false })
  await savePlan(page)
  await expect(page.locator('.po-card')).toHaveCount(2)
  await expect(page.getByRole('heading', { name: /Costs & purchase orders/ })).toHaveCount(0)
  expect(requests.some(item => item.query?.get('includeCosts'))).toBe(false)
})
