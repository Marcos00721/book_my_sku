import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const orgId = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439031'
const contactId = '507f1f77bcf86cd799439041'
const actorId = '507f1f77bcf86cd799439099'
const base = `/api/v1/organizations/${orgId}`
const endpoint = `${base}/projects`
const grants = ['projects.view', 'projects.add', 'projects.edit', 'clients.view', 'contacts.view']
const project = {
  _id: '507f1f77bcf86cd799439021', reference: 'PRJ-7K9M2X4A', name: 'Conference merchandise',
  clientId, ownerId: actorId, revision: 0, brief: '<p>Branded shirts and welcome kits.</p>',
  createdAt: '2026-11-28T10:00:00.000Z', requestedInHandsDate: '2026-12-20',
}
const cursor = { createdAt: project.createdAt, id: project._id, scope: 'a'.repeat(64) }

async function mockWorkspace(page, settings = {}) {
  const requests = []
  const state = { grants: settings.grants || grants, writesAllowed: settings.writesAllowed !== false, project: { ...project } }
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } })
    const record = { url, method: req.method(), body: req.method() === 'POST' ? req.postDataJSON() : null, key: req.headers()['idempotency-key'], authorization: req.headers().authorization }
    requests.push(record)
    if (url.pathname === '/api/v1/organizations') return reply({ items: [
      { id: orgId, name: 'Acme workspace', status: 'active' },
      ...(settings.secondWorkspace ? [{ id: '507f1f77bcf86cd799439012', name: 'Second workspace', status: 'active' }] : []),
    ], next: null })
    if (url.pathname.endsWith('/permissions')) return reply({ owner: true, grants: state.grants.map(key => ({ key, scope: /\.(add|create)$/.test(key) ? 'none' : 'all' })) })
    if (url.pathname.endsWith('/access')) return reply({ writesAllowed: state.writesAllowed, state: state.writesAllowed ? 'normal' : 'restricted' })
    if (settings.respond && await settings.respond({ route, url, reply, record, state })) return
    if (url.pathname.endsWith('/assignment-options')) return reply({ items: [{ actorId, label: 'Alex Smith' }], clientRepSuggestion: null })
    if (url.pathname.endsWith(`/clients/${clientId}/contacts`)) return reply({ items: [{ _id: contactId, name: 'Morgan Lee' }], next: null })
    if (url.pathname.endsWith('/clients')) return reply({ items: [{ _id: clientId, name: 'Acme Studio', clientCode: 'CLI-0001', status: 'active' }], next: null })
    if (url.pathname.endsWith(`/clients/${clientId}`)) return reply({ _id: clientId, name: 'Acme Studio', status: 'active' })
    if (url.pathname.endsWith(`/contacts/${contactId}`)) return reply({ _id: contactId, name: 'Morgan Lee' })
    if (url.pathname.endsWith('/projects') && req.method() === 'POST') {
      state.project = { ...state.project, ...record.body }
      return reply({ type: 'project', targetId: project._id, reference: project.reference, revision: 0 }, 201)
    }
    if (url.pathname.endsWith('/projects')) return reply({ items: [{ ...state.project, name: url.pathname.startsWith(base) ? state.project.name : 'Second workspace project' }], next: null })
    if (url.pathname === `${endpoint}/${project.reference}`) return reply(state.project)
    // A new project: no products, prices or quote yet.
    if (url.pathname === `${endpoint}/${project.reference}/lines`) return reply({ projectId: project._id, setRevision: 0, items: [], next: null })
    if (url.pathname === `${endpoint}/${project.reference}/goods-pricing-revisions/current`) return reply({ pricingRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' })
    if (url.pathname === `${endpoint}/${project.reference}/decoration-pricing-revisions/current`) return reply({ decorationRevision: 0, latestRevisionId: null, revision: null, draftComparison: 'not_checked' })
    if (url.pathname === `${endpoint}/${project.reference}/quote-draft-revisions/current`) return reply({ draftRevision: 0, latestRevisionId: null, revision: null })
    if (url.pathname === `${endpoint}/${project.reference}/quote`) return reply({ issuerPreparation: { availability: 'unavailable' }, quote: null, issued: null })
    if (url.pathname === `${endpoint}/${project.reference}/activity`) return route.fulfill({ json: { data: [{
      _id: '507f1f77bcf86cd799439061', event: 'created', actorId, targetRevision: 0,
      changedFields: ['name', 'clientId'], createdAt: project.createdAt,
    }] } })
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found' } } })
  })
  return { requests, state }
}

async function select(page, label, option, scope = page) {
  await scope.getByRole('button', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function startProject(page) {
  await page.getByRole('button', { name: 'Start a project', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Let’s start with your project', exact: true })
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Annual conference kits')
  await select(page, 'Client', 'Acme Studio · CLI-0001', dialog)
  return dialog
}

test('Projects navigation loads real list columns and opens detail and activity by immutable reference', async ({ page }) => {
  const { requests } = await mockWorkspace(page)
  await page.goto('/app')
  await page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', { name: 'Projects', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/projects$/)
  await expect(page.getByRole('columnheader')).toHaveText(['Project', 'Client', 'Status', 'Owner', 'Delivery date', 'Created', 'Actions'])
  await expect(page.getByRole('cell', { name: 'Acme Studio' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Alex Smith' })).toBeVisible()
  expect(requests.find(item => item.url.pathname === endpoint).url.searchParams.get('limit')).toBe('25')
  await page.getByRole('link', { name: /Conference merchandise PRJ-/ }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  // A project without products opens on Products; Details and Activity open in a panel over it.
  await expect(page.getByRole('heading', { name: 'What does your client need?' })).toBeVisible()
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Details panel' }).getByText('Branded shirts and welcome kits.')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Activity panel' }).getByText('Project created', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'What does your client need?' })).toBeVisible()
  expect(requests.some(item => item.url.pathname.endsWith('/activity'))).toBe(true)
})

test('server search and client/owner filters reset scoped pagination and clear together', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { respond: async ({ url, reply }) => {
    if (url.pathname !== endpoint) return false
    await reply({ items: [{ ...project, name: url.searchParams.has('before') ? 'Older project' : project.name }], next: url.searchParams.has('before') ? null : cursor })
    return true
  } })
  const last = () => requests.filter(item => item.url.pathname === endpoint).at(-1)?.url
  await page.goto('/app/projects')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('link', { name: /Older project/ })).toBeVisible()
  expect(JSON.parse(last().searchParams.get('before'))).toEqual(cursor)
  await select(page, 'Client filter', 'Acme Studio')
  await expect.poll(() => last()?.searchParams.get('clientId')).toBe(clientId)
  expect(last().searchParams.has('before')).toBe(false)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('link', { name: /Older project/ })).toBeVisible()
  await select(page, 'Project owner filter', 'Alex Smith')
  await expect.poll(() => last()?.searchParams.get('ownerId')).toBe(actorId)
  expect(last().searchParams.has('before')).toBe(false)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('link', { name: /Older project/ })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('  PRJ-7K9  ')
  await expect.poll(() => last()?.searchParams.get('search')).toBe('PRJ-7K9')
  expect(last().searchParams.has('before')).toBe(false)
  expect(last().searchParams.get('clientId')).toBe(clientId)
  expect(last().searchParams.get('ownerId')).toBe(actorId)
  await page.getByRole('button', { name: 'Clear project filters' }).click()
  await expect.poll(() => last()?.searchParams.has('search')).toBe(false)
  expect([...last().searchParams.keys()]).toEqual(['limit'])
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled()
})

test('create uses the minimum supported payload, bearer token and UUID and opens its returned reference', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { grants: ['projects.view', 'projects.add', 'clients.view'] })
  await page.goto('/app/projects')
  const dialog = await startProject(page)
  await expect(dialog.getByText('Assign team members')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
  await expect(page.getByRole('status').filter({ hasText: 'Project created.' })).toBeVisible()
  const post = requests.find(item => item.method === 'POST' && item.url.pathname === endpoint)
  expect(post.body).toEqual({ clientId, name: 'Annual conference kits' })
  expect(post.key).toMatch(/^[a-f0-9-]{36}$/)
  expect(post.authorization).toBe('Bearer registration-access-token')
  expect(requests.filter(item => item.url.pathname.endsWith('/assignment-options'))).toHaveLength(0)
})

test('optional brief, contact, date and explicitly chosen assignments follow the create contract', async ({ page }) => {
  const { requests } = await mockWorkspace(page)
  await page.goto('/app/projects')
  const dialog = await startProject(page)
  await dialog.getByRole('textbox', { name: 'Short description', exact: true }).fill('A launch kit for the team.')
  await dialog.getByLabel('Delivery date', { exact: true }).fill('2026-12-20')
  await select(page, 'Contact person', 'Morgan Lee', dialog)
  await dialog.locator('summary').filter({ hasText: 'Assign team members' }).click()
  await select(page, 'Client representative', 'Alex Smith', dialog)
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
  const post = requests.find(item => item.method === 'POST' && item.url.pathname === endpoint)
  expect(post.body).toEqual({ clientId, name: 'Annual conference kits', brief: '<p>A launch kit for the team.</p>', requestedInHandsDate: '2026-12-20', contactId, clientRepId: actorId })
  expect(requests.some(item => item.url.searchParams.get('purpose') === 'project' && item.url.searchParams.get('clientId') === clientId)).toBe(true)
})

test('staging owner Project create grant exposes Add project and submits the existing API payload', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { grants: ['projects.view', 'projects.create', 'clients.view'] })
  await page.goto('/app/projects')
  const dialog = await startProject(page)
  await expect(dialog.getByText('Assign team members')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
  expect(requests.find(item => item.method === 'POST' && item.url.pathname === endpoint).body)
    .toEqual({ clientId, name: 'Annual conference kits' })
})

test('uncertain create locks the draft and retries the exact body and UUID without duplicate navigation', async ({ page }) => {
  let failed = false
  const { requests } = await mockWorkspace(page, { respond: async ({ route, url, record }) => {
    if (url.pathname !== endpoint || record.method !== 'POST' || failed) return false
    failed = true
    await route.fulfill({ status: 503, json: { error: { code: 'TEMPORARY', message: 'Please retry.' } } })
    return true
  } })
  await page.goto('/app/projects')
  const dialog = await startProject(page)
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: 'Project name' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  await dialog.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
  const posts = requests.filter(item => item.url.pathname === endpoint && item.method === 'POST')
  expect(posts).toHaveLength(2)
  expect(posts[1].body).toEqual(posts[0].body)
  expect(posts[1].key).toBe(posts[0].key)
})

test('required client validation prevents submission and Clear resets hidden selections', async ({ page }) => {
  const { requests } = await mockWorkspace(page)
  await page.goto('/app/projects')
  await page.getByRole('button', { name: 'Start a project', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Let’s start with your project', exact: true })
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Name only')
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(dialog.getByText('Choose a client.', { exact: true })).toBeVisible()
  expect(requests.some(item => item.method === 'POST')).toBe(false)
  await select(page, 'Client', 'Acme Studio · CLI-0001', dialog)
  await select(page, 'Contact person', 'Morgan Lee', dialog)
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: 'Project name' })).toHaveValue('')
  await expect(dialog.getByRole('button', { name: 'Client', exact: true })).toContainText('Choose an option')
  await expect(dialog.getByRole('button', { name: 'Contact person', exact: true })).toHaveCount(0)
})

test('permission denial prevents project reads and navigation even for the organization owner', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { grants: ['clients.view'] })
  await page.goto(`/app/projects/${project.reference}`)
  await expect(page.getByRole('heading', { name: 'Access is limited' })).toBeVisible()
  expect(requests.some(item => item.url.pathname.includes('/projects'))).toBe(false)
  await expect(page.getByRole('link', { name: 'Projects', exact: true })).toHaveCount(0)
})

test('view-only projects make no client or assignment directory requests and expose no write action', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { grants: ['projects.view'] })
  await page.goto('/app/projects')
  await expect(page.getByRole('link', { name: /Conference merchandise PRJ-/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start a project', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Client filter', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Project owner filter', exact: true })).toHaveCount(0)
  expect(requests.some(item => /\/(clients|assignment-options)(\/|$)/.test(item.url.pathname))).toBe(false)
})

test('paused billing preserves lists and disables create including quick create', async ({ page }) => {
  await mockWorkspace(page, { writesAllowed: false })
  await page.goto('/app/projects')
  await expect(page.getByRole('link', { name: /Conference merchandise PRJ-/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start a project', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Quick create', exact: true })).toHaveCount(0)
})

test('backend unavailable renders retry without inventing an empty list', async ({ page }) => {
  let unavailable = true
  await mockWorkspace(page, { respond: async ({ route, url }) => {
    if (!unavailable || url.pathname !== endpoint) return false
    await route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not found' } } })
    return true
  } })
  await page.goto('/app/projects')
  await expect(page.getByRole('alert')).toContainText('Projects are not available for this workspace yet.')
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toHaveCount(0)
  unavailable = false
  await page.getByRole('button', { name: 'Reload latest data' }).click()
  await expect(page.getByRole('link', { name: /Conference merchandise PRJ-/ })).toBeVisible()
})

test('empty and filtered empty states preserve filters and offer a reset', async ({ page }) => {
  await mockWorkspace(page, { respond: async ({ url, reply }) => {
    if (url.pathname !== endpoint) return false
    await reply({ items: [], next: null })
    return true
  } })
  await page.goto('/app/projects')
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('Missing project')
  await expect(page.getByRole('heading', { name: 'No matching projects' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
})

test('Quick create opens Add project and uses the returned Project reference', async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/app')
  await page.getByRole('button', { name: 'Quick create', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Add project', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Let’s start with your project', exact: true })
  await dialog.getByRole('textbox', { name: 'Project name' }).fill('Quick project')
  await select(page, 'Client', 'Acme Studio · CLI-0001', dialog)
  await dialog.getByRole('button', { name: 'Create project', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}$`))
})

test('switching workspace discards the previous workspace filters and rows', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { secondWorkspace: true })
  await page.goto('/app/projects')
  await page.getByRole('searchbox', { name: 'Search projects' }).fill('Conference')
  await expect.poll(() => requests.filter(item => item.url.pathname === endpoint).at(-1)?.url.searchParams.get('search')).toBe('Conference')
  await page.getByLabel('Switch workspace').selectOption('507f1f77bcf86cd799439012')
  await expect(page.getByRole('link', { name: /Second workspace project/ })).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search projects' })).toHaveValue('')
  expect(requests.filter(item => item.url.pathname === '/api/v1/organizations/507f1f77bcf86cd799439012/projects').at(-1).url.searchParams.has('search')).toBe(false)
})

for (const theme of ['light', 'dark']) {
  for (const width of [320, 375, 834, 1440]) {
    test(`Project list and Add Project fit ${width}px in ${theme} mode`, async ({ page }, testInfo) => {
      await mockWorkspace(page)
      await page.addInitScript(value => localStorage.setItem('theme', value), theme)
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/app/projects')
      await expect(page.getByRole('link', { name: /Conference merchandise PRJ-/ })).toBeVisible()
      if (width === 1440) {
        const search = await page.getByRole('searchbox', { name: 'Search projects' }).boundingBox()
        const client = await page.getByRole('button', { name: 'Client filter', exact: true }).boundingBox()
        const owner = await page.getByRole('button', { name: 'Project owner filter', exact: true }).boundingBox()
        expect(Math.abs(search.y - client.y)).toBeLessThanOrEqual(1)
        expect(Math.abs(search.y - owner.y)).toBeLessThanOrEqual(1)
      }
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: testInfo.outputPath(`projects-${theme}-${width}.png`), fullPage: true })
      const dialog = await startProject(page)
      await expect(dialog.getByRole('button', { name: 'Create project', exact: true })).toBeInViewport()
      await expect.poll(() => dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
      await page.screenshot({ path: testInfo.outputPath(`project-create-${theme}-${width}.png`), fullPage: true })
    })
  }
}

// What newer servers send with every project: the client, the people, the totals, the next step.
const summary = (fields = {}) => ({
  business: { commercialStatus: 'approved', displayStatus: 'Approved', lifecycleStatus: 'open', allowedActions: {} },
  responsibilities: [{ field: 'ownerId', role: 'Project owner', actor: { id: actorId, label: 'Alex Smith' } }],
  overview: {
    client: { availability: 'available', name: 'Acme Studio', status: 'active' },
    products: { availability: 'available', setRevision: 2, selectedLineCount: 2 },
    quote: { availability: 'available', issued: { quoteNumber: 'Q-0007', total: '1100.00', currency: 'USD' } },
    order: { availability: 'available', accepted: { orderId: '507f1f77bcf86cd799439071', orderNumber: 'SO-0003', total: '1250.00', currency: 'USD', active: true } },
    invoices: { availability: 'available', issuedCount: 1, openDraftCount: 0, payment: { scope: 'issued_invoices', status: 'partially_paid', invoicedTotal: '1250.00', outstanding: '750.00' } },
    assessment: 'summary_only', blockers: [],
    nextActions: [{ kind: 'navigate', section: 'invoices', label: 'Review the customer balance', code: 'CUSTOMER_DUE', grantsAuthority: false }],
    ...fields,
  },
})

test('the list shows client, next step, amount and owner from one request', async ({ page }) => {
  const second = {
    ...project, _id: '507f1f77bcf86cd799439022', reference: 'PRJ-8K9M2X4B', name: 'Spring gifts',
    ...summary({
      order: { availability: 'available', accepted: null }, quote: { availability: 'unavailable' }, invoices: { availability: 'restricted' },
      nextActions: [{ kind: 'navigate', section: 'quotes', label: 'Review requested changes', code: 'QUOTE_CHANGES_REQUESTED', grantsAuthority: false }],
    }),
  }
  const { requests } = await mockWorkspace(page, { respond: async ({ url, reply }) => {
    if (url.pathname !== endpoint) return false
    await reply({ items: [{ ...project, ...summary() }, second], next: null })
    return true
  } })
  await page.goto('/app/projects')
  await expect(page.getByRole('columnheader')).toHaveText(['Project', 'Client', 'Status', 'Next step', 'Amount', 'Owner', 'Delivery date', 'Actions'])
  const first = page.getByRole('row', { name: /Conference merchandise/ })
  await expect(first.getByRole('link', { name: 'Acme Studio' })).toBeVisible()
  await expect(first.getByText('$1,250.00')).toBeVisible()
  await expect(first.getByText('Order SO-0003')).toBeVisible()
  await expect(first.getByText('Alex Smith')).toBeVisible()
  // What could not be read says so; it never shows as nothing or zero.
  await expect(page.getByRole('row', { name: /Spring gifts/ }).getByText('Couldn’t load')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Client asked for changes: Spring gifts' })).toHaveAttribute('href', /PRJ-8K9M2X4B\?step=quote$/)
  // No request per row.
  expect(requests.some(item => item.url.pathname.endsWith(`/clients/${clientId}`))).toBe(false)

  // The next step opens the project on the step that needs someone.
  await first.getByRole('link', { name: 'Collect the payment: Conference merchandise' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${project.reference}\\?step=invoice$`))
})

test('a project opens with its summary: the client and the money at a glance', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { respond: async ({ url, reply }) => {
    if (url.pathname !== `${endpoint}/${project.reference}`) return false
    await reply(url.searchParams.get('view') === 'overview' ? { ...project, ...summary() } : project)
    return true
  } })
  await page.goto(`/app/projects/${project.reference}`)
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  const facts = page.getByRole('list', { name: 'Project at a glance' })
  await expect(facts.getByRole('listitem')).toHaveText(['Order$1,250.00SO-0003', 'PaymentPartly paid$750.00 still to pay'])
  await expect(page.locator('.project-meta').getByRole('link', { name: 'Acme Studio' })).toBeVisible()
  expect(requests.filter(item => item.url.pathname === `${endpoint}/${project.reference}`).map(item => item.url.search)).toEqual(['?view=overview'])
  expect(requests.some(item => item.url.pathname.endsWith(`/clients/${clientId}`))).toBe(false)
})

test('a server from before the summary still opens the project', async ({ page }) => {
  const { requests } = await mockWorkspace(page, { respond: async ({ route, url, reply }) => {
    if (url.pathname !== `${endpoint}/${project.reference}`) return false
    if (url.searchParams.has('view')) await route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_FAILED', message: 'Unknown query' } } })
    else await reply(project)
    return true
  } })
  await page.goto(`/app/projects/${project.reference}`)
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await expect(page.locator('.project-meta').getByText('Acme Studio')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Project at a glance' })).toHaveCount(0)
  // It is asked the new way once, then the old way from then on.
  await page.getByRole('button', { name: 'Refresh project' }).click()
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await expect.poll(() => requests.filter(item => item.url.pathname === `${endpoint}/${project.reference}`).map(item => item.url.search)).toEqual(['?view=overview', '', ''])
})
