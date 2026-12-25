import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { mockGeography } from './helpers/geography'

const org = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439021'
const base = `/organizations/${org}/clients/${clientId}`
const addressId = '507f1f77bcf86cd799439031'

// Addresses open as a table; most checks here read the cards, so they ask for that view.
async function setup(page, { editable = true, archived = false, search = '', view = 'cards' } = {}) {
  await mockSignedIn(page)
  if (view) await page.addInitScript(value => { localStorage.setItem('client-addresses-view', value) }, view)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  const queries = []
  const client = { _id: clientId, name: 'Acme Promotions', status: archived ? 'archived' : 'active', __v: 2, defaultBillingAddressId: addressId, defaultShippingAddressId: null }
  const addresses = [
    { id: addressId, label: 'Head office', companyName: 'Acme Promotions', usage: 'both', active: true, revision: 4, readiness: { complete: true }, address: { line1: '123 Test Street', line2: 'Suite 4', city: 'Austin', region: 'Texas', postalCode: '78701', country: 'US', stateCode: 'US-TX' } },
    { id: 'draft', label: 'Warehouse', usage: 'shipping', active: true, revision: 1, readiness: { complete: false, missingFields: ['companyName', 'address.postalCode'] }, address: { line1: '12 Supply Road', city: 'Jaipur', country: 'IN' } },
    { id: 'extra', label: 'Branch office', companyName: 'Acme', usage: 'billing', active: true, revision: 1, address: { line1: '45 Street', city: 'Austin', country: 'US', stateCode: 'US-TX', postalCode: '78701' } },
    { id: 'inactive', label: 'Old office', companyName: 'Acme', usage: 'billing', active: false, revision: 2, address: { line1: '98 Old Road', city: 'Austin', country: 'US', stateCode: 'US-TX', postalCode: '78701' } },
  ]
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const method = request.method()
    if (method !== 'GET') writes.push({ path, method, body: request.postDataJSON() })
    let data = { items: [], next: null }
    if (path === '/organizations') data = { items: [{ id: org, name: 'QA Studio', status: 'active' }] }
    else if (path.endsWith('/permissions')) data = { owner: false, grants: ['clients.view', ...(editable ? ['clients.add', 'clients.edit'] : [])].map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
    else if (path.endsWith('/access')) data = { state: 'normal', writesAllowed: true }
    else if (path === base) data = { ...client }
    else if (path === `${base}/management`) data = { relationshipStatus: 'customer' }
    else if (path === `${base}/addresses` && method === 'POST') {
      data = { id: 'created', revision: 0, active: true, ...request.postDataJSON() }
      addresses.unshift(data)
    } else if (path === `${base}/addresses`) {
      const query = Object.fromEntries(url.searchParams)
      queries.push(query)
      const filtered = addresses.filter(item => query.state === 'all' || (query.state === 'inactive' ? !item.active : item.active))
      data = { items: query.after ? filtered.slice(2) : filtered.slice(0, 2), next: !query.after && filtered.length > 2 ? 'next-addresses' : null }
    } else if (path === `${base}/address-defaults`) {
      const body = request.postDataJSON()
      for (const purpose of ['billing', 'shipping']) if (Object.hasOwn(body, purpose)) client[purpose === 'billing' ? 'defaultBillingAddressId' : 'defaultShippingAddressId'] = body[purpose]?.addressId || null
      client.__v++
      data = { ...client }
    } else if (path.startsWith(`${base}/addresses/`)) {
      const [id, command] = path.slice(`${base}/addresses/`.length).split('/')
      const item = addresses.find(address => address.id === id)
      if (command === 'copy') {
        data = { ...item, id: 'copied', label: 'Head office copy', revision: 0 }
        addresses.unshift(data)
      } else if (method === 'PATCH') {
        const body = request.postDataJSON()
        Object.assign(item, { ...body, address: { ...item.address, ...body.address }, revision: item.revision + 1 })
        if (!item.active || item.usage === 'shipping') client.defaultBillingAddressId = null
        if (!item.active || item.usage === 'billing') client.defaultShippingAddressId = null
        // The server answers an edit with the address and the client's defaults.
        data = { address: { ...item }, clientDefaults: { defaultBillingAddressId: client.defaultBillingAddressId, defaultShippingAddressId: client.defaultShippingAddressId, clientVersion: client.__v } }
      } else data = { ...item }
    }
    await route.fulfill({ json: { data } })
  })
  await mockGeography(page)
  await page.goto(`/app/clients/${clientId}${search}`)
  if (!search) await page.getByRole('tab', { name: 'Addresses', exact: true }).click()
  return { writes, queries, client, addresses }
}

async function pick(dialog, label, option) {
  await dialog.getByRole('button', { name: label, exact: true }).click()
  await dialog.getByRole('option', { name: option, exact: true }).click()
}

const panelOf = page => page.getByRole('tabpanel', { name: 'Addresses', exact: true })

for (const width of [320, 1440]) {
  test(`address cards, creation and duplicate work at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    const { writes, queries } = await setup(page)
    await expect(page).toHaveURL(`/app/clients/${clientId}?tab=addresses`)
    const panel = panelOf(page)
    const office = panel.getByRole('article', { name: 'Head office', exact: true })
    await expect(office).toContainText('United States')
    await expect(office).toContainText('Austin, Texas, 78701')
    await expect(panel.getByRole('article', { name: 'Warehouse' })).toContainText('Missing company name, postal code')
    await expect(panel.getByRole('button', { name: 'Make Warehouse the default shipping address', exact: true })).toBeDisabled()
    // Every page loads at once, so nothing hides behind a Next button.
    await expect(panel.getByRole('article', { name: 'Branch office' })).toBeVisible()
    await expect(panel.getByRole('article', { name: 'Old office' })).toHaveCount(0)
    // The overview reads active addresses; the tab reads all of them, page after page.
    expect(queries.filter(query => query.state === 'all').map(query => query.after)).toEqual([undefined, 'next-addresses'])
    await page.screenshot({ path: testInfo.outputPath(`addresses-${width}.png`), fullPage: true })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await panel.getByRole('button', { name: 'Add address', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add address' })
    await expect(dialog.getByRole('textbox', { name: 'Address line 1', exact: true })).toBeFocused()
    // A new address starts with the client's name as its company name.
    await expect(dialog.getByRole('textbox', { name: 'Company name', exact: true })).toHaveValue('Acme Promotions')
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath(`add-address-${width}.png`) })
    const footer = await dialog.locator('.dialog-footer').boundingBox()
    expect(footer.y + footer.height).toBeLessThanOrEqual(900)
    await dialog.getByRole('button', { name: 'Add address', exact: true }).click()
    await expect(dialog.getByRole('alert').first()).toBeVisible()
    await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await dialog.getByRole('textbox', { name: 'Address name', exact: true }).fill('New office')
    await pick(dialog, 'Used for', 'Billing & shipping')
    // The client has no shipping default yet, so the new address offers to be it.
    await expect(dialog.getByRole('checkbox', { name: 'Make this the default shipping address' })).toBeChecked()
    await expect(dialog.getByRole('checkbox', { name: 'Make this the default billing address' })).not.toBeChecked()
    await dialog.getByRole('textbox', { name: 'Address line 1', exact: true }).fill('1 New Road')
    await dialog.getByRole('textbox', { name: 'City', exact: true }).fill('Austin')
    await dialog.getByRole('textbox', { name: 'Postal code', exact: true }).fill('78701')
    await pick(dialog, 'Country', 'United States')
    await pick(dialog, 'State', 'Texas')
    await dialog.getByRole('button', { name: 'Add address', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(writes[0]).toEqual({ method: 'POST', path: `${base}/addresses`, body: { label: 'New office', companyName: 'Acme Promotions', usage: 'both', address: { line1: '1 New Road', line2: null, city: 'Austin', postalCode: '78701', country: 'US', stateCode: 'US-TX' } } })
    expect(writes[1]).toEqual({ method: 'PUT', path: `${base}/address-defaults`, body: { expectedVersion: 2, shipping: { addressId: 'created', expectedRevision: 0 } } })
    await expect(panel.getByRole('status')).toHaveText('Address added.')
    const created = panel.getByRole('article', { name: 'New office' })
    await expect(created.getByRole('button', { name: 'Remove New office as the default shipping address', exact: true })).toHaveAttribute('aria-pressed', 'true')

    // Duplicate copies the address, then opens the copy to change what is different.
    await panel.getByRole('button', { name: 'Duplicate Head office', exact: true }).click()
    const copy = page.getByRole('dialog', { name: 'Edit address' })
    await expect(copy.getByRole('textbox', { name: 'Address name', exact: true })).toHaveValue('Head office copy')
    expect(writes[2]).toEqual({ method: 'POST', path: `${base}/addresses/${addressId}/copy`, body: { expectedSourceRevision: 4 } })
    await copy.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(panel.getByRole('article', { name: 'Head office copy' })).toBeVisible()
    expect(writes).toHaveLength(3)
  })
}

test('address edits preserve unchanged geography and save changes made with the country/state pickers', async ({ page }) => {
  const { writes } = await setup(page)
  await page.getByRole('button', { name: 'Edit Head office', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit address' })
  await expect(dialog.getByRole('checkbox', { name: 'Make this the default billing address' })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Address name', exact: true }).fill('Main office')
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toHaveLength(1)
  expect(writes[0].body).toMatchObject({ label: 'Main office', expectedRevision: 4 })
  // Archiving has its own button, so an edit never sends the status.
  expect(writes[0].body).not.toHaveProperty('active')
  expect(writes[0].body.address).not.toHaveProperty('country')
  expect(writes[0].body.address).not.toHaveProperty('stateCode')
  await page.getByRole('button', { name: 'Edit Main office', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Edit address' })
  await pick(dialog, 'Country', 'India')
  await expect(dialog.getByRole('button', { name: 'State', exact: true })).toHaveText('Choose a state')
  await pick(dialog, 'State', 'Rajasthan')
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog.getByText('Enter a valid postal code for the selected country.')).toBeVisible()
  expect(writes).toHaveLength(1)
  await dialog.getByRole('textbox', { name: 'Postal code', exact: true }).fill('302001')
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes[1].body.address).toMatchObject({ country: 'IN', stateCode: 'IN-RJ', postalCode: '302001' })
  expect(writes[1].body.expectedRevision).toBe(5)
})

test('default buttons change at once with exact revisions, and the status filter works', async ({ page }) => {
  const { writes } = await setup(page)
  const panel = panelOf(page)
  const office = panel.getByRole('article', { name: 'Head office', exact: true })
  // No confirmation: each default is set and cleared straight from the address.
  await office.getByRole('button', { name: 'Make Head office the default shipping address', exact: true }).click()
  await expect(office.getByRole('button', { name: 'Remove Head office as the default shipping address', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes[0].body).toEqual({ expectedVersion: 2, shipping: { addressId, expectedRevision: 4 } })
  await office.getByRole('button', { name: 'Remove Head office as the default billing address', exact: true }).click()
  await expect(office.getByRole('button', { name: 'Make Head office the default billing address', exact: true })).toHaveAttribute('aria-pressed', 'false')
  expect(writes[1].body).toEqual({ expectedVersion: 3, billing: null })
  await office.getByRole('button', { name: 'Use Head office for billing and shipping', exact: true }).click()
  await expect(office.getByRole('button', { name: 'Remove Head office as the default billing address', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(office.getByRole('button', { name: 'Use Head office for billing and shipping', exact: true })).toHaveCount(0)
  expect(writes[2].body).toEqual({ expectedVersion: 4, billing: { addressId, expectedRevision: 4 }, shipping: { addressId, expectedRevision: 4 } })

  await panel.getByRole('button', { name: 'Address status', exact: true }).click()
  await page.getByRole('option', { name: 'Archived', exact: true }).click()
  const oldOffice = panel.getByRole('article', { name: 'Old office' })
  await expect(oldOffice).toBeVisible()
  await expect(office).toHaveCount(0)
  // An archived address is restored in one click, then it can be changed again.
  await expect(oldOffice.getByRole('button', { name: /^(Edit|Duplicate) Old office$/ })).toHaveCount(0)
  await oldOffice.getByRole('button', { name: 'Restore Old office', exact: true }).click()
  await expect(panel.getByRole('status')).toHaveText('Old office restored.')
  expect(writes[3]).toEqual({ method: 'PATCH', path: `${base}/addresses/inactive`, body: { expectedRevision: 2, active: true } })
  await expect(panel.getByRole('heading', { name: 'No archived addresses' })).toBeVisible()
  await panel.getByRole('button', { name: 'Show active addresses', exact: true }).click()
  await expect(panel.getByRole('article', { name: 'Old office' })).toBeVisible()
})

test('an "add a billing address" link opens the form, and closing it leaves the tab open', async ({ page }) => {
  await setup(page, { search: '?tab=addresses&add=billing' })
  const dialog = page.getByRole('dialog', { name: 'Add address' })
  await expect(dialog.getByRole('button', { name: 'Used for', exact: true })).toHaveText('Billing')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(`/app/clients/${clientId}?tab=addresses`)
  await expect(panelOf(page).getByRole('article', { name: 'Head office', exact: true })).toBeVisible()
})

for (const options of [{ editable: false }, { archived: true }]) {
  test(`addresses stay read-only with ${JSON.stringify(options)}`, async ({ page }) => {
    await setup(page, options)
    const panel = panelOf(page)
    const office = panel.getByRole('article', { name: 'Head office', exact: true })
    await expect(office).toBeVisible()
    await expect(office.getByRole('list', { name: 'Defaults' })).toHaveText('Billing')
    await expect(panel.getByRole('button', { name: /Add address|Edit Head office|Duplicate Head office|Archive Head office|Head office the default|Use Head office|Remove Head office/ })).toHaveCount(0)
  })
}

test('Clear restores saved geography and a country without states saves a null state code', async ({ page }) => {
  const { writes } = await setup(page)
  await page.getByRole('button', { name: 'Edit Head office', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit address' })
  await pick(dialog, 'Country', 'India')
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Country', exact: true })).toHaveText('United States')
  await expect(dialog.getByRole('button', { name: 'State', exact: true })).toHaveText('Texas')
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes[0].body.address).not.toHaveProperty('country')
  expect(writes[0].body.address).not.toHaveProperty('stateCode')

  await page.route('**/api/v1/reference/countries', route => route.fulfill({ json: { data: { countries: [
    { code: 'US', name: 'United States', stateLabel: 'State', stateRequirement: 'required' },
    { code: 'SG', name: 'Singapore', stateLabel: 'State', stateRequirement: 'not_applicable' },
  ] } } }))
  await page.route('**/api/v1/reference/countries/SG/states', route => route.fulfill({ json: { data: { states: [] } } }))
  await page.getByRole('button', { name: 'Edit Head office', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Edit address' })
  await pick(dialog, 'Country', 'Singapore')
  await expect(dialog.getByRole('button', { name: 'State', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'State', exact: true })).toHaveText('Not applicable')
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes[1].body.address).toMatchObject({ country: 'SG', stateCode: null })
})

test('addresses open as a table, and Archive asks first, then clears the default', async ({ page }) => {
  const { writes, client } = await setup(page, { view: '' })
  const panel = panelOf(page)
  const row = panel.getByRole('row').filter({ hasText: 'Head office' })
  await expect(row).toContainText('123 Test Street')
  await expect(panel.getByRole('article')).toHaveCount(0)

  await row.getByRole('button', { name: 'Archive Head office', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Archive address?' })
  await expect(confirm).toContainText('It stops being a default address.')
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(writes).toHaveLength(0)

  await row.getByRole('button', { name: 'Archive Head office', exact: true }).click()
  await confirm.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(panel.getByRole('status')).toHaveText('Head office archived.')
  expect(writes).toEqual([{ method: 'PATCH', path: `${base}/addresses/${addressId}`, body: { expectedRevision: 4, active: false } }])
  expect(client.defaultBillingAddressId).toBeNull()
  await expect(panel.getByRole('row').filter({ hasText: 'Head office' })).toHaveCount(0)
})
