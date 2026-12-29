import { expect, test } from '@playwright/test'
import {
  allGrants, base, cap, colorRule, lastRequest, lineFor, locationIds, matrixId, mockProject, mug, projectUrl, reference, sageHoodie, screenPrint, stitchMatrix, supplierId, tee, trackConsoleErrors,
} from './helpers/projectWorkspace'

// The Products screen: the first screen of a project.
const ownerGrants = [...allGrants, 'products.add', 'products.edit', 'sage.view', 'sage.add']
const openProject = page => page.goto(`/app/projects/${reference}`)
const summary = page => page.getByRole('complementary', { name: 'Your quote so far' })
const card = (page, name) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
const notice = (page, text) => page.getByRole('status').filter({ hasText: text })
const selectionOf = (line, product, name) => line.selections.find(row => row.variantId
  === product.variants.find(item => item.selections.map(entry => entry.valueLabel).join(' / ') === name).id)

async function addLogo(page, product, { position = 'Front', colors } = {}) {
  await page.getByRole('button', { name: `Add a logo to ${product}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await dialog.getByRole('radio', { name: position }).check()
  if (colors) await dialog.getByRole('textbox', { name: 'How many colors in the logo?' }).fill(colors)
  await expect(dialog.getByText('Logo total')).toBeVisible()
  await dialog.getByRole('button', { name: 'Add logo', exact: true }).click()
  await expect(notice(page, 'Logo added.')).toBeVisible()
}

test('a whole quote starts on one screen: products, quantities, a logo, the total', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const products = [tee(), mug(), cap()]
  const { requests, state } = await mockProject(page, { products, bulkLines: true })
  await openProject(page)
  await expect(page.getByRole('heading', { name: 'What does your client need?' })).toBeVisible()

  // Pick two products in one go.
  await page.getByRole('button', { name: 'Add products' }).click()
  const picker = page.getByRole('dialog', { name: 'Add products' })
  await picker.getByRole('button', { name: /Crew tee/ }).click()
  await picker.getByRole('button', { name: /Coffee mug/ }).click()
  await expect(picker.getByText('2 selected')).toBeVisible()
  await picker.getByRole('button', { name: 'Add 2 products' }).click()
  await expect(notice(page, '2 products added. Now enter how many of each.')).toBeVisible()
  // Both go in one request: all of them are added, or none.
  const added = requests.filter(item => item.method === 'PATCH' && item.path === `${projectUrl}/lines`)
  expect(added.map(item => item.body)).toEqual([{
    expectedSetRevision: 0,
    lines: [
      { action: 'add', productId: products[0].id, expectedProductRevision: 7, expectedSupplierRevision: 2, selections: [] },
      { action: 'add', productId: products[1].id, expectedProductRevision: 7, expectedSupplierRevision: 2, selections: [] },
    ],
  }])
  expect(added[0].key).toMatch(/^[0-9a-f-]{36}$/)

  // Type quantities: every size and color has its own price break, and the total follows.
  await page.getByLabel('Quantity for Red / S').fill('100')
  await page.getByLabel('Quantity for Red / M').fill('50')
  await expect(card(page, 'Crew tee').getByText('$675.00')).toBeVisible() // 100 × 4.25 + 50 × 5.00
  await expect(summary(page).getByText('Enter how many Coffee mug you need.')).toBeVisible()
  await page.getByLabel('Quantity for Coffee mug').fill('144')
  await expect(card(page, 'Coffee mug').getByText('$385.20')).toBeVisible() // 144 × 2.675
  // Logos are optional: blank products can be quoted too.
  await expect(summary(page).getByText(/Enter how many/)).toHaveCount(0)

  // One position to choose; the method, the setup fee and the sizes are filled in.
  await addLogo(page, 'Crew tee', { colors: '2' })
  const placement = lastRequest(requests, 'POST', `${projectUrl}/decoration-pricing-revisions`).body.placements[0]
  const [line] = state.lines
  expect(placement).toMatchObject({
    lineId: line._id, expectedLineRevision: 2, selectionIds: line.selections.map(row => row.id), locationId: locationIds.front,
    matrixId: screenPrint.matrixId, versionId: screenPrint.versionId, expectedMatrixRevision: 4, expectedVersionRevision: 2,
    expectedDecoratorRevision: 1, expectedMethodRevision: 6, designRevision: 1, runRuleId: 'print', parameter: 2, setup: { ruleId: 'setup' },
  })
  await expect(card(page, 'Crew tee').getByText('2 colors · $350.00')).toBeVisible() // 150 × $2 + $50
  await expect(summary(page).getByText('$1,410.20')).toBeVisible()
  await expect(summary(page).getByText('Everything is filled in.')).toBeVisible()

  // One button saves the prices and opens the quote.
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await expect(page).toHaveURL(/step=quote/)
  const goods = lastRequest(requests, 'POST', `${projectUrl}/goods-pricing-revisions`).body
  expect(goods).toMatchObject({
    expectedProjectRevision: 3, expectedPricingRevision: 0, expectedSetRevision: 4, expectedReviewDigest: 'd'.repeat(64),
    lines: products.slice(0, 2).map(product => ({ pricing: { kind: 'price-tables', versionId: product.priceVersion } })),
  })
  // Logos get their own line on the quote unless the user says otherwise.
  const treatments = lastRequest(requests, 'POST', `${projectUrl}/quote-draft-revisions`).body.treatments
  expect(treatments.map(item => item.treatment)).toEqual(['charge_separately', 'charge_separately', 'charge_separately'])
  await expect(page.getByRole('complementary', { name: 'Quote summary' }).getByText('$1,410.20').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('a click on "See the quote" too early shows what is missing on the right product', async ({ page }) => {
  const [product, other] = [tee(), mug()]
  const { requests } = await mockProject(page, { products: [product, other], lines: [lineFor(product, { 'Red / S': 10 }), lineFor(other, {})] })
  await openProject(page)
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(card(page, 'Coffee mug').getByRole('alert')).toHaveText('Enter how many Coffee mug you need.')
  await expect(page.getByLabel('Quantity for Coffee mug')).toBeFocused()

  // A quantity below the first price break says so.
  await page.getByLabel('Quantity for Coffee mug').fill('5')
  await expect(card(page, 'Coffee mug').getByRole('status')).toHaveText('The price starts at 24 pieces.')
  await page.getByLabel('Quantity for Coffee mug').fill('24')
  await page.getByRole('button', { name: 'See the quote' }).click()
  // No logos: it asks once before quoting blank products, and going back sends nothing.
  const ask = page.getByRole('dialog', { name: 'Quote without logos?' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Add a logo', exact: true }).click()
  await expect(ask).toHaveCount(0)
  expect(requests.some(item => item.method !== 'GET')).toBe(false)

  // Saying yes quotes them blank: no logo prices, and the draft says "no logos".
  await page.getByRole('button', { name: 'See the quote' }).click()
  await ask.getByRole('button', { name: 'Quote without logos', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  const draft = lastRequest(requests, 'POST', `${projectUrl}/quote-draft-revisions`).body
  expect(draft.decoration).toEqual({ kind: 'none' })
  expect(draft.treatments).toEqual([])
  expect(requests.some(item => item.method === 'POST' && item.path === `${projectUrl}/decoration-pricing-revisions`)).toBe(false)
})

test('quantities save by themselves and send only what changed', async ({ page }) => {
  const product = tee()
  const line = lineFor(product, { 'Red / S': 100, 'Red / M': 50 }, { revision: 2 })
  const { requests, state } = await mockProject(page, { products: [product], lines: [line] })
  await openProject(page)
  const saving = summary(page).locator('.quote-so-far-saving')
  await expect(page.getByRole('button', { name: 'Save and finish later' })).toHaveCount(0)
  await page.getByLabel('Quantity for Red / S').fill('60')
  await page.getByLabel('Quantity for Red / M').fill('')
  // Nothing is saved while the cursor waits in an empty box.
  await page.waitForTimeout(1600)
  expect(requests.some(item => item.method === 'PATCH')).toBe(false)
  await page.getByLabel('Quantity for Red / M').blur()
  await expect(saving).toHaveText('Saved')
  // Less, or nothing, needs no check against the product list.
  expect(lastRequest(requests, 'PATCH', `${projectUrl}/lines/${line._id}`).body).toEqual({
    expectedSetRevision: 4, expectedLineRevision: 2,
    changes: { update: [{ selectionId: selectionOf(line, product, 'Red / S').id, demandEach: 60 }], remove: [selectionOf(line, product, 'Red / M').id] },
  })
  // The boxes were never locked, and what was typed is still there.
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('60')
  await expect(page.getByLabel('Quantity for Red / S')).toBeEnabled()

  await page.getByLabel('Quantity for Red / S').fill('150')
  await page.getByLabel('Quantity for Navy / L').fill('25')
  await expect.poll(() => state.lines[0].selections.length).toBe(2)
  expect(lastRequest(requests, 'PATCH', `${projectUrl}/lines/${line._id}`).body).toEqual({
    expectedSetRevision: 5, expectedLineRevision: 3, expectedProductRevision: 7, expectedSupplierRevision: 2,
    changes: {
      add: [{ variantId: product.variants.at(-1).id, demandEach: 25 }],
      update: [{ selectionId: selectionOf(line, product, 'Red / S').id, demandEach: 150 }],
    },
  })
})

test('a save that fails says so, keeps what was typed and offers to try again', async ({ page }) => {
  const product = tee()
  const line = lineFor(product, { 'Red / S': 10 })
  let down = true
  const { requests } = await mockProject(page, {
    products: [product], lines: [line],
    extra: ({ path, method, refuse }) => down && method === 'PATCH' && path === `${projectUrl}/lines/${line._id}` && refuse('UNAVAILABLE', 'The server is busy.', 503).then(() => true),
  })
  await openProject(page)
  await page.getByLabel('Quantity for Red / S').fill('40')
  await expect(summary(page).getByText('Your last change isn’t saved.')).toBeVisible()
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('40')
  // It doesn't keep trying by itself.
  const tries = requests.filter(item => item.method === 'PATCH').length
  await page.waitForTimeout(1600)
  expect(requests.filter(item => item.method === 'PATCH').length).toBe(tries)
  down = false
  await summary(page).getByRole('button', { name: 'Save now' }).click()
  await expect(summary(page).locator('.quote-so-far-saving')).toHaveText('Saved')
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('40')
})

test('"See the quote" pressed during a save waits for it and then opens the quote', async ({ page }) => {
  const product = tee()
  const line = lineFor(product, { 'Red / S': 10 })
  const { requests } = await mockProject(page, {
    products: [product], lines: [line],
    extra: async ({ path, method }) => {
      if (method === 'PATCH' && path === `${projectUrl}/lines/${line._id}`) await new Promise(resolve => setTimeout(resolve, 900))
      return false
    },
  })
  await openProject(page)
  await page.getByLabel('Quantity for Red / S').fill('40')
  await expect(summary(page).locator('.quote-so-far-saving')).toHaveText('Saving…')
  await page.getByRole('button', { name: 'See the quote' }).click()
  await page.getByRole('dialog', { name: 'Quote without logos?' }).getByRole('button', { name: 'Quote without logos', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  // The quantity was saved once, and the prices were worked out for it.
  expect(requests.filter(item => item.method === 'PATCH' && item.path === `${projectUrl}/lines/${line._id}`)).toHaveLength(1)
  expect(lastRequest(requests, 'POST', `${projectUrl}/goods-pricing-revisions`)).toBeTruthy()
})

test('several products are added, and their quantities saved, in one request each', async ({ page }) => {
  const { requests, state } = await mockProject(page, { bulkLines: true })
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  const picker = page.getByRole('dialog', { name: 'Add products' })
  await picker.getByRole('button', { name: /Crew tee/ }).click()
  await picker.getByRole('button', { name: /Coffee mug/ }).click()
  await picker.getByRole('button', { name: 'Add 2 products' }).click()
  await expect(notice(page, '2 products added. Now enter how many of each.')).toBeVisible()
  const added = requests.filter(item => item.method === 'PATCH' && item.path === `${projectUrl}/lines`)
  expect(added).toHaveLength(1)
  expect(added[0].body.lines.map(row => row.action)).toEqual(['add', 'add'])
  expect(requests.some(item => item.method === 'POST' && item.path === `${projectUrl}/lines`)).toBe(false)

  await page.getByLabel('Quantity for Red / S').fill('24')
  await page.getByLabel('Quantity for Coffee mug').fill('12')
  await expect(summary(page).locator('.quote-so-far-saving')).toHaveText('Saved')
  const saved = requests.filter(item => item.method === 'PATCH' && item.path === `${projectUrl}/lines`)
  expect(saved).toHaveLength(2)
  expect(saved[1].body.expectedSetRevision).toBe(added[0].body.expectedSetRevision + 2)
  expect(saved[1].body.lines.map(row => [row.action, row.lineId])).toEqual(state.lines.map(line => ['edit', line._id]))
  expect(requests.some(item => item.method === 'PATCH' && item.path !== `${projectUrl}/lines`)).toBe(false)
})

test('when the server refuses one of several products, nothing is added and it says which', async ({ page }) => {
  const { state } = await mockProject(page, { bulkLines: true })
  state.fail.add = state.products.find(product => product.name === 'Coffee mug').id
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  const picker = page.getByRole('dialog', { name: 'Add products' })
  await picker.getByRole('button', { name: /Crew tee/ }).click()
  await picker.getByRole('button', { name: /Coffee mug/ }).click()
  await picker.getByRole('button', { name: 'Add 2 products' }).click()
  await expect(picker.getByRole('alert')).toHaveText('Nothing was added. Coffee mug: The supplier is not active. Untick it and add the others.')
  expect(state.lines).toHaveLength(0)
  await picker.getByRole('button', { name: /Coffee mug/ }).click()
  await picker.getByRole('button', { name: 'Add product', exact: true }).click()
  await expect(notice(page, 'Product added. Now enter how many.')).toBeVisible()
})

test('the same quantity can be put in every box', async ({ page }) => {
  const product = tee()
  await mockProject(page, { products: [product], lines: [lineFor(product, {})] })
  await openProject(page)
  await page.getByLabel('Same quantity in every box for Crew tee').fill('12')
  await page.getByLabel('Same quantity in every box for Crew tee').press('Enter')
  for (const name of ['Red / S', 'Red / L', 'Navy / M']) await expect(page.getByLabel(`Quantity for ${name}`)).toHaveValue('12')
  await expect(card(page, 'Crew tee').getByText('72 pieces × $5.00')).toBeVisible()
})

test('a product changed in the product list is brought up to date before the quote', async ({ page }) => {
  const product = { ...tee(), revision: 9 }
  const line = lineFor({ ...product, revision: 7 }, { 'Red / S': 10 })
  const { requests } = await mockProject(page, { products: [product], lines: [line] })
  await openProject(page)
  await addLogo(page, 'Crew tee')
  expect(lastRequest(requests, 'POST', `${projectUrl}/lines/${line._id}/refresh`).body).toMatchObject({
    expectedSetRevision: 4, expectedLineRevision: 1, expectedSourceDigest: 'b'.repeat(64), expectedProductRevision: 9, expectedSupplierRevision: 2,
  })
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
})

test('a logo on every size also covers a size added later', async ({ page }) => {
  const product = tee()
  const { requests, state } = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })] })
  await openProject(page)
  await addLogo(page, 'Crew tee')
  await page.getByLabel('Quantity for Navy / L').fill('20')
  await expect(summary(page).getByText('Updates in a moment')).toBeVisible()
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  expect(lastRequest(requests, 'POST', `${projectUrl}/decoration-pricing-revisions`).body.placements[0].selectionIds).toEqual(state.lines[0].selections.map(row => row.id))

  // Back on the products, nothing has to be saved again.
  await page.getByRole('button', { name: 'Back to products' }).click()
  await expect(summary(page).getByText('$230.00')).toBeVisible() // 30 × $5 + 30 × $1 + $50
  const writes = requests.filter(item => item.method !== 'GET').length
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  expect(requests.filter(item => item.method !== 'GET')).toHaveLength(writes)
})

test('logos can be changed, and the last one stays', async ({ page }) => {
  const product = tee()
  const { requests } = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10, 'Red / M': 10 })] })
  await openProject(page)
  await addLogo(page, 'Crew tee')
  await page.getByRole('button', { name: 'Remove logo Front from Crew tee' }).click()
  await expect(card(page, 'Crew tee').getByRole('alert')).toContainText('This is the only logo in the project')

  await page.getByRole('button', { name: 'Change logo Front on Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change logo' })
  await dialog.getByRole('button', { name: 'Choose only some' }).click()
  await dialog.getByRole('checkbox', { name: /Red \/ M/ }).uncheck()
  await dialog.getByRole('checkbox', { name: 'Add the one-time setup fee' }).uncheck()
  await expect(dialog.getByText('10 pieces × $1.00')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save logo' }).click()
  await expect(notice(page, 'Logo updated.')).toBeVisible()
  await expect(card(page, 'Crew tee').getByText('Only on: Red / S')).toBeVisible()
  expect(lastRequest(requests, 'POST', `${projectUrl}/decoration-pricing-revisions`).body.placements[0]).not.toHaveProperty('setup')
})

test('a method with a price projects can’t use is fixed without leaving the logo window', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const product = tee()
  const { requests } = await mockProject(page, {
    products: [product], lines: [lineFor(product, { 'Red / S': 10 })], options: [], grants: [...ownerGrants, 'suppliers.view'],
    matrices: [stitchMatrix([colorRule('attempted'), { id: 'setup', type: 'setup', occurrence: 'per_location', chargeUnit: 'setup_occurrence', cost: '20', sale: '50' }])],
  })
  await openProject(page)
  await page.getByRole('button', { name: 'Add a logo to Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await dialog.getByRole('radio', { name: 'Front' }).check()
  await expect(dialog.getByRole('radio', { name: /Stitch/ })).toBeChecked()
  await expect(dialog.getByText('Needs a price')).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText('The price of “Stitch” can’t be used in projects yet.')
  await expect(dialog.getByRole('button', { name: 'Add logo', exact: true })).toBeDisabled()

  await dialog.getByRole('button', { name: 'Fix the price' }).click()
  const editor = page.getByRole('dialog', { name: 'Price of Stitch' })
  await expect(editor.getByText('Check the prices, then save.')).toBeVisible()
  await expect(editor.locator('.matrix-chips').getByText('Good pieces only')).toBeVisible()
  await editor.getByRole('button', { name: 'Save and use' }).click()
  await expect(editor).toHaveCount(0)

  // The prices are ready: the cost shows and the setup fee is filled in.
  await expect(dialog.getByText('Logo total')).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByRole('checkbox', { name: 'Add the one-time setup fee' })).toBeChecked()
  expect(lastRequest(requests, 'PATCH', `${base}/decoration-matrices/${matrixId}`).body.content.rules[0].quantityBasis).toBe('good')
  expect(lastRequest(requests, 'POST', `${base}/decoration-matrices/${matrixId}/publish`).body).toEqual({ expectedRevision: 4 })
  expect(requests.some(item => item.method === 'POST' && item.path === `${projectUrl}/decoration-pricing-revisions`)).toBe(false)
  await dialog.getByRole('button', { name: 'Add logo', exact: true }).click()
  await expect(notice(page, 'Logo added.')).toBeVisible()
  expect(errors).toEqual([])
})

test('a logo price that is missing for this many colors can be added on the spot', async ({ page }) => {
  const product = tee()
  const oneColor = colorRule('good')
  oneColor.cells[0].parameter = { min: 1, maxExclusive: 2 }
  await mockProject(page, {
    products: [product], lines: [lineFor(product, { 'Red / S': 10 })], options: [], grants: [...ownerGrants, 'suppliers.view'], matrices: [stitchMatrix([oneColor])],
  })
  await openProject(page)
  await page.getByRole('button', { name: 'Add a logo to Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await dialog.getByRole('radio', { name: 'Front' }).check()
  await dialog.getByRole('textbox', { name: 'How many colors in the logo?' }).fill('3')
  await expect(dialog.getByRole('alert')).toContainText('There is no price yet for 10 pieces with 3 colors.')
  await dialog.getByRole('button', { name: 'Add the price' }).click()
  const editor = page.getByRole('dialog', { name: 'Price of Stitch' })
  await expect(editor.getByText('Add a client price for 10 pieces with 3 colors, then save.')).toBeVisible()
  // One more column in the price table: 2 colors and up.
  await editor.getByRole('button', { name: 'Add colors' }).click()
  await expect(editor.getByRole('textbox', { name: 'Colors 2: from' })).toHaveValue('2')
  await editor.getByRole('textbox', { name: 'Colors 2: to' }).fill('')
  await editor.getByRole('button', { name: 'Save and use' }).click()
  await expect(editor.getByRole('alert')).toHaveText('Print price, 1+ pieces with 2+ colors: enter the client price.')
  await editor.getByRole('textbox', { name: '1+ pieces with 2+ colors: client price' }).fill('2.50')
  await editor.getByRole('button', { name: 'Save and use' }).click()
  await expect(editor).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: 'How many colors in the logo?' })).toHaveValue('3')
  await expect(dialog.getByText('Logo total')).toBeVisible()
})

test('a new method is ready to use as soon as it is saved, and a new position doesn’t add the logo', async ({ page }) => {
  const product = tee()
  const { requests, state } = await mockProject(page, {
    products: [product], lines: [lineFor(product, { 'Red / S': 10 })], options: [], grants: [...ownerGrants, 'suppliers.view'],
  })
  await openProject(page)
  await page.getByRole('button', { name: 'Add a logo to Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await expect(dialog.getByText('Click “New method” to add your first one.')).toBeVisible()
  await dialog.getByRole('button', { name: 'New method' }).click()
  const editor = page.getByRole('dialog', { name: 'New logo method' })
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Printing')
  await editor.getByRole('button', { name: 'Save and use' }).click()
  // Everything that is missing is shown at once, each next to its field.
  await expect(editor.getByRole('alert')).toHaveText(['Choose the decorator.', 'Choose the decoration method.', 'Add at least one charge.'])
  for (const [field, option] of [['Decorator', 'Shirt Co'], ['Decoration method', 'Printing']]) {
    await editor.getByRole('button', { name: field, exact: true }).click()
    await page.getByRole('option', { name: option }).click()
  }
  await editor.getByRole('button', { name: 'Add price by number of colors' }).click()
  await expect(editor.locator('.matrix-chips').getByText('Good pieces only')).toBeVisible()
  await editor.getByRole('textbox', { name: '1+ pieces with 1 color: client price' }).fill('1.00')

  // Publishing fails once: trying again doesn't make a second method.
  state.fail.publish = true
  await editor.getByRole('button', { name: 'Save and use' }).click()
  await expect(editor.getByRole('alert')).toHaveText('The decorator is not active.')
  state.fail.publish = false
  await editor.getByRole('button', { name: 'Save and use' }).click()
  await expect(editor).toHaveCount(0)
  expect(requests.filter(item => item.method === 'POST' && item.path === `${base}/decoration-matrices`)).toHaveLength(1)
  await expect(dialog.getByRole('radio', { name: /Printing/ })).toBeChecked()

  await dialog.getByRole('radio', { name: 'Front' }).check()
  await expect(dialog.getByText('Logo total')).toBeVisible()
  await dialog.getByRole('button', { name: 'New position' }).click()
  const place = page.getByRole('dialog', { name: /position/i })
  await place.getByRole('textbox').first().fill('Left sleeve')
  await place.locator('button[type="submit"]').click()
  await expect(place).toHaveCount(0)
  await expect(dialog.getByRole('radio', { name: 'Left sleeve' })).toBeChecked()
  expect(requests.some(item => item.path === `${projectUrl}/decoration-pricing-revisions` && item.method === 'POST')).toBe(false)
})

test('logo prices are worked out again when their price list changed', async ({ page }) => {
  const product = tee()
  const { requests, state } = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })] })
  await openProject(page)
  await addLogo(page, 'Crew tee')
  state.options = state.options.map(option => ({ ...option, expectedMatrixRevision: option.expectedMatrixRevision + 1 }))
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await expect(notice(page, 'The logo prices changed, so we worked them out again. Check the total.')).toBeVisible()
  expect(requests.filter(item => item.method === 'POST' && item.path === `${projectUrl}/decoration-pricing-revisions`)).toHaveLength(2)
})

test('members see who can fix a logo price', async ({ page }) => {
  const product = tee()
  await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })], options: [], owner: false, matrices: [stitchMatrix([colorRule('attempted')])] })
  await openProject(page)
  await page.getByRole('button', { name: 'Add a logo to Crew tee' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a logo' })
  await expect(dialog.getByRole('alert')).toContainText('Ask your workspace owner to fix it.')
  await expect(dialog.getByRole('button', { name: 'Fix the price' })).toHaveCount(0)
})

test('how logos show on the quote can be changed', async ({ page }) => {
  const product = tee()
  const { requests } = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })] })
  await openProject(page)
  await addLogo(page, 'Crew tee')
  await page.getByRole('button', { name: 'See the quote' }).click()
  await expect(page.getByRole('heading', { name: 'Make the quote' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to products' }).click()
  await page.getByRole('button', { name: /Shown separately/ }).click()
  const dialog = page.getByRole('dialog', { name: 'How should logos show on the quote?' })
  await dialog.getByRole('radio', { name: /Include in product price/ }).check()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(lastRequest(requests, 'POST', `${projectUrl}/quote-draft-revisions`).body.treatments.every(item => item.treatment === 'included_in_goods')).toBe(true)
  await expect(summary(page).getByRole('button', { name: /Included in product price/ })).toBeVisible()
})

test('moving and removing products', async ({ page }) => {
  const products = [tee(), mug()]
  const [first, second] = [lineFor(products[0], { 'Red / S': 10 }), lineFor(products[1], { 'Standard option': 30 })]
  const { requests } = await mockProject(page, { products, lines: [first, second] })
  // Tall enough to show both cards: the mouse can only drag over what is on screen.
  await page.setViewportSize({ width: 1280, height: 1400 })
  await openProject(page)
  // Products are put in order by dragging; there are no up and down buttons.
  await expect(page.getByRole('button', { name: /^Move Crew tee (up|down)$/ })).toHaveCount(0)
  const names = page.locator('.product-card h3')
  const handle = name => page.getByRole('button', { name: new RegExp(`^Move ${name}\\. Drag it`) })
  const teeBox = await handle('Crew tee').boundingBox()
  const mugCard = await card(page, 'Coffee mug').boundingBox()
  await page.mouse.move(teeBox.x + teeBox.width / 2, teeBox.y + teeBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(teeBox.x + 40, teeBox.y + 40, { steps: 4 })
  // Not yet past the middle of the next card: nothing moves.
  await page.mouse.move(teeBox.x + 40, mugCard.y + mugCard.height * 0.25, { steps: 6 })
  await expect(names).toHaveText(['Crew tee', 'Coffee mug'])
  await page.mouse.move(teeBox.x + 40, mugCard.y + mugCard.height * 0.8, { steps: 6 })
  // The list shows the new order before the drop, and the dragged card marks where it lands.
  await expect(names).toHaveText(['Coffee mug', 'Crew tee'])
  await expect(card(page, 'Crew tee')).toHaveClass(/is-dragging/)
  expect(requests.some(item => item.path === `${projectUrl}/lines/order`)).toBe(false)
  await page.mouse.up()
  await expect.poll(() => lastRequest(requests, 'PUT', `${projectUrl}/lines/order`)?.body).toEqual({ expectedSetRevision: 4, lineIds: [second._id, first._id] })
  await expect(names).toHaveText(['Coffee mug', 'Crew tee'])
  await expect(card(page, 'Crew tee')).not.toHaveClass(/is-dragging/)

  // The keyboard way: the arrow keys on the handle, which keeps the keyboard.
  await handle('Crew tee').focus()
  await page.keyboard.press('ArrowUp')
  await expect(names).toHaveText(['Crew tee', 'Coffee mug'])
  await expect.poll(() => lastRequest(requests, 'PUT', `${projectUrl}/lines/order`)?.body.lineIds).toEqual([first._id, second._id])
  await expect(page.getByText('Crew tee moved to place 1 of 2.')).toBeAttached()
  await expect(handle('Crew tee')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(names).toHaveText(['Coffee mug', 'Crew tee'])
  await expect.poll(() => requests.filter(item => item.path === `${projectUrl}/lines/order`).length).toBe(3)
  // Typing in a card or pressing its buttons never starts a drag.
  await page.getByLabel('Quantity for Red / S').fill('12')
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('12')

  await page.getByRole('button', { name: 'Remove Coffee mug' }).click()
  await page.getByRole('dialog', { name: 'Remove product?' }).getByRole('button', { name: 'Cancel' }).click()
  expect(requests.some(item => item.method === 'DELETE')).toBe(false)
  await page.getByRole('button', { name: 'Remove Coffee mug' }).click()
  await page.getByRole('dialog', { name: 'Remove product?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(notice(page, 'Product removed.')).toBeVisible()
  // Three moves were saved before this (one drag, two arrow keys), each a new revision of the list.
  expect(lastRequest(requests, 'DELETE', `${projectUrl}/lines/${second._id}`).body).toEqual({ expectedSetRevision: 7, expectedLineRevision: 1 })
  await expect(page.locator('.product-card h3')).toHaveText(['Crew tee'])
})

test('when one product can’t be added, the others still are and the reason is clear', async ({ page }) => {
  const products = [tee(), mug()]
  const { state } = await mockProject(page, { products })
  state.fail.add = products[1].id
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  const picker = page.getByRole('dialog', { name: 'Add products' })
  await picker.getByRole('button', { name: /Crew tee/ }).click()
  await picker.getByRole('button', { name: /Coffee mug/ }).click()
  await picker.getByRole('button', { name: 'Add 2 products' }).click()
  await expect(picker.getByRole('alert')).toHaveText('Coffee mug wasn’t added. The supplier is not active.')
  await picker.getByRole('button', { name: 'Done' }).click()
  await expect(card(page, 'Crew tee')).toBeVisible()
  await expect(card(page, 'Coffee mug')).toHaveCount(0)
})

test('a new product is made inside the project with one form', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests, state } = await mockProject(page, { products: [tee()], grants: ownerGrants })
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  await page.getByLabel('Search your products').fill('Canvas tote')
  await expect(page.getByText('No product called “Canvas tote”.')).toBeVisible()
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.getByRole('dialog', { name: 'New product' })
  await expect(form.getByLabel('Name')).toHaveValue('Canvas tote')

  // Everything that is missing is marked at once.
  await form.getByRole('button', { name: 'Add to project' }).click()
  await expect(form.getByText('Choose who you buy it from.')).toBeVisible()
  await expect(form.getByText('Enter an amount, e.g. 4.50.')).toHaveCount(2)
  await form.getByLabel('Who do you buy it from?').click()
  await page.getByRole('option', { name: 'Shirt Co' }).click()
  await form.getByLabel('Colors').fill('Natural, Black')
  await form.getByLabel('Sizes').fill('S, L')
  await expect(form.getByText('You can order 4 different ones.')).toBeVisible()
  await form.getByLabel('You pay').fill('2')
  await form.getByLabel('You charge').fill('4.50')
  await expect(form.getByText('You earn $2.50 a piece')).toBeVisible()
  await form.getByRole('button', { name: 'Add to project' }).click()

  const picker = page.getByRole('dialog', { name: 'Add products' })
  await expect(picker.getByText('Added: Canvas tote')).toBeVisible()
  const created = lastRequest(requests, 'POST', `${base}/products`).body
  expect(created).toMatchObject({ name: 'Canvas tote', supplierId, supplierItemCode: null })
  expect(created.catalog.configuration.dimensions.map(item => item.values.map(value => value.label))).toEqual([['Natural', 'Black'], ['S', 'L']])
  expect(created.catalog.specifications).toHaveLength(4)
  const product = state.products.at(-1)
  expect(lastRequest(requests, 'POST', `${base}/products/${product.id}/pricing/tables`).body.tables).toEqual([
    { name: 'Standard', applicability: { mode: 'all' }, breaks: [{ from: 1, cost: '2', intent: { driver: 'price', value: '4.50' } }] },
  ])
  expect(product.status).toBe('active')

  await picker.getByRole('button', { name: 'Done' }).click()
  await page.getByLabel('Quantity for Black / L').fill('10')
  await expect(card(page, 'Canvas tote').getByText('$45.00')).toBeVisible()
  expect(errors).toEqual([])
})

test('a new product that was only half saved continues where it stopped', async ({ page }) => {
  const { requests, state } = await mockProject(page, { products: [], grants: ownerGrants })
  state.fail.product = '/activate'
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  await page.getByRole('button', { name: 'New product' }).click()
  const form = page.getByRole('dialog', { name: 'New product' })
  await form.getByLabel('Name').fill('Pen')
  await form.getByLabel('Who do you buy it from?').click()
  await page.getByRole('option', { name: 'Shirt Co' }).click()
  await form.getByLabel('You pay').fill('0.30')
  await form.getByLabel('You charge').fill('0.75')
  await form.getByRole('button', { name: 'Add to project' }).click()
  await expect(form.getByText('“Pen” is already in your product list as a draft.')).toBeVisible()
  state.fail.product = null
  await form.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Added: Pen')).toBeVisible()
  expect(requests.filter(item => item.method === 'POST' && item.path === `${base}/products`)).toHaveLength(1)
  expect(requests.filter(item => item.method === 'POST' && item.path.endsWith('/pricing/tables'))).toHaveLength(1)
})

test('a SAGE product is added without leaving the project, and the server sets its supplier', async ({ page }) => {
  const { requests, state } = await mockProject(page, { products: [], grants: ownerGrants })
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  const openHoodie = async () => {
    await page.getByRole('button', { name: 'Search SAGE' }).click()
    const finder = page.getByRole('dialog', { name: 'Search SAGE' })
    await finder.getByLabel('What are you looking for?').fill('hoodie')
    await finder.getByRole('button', { name: 'Search', exact: true }).click()
    await finder.getByRole('button', { name: /SAGE hoodie/ }).click()
    return page.getByRole('dialog', { name: 'Add this product' })
  }
  const form = await openHoodie()
  await expect(form.getByLabel('Colors')).toHaveValue('Black, Grey')
  await expect(form.getByLabel('You charge').first()).toHaveValue('30.00')
  await expect(form.getByLabel('Who do you buy it from?')).toHaveCount(0)
  await form.getByRole('button', { name: 'Add to project' }).click()
  await expect(page.getByText('Added: SAGE hoodie')).toBeVisible()

  expect(lastRequest(requests, 'POST', `${base}/sage/search`).body).toEqual({ filters: { keywords: 'hoodie' }, limit: 25 })
  expect(lastRequest(requests, 'POST', `${base}/sage/import`).body).toEqual({ token: 'sage-token', providerProductId: sageHoodie.providerProductId, images: [0] })
  expect(lastRequest(requests, 'POST', `${base}/products/${state.products[0].id}/pricing/tables`).body.tables[0].breaks).toEqual([
    { from: 12, cost: '18.00', intent: { driver: 'price', value: '30.00' } }, { from: 48, cost: '16.50', intent: { driver: 'price', value: '27.50' } },
  ])
  expect(state.lines.map(line => line.catalog.productName)).toEqual([sageHoodie.profile.name])
})

test('members who are not the owner are told who can add a missing product', async ({ page }) => {
  await mockProject(page, { products: [tee()], owner: false, grants: ownerGrants })
  await openProject(page)
  await page.getByRole('button', { name: 'Add products' }).click()
  await expect(page.getByText('Ask your workspace owner to add it to your product list.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'New product' })).toHaveCount(0)
})

test('a missing price is added from the product card', async ({ page }) => {
  const product = { ...mug(), priced: false }
  const { state } = await mockProject(page, { products: [product], lines: [lineFor(product, { 'Standard option': 10 })], grants: ownerGrants })
  await openProject(page)
  await expect(summary(page).getByText('Add a selling price to Coffee mug.')).toBeVisible()
  await card(page, 'Coffee mug').getByRole('button', { name: 'Add a price' }).click()
  const dialog = page.getByRole('dialog', { name: 'Price of Coffee mug' })
  await dialog.getByLabel('Cost, table 1, break 1').fill('1')
  await dialog.getByLabel('Price, table 1, break 1').fill('3')
  await dialog.getByRole('button', { name: 'Save pricing' }).click()
  await expect(notice(page, 'Price saved.')).toBeVisible()
  await expect(card(page, 'Coffee mug').getByText('$30.00')).toBeVisible()
  expect(state.products[0].breaks).toEqual([[1, '3']])
})

test('typed quantities survive a look at the details, and the quote step waits for the products', async ({ page }) => {
  const product = tee()
  await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })] })
  await openProject(page)
  await page.getByLabel('Quantity for Red / S').fill('33')
  // Details, Activity and Email open in a panel over the step; the step stays as it was.
  const details = page.getByRole('button', { name: 'Details', exact: true })
  await details.click()
  const panel = page.getByRole('complementary', { name: 'Details panel' })
  await expect(panel.getByText('Delivery date')).toBeVisible()
  await expect(details).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('button', { name: 'Close panel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(details).toBeFocused()
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('33')
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await page.getByRole('complementary', { name: 'Activity panel' }).getByRole('button', { name: 'Close panel' }).click()
  await expect(page.locator('.project-side')).toBeHidden()
  await expect(page.getByLabel('Quantity for Red / S')).toHaveValue('33')
  // The quote can't be opened from the step bar until the products are finished.
  await expect(page.getByRole('navigation', { name: 'Project progress' }).getByRole('button', { name: /Step 2: Quote/ })).toBeDisabled()
})

test('people who can only look see the saved quantities and no buttons', async ({ page }) => {
  const product = tee()
  await mockProject(page, { products: [product], lines: [lineFor(product, { 'Red / S': 10 })], owner: false, grants: ['projects.view'] })
  await openProject(page)
  await expect(card(page, 'Crew tee').getByText('10 pieces')).toBeVisible()
  await expect(page.getByText('Prices are hidden')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /Quantity for/ })).toHaveCount(0)
  for (const name of ['Add products', 'See the quote', 'Remove Crew tee']) await expect(page.getByRole('button', { name })).toHaveCount(0)
})

for (const theme of ['light', 'dark']) {
  for (const width of [375, 768, 1440]) {
    test(`Products screen fits ${width}px in ${theme} mode`, async ({ page }) => {
      const errors = trackConsoleErrors(page)
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript(value => localStorage.setItem('theme', value), theme)
      const products = [tee(), mug()]
      await mockProject(page, {
        products, photos: true, lines: [lineFor(products[0], { 'Red / S': 1000, 'Navy / L': 250 }), lineFor(products[1], { 'Standard option': 144 })],
      })
      await openProject(page)
      await expect(card(page, 'Crew tee').getByText('$5,312.50')).toBeVisible()
      await addLogo(page, 'Crew tee')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
      expect(errors).toEqual([])
    })
  }
}

test('edit project sends only changed fields with the expected revision', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockProject(page, { project: { requestedInHandsDate: '2026-12-24' } })
  await openProject(page)
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit project', exact: true })
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Summit merchandise')
  await dialog.getByLabel('Delivery date', { exact: true }).fill('')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(notice(page, 'Project updated.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Summit merchandise', exact: true })).toBeVisible()
  const patch = requests.find(item => item.method === 'PATCH')
  expect(patch.body).toEqual({ expectedRevision: 3, name: 'Summit merchandise', requestedInHandsDate: null })
  expect(patch.key).toMatch(/^[0-9a-f-]{36}$/)
  expect(errors).toEqual([])
})

test('edit from the project list loads the full project first', async ({ page }) => {
  const { requests } = await mockProject(page)
  await page.goto('/app/projects')
  await page.getByRole('button', { name: 'Edit Conference merchandise', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit project', exact: true })
  await expect(dialog.getByRole('textbox', { name: 'Project name' })).toHaveValue('Conference merchandise')
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Renamed project')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(notice(page, 'Project updated.')).toBeVisible()
  expect(requests.find(item => item.method === 'PATCH').body).toEqual({ expectedRevision: 3, name: 'Renamed project' })
})
