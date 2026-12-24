import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const root = `/organizations/${org}/suppliers`
const acmeId = '507f1f77bcf86cd799439101'
const apparelTag = '507f1f77bcf86cd799439701'
const localTag = '507f1f77bcf86cd799439702'
const batchId = '507f1f77bcf86cd799439801'
const digest = character => character.repeat(64)

// One supplier, two tags, a Files list and a CSV import. Writes change the state, like the server.
async function setup(page, { grants = ['suppliers.view', 'suppliers.add', 'suppliers.edit', 'suppliers.delete'] } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const state = {
    writes: [],
    listQueries: [],
    files: [{ id: '507f1f77bcf86cd799439601', name: 'price-list.pdf', extension: 'pdf', contentType: 'application/pdf', size: 120000, state: 'ready', revision: 0, createdAt: '2026-12-01T00:00:00.000Z' }],
    supplier: {
      _id: acmeId, organizationId: org, name: 'Acme Supply', supplierCode: 'SUP-000001', capabilities: ['supplier'], status: 'active', revision: 4,
      website: null, email: 'orders@acme.com', phone: null, accountNumber: null, createdAt: '2026-11-01T00:00:00.000Z',
      tagIds: [localTag], tags: [{ id: localTag, label: 'Local', status: 'archived', revision: 2, availability: 'available' }],
      paymentTerms: null, orderTerms: null, supportsProofHold: null, fobPoint: null, preferredCarrierService: null,
      portalUrl: null, portalUsername: null,
      sections: { purchaseOrders: { availability: 'permission_scoped', reason: null, endpoint: '/reports/purchase-orders', query: { supplierId: acmeId } } },
    },
    batch: null,
    rows: [],
    commits: 0,
  }
  const tagLabels = { [apparelTag]: 'Apparel', [localTag]: 'Local' }
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const method = request.method()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const json = () => { try { return request.postDataJSON() } catch { return null } }
    if (method !== 'GET') state.writes.push({ method, path, body: json(), key: request.headers()['idempotency-key'] })
    if (path === '/organizations') return reply({ items: [{ id: org, name: 'Acme Studio', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: false, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path === `/organizations/${org}/access`) return reply({ state: 'normal', writesAllowed: true })
    if (path === '/reference/countries') return reply({ version: '1', countries: [{ code: 'US', name: 'United States' }] })
    if (path === root && method === 'GET') {
      state.listQueries.push(url.searchParams.toString())
      // Counts the server could not finish are "unavailable", never zero.
      return reply({ items: [state.supplier], next: null, counts: { availability: 'unavailable' }, consistency: 'snapshot_per_response' })
    }
    if (path === `${root}/tag-options`) return reply({ items: [{ id: apparelTag, label: 'Apparel', status: 'active', revision: 1 }], next: null })
    // CSV import (#624).
    if (path === `${root}/imports/template`) {
      return route.fulfill({ body: 'name,capabilities,website\r\n', contentType: 'text/csv', headers: { 'Content-Disposition': 'attachment; filename="supplier-import-v1.csv"' } })
    }
    if (path === `${root}/imports/preview` && method === 'POST') {
      state.preview = { type: request.headers()['content-type'], body: request.postData() }
      state.batch = { id: batchId, revision: 0, planDigest: digest('a'), state: 'review', expiresAt: '2026-12-24T10:10:00.000Z', total: 3, unreviewed: 3, created: 0, skipped: 0, needsReview: 0, failed: 0, remaining: 3 }
      state.rows = [
        { ordinal: 1, rowDigest: digest('1'), issues: [], input: { supplier: { name: 'Northwind', capabilities: ['supplier'] }, primaryContact: false }, duplicates: { advisory: true, items: [], count: 0, hasMore: false, digest: digest('b') }, decision: null, state: 'pending', supplierId: null, errorCode: null },
        { ordinal: 2, rowDigest: digest('2'), issues: [], input: { supplier: { name: 'Acme Supply', capabilities: ['supplier'] }, primaryContact: false }, duplicates: { advisory: true, items: [{ id: acmeId, name: 'Acme Supply', revision: 4, status: 'active' }], count: 1, hasMore: false, digest: digest('c') }, decision: null, state: 'pending', supplierId: null, errorCode: null },
        { ordinal: 3, rowDigest: digest('3'), issues: [{ field: 'supplier.name', code: 'too_small' }], input: null, duplicates: null, decision: null, state: 'pending', supplierId: null, errorCode: null },
      ]
      return reply(state.batch, 201)
    }
    if (path === `${root}/imports/${batchId}` && method === 'GET') return reply({ batch: state.batch, items: state.rows, next: null })
    const decision = path.match(/\/imports\/[a-f0-9]{24}\/rows\/(\d+)$/)
    if (decision && method === 'PATCH') {
      const body = request.postDataJSON()
      expect(body.expectedRevision).toBe(state.batch.revision)
      const row = state.rows.find(item => item.ordinal === Number(decision[1]))
      row.decision = body.action
      state.batch = { ...state.batch, revision: state.batch.revision + 1, unreviewed: state.batch.unreviewed - 1, planDigest: digest(String(state.batch.revision + 1)) }
      return reply({ batch: state.batch, row, needsDecision: false })
    }
    if (path === `${root}/imports/${batchId}/commit` && method === 'POST') {
      state.commits += 1
      // The first answer says work remains (202); the same key and body continue it.
      if (state.commits === 1) {
        state.batch = { ...state.batch, state: 'admitted', created: 1, skipped: 1 }
        return reply(state.batch, 202)
      }
      state.batch = { ...state.batch, state: 'complete', created: 2, skipped: 1, remaining: 0 }
      state.rows = state.rows.map(row => (row.decision === 'create'
        ? { ...row, state: 'created', supplierId: `507f1f77bcf86cd79943990${row.ordinal}` }
        : { ...row, state: 'skipped' }))
      return reply(state.batch)
    }
    // Supplier detail, files and defaults.
    if (path === `${root}/${acmeId}` && method === 'GET') return reply(state.supplier)
    if (path === `${root}/${acmeId}` && method === 'PATCH') {
      const { expectedRevision, ...fields } = request.postDataJSON()
      Object.assign(state.supplier, fields, { revision: expectedRevision + 1 })
      if (fields.tagIds) state.supplier.tags = fields.tagIds.map(id => ({ id, label: tagLabels[id], status: id === localTag ? 'archived' : 'active', revision: 1, availability: 'available' }))
      return reply(state.supplier)
    }
    if (path === `${root}/${acmeId}/files` && method === 'GET') {
      return reply({ items: state.files, next: null, formats: ['jpg', 'png', 'txt', 'csv', 'pdf'].map(extension => ({ extension, availability: 'available' })), storageAvailability: 'configured' })
    }
    if (path === `${root}/${acmeId}/files` && method === 'POST') {
      const file = { id: '507f1f77bcf86cd799439602', name: decodeURIComponent(request.headers()['x-file-name']), extension: 'pdf', contentType: request.headers()['content-type'], size: Number(request.headers()['x-file-size']), state: 'ready', revision: 0, createdAt: '2026-12-24T00:00:00.000Z' }
      state.files = [...state.files, file]
      return reply({ file, currentState: 'ready' }, 201)
    }
    if (path === `${root}/${acmeId}/defaults`) {
      return reply({
        version: 1, defaults: { primaryContactId: null, orderingAddressId: null, shipFromAddressId: null, returnsAddressId: null, receivingAddressId: null, revision: 0 },
        supplierRevision: state.supplier.revision, supplierStatus: 'active',
        selected: {
          primaryContact: { state: 'unset', reasonCode: null, record: null },
          ordering: { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null },
          ship_from: { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null },
          returns: { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null },
          receiving: { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null },
        },
        recipientReadiness: { version: 1, eligible: false, reasonCode: 'SUPPLIER_PRIMARY_CONTACT_REQUIRED' },
      })
    }
    return reply({ items: [], next: null })
  })
  return state
}

test('tags, buying preferences and the ordering portal save with the supplier and show on its overview', async ({ page }) => {
  const state = await setup(page)
  await page.goto(`/app/suppliers/${acmeId}`)
  const details = page.getByRole('region', { name: 'Business details' })
  await expect(details).toContainText('Local (archived)')
  await expect(page.getByRole('region', { name: 'Buying preferences' })).toContainText('No payment terms or order conditions yet')
  await expect(page.getByRole('link', { name: 'See purchase orders to Acme Supply' })).toHaveAttribute('href', `/app/reports/purchase-orders?supplier=${acmeId}`)

  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit supplier' })
  // The archived tag stays chosen; only active tags can be added.
  await dialog.getByRole('button', { name: /^Tags/ }).click()
  await page.getByRole('option', { name: 'Apparel', exact: true }).click()
  await dialog.getByRole('button', { name: /^Tags/ }).press('Escape')
  await dialog.getByRole('button', { name: /^Payment terms/ }).click()
  await page.getByRole('option', { name: 'Net 30', exact: true }).click()
  await dialog.getByRole('button', { name: /^Holds orders for proof approval/ }).click()
  await page.getByRole('option', { name: 'Yes', exact: true }).click()
  await dialog.getByRole('textbox', { name: 'FOB point', exact: true }).fill('Supplier dock')
  await dialog.getByRole('textbox', { name: 'Order conditions', exact: true }).fill('No substitutions')
  await expect(dialog.getByText('No password is saved here.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Portal link', exact: true }).fill('orders.acme.com/login?token=abc')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByText('Remove the password or token from this link.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Portal link', exact: true }).fill('orders.acme.com')
  await dialog.getByRole('textbox', { name: 'Username', exact: true }).fill('buyer@studio')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  expect(state.writes.at(-1).body).toEqual({
    expectedRevision: 4,
    tagIds: [apparelTag, localTag].sort(),
    paymentTerms: { label: 'Net 30', days: 30 },
    supportsProofHold: true,
    fobPoint: 'Supplier dock',
    orderTerms: 'No substitutions',
    portalUrl: 'https://orders.acme.com',
    portalUsername: 'buyer@studio',
  })
  const preferences = page.getByRole('region', { name: 'Buying preferences' })
  await expect(preferences).toContainText('Net 30')
  await expect(preferences).toContainText('Supplier dock')
  await expect(preferences).toContainText('No substitutions')
  await expect(details).toContainText('Apparel')
  await expect(details.getByRole('link', { name: /orders\.acme\.com/ })).toHaveAttribute('href', 'https://orders.acme.com')
  await expect(details).toContainText('Username: buyer@studio')
})

test('the supplier list asks the server to filter by tag and never shows unknown counts as zero', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/app/suppliers')
  await expect(page.getByRole('link', { name: 'Acme Supply', exact: true })).toBeVisible()
  const active = page.getByRole('group', { name: 'Supplier status' }).getByRole('button', { name: /^Active/ })
  await expect(active).toHaveText('Active')
  await page.getByRole('button', { name: /^Tags/ }).click()
  await page.getByRole('option', { name: 'Apparel', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`tags=${apparelTag}`))
  await expect.poll(() => state.listQueries.at(-1)).toContain(`tagId=${apparelTag}`)
  expect(state.listQueries.at(-1)).toContain('status=active')
})

test('supplier files list, upload and open like client files', async ({ page }) => {
  const state = await setup(page)
  await page.goto(`/app/suppliers/${acmeId}?tab=files`)
  const files = page.getByRole('list', { name: 'Supplier files' })
  await expect(files).toContainText('price-list.pdf')
  await page.locator('input[type="file"]').setInputFiles({ name: 'catalog.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') })
  await expect(files).toContainText('catalog.pdf')
  const upload = state.writes.find(write => write.method === 'POST' && write.path === `${root}/${acmeId}/files`)
  expect(upload.key).toMatch(/^[0-9a-f-]{36}$/i)
})

test('a CSV import checks the file, asks about matches, and creates the ready rows in one go', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/app/suppliers')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import suppliers' })
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download template', exact: true }).click()
  expect((await download).suggestedFilename()).toBe('supplier-import-v1.csv')

  await dialog.locator('input[type="file"]').setInputFiles({ name: 'suppliers.csv', mimeType: 'text/csv', buffer: Buffer.from('name,capabilities\r\nNorthwind,supplier\r\n') })
  await expect(dialog).toContainText('1 ready to add')
  await expect(dialog).toContainText('1 look like suppliers you already have')
  await expect(dialog).toContainText('1 with problems (skipped)')
  expect(state.preview.type).toMatch(/^text\/csv/)
  await expect(dialog).toContainText('Name: required.')

  // A match needs a choice before anything is created.
  const add = dialog.getByRole('button', { name: 'Add 1 supplier', exact: true })
  await expect(add).toBeDisabled()
  await dialog.getByRole('group', { name: /Row 2/ }).getByRole('button', { name: 'Add anyway', exact: true }).click()
  await dialog.getByRole('button', { name: 'Add 2 suppliers', exact: true }).click()
  await expect(dialog).toContainText('2 suppliers added. 1 skipped.')

  const decisions = state.writes.filter(write => write.method === 'PATCH').map(write => write.body)
  expect(decisions).toEqual([
    { expectedRevision: 0, action: 'create', evidenceDigest: digest('b'), acknowledgeDuplicates: false },
    { expectedRevision: 1, action: 'create', evidenceDigest: digest('c'), acknowledgeDuplicates: true },
    { expectedRevision: 2, action: 'skip' },
  ])
  const commits = state.writes.filter(write => write.path.endsWith('/commit'))
  expect(commits).toHaveLength(2)
  expect(commits[1]).toEqual(commits[0])
  expect(commits[0].body).toEqual({ expectedRevision: 3, planDigest: digest('3') })
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})
