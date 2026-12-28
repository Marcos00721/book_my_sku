import process from 'node:process'
import { expect, test } from '@playwright/test'
import { authUrl, mockSignedIn } from '../helpers/auth'

// One build, checked at both public addresses (see README.md in this folder).
const cloudRunOrigin = 'https://bookmysku-staging-ob4uzid57a-el.a.run.app'
const builtApi = process.env.TWO_ORIGIN_BUILT_API || 'https://bookmysku-staging-647834327133.asia-south1.run.app/api/v1'
const orgId = '507f1f77bcf86cd799439011'
const connectionId = '507f1f77bcf86cd799439051'
const onCloudRun = () => test.info().project.name === 'cloudrun'
const pageOrigin = () => test.info().project.use.baseURL

const journey = {
  actorId: '507f1f77bcf86cd799439099',
  nextAction: 'review_offer',
  invitations: { items: [] },
  offer: {
    state: 'available',
    checkoutAllowed: true,
    offer: {
      revision: 1, currency: 'USD', interval: 'month', unit: 'seat',
      phases: [
        { kind: 'trial', months: 2, unitAmountMinor: 0 },
        { kind: 'standard', months: null, unitAmountMinor: 2500 },
      ],
    },
    consent: { required: true, termsVersion: 'recurring-v1', termsUrl: 'https://book-my-sku.vercel.app/billing-terms' },
    initialQuantity: 1,
    taxes: 'not_enabled',
  },
}

/** Everything the browser refused to load or run on this page. */
async function watchBlocked(page) {
  await page.addInitScript(() => {
    window.__blocked = []
    document.addEventListener('securitypolicyviolation', (event) =>
      window.__blocked.push(`${event.effectiveDirective} ${event.blockedURI}`))
  })
  return () => page.evaluate(() => window.__blocked)
}

async function mockApi(page, respond) {
  const calls = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    calls.push({ url: `${url.origin}${url.pathname}`, method: request.method(), headers: request.headers() })
    let answered = false
    const reply = (data, status = 200) => {
      answered = true
      return route.fulfill({ status, json: status >= 400 ? { error: data } : { data } })
    }
    await respond({ path: url.pathname, method: request.method(), reply })
    if (!answered) await reply({ code: 'NOT_FOUND', message: 'Route not found' }, 404)
  })
  return calls
}

test('the pages come from this computer, not from the live sites', async ({ page }) => {
  const response = await page.goto('/login')
  expect(response.headers()['x-harness']).toBe(onCloudRun() ? 'cloudrun' : 'vercel')
  expect(new URL(page.url()).origin).toBe(pageOrigin())
})

test('API calls use the short path on Cloud Run and the build’s own address on Vercel', async ({ page }) => {
  await mockSignedIn(page)
  const calls = await mockApi(page, ({ path, reply }) => path.endsWith('/onboarding/journey') && reply(journey))
  await page.goto('/billing-terms')
  await expect(page.getByRole('heading', { name: 'Billing terms' })).toBeVisible()
  const call = calls.find((item) => item.url.endsWith('/onboarding/journey'))
  expect(call.url).toBe(onCloudRun() ? `${cloudRunOrigin}/api/v1/onboarding/journey` : `${builtApi}/onboarding/journey`)
  expect(call.headers.authorization).toBe('Bearer registration-access-token')
  // No API call goes anywhere else, at either address.
  const expected = onCloudRun() ? `${cloudRunOrigin}/api/v1/` : `${builtApi}/`
  expect(calls.filter((item) => !item.url.startsWith(expected))).toEqual([])
})

test('the billing terms page shows the offer the server holds, and no terms of its own', async ({ page }) => {
  await mockSignedIn(page)
  await mockApi(page, ({ path, reply }) => path.endsWith('/onboarding/journey') && reply(journey))
  await page.goto('/billing-terms')
  const terms = page.getByRole('region', { name: 'Recurring billing terms' })
  await expect(terms).toContainText('$25.00')
  await expect(terms).toContainText('per seat / month')
  await expect(terms).toContainText('For 2 months')
  await expect(terms).toContainText('Terms version: recurring-v1')
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(page).toHaveURL(/\/billing-terms$/)
})

test('signed out, the billing terms page asks to sign in and stays put', async ({ page }) => {
  await mockApi(page, () => false)
  await page.goto('/billing-terms')
  await expect(page.getByRole('heading', { name: 'Billing terms' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page).toHaveURL(/\/billing-terms$/)
})

test('a saved dark theme is put on by the script file, before the app itself loads', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
  // Hold the app back: only /static/theme-init.js can have set the theme.
  await page.route('**/assets/index-*.js', (route) => route.abort())
  await page.goto('/app')
  await expect(page.locator('html')).toHaveClass(/dark/)
  expect(await page.locator('script:not([src])').count()).toBe(0)
  await page.goto('/login')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('the Inter font loads from the page’s own address, not from Google', async ({ page }) => {
  const requests = []
  page.on('request', (request) => requests.push(request.url()))
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const fonts = requests.filter((url) => url.endsWith('.woff2'))
  expect(fonts.length).toBeGreaterThan(0)
  expect(fonts.filter((url) => !url.startsWith(`${pageOrigin()}/assets/inter-`))).toEqual([])
  expect(requests.filter((url) => /fonts\.(googleapis|gstatic)\.com/.test(url))).toEqual([])
  expect(await page.evaluate(() => [...document.fonts].some((face) => face.family.includes('Inter') && face.status === 'loaded'))).toBe(true)
})

test('Outlook sign-in is offered on Cloud Run and hidden on Vercel', async ({ page }) => {
  await mockSignedIn(page)
  await page.route('https://login.microsoftonline.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Microsoft sign-in</h1>' }))
  const outlook = {
    id: connectionId, provider: 'graph', ownerKind: 'personal', state: 'connected', label: 'Alex.Smith@acme.test',
    revision: 1, epoch: 1, credentialRevision: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  }
  const calls = await mockApi(page, ({ path, method, reply }) => {
    if (path === '/api/v1/organizations') return reply({ items: [{ id: orgId, name: 'Acme workspace', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner: false, grants: ['mail.view', 'mail.add', 'mail.edit', 'mail.delete'].map((key) => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/mail/connections') && method === 'GET') return reply({ items: [outlook], next: null })
    if (path.endsWith('/mail/graph/flows') && method === 'POST')
      return reply({ authorizationUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=abc', expiresAt: '2099-01-01T00:00:00.000Z' }, 201)
    return false
  })
  await page.goto('/app/integrations/email')
  // The account and the parts that need no Microsoft sign-in are there at both addresses.
  await expect(page.getByRole('heading', { name: 'Alex.Smith@acme.test' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add SMTP account' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  const signIns = ['Connect Outlook', 'Connect personal Outlook', 'Reconnect']
  if (!onCloudRun()) {
    for (const name of signIns) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Outlook (Microsoft 365)' })).toHaveCount(0)
    return
  }
  for (const name of signIns) await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Connect Outlook', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Microsoft sign-in' })).toBeVisible()
  const start = calls.find((item) => item.url.endsWith('/mail/graph/flows'))
  expect(start.url).toBe(`${cloudRunOrigin}/api/v1/organizations/${orgId}/mail/graph/flows`)
  // The server checks this header against its completion address.
  expect(start.headers.origin).toBe(cloudRunOrigin)
})

test('the password reset link comes back to the address it was asked from', async ({ page }) => {
  let recover
  await page.route(`${authUrl}/auth/v1/recover**`, (route) => {
    recover = new URL(route.request().url())
    return route.fulfill({ json: {} })
  })
  await page.goto('/forgot-password')
  await page.getByLabel('Email address').fill('alex@example.com')
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  expect(recover.searchParams.get('redirect_to')).toBe(`${pageOrigin()}/reset-password`)
})

test('nothing on the sign-in, help and billing terms pages is blocked by the server’s security rules', async ({ page }) => {
  const blocked = await watchBlocked(page)
  await mockApi(page, () => false)
  for (const path of ['/login', '/register', '/forgot-password', '/billing-terms']) {
    await page.goto(path)
    await page.evaluate(() => document.fonts.ready)
    await expect(page.locator('#root > *').first()).toBeVisible()
    expect(await blocked(), path).toEqual([])
  }
})
