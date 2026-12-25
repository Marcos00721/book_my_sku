import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// A small in-memory version of the matrix API. Like the real server it returns cells
// in id order, checks the revision, and keeps a copy of the prices each time it publishes.

const org = '507f1f77bcf86cd799439011'
const root = `/organizations/${org}`
const matrices = `${root}/decoration-matrices`
const supplierId = '507f1f77bcf86cd799439033'
const methodId = '507f1f77bcf86cd799439088'
const matrixId = '507f1f77bcf86cd799439077'
const versionId = '507f1f77bcf86cd799439066'

const range = (min, maxExclusive) => ({ min, maxExclusive })
const cell = (id, quantity, parameter, sale, cost = null) => ({ id, quantity, parameter, available: true, cost, sale })
const printRule = cells => ({ id: 'print_price', type: 'color', quantityBasis: 'good', chargeUnit: 'decorated_item', cells })
const twoByTwo = () => [
  cell('cell_1', range(1, 50), range(1, 2), '2.10', '1.40'),
  cell('cell_1_2', range(1, 50), range(2, 3), '2.60', '1.80'),
  cell('cell_1_3', range(50, 1000001), range(1, 2), '1.80', '1.20'),
  cell('cell_1_4', range(50, 1000001), range(2, 3), '2.30', '1.60'),
]
const content = (name, rules) => ({ name, currency: 'USD', supplierId, methodId, rules })
const published = (overrides = {}) => ({
  id: matrixId, revision: 3, status: 'active', publishedVersion: versionId, content: content('Screen print', [printRule(twoByTwo())]), ...overrides,
})
const byId = (a, b) => (a.id < b.id ? -1 : 1)
const stored = value => ({ ...value, rules: value.rules.map(rule => (rule.cells ? { ...rule, cells: rule.cells.toSorted(byId) } : rule)).toSorted(byId) })

async function mockMatrices(page, { list = [] } = {}) {
  let counter = 0
  const newId = () => `60a${(counter += 1).toString(16).padStart(21, '0')}`
  const state = {
    matrices: structuredClone(list),
    versions: Object.fromEntries(list.filter(item => item.publishedVersion).map(item => [item.publishedVersion, { matrixId: item.id, revision: item.revision - 1, content: structuredClone(item.content) }])),
  }
  const requests = []
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const name = url.pathname.replace('/api/v1', '')
    const method = request.method()
    const body = method === 'GET' ? null : request.postDataJSON()
    const reply = (data, status = 200) => route.fulfill({ status, json: status < 400 ? { data } : { error: data } })
    if (method !== 'GET') requests.push({ method, name, body })

    if (name === '/organizations') return reply({ items: [{ id: org, name: 'Catalog Studio', status: 'active' }], next: null })
    if (name.endsWith('/permissions')) return reply({ owner: true, grants: ['master_data.view', 'suppliers.view'].map(key => ({ key, scope: 'all' })) })
    if (name === `${root}/suppliers`) return reply({ items: [{ _id: supplierId, name: 'Decorator Co', capabilities: ['decorator'], status: 'active' }], next: null })
    if (name === `${root}/suppliers/${supplierId}`) return reply({ _id: supplierId, name: 'Decorator Co' })
    if (name === `${root}/master-data/decoration_method`) return reply({ items: [{ id: methodId, label: 'Screen printing', status: 'active' }], next: null })

    if (name === matrices) {
      if (method === 'GET') {
        const wanted = url.searchParams.get('status') || 'active'
        return reply({ items: state.matrices.filter(item => wanted === 'all' || item.status === wanted), next: null })
      }
      const created = { id: newId(), revision: 0, status: 'active', publishedVersion: null, content: stored(body.content) }
      state.matrices.push(created)
      return reply({ id: created.id, revision: 0 }, 201)
    }
    const match = name.match(new RegExp(`^${matrices}/([a-f0-9]{24})(?:/(.+))?$`))
    if (match) {
      const saved = state.matrices.find(item => item.id === match[1])
      const action = match[2]
      if (!saved) return reply({ code: 'MATRIX_NOT_FOUND', message: 'Not found' }, 404)
      if (method === 'GET') {
        if (!action) return reply(saved)
        if (action === 'history') return reply({ items: [], next: null })
        if (action === 'versions') {
          return reply({ items: Object.entries(state.versions).filter(([, item]) => item.matrixId === saved.id).map(([id, item]) => ({ id, revision: item.revision, publishedAt: '2026-11-04T00:00:00Z' })), next: null })
        }
        const version = state.versions[action.replace('versions/', '')]
        return reply({ id: action.replace('versions/', ''), ...version, supplier: { name: 'Decorator Co' }, method: { label: 'Screen printing' }, publishedAt: '2026-11-04T00:00:00Z' })
      }
      if (body.expectedRevision !== saved.revision) return reply({ code: 'VERSION_CONFLICT', message: 'Review the decoration matrix and refresh before retrying' }, 409)
      if (action === 'copy') {
        const copy = { id: newId(), revision: 0, status: 'active', publishedVersion: null, content: { ...saved.content, name: body.name } }
        state.matrices.push(copy)
        return reply({ id: copy.id, revision: 0 }, 201)
      }
      if (!action) saved.content = stored(body.content)
      if (action === 'publish') {
        saved.publishedVersion = newId()
        state.versions[saved.publishedVersion] = { matrixId: saved.id, revision: saved.revision, content: structuredClone(saved.content) }
      }
      if (action === 'archive') saved.status = 'archived'
      if (action === 'restore') saved.status = 'active'
      saved.revision += 1
      return reply({ id: saved.id, revision: saved.revision })
    }
    if (name.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    return reply({ items: [], next: null })
  })
  return { requests, state }
}

const choose = async (page, field, option) => {
  await page.getByRole('button', { name: field, exact: true }).click()
  await page.getByRole('option', { name: option }).click()
}
const box = (page, name) => page.getByRole('textbox', { name, exact: true })
const paste = (locator, text) => locator.evaluate((node, value) => {
  const data = new DataTransfer()
  data.setData('text/plain', value)
  node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}, text)

test('a new matrix is typed in as a table and published with one button', async ({ page }) => {
  const { requests } = await mockMatrices(page)
  await page.goto('/app/decoration-matrices')
  await expect(page.getByText('A matrix holds what one decorator charges for one method.')).toBeVisible()
  await page.getByRole('button', { name: 'New matrix' }).first().click()
  await expect(page.getByRole('heading', { name: 'New decoration matrix' })).toBeVisible()

  await box(page, 'Name').fill('Screen print')
  await choose(page, 'Decorator', 'Decorator Co')
  await choose(page, 'Decoration method', 'Screen printing')
  await page.getByRole('button', { name: 'Add price by number of colors' }).click()

  // Each quantity is typed once. Enter starts the next one and closes the one before.
  await box(page, 'Quantity 1: from').press('Enter')
  await expect(box(page, 'Quantity 2: from')).toBeFocused()
  await page.keyboard.type('50')
  await expect(box(page, 'Quantity 1: to')).toHaveValue('49')
  await page.keyboard.press('Enter')
  await page.keyboard.type('100')
  await expect(box(page, 'Quantity 2: to')).toHaveValue('99')
  await page.getByRole('button', { name: 'Add colors' }).click()
  await expect(box(page, 'Colors 2: from')).toHaveValue('2')
  await expect(box(page, 'Colors 2: to')).toHaveValue('2')

  // Enter goes down the column and never saves.
  await box(page, '1–49 pieces with 1 color: client price').click()
  await page.keyboard.type('2.10')
  await page.keyboard.press('Enter')
  await expect(box(page, '50–99 pieces with 1 color: client price')).toBeFocused()
  await page.keyboard.type('1.80')
  await page.keyboard.press('Enter')
  await page.keyboard.type('1.50')
  await page.keyboard.press('Enter')
  await expect(page.getByText('100+ pieces with 1 color:')).toBeVisible()
  await expect(page.getByText('client price $1.50 per piece, your cost not set.')).toBeVisible()
  await box(page, '1–49 pieces with 1 color: your cost').fill('1.40')
  expect(requests).toEqual([])
  await expect(page.getByText('3 client prices are still empty.')).toBeVisible()

  await page.getByRole('button', { name: 'Save and publish' }).click()
  await expect(page.getByText('Published. New quotes use these prices.')).toBeVisible()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  expect(requests.map(item => [item.method, item.name.replace(/[a-f0-9]{24}\/publish$/, 'ID/publish')])).toEqual([['POST', matrices], ['POST', `${matrices}/ID/publish`]])
  const [rule] = requests[0].body.content.rules
  expect(rule).toMatchObject({ id: 'print_price', type: 'color', quantityBasis: 'good', chargeUnit: 'decorated_item' })
  expect(rule.cells).toHaveLength(6)
  expect(rule.cells[0]).toEqual({ id: 'cell_1', quantity: range(1, 50), parameter: range(1, 2), available: true, cost: '1.40', sale: '2.10' })
  expect(rule.cells[5]).toEqual({ id: 'cell_1_6', quantity: range(100, 1000001), parameter: range(2, 3), available: true, cost: null, sale: null })
  // The saved table opens again in the same order.
  await expect(box(page, '50–99 pieces with 1 color: client price')).toHaveValue('1.80')
})

test('one price is changed on the page, and publishing says what changes', async ({ page }) => {
  const { requests } = await mockMatrices(page, { list: [published()] })
  await page.goto(`/app/decoration-matrices/${matrixId}`)
  await expect(page.getByText('Quotes use these prices.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save and publish' })).toHaveCount(0)

  const price = box(page, '50+ pieces with 2 colors: client price')
  await expect(price).toHaveValue('2.30')
  await price.click()
  await page.keyboard.type('9')
  await page.keyboard.press('Escape')
  await expect(price).toHaveValue('2.30')
  await page.keyboard.type('2.50')
  await expect(page.getByText('You have changes that are not saved yet.')).toBeVisible()
  await expect(page.locator('.matrix-cell-rate.is-changed')).toHaveCount(1)

  // Saving a draft keeps quotes on the old prices, and the page says so.
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved as a draft.')).toBeVisible()
  await expect(page.getByText('Changes not published')).toBeVisible()
  await expect(page.getByText('Quotes still use the older prices until you publish. Waiting: Print price: 1 changed.')).toBeVisible()
  await expect(page.locator('.matrix-cell-rate.is-changed')).toHaveCount(0)

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Publish these prices?' })
  await expect(confirm).toContainText('Print price: 1 changed. New quotes will use these prices.')
  await confirm.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Published. New quotes use these prices.')).toBeVisible()
  expect(requests.map(item => [item.method, item.name, item.body.expectedRevision])).toEqual([
    ['PATCH', `${matrices}/${matrixId}`, 3],
    ['POST', `${matrices}/${matrixId}/publish`, 4],
  ])
  expect(requests[0].body.content.rules[0].cells.find(item => item.id === 'cell_1_4')).toMatchObject({ sale: '2.50', cost: '1.60' })

  await page.getByRole('tab', { name: 'Published versions' }).click()
  await page.getByRole('button', { name: 'View prices in version 2' }).click()
  await expect(page.getByRole('dialog').getByText('$2.50')).toBeVisible()
})

test('prices copied from a spreadsheet fill the table, and one click undoes it', async ({ page }) => {
  await mockMatrices(page, { list: [published()] })
  await page.goto(`/app/decoration-matrices/${matrixId}`)
  const first = box(page, '1–49 pieces with 1 color: client price')
  await first.click()
  await paste(first, '3.00\t3.50\r\n$2.75\t1,25\t8\r\n')
  await expect(first).toHaveValue('3.00')
  await expect(box(page, '50+ pieces with 1 color: client price')).toHaveValue('2.75')
  await expect(box(page, '50+ pieces with 2 colors: client price')).toHaveValue('2.30')
  await expect(page.getByRole('status').filter({ hasText: 'Pasted' }))
    .toContainText('Pasted 3 client prices. 1 value is not a price and was skipped. 1 value did not fit. Add rows or columns first, then paste again.')
  await expect(box(page, '1–49 pieces with 1 color: your cost')).toHaveValue('1.40')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(first).toHaveValue('2.10')
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
})

test('a problem is shown on the box and nothing is saved', async ({ page }) => {
  const { requests } = await mockMatrices(page, { list: [published()] })
  await page.goto(`/app/decoration-matrices/${matrixId}`)
  await box(page, 'Quantity 2: from').fill('20')
  await box(page, 'Quantity 1: to').fill('49')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('alert')).toHaveText('Print price: quantities 1–49 and 20+ overlap. Each one needs its own row.')
  await expect(page.getByText('Not saved. Fix the box marked in red below.')).toBeVisible()
  await expect(box(page, 'Quantity 2: from')).toHaveAttribute('aria-invalid', 'true')
  expect(requests).toEqual([])

  // Fixing it clears the message without pressing anything.
  await box(page, 'Quantity 2: from').fill('60')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('No price for 50–59 pieces.')).toBeVisible()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(box(page, 'Quantity 2: from')).toHaveValue('50')
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0)
})

test('a row can be removed and brought back, and a price can be marked as not offered', async ({ page }) => {
  const { requests } = await mockMatrices(page, { list: [published()] })
  await page.goto(`/app/decoration-matrices/${matrixId}`)
  await page.getByRole('button', { name: 'Remove quantity 50+' }).click()
  await expect(box(page, 'Quantity 2: from')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toContainText('Removed quantity 50+.')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(box(page, '50+ pieces with 2 colors: client price')).toHaveValue('2.30')

  await box(page, '50+ pieces with 2 colors: client price').click()
  await page.getByRole('button', { name: 'Mark as not offered' }).click()
  await expect(page.getByRole('button', { name: '50+ pieces with 2 colors: set a price' })).toBeVisible()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved as a draft.')).toBeVisible()
  expect(requests[0].body.content.rules[0].cells.find(item => item.id === 'cell_1_4')).toMatchObject({ available: false, cost: null, sale: null })
})

test('the list remembers its filter, finds by name and copies from the row', async ({ page }) => {
  const { requests } = await mockMatrices(page, {
    list: [
      published(),
      published({ id: '507f1f77bcf86cd799439078', publishedVersion: null, content: content('Embroidery', []) }),
      published({ id: '507f1f77bcf86cd799439079', publishedVersion: null, status: 'archived', content: content('Old transfer', []) }),
    ],
  })
  await page.goto('/app/decoration-matrices')
  await expect(page.getByRole('link', { name: 'Screen print' })).toBeVisible()
  await box(page, 'Find by name').fill('embr')
  await expect(page.getByRole('link', { name: 'Screen print' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Embroidery' })).toBeVisible()
  await box(page, 'Find by name').fill('')

  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  await expect(page).toHaveURL(/show=archived/)
  await page.getByRole('link', { name: 'Old transfer' }).click()
  await expect(page.getByText('Archived. Restore it to make changes or publish.')).toBeVisible()
  // An archived matrix is shown, not edited.
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Archived', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('link', { name: 'Old transfer' })).toBeVisible()

  await page.getByRole('button', { name: 'Active', exact: true }).click()
  await page.getByRole('button', { name: 'Copy Screen print' }).click()
  const dialog = page.getByRole('dialog', { name: 'Copy this matrix' })
  await expect(box(dialog, 'Name for the copy')).toHaveValue('Screen print copy')
  await dialog.getByRole('button', { name: 'Make a copy' }).click()
  await expect(page.getByRole('heading', { name: 'Screen print copy' })).toBeVisible()
  await expect(box(page, '50+ pieces with 2 colors: client price')).toHaveValue('2.30')
  expect(requests).toEqual([{ method: 'POST', name: `${matrices}/${matrixId}/copy`, body: { expectedRevision: 3, name: 'Screen print copy' } }])
})
