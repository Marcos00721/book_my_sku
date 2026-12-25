import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { mockGeography } from './helpers/geography'

// Client payment terms and tax, one-step create, list summaries, the optional
// relationship reason and the Files tab. Mocks follow the backend's main branch.
const org = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439021'
const newClientId = '507f1f77bcf86cd799439029'
const root = `/organizations/${org}/clients`
const path = `${root}/${clientId}`
const files = `${path}/files`
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const allGrants = ['clients.view', 'clients.add', 'clients.edit', 'contacts.view', 'contacts.add', 'contacts.edit', 'projects.view']

// The formats the backend lists, in its order: images, text and CSV work now; the rest are not checked yet.
const formats = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'ai', 'psd', 'eps', 'dst', 'emb', 'pes', 'pof', 'pxf', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'csv']
  .map(extension => {
    const available = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'txt', 'csv'].includes(extension)
    return { extension, availability: available ? 'available' : 'unavailable', reason: available ? null : 'VALIDATOR_REVIEW_REQUIRED' }
  })

const summary = (overrides = {}) => ({
  primaryContactName: null, activeContactCount: 0, contactsAvailability: 'available',
  openProjectCount: 0, projectsAvailability: 'available', accountManagerLabel: null, ...overrides,
})

function fileRecord(id, name, size, revision = 1, state = 'ready') {
  const extension = name.split('.').at(-1)
  const contentType = { png: 'image/png', txt: 'text/plain', csv: 'text/csv' }[extension]
  return { id, name, extension, contentType, size, sha256: 'a'.repeat(64), state, revision, createdAt: '2026-12-10T10:00:00.000Z', updatedAt: '2026-12-10T10:00:00.000Z' }
}

async function setup(page, { grants = allGrants, client: clientFields = {}, list, storage = 'configured', fileItems, failFirstUpload = false } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  const uploads = []
  let uploadFailed = false
  const state = {
    client: {
      _id: clientId, name: 'Acme Promotions', clientCode: 'CLI-001', status: 'active', __v: 4, createdAt: '2026-10-18T00:00:00Z',
      paymentTerms: { label: 'Net 45', days: 45 }, taxExempt: true, ...clientFields,
    },
    created: null,
    files: fileItems ?? [fileRecord('f1', 'logo.png', 120_000, 2), fileRecord('f2', 'brief.txt', 2_400)],
  }
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const current = url.pathname.replace('/api/v1', '')
    const method = request.method()
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    if (method !== 'GET' && !(current === files && method === 'POST')) {
      writes.push({ path: current, method, body: request.postDataJSON(), key: request.headers()['idempotency-key'] })
    }

    if (current === '/organizations') return reply({ items: [{ id: org, name: 'QA Studio', status: 'active' }], next: null })
    if (current.endsWith('/permissions')) return reply({ owner: false, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (current.endsWith('/access') && !current.startsWith(`${files}/`)) return reply({ state: 'normal', writesAllowed: true })
    if (current === root && method === 'POST') {
      const { contact, billingAddress, ...fields } = request.postDataJSON()
      state.created = { _id: newClientId, status: 'active', __v: 0, createdAt: '2026-12-19T10:00:00Z', paymentTerms: null, taxExempt: false, ...fields }
      return reply({
        ...state.created,
        contact: contact ? { _id: '507f1f77bcf86cd799439041', ...contact, active: true, __v: 0 } : null,
        billingAddress: billingAddress ? { id: '507f1f77bcf86cd799439051', revision: 0, active: true, ...billingAddress } : null,
        contactDefaults: { primaryContactId: contact ? '507f1f77bcf86cd799439041' : null, billingContactId: contact ? '507f1f77bcf86cd799439041' : null, clientVersion: 1 },
      }, 201)
    }
    if (current === root) return reply({ items: list ?? [{ ...state.client, summary: summary() }], next: null })
    if (current === `${root}/${newClientId}`) return reply(state.created)
    if (current === path && method === 'PATCH') {
      const { expectedVersion, ...changes } = request.postDataJSON()
      void expectedVersion
      Object.assign(state.client, changes, { __v: state.client.__v + 1 })
      return reply(state.client)
    }
    if (current === path) return reply(state.client)
    if (current === `${path}/management` && method === 'PATCH') return reply({ relationshipStatus: request.postDataJSON().relationshipStatus, clientVersion: state.client.__v + 1 })
    if (current === `${path}/management`) return reply({ relationshipStatus: 'customer', clientVersion: state.client.__v, accountManagerId: null, accountManager: null })

    // Files
    if (current === files && method === 'POST') {
      const headers = request.headers()
      uploads.push({ headers, bytes: request.postDataBuffer() })
      if (failFirstUpload && !uploadFailed) {
        uploadFailed = true
        return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Try again' } } })
      }
      const name = decodeURIComponent(headers['x-file-name'])
      const file = { ...fileRecord(`f${state.files.length + 10}`, name, Number(headers['x-file-size'])), sha256: headers['x-file-sha256'], contentType: headers['content-type'] }
      state.files.unshift(file)
      return reply({ file, currentState: 'ready' }, 201)
    }
    if (current === files) return reply({ items: state.files, next: null, formats, storageAvailability: storage })
    if (current.startsWith(`${files}/`)) {
      const [fileId, action] = current.slice(files.length + 1).split('/')
      const file = state.files.find(item => item.id === fileId)
      if (action === 'access') return reply({ url: `https://files.example.test/${fileId}?signature=abc`, expiresInSeconds: 300 })
      if (method === 'PATCH') {
        Object.assign(file, { name: request.postDataJSON().name, revision: file.revision + 1 })
        return reply({ file, currentState: 'ready' })
      }
      if (method === 'DELETE') {
        state.files = state.files.filter(item => item.id !== fileId)
        return reply({ file: { ...file, state: 'deleted' }, currentState: 'deleted' })
      }
    }
    return reply({ items: [], next: null })
  })
  await mockGeography(page)
  return { writes, uploads, state }
}

async function pick(scope, label, option) {
  await scope.getByRole('button', { name: label, exact: true }).click()
  await scope.getByRole('option', { name: option, exact: true }).click()
}

const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

for (const width of [375, 1440]) {
  test(`add client saves the contact, billing address, payment terms and tax in one request at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    const { writes } = await setup(page)
    await page.goto('/app/clients')
    await page.locator('.page-heading').getByRole('button', { name: 'Add client', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add client' })
    await dialog.getByRole('textbox', { name: 'Client name', exact: true }).fill('Northwind Traders')
    await dialog.getByRole('switch', { name: /^Main contact/ }).check()
    await dialog.getByRole('textbox', { name: 'Full name' }).fill('Dana Price')
    await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill('dana@northwind.test')
    await dialog.getByRole('switch', { name: /^Billing address/ }).check()
    await dialog.getByRole('textbox', { name: 'Address line 1' }).fill('500 Market St')
    await dialog.getByRole('textbox', { name: 'City' }).fill('Austin')
    await dialog.getByRole('textbox', { name: 'Postal code' }).fill('78701')
    await pick(dialog, 'State', 'Texas')
    await pick(dialog, 'Payment terms', 'Net 45')
    await expect(dialog.getByText('Invoices are due 45 days after the invoice date.')).toBeVisible()
    await dialog.getByRole('checkbox', { name: /^Tax exempt/ }).check()
    await dialog.getByRole('checkbox', { name: /^Tax exempt/ }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath(`add-client-${width}.png`) })
    const box = await dialog.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)

    await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
    await expect(page).toHaveURL(`/app/clients/${newClientId}`)
    // Everything goes in one request; nothing is saved separately afterwards.
    expect(writes).toHaveLength(1)
    expect(writes[0].key).toMatch(uuid)
    expect(writes[0].body).toEqual({
      name: 'Northwind Traders',
      paymentTerms: { label: 'Net 45', days: 45 },
      taxExempt: true,
      contact: { name: 'Dana Price', jobTitle: null, email: 'dana@northwind.test', phone: null },
      billingAddress: {
        label: 'Main office', companyName: 'Northwind Traders', usage: 'both',
        address: { line1: '500 Market St', line2: null, city: 'Austin', postalCode: '78701', country: 'US', stateCode: 'US-TX' },
      },
    })
    await expect(page.getByRole('heading', { name: 'Northwind Traders', level: 1 })).toBeVisible()
    await expect(page.locator('.record-facts > div').filter({ hasText: 'Payment terms' })).toContainText('Net 45')
    await expect(page.locator('.record-facts > div').filter({ hasText: 'Sales tax' })).toContainText('Tax exempt')
    expect(await noSideScroll(page)).toBe(true)
  })
}

test('a plain new client sends only its name', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto('/app/clients')
  await page.locator('.page-heading').getByRole('button', { name: 'Add client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add client' })
  await dialog.getByRole('textbox', { name: 'Client name', exact: true }).fill('Plain Co')
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${newClientId}`)
  expect(writes.map(item => item.body)).toEqual([{ name: 'Plain Co' }])
  await expect(page.locator('.record-facts > div').filter({ hasText: 'Payment terms' })).toContainText('Not set. Each quote and invoice gets its own terms.')
  await expect(page.locator('.record-facts > div').filter({ hasText: 'Sales tax' })).toContainText('Charged as usual')
})

test('without contact access, adding a client offers the billing address but not a contact', async ({ page }) => {
  const { writes } = await setup(page, { grants: ['clients.view', 'clients.add', 'clients.edit'] })
  await page.goto('/app/clients')
  await page.locator('.page-heading').getByRole('button', { name: 'Add client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add client' })
  await expect(dialog.getByRole('switch', { name: /^Main contact/ })).toHaveCount(0)
  await expect(dialog.getByRole('switch', { name: /^Billing address/ })).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Client name', exact: true }).fill('No Contacts Inc')
  await dialog.getByRole('button', { name: 'Add client', exact: true }).click()
  await expect(page).toHaveURL(`/app/clients/${newClientId}`)
  expect(writes[0].body).not.toHaveProperty('contact')
})

test('editing payment terms checks custom days and sends only what changed', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(`/app/clients/${clientId}`)
  await expect(page.getByText('Tax exempt', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Edit client', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit client' })
  await expect(dialog.getByRole('button', { name: 'Payment terms', exact: true })).toContainText('Net 45')
  await expect(dialog.getByRole('checkbox', { name: /^Tax exempt/ })).toBeChecked()

  await pick(dialog, 'Payment terms', 'Other terms…')
  await dialog.getByRole('textbox', { name: 'Terms as printed' }).fill('50% deposit, balance net 30')
  await dialog.getByRole('textbox', { name: 'Invoice due after (days)' }).fill('400')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog.getByText('Enter a whole number of days from 0 to 365.')).toBeVisible()
  expect(writes).toHaveLength(0)

  await dialog.getByRole('textbox', { name: 'Invoice due after (days)' }).fill('30')
  await dialog.getByRole('checkbox', { name: /^Tax exempt/ }).uncheck()
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes.map(item => item.body)).toEqual([
    { paymentTerms: { label: '50% deposit, balance net 30', days: 30 }, taxExempt: false, expectedVersion: 4 },
  ])
  const terms = page.locator('.record-facts > div').filter({ hasText: 'Payment terms' })
  await expect(terms).toContainText('50% deposit, balance net 30')
  await expect(terms).toContainText('Invoices are due 30 days after the invoice date.')
  await expect(page.locator('.record-facts > div').filter({ hasText: 'Sales tax' })).toContainText('Charged as usual')

  // Clearing the terms sends null.
  await page.getByRole('button', { name: 'Edit client', exact: true }).click()
  await pick(dialog, 'Payment terms', 'Not set')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes.at(-1).body).toEqual({ paymentTerms: null, expectedVersion: 5 })
})

test('changing the relationship works without a reason', async ({ page }) => {
  const { writes } = await setup(page)
  await page.goto(`/app/clients/${clientId}`)
  await page.getByRole('button', { name: 'Change relationship', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Change relationship' })
  await expect(dialog.getByRole('textbox', { name: /Why the change\?/ })).not.toHaveAttribute('aria-required', 'true')
  await dialog.getByRole('button', { name: 'Relationship', exact: true }).click()
  await dialog.getByRole('option', { name: /^Prospect/ }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toHaveLength(1)
  expect(writes[0].body).toEqual({ expectedVersion: 4, relationshipStatus: 'prospect', accountManagerId: null })
})

const listClients = [
  {
    _id: clientId, name: 'Acme Promotions', clientCode: 'CLI-001', status: 'active', __v: 1, createdAt: '2026-10-18T00:00:00Z',
    paymentTerms: { label: 'Net 30', days: 30 }, taxExempt: false,
    summary: summary({ primaryContactName: 'Alex Smith', activeContactCount: 3, openProjectCount: 2, accountManagerLabel: 'Jamie Fox' }),
  },
  {
    _id: '507f1f77bcf86cd799439022', name: 'Blue Harbor', status: 'active', __v: 1, createdAt: '2026-11-02T00:00:00Z',
    paymentTerms: null, taxExempt: true, summary: summary(),
  },
  {
    _id: '507f1f77bcf86cd799439023', name: 'Cedar Labs', status: 'active', __v: 1, createdAt: '2026-11-05T00:00:00Z',
    paymentTerms: null, taxExempt: false, summary: summary({ activeContactCount: 2, openProjectCount: 1 }),
  },
]
const rowOf = (page, name) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })

for (const width of [375, 1440]) {
  test(`the client list shows the main contact, manager and open projects at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await setup(page, { list: listClients })
    await page.goto('/app/clients')
    const acme = rowOf(page, 'Acme Promotions')
    if (width < 480) {
      // Phones only fit the client column, so the main contact sits under the name.
      await expect(page.getByRole('columnheader', { name: 'Main contact' })).toBeHidden()
      await expect(acme.locator('.client-list-phone-contact')).toHaveText('Alex Smith')
      await expect(acme.locator('.client-list-phone-contact')).toBeVisible()
    } else {
      await expect(page.getByRole('columnheader', { name: 'Main contact' })).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Open projects' })).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Account manager' })).toBeVisible()
      await expect(acme.getByRole('cell').nth(1)).toHaveText('Alex Smith+2 more')
      await expect(acme).toContainText('Jamie Fox')
      await expect(rowOf(page, 'Blue Harbor')).toContainText('No contacts yet')
      await expect(rowOf(page, 'Blue Harbor')).toContainText('Not assigned')
      await expect(rowOf(page, 'Cedar Labs')).toContainText('No primary contact')
      // The name column doesn't repeat the contact on wide screens.
      await expect(acme.locator('.client-list-phone-contact')).toBeHidden()
    }
    await page.screenshot({ path: testInfo.outputPath(`client-list-${width}.png`), fullPage: true })
    expect(await noSideScroll(page)).toBe(true)

    // Search also finds the main contact.
    await page.getByRole('searchbox', { name: 'Search clients' }).fill('alex')
    await expect(page.getByRole('link', { name: 'Acme Promotions', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Blue Harbor', exact: true })).toHaveCount(0)
  })
}

test('the client CSV has the summary, payment terms and tax columns', async ({ page }) => {
  await setup(page, { list: listClients })
  await page.goto('/app/clients')
  await expect(page.getByRole('link', { name: 'Acme Promotions', exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export/ }).click()
  const text = (await readFile(await (await download).path(), 'utf8')).replace(/^\uFEFF/, '')
  const [header, ...rows] = text.split('\r\n')
  expect(header).toBe('Client name,Client code,Account label,Industry,Website,Primary contact,Account manager,Contacts,Open projects,Payment terms,Tax exempt,Status,Added')
  expect(rows).toContain('Acme Promotions,CLI-001,,,,Alex Smith,Jamie Fox,3,2,Net 30,No,Active,2026-10-18')
  expect(rows).toContain('Blue Harbor,,,,,,,0,0,,Yes,Active,2026-11-02')
})

test('status pills count the clients for the search and keep the choice in the address', async ({ page }, testInfo) => {
  const archived = {
    _id: '507f1f77bcf86cd799439029', name: 'Cedar Old Office', status: 'archived', __v: 1, createdAt: '2026-09-01T00:00:00Z',
    paymentTerms: null, taxExempt: false, summary: summary(),
  }
  await setup(page, { list: [...listClients, archived] })
  await page.goto('/app/clients')
  const pill = label => page.getByRole('group', { name: 'Client status' }).getByRole('button', { name: new RegExp(`^${label}`) })
  // The list opens on Active, and each pill says how many it holds.
  await expect(pill('Active')).toHaveAttribute('aria-pressed', 'true')
  await expect(pill('All')).toContainText('4')
  await expect(pill('Active')).toContainText('3')
  await expect(pill('Archived')).toContainText('1')
  await expect(page.getByRole('link', { name: 'Cedar Old Office', exact: true })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('client-list-1280.png') })
  // On a phone the pills still fit without pushing the page sideways.
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(pill('Archived')).toBeVisible()
  expect(await noSideScroll(page)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('client-list-375.png'), fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })

  // The counts follow the search.
  await page.getByRole('searchbox', { name: 'Search clients' }).fill('cedar')
  await expect(pill('All')).toContainText('2')
  await expect(pill('Active')).toContainText('1')
  await expect(pill('Archived')).toContainText('1')

  await pill('Archived').click()
  await expect(page).toHaveURL(/status=archived/)
  await expect(page.getByRole('link', { name: 'Cedar Old Office', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Cedar Labs', exact: true })).toHaveCount(0)
  await page.reload()
  await expect(pill('Archived')).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Clear filters', exact: true }).first().click()
  await expect(pill('Active')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('link', { name: 'Cedar Labs', exact: true })).toBeVisible()
})

test('counts the viewer cannot see stay hidden in the list', async ({ page }) => {
  const hidden = listClients.map(client => ({
    ...client,
    summary: { ...client.summary, primaryContactName: null, activeContactCount: null, contactsAvailability: 'unavailable', openProjectCount: null, projectsAvailability: 'unavailable', accountManagerLabel: null },
  }))
  await setup(page, { list: hidden, grants: ['clients.view'] })
  await page.goto('/app/clients')
  await expect(page.getByRole('link', { name: 'Acme Promotions', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Main contact' })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Open projects' })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Account manager' })).toHaveCount(0)
})

// ---------- Files tab ----------

const filesPanel = page => page.getByRole('tabpanel', { name: 'Files', exact: true })
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')

async function openFiles(page) {
  await page.goto(`/app/clients/${clientId}`)
  await page.getByRole('tab', { name: 'Files', exact: true }).click()
  const panel = filesPanel(page)
  await expect(panel.getByRole('heading', { name: 'Files', exact: true })).toBeVisible()
  return panel
}

for (const width of [375, 1440]) {
  test(`files can be uploaded, renamed, opened and deleted at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    const { writes, uploads } = await setup(page)
    await context.route('https://files.example.test/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: png }))
    const panel = await openFiles(page)
    const list = panel.getByRole('list', { name: 'Client files' })
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await expect(list.getByRole('listitem').first()).toContainText('logo.png')
    await expect(list.getByRole('listitem').first()).toContainText('PNG · 120 KB · Added')
    await expect(panel.getByText('JPG, PNG, WebP, GIF, TXT or CSV · up to 25 MB each. AI, PSD, EPS or PDF files can’t be uploaded yet.')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`client-files-${width}.png`), fullPage: true })
    expect(await noSideScroll(page)).toBe(true)

    // Upload: the raw file with its name, size and SHA-256, plus a fresh key.
    await panel.locator('input[type="file"]').setInputFiles({ name: 'Northwind logo.png', mimeType: 'image/png', buffer: png })
    await expect(panel.getByRole('status').filter({ hasText: '1 file uploaded.' })).toBeVisible()
    await expect(list.getByRole('listitem')).toHaveCount(3)
    expect(uploads).toHaveLength(1)
    const sent = uploads[0]
    expect(sent.headers['content-type']).toBe('image/png')
    expect(sent.headers['x-file-name']).toBe('Northwind%20logo.png')
    expect(sent.headers['x-file-size']).toBe(String(png.length))
    expect(sent.headers['x-file-sha256']).toBe(createHash('sha256').update(png).digest('hex'))
    expect(sent.headers['idempotency-key']).toMatch(uuid)
    expect(Buffer.compare(sent.bytes, png)).toBe(0)

    // A type the server can't check yet is stopped before sending.
    await panel.locator('input[type="file"]').setInputFiles({ name: 'artwork.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
    const uploadsList = panel.getByRole('list', { name: 'Uploads' })
    await expect(uploadsList.getByRole('alert')).toHaveText('PDF files can’t be uploaded yet.')
    await expect(uploadsList.getByRole('button', { name: 'Try again' })).toHaveCount(0)
    await uploadsList.getByRole('button', { name: 'Dismiss artwork.pdf' }).click()
    await expect(uploadsList).toHaveCount(0)
    expect(uploads).toHaveLength(1)

    // Rename keeps the type at the end.
    await panel.getByRole('button', { name: 'Rename brief.txt' }).click()
    const rename = page.getByRole('dialog', { name: 'Rename file' })
    await expect(rename.getByRole('textbox', { name: 'File name' })).toHaveValue('brief')
    await rename.getByRole('textbox', { name: 'File name' }).fill('Event brief')
    await rename.getByRole('button', { name: 'Rename', exact: true }).click()
    await expect(rename).toHaveCount(0)
    await expect(panel.getByRole('status').filter({ hasText: 'Renamed to “Event brief.txt”.' })).toBeVisible()
    const renameWrite = writes.find(item => item.method === 'PATCH')
    expect(renameWrite).toMatchObject({ path: `${files}/f2`, body: { name: 'Event brief.txt', expectedRevision: 1 } })

    // Open goes to the private link in a new tab, so the app stays open.
    const popup = page.waitForEvent('popup')
    await panel.getByRole('button', { name: 'Open logo.png' }).click()
    const tab = await popup
    await tab.waitForURL('https://files.example.test/f1?signature=abc')
    await tab.close()
    await expect(page).toHaveURL(`/app/clients/${clientId}?tab=files`)

    // Delete asks first and sends the file's revision.
    await panel.getByRole('button', { name: 'Delete logo.png' }).click()
    await page.getByRole('dialog', { name: 'Delete this file?' }).getByRole('button', { name: 'Delete file' }).click()
    await expect(panel.getByRole('status').filter({ hasText: '“logo.png” deleted.' })).toBeVisible()
    const deleteWrite = writes.find(item => item.method === 'DELETE')
    expect(deleteWrite).toMatchObject({ path: `${files}/f1`, body: { expectedRevision: 2 } })
    expect(deleteWrite.key).toMatch(uuid)
    await expect(list.getByRole('listitem')).toHaveCount(2)
  })
}

test('a failed upload can be tried again with the same key', async ({ page }) => {
  const { uploads } = await setup(page, { failFirstUpload: true })
  const panel = await openFiles(page)
  await panel.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Pantone 286 C') })
  const queue = panel.getByRole('list', { name: 'Uploads' })
  await expect(queue.getByRole('alert')).toBeVisible()
  await queue.getByRole('button', { name: 'Try again' }).click()
  await expect(panel.getByRole('status').filter({ hasText: '1 file uploaded.' })).toBeVisible()
  expect(uploads).toHaveLength(2)
  expect(uploads[1].headers['idempotency-key']).toBe(uploads[0].headers['idempotency-key'])
  expect(uploads[1].headers['content-type']).toBe('text/plain')
})

test('without file storage the tab explains why nothing can be uploaded', async ({ page }) => {
  await setup(page, { storage: 'unavailable', fileItems: [] })
  const panel = await openFiles(page)
  await expect(panel.getByText('File storage isn’t set up for your workspace yet, so files can’t be uploaded. Ask your workspace owner.')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Upload files' })).toHaveCount(0)
  await expect(panel.getByText('Files can be added once file storage is set up.')).toBeVisible()
})

test('an archived client’s files can be opened but not changed', async ({ page }) => {
  await setup(page, { client: { status: 'archived' } })
  const panel = await openFiles(page)
  await expect(panel.getByText('This client is archived, so files can be opened but not changed.')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Open logo.png' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /^(Rename|Delete) / })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Upload files' })).toHaveCount(0)
})
