import { Buffer } from 'node:buffer'
import { test, expect } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const productId = '507f1f77bcf86cd799439022'
const supplierId = '507f1f77bcf86cd799439033'
const variantId = '507f1f77bcf86cd799439044'
const operationId = '507f1f77bcf86cd799439055'
const scheduleId = '507f1f77bcf86cd799439066'
const assetId = '507f1f77bcf86cd799439077'
const base = `/organizations/${org}`
const sage = `${base}/sage`
const productPath = `${base}/products/${productId}`
const token = 'a'.repeat(43)
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1EAAAAASUVORK5CYII=', 'base64')
const grants = ['products.view', 'products.add', 'products.edit', 'sage.view', 'sage.add', 'sage.edit']
const dimensions = [{ id: 'color', label: 'Color', values: [{ id: 'navy', label: 'Navy' }, { id: 'red', label: 'Red' }] }]
const candidates = [{ id: 'a'.repeat(64), selections: [{ dimensionId: 'color', valueId: 'navy' }] }, { id: 'b'.repeat(64), selections: [{ dimensionId: 'color', valueId: 'red' }] }]
const units = { baseUnit: 'item', salesUnit: 'each', procurementUnit: 'pack', salesUnitsPerProcurementUnit: 10, procurementMinimum: 2, procurementMultiple: 1 }
const product = {
  id: productId, supplierId, name: 'SAGE Bottle', supplierItemCode: '001-B', productCode: 'BOTTLE-1',
  status: 'draft', revision: 0, categoryId: null, description: '<p>Imported bottle</p>',
  supplier: { id: supplierId, name: 'Bottle Supplier', status: 'active', eligible: true },
  configuration: { mode: 'unresolved', dimensions: [], customIdentification: null },
  selectableVariantCount: 0, readiness: { activationBlockers: ['CONFIGURATION_REQUIRED'] },
}
const commercial = { currency: 'USD', tiers: [
  { sourceIndex: 0, quantity: 100, piecesPerUnit: 10, returnedPrice: '3.500000', catalogPrice: '3.500000', netCost: '1.250000' },
  { sourceIndex: 1, quantity: 0, piecesPerUnit: 0, returnedPrice: '0', catalogPrice: null, netCost: null },
], options: [] }
const candidate = {
  provider: 'sage', providerProductId: '123', providerSupplierId: '456',
  profile: { name: 'SAGE Bottle', supplierItemCode: '001-B', description: '<p>Imported bottle</p>' },
  sourceColors: 'Navy, Red', sourceCategory: 'Drinkware',
  pictures: [
    { index: 0, caption: 'Front view', url: 'https://pictures.sage.test/123/0.jpg' },
    { index: 1, caption: 'Side view', url: 'https://pictures.sage.test/123/1.jpg' },
  ],
  specifications: { configuration: { mode: 'variants', dimensions, customIdentification: null }, candidates, blockers: [] },
  commercial, warnings: ['CONFIGURATION_UNRESOLVED'],
}
const preview = { token, expiresAt: '2099-01-01T00:00:00Z', candidate, purpose: 'import' }
const operation = { id: operationId, kind: 'import', state: 'partial', productId, images: [{ index: 0, state: 'pending', assetId: null }] }

async function setup(page, { owner = true, permissions = grants, writesAllowed = true, handler, organizations } = {}) {
  await mockSignedIn(page)
  const calls = []
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('https://pictures.sage.test/**', route => route.fulfill({ contentType: 'image/png', body: pixel }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const name = url.pathname.replace('/api/v1', '')
    const reply = (data, status = 200) => route.fulfill({ status, json: status >= 400 ? { error: data } : { data } })
    calls.push({ name, method: request.method(), body: request.postData() ? request.postDataJSON() : null, key: request.headers()['idempotency-key'] })
    if (handler && await handler({ name, request, url, reply, route })) return
    if (name === '/organizations') return reply({ items: organizations || [{ id: org, name: 'Catalog Studio', status: 'active' }], next: null })
    if (name.endsWith('/permissions')) return reply({ owner, grants: permissions.map(key => ({ key, scope: key.endsWith('.add') || key.endsWith('.create') ? 'none' : 'all' })) })
    if (name.endsWith('/access')) return reply({ writesAllowed, state: writesAllowed ? 'normal' : 'restricted' })
    if (name === productPath) return reply(product)
    // The product came from SAGE, so it has the SAGE tab.
    if (name === `${productPath}/activity`) return reply({ items: [{ id: operationId, action: 'sage_import', changes: [], createdAt: '2026-12-01T00:00:00.000Z' }], next: null })
    if (name === `${sage}/connection`) return reply({ status: 'disconnected', revision: 0, version: 0, accountHint: null, testedAt: null })
    if (name === `${base}/products/supplier-options`) return reply({ items: [{ id: supplierId, name: 'Bottle Supplier' }], next: null })
    if (name === `${base}/products/category-options`) return reply({ items: [], next: null })
    if (name === `${sage}/preview`) return reply(preview)
    if (name === `${sage}/products/123`) return reply(candidate)
    if (name === `${sage}/search`) return reply({ items: [{ providerProductId: '123', name: 'SAGE Bottle', supplierItemCode: '001-B', accountProductCode: 'ABC' }], totalFound: 1, next: null })
    if (name === `${sage}/import`) return reply(operation)
    if (name === `${sage}/operations/${operationId}`) return reply(operation)
    return reply({ items: [], next: null })
  })
  return calls
}

async function browse(page) {
  await page.goto('/app/products/sage')
  await page.getByRole('textbox', { name: 'Keywords', exact: true }).fill('Bottle')
  await page.getByRole('button', { name: 'Search SAGE', exact: true }).click()
  await page.getByRole('button', { name: 'Preview SAGE Bottle', exact: true }).click()
}

test('owner finds SAGE under Integrations and saves, tests and disconnects without storing credentials', async ({ page }) => {
  let metadata = { status: 'disconnected', revision: 0, version: 0, accountHint: null, testedAt: null }
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/connection`) { await reply(metadata); return true }
    if (name.startsWith(`${sage}/connection/`)) {
      metadata = { status: name.endsWith('/disconnect') ? 'disconnected' : 'connected', revision: metadata.revision + 1, version: 1, accountHint: '**23', testedAt: name.endsWith('/test') ? '2026-11-30T00:00:00Z' : null }
      await reply(metadata); return true
    }
  } })
  await page.goto('/app/integrations')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('menu', { name: 'Settings' }).getByRole('menuitem', { name: 'Integrations', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Manage SAGE connection', exact: true }).click()
  await page.getByRole('spinbutton', { name: 'SAGE Account ID', exact: true }).fill('123')
  await page.getByRole('textbox', { name: 'Login ID', exact: true }).fill('licensed-user')
  await page.getByLabel('Authentication key', { exact: true }).fill('synthetic-secret-key')
  await page.getByRole('button', { name: 'Connect SAGE', exact: true }).click()
  await expect(page.getByText('SAGE connection saved. Test the connection before browsing.')).toBeVisible()
  await expect(page.getByLabel('Authentication key', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Test connection', exact: true }).click()
  await expect(page.getByText('Connection test completed.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await page.getByRole('dialog', { name: 'Disconnect SAGE?', exact: true }).getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.getByText('SAGE disconnected.', { exact: true })).toBeVisible()
  expect(calls.find(call => call.name.endsWith('/configure')).body).toEqual({ expectedRevision: 0, acctId: 123, loginId: 'licensed-user', key: 'synthetic-secret-key' })
  expect(calls.find(call => call.name.endsWith('/test')).key).toMatch(/^[a-f0-9-]{36}$/)
  const storage = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), location.href]))
  expect(storage).not.toContain('synthetic-secret-key')
  expect(storage).not.toContain('licensed-user')
})

test('connected account changes are explicit, cancellation clears entered secrets and saving returns to the summary', async ({ page }) => {
  let metadata = { status: 'connected', revision: 5, version: 2, accountHint: '**23', testedAt: '2026-11-30T00:00:00Z' }
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/connection`) { await reply(metadata); return true }
    if (name === `${sage}/connection/configure`) {
      metadata = { status: 'connected', revision: 6, version: 3, accountHint: '**78', testedAt: null }
      await reply(metadata); return true
    }
  } })
  await page.goto('/app/integrations/sage')
  await expect(page.getByRole('heading', { name: 'SAGE is connected', exact: true })).toBeVisible()
  await expect(page.getByLabel('Authentication key', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Change account', exact: true }).click()
  await expect(page.getByRole('spinbutton', { name: 'SAGE Account ID', exact: true })).toBeFocused()
  await page.getByLabel('Authentication key', { exact: true }).fill('discard-this-secret')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByText('Ending in 23', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
  await page.getByRole('button', { name: 'Change account', exact: true }).click()
  await expect(page.getByLabel('Authentication key', { exact: true })).toHaveValue('')
  await page.getByRole('spinbutton', { name: 'SAGE Account ID', exact: true }).fill('678')
  await page.getByLabel('Authentication key', { exact: true }).fill('replacement-secret')
  await page.getByRole('button', { name: 'Save new account', exact: true }).click()
  await expect(page.getByText('Ending in 78', { exact: true })).toBeVisible()
  await expect(page.getByText('Not checked yet', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Authentication key', { exact: true })).toHaveCount(0)
  expect(calls.find(call => call.name.endsWith('/configure')).body).toEqual({ expectedRevision: 5, acctId: 678, key: 'replacement-secret' })
})

for (const { width, theme, tested } of [{ width: 1440, theme: 'light', tested: true }, { width: 390, theme: 'dark', tested: false }]) {
  test(`connected SAGE summary fits ${width}px in ${theme} mode with a clear next action`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(value => localStorage.setItem('theme', value), theme)
    const calls = await setup(page, { handler: async ({ name, reply }) => {
      if (name === `${sage}/connection`) {
        await reply({ status: 'connected', revision: 5, version: 2, accountHint: '**23', testedAt: tested ? '2026-11-30T00:00:00Z' : null })
        return true
      }
    } })
    await page.goto('/app/integrations/sage')
    await expect(page.getByRole('heading', { name: 'SAGE is connected', exact: true })).toBeVisible()
    await expect(page.getByLabel('Authentication key', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Ending in 23', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Change account', exact: true })).toBeVisible()
    if (tested) await expect(page.locator('.sage-next-action').getByRole('link', { name: 'Browse SAGE products', exact: true })).toBeVisible()
    else {
      await expect(page.getByText('Not checked yet', { exact: true })).toBeVisible()
      await expect(page.locator('.sage-next-action').getByRole('button', { name: 'Test connection', exact: true })).toBeVisible()
    }
    expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath(`sage-connected-${theme}-${width}.png`), fullPage: true })
  })
}

test('connection retries preserve the original credential body and UUID and hide unsafe diagnostics', async ({ page }, testInfo) => {
  let attempts = 0
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/connection/configure`) {
      await reply(++attempts === 1 ? { code: 'UNAVAILABLE', message: 'synthetic-secret-key', fields: [{ field: 'key', message: 'synthetic-secret-key' }] } : { status: 'connected', revision: 1, version: 1, accountHint: '**23' }, attempts === 1 ? 503 : 200)
      return true
    }
  } })
  await page.goto('/app/integrations/sage')
  await page.getByRole('spinbutton', { name: 'SAGE Account ID', exact: true }).fill('123')
  await page.getByLabel('Authentication key', { exact: true }).fill('synthetic-secret-key')
  await page.getByRole('button', { name: 'Connect SAGE', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect SAGE', exact: true })).toBeDisabled()
  await expect(page.getByText('synthetic-secret-key', { exact: true })).toHaveCount(0)
  const notice = page.locator('.sage-retry-notice')
  await expect(notice).toContainText('We couldn’t confirm your change')
  await notice.screenshot({ path: testInfo.outputPath('sage-retry-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await notice.screenshot({ path: testInfo.outputPath('sage-retry-mobile.png') })
  const copyBounds = await notice.locator('.sage-retry-copy').boundingBox()
  const retryBounds = await notice.getByRole('button', { name: 'Retry same request', exact: true }).boundingBox()
  expect(retryBounds.y).toBeGreaterThanOrEqual(copyBounds.y + copyBounds.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await expect(page.getByText('SAGE connection saved. Test the connection before browsing.')).toBeVisible()
  const writes = calls.filter(call => call.name.endsWith('/configure'))
  expect(writes).toHaveLength(2)
  expect(writes[0]).toEqual(writes[1])
})

test('members cannot open connection settings and denied catalog routes make no SAGE calls', async ({ page }) => {
  const calls = await setup(page, { owner: false, permissions: ['products.view'] })
  await page.goto('/app/integrations/sage')
  await expect(page.getByRole('heading', { name: 'Access is limited', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Integrations', exact: true })).toHaveCount(0)
  await page.goto('/app/products/sage')
  await expect(page.getByRole('heading', { name: 'Access is limited', exact: true })).toBeVisible()
  expect(calls.filter(call => call.name.includes('/sage'))).toHaveLength(0)
})

test('SAGE View members can preview catalog profiles without costs, import or connection settings', async ({ page }) => {
  const calls = await setup(page, { owner: false, permissions: ['products.view', 'sage.view'] })
  await browse(page)
  await expect(page.getByRole('dialog')).toContainText('SAGE Bottle')
  await expect(page.getByRole('heading', { name: /Source pricing/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Import as draft', exact: true })).toHaveCount(0)
  expect(calls.filter(call => call.name === `${sage}/preview`)).toHaveLength(0)
  expect(calls.filter(call => call.name === `${sage}/products/123`)).toHaveLength(1)
})

test('the deployed SAGE and Product grant names expose catalog import and source refresh for the owner', async ({ page }) => {
  await setup(page, { permissions: ['products.view', 'products.create', 'products.edit', 'sage.catalog.view', 'sage.catalog.import', 'sage.catalog.refresh'] })
  await page.goto('/app/products')
  await expect(page.getByRole('link', { name: 'Add from SAGE', exact: true })).toBeVisible()
  await browse(page)
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Import as draft', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await page.goto(`/app/products/${productId}?tab=sage`)
  await expect(page.getByRole('tab', { name: 'SAGE', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Review SAGE updates', exact: true })).toBeVisible()
})

test('deployed SAGE grants retain owner-only cost restrictions for members', async ({ page }) => {
  const calls = await setup(page, { owner: false, permissions: ['products.view', 'products.create', 'products.edit', 'products.pricing.cost', 'sage.catalog.view', 'sage.catalog.import', 'sage.catalog.refresh'] })
  await browse(page)
  await expect(page.getByRole('dialog')).toContainText('SAGE Bottle')
  await expect(page.getByRole('heading', { name: /Source pricing/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Import as draft', exact: true })).toHaveCount(0)
  expect(calls.filter(call => call.name === `${sage}/preview`)).toHaveLength(0)
})

test('catalog searches only on submit and keeps the exact query across cursor paging', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, request, reply }) => {
    if (name === `${sage}/search`) {
      await reply({ items: [{ providerProductId: '123', name: 'SAGE Bottle', supplierItemCode: '001-B' }], totalFound: 26, next: request.postDataJSON().after ? null : 'opaque-cursor' })
      return true
    }
  } })
  await page.goto('/app/products/sage')
  await page.getByRole('textbox', { name: 'Item number', exact: true }).fill('001-B')
  await page.getByRole('checkbox', { name: 'Match item number exactly', exact: true }).check()
  expect(calls.filter(call => call.name === `${sage}/search`)).toHaveLength(0)
  await page.getByRole('button', { name: 'Search SAGE', exact: true }).click()
  await page.getByRole('textbox', { name: 'Item number', exact: true }).fill('unsubmitted-edit')
  await page.getByRole('button', { name: 'Next results', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Next results', exact: true })).toBeDisabled()
  const searches = calls.filter(call => call.name === `${sage}/search`)
  expect(searches.map(call => call.body)).toEqual([
    { filters: { itemNum: '001-B', itemNumExact: true }, limit: 25 },
    { filters: { itemNum: '001-B', itemNumExact: true }, limit: 25, after: 'opaque-cursor' },
  ])
  expect(searches.every(call => !call.key)).toBe(true)
})

test('catalog taxonomy choices load explicitly and search submits their provider IDs', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/lists`) { await reply([{ id: '19', name: 'Drinkware' }]); return true }
  } })
  await page.goto('/app/products/sage')
  expect(calls.filter(call => call.name === `${sage}/lists`)).toHaveLength(0)
  await page.getByRole('button', { name: 'Load category choices', exact: true }).click()
  await page.getByLabel('Category', { exact: true }).click()
  await page.getByRole('option', { name: 'Drinkware', exact: true }).click()
  await page.getByRole('button', { name: 'Search SAGE', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Preview SAGE Bottle', exact: true })).toBeVisible()
  expect(calls.find(call => call.name === `${sage}/search`).body.filters).toEqual({ categories: '19' })
  expect(calls.filter(call => call.name === `${sage}/lists`)).toHaveLength(1)
})

test('import recovers the same request and exposes independent image recovery and product setup', async ({ page }) => {
  let attempts = 0
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/import`) {
      await reply(++attempts === 1 ? { code: 'UNAVAILABLE', message: 'Retry' } : operation, attempts === 1 ? 503 : 200)
      return true
    }
    if (name.endsWith('/retry-images')) { await reply({ ...operation, state: 'complete', images: [{ index: 0, state: 'applied', assetId }] }); return true }
  } })
  await browse(page)
  const dialog = page.getByRole('dialog')
  // The server sets the supplier and category from SAGE, so there is nothing to choose.
  await expect(dialog.getByLabel('Supplier', { exact: true })).toHaveCount(0)
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveCount(0)
  // Each picture shows the link the server sent with it.
  await expect(dialog.locator('.sage-picture img').first()).toHaveAttribute('src', candidate.pictures[0].url)
  await dialog.getByRole('checkbox', { name: 'Front view', exact: true }).check()
  await dialog.getByRole('button', { name: 'Import as draft', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Import as draft', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await dialog.getByRole('button', { name: 'Retrieve or retry images', exact: true }).click()
  await expect(dialog.getByText('Image 1: Ready to associate', { exact: true })).toBeVisible()
  await dialog.getByRole('link', { name: 'Open product and continue setup', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'SAGE', exact: true })).toHaveAttribute('aria-selected', 'true')
  const imports = calls.filter(call => call.name === `${sage}/import`)
  expect(imports).toHaveLength(2)
  expect(imports[1]).toEqual(imports[0])
  expect(imports[0].body).toEqual({ token, providerProductId: '123', images: [0] })
  expect(calls.some(call => /activate|publish/.test(call.name))).toBe(false)
})

test('source refresh preserves local conflicts and applies only explicitly selected safe fields', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/preview`) { await reply({ ...preview, purpose: 'refresh', changes: [
      { field: 'name', accepted: 'Old name', local: 'My local name', incoming: 'New SAGE name', state: 'conflict' },
      { field: 'description', accepted: '<p>Old</p>', local: '<p>Old</p>', incoming: '<p>Updated</p>', state: 'safe' },
    ] }); return true }
    if (name === `${sage}/refresh`) { await reply({ ...operation, kind: 'refresh', state: 'complete', images: [] }); return true }
  } })
  await page.goto(`/app/products/${productId}?tab=sage&sageProduct=123`)
  await page.getByRole('button', { name: 'Review SAGE updates', exact: true }).click()
  await page.getByRole('button', { name: 'Load update preview', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'name · conflict', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'description · safe', exact: true }).check()
  await page.getByRole('button', { name: 'Apply selected updates', exact: true }).click()
  await expect(page.getByText('Selected SAGE changes saved.', { exact: true })).toBeVisible()
  expect(calls.find(call => call.name === `${sage}/refresh`).body).toEqual({ token, fields: ['description'], images: [] })
})

test('completion selects actual source tuples and sends explicit codes and units without fabricating combinations', async ({ page }) => {
  // Guided setup also works once the product is active.
  const current = { ...product, status: 'active', revision: 1, configuration: { mode: 'variants', dimensions, customIdentification: null } }
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === productPath) { await reply(current); return true }
    if (name.endsWith('/completion/preview')) { await reply({ token: 'completion-token-is-long-enough', product: current, source: candidate.specifications, variants: [], images: { items: [] }, blockers: ['VARIANTS_REQUIRED'] }); return true }
    if (name.endsWith('/completion/catalog')) { await reply({ id: productId, revision: 2 }); return true }
  } })
  await page.goto(`/app/products/${productId}?tab=sage`)
  await page.getByRole('button', { name: 'Load setup preview', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Color: Navy', exact: true }).check()
  await page.getByRole('textbox', { name: 'Supplier part code for Color: Navy', exact: true }).fill('001-NAVY')
  await page.getByRole('checkbox', { name: 'Add packaging details', exact: true }).check()
  await page.getByRole('textbox', { name: 'Item label', exact: true }).fill('each')
  await page.getByRole('textbox', { name: 'Purchase unit', exact: true }).fill('pack')
  await page.getByRole('spinbutton', { name: 'Items per purchase unit', exact: true }).fill('10')
  await page.getByRole('spinbutton', { name: 'Minimum purchase units', exact: true }).fill('2')
  await page.getByRole('spinbutton', { name: 'Order in multiples of', exact: true }).fill('1')
  await page.getByRole('button', { name: 'Add selected variants', exact: true }).click()
  await expect(page.getByText('SAGE product setup saved. Load a fresh preview for the next step.', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.name.endsWith('/completion/preview'))).toHaveLength(1)
  expect(calls.find(call => call.name.endsWith('/completion/catalog')).body).toEqual({ token: 'completion-token-is-long-enough', origin: 'provider', candidates: [{ id: candidates[0].id, partCode: '001-NAVY', units }] })
})

test('billing restriction blocks catalog requests and connection writes', async ({ page }) => {
  const calls = await setup(page, { writesAllowed: false })
  await page.goto('/app/integrations/sage')
  await expect(page.getByRole('button', { name: 'Connect SAGE', exact: true })).toBeDisabled()
  await page.goto('/app/products/sage')
  await expect(page.getByRole('button', { name: 'Search SAGE', exact: true })).toBeDisabled()
  expect(calls.filter(call => call.name.includes('/sage/') && call.method === 'POST')).toHaveLength(0)
})

test('expired import previews require a fresh review before any draft can be created', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/preview`) { await reply({ ...preview, expiresAt: '2020-01-01T00:00:00Z' }); return true }
  } })
  await browse(page)
  await expect(page.getByText('This preview expired. Close it and preview the product again.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import as draft', exact: true })).toBeDisabled()
  expect(calls.filter(call => call.name === `${sage}/import`)).toHaveLength(0)
})

for (const kind of ['catalog', 'associate']) {
  test(`SAGE ${kind} uses a current explicit preview and leaves other product stages untouched`, async ({ page }) => {
    const calls = await setup(page, { handler: async ({ name, reply }) => {
      // With no source variants to pick, the catalog save carries only the source options.
      if (name.endsWith('/completion/preview')) { await reply({ token: 'completion-token-is-long-enough', product, source: { ...candidate.specifications, candidates: kind === 'catalog' ? [] : candidate.specifications.candidates }, variants: [], images: { items: [{ id: assetId, state: 'ready', filename: 'Bottle front' }] }, blockers: [] }); return true }
      if (name.endsWith(`/completion/${kind}`)) { await reply({ id: productId, revision: 1 }); return true }
    } })
    await page.goto(`/app/products/${productId}?tab=sage`)
    await page.getByRole('button', { name: 'Load setup preview', exact: true }).click()
    if (kind === 'catalog') {
      await page.getByRole('button', { name: 'Use SAGE configuration', exact: true }).click()
    } else {
      await page.getByLabel('Ready image', { exact: true }).click()
      await page.getByRole('option', { name: 'Bottle front', exact: true }).click()
      await page.getByRole('button', { name: 'Associate selected image', exact: true }).click()
    }
    await expect(page.getByText('SAGE product setup saved. Load a fresh preview for the next step.', { exact: true })).toBeVisible()
    expect(calls.find(call => call.name.endsWith(`/completion/${kind}`)).body).toEqual(kind === 'catalog'
      ? { token: 'completion-token-is-long-enough', origin: 'provider', candidates: [] }
      : { token: 'completion-token-is-long-enough', assetId })
    expect(calls.filter(call => call.name.endsWith('/completion/preview'))).toHaveLength(1)
    expect(calls.some(call => /publish|activate/.test(call.name))).toBe(false)
  })
}

test('disabled SAGE shows backend availability and never reports a connected account', async ({ page }) => {
  await setup(page, { handler: async ({ name, reply }) => {
    if (name === `${sage}/connection`) { await reply({ code: 'SAGE_DISABLED', message: 'Disabled' }, 503); return true }
  } })
  await page.goto('/app/integrations/sage')
  await expect(page.getByText('SAGE is not enabled for this workspace yet. Contact your workspace owner or support.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect SAGE', exact: true })).toBeDisabled()
  await expect(page.getByText('connected', { exact: true })).toHaveCount(0)
})

test('pricing adoption reviews exact decimals and recovers one draft without publishing', async ({ page }) => {
  let attempts = 0
  const localVariant = { id: variantId, partCode: '001-NAVY', status: 'selectable', selections: candidates[0].selections, units }
  const rules = { agreementId: 'standard', accountId: 'retail', warehouseId: 'main', currency: 'USD', tiers: [{ id: 'sage_0', min: 100, maxExclusive: 1001, netBasis: 'procurement_unit', net: '1.250000', list: '3.500000' }], variants: [{ id: variantId, netPremium: '0', sale: null }], poolEligible: [], decorationMethods: [] }
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name.endsWith('/completion/pricing-preview')) { await reply({ token: 'pricing-token-is-long-enough', variants: [localVariant], commercial, blockers: [], applyAvailable: true }); return true }
    if (name.endsWith('/completion/pricing-mapping')) { await reply({ rules, blockers: [], applyAvailable: true }); return true }
    if (name.endsWith('/completion/pricing-apply')) {
      await reply(++attempts === 1 ? { code: 'UNAVAILABLE', message: 'Retry' } : { id: scheduleId, revision: 0 }, attempts === 1 ? 503 : 200)
      return true
    }
    if (name === `${productPath}/pricing/schedules/${scheduleId}`) { await reply({ id: scheduleId, revision: 0, rules }); return true }
    if (name === `${productPath}/variants`) { await reply({ items: [localVariant], next: null }); return true }
  } })
  await page.goto(`/app/products/${productId}?tab=sage`)
  await page.getByRole('button', { name: 'Review SAGE pricing', exact: true }).click()
  await page.getByRole('button', { name: 'Load source pricing', exact: true }).click()
  await expect(page.getByRole('cell', { name: '1.250000', exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Use tier at 100 items', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Confirm omission of padded tier 2', exact: true }).check()
  await page.getByLabel('Supplier cost basis', { exact: true }).click()
  await page.getByRole('option', { name: 'Per purchase unit', exact: true }).click()
  await page.getByRole('spinbutton', { name: 'Final tier ends before quantity', exact: true }).fill('1001')
  for (const [label, value] of [['Agreement reference', 'standard'], ['Account reference', 'retail'], ['Warehouse reference', 'main']]) await page.getByRole('textbox', { name: label, exact: true }).fill(value)
  await page.getByRole('checkbox', { name: /I confirm quantities/ }).check()
  await page.getByRole('checkbox', { name: '001-NAVY', exact: true }).check()
  await page.getByRole('textbox', { name: 'Extra supplier cost for 001-NAVY', exact: true }).fill('0')
  await page.getByRole('button', { name: 'Review pricing mapping', exact: true }).click()
  await page.getByRole('button', { name: 'Create pricing draft', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Variants', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await expect(page.getByText('New pricing draft saved. Review and publish it from Pricing when ready.', { exact: true })).toBeVisible()
  const writes = calls.filter(call => call.name.endsWith('/completion/pricing-apply'))
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
  expect(writes[0].body.variants).toEqual([{ id: variantId, netPremium: '0', sale: null }])
  expect(calls.some(call => /publish|activate/.test(call.name))).toBe(false)
})

test('changing workspace clears unsaved SAGE credentials and uses the selected workspace connection', async ({ page }) => {
  const second = '507f1f77bcf86cd799439099'
  const calls = await setup(page, { organizations: [{ id: org, name: 'Catalog Studio', status: 'active' }, { id: second, name: 'Other Studio', status: 'active' }] })
  await page.goto('/app/integrations/sage')
  await page.getByLabel('Authentication key', { exact: true }).fill('temporary-secret')
  await page.getByRole('combobox', { name: 'Switch workspace', exact: true }).selectOption(second)
  await page.getByRole('dialog', { name: 'Discard changes?', exact: true }).getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByLabel('Authentication key', { exact: true })).toHaveValue('')
  await expect.poll(() => calls.some(call => call.name === `/organizations/${second}/sage/connection`)).toBe(true)
})

test('SAGE settings and catalog work on a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await page.goto('/app/integrations/sage')
  await expect(page.getByRole('heading', { name: 'Connect your SAGE account', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto('/app/products/sage')
  await expect(page.getByRole('button', { name: 'Search SAGE', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
