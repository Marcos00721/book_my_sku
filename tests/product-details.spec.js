import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// The Details tab of a product: what is missing, the key facts and the texts.
const org = '507f1f77bcf86cd799439011'
const productId = '507f1f77bcf86cd799439033'
const root = `/api/v1/organizations/${org}`
const productUrl = `${root}/products/${productId}`
const allGrants = ['products.view', 'products.add', 'products.edit', 'products.delete', 'master_data.view', 'suppliers.view']

const draft = (changes = {}) => ({
  id: productId, name: 'Travel mug', productCode: 'PRD-000002', status: 'draft', revision: 1,
  supplierId: '507f1f77bcf86cd799439022', supplier: { id: '507f1f77bcf86cd799439022', name: 'Acme Supply', eligible: true, status: 'active' },
  supplierItemCode: null, category: null, categoryId: null, description: '<p>Steel mug with a lid.</p>', privateNotes: '<p>Ask for the new price list.</p>',
  configuration: { mode: 'unresolved', dimensions: [] }, selectableVariantCount: 0, catalogSelectable: false,
  readiness: { status: 'draft', activationBlockers: ['IDENTIFICATION_REQUIRED', 'CONFIGURATION_REQUIRED', 'SELECTABLE_VARIANT_REQUIRED'], restoreBlockers: [], warnings: [] },
  ...changes,
})

async function openProduct(page, product = draft(), grants = allGrants, { prices, activity, categories } = {}) {
  const state = { product }
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = data => route.fulfill({ json: { data } })
    if (path === '/api/v1/organizations') return reply({ items: [{ id: org, name: 'Promo Co', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: grants === allGrants, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path === productUrl && request.method() === 'PATCH') {
      state.product = { ...state.product, ...request.postDataJSON(), revision: state.product.revision + 1 }
      return reply(state.product)
    }
    if (path === productUrl) return reply(state.product)
    if (prices && path === `${productUrl}/pricing/tables`) return reply(prices)
    if (activity && path === `${productUrl}/activity`) return reply({ items: activity, next: null })
    if (categories && path === `${root}/products/category-options`) return reply({ items: categories, next: null })
    return reply({ items: [], next: null })
  })
  await page.goto(`/app/products/${productId}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.name)
  return state
}

const needs = page => page.getByRole('region', { name: 'Catalog activation needs' })

test('a draft shows what is missing once, with a button to fix each thing', async ({ page }) => {
  await openProduct(page)
  await expect(needs(page).getByRole('listitem')).toHaveCount(3)
  for (const label of ['Identification', 'Configuration', 'Selectable variant']) await expect(needs(page).getByText(label, { exact: true })).toBeVisible()
  // No other yellow messages on the page.
  await expect(page.locator('.notice')).toHaveCount(0)

  await needs(page).getByRole('button', { name: 'Set up variants' }).click()
  await expect(page.getByRole('tab', { name: 'Variants' })).toHaveAttribute('aria-selected', 'true')
  await expect(needs(page)).toHaveCount(0)
  await page.getByRole('tab', { name: 'Details' }).click()

  // Adding the item code removes that step, and a short message confirms the save.
  await needs(page).getByRole('button', { name: 'Add item code' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Supplier item code' }).fill('MUG-01')
  await page.route(`**${productUrl}`, route => route.fulfill({ json: { data: draft({
    revision: 2, supplierItemCode: 'MUG-01', readiness: { activationBlockers: ['CONFIGURATION_REQUIRED', 'SELECTABLE_VARIANT_REQUIRED'], restoreBlockers: [] },
  }) } }))
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product updated successfully.' })).toBeVisible()
  await expect(needs(page).getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText('MUG-01', { exact: true })).toBeVisible()
  // The message goes away on its own.
  await expect(page.getByText('Product updated successfully.')).toHaveCount(0)
})

test('a ready product shows its facts and texts and no messages', async ({ page }) => {
  await openProduct(page, draft({
    status: 'active', catalogSelectable: true, supplierItemCode: 'MUG-01', category: { id: 'c1', label: 'Drinkware', status: 'active' }, privateNotes: null,
    configuration: { mode: 'variants', dimensions: [
      { id: 'color', label: 'Color', values: [{ id: 'red', label: 'Red' }, { id: 'navy', label: 'Navy' }] },
      { id: 'size', label: 'Size', values: [{ id: 's', label: '350 ml' }] },
    ] },
    readiness: { activationBlockers: [], restoreBlockers: [] },
  }))
  const panel = page.getByRole('tabpanel')
  for (const text of ['Acme Supply', 'MUG-01', 'Drinkware', 'Red, Navy', '350 ml']) await expect(panel.getByText(text, { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Description' })).toContainText('Steel mug with a lid.')
  await expect(page.getByRole('region', { name: 'Private notes' })).toContainText('No private notes yet.')
  await expect(panel.locator('.product-needs, .notice')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Open product images' }).click()
  await expect(page.getByRole('tab', { name: 'Images' })).toHaveAttribute('aria-selected', 'true')
})

test('an archived product says what restoring needs', async ({ page }) => {
  await openProduct(page, draft({
    status: 'archived', readiness: { activationBlockers: ['PRODUCT_ARCHIVED', 'SUPPLIER_NOT_SELECTABLE'], restoreBlockers: [{ code: 'SUPPLIER_NOT_SELECTABLE', field: 'supplierId' }] },
  }))
  const restore = page.getByRole('region', { name: 'Restoring this product needs' })
  await expect(restore.getByText('The supplier must be active and supply products.')).toBeVisible()
  await expect(restore.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore product' })).toBeDisabled()
})

test('people who can only look see the steps without buttons', async ({ page }) => {
  await openProduct(page, draft(), ['products.view'])
  await expect(needs(page).getByRole('listitem')).toHaveCount(3)
  await expect(needs(page).getByRole('button')).toHaveCount(0)
})

const priceTables = current => ({
  productRevision: 1, source: { draft: null, current: null }, draft: null, eligibleVariantIds: ['v1'], blocker: null, current,
})

test('the price comes first: the lowest price for one piece', async ({ page }) => {
  await openProduct(page, draft(), allGrants, { prices: priceTables([
    { id: 't1', name: 'Standard', variantIds: ['v1'], breaks: [{ from: 1, price: '6.00' }, { from: 100, price: '4.50' }] },
  ]) })
  const facts = page.getByRole('tabpanel').locator('.product-facts > div')
  await expect(facts.first()).toHaveText('PriceFrom $4.50 each')
})

test('a product without a price offers to add one', async ({ page }) => {
  await openProduct(page, draft(), allGrants, { prices: priceTables(null) })
  const facts = page.getByRole('tabpanel').locator('.product-facts > div')
  await expect(facts.first()).toContainText('Not set')
  await facts.first().getByRole('button', { name: 'Add prices' }).click()
  await expect(page.getByRole('tab', { name: 'Pricing' })).toHaveAttribute('aria-selected', 'true')
})

test('history opens from the header and from the Details tab', async ({ page }) => {
  await openProduct(page)
  await expect(page.getByRole('tab', { name: 'Activity' })).toHaveCount(0)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'History' })
  await expect(history.getByRole('heading', { name: 'No recorded activity' })).toBeVisible()
  await history.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'View history' }).click()
  await expect(history).toBeVisible()
})

test('history reads as plain words, with names instead of ids and no raw data', async ({ page }) => {
  const supplierId = '507f1f77bcf86cd799439022'
  const oldCategory = '507f1f77bcf86cd799439044'
  const newCategory = '507f1f77bcf86cd799439055'
  const actor = { id: '507f1f77bcf86cd799439066', displayName: 'Priya Shah', label: 'Priya Shah · 507f1f77bcf86cd799439066', membershipStatus: 'current' }
  const event = (id, action, changes) => ({
    id, productId, actor, operationId: '507f1f77bcf86cd7994390aa', correlationId: 'req-1', action, sourceId: null,
    beforeRevision: 1, afterRevision: 2, changes, createdAt: '2026-12-10T10:00:00.000Z',
  })
  const variant = {
    id: '507f1f77bcf86cd799439077', partCode: 'TM-RED', status: 'selectable', createdAt: '2026-12-10T10:00:00.000Z',
    selections: [{ dimensionId: 'color', valueId: 'red', dimensionLabel: 'Color', valueLabel: 'Red' }],
    units: { salesUnit: 'item', procurementUnit: 'case', salesUnitsPerProcurementUnit: 12 },
  }
  await openProduct(page, draft({ categoryId: newCategory, category: { id: newCategory, label: 'Drinkware' } }), allGrants, {
    categories: [{ id: oldCategory, label: 'Kitchen' }, { id: newCategory, label: 'Drinkware' }],
    activity: [
      event('507f1f77bcf86cd799439088', 'update', [
        { field: 'categoryId', before: oldCategory, after: newCategory },
        { field: 'status', before: 'draft', after: 'active' },
        { field: 'configuration', before: { mode: 'unresolved', dimensions: [], customIdentification: null },
          after: { mode: 'variants', dimensions: [{ id: 'color', label: 'Color', values: [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }] }], customIdentification: null } },
        { field: 'variant', before: null, after: variant },
      ]),
      event('507f1f77bcf86cd799439099', 'create', [{ field: 'supplierId', before: null, after: supplierId }]),
    ],
  })
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'History' })
  await expect(history.getByRole('heading', { name: 'Edited' })).toBeVisible()
  await expect(history.getByRole('heading', { name: 'Created' })).toBeVisible()
  await expect(history.getByText('Priya Shah', { exact: true }).first()).toBeVisible()
  for (const summary of await history.getByText('View changes').all()) await summary.click()

  const row = name => history.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
  await expect(row('Category')).toContainText('Kitchen')
  await expect(row('Category')).toContainText('Drinkware')
  await expect(row('Status')).toContainText('Draft')
  await expect(row('Status')).toContainText('Active')
  await expect(row('Colors and sizes')).toContainText('Not set up yet')
  await expect(row('Colors and sizes')).toContainText('Color: Red, Blue')
  await expect(row('Variant')).toContainText('Red · Part code TM-RED · Case of 12')
  await expect(row('Supplier')).toContainText('Acme Supply')

  const text = await history.innerText()
  expect(text).not.toMatch(/[a-f\d]{24}/i)
  expect(text).not.toMatch(/[{}"]|Revision|Event:|operation/i)
  await page.screenshot({ path: test.info().outputPath('product-history.png'), fullPage: true })
})

test('the SAGE tab shows only for products imported from SAGE', async ({ page }) => {
  const grants = [...allGrants, 'sage.view']
  const sageEvent = { id: '507f1f77bcf86cd7994390bb', action: 'sage_import', changes: [], createdAt: '2026-12-01T00:00:00.000Z' }
  const editEvent = { id: '507f1f77bcf86cd7994390cc', action: 'update', changes: [], createdAt: '2026-12-02T00:00:00.000Z' }

  await openProduct(page, draft(), grants, { activity: [editEvent] })
  await expect(page.getByRole('tab', { name: 'Pricing' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'SAGE' })).toHaveCount(0)
  // An old link straight to the SAGE tab opens the details instead.
  await page.goto(`/app/products/${productId}?tab=sage`)
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'SAGE' })).toHaveCount(0)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await openProduct(page, draft(), grants, { activity: [editEvent, sageEvent] })
  await expect(page.getByRole('tab', { name: 'SAGE' })).toBeVisible()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'History' }).getByRole('heading', { name: 'Imported from SAGE' })).toBeVisible()
})

test('an active product says sent quotes stay as they are', async ({ page }) => {
  await openProduct(page, draft({ status: 'active', catalogSelectable: true, readiness: { activationBlockers: [], restoreBlockers: [] } }))
  await expect(page.getByText('Changes here don’t alter quotes, orders or invoices already sent.')).toBeVisible()
})

test('a draft with steps left says it turns active once they are saved', async ({ page }) => {
  // A copy of the same grants, so the mock answers "not the owner".
  await openProduct(page, draft(), [...allGrants])
  await expect(needs(page).getByText('The product turns active by itself once these are saved.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Activate product' })).toHaveCount(0)
})

test('a finished draft tells people who are not the owner what comes next', async ({ page }) => {
  await openProduct(page, draft({ supplierItemCode: 'MUG-01', readiness: { activationBlockers: [], restoreBlockers: [] } }), [...allGrants])
  const ready = page.getByRole('region', { name: 'Ready to activate' })
  await expect(ready).toContainText('Ask the workspace owner to activate it')
})

for (const mode of ['light', 'dark']) {
  for (const width of [375, 834, 1440]) {
    test(`Details tab fits ${width}px in ${mode} mode`, async ({ page }, testInfo) => {
      await page.addInitScript(theme => localStorage.setItem('theme', theme), mode)
      await page.setViewportSize({ width, height: 900 })
      await openProduct(page)
      await expect(needs(page)).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({ path: testInfo.outputPath(`product-details-${width}-${mode}.png`), fullPage: true })
    })
  }
}
