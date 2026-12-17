import { expect, test } from '@playwright/test'
import { openProjectStep } from './helpers/projectSteps'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const productId = '507f1f77bcf86cd799439033'
const photoId = '507f1f77bcf86cd799439044'
const root = `/organizations/${org}`
const productPath = `${root}/products/${productId}`
const PHOTO_URL = 'https://images.example.test/tee.png'
const GRAY = [217, 221, 227]

/** Minimal RGBA PNG encoder so tests use real images without fixtures. */
function png(width, height, pixel) {
  const row = width * 4 + 1
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixel(x, y)
      raw.set([r, g, b, a], y * row + 1 + x * 4)
    }
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
}

// A 600 × 600 "tee": light gray body on white.
const photo = png(600, 600, (x, y) => (x >= 140 && x < 460 && y >= 100 && y < 590 ? GRAY : [255, 255, 255]))
// A 400 × 200 logo: red ellipse on a white background.
const logo = png(400, 200, (x, y) => (((x - 200) / 150) ** 2 + ((y - 100) / 70) ** 2 <= 1 ? [200, 30, 40] : [255, 255, 255]))

function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

async function routeCommon(page, { cors = true } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  // Playwright adds CORS headers to fulfilled responses itself, so a storage bucket
  // without CORS is simulated by failing the editor's fetch (thumbnails still load).
  await page.route('https://images.example.test/**', (route) => (!cors && route.request().resourceType() === 'fetch'
    ? route.abort('accessdenied')
    : route.fulfill({ contentType: 'image/png', body: photo, headers: { 'Access-Control-Allow-Origin': '*' } })))
}

function mediaReply(name, reply) {
  if (name.endsWith('/media')) {
    return reply({ revision: 7, source: 'primary', effectiveAssetId: photoId, items: [{ id: photoId, state: 'ready', version: 1, sha256: 'a'.repeat(64), size: photo.length }] })
  }
  if (/\/media\/[^/]+\/access$/.test(name)) return reply({ url: PHOTO_URL, expiresInSeconds: 300 })
  return null
}

async function setupProduct(page, { cors = true } = {}) {
  const writes = []
  await routeCommon(page, { cors })
  await page.route('**/api/v1/**', (route) => {
    const request = route.request()
    const name = new URL(request.url()).pathname.replace('/api/v1', '')
    const reply = (data) => route.fulfill({ json: { data } })
    if (request.method() !== 'GET') {
      writes.push({ name, method: request.method(), body: name.endsWith('/content') ? request.postDataBuffer() : request.postDataJSON(), type: request.headers()['content-type'] })
      if (name.endsWith('/media/intents')) return reply({ id: 'mockup-asset', state: 'pending' })
      if (name.endsWith('/content')) return reply({ state: 'ready' })
    }
    if (name === '/organizations') return reply({ items: [{ id: org, name: 'Acme', status: 'active' }] })
    if (name.endsWith('/permissions')) return reply({ grants: ['products.view', 'products.edit'].map((key) => ({ key, scope: 'all' })) })
    if (name.endsWith('/access') && !name.includes('/media/')) return reply({ writesAllowed: true })
    if (name === productPath) {
      return reply({ id: productId, name: 'Crew tee', productCode: 'PRD-000001', revision: 3, status: 'draft',
        configuration: { mode: 'unresolved', dimensions: [] }, readiness: { activationBlockers: [], restoreBlockers: [] } })
    }
    const media = mediaReply(name, reply)
    if (media) return media
    return reply({ items: [], next: null })
  })
  await page.goto(`/app/products/${productId}`)
  // Mockups open from a small button on the Images tab, in place of the photos.
  await page.getByRole('tab', { name: 'Images', exact: true }).click()
  await page.getByRole('button', { name: /^Mockups/ }).click()
  await expect(page.getByRole('heading', { name: 'Catalog images' })).toHaveCount(0)
  return writes
}

/** Read one pixel of a rendered <img> (blob URLs never taint the canvas). */
async function pixelOf(image, x, y) {
  return image.evaluate(async (node, [px, py]) => {
    await node.decode()
    const canvas = document.createElement('canvas')
    canvas.width = node.naturalWidth
    canvas.height = node.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(node, 0, 0)
    return [...context.getImageData(px, py, 1, 1).data]
  }, [x, y])
}

function trackErrors(page) {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/net::ERR_FAILED|ERR_NAME_NOT_RESOLVED|WebGL|GPU stall/i.test(message.text())) errors.push(message.text())
  })
  return errors
}

test('a photo mockup places a cleaned-up logo on the product photo and adds it to the image library', async ({ page }, testInfo) => {
  test.setTimeout(60000)
  const errors = trackErrors(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const writes = await setupProduct(page)

  await expect(page.getByRole('heading', { name: 'No mockups yet' })).toBeVisible()
  await expect(page.getByText('Mockups are saved in this browser for now.')).toBeVisible()
  await page.getByRole('button', { name: 'New mockup' }).first().click()

  const start = page.getByRole('dialog', { name: 'Start a mockup' })
  await expect(start.getByRole('button', { name: '3D mug' })).toBeVisible()
  await start.getByRole('button', { name: `Use Image ${photoId.slice(-6)}` }).click()

  const editor = page.getByRole('dialog', { name: 'New mockup' })
  await expect(editor.locator('.mockup-canvas canvas').first()).toBeVisible()
  await expect(editor.getByRole('textbox', { name: 'Mockup name' })).toHaveValue('Crew tee mockup')
  await editor.getByLabel('Logo file').setInputFiles({ name: 'acme-logo.png', mimeType: 'image/png', buffer: logo })
  await expect(editor.getByRole('list', { name: 'Layers' })).toContainText('acme-logo')
  await editor.getByRole('checkbox', { name: 'Remove white background' }).check()
  await editor.getByText('Make it look printed').click()
  await editor.getByRole('combobox', { name: 'Print look' }).selectOption('multiply')
  await editor.getByRole('slider', { name: 'Curve' }).fill('30')
  await expect(editor.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('photo-editor.png') })

  await editor.getByRole('checkbox', { name: 'Also add to product images' }).check()
  await editor.getByRole('button', { name: 'Save mockup' }).click()
  await expect(editor).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'was added to the product images' })).toBeVisible({ timeout: 15000 })

  // The library upload uses the normal reserve → upload contract with the right checksum.
  const intent = writes.find((write) => write.name === `${productPath}/media/intents`)
  const content = writes.find((write) => write.name === `${productPath}/media/mockup-asset/content`)
  expect(intent.body).toEqual({ expectedRevision: 7, sha256: createHash('sha256').update(content.body).digest('hex'), type: 'image/png' })
  expect(content.type).toBe('image/png')
  expect(pngSize(content.body)).toEqual({ width: 600, height: 600 })

  // The saved image is the photo with the logo: red ink in the middle,
  // and the logo's white background removed so the gray tee shows through.
  const card = page.getByRole('list', { name: 'Saved mockups' }).getByRole('listitem')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Crew tee mockup')
  await expect(card).toContainText('Photo ·')
  const preview = card.locator('img')
  const [r, g] = await pixelOf(preview, 300, 300)
  expect(r).toBeGreaterThan(150)
  expect(g).toBeLessThan(90)
  const edge = await pixelOf(preview, 206, 300)
  expect(edge.slice(0, 3).every((value, index) => Math.abs(value - GRAY[index]) < 12)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('product-gallery.png'), fullPage: true })

  // Reopening restores the layers so the design stays editable.
  await card.getByRole('button', { name: 'Edit', exact: true }).click()
  const reopened = page.getByRole('dialog', { name: 'Edit mockup' })
  await expect(reopened.getByRole('list', { name: 'Layers' })).toContainText('acme-logo')
  await expect(reopened.getByRole('checkbox', { name: 'Remove white background' })).toBeChecked()
  await reopened.getByRole('button', { name: 'Close dialog' }).click()
  await expect(reopened).toBeHidden()

  await card.getByRole('button', { name: 'Delete Crew tee mockup' }).click()
  await page.getByRole('dialog', { name: 'Delete mockup?' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No mockups yet' })).toBeVisible()
  expect(errors).toEqual([])
})

test('a 3D mockup wraps text around a mug and saves a product shot', async ({ page }, testInfo) => {
  test.setTimeout(60000)
  const errors = trackErrors(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await setupProduct(page)
  await page.getByRole('button', { name: 'New mockup' }).first().click()
  await page.getByRole('dialog', { name: 'Start a mockup' }).getByRole('button', { name: '3D mug' }).click()

  const editor = page.getByRole('dialog', { name: 'New mockup' })
  const view = editor.getByRole('img', { name: /3D preview of the mug/ })
  // three.js is its own chunk, fetched the first time a 3D mockup opens.
  await expect(view.locator('canvas')).toBeVisible({ timeout: 30000 })
  await editor.getByRole('button', { name: 'Add text' }).click()
  await editor.getByRole('textbox', { name: 'Text', exact: true }).fill('ACME CO')
  await expect(editor.getByRole('list', { name: 'Layers' })).toContainText('ACME CO')
  await editor.getByRole('group', { name: 'Product color' }).getByRole('button', { name: 'Navy' }).click()
  await editor.getByRole('group', { name: 'Product shape' }).getByRole('button', { name: 'Tumbler' }).click()
  await expect(editor.getByRole('img', { name: /3D preview of the tumbler/ })).toBeVisible()
  await editor.getByRole('textbox', { name: 'Text', exact: true }).fill('ACME')
  await page.waitForTimeout(300) // let the 3D texture pick up the last edit
  await page.screenshot({ path: testInfo.outputPath('3d-editor.png') })
  await editor.getByRole('button', { name: 'Save mockup' }).click()
  await expect(editor).toBeHidden()

  const card = page.getByRole('list', { name: 'Saved mockups' }).getByRole('listitem')
  await expect(card).toContainText('3D tumbler ·')
  const size = await card.locator('img').evaluate(async (node) => {
    await node.decode()
    return [node.naturalWidth, node.naturalHeight]
  })
  expect(size).toEqual([1600, 1600])
  expect(errors).toEqual([])
})

test('a library photo the browser cannot read explains how to continue', async ({ page }) => {
  await setupProduct(page, { cors: false })
  await page.getByRole('button', { name: 'New mockup' }).first().click()
  const start = page.getByRole('dialog', { name: 'Start a mockup' })
  await start.getByRole('button', { name: `Use Image ${photoId.slice(-6)}` }).click()
  await expect(start.getByRole('alert')).toContainText('Use “Upload a photo” with the same file')
  await expect(page.getByRole('dialog', { name: 'New mockup' })).toHaveCount(0)

  // Uploading the photo from the computer still works.
  await start.getByLabel('Product photo file').setInputFiles({ name: 'tee.png', mimeType: 'image/png', buffer: photo })
  await expect(page.getByRole('dialog', { name: 'New mockup' }).locator('.mockup-canvas canvas').first()).toBeVisible()
})

test('mockups open from the Images tab and Back to images returns to the photos', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await setupProduct(page)
  await expect(page.getByRole('heading', { name: 'Mockups', exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('product-mockups.png'), fullPage: true })
  await page.getByRole('button', { name: 'Back to images' }).click()
  await expect(page.getByRole('heading', { name: 'Catalog images' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('product-images.png'), fullPage: true })
  await expect(page.getByRole('heading', { name: 'Mockups', exact: true })).toHaveCount(0)
  // Leaving the tab and coming back shows the photos first.
  await page.getByRole('button', { name: /^Mockups/ }).click()
  await page.getByRole('tab', { name: 'Details', exact: true }).click()
  await page.getByRole('tab', { name: 'Images', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Catalog images' })).toBeVisible()
})

// ---------- Projects ----------

const reference = 'PRJ-7K9M2X4A'
const clientId = '507f1f77bcf86cd799439031'
const lineId = '507f1f77bcf86cd799439071'
const redSel = '507f1f77bcf86cd799439081'
const placementId = '0f5c2b9e-6d0a-4f4e-9a57-3c1f8f0b2a11'
const designKey = '5a3a1c58-8f1e-4c1a-a5e2-7c3b9d1e4f22'
const projectUrl = `${root}/projects/${reference}`

async function setupProject(page) {
  await routeCommon(page)
  const line = {
    _id: lineId, revision: 2, productId, state: 'active', blockers: [], quantityEach: 100,
    catalog: { productId, productName: 'Crew tee', supplierName: 'Shirt Co', sourceDigest: 'a'.repeat(64) },
    selections: [{ id: redSel, variantId: '507f1f77bcf86cd799439091', demandEach: 100, display: { partCode: null, tuple: [{ valueLabel: 'Red' }], units: { baseUnit: 'item' } } }],
  }
  const components = [{ id: '1'.repeat(64), type: 'run', parameter: 2, parameterUnit: 'color', quantity: 100, saleRate: '1.00', sale: '100.00', placementIds: [placementId], blockers: [] }]
  await page.route('**/api/v1/**', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const reply = (data) => route.fulfill({ json: { data } })
    if (name === '/organizations') return reply({ items: [{ id: org, name: 'Acme', status: 'active' }], next: null })
    if (name.endsWith('/permissions')) return reply({ owner: true, grants: ['projects.view', 'projects.edit', 'clients.view', 'contacts.view', 'products.view', 'master_data.view'].map((key) => ({ key, scope: 'all' })) })
    if (name.endsWith('/access') && !name.includes('/media/')) return reply({ writesAllowed: true, state: 'normal' })
    if (name === `${root}/clients/${clientId}`) return reply({ _id: clientId, name: 'Acme Studio', status: 'active', __v: 7 })
    if (name === projectUrl) return reply({ _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, revision: 3, createdAt: '2026-11-28T10:00:00.000Z' })
    if (name === `${projectUrl}/lines`) return reply({ projectId: '507f1f77bcf86cd799439021', setRevision: 4, items: [line], next: null })
    if (name === `${projectUrl}/goods-pricing-revisions/current`) {
      return reply({ pricingRevision: 1, latestRevisionId: '507f1f77bcf86cd7994391a1', draftComparison: 'same', revision: { _id: '507f1f77bcf86cd7994391a1', items: [] } })
    }
    if (name === `${projectUrl}/decoration-pricing-revisions/current`) {
      return reply({ decorationRevision: 1, latestRevisionId: '507f1f77bcf86cd7994391b1', draftComparison: 'same', revision: {
        _id: '507f1f77bcf86cd7994391b1', decorationSale: '100.00', components,
        placements: [{ placementId, designKey, designRevision: 1, lineId, selectionIds: [redSel], matrixId: '507f1f77bcf86cd7994390b1', locationId: '507f1f77bcf86cd7994390c1', runRuleId: 'print', parameter: 2 }],
        evidence: [{ placementId, product: { name: 'Crew tee' }, location: { label: 'Left chest' } }],
      } })
    }
    if (name === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 0, latestRevisionId: null, revision: null })
    if (name === `${projectUrl}/quote`) return reply({ issuerPreparation: { availability: 'unavailable' }, quote: null, issued: null })
    const media = mediaReply(name, reply)
    if (media) return media
    return reply({ items: [], next: null })
  })
  await openProjectStep(page, reference, 'Products')
}

test('each saved decoration gets a mockup that starts at its location', async ({ page }, testInfo) => {
  test.setTimeout(60000)
  const errors = trackErrors(page)
  await page.setViewportSize({ width: 1280, height: 960 })
  await setupProject(page)

  const section = page.getByRole('region', { name: 'Mockups' })
  const row = section.getByRole('listitem').filter({ hasText: 'Crew tee · Left chest' })
  await expect(row).toContainText('No mockup yet')
  await row.getByRole('button', { name: 'Create mockup' }).click()

  // The line's own product photos are offered first.
  await page.getByRole('dialog', { name: 'Start a mockup' }).getByRole('button', { name: `Use Image ${photoId.slice(-6)}` }).click()
  const editor = page.getByRole('dialog', { name: 'New mockup' })
  await expect(editor.getByRole('textbox', { name: 'Mockup name' })).toHaveValue('Crew tee · Left chest')
  await editor.getByLabel('Logo file').setInputFiles({ name: 'client-logo.png', mimeType: 'image/png', buffer: logo })
  await expect(editor.getByRole('list', { name: 'Layers' })).toContainText('client-logo')
  await expect(editor.getByRole('checkbox', { name: 'Also add to product images' })).toHaveCount(0)
  await editor.getByRole('button', { name: 'Save mockup' }).click()
  await expect(editor).toBeHidden()

  await expect(row).toContainText('Photo ·')
  // "Left chest" starts the logo on the wearer's left chest (viewer's right).
  const [r, g] = await pixelOf(row.locator('img'), Math.round(600 * 0.63), Math.round(600 * 0.34))
  expect(r).toBeGreaterThan(150)
  expect(g).toBeLessThan(90)
  const [cr, cg, cb] = await pixelOf(row.locator('img'), 300, 400)
  expect([cr, cg, cb]).toEqual(GRAY)
  await page.screenshot({ path: testInfo.outputPath('project-mockups.png'), fullPage: true })

  const download = page.waitForEvent('download')
  await row.getByRole('button', { name: 'Download mockup for Crew tee · Left chest' }).click()
  expect((await download).suggestedFilename()).toBe('Crew tee Left chest.png')
  expect(errors).toEqual([])
})
