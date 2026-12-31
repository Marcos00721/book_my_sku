import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { contrastRatio } from './helpers/contrast'

const clientId = '507f1f77bcf86cd799439021'
// The answer shape of GET /search (backend docs/search-api.md).
const acme = {
  groups: [
    { type: 'leads', more: false, items: [{ id: '507f1f77bcf86cd799439031', name: 'Acme Gym', contactName: 'Riley Stone', email: 'riley@acme.test', stage: 'new' }] },
    { type: 'projects', more: true, items: [{ id: '507f1f77bcf86cd799439041', reference: 'PRJ-ABCDEF01', name: 'Spring Acme tees', clientName: 'Acme Co' }] },
    { type: 'clients', more: false, items: [
      { id: clientId, name: 'Acme Co', code: 'CL-000001', status: 'active' },
      { id: '507f1f77bcf86cd799439022', name: 'The Acme Trust', code: 'CL-000901', status: 'archived' },
    ] },
    { type: 'contacts', more: true, items: [{ id: '507f1f77bcf86cd799439051', name: 'Riley Stone', email: 'riley@acme.test', jobTitle: 'Buyer', status: 'active', clientId, clientName: 'Acme Co' }] },
    { type: 'documents', more: false, items: [{ id: '507f1f77bcf86cd799439061', kind: 'invoice', number: 'INV-PRJ-ABCDEF01-A', project: { reference: 'PRJ-ABCDEF01', name: 'Spring Acme tees' } }] },
    { type: 'something_new', more: false, items: [{ id: '1' }] },
  ],
  unavailable: [],
}

async function open(page, { mode = 'light', owner = true, grants = ['inquiries.view', 'projects.view', 'clients.view', 'contacts.view', 'suppliers.view', 'products.view'], answer, path = '/app' } = {}) {
  const searches = []
  const lists = []
  await mockSignedIn(page)
  await page.addInitScript((theme) => localStorage.setItem('theme', theme), mode)
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    let data = { items: [], next: null }
    if (url.pathname.endsWith('/search')) {
      const q = url.searchParams.get('q')
      searches.push(q)
      const reply = await answer?.(q, searches.length)
      if (reply) return route.fulfill(reply)
      data = q.startsWith('acme') ? acme : { groups: [], unavailable: [] }
    } else if (url.pathname.endsWith('/organizations')) data = { items: [{ id: 'studio', name: 'Acme Studio', status: 'active' }], next: null }
    else if (url.pathname.endsWith('/permissions')) data = { owner, role: owner ? null : { name: 'Helper' }, grants: grants.map((key) => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
    else if (url.pathname.endsWith('/access')) data = { writesAllowed: true, state: 'normal' }
    else if (url.pathname.endsWith('/projects')) lists.push(url.searchParams.get('search'))
    return route.fulfill({ json: { data } })
  })
  await page.goto(path)
  const trigger = page.getByRole('button', { name: 'Search', exact: true })
  await expect(trigger).toBeVisible()
  const dialog = page.getByRole('dialog', { name: 'Search' })
  return { searches, lists, trigger, dialog, input: dialog.getByRole('combobox', { name: 'Search' }), option: (name) => dialog.getByRole('option', { name }) }
}

test('Ctrl+K finds records with one request and the keyboard opens one', async ({ page }) => {
  const { searches, trigger, dialog, input, option } = await open(page)
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
  // Before typing: the pages this person may open.
  await expect(option(/^Clients/)).toBeVisible()
  await input.pressSequentially('acme', { delay: 30 })
  await expect(option(/Spring Acme tees PRJ-ABCDEF01/)).toBeVisible()
  expect(searches).toEqual(['acme'])
  await expect(option(/The Acme Trust.*Archived/)).toBeVisible()
  await expect(option(/INV-PRJ-ABCDEF01-A Invoice · Spring Acme tees/)).toBeVisible()
  await expect(dialog.getByRole('group', { name: /Contacts/ })).toContainText('Keep typing')

  await expect(option(/Acme Gym/)).toHaveAttribute('aria-selected', 'true')
  await input.press('ArrowUp')
  await expect(option(/INV-PRJ/)).toHaveAttribute('aria-selected', 'true')
  await input.press('ArrowDown')
  await input.press('ArrowDown')
  const active = option(/Spring Acme tees PRJ-ABCDEF01/)
  await expect(active).toHaveAttribute('aria-selected', 'true')
  await expect(input).toHaveAttribute('aria-activedescendant', await active.getAttribute('id'))
  await input.press('Enter')
  await expect(page).toHaveURL(/\/app\/projects\/PRJ-ABCDEF01$/)
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#workspace-main')).toBeFocused()

  await trigger.click()
  await expect(input).toHaveValue('')
  await input.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('a contact opens its client, and See all opens the list with the same text', async ({ page }) => {
  const { lists, trigger, input, option } = await open(page)
  await trigger.click()
  await input.fill('acme')
  await option(/Riley Stone Acme Co · Buyer/).click()
  await expect(page).toHaveURL(new RegExp(`/app/clients/${clientId}\\?tab=contacts$`))
  await page.goto('/app/projects')
  await trigger.click()
  await input.fill('acme')
  await option('See all matching projects').click()
  await expect(page).toHaveURL(/\/app\/projects\?q=acme$/)
  await expect(page.getByRole('searchbox', { name: 'Search projects' })).toHaveValue('acme')
  await expect.poll(() => lists.at(-1)).toBe('acme')
})

test('pages are found without a request, and only the permitted ones', async ({ page }) => {
  const { searches, trigger, dialog, input, option } = await open(page, { owner: false, grants: ['master_data.view'] })
  await trigger.click()
  await input.fill('billing')
  await expect(dialog.getByText('Nothing found for “billing”')).toBeVisible()
  await input.fill('reference')
  await input.press('Enter')
  await expect(page).toHaveURL(/\/app\/master-data$/)
  await trigger.click()
  await input.fill('acme')
  await expect(option(/Acme/)).toHaveCount(0)
  await page.waitForTimeout(400)
  expect(searches).toEqual([])
})

test('a late answer never replaces a newer one, and a known answer is not asked again', async ({ page }) => {
  let release
  const held = new Promise((resolve) => { release = resolve })
  const { searches, trigger, input, option, dialog } = await open(page, {
    answer: async (q) => {
      if (q !== 'slow') return null
      await held
      return { json: { data: { groups: [{ type: 'clients', more: false, items: [{ id: clientId, name: 'Slow Co', code: null, status: 'active' }] }], unavailable: [] } } }
    },
  })
  await trigger.click()
  await input.fill('slow')
  await expect.poll(() => searches).toEqual(['slow'])
  await input.fill('acme')
  await expect(option(/Acme Gym/)).toBeVisible()
  release()
  await input.fill('acme zzz')
  await expect.poll(() => searches.at(-1)).toBe('acme zzz')
  await input.fill('acme')
  await expect(option(/Acme Gym/)).toBeVisible()
  await expect(dialog.getByRole('listbox')).toHaveAttribute('aria-busy', 'false')
  await expect(option(/Slow Co/)).toHaveCount(0)
  expect(searches).toEqual(['slow', 'acme', 'acme zzz'])
})

test('failures are explained and can be tried again; an older server still finds pages', async ({ page }) => {
  const failure = (status, code, message) => ({ status, json: { error: { code, message, requestId: 'r1' } } })
  const { trigger, dialog, input, option } = await open(page, {
    answer: (q, count) => {
      if (q === 'clients') return failure(404, 'NOT_FOUND', 'Route not found')
      if (q === 'partial') return { json: { data: { groups: [], unavailable: ['leads'] } } }
      return count === 1 ? failure(503, 'UNAVAILABLE', 'Search is busy') : null
    },
  })
  await trigger.click()
  await input.fill('acme')
  await dialog.getByRole('alert').getByRole('button', { name: 'Try again' }).click()
  await expect(option(/Acme Gym/)).toBeVisible()
  await input.fill('partial')
  await expect(dialog.getByText('These took too long to search: Leads.')).toBeVisible()
  await expect(dialog.getByText(/Nothing found/)).toHaveCount(0)
  await input.fill('clients')
  await expect(dialog.getByText(/isn’t available on this server yet/)).toBeVisible()
  await expect(option(/^Clients/)).toBeVisible()
})

for (const mode of ['light', 'dark']) {
  for (const width of [375, 1024, 1440]) {
    test(`search fits and stays readable in ${mode} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 812 })
      // With the add button too, the top bar is at its fullest.
      const { trigger, dialog, input, option } = await open(page, { mode, grants: ['clients.view', 'clients.add', 'projects.view'] })
      await expect(page.getByRole('button', { name: 'Quick create' })).toBeVisible()
      expect((await page.locator('.app-topbar-breadcrumb [aria-current]').boundingBox()).width).toBeGreaterThan(50)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: testInfo.outputPath('topbar.png') })
      await trigger.click()
      await input.fill('acme')
      await expect(option(/Acme Gym/)).toBeVisible()
      await dialog.evaluate((node) => Promise.all(node.getAnimations().map((item) => item.finished)))
      const box = await dialog.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.y + box.height).toBeLessThanOrEqual(812)
      expect(await contrastRatio(option(/Spring Acme tees PRJ/).locator('.search-row-detail'))).toBeGreaterThanOrEqual(4.5)
      await page.screenshot({ path: testInfo.outputPath('search.png') })
    })
  }
}
