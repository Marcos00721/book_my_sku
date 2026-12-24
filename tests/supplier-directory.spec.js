import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const root = `/organizations/${org}/suppliers`
const acmeId = '507f1f77bcf86cd799439101'
const printId = '507f1f77bcf86cd799439102'
const oldId = '507f1f77bcf86cd799439103'
const danaId = '507f1f77bcf86cd799439201'
const officeId = '507f1f77bcf86cd799439301'

const emptyDefaults = revision => ({
  revision, primaryContactId: null, orderingAddressId: null, shipFromAddressId: null, returnsAddressId: null, receivingAddressId: null,
})

// The server's defaults summary (#608): the chosen records and whether purchase orders can go out.
function summaryFor(state, id) {
  const supplier = state.suppliers.find(item => item._id === id)
  const defaults = state.defaults[id]
  const contact = (state.contacts[id] || []).find(item => item._id === defaults.primaryContactId) || null
  const slot = field => {
    const address = (state.addresses[id] || []).find(item => item._id === defaults[field]) || null
    return address ? { state: 'selected', reasonCode: null, record: address } : { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null }
  }
  return {
    version: 1, defaults, supplierRevision: supplier.revision, supplierStatus: supplier.status,
    selected: {
      primaryContact: contact ? { state: 'selected', reasonCode: null, record: contact } : { state: 'unset', reasonCode: null, record: null },
      ordering: slot('orderingAddressId'), ship_from: slot('shipFromAddressId'), returns: slot('returnsAddressId'), receiving: slot('receivingAddressId'),
    },
    recipientReadiness: contact?.email
      ? { version: 1, eligible: true, reasonCode: null }
      : { version: 1, eligible: false, reasonCode: contact ? 'SUPPLIER_CONTACT_EMAIL_INVALID' : 'SUPPLIER_PRIMARY_CONTACT_REQUIRED' },
  }
}

// One workspace with three suppliers. Writes change the state, like the server.
async function setup(page) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const state = {
    writes: [],
    listQueries: [],
    tags: [],
    suppliers: [
      { _id: acmeId, organizationId: org, name: 'Acme Supply', supplierCode: 'SUP-000001', capabilities: ['supplier'], status: 'active', revision: 1,
        website: 'https://www.acme.com', email: 'orders@acme.com', phone: '5551234567', accountNumber: null, createdAt: '2026-11-01T00:00:00.000Z' },
      { _id: printId, organizationId: org, name: 'Print Partner', supplierCode: 'SUP-000002', capabilities: ['decorator'], status: 'active', revision: 2,
        website: null, email: null, phone: '+44 20 7946 0958', accountNumber: null, createdAt: '2026-12-01T00:00:00.000Z' },
      { _id: oldId, organizationId: org, name: 'Old Mills', supplierCode: 'SUP-000003', capabilities: ['supplier'], status: 'archived', revision: 3,
        website: null, email: null, phone: null, accountNumber: null, createdAt: '2026-10-01T00:00:00.000Z' },
    ],
    contacts: {
      [acmeId]: [{ _id: danaId, name: 'Dana Lee', jobTitle: 'Account manager', email: 'dana@acme.com', phone: null, purposes: ['ordering'], status: 'active', revision: 2 }],
    },
    addresses: {
      [acmeId]: [{
        _id: officeId, label: 'Head office', purposes: ['ordering'], status: 'active', revision: 5,
        address: { line1: '1 Main St', line2: null, city: 'Austin', region: 'Texas', stateCode: 'US-TX', postalCode: '78701', country: 'US' },
        readiness: { complete: true, missingFields: [], purposes: { ordering: { eligible: true, complete: true, missingFields: [] } } },
      }],
    },
    defaults: { [acmeId]: emptyDefaults(7), [printId]: emptyDefaults(0), [oldId]: emptyDefaults(0) },
  }
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    if (method !== 'GET') state.writes.push({ method, path, body: request.postDataJSON() })
    if (path === '/organizations') return reply({ items: [{ id: org, name: 'Acme Studio', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) {
      return reply({ owner: true, grants: ['suppliers.view', 'suppliers.add', 'suppliers.edit', 'suppliers.delete'].map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    }
    if (path.endsWith('/access')) return reply({ state: 'normal', writesAllowed: true })
    if (path === '/reference/countries') return reply({ version: '2026-10-21.1', countries: [{ code: 'US', name: 'United States' }] })
    // The list is searched, filtered and counted by the server (#610).
    if (path === root && method === 'GET') {
      const query = new URL(request.url()).searchParams
      state.listQueries.push(query.toString())
      const search = (query.get('search') || '').toLowerCase()
      const status = query.get('status') || 'active'
      const capability = query.get('capability')
      const tags = query.getAll('tagId')
      const scope = state.suppliers.filter(item =>
        (!search || [item.name, item.supplierCode, item.email].some(value => (value || '').toLowerCase().includes(search))) &&
        (!capability || item.capabilities.includes(capability)) &&
        tags.every(tag => (item.tagIds || []).includes(tag)))
      const counts = {
        availability: 'available', exact: true, all: scope.length,
        active: scope.filter(item => item.status === 'active').length,
        archived: scope.filter(item => item.status === 'archived').length,
      }
      const items = scope.filter(item => status === 'all' || item.status === status).sort((a, b) => a.name.localeCompare(b.name))
      return reply({ items, next: null, counts, consistency: 'snapshot_per_response' })
    }
    if (path === `${root}/tag-options`) return reply({ items: state.tags, next: null })
    const match = path.match(/^\/organizations\/[^/]+\/suppliers\/([^/]+)(?:\/(.*))?$/)
    if (!match) return reply({ items: [], next: null })
    const [, id, rest = ''] = match
    const supplier = state.suppliers.find(item => item._id === id)
    if (!supplier) return reply({ items: [], next: null })
    if (!rest && method === 'GET') return reply(supplier)
    if (!rest && method === 'PATCH') {
      const { expectedRevision, ...fields } = request.postDataJSON()
      Object.assign(supplier, fields, { revision: expectedRevision + 1 })
      return reply(supplier)
    }
    if (rest === 'archive' || rest === 'restore') {
      Object.assign(supplier, { status: rest === 'archive' ? 'archived' : 'active', revision: supplier.revision + 1 })
      return reply(supplier)
    }
    if (rest === 'defaults' && method === 'GET') return reply(summaryFor(state, id))
    if (rest === 'defaults' && method === 'PUT') {
      const { expectedRevision, primaryContact, ...purposes } = request.postDataJSON()
      const next = { ...state.defaults[id], revision: expectedRevision + 1 }
      if (primaryContact !== undefined) next.primaryContactId = primaryContact?.id ?? null
      const fields = { ordering: 'orderingAddressId', ship_from: 'shipFromAddressId', returns: 'returnsAddressId', receiving: 'receivingAddressId' }
      for (const [key, pointer] of Object.entries(purposes)) next[fields[key]] = pointer?.id ?? null
      state.defaults[id] = next
      return reply({ defaults: next, supplierRevision: supplier.revision })
    }
    if (rest === 'contacts' && method === 'GET') return reply({ items: state.contacts[id] || [], next: null })
    if (rest === 'addresses' && method === 'GET') return reply({ items: state.addresses[id] || [], next: null })
    if (rest === 'contacts' && method === 'POST') {
      const { setDefaults, ...fields } = request.postDataJSON()
      const contact = { ...fields, _id: '507f1f77bcf86cd799439299', status: 'active', revision: 0 }
      state.contacts[id] = [...(state.contacts[id] || []), contact]
      if (setDefaults?.primaryContact) state.defaults[id] = { ...state.defaults[id], primaryContactId: contact._id, revision: state.defaults[id].revision + 1 }
      return reply({ contact, defaults: state.defaults[id], supplierRevision: supplier.revision }, 201)
    }
    return reply({ items: [], next: null })
  })
  return state
}

const supplierLink = (page, name) => page.getByRole('link', { name, exact: true })
const statusPill = (page, label) => page.getByRole('group', { name: 'Supplier status' }).getByRole('button', { name: new RegExp(`^${label}`) })

test('supplier list searches anywhere, keeps its filters in the URL and exports what it shows', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/app/suppliers')
  await expect(supplierLink(page, 'Acme Supply')).toBeVisible()
  await expect(supplierLink(page, 'Print Partner')).toBeVisible()
  await expect(supplierLink(page, 'Old Mills')).toHaveCount(0)
  // Each status pill counts its suppliers; the list opens on Active.
  await expect(statusPill(page, 'Active')).toHaveAttribute('aria-pressed', 'true')
  await expect(statusPill(page, 'All')).toContainText('3')
  await expect(statusPill(page, 'Active')).toContainText('2')
  await expect(statusPill(page, 'Archived')).toContainText('1')

  const search = page.getByRole('searchbox', { name: 'Search suppliers' })
  // The server searches anywhere in the name, code and email.
  await search.fill('supply')
  await expect(supplierLink(page, 'Acme Supply')).toBeVisible()
  await expect(supplierLink(page, 'Print Partner')).toHaveCount(0)
  expect(state.listQueries.at(-1)).toContain('searchBy=any')
  expect(state.listQueries.at(-1)).toContain('search=supply')
  await search.fill('acme.com')
  await expect(supplierLink(page, 'Acme Supply')).toBeVisible()
  await search.fill('000002')
  await expect(supplierLink(page, 'Print Partner')).toBeVisible()
  await expect(supplierLink(page, 'Acme Supply')).toHaveCount(0)
  await expect(page).toHaveURL(/q=000002/)
  await search.fill('nothing like this')
  await expect(page.getByRole('heading', { name: 'No suppliers match “nothing like this”' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add “nothing like this”', exact: true })).toBeVisible()
  await search.fill('')

  await page.getByRole('button', { name: 'Type', exact: true }).click()
  await page.getByRole('option', { name: 'Decorator', exact: true }).click()
  await expect(page).toHaveURL(/type=decorator/)
  await expect(statusPill(page, 'Active')).toContainText('1')
  await expect(supplierLink(page, 'Acme Supply')).toHaveCount(0)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('Supplier name,Supplier code,Type')
  expect(csv).toContain('Print Partner,SUP-000002,Decorator')
  expect(csv).not.toContain('Acme Supply')

  // Back from a supplier returns to the same filtered list.
  await supplierLink(page, 'Print Partner').click()
  await expect(page.getByRole('heading', { name: 'Print Partner', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to suppliers', exact: true }).click()
  await expect(page).toHaveURL(/type=decorator/)
  await expect(supplierLink(page, 'Acme Supply')).toHaveCount(0)

  await page.getByRole('button', { name: 'Clear filters', exact: true }).first().click()
  await statusPill(page, 'All').click()
  await expect(page).toHaveURL(/status=all/)
  await expect(supplierLink(page, 'Old Mills')).toBeVisible()
})

test('the overview says what orders still need, and the primary contact and default address are one click', async ({ page }) => {
  const state = await setup(page)
  await page.goto(`/app/suppliers/${acmeId}`)
  const readiness = page.getByRole('region', { name: 'Get ready to order' })
  await expect(readiness).toContainText('0 of 2 done')
  await readiness.getByRole('button', { name: 'Choose a contact', exact: true }).click()
  await expect(page).toHaveURL(/tab=contacts/)
  await page.getByRole('button', { name: 'Make Dana Lee the primary contact', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Dana Lee is now the primary contact' })).toBeVisible()
  expect(state.writes.at(-1)).toEqual({
    method: 'PUT', path: `${root}/${acmeId}/defaults`,
    body: { expectedRevision: 7, primaryContact: { id: danaId, expectedRevision: 2 } },
  })
  await expect(page.getByRole('button', { name: 'Remove Dana Lee as the primary contact', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('tab', { name: 'Addresses', exact: true }).click()
  await page.getByRole('button', { name: 'Make Head office the default ordering address', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Head office is now the default ordering address' })).toBeVisible()
  expect(state.writes.at(-1).body).toEqual({ expectedRevision: 8, ordering: { id: officeId, expectedRevision: 5 } })

  // Archiving the default asks first and says what is cleared.
  await page.getByRole('button', { name: 'Archive Head office', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Archive address?' })).toContainText('It is the default ordering address')
  await page.getByRole('dialog', { name: 'Archive address?' }).getByRole('button', { name: 'Cancel', exact: true }).click()

  await page.getByRole('tab', { name: 'Overview', exact: true }).click()
  await expect(readiness).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Primary contact' })).toContainText('dana@acme.com')
  await expect(page.getByRole('region', { name: 'Default addresses' })).toContainText('1 Main St')

  // History opens in a window, like on a product: there is no Activity tab.
  await expect(page.getByRole('tab', { name: 'Activity', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'View history', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'History' })).toContainText('No recorded activity')
})

test('a decorator also needs a receiving address, and "Add a contact" makes the first contact primary', async ({ page }) => {
  const state = await setup(page)
  await page.goto(`/app/suppliers/${printId}`)
  const readiness = page.getByRole('region', { name: 'Get ready to order' })
  await expect(readiness).toContainText('0 of 3 done')
  await expect(readiness).toContainText('Receiving address')

  await readiness.locator('li').filter({ hasText: 'Receiving address' }).getByRole('button', { name: 'Add an address', exact: true }).click()
  await expect(page).toHaveURL(/tab=addresses&add=receiving|add=receiving&tab=addresses/)
  let dialog = page.getByRole('dialog', { name: 'Add address' })
  await expect(dialog.getByRole('list', { name: 'Selected Address purposes' }).getByRole('listitem')).toHaveCount(1)
  await expect(dialog.getByRole('list', { name: 'Selected Address purposes' })).toContainText('Receiving')
  await expect(dialog.getByRole('checkbox', { name: /^Receiving/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click()
  await expect(page).not.toHaveURL(/add=/)

  await page.getByRole('tab', { name: 'Overview', exact: true }).click()
  await readiness.getByRole('button', { name: 'Add a contact', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Add contact' })
  await expect(dialog.getByRole('checkbox', { name: /^Primary contact/ })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Sam Print')
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill('sam@print.co.uk')
  await dialog.getByRole('textbox', { name: 'Phone', exact: true }).fill('+44 20 7946 0000')
  await dialog.getByRole('button', { name: 'Add contact', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(state.writes.at(-1).body).toMatchObject({
    name: 'Sam Print', email: 'sam@print.co.uk', setDefaults: { expectedRevision: 0, primaryContact: true },
  })
  expect(state.writes.at(-1).body.phone).toMatch(/^\+44/)
})

test('archiving updates the list without a refresh, and editing first never hides the other suppliers', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/app/suppliers')
  await supplierLink(page, 'Acme Supply').click()
  await page.getByRole('button', { name: 'Archive supplier', exact: true }).click()
  await page.getByRole('dialog', { name: 'Archive supplier?' }).getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(page.getByText('This supplier is archived.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restore supplier', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to suppliers', exact: true }).click()
  await expect(supplierLink(page, 'Print Partner')).toBeVisible()
  await expect(supplierLink(page, 'Acme Supply')).toHaveCount(0)

  // Open a supplier straight from its link, edit it, then go to the list: every supplier is there.
  await page.goto(`/app/suppliers/${printId}`)
  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit supplier' })
  await dialog.getByRole('textbox', { name: 'Website', exact: true }).fill('printpartner.co.uk')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(state.writes.at(-1).body).toEqual({ website: 'https://printpartner.co.uk', expectedRevision: 2 })
  await expect(page.getByText('Changes saved.')).toBeVisible()
  await page.getByRole('link', { name: 'Back to suppliers', exact: true }).click()
  await statusPill(page, 'All').click()
  await expect(supplierLink(page, 'Old Mills')).toBeVisible()
  await expect(supplierLink(page, 'Print Partner')).toBeVisible()

  // Saving with nothing changed just closes the window.
  await supplierLink(page, 'Print Partner').click()
  const writes = state.writes.length
  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  await page.getByRole('dialog', { name: 'Edit supplier' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Edit supplier' })).toHaveCount(0)
  expect(state.writes).toHaveLength(writes)
})
