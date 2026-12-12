import { test, expect } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const orgA = '507f1f77bcf86cd799439011'
const orgB = '507f1f77bcf86cd799439012'
const paymentRequestId = '507f1f77bcf86cd7994390aa'
const authorizeUrl = 'https://connect.stripe.com/oauth/authorize?response_type=code&client_id=ca_test&scope=read_write&state=opaque-state'
const code = 'ac_test_authorization_code'
const state = 'opaque-connect-state'

async function setup(page, { owner = true, grants = ['invoices.view'], organizations, handler } = {}) {
  await mockSignedIn(page)
  const calls = []
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const name = url.pathname.replace('/api/v1', '')
    const reply = (data, status = 200) => route.fulfill({ status, json: status >= 400 ? { error: data } : { data } })
    calls.push({ name, method: request.method(), body: request.postData() ? request.postDataJSON() : null })
    if (handler && await handler({ name, method: request.method(), reply, calls })) return
    if (name === '/organizations') return reply({ items: organizations || [{ id: orgA, name: 'North Studio', status: 'active' }], next: null })
    if (name.endsWith('/permissions')) return reply({ owner, grants: grants.map(key => ({ key, scope: 'all' })) })
    if (name.endsWith('/access')) return reply({ writesAllowed: true, state: 'normal' })
    if (name.endsWith('/integrations/stripe')) return reply({ status: 'disconnected', revision: 0 })
    return reply({ items: [], next: null })
  })
  return calls
}

test('Integrations offers Stripe and only follows a verified Connect link for the current workspace', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name === `/organizations/${orgA}/integrations/stripe/connect`) {
      await reply({ authorizationUrl: authorizeUrl })
      return true
    }
    if (name === `/organizations/${orgA}/integrations/stripe`) {
      await reply({ status: 'disconnected', revision: 0 })
      return true
    }
  } })
  await page.route('https://connect.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Stripe Connect</h1>' }))
  await page.goto('/app/integrations')
  await page.getByRole('link', { name: 'Manage Stripe connection', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Connect Stripe', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Connect Stripe', exact: true }).click()
  await expect(page).toHaveURL(authorizeUrl)
  const connect = calls.find(call => call.name.endsWith('/connect'))
  expect(connect.name).toBe(`/organizations/${orgA}/integrations/stripe/connect`)
  expect(connect.body).toEqual({ returnUrl: 'http://127.0.0.1:5174/app/integrations/stripe/callback' })
  expect(JSON.stringify(calls)).not.toContain(code)
})

test('a bad Stripe link is refused and an authorization error does not call the callback', async ({ page }) => {
  const calls = await setup(page, { handler: async ({ name, reply }) => {
    if (name.endsWith('/integrations/stripe/connect')) {
      await reply({ authorizationUrl: 'https://connect.stripe.com.attacker.example/oauth/authorize?state=x' })
      return true
    }
  } })
  await page.goto('/app/integrations/stripe')
  await page.getByRole('button', { name: 'Connect Stripe', exact: true }).click()
  await expect(page.getByText('The Stripe connection link could not be verified. Please try again.')).toBeVisible()
  await expect(page).toHaveURL('/app/integrations/stripe')
  expect(calls.some(call => call.name.endsWith('/callback'))).toBe(false)

  const postsBeforeReturn = calls.filter(call => call.method === 'POST').length
  await page.goto(`/app/integrations/stripe/callback?error=access_denied&error_description=${code}`)
  await expect(page).toHaveURL('/app/integrations/stripe/callback')
  await expect(page.getByText('Stripe authorization was canceled. No account was connected.')).toBeVisible()
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(postsBeforeReturn)
  expect(calls.some(call => call.name.endsWith('/callback'))).toBe(false)
  const stored = await page.evaluate(() => JSON.stringify([location.href, sessionStorage.getItem('bms.stripe.organizationId'), localStorage.getItem('bms.stripe.organizationId')]))
  expect(stored).not.toContain(code)
  expect(stored).not.toContain('access_denied')
})

test('the Connect return restores the selected workspace, submits code and state once, and removes them from the URL', async ({ page }) => {
  const calls = await setup(page, {
    organizations: [
      { id: orgA, name: 'North Studio', status: 'active' },
      { id: orgB, name: 'South Studio', status: 'active' },
    ],
    handler: async ({ name, method, reply }) => {
      if (name === `/organizations/${orgB}/integrations/stripe/callback` && method === 'POST') {
        await reply({ status: 'connected', accountName: 'South payments' })
        return true
      }
    },
  })
  await page.addInitScript(({ orgB }) => sessionStorage.setItem('bms.stripe.organizationId', orgB), { orgB })
  await page.goto(`/app/integrations/stripe/callback?code=${code}&state=${state}`)
  await expect(page).toHaveURL('/app/integrations/stripe/callback')
  await expect(page.getByRole('combobox', { name: 'Switch workspace' })).toHaveValue(orgB)
  await expect(page.getByText('Stripe is connected for this workspace.')).toBeVisible()
  const posts = calls.filter(call => call.name.endsWith('/callback'))
  expect(posts).toHaveLength(1)
  expect(posts[0].name).toBe(`/organizations/${orgB}/integrations/stripe/callback`)
  expect(posts[0].body).toEqual({ code, state })
  const stored = await page.evaluate(() => location.href + JSON.stringify(sessionStorage) + JSON.stringify(localStorage))
  expect(stored).not.toContain(code)
  expect(stored).not.toContain(state)
})

test('a successful Checkout return shows processing and does not mark the invoice paid', async ({ page }) => {
  const calls = await setup(page, {
    owner: false,
    organizations: [
      { id: orgA, name: 'North Studio', status: 'active' },
      { id: orgB, name: 'South Studio', status: 'active' },
    ],
    handler: async ({ name, method, reply }) => {
      if (name === `/organizations/${orgB}/invoice-payments/${paymentRequestId}` && method === 'GET') {
        await reply({
          status: 'complete',
          paymentStatus: 'processing',
          invoiceNumber: 'INV-100',
          amount: '20.00',
          currency: 'USD',
          paymentRequestId,
        })
        return true
      }
    },
  })
  await page.goto(`/app/invoice-payments/success?organizationId=${orgB}&paymentRequestId=${paymentRequestId}&projectReference=PRJ-23456789&invoiceNumber=INV-100&session_id=cs_test_secret`)
  await expect(page).toHaveURL('/app/invoice-payments/success')
  await expect(page.getByRole('combobox', { name: 'Switch workspace' })).toHaveValue(orgB)
  await expect(page.getByText('Processing', { exact: true })).toBeVisible()
  await expect(page.getByText('INV-100', { exact: true })).toBeVisible()
  await expect(page.getByText('Arriving here does not mark the invoice paid.')).toBeVisible()
  expect(calls.filter(call => call.method !== 'GET')).toHaveLength(0)
  expect(calls.some(call => call.method === 'GET' && call.name === `/organizations/${orgB}/invoice-payments/${paymentRequestId}`)).toBe(true)
  const stored = await page.evaluate(() => location.href + JSON.stringify(sessionStorage))
  expect(stored).not.toContain('cs_test_secret')
})

test('canceling Checkout keeps the original payment request and does not create another', async ({ page }) => {
  const calls = await setup(page, {
    owner: false,
    handler: async ({ name, method, reply }) => {
      if (name === `/organizations/${orgA}/invoice-payments/${paymentRequestId}` && method === 'GET') {
        await reply({ status: 'unpaid', invoiceNumber: 'INV-100', amount: '20.00', currency: 'USD', paymentRequestId })
        return true
      }
    },
  })
  await page.addInitScript(({ orgA, paymentRequestId }) => {
    sessionStorage.setItem('bms.stripe.organizationId', orgA)
    sessionStorage.setItem('bms.invoice-payment', JSON.stringify({
      organizationId: orgA,
      paymentRequestId,
      projectReference: 'PRJ-23456789',
      draftId: null,
      invoiceId: null,
      invoiceNumber: 'INV-100',
    }))
  }, { orgA, paymentRequestId })
  await page.goto('/app/invoice-payments/cancel')
  await expect(page.getByRole('heading', { name: 'Payment canceled', exact: true })).toBeVisible()
  await expect(page.getByText('No replacement payment request was created.')).toBeVisible()
  await expect(page.getByText('Not paid', { exact: true })).toBeVisible()
  await expect(page.getByText('INV-100', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.method !== 'GET')).toHaveLength(0)
  expect(calls.some(call => call.method === 'GET' && call.name.endsWith(`/invoice-payments/${paymentRequestId}`))).toBe(true)
})
