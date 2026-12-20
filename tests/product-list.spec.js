import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// The Products page: search, filters kept in the address, status counts, and creating a product.
const org = '507f1f77bcf86cd799439011'
const base = `/organizations/${org}`
const acme = { id: '507f1f77bcf86cd799439022', name: 'Acme Supply' }
const shirtCo = { id: '507f1f77bcf86cd799439023', name: 'Shirt Co' }
const apparel = { id: '507f1f77bcf86cd799439031', label: 'Apparel' }
const drinkware = { id: '507f1f77bcf86cd799439032', label: 'Drinkware' }
const newId = '507f1f77bcf86cd799439099'
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1EAAAAASUVORK5CYII=', 'base64')

const item = (n, name, status, supplier, category, configuration = { mode: 'unresolved', dimensions: [] }) => ({
  id: `507f1f77bcf86cd79943904${n}`, name, productCode: `PRD-00000${n}`, status, revision: 1,
  supplierId: supplier.id, supplier: { ...supplier, status: 'active' }, supplierItemCode: n === 1 ? 'G500' : null,
  categoryId: category?.id ?? null, category: category ? { ...category, status: 'active' } : null,
  configuration, createdAt: '2026-03-0' + n + 'T10:00:00Z', readiness: { activationBlockers: [], restoreBlockers: [] },
})
const colorsAndSizes = { mode: 'variants', dimensions: [
  { id: 'color', label: 'Color', values: [{ id: 'red', label: 'Red' }, { id: 'navy', label: 'Navy' }] },
  { id: 'size', label: 'Size', values: [{ id: 's', label: 'S' }, { id: 'm', label: 'M' }, { id: 'l', label: 'L' }] },
] }
const catalog = () => [
  item(1, 'Classic polo', 'active', acme, apparel, colorsAndSizes),
  item(2, 'Sport polo shirt', 'draft', shirtCo, apparel),
  item(3, 'Travel mug', 'active', acme, drinkware, { mode: 'single', dimensions: [] }),
  item(4, 'Old cap', 'archived', shirtCo, null),
]

async function openProducts(page, { owner = false, products = catalog(), url = '/app/products' } = {}) {
  const requests = []
  const state = { created: null }
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const body = method === 'GET' || path.endsWith('/content') ? null : request.postDataJSON()
    if (method !== 'GET') requests.push({ method, path, body })
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const created = state.created
    const productPath = created && `${base}/products/${created.id}`
    if (path === '/organizations') return reply({ items: [{ id: org, name: 'Promo Co', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) {
      const grants = ['products.view', 'products.add', 'products.edit']
      return reply({ owner, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    }
    if (path.endsWith('/access') && !path.includes('/media/')) return reply({ writesAllowed: true, state: 'normal' })
    if (path === `${base}/products/supplier-options`) return reply({ items: [acme, shirtCo], next: null })
    if (path === `${base}/products` && method === 'GET') return reply({ items: products, next: null })
    if (path === `${base}/products` && method === 'POST') {
      state.created = { ...item(9, body.name, 'draft', acme, null, body.catalog.configuration), id: newId }
      return reply(state.created, 201)
    }
    if (productPath && path === productPath) return reply(created)
    if (productPath && path === `${productPath}/media`) return reply({ revision: created.revision, items: [], effectiveAssetId: null })
    if (productPath && path === `${productPath}/media/intents`) return reply({ id: 'photo-asset', state: 'pending' })
    if (productPath && path === `${productPath}/media/photo-asset/content`) return reply({ state: 'ready' })
    if (productPath && path === `${productPath}/media/association`) {
      created.revision += 1
      return reply({ revision: created.revision })
    }
    if (productPath && path === `${productPath}/pricing/tables`) {
      return reply(method === 'GET'
        ? { productRevision: created.revision, source: { draft: null, current: null }, current: null, draft: null, eligibleVariantIds: ['v1'], blocker: null }
        : { productRevision: created.revision, outcome: 'current', blockers: [] })
    }
    if (productPath && path === `${productPath}/activate`) {
      Object.assign(created, { status: 'active', revision: created.revision + 1 })
      return reply(created)
    }
    return reply({ items: [], next: null })
  })
  await page.goto(url)
  return { requests, state }
}

const list = page => page.getByRole('region', { name: 'Product list' })
const statusTab = (page, label) => page.getByRole('group', { name: 'Product status' }).getByRole('button', { name: new RegExp(`^${label}`) })
const names = page => list(page).locator('.product-cell-link')

test('search finds words anywhere in the name, and the address keeps every filter', async ({ page }) => {
  await openProducts(page)
  await expect(names(page)).toHaveText(['Classic polo', 'Sport polo shirt', 'Travel mug', 'Old cap'])
  await expect(list(page).getByText('2 colors · 3 sizes')).toBeVisible()
  await expect(list(page).getByText('One version')).toBeVisible()

  // "polo" is the second word of both names; accents and capitals don't matter.
  await page.getByRole('searchbox', { name: 'Search products' }).fill('PÓLO')
  await expect(names(page)).toHaveText(['Classic polo', 'Sport polo shirt'])
  await expect(statusTab(page, 'All')).toContainText('2')
  await expect(statusTab(page, 'Active')).toContainText('1')
  await expect(statusTab(page, 'Draft')).toContainText('1')

  await statusTab(page, 'Draft').click()
  await expect(names(page)).toHaveText(['Sport polo shirt'])
  await expect(page).toHaveURL(/q=P%C3%93LO.*status=draft|status=draft.*q=P%C3%93LO/)

  // Coming back to the page keeps the filters.
  await page.reload()
  await expect(page.getByRole('searchbox', { name: 'Search products' })).toHaveValue('PÓLO')
  await expect(statusTab(page, 'Draft')).toHaveAttribute('aria-pressed', 'true')
  await expect(names(page)).toHaveText(['Sport polo shirt'])

  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(page.getByRole('searchbox', { name: 'Search products' })).toHaveValue('')
  await expect(names(page)).toHaveText(['Sport polo shirt'])
})

test('supplier and category narrow the list, and the code or supplier can be searched', async ({ page }) => {
  await openProducts(page)
  await page.getByRole('button', { name: 'Supplier', exact: true }).click()
  await page.getByRole('option', { name: 'Shirt Co', exact: true }).click()
  await expect(names(page)).toHaveText(['Sport polo shirt', 'Old cap'])
  await page.getByRole('button', { name: 'Category', exact: true }).click()
  await page.getByRole('option', { name: 'Apparel', exact: true }).click()
  await expect(names(page)).toHaveText(['Sport polo shirt'])

  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Search products' }).fill('g500')
  await expect(names(page)).toHaveText(['Classic polo'])
  await page.getByRole('searchbox', { name: 'Search products' }).fill('acme')
  await expect(names(page)).toHaveText(['Classic polo', 'Travel mug'])
})

test('a search with no match offers to create a product with that name', async ({ page }) => {
  await openProducts(page)
  await page.getByRole('searchbox', { name: 'Search products' }).fill('Canvas tote')
  await expect(page.getByRole('heading', { name: 'No products match' })).toBeVisible()
  await page.getByRole('button', { name: 'Create “Canvas tote”' }).click()
  // Not the owner, so this is the draft form.
  const dialog = page.getByRole('dialog', { name: 'Create custom product' })
  await expect(dialog.getByRole('textbox', { name: 'Product name', exact: true })).toHaveValue('Canvas tote')
})

test('an empty catalog explains what products are for', async ({ page }) => {
  await openProducts(page, { products: [] })
  await expect(page.getByRole('heading', { name: 'No products yet' })).toBeVisible()
  await expect(list(page).getByRole('button', { name: 'New product' })).toBeVisible()
})

// The list sends a small ready picture for each product that has one.
const thumbnail = {
  assetId: 'polo-photo', profile: 'webp-fit320-v1', revision: 1,
  url: 'https://pictures.bookmysku.test/polo.webp', expiresInSeconds: 300, accessPath: '/polo-photo',
}

async function openWithThumbnail(page, answer) {
  const [polo, ...rest] = catalog()
  const mediaReads = []
  page.on('request', request => { if (request.url().includes(`/products/${polo.id}/media`)) mediaReads.push(request.url()) })
  await page.route('https://pictures.bookmysku.test/**', answer)
  await openProducts(page, { products: [{ ...polo, thumbnail }, ...rest] })
  return mediaReads
}

test('a product picture comes from the list, without reading the product’s images', async ({ page }) => {
  const mediaReads = await openWithThumbnail(page, route => route.fulfill({ contentType: 'image/png', body: photo }))
  await expect(list(page).locator(`img[src="${thumbnail.url}"]`)).toBeVisible()
  expect(mediaReads).toEqual([])
})

test('an expired picture link falls back to reading the product’s images', async ({ page }) => {
  const mediaReads = await openWithThumbnail(page, route => route.fulfill({ status: 403, body: '' }))
  await expect.poll(() => mediaReads.length).toBeGreaterThan(0)
  await expect(list(page).locator(`img[src="${thumbnail.url}"]`)).toHaveCount(0)
})

test('the owner creates a ready product with a photo in one form', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const { requests } = await openProducts(page, { owner: true })
  await page.locator('.page-heading').getByRole('button', { name: 'New product', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New product' })
  await form.getByLabel('Name').fill('Canvas tote')
  await form.getByLabel('Who do you buy it from?').click()
  await page.getByRole('option', { name: 'Acme Supply' }).click()
  await form.getByLabel('Product photo').setInputFiles({ name: 'tote.png', mimeType: 'image/png', buffer: photo })
  await expect(form.getByRole('img', { name: 'Photo: tote.png' })).toBeVisible()
  await form.getByLabel('You pay').fill('2')
  await form.getByLabel('You charge').fill('4.50')
  await form.getByRole('button', { name: 'Create product' }).click()

  await expect(page).toHaveURL(`/app/products/${newId}`)
  await expect(page.getByText('Product created. It’s ready to use in quotes.')).toBeVisible()
  const productPath = `${base}/products/${newId}`
  expect(requests.map(({ method, path }) => `${method} ${path.replace(productPath, '…')}`)).toEqual([
    `POST ${base}/products`,
    'POST …/media/intents',
    'PUT …/media/photo-asset/content',
    'POST …/media/association',
    'POST …/pricing/tables',
    'POST …/activate',
  ])
  expect(requests[3].body).toEqual({ expectedRevision: 1, assetId: 'photo-asset' })
  expect(errors).toEqual([])
})

test('a photo of the wrong type is refused with a clear message', async ({ page }) => {
  await openProducts(page, { owner: true })
  await page.locator('.page-heading').getByRole('button', { name: 'New product', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'New product' })
  await form.getByLabel('Product photo').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(form.getByRole('alert')).toBeVisible()
  await expect(form.getByRole('img', { name: /Photo:/ })).toHaveCount(0)
})

for (const width of [375, 834, 1440]) {
  test(`the product list fits ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await openProducts(page)
    await expect(names(page)).toHaveCount(4)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: testInfo.outputPath(`product-list-${width}.png`), fullPage: true })
  })
}
