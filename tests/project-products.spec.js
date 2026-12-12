import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// Covers Project edit and product lines on the Quote tab against a mocked API.
const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const actorId = '507f1f77bcf86cd799439099'
const productId = '507f1f77bcf86cd799439051'
const redId = '507f1f77bcf86cd799439052'
const blueId = '507f1f77bcf86cd799439053'
const base = `/api/v1/organizations/${orgId}`
const reference = 'PRJ-7K9M2X4A'
const projectUrl = `${base}/projects/${reference}`
const grants = ['projects.view', 'projects.add', 'projects.edit', 'clients.view', 'products.view']
const project = {
  _id: '507f1f77bcf86cd799439021', reference, name: 'Conference merchandise', clientId, ownerId: actorId,
  revision: 3, brief: '<p>Branded shirts.</p>', createdAt: '2026-11-28T10:00:00.000Z', requestedInHandsDate: '2026-12-20',
}

function savedLine(id, name, selections, revision = 1) {
  return {
    _id: id, revision, productId, state: 'active', blockers: [],
    catalog: { productName: name, supplierName: 'Shirt Co' },
    quantityEach: selections.reduce((sum, row) => sum + row.demandEach, 0),
    selections: selections.map(row => ({
      id: row.id, variantId: row.variantId, demandEach: row.demandEach,
      display: { partCode: null, tuple: [{ valueLabel: row.label }], units: { baseUnit: 'item' } },
    })),
  }
}

async function mockWorkspace(page, { lines = [] } = {}) {
  const requests = []
  const state = { project: { ...project }, setRevision: lines.length ? 4 : 0, lines }
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method()
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const record = { path: url.pathname, method, body: method === 'GET' ? null : req.postDataJSON(), key: req.headers()['idempotency-key'] }
    requests.push(record)
    const path = url.pathname
    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: true, grants: grants.map(key => ({ key, scope: /\.(add|create)$/.test(key) ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/assignment-options')) return reply({ items: [{ actorId, label: 'Alex Smith' }], clientRepSuggestion: null })
    if (path.endsWith(`/clients/${clientId}`)) return reply({ _id: clientId, name: 'Acme Studio', status: 'active' })
    if (path.endsWith('/clients')) return reply({ items: [{ _id: clientId, name: 'Acme Studio', status: 'active' }], next: null })
    if (path === `${base}/products`) return reply({ items: [{ id: productId, name: 'Crew tee', productCode: 'PRD-0001', status: 'active' }], next: null })
    if (path === `${base}/products/${productId}`) return reply({ id: productId, name: 'Crew tee', revision: 7, supplier: { revision: 2 } })
    if (path === `${base}/products/${productId}/variants`) return reply({ items: [
      { id: redId, partCode: null, selections: [{ valueLabel: 'Red' }], status: 'selectable' },
      { id: blueId, partCode: null, selections: [{ valueLabel: 'Blue' }], status: 'selectable' },
    ], next: null })
    if (path === `${base}/projects`) return reply({ items: [state.project], next: null })
    if (path === projectUrl && method === 'PATCH') {
      state.project = { ...state.project, ...record.body, revision: state.project.revision + 1 }
      return reply({ type: 'project', reference, revision: state.project.revision })
    }
    if (path === projectUrl) return reply(state.project)
    if (path === `${projectUrl}/activity`) return reply({ items: [] })
    // Nothing priced or quoted yet; the project steps read these to show progress.
    if (path === `${projectUrl}/goods-pricing-revisions/current`) return reply({ pricingRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' })
    if (path === `${projectUrl}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' })
    if (path === `${projectUrl}/quote-draft-revisions/current`) return reply({ draftRevision: 0, latestRevisionId: null, revision: null })
    if (path === `${projectUrl}/quote`) return reply({ selectionContext: { issuer: null }, quote: null, issued: null })
    if (path === `${projectUrl}/lines` && method === 'GET') return reply({ projectId: project._id, setRevision: state.setRevision, items: state.lines, next: null })
    if (path === `${projectUrl}/lines` && method === 'POST') {
      state.setRevision += 1
      state.lines = [...state.lines, savedLine('507f1f77bcf86cd799439071', 'Crew tee',
        record.body.selections.map((row, index) => ({ ...row, id: `507f1f77bcf86cd79943908${index}`, label: row.variantId === redId ? 'Red' : 'Blue' })))]
      return reply({ projectId: project._id, setRevision: state.setRevision, lineId: '507f1f77bcf86cd799439071', lineRevision: 1 }, 201)
    }
    if (path.startsWith(`${projectUrl}/lines/`) && ['PATCH', 'DELETE', 'PUT'].includes(method)) {
      state.setRevision += 1
      if (method === 'DELETE') state.lines = state.lines.filter(line => !path.endsWith(line._id))
      if (method === 'PUT') state.lines = record.body.lineIds.map(id => state.lines.find(line => line._id === id))
      return reply({ projectId: project._id, setRevision: state.setRevision })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found' } } })
  })
  return { requests, state }
}

function trackConsoleErrors(page) {
  const errors = []
  // Google Fonts are blocked on purpose in these tests, so ignore those network failures.
  page.on('console', message => { if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED')) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

// Step 2 of the project steps; the step can be opened straight from its link.
async function openProducts(page) {
  await page.goto(`/app/projects/${reference}?step=products`)
  await expect(page.getByRole('heading', { name: 'What products does your client need?' })).toBeVisible()
}

test('edit project sends only changed fields with the expected revision', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockWorkspace(page)
  await page.goto(`/app/projects/${reference}`)
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit project', exact: true })
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Summit merchandise')
  await dialog.getByLabel('Delivery date', { exact: true }).fill('')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Project updated.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Summit merchandise', exact: true })).toBeVisible()
  const patch = requests.find(item => item.method === 'PATCH')
  expect(patch.body).toEqual({ expectedRevision: 3, name: 'Summit merchandise', requestedInHandsDate: null })
  expect(patch.key).toMatch(/^[0-9a-f-]{36}$/)
  expect(errors).toEqual([])
})

test('edit from the project list loads the full project first', async ({ page }) => {
  const { requests } = await mockWorkspace(page)
  await page.goto('/app/projects')
  await page.getByRole('button', { name: 'Edit Conference merchandise', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit project', exact: true })
  await expect(dialog.getByRole('textbox', { name: 'Project name' })).toHaveValue('Conference merchandise')
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Renamed project')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Project updated.' })).toBeVisible()
  expect(requests.find(item => item.method === 'PATCH').body).toEqual({ expectedRevision: 3, name: 'Renamed project' })
})

test('add a product with quantities from the empty products step', async ({ page }) => {
  const errors = trackConsoleErrors(page)
  const { requests } = await mockWorkspace(page)
  await openProducts(page)
  await expect(page.getByRole('heading', { name: 'No products yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Add product', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add product', exact: true })
  await dialog.getByRole('button', { name: 'Product', exact: true }).click()
  await page.getByRole('option', { name: 'Crew tee · PRD-0001', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Quantity for Red' }).fill('120')
  await dialog.getByRole('textbox', { name: 'Quantity for Blue' }).fill('80')
  await dialog.getByRole('button', { name: 'Add product', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product added to the project.' })).toBeVisible()
  await expect(page.getByText('200', { exact: true })).toBeVisible()
  const post = requests.find(item => item.method === 'POST')
  expect(post.body).toEqual({
    expectedSetRevision: 0, productId, expectedProductRevision: 7, expectedSupplierRevision: 2,
    selections: [{ variantId: redId, demandEach: 120 }, { variantId: blueId, demandEach: 80 }],
  })
  expect(post.key).toMatch(/^[0-9a-f-]{36}$/)
  expect(errors).toEqual([])
})

test('adding a product needs at least one quantity', async ({ page }) => {
  const { requests } = await mockWorkspace(page)
  await openProducts(page)
  await page.getByRole('button', { name: 'Add product', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add product', exact: true })
  await dialog.getByRole('button', { name: 'Product', exact: true }).click()
  await page.getByRole('option', { name: 'Crew tee · PRD-0001', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add product', exact: true }).click()
  await expect(dialog.getByText('Enter a quantity for at least one option.')).toBeVisible()
  expect(requests.some(item => item.method === 'POST')).toBe(false)
})

test('lowering and clearing quantities sends updates and removals without a catalog check', async ({ page }) => {
  const line = savedLine('507f1f77bcf86cd799439071', 'Crew tee', [
    { id: '507f1f77bcf86cd799439081', variantId: redId, demandEach: 100, label: 'Red' },
    { id: '507f1f77bcf86cd799439082', variantId: blueId, demandEach: 50, label: 'Blue' },
  ], 2)
  const { requests } = await mockWorkspace(page, { lines: [line] })
  await openProducts(page)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit product', exact: true })
  await dialog.getByRole('textbox', { name: 'Quantity for Red' }).fill('60')
  await dialog.getByRole('textbox', { name: 'Quantity for Blue' }).fill('')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product updated.' })).toBeVisible()
  // A decrease and a removal do not need the catalog check.
  expect(requests.find(item => item.method === 'PATCH').body).toEqual({
    expectedSetRevision: 4, expectedLineRevision: 2,
    changes: { update: [{ selectionId: '507f1f77bcf86cd799439081', demandEach: 60 }], remove: ['507f1f77bcf86cd799439082'] },
  })
})

test('remove asks for confirmation and reorder sends the new order', async ({ page }) => {
  const first = savedLine('507f1f77bcf86cd799439071', 'Crew tee', [{ id: '507f1f77bcf86cd799439081', variantId: redId, demandEach: 10, label: 'Red' }])
  const second = savedLine('507f1f77bcf86cd799439072', 'Tote bag', [{ id: '507f1f77bcf86cd799439083', variantId: blueId, demandEach: 5, label: 'Blue' }])
  const { requests } = await mockWorkspace(page, { lines: [first, second] })
  await openProducts(page)

  await page.getByRole('button', { name: 'Move Crew tee down' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Order updated.' })).toBeVisible()
  expect(requests.find(item => item.method === 'PUT').body).toEqual({ expectedSetRevision: 4, lineIds: [second._id, first._id] })

  await page.getByRole('button', { name: 'Remove', exact: true }).first().click()
  const confirm = page.getByRole('dialog', { name: 'Remove product?' })
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(requests.some(item => item.method === 'DELETE')).toBe(false)

  await page.getByRole('button', { name: 'Remove', exact: true }).first().click()
  await page.getByRole('dialog', { name: 'Remove product?' }).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product removed.' })).toBeVisible()
  const removal = requests.find(item => item.method === 'DELETE')
  expect(removal.path).toBe(`${projectUrl}/lines/${second._id}`)
  expect(removal.body).toEqual({ expectedSetRevision: 5, expectedLineRevision: 1 })
  await expect(page.getByText('Tote bag')).toHaveCount(0)
})

for (const width of [375, 1440]) {
  test(`Products step fits ${width}px without horizontal scrolling or console errors`, async ({ page }) => {
    const errors = trackConsoleErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await mockWorkspace(page, { lines: [savedLine('507f1f77bcf86cd799439071', 'Crew tee', [{ id: '507f1f77bcf86cd799439081', variantId: redId, demandEach: 10, label: 'Red' }])] })
    await openProducts(page)
    await expect(page.getByText('Crew tee')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    expect(errors).toEqual([])
  })
}

test('raising a quantity or adding a new option includes the current catalog revisions', async ({ page }) => {
  const line = savedLine('507f1f77bcf86cd799439071', 'Crew tee', [{ id: '507f1f77bcf86cd799439081', variantId: redId, demandEach: 100, label: 'Red' }], 2)
  const { requests } = await mockWorkspace(page, { lines: [line] })
  await openProducts(page)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit product', exact: true })
  await dialog.getByRole('textbox', { name: 'Quantity for Red' }).fill('150')
  await dialog.getByRole('textbox', { name: 'Quantity for Blue' }).fill('25')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Product updated.' })).toBeVisible()
  expect(requests.find(item => item.method === 'PATCH').body).toEqual({
    expectedSetRevision: 4, expectedLineRevision: 2, expectedProductRevision: 7, expectedSupplierRevision: 2,
    changes: { add: [{ variantId: blueId, demandEach: 25 }], update: [{ selectionId: '507f1f77bcf86cd799439081', demandEach: 150 }] },
  })
})
