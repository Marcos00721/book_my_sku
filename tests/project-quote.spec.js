import { expect, test } from '@playwright/test'
import { addressId, allGrants, clientId, lastRequest, lineFor, mockProject, projectUrl, reference, tee, trackConsoleErrors } from './helpers/projectWorkspace'

// From the products to the final quote, and what is locked afterwards.
const steps = page => page.getByRole('navigation', { name: 'Project progress' })
const notice = (page, text) => page.getByRole('status').filter({ hasText: text })

// A project with 150 tees and a logo on them: $675.00 + $200.00.
async function openReadyProject(page, options) {
  const product = tee()
  const mock = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 100, 'Red / M': 50 })], ...options })
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('button', { name: 'Add a logo to Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await dialog.getByRole('radio', { name: 'Front' }).check()
  await dialog.getByRole('button', { name: 'Add logo', exact: true }).click()
  await expect(notice(page, 'Logo added.')).toBeVisible()
  return mock
}

async function finalizeQuote(page) {
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await page.getByRole('checkbox', { name: /I confirm all production charges/ }).check()
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await page.getByRole('dialog', { name: 'Preview your quote' }).getByRole('button', { name: 'Finalize quote' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is final.')).toBeVisible()
}

test('the quote sends the exact contract bodies and downloads the PDF', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests, state } = await openReadyProject(page)
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await expect(steps(page).getByRole('button', { name: /Step 1: Products \(done\)/ })).toBeVisible()

  // The only complete billing address is already chosen; fill the rest, preview and finalize.
  await expect(page.getByRole('button', { name: 'Billing address', exact: true })).toContainText('HQ, 1 Main St')
  await page.getByRole('button', { name: 'Tax choice', exact: true }).click()
  await page.getByRole('option', { name: 'Add an amount' }).click()
  await page.getByRole('textbox', { name: 'Tax amount (USD)' }).fill('28')
  await page.getByRole('button', { name: 'Freight choice', exact: true }).click()
  await page.getByRole('option', { name: 'Not included in this quote' }).click()
  await page.getByRole('textbox', { name: /Freight note/ }).fill('Freight billed separately')
  await page.getByLabel('Valid until', { exact: true }).fill('2030-01-15')
  await page.getByRole('textbox', { name: /Payment and delivery terms/ }).fill('50% deposit.')
  const summary = page.getByRole('complementary', { name: 'Quote summary' })
  await expect(summary.getByText('$875.00')).toBeVisible()
  await expect(summary.getByText('$903.00')).toBeVisible()

  // Previewing without the confirmation shows the problem next to it, and saves nothing.
  const savesBefore = requests.filter(item => item.method === 'PUT').length
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(page.getByText('Please confirm before you preview the quote.')).toBeVisible()
  expect(requests.filter(item => item.method === 'PUT')).toHaveLength(savesBefore)
  await page.getByRole('checkbox', { name: /I confirm all production charges/ }).check()
  await page.getByRole('button', { name: 'Preview quote' }).click()

  const review = page.getByRole('dialog', { name: 'Preview your quote' })
  await expect(review).toBeVisible()
  const preparation = lastRequest(requests, 'PUT', `${projectUrl}/quote/preparation`).body
  expect(preparation.expectedQuoteRevision).toBe(0)
  expect(preparation.preparation).toMatchObject({
    combinedDraftRevisionId: state.draft.latestRevisionId, expectedDraftRevision: 1, expectedProjectRevision: 3, expectedSetRevision: 4,
    clientId, expectedClientVersion: 7, billingAddress: { id: addressId, revision: 2 },
    expectedIssuerApplicationRevision: 3, expectedCompanySetupRevision: 5,
    tax: { kind: 'supplied_amount', amount: '28.00' }, freight: { kind: 'explicitly_excluded', explanation: 'Freight billed separately' },
    customerTerms: '50% deposit.', productionChargesComplete: true,
  })
  expect(preparation.preparation.validity.validUntil).toMatch(/^2030-01-1[56]T/)

  await review.getByRole('button', { name: 'Finalize quote' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is final.')).toBeVisible()
  expect(lastRequest(requests, 'POST', `${projectUrl}/quote/issued-revisions`).body).toEqual({ expectedQuoteRevision: 1, expectedReviewDigest: '9'.repeat(64) })
  await expect(page.getByRole('heading', { name: 'QTE-ABCD1234' })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('region', { name: 'Shared quote' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Download PDF' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('QTE-ABCD1234-R1.pdf')
  expect(lastRequest(requests, 'POST', `${projectUrl}/quote/pdf-artifacts`).body).toEqual({
    issuedRevisionId: '507f1f77bcf86cd7994391d1', expectedDocumentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d2', selection: 'current',
  })

  // Withdraw needs a reason.
  await page.getByRole('region', { name: 'Shared quote' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Withdraw quote' }).click()
  const withdraw = page.getByRole('dialog', { name: 'Withdraw quote?' })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Client cancelled the event')
  await withdraw.getByRole('button', { name: 'Withdraw quote' }).click()
  await expect(notice(page, 'Quote withdrawn.')).toBeVisible()
  expect(lastRequest(requests, 'POST', `${projectUrl}/quote/withdraw`).body).toEqual({
    expectedQuoteRevision: 2, issuedRevisionId: '507f1f77bcf86cd7994391d1', reason: 'Client cancelled the event',
  })
  expect(errors).toEqual([])
})

// Opens the quote form with everything filled in that a preview needs.
async function openQuoteForm(page) {
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await page.getByRole('checkbox', { name: /I confirm all production charges/ }).check()
}
const savedQuotes = requests => requests.filter(item => item.method === 'PUT' && item.path === `${projectUrl}/quote/preparation`).map(item => item.body)
const checkedQuotes = requests => requests.filter(item => item.method === 'POST' && item.path === `${projectUrl}/quote/issue-review`).map(item => item.body)

test('a quote can be previewed again after going back to edit', async ({ page }) => {
  const { requests } = await openReadyProject(page)
  await openQuoteForm(page)
  const review = page.getByRole('dialog', { name: 'Preview your quote' })
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await review.getByRole('button', { name: 'Back to edit' }).click()

  // What was typed is still there, and the second preview builds on the first save.
  await expect(page.getByRole('checkbox', { name: /I confirm all production charges/ })).toBeChecked()
  await page.getByRole('textbox', { name: /Payment and delivery terms/ }).fill('Pay in 30 days.')
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(review).toBeVisible()
  expect(savedQuotes(requests).map(body => body.expectedQuoteRevision)).toEqual([0, 1])
  expect(checkedQuotes(requests)).toEqual([{ expectedQuoteRevision: 1 }, { expectedQuoteRevision: 2 }])
  await review.getByRole('button', { name: 'Finalize quote' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is final.')).toBeVisible()
})

test('company details that changed before the preview are picked up by the next preview', async ({ page }) => {
  const { requests, state } = await openReadyProject(page)
  await openQuoteForm(page)
  state.issuer = { ...state.issuer, expectedCompanySetupRevision: 6 }
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(page.getByText(/Your company details changed. Click “Preview quote” again/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Preview your quote' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(page.getByRole('dialog', { name: 'Preview your quote' })).toBeVisible()
  expect(savedQuotes(requests).map(body => body.preparation.expectedCompanySetupRevision)).toEqual([5, 6])
  expect(checkedQuotes(requests)).toEqual([{ expectedQuoteRevision: 1 }, { expectedQuoteRevision: 2 }])
})

test('company details that changed during the preview stop the quote from being finalized', async ({ page }) => {
  const { requests, state } = await openReadyProject(page)
  await openQuoteForm(page)
  const review = page.getByRole('dialog', { name: 'Preview your quote' })
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(review).toBeVisible()
  state.issuer = { ...state.issuer, expectedIssuerApplicationRevision: 4 }
  await review.getByRole('button', { name: 'Finalize quote' }).click()
  await expect(review.getByText(/this preview is out of date/)).toBeVisible()
  expect(state.issued).toBeNull()

  const refreshed = page.waitForResponse(response => response.url().endsWith(`${projectUrl}/quote`))
  await review.getByRole('button', { name: 'Back to edit' }).click()
  await refreshed
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(review).toBeVisible()
  await expect(review.getByText(/this preview is out of date/)).toHaveCount(0)
  expect(savedQuotes(requests).at(-1).preparation.expectedIssuerApplicationRevision).toBe(4)
  await review.getByRole('button', { name: 'Finalize quote' }).click()
  await expect(notice(page, 'Quote QTE-ABCD1234 is final.')).toBeVisible()
})

test('without a finished company setup the quote can be saved but not previewed', async ({ page }) => {
  const { requests, state } = await openReadyProject(page)
  state.issuer = { availability: 'unavailable' }
  await page.reload()
  await openQuoteForm(page)
  await expect(page.getByText(/Your company setup isn’t finished/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Preview quote' })).toBeDisabled()
  await page.getByRole('button', { name: 'Save as draft' }).click()
  await expect(notice(page, 'Quote saved as a draft.')).toBeVisible()
  // No made-up versions.
  const { preparation } = savedQuotes(requests).at(-1)
  expect(preparation).not.toHaveProperty('expectedIssuerApplicationRevision')
  expect(preparation).not.toHaveProperty('expectedCompanySetupRevision')
})

test('leaving the products with an unsaved quantity asks first', async ({ page }) => {
  await openReadyProject(page)
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await steps(page).getByRole('button', { name: /Step 1: Products/ }).click()
  await page.getByLabel('Quantity for Red / S').fill('33')
  await steps(page).getByRole('button', { name: /Step 2: Quote/ }).click()
  const confirm = page.getByRole('dialog', { name: 'Leave without saving?' })
  await confirm.getByRole('button', { name: 'Stay here' }).click()
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('33')
})

test('products are locked by a final quote until the user chooses to change it', async ({ page }) => {
  await openReadyProject(page)
  await finalizeQuote(page)
  await steps(page).getByRole('button', { name: /Step 1: Products/ }).click()
  await expect(page.getByText('QTE-ABCD1234').first()).toBeVisible()
  await expect(page.getByRole('textbox', { name: /Quantity for/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add products' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Change this quote' }).click()
  await page.getByLabel('Quantity for Red / S').fill('200')
  await page.getByRole('button', { name: 'See the quote' }).click()
  // The client still has the old one, so the app asks for a new version.
  await expect(steps(page).getByRole('button', { name: /Step 2: Quote \(needs update\)/ })).toBeVisible()
  await expect(page.getByText(/You changed the products after quote QTE-ABCD1234/).first()).toBeVisible()
})

test('missing read access explains which permissions are needed', async ({ page }) => {
  const product = tee()
  await mockProject(page, {
    products: [product], lines: [lineFor(product, { 'Red / S': 10 })], owner: false, grants: ['projects.view', 'projects.edit', 'clients.view', 'products.view'],
  })
  await page.goto(`/app/projects/${reference}`)
  await expect(page.getByText(/ask your workspace owner for view access to: Master data/)).toBeVisible()
  // Quantities can still be entered.
  await expect(page.getByLabel('Quantity for Red / S')).toBeEnabled()
  await steps(page).getByRole('button', { name: /Step 2: Quote/ }).click()
  await expect(page.getByRole('heading', { name: 'You need more access for this step' })).toBeVisible()
})

test('later steps can’t be clicked until the one before is done, and old links still work', async ({ page }) => {
  const product = tee()
  await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })], grants: [...allGrants, 'suppliers.view'] })
  await page.goto(`/app/projects/${reference}?step=charging`)
  await expect(page.getByRole('heading', { name: 'What does your client need?' })).toBeVisible()
  for (const name of [/Step 2: Quote/, /Step 3: Purchase orders/, /Step 4: Invoice/]) {
    await expect(steps(page).getByRole('button', { name })).toBeDisabled()
  }
  // A link to a step that has to wait opens the step to finish first.
  await page.goto(`/app/projects/${reference}?step=invoice`)
  await expect(page.getByRole('heading', { name: 'What does your client need?' })).toBeVisible()
  await expect(page).toHaveURL(/step=products/)
})

for (const width of [375, 1440]) {
  test(`the quote step fits ${width}px without horizontal scrolling`, async ({ page }) => {
    const errors = trackConsoleErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await openReadyProject(page)
    await page.getByRole('button', { name: 'See the quote' }).click()
    await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    expect(errors).toEqual([])
  })
}

test('a new quote starts with the client’s payment terms and tax exemption', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await openReadyProject(page, { client: { paymentTerms: { label: 'Net 45', days: 45 }, taxExempt: true } })
  await openQuoteForm(page)

  // Filled in from the client: the terms keep their days, and tax is exempt.
  const terms = page.getByRole('textbox', { name: /Payment and delivery terms/ })
  await expect(terms).toHaveValue('Net 45')
  await expect(page.getByText(/The client’s payment terms\. Invoices are due 45 days after the invoice date/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tax choice', exact: true })).toContainText('Tax exempt')
  await expect(page.getByText('This client is tax exempt.')).toBeVisible()
  const summary = page.getByRole('complementary', { name: 'Quote summary' })
  await expect(summary.getByText('Tax exempt', { exact: true })).toBeVisible()
  // Freight can't be exempt.
  await page.getByRole('button', { name: 'Freight choice', exact: true }).click()
  await expect(page.getByRole('option', { name: 'Tax exempt' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Preview quote' }).click()
  const review = page.getByRole('dialog', { name: 'Preview your quote' })
  await expect(review).toBeVisible()
  expect(savedQuotes(requests).at(-1).preparation).toMatchObject({
    tax: { kind: 'exempt', explanation: 'Tax exempt' },
    customerTerms: 'Net 45',
    paymentTerms: { label: 'Net 45', days: 45 },
  })
  await expect(review.getByText('Tax exempt', { exact: true })).toBeVisible()

  // Typed terms have no days, so they are sent as text only.
  await review.getByRole('button', { name: 'Back to edit' }).click()
  await terms.fill('50% deposit, balance net 30')
  await expect(page.getByText(/Changed from the client’s terms/)).toBeVisible()
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(review).toBeVisible()
  const typed = savedQuotes(requests).at(-1).preparation
  expect(typed.customerTerms).toBe('50% deposit, balance net 30')
  expect(typed).not.toHaveProperty('paymentTerms')

  // Clearing the terms sends an empty text, so the client's terms don't come back.
  await review.getByRole('button', { name: 'Back to edit' }).click()
  await terms.fill('')
  await page.getByRole('button', { name: 'Preview quote' }).click()
  await expect(review).toBeVisible()
  expect(savedQuotes(requests).at(-1).preparation.customerTerms).toBe('')
  expect(errors).toEqual([])
})
