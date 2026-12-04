import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// Quote tab: product prices → decoration → combine → customer quote, against a mocked API.
const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const productId = '507f1f77bcf86cd799439051'
const lineId = '507f1f77bcf86cd799439071'
const redSel = '507f1f77bcf86cd799439081'
const blueSel = '507f1f77bcf86cd799439082'
const tableVersion = '507f1f77bcf86cd7994390a1'
const matrixId = '507f1f77bcf86cd7994390b1'
const matrixVersion = '507f1f77bcf86cd7994390b2'
const locationId = '507f1f77bcf86cd7994390c1'
const addressId = '507f1f77bcf86cd7994390d1'
const contactId = '507f1f77bcf86cd7994390e1'
const reference = 'PRJ-7K9M2X4A'
const base = `/api/v1/organizations/${orgId}`
const projectUrl = `${base}/projects/${reference}`
const allGrants = ['projects.view', 'projects.add', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view']
const sourceDigest = 'a'.repeat(64)
const project = { _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' }

const selection = (id, label, demandEach) => ({ id, variantId: id.replace(/8(\d)$/, '9$1'), demandEach, display: { partCode: null, tuple: [{ valueLabel: label }], units: { baseUnit: 'item' } } })
const line = {
  _id: lineId, revision: 2, productId, state: 'active', blockers: [], quantityEach: 150,
  catalog: { productId, productName: 'Crew tee', supplierName: 'Shirt Co', sourceDigest },
  selections: [selection(redSel, 'Red', 100), selection(blueSel, 'Blue', 50)],
}
const pricedItem = {
  lineId, lineRevision: 2, status: 'resolved', blockers: [], productId, catalog: line.catalog, selections: line.selections, pricingVersionId: tableVersion,
  estimate: { goodsSale: '300.00', components: [
    { lineId: redSel, saleRate: '2.00', sale: '200.00' }, { lineId: blueSel, saleRate: '2.00', sale: '100.00' },
  ] },
}
const decorationOption = {
  matrixId, name: 'Screen print', expectedMatrixRevision: 4, versionId: matrixVersion, expectedVersionRevision: 2,
  decorator: { id: '507f1f77bcf86cd7994390b3', name: 'Print partner', revision: 1 }, method: { id: '507f1f77bcf86cd7994390b4', label: 'Front print', revision: 6 },
  rules: [
    { id: 'print', type: 'color', chargeUnit: 'decorated_item', quantityBasis: 'good', supported: true },
    { id: 'setup', type: 'setup', chargeUnit: 'setup_occurrence', occurrence: 'per_location', supported: true },
  ],
}
const runId = '1'.repeat(64)
const setupId = '2'.repeat(64)

async function mockQuoteApi(page, { grants = allGrants } = {}) {
  const requests = []
  const state = {
    goods: { pricingRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' },
    decoration: { decorationRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' },
    draft: { draftRevision: 0, latestRevisionId: null, revision: null },
    quote: null,
    issued: null,
  }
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
    if (path.endsWith('/permissions')) return reply({ owner: true, grants: grants.map(key => ({ key, scope: /\.(add|create)$/.test(key) ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [], clientRepSuggestion: null })
    if (path === `${base}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', status: 'active', __v: 7 })
    if (path === `${base}/clients/${clientId}/addresses`) return reply({ items: [{
      id: addressId, revision: 2, label: 'HQ', usage: 'both', active: true,
      address: { line1: '1 Main St', city: 'Austin', postalCode: '78701', country: 'US' }, readiness: { complete: true },
    }], next: null })
    if (path === `${base}/clients/${clientId}/contacts`) return reply({ items: [{ _id: contactId, name: 'Morgan Lee', __v: 1, active: true }], next: null })
    if (path === projectUrl) return reply(project)
    if (path === `${projectUrl}/lines`) return reply({ projectId: project._id, setRevision: 4, items: [line], next: null })

    // Step 1
    if (path === `${base}/products/${productId}/pricing/tables`) return reply({ source: { current: { versionId: tableVersion, intervalRevision: 1 } } })
    if (path === `${base}/products/${productId}/pricing/schedules`) return reply({ items: [], next: null })
    if (path === `${projectUrl}/lines/goods-preview`) return reply({ items: [pricedItem], reviewDigest: 'd'.repeat(64), pricingRevision: 0 })
    if (path === `${projectUrl}/goods-pricing-revisions` && method === 'POST') {
      state.goods = { pricingRevision: 1, latestRevisionId: '507f1f77bcf86cd7994391a1', draftComparison: 'same', revision: { _id: '507f1f77bcf86cd7994391a1', items: [pricedItem] } }
      return reply({ revisionId: state.goods.latestRevisionId, pricingRevision: 1 }, 201)
    }
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply(state.goods)

    // Step 2
    if (path === `${projectUrl}/decoration-options`) return reply({ items: [decorationOption], next: null })
    if (path === `${base}/master-data/decoration_location`) return reply({ items: [{ id: locationId, label: 'Front', revision: 0, status: 'active' }], next: null })
    if (path === `${projectUrl}/lines/decoration-preview`) {
      const placementId = body.placements[0].placementId
      return reply({
        decorationSale: '200.00', reviewDigest: 'e'.repeat(64),
        placements: [{ placementId, currentSource: { productName: 'Crew tee' }, location: { label: 'Front' } }],
        components: [
          { id: runId, type: 'run', parameter: 2, parameterUnit: 'color', quantity: 150, saleRate: '1.00', sale: '150.00', placementIds: [placementId], blockers: [] },
          { id: setupId, type: 'setup', quantity: 1, saleRate: '50.00', sale: '50.00', placementIds: [placementId], blockers: [] },
        ],
      })
    }
    if (path === `${projectUrl}/decoration-pricing-revisions` && method === 'POST') {
      const saved = body.placements
      state.decoration = { decorationRevision: 1, latestRevisionId: '507f1f77bcf86cd7994391b1', draftComparison: 'same', revision: {
        _id: '507f1f77bcf86cd7994391b1', placements: saved, decorationSale: '200.00',
        evidence: [{ placementId: saved[0].placementId, product: { name: 'Crew tee' }, location: { label: 'Front' } }],
        components: [
          { id: runId, type: 'run', parameter: 2, parameterUnit: 'color', quantity: 150, saleRate: '1.00', sale: '150.00', placementIds: [saved[0].placementId], blockers: [] },
          { id: setupId, type: 'setup', quantity: 1, saleRate: '50.00', sale: '50.00', placementIds: [saved[0].placementId], blockers: [] },
        ],
      } }
      return reply({ revisionId: state.decoration.latestRevisionId, decorationRevision: 1 }, 201)
    }
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply(state.decoration)

    // Step 3
    if (path === `${projectUrl}/quote-draft-preview`) {
      if (body.reviewForSave) return reply({ reviewDigest: 'f'.repeat(64), expectedDraftRevision: body.expectedDraftRevision })
      const chosen = Object.fromEntries(body.treatments.map(item => [item.componentId, item.treatment]))
      const charges = [{ id: runId, type: 'run', parameter: 2, parameterUnit: 'color', recordedSale: '150.00' }, { id: setupId, type: 'setup', recordedSale: '50.00' }]
      const separate = charges.filter(charge => chosen[charge.id] === 'charge_separately').reduce((sum, charge) => sum + Number(charge.recordedSale), 0)
      const included = charges.filter(charge => chosen[charge.id] === 'included_in_goods').reduce((sum, charge) => sum + Number(charge.recordedSale), 0)
      const complete = charges.every(charge => chosen[charge.id])
      return reply({
        goodsSale: '300.00', separatelyChargedDecorationSale: separate.toFixed(2), includedDecorationReferenceSale: included.toFixed(2),
        selectedChargesSubtotal: complete ? (300 + separate).toFixed(2) : null, coverage: { uncoveredActiveLineIds: [] },
        decoration: charges.map(charge => ({ ...charge, contributors: [{ lineId }], treatment: chosen[charge.id] || null })),
      })
    }
    if (path === `${projectUrl}/quote-draft-revisions` && method === 'POST') {
      state.draft = { draftRevision: 1, latestRevisionId: '507f1f77bcf86cd7994391c1', revision: {
        _id: '507f1f77bcf86cd7994391c1', treatments: body.treatments,
        goodsEvidence: { _id: state.goods.latestRevisionId }, decorationEvidence: { _id: state.decoration.latestRevisionId },
      } }
      return reply({ revisionId: state.draft.latestRevisionId, draftRevision: 1 }, 201)
    }
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply(state.draft)

    // Step 4
    if (path === `${projectUrl}/quote` && method === 'GET') return reply({
      selectionContext: { issuer: { expectedIssuerApplicationRevision: 3, expectedCompanySetupRevision: 5 } }, quote: state.quote, issued: state.issued,
    })
    if (path === `${projectUrl}/quote/preparation`) {
      const revision = (state.quote?.quoteRevision ?? 0) + 1
      state.quote = { ...state.quote, quoteId: 'q1', quoteNumber: state.quote?.quoteNumber ?? null, quoteRevision: revision, preparation: body.preparation, status: state.quote?.status || 'unissued', blockers: [] }
      return reply({ quoteId: 'q1', quoteRevision: revision, quoteNumber: state.quote.quoteNumber })
    }
    if (path === `${projectUrl}/quote/issue-review`) return reply({ document: quoteDocument(), reviewDigest: '9'.repeat(64), quoteRevision: body.expectedQuoteRevision })
    if (path === `${projectUrl}/quote/issued-revisions` && method === 'POST') {
      state.quote = { ...state.quote, quoteNumber: 'QTE-ABCD1234', quoteRevision: state.quote.quoteRevision + 1, status: 'active' }
      state.issued = { issuedRevisionId: '507f1f77bcf86cd7994391d1', documentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d2',
        disposition: 'active', effectiveValidity: quoteDocument().validity, document: { ...quoteDocument(), quoteNumber: 'QTE-ABCD1234', issuedRevision: 1 } }
      return reply({ quoteNumber: 'QTE-ABCD1234', quoteRevision: state.quote.quoteRevision, issuedRevisionId: state.issued.issuedRevisionId }, 201)
    }
    if (path === `${projectUrl}/quote/issued-revisions`) return reply({ items: [], next: null })
    if (path === `${projectUrl}/quote/pdf-artifacts`) return reply({
      artifactId: '507f1f77bcf86cd7994391e1', readiness: 'ready', filename: 'QTE-ABCD1234-R1.pdf',
      downloadPath: `${projectUrl}/quote/pdf-artifacts/507f1f77bcf86cd7994391e1/download`,
    })
    if (path.endsWith('/download')) return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 test' })
    if (path === `${projectUrl}/quote/withdraw`) {
      state.quote = { ...state.quote, quoteRevision: state.quote.quoteRevision + 1, status: 'withdrawn' }
      return reply({ quoteRevision: state.quote.quoteRevision })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: `Not mocked: ${method} ${path}` } } })
  })
  return { requests, state }
}

function quoteDocument() {
  return {
    customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin', postalCode: '78701', country: 'US' } },
    goods: [{ line: 1, description: 'Crew tee', amount: '300.00', selections: [
      { selection: 1, attributes: [{ name: 'Color', value: 'Red' }], quantityEach: 100, unitRate: '2.00', amount: '200.00' },
      { selection: 2, attributes: [{ name: 'Color', value: 'Blue' }], quantityEach: 50, unitRate: '2.00', amount: '100.00' },
    ] }],
    decoration: [
      { component: 1, description: 'run decoration', treatment: 'included_in_goods', additionalAmount: '0.00' },
      { component: 2, description: 'setup decoration', treatment: 'charge_separately', additionalAmount: '50.00' },
    ],
    selectedGoodsDecorationSubtotal: '350.00', tax: { kind: 'supplied_amount', amount: '28.00' },
    freight: { kind: 'explicitly_excluded', explanation: 'Freight billed separately' },
    knownQuotedCharges: '378.00', quotedChargesTotal: null, terms: '50% deposit.',
    validity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
  }
}

function trackConsoleErrors(page) {
  const errors = []
  // Google Fonts are blocked on purpose in these tests.
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

async function openQuote(page) {
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('tab', { name: 'Quote', exact: true }).click()
}

const last = (requests, method, path) => requests.filter(item => item.method === method && item.path === path).at(-1)

test('the full quote journey sends the exact contract bodies and downloads the PDF', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockQuoteApi(page)
  await openQuote(page)

  // Step 1: price tables are picked automatically and calculated straight away.
  await expect(page.getByRole('heading', { name: 'Product prices' })).toBeVisible()
  await page.getByRole('button', { name: 'Price products' }).click()
  await expect(page.getByText('$300.00').first()).toBeVisible()
  const goodsReview = last(requests, 'POST', `${projectUrl}/lines/goods-preview`).body
  expect(goodsReview).toMatchObject({
    reviewForSave: true, expectedProjectRevision: 3, expectedPricingRevision: 0, expectedSetRevision: 4,
    lines: [{ lineId, expectedLineRevision: 2, pricing: { kind: 'price-tables', versionId: tableVersion } }],
  })
  expect(goodsReview.asOf).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
  await page.getByRole('button', { name: 'Save prices' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product prices saved.' })).toBeVisible()
  // Save sends the reviewed body again, without reviewForSave.
  const goodsSaveExpected = { ...goodsReview }
  delete goodsSaveExpected.reviewForSave
  expect(last(requests, 'POST', `${projectUrl}/goods-pricing-revisions`).body).toEqual({ ...goodsSaveExpected, expectedReviewDigest: 'd'.repeat(64) })

  // Step 2: the next unfinished step opens on its own.
  await expect(page.getByRole('heading', { name: 'Decoration', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add decoration' }).first().click()
  await page.getByRole('button', { name: 'Add decoration' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add decoration' })
  await dialog.getByRole('spinbutton', { name: 'Number of colors' }).fill('2')
  await dialog.getByRole('button', { name: 'Setup charge', exact: true }).click()
  await page.getByRole('option', { name: 'setup', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add decoration', exact: true }).click()
  await expect(page.getByText('Crew tee · Front')).toBeVisible()
  await page.getByRole('button', { name: 'Calculate', exact: true }).click()
  await expect(page.getByText('$200.00').first()).toBeVisible()
  const placement = last(requests, 'POST', `${projectUrl}/lines/decoration-preview`).body.placements[0]
  expect(placement).toMatchObject({
    lineId, expectedLineRevision: 2, expectedSourceDigest: sourceDigest, selectionIds: [redSel, blueSel],
    matrixId, expectedMatrixRevision: 4, versionId: matrixVersion, expectedVersionRevision: 2, expectedDecoratorRevision: 1, expectedMethodRevision: 6,
    locationId, expectedLocationRevision: 0, designRevision: 1, runRuleId: 'print', parameter: 2, setup: { ruleId: 'setup' },
  })
  expect(placement.setup.occurrenceId).toMatch(/^[0-9a-f-]{36}$/)
  await page.getByRole('button', { name: 'Save decoration' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Decoration prices saved.' })).toBeVisible()

  // Step 3: choose how each charge is shown; the subtotal follows.
  await expect(page.getByRole('heading', { name: 'Combine' })).toBeVisible()
  await expect(page.getByText('Choose an option for every charge')).toBeVisible()
  await page.getByRole('group', { name: /Decoration run/ }).getByRole('button', { name: 'Included' }).click()
  await page.getByRole('group', { name: 'How to charge Setup' }).getByRole('button', { name: 'Charge separately' }).click()
  await expect(page.locator('.quote-total strong')).toHaveText('$350.00')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Quote draft saved.' })).toBeVisible()
  expect(last(requests, 'POST', `${projectUrl}/quote-draft-revisions`).body).toMatchObject({
    expectedDraftRevision: 0, expectedReviewDigest: 'f'.repeat(64),
    treatments: expect.arrayContaining([{ componentId: runId, treatment: 'included_in_goods' }, { componentId: setupId, treatment: 'charge_separately' }]),
  })

  // Step 4: fill the form, review the document and issue.
  await expect(page.getByRole('heading', { name: 'Customer quote' })).toBeVisible()
  await page.getByRole('button', { name: 'Billing address', exact: true }).click()
  await page.getByRole('option', { name: /HQ, 1 Main St/ }).click()
  await page.getByRole('button', { name: 'Tax choice', exact: true }).click()
  await page.getByRole('option', { name: 'Add an amount' }).click()
  await page.getByRole('textbox', { name: 'Tax amount (USD)' }).fill('28')
  await page.getByRole('button', { name: 'Freight choice', exact: true }).click()
  await page.getByRole('option', { name: 'Not included in this quote' }).click()
  await page.getByRole('textbox', { name: /Freight note/ }).fill('Freight billed separately')
  await page.getByLabel('Valid until', { exact: true }).fill('2030-01-15')
  await page.getByRole('textbox', { name: 'Customer terms' }).fill('50% deposit.')
  await page.getByRole('checkbox', { name: /I confirm all production charges/ }).check()
  await page.getByRole('button', { name: 'Review & issue' }).click()

  const preparation = last(requests, 'PUT', `${projectUrl}/quote/preparation`).body
  expect(preparation.expectedQuoteRevision).toBe(0)
  expect(preparation.preparation).toMatchObject({
    combinedDraftRevisionId: '507f1f77bcf86cd7994391c1', expectedDraftRevision: 1, expectedProjectRevision: 3, expectedSetRevision: 4,
    clientId, expectedClientVersion: 7, billingAddress: { id: addressId, revision: 2 },
    expectedIssuerApplicationRevision: 3, expectedCompanySetupRevision: 5,
    tax: { kind: 'supplied_amount', amount: '28.00' }, freight: { kind: 'explicitly_excluded', explanation: 'Freight billed separately' },
    customerTerms: '50% deposit.', productionChargesComplete: true,
  })
  expect(preparation.preparation.validity.validUntil).toMatch(/^2030-01-1[56]T/)

  const review = page.getByRole('dialog', { name: 'Review quote' })
  await expect(review.getByText('Total of quoted charges (some charges not included)')).toBeVisible()
  await expect(review.getByText('$378.00')).toBeVisible()
  await review.getByRole('button', { name: 'Issue quote' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Quote QTE-ABCD1234 issued.' })).toBeVisible()
  expect(last(requests, 'POST', `${projectUrl}/quote/issued-revisions`).body).toEqual({ expectedQuoteRevision: 1, expectedReviewDigest: '9'.repeat(64) })
  await expect(page.getByRole('heading', { name: 'QTE-ABCD1234' })).toBeVisible()

  // PDF download
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('QTE-ABCD1234-R1.pdf')
  expect(last(requests, 'POST', `${projectUrl}/quote/pdf-artifacts`).body).toEqual({
    issuedRevisionId: '507f1f77bcf86cd7994391d1', expectedDocumentHash: '8'.repeat(64), validityOperationId: '507f1f77bcf86cd7994391d2', selection: 'current',
  })

  // Withdraw needs a reason.
  await page.getByRole('button', { name: 'Withdraw' }).click()
  const withdraw = page.getByRole('dialog', { name: 'Withdraw quote?' })
  await withdraw.getByRole('textbox', { name: 'Reason' }).fill('Client cancelled the event')
  await withdraw.getByRole('button', { name: 'Withdraw quote' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Quote withdrawn.' })).toBeVisible()
  expect(last(requests, 'POST', `${projectUrl}/quote/withdraw`).body).toEqual({
    expectedQuoteRevision: 2, issuedRevisionId: '507f1f77bcf86cd7994391d1', reason: 'Client cancelled the event',
  })
  expect(errors).toEqual([])
})

test('missing read access explains which permissions are needed', async ({ page }) => {
  await mockQuoteApi(page, { grants: ['projects.view', 'projects.edit', 'clients.view', 'products.view'] })
  await openQuote(page)
  await expect(page.getByRole('heading', { name: 'Quote access is limited' })).toBeVisible()
  await expect(page.getByText('Master data')).toBeVisible()
})

test('later steps explain what to finish first', async ({ page }) => {
  await mockQuoteApi(page)
  await openQuote(page)
  await page.getByRole('button', { name: /Combine/ }).click()
  await expect(page.getByText('Save the product prices (step 1) and decoration (step 2) first.')).toBeVisible()
  await page.getByRole('button', { name: 'Go to step 2' }).click()
  await expect(page.getByRole('heading', { name: 'Decoration', exact: true })).toBeVisible()
})

for (const width of [375, 1440]) {
  test(`Quote tab fits ${width}px without horizontal scrolling`, async ({ page }) => {
    const errors = trackConsoleErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await mockQuoteApi(page)
    await openQuote(page)
    await page.getByRole('button', { name: 'Price products' }).click()
    await expect(page.getByText('$300.00').first()).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    expect(errors).toEqual([])
  })
}
