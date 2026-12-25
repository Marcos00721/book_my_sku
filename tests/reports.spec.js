import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// Response shapes follow the backend report contracts on main (docs/*-report*-api.md).
const organizationId = '507f1f77bcf86cd799439011'
const root = `/api/v1/organizations/${organizationId}/reports`
const ownerId = '507f1f77bcf86cd799439033'
const owner = { id: ownerId, displayName: 'Alex Smith', label: 'Alex Smith', labelState: 'available', membershipStatus: 'current' }
const everyGrant = ['inquiries.view', 'projects.view', 'products.view', 'master_data.view', 'clients.view', 'contacts.view', 'suppliers.view', 'invoices.view']
const scope = 'a'.repeat(64)

const leadsSummary = {
  scope: 'all_filtered_inquiries',
  total: '12',
  active: '7',
  byStage: { new: '7', closed: '3', converted: '2' },
  bySource: { public: '5', manual: '7' },
}
const lead = { id: '507f1f77bcf86cd799439022', companyName: 'Acme Studio', stage: 'new', source: 'public', acquisitionSourceId: null, owner, revision: 1, createdAt: '2026-12-01T10:00:00.000Z' }
const workloadRow = {
  owner, total: '5', active: '3',
  byStage: { new: '3', closed: '1', converted: '1' },
  drillDown: { view: 'pipeline', ownerId }, assignmentGrantsAuthority: false,
}
const project = { id: '507f1f77bcf86cd799439044', reference: 'PRJ-0000000A', name: 'Spring launch', clientId: '507f1f77bcf86cd799439055', revision: 3 }
const projectRow = {
  project,
  lifecycle: 'open',
  attention: 'review_required',
  assessment: { availability: 'available', stage: { label: 'Client Review', section: 'quotes' }, blockers: [{ code: 'CUSTOMER_DUE', domain: 'receivables', kind: 'blocker' }] },
  deadline: { kind: 'requested_in_hands', date: '2026-12-01', status: 'elapsed', deliveryConclusion: 'not_inferred' },
  responsibilities: [{ field: 'ownerId', role: 'Project owner', actor: owner }],
}
function invoiceRow(number, outstanding) {
  return {
    invoice: { id: `507f1f77bcf86cd7994390${number}`, number: `INV-${number}`, invoiceDate: '2026-11-01', dueDate: '2026-11-15', issuedAt: '2026-11-01T09:00:00.000Z', currency: 'USD' },
    project: { ...project, ownerId, orderRepId: null },
    status: 'unpaid',
    financialStatus: 'due',
    amounts: { issuedTotal: '1200.00', outstanding },
    dueTiming: 'past_due_date',
    responsibilities: [{ field: 'ownerId', actor: owner }, { field: 'orderRepId', actor: null }],
  }
}

async function mockReports(page, { grants = everyGrant, respond = () => null } = {}) {
  const requests = []
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const reply = (data, status = 200) => route.fulfill(status === 200 ? { json: { data } } : { status, json: { error: data } })
    if (url.pathname === '/api/v1/organizations')
      return reply({ items: [{ id: organizationId, name: 'Acme workspace', status: 'active' }], next: null })
    if (url.pathname.endsWith('/permissions'))
      return reply({ owner: true, grants: grants.map((key) => ({ key, scope: 'all' })) })
    if (url.pathname.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (url.pathname.startsWith(`${root}/`)) {
      const report = url.pathname.slice(root.length + 1)
      requests.push({ report, params: url.searchParams })
      const custom = await respond({ report, params: url.searchParams, reply })
      if (custom !== null) return custom
      if (report === 'inquiries') {
        const workload = url.searchParams.get('view') === 'workload'
        return reply({ view: workload ? 'workload' : 'pipeline', summary: leadsSummary, items: [workload ? workloadRow : lead], next: null })
      }
      if (report === 'projects')
        return reply({ view: 'overview', items: [projectRow], next: null, summary: { scope: 'returned_page', projects: 1, projectsWithBlockers: 1, attentionRequired: 1, elapsedRequestedDateWhileOpen: 1 } })
      return reply({ items: [], next: null, summary: { scope: 'returned_page', rows: 0 } })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Route not found' } } })
  })
  return requests
}

test('the sidebar opens a 3 × 3 grid of reports, and each card opens its report', async ({ page }, testInfo) => {
  await mockReports(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/app')
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' })
  await nav.getByRole('link', { name: 'Reports', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/reports$/)
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible()
  const cards = page.getByRole('list', { name: 'Reports' }).getByRole('link')
  await expect(cards).toHaveText([/Leads/, /Quotes/, /Sales orders/, /Sales by client/, /Product sales/, /Invoices/, /Projects/, /Purchase orders/, /Deliveries/])
  // Same width and same height for every card in the first row.
  const boxes = await Promise.all([0, 1, 2].map((index) => cards.nth(index).boundingBox()))
  expect(new Set(boxes.map((box) => Math.round(box.width))).size).toBe(1)
  expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1)
  expect(new Set(boxes.map((box) => Math.round(box.height))).size).toBe(1)
  await page.screenshot({ path: testInfo.outputPath('reports-1440.png'), fullPage: true })
  await page.getByRole('link', { name: 'Leads report' }).click()
  await expect(page).toHaveURL(/\/app\/reports\/inquiries$/)
  await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('the report switcher is the app’s own dropdown and opens the report you pick', async ({ page }, testInfo) => {
  await mockReports(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/app/reports/inquiries')
  const switcher = page.getByRole('button', { name: /Open another report/ })
  await expect(switcher).toHaveText('Leads')
  await expect(page.locator('select')).toHaveCount(0)
  await switcher.click()
  await expect(page.getByRole('option')).toHaveText(['Leads', 'Quotes', 'Sales orders', 'Sales by client', 'Product sales', 'Invoices', 'Projects', 'Purchase orders', 'Deliveries'])
  await expect(page.getByRole('option', { name: 'Leads', exact: true })).toHaveAttribute('aria-selected', 'true')
  // Every report shows at once, with no scrolling inside the list.
  await expect(page.getByRole('option', { name: 'Deliveries', exact: true })).toBeInViewport({ ratio: 1 })
  expect(await page.getByRole('listbox').evaluate((list) => list.scrollHeight <= list.clientHeight)).toBe(true)
  // The list sits under its button, ends right after the last report and stays inside the page.
  const button = await switcher.boundingBox()
  const list = await page.getByRole('listbox').boundingBox()
  const lastOption = await page.getByRole('option', { name: 'Deliveries', exact: true }).boundingBox()
  expect(list.y + list.height - (lastOption.y + lastOption.height)).toBeLessThan(4)
  expect(list.y).toBeGreaterThanOrEqual(button.y + button.height)
  expect(list.x + list.width).toBeLessThanOrEqual(1440)
  await page.screenshot({ path: testInfo.outputPath('report-switcher-1440.png') })
  await page.getByRole('option', { name: 'Invoices', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/reports\/invoices$/)
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Open another report/ })).toHaveText('Invoices')
})

test('reports a role cannot read are hidden and never requested', async ({ page }) => {
  const requests = await mockReports(page, { grants: ['inquiries.view'] })
  await page.goto('/app/reports')
  await expect(page.getByRole('list', { name: 'Reports' }).getByRole('link')).toHaveText([/Leads/])
  await page.goto('/app/reports/invoices')
  await expect(page.getByRole('heading', { name: 'Access is limited' })).toBeVisible()
  expect(requests.filter((request) => request.report === 'invoices')).toHaveLength(0)
})

test('a role without any report sees no Reports link', async ({ page }) => {
  await mockReports(page, { grants: ['clients.view'] })
  await page.goto('/app')
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' })
  await expect(nav.getByRole('link', { name: 'Clients', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Reports', exact: true })).toHaveCount(0)
})

test('the leads report shows totals, keeps filters in the address and sends only its own fields', async ({ page }) => {
  const requests = await mockReports(page)
  await page.goto('/app/reports/inquiries')
  const summary = page.getByRole('region', { name: 'Summary' })
  await expect(summary.getByRole('definition')).toHaveText(['12', '7', '2', '3'])
  await expect(summary).toContainText('every lead that matches your filters')
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['Company', 'Stage', 'How it came in', 'Owner', 'Added'])
  await expect(table.getByRole('link', { name: 'Acme Studio' })).toHaveAttribute('href', `/app/leads/${lead.id}`)
  expect(Object.fromEntries(requests[0].params)).toEqual({ limit: '25', view: 'pipeline' })

  await page.getByRole('searchbox', { name: 'Search leads' }).fill('Acme')
  await page.getByRole('button', { name: 'Stage', exact: true }).click()
  await page.getByRole('option', { name: 'Converted', exact: true }).click()
  await page.getByLabel('Added from').fill('2026-12-01')
  await page.getByLabel('Added to').fill('2026-12-31')
  await expect(page).toHaveURL(/q=Acme/)
  await expect(page).toHaveURL(/stage=converted/)
  // Calendar days become exact instants: [start of Dec 1, start of Jan 1).
  const start = await page.evaluate(() => new Date(2026, 11, 1).toISOString())
  const end = await page.evaluate(() => new Date(2027, 0, 1).toISOString())
  await expect.poll(() => requests.at(-1).params.get('createdBefore')).toBe(end)
  const last = requests.at(-1).params
  expect(last.get('search')).toBe('Acme')
  expect(last.get('stage')).toBe('converted')
  expect(last.get('createdFrom')).toBe(start)
  expect(last.has('timezone')).toBe(false)
  await expect(page.getByText('4 active')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('searchbox', { name: 'Search leads' })).toHaveValue('Acme')
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page.getByRole('searchbox', { name: 'Search leads' })).toHaveValue('')
  await expect.poll(() => Object.fromEntries(requests.at(-1).params)).toEqual({ limit: '25', view: 'pipeline' })
})

test('the by-owner view drills into one owner’s leads and the chip removes it', async ({ page }) => {
  const requests = await mockReports(page)
  await page.goto('/app/reports/inquiries')
  await page.getByRole('button', { name: 'By owner', exact: true }).click()
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(['Owner', 'Leads', 'Open', 'Converted', 'Closed', 'Actions'])
  await expect(table.getByRole('row').nth(1)).toContainText('Alex Smith')
  await table.getByRole('button', { name: 'See leads' }).click()
  await expect(page.getByRole('button', { name: 'All leads', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => requests.at(-1).params.get('ownerId')).toBe(ownerId)
  const chips = page.getByRole('list', { name: 'Narrowed to' })
  await expect(chips).toContainText('Owner: Alex Smith')
  await chips.getByRole('button', { name: 'Show every owner' }).click()
  await expect(chips).toHaveCount(0)
  await expect.poll(() => requests.at(-1).params.has('ownerId')).toBe(false)
})

test('the projects report sends the time zone and explains failures in plain words', async ({ page }) => {
  let broken = true
  const next = { createdAt: '2026-11-01T00:00:00.000Z', id: project.id, scope }
  const requests = await mockReports(page, {
    respond: ({ report, params, reply }) => {
      if (report !== 'projects') return null
      if (broken) return reply({ code: 'PROJECT_REPORT_SOURCE_UNAVAILABLE', message: 'Unavailable' }, 503)
      if (params.has('before')) return reply({ code: 'PROJECT_REPORT_CHANGED', message: 'Reload the Project report' }, 409)
      return reply({ view: 'overview', items: [projectRow], next, summary: { scope: 'returned_page', projects: 1, projectsWithBlockers: 1, attentionRequired: 1, elapsedRequestedDateWhileOpen: 1 } })
    },
  })
  await page.goto('/app/reports/projects')
  const problem = page.getByRole('alert').filter({ hasText: 'couldn’t be built' })
  await expect(problem).toBeVisible()
  broken = false
  await problem.getByRole('button', { name: 'Try again' }).click()
  const table = page.getByRole('table')
  await expect(table.getByRole('link', { name: 'Spring launch' })).toHaveAttribute('href', '/app/projects/PRJ-0000000A')
  await expect(table).toContainText('Client owes money')
  await expect(table).toContainText('Date passed')
  expect(requests.at(-1).params.get('timezone')).toBeTruthy()
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('rows on this page only')

  await page.getByRole('button', { name: 'Next', exact: true }).click()
  const changed = page.getByRole('alert').filter({ hasText: 'The data changed' })
  await expect(changed).toBeVisible()
  await changed.getByRole('button', { name: 'Start from page 1' }).click()
  await expect(table.getByRole('link', { name: 'Spring launch' })).toBeVisible()
  expect(requests.at(-1).params.has('before')).toBe(false)
})

test('a reversed date range asks to fix the dates instead of calling the server', async ({ page }) => {
  const requests = await mockReports(page)
  await page.goto('/app/reports/sales-orders?from=2026-12-10&to=2026-12-01')
  await expect(page.getByRole('heading', { name: 'Check the dates' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download CSV' })).toBeDisabled()
  expect(requests.filter((request) => request.report === 'sales-orders')).toHaveLength(0)
  await page.getByLabel('Approved to').fill('2026-12-20')
  await expect(page.getByRole('heading', { name: 'Nothing to show' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clear filters' }).last()).toBeVisible()
})

test('Download CSV collects every page of the current filters into one file', async ({ page }) => {
  const next = { id: '507f1f77bcf86cd799439001', value: '2026-11-15', scope }
  await mockReports(page, {
    respond: ({ report, params, reply }) => {
      if (report !== 'invoices') return null
      const second = params.has('before')
      return reply({
        view: 'register',
        items: second ? [invoiceRow('02', '0.00')] : [invoiceRow('01', '1200.00')],
        next: second ? null : next,
        summary: { scope: 'returned_page', invoices: 1, requiresReview: 0, canonicalDuePastDate: 1 },
      })
    },
  })
  await page.goto('/app/reports/invoices')
  await expect(page.getByRole('table')).toContainText('$1,200.00')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^invoices-register-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/, '')
  const lines = text.split('\r\n')
  expect(lines[0]).toBe('Invoice,Status,Invoice date,Due,Total,Balance,Owner')
  expect(lines).toHaveLength(3)
  expect(lines[1]).toContain('INV-01 (PRJ-0000000A),Unpaid,2026-11-01,2026-11-15,1200.00,1200.00,Alex Smith')
  expect(lines[2]).toContain('INV-02')
  await expect(page.getByRole('status').filter({ hasText: 'Downloaded 2 invoices.' })).toBeVisible()
})

for (const width of [375, 820, 1440]) {
  test(`reports stay even and inside the screen at ${width}px`, async ({ page }, testInfo) => {
    await mockReports(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/app/reports')
    await expect(page.getByRole('link', { name: 'Leads report' })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`reports-${width}.png`), fullPage: true })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.goto('/app/reports/inquiries')
    await expect(page.getByRole('table')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`report-leads-${width}.png`), fullPage: true })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.goto('/app/reports/projects')
    await expect(page.getByRole('table')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath(`report-projects-${width}.png`), fullPage: true })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
