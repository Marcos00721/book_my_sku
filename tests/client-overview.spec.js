import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { mockGeography } from './helpers/geography'

const org = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439021'
const base = `/organizations/${org}/clients/${clientId}`
const alexId = '507f1f77bcf86cd799439031'
const officeId = '507f1f77bcf86cd799439041'

const alex = { _id: alexId, name: 'Alex Smith', jobTitle: 'Purchasing manager', email: 'alex@example.com', phone: '555-123-4567', active: true, __v: 7 }
const office = (usage = 'billing') => ({
  id: officeId, label: 'Head office', companyName: 'Acme Promotions', usage, active: true, revision: 4, readiness: { complete: true },
  address: { line1: '123 Test Street', city: 'Austin', region: 'Texas', postalCode: '78701', country: 'US', stateCode: 'US-TX' },
})

/** A client page whose answers follow the documented server shapes, with every write recorded. */
async function setup(page, { editable = true, contacts = [alex], addresses = [office()], primary = alexId, billing = null, billingAddress = null, shippingAddress = null } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  // Each test changes its own copies.
  contacts = contacts.map(contact => ({ ...contact }))
  addresses = addresses.map(address => ({ ...address }))
  const client = { _id: clientId, name: 'Acme Promotions', clientCode: 'CL-000012', status: 'active', __v: 2, defaultBillingAddressId: billingAddress, defaultShippingAddressId: shippingAddress }
  const roles = { primaryContactId: primary, billingContactId: billing }
  const addressDefaults = () => ({ defaultBillingAddressId: client.defaultBillingAddressId, defaultShippingAddressId: client.defaultShippingAddressId, clientVersion: client.__v })
  const grants = ['clients.view', 'contacts.view', ...(editable ? ['clients.add', 'clients.edit', 'contacts.add', 'contacts.edit'] : [])]
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const method = request.method()
    const body = method === 'GET' ? null : request.postDataJSON()
    if (method !== 'GET') writes.push({ method, path: path.replace(base, ''), body })
    let data = { items: [], next: null }
    if (path === '/organizations') data = { items: [{ id: org, name: 'QA Studio', status: 'active' }] }
    else if (path.endsWith('/permissions')) data = { owner: false, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
    else if (path.endsWith('/access')) data = { state: 'normal', writesAllowed: true }
    else if (path === base) data = { ...client }
    else if (path === `${base}/management`) data = { relationshipStatus: 'prospect', clientVersion: client.__v }
    else if (path === `${base}/contacts/defaults`) {
      if (method === 'PATCH') {
        for (const key of ['primary', 'billing']) if (Object.hasOwn(body, key)) roles[`${key}ContactId`] = body[key]?.contactId || null
        client.__v++
      }
      data = { ...roles, clientVersion: client.__v }
    } else if (path === `${base}/contacts` && method === 'POST') {
      data = { _id: 'created-contact', ...body, active: true, __v: 0 }
      contacts.push(data)
    } else if (path === `${base}/contacts`) data = { items: contacts.filter(contact => contact.active), next: null }
    else if (path.startsWith(`${base}/contacts/`) && method === 'PATCH') {
      const contact = contacts.find(item => item._id === path.split('/').at(-1))
      const { expectedVersion, ...changes } = body
      Object.assign(contact, changes, { __v: expectedVersion + 1 })
      data = { ...contact }
    } else if (path === `${base}/addresses` && method === 'POST') {
      data = { id: 'created-address', revision: 0, active: true, readiness: { complete: true }, ...body }
      addresses.push(data)
    } else if (path === `${base}/addresses`) data = { items: addresses.filter(address => address.active), next: null }
    else if (path === `${base}/address-defaults`) {
      for (const purpose of ['billing', 'shipping']) {
        if (Object.hasOwn(body, purpose)) client[purpose === 'billing' ? 'defaultBillingAddressId' : 'defaultShippingAddressId'] = body[purpose]?.addressId || null
      }
      client.__v++
      data = { ...client }
    } else if (path.startsWith(`${base}/addresses/`) && method === 'PATCH') {
      const address = addresses.find(item => item.id === path.split('/').at(-1))
      const { expectedRevision, address: postal, ...changes } = body
      Object.assign(address, changes, { address: { ...address.address, ...postal }, revision: expectedRevision + 1 })
      // An edit answers with the address and the client's defaults, not with the address alone.
      data = { address: { ...address }, clientDefaults: addressDefaults() }
    }
    await route.fulfill({ json: { data } })
  })
  await mockGeography(page)
  await page.goto(`/app/clients/${clientId}`)
  const readiness = page.getByRole('region', { name: 'Get ready to quote' })
  await expect(readiness).toBeVisible()
  return { writes, client, readiness }
}

test('each step to get ready for a quote is one click, and a billing address is never typed twice', async ({ page }, testInfo) => {
  const { writes, readiness } = await setup(page)
  const notice = page.locator('.client-notice')
  await expect(readiness).toContainText('0 of 3 done')
  await page.screenshot({ path: testInfo.outputPath('overview-steps.png'), fullPage: true })

  // One contact has an email: it becomes the billing contact straight from the step.
  await readiness.getByRole('button', { name: 'Make Alex Smith the billing contact', exact: true }).click()
  await expect(notice).toHaveText('Alex Smith now gets quotes and invoices.')
  await expect(readiness).toContainText('1 of 3 done')
  expect(writes[0]).toEqual({ method: 'PATCH', path: '/contacts/defaults', body: { expectedClientVersion: 2, billing: { contactId: alexId, expectedVersion: 7 } } })

  // One address can be billed: it is used without opening the Addresses tab.
  await readiness.getByRole('button', { name: 'Use Head office', exact: true }).click()
  await expect(notice).toHaveText('Head office is now the default billing address.')
  await expect(readiness).toContainText('2 of 3 done')
  expect(writes[1]).toEqual({ method: 'PUT', path: '/address-defaults', body: { expectedVersion: 3, billing: { addressId: officeId, expectedRevision: 4 } } })

  // The billing-only address becomes "Billing & shipping", then the shipping default.
  await readiness.getByRole('button', { name: 'Use the billing address for shipping too', exact: true }).click()
  await expect(notice).toHaveText('Orders now go to the billing address.')
  await expect(readiness).toHaveCount(0)
  expect(writes[2]).toEqual({ method: 'PATCH', path: `/addresses/${officeId}`, body: { expectedRevision: 4, usage: 'both' } })
  expect(writes[3]).toEqual({ method: 'PUT', path: '/address-defaults', body: { expectedVersion: 4, shipping: { addressId: officeId, expectedRevision: 5 } } })
  expect(writes).toHaveLength(4)
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  await expect(page.getByRole('region', { name: 'Default addresses' })).toContainText('Billing and shipping')
})

test('an address for billing and shipping settles both steps in one click', async ({ page }) => {
  const { writes, readiness } = await setup(page, { addresses: [office('both')], billing: alexId })
  await readiness.getByRole('button', { name: 'Use Head office for billing and shipping', exact: true }).click()
  await expect(page.locator('.client-notice')).toHaveText('Head office is now the default billing and shipping address.')
  await expect(readiness).toHaveCount(0)
  expect(writes).toEqual([{
    method: 'PUT',
    path: '/address-defaults',
    body: { expectedVersion: 2, billing: { addressId: officeId, expectedRevision: 4 }, shipping: { addressId: officeId, expectedRevision: 4 } },
  }])
})

test('contacts and addresses are added and edited on the overview, without changing tab', async ({ page }, testInfo) => {
  const { writes } = await setup(page, { billing: alexId, billingAddress: officeId })
  const contacts = page.getByRole('region', { name: 'Main contacts' })
  const addresses = page.getByRole('region', { name: 'Default addresses' })

  // Change a phone number: Edit, type, Save.
  await contacts.getByRole('button', { name: 'Edit Alex Smith', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit contact' })
  await expect(dialog.getByRole('checkbox', { name: /Billing contact/ })).toBeChecked()
  await dialog.getByRole('textbox', { name: 'Phone', exact: true }).fill('555-987-6543')
  await dialog.getByRole('button', { name: 'Save contact', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.client-notice')).toHaveText('Contact saved.')
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({ method: 'PATCH', path: `/contacts/${alexId}`, body: { name: 'Alex Smith', expectedVersion: 7 } })
  await expect(contacts).toContainText('555-987-6543')

  // Add a second contact.
  await contacts.getByRole('button', { name: 'Add contact', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Add contact' })
  await dialog.getByRole('textbox', { name: 'Full name', exact: true }).fill('Jordan Lee')
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill('jordan@example.com')
  await dialog.getByRole('button', { name: 'Add contact', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.client-notice')).toHaveText('Jordan Lee added.')
  expect(writes[1]).toMatchObject({ method: 'POST', path: '/contacts', body: { name: 'Jordan Lee', email: 'jordan@example.com' } })
  expect(writes).toHaveLength(2)

  // Only the shipping address is missing, so a new address starts as a shipping address.
  await addresses.getByRole('button', { name: 'Add address', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Add address' })
  await expect(dialog.getByRole('button', { name: 'Used for', exact: true })).toHaveText('Shipping')
  await expect(dialog.getByRole('checkbox', { name: 'Make this the default shipping address' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  // Editing an address here can also change what it is the default for.
  await addresses.getByRole('button', { name: 'Edit Head office', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Edit address' })
  await dialog.getByRole('button', { name: 'Used for', exact: true }).click()
  await page.getByRole('option', { name: 'Billing & shipping', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Make this the default shipping address' }).check()
  await dialog.getByRole('button', { name: 'Save address', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.client-notice')).toHaveText('Address saved.')
  expect(writes[2]).toMatchObject({ method: 'PATCH', path: `/addresses/${officeId}`, body: { usage: 'both', expectedRevision: 4 } })
  expect(writes[3]).toEqual({ method: 'PUT', path: '/address-defaults', body: { expectedVersion: 2, shipping: { addressId: officeId, expectedRevision: 5 } } })
  await expect(addresses).toContainText('Billing and shipping')
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
  await page.screenshot({ path: testInfo.outputPath('overview-ready.png'), fullPage: true })
})

test('a client with no addresses gets one address for billing and shipping', async ({ page }) => {
  const { readiness } = await setup(page, { addresses: [], billing: alexId })
  await readiness.locator('li').filter({ hasText: 'Billing address' }).getByRole('button', { name: 'Add an address', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add address' })
  await expect(dialog.getByRole('button', { name: 'Used for', exact: true })).toHaveText('Billing & shipping')
  await expect(dialog.getByRole('checkbox', { name: 'Make this the default billing address' })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Make this the default shipping address' })).toBeChecked()
})

test('a billing contact without an email opens its form from the step', async ({ page }) => {
  const { readiness } = await setup(page, { contacts: [{ ...alex, email: null }], billing: alexId })
  await readiness.getByRole('button', { name: 'Add their email', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit contact' })
  await expect(dialog.getByRole('textbox', { name: 'Full name', exact: true })).toHaveValue('Alex Smith')
  await expect(page).toHaveURL(`/app/clients/${clientId}`)
})

test('people who cannot change the client see no shortcuts on the overview', async ({ page }) => {
  const { readiness } = await setup(page, { editable: false })
  await expect(readiness.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add contact', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add address', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'All contacts', exact: true })).toBeVisible()
})
