import { expect, test } from '@playwright/test'

// The client's page behind a quote approval link. The client is never signed in.
const token = `${'a1'.repeat(12)}.${'Qz_-'.repeat(10)}abc`
const code = `${'Kd9_'.repeat(10)}x-Z`
const path = '/api/v1/public/quotes/preview'
const document = {
  issuer: { name: 'Acme Print Co' },
  customer: { name: 'Acme Studio', billingAddress: { line1: '1 Main St', city: 'Austin' } },
  goods: [{ line: 1, description: 'Crew tee', selections: [{ selection: 1, attributes: [{ value: 'Red' }], quantityEach: 100, unitRate: '2.00', amount: '200.00' }] }],
  decoration: [], selectedGoodsDecorationSubtotal: '200.00', tax: { kind: 'supplied_amount', amount: '16.00' },
  freight: { kind: 'supplied_amount', amount: '20.00' }, knownQuotedCharges: '236.00', quotedChargesTotal: '236.00',
  validity: { validUntil: '2030-01-15T23:59:00.000Z', timezone: 'UTC' },
}

async function mockLink(page, { answer } = {}) {
  const requests = []
  const state = { status: 'waiting_for_client', actions: { approve: true, requestChange: true } }
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const body = request.method() === 'GET' ? null : request.postDataJSON()
    requests.push({ path: url.pathname, method: request.method(), body, headers: request.headers() })
    if (url.pathname !== path) return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not mocked' } } })
    if (request.method() === 'GET') {
      return route.fulfill({ json: { data: { document, validity: document.validity, status: state.status, actions: state.actions, approvalVerification: 'email_code', emailAvailable: true } } })
    }
    const custom = answer?.(route, body, requests)
    if (custom) return custom
    if (body.action === 'approve') Object.assign(state, { status: 'approved', actions: {} })
    if (body.action === 'request_change') Object.assign(state, { status: 'changes_requested', actions: { approve: true, requestChange: false } })
    return route.fulfill({ json: { data: { status: state.status } } })
  })
  return requests
}

test('the client opens the link, gets a code by email and approves the quote', async ({ page }) => {
  const requests = await mockLink(page)
  await page.goto(`/quote-preview#${token}`)
  await expect(page.getByRole('heading', { name: 'Quote from Acme Print Co' })).toBeVisible()
  // The secret leaves the address bar at once and goes only in the Authorization header.
  await expect(page).toHaveURL(/\/quote-preview$/)
  expect(requests[0].headers.authorization).toBe(`Quote ${token}`)
  await expect(page.getByText('$236.00').first()).toBeVisible()

  await page.getByRole('button', { name: 'Approve quote' }).click()
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByRole('textbox', { name: 'Your name' }).fill('Jane Buyer')
  await page.getByRole('textbox', { name: 'Code from the email' }).fill(code)
  await page.getByRole('button', { name: 'Approve quote' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'You approved this quote.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve quote' })).toHaveCount(0)

  const posts = requests.filter(item => item.method === 'POST')
  expect(posts.map(item => item.body)).toEqual([
    { action: 'request_code', operationKey: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    { action: 'approve', buyerName: 'Jane Buyer', code, operationKey: expect.stringMatching(/^[0-9a-f-]{36}$/) },
  ])
  expect(posts[0].body.operationKey).not.toBe(posts[1].body.operationKey)
  expect(posts.every(item => item.headers.authorization === `Quote ${token}`)).toBe(true)
  // Nothing else is read: the client sees no workspace data.
  expect(requests.filter(item => item.path !== path)).toEqual([])
})

test('asking for changes sends the note, and a retry after a failure keeps the same key', async ({ page }) => {
  const requests = await mockLink(page, {
    answer: (route, body, sent) => sent.filter(item => item.method === 'POST').length === 1
      ? route.fulfill({ status: 503, json: { error: { code: 'QUOTE_CUSTOMER_DEPENDENCIES_REQUIRED', message: 'Quote response unavailable' } } })
      : null,
  })
  await page.goto(`/quote-preview#${token}`)
  await page.getByRole('button', { name: 'Ask for changes' }).click()
  await page.getByRole('textbox', { name: 'What would you like to change?' }).fill('Could we have them in navy?')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toContainText('switched on')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'You asked for changes.' })).toBeVisible()
  const posts = requests.filter(item => item.method === 'POST').map(item => item.body)
  expect(posts).toHaveLength(2)
  expect(posts[0]).toEqual({ action: 'request_change', note: 'Could we have them in navy?', operationKey: expect.stringMatching(/^[0-9a-f-]{36}$/) })
  expect(posts[1]).toEqual(posts[0])
})

test('a wrong code is explained and the name must not hold < or >', async ({ page }) => {
  const requests = await mockLink(page, {
    answer: (route, body) => body.action === 'approve'
      ? route.fulfill({ status: 422, json: { error: { code: 'QUOTE_CODE_INVALID', message: 'Quote response unavailable' } } })
      : null,
  })
  await page.goto(`/quote-preview#${token}`)
  await page.getByRole('button', { name: 'Approve quote' }).click()
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByRole('textbox', { name: 'Your name' }).fill('<Jane>')
  await page.getByRole('textbox', { name: 'Code from the email' }).fill('123')
  await page.getByRole('button', { name: 'Approve quote' }).click()
  await expect(page.getByText('Please don’t use < or >.')).toBeVisible()
  await expect(page.getByText('Paste the whole code from the email.')).toBeVisible()
  expect(requests.filter(item => item.body?.action === 'approve')).toHaveLength(0)

  await page.getByRole('textbox', { name: 'Your name' }).fill('Jane Buyer')
  await page.getByRole('textbox', { name: 'Code from the email' }).fill(code)
  await page.getByRole('button', { name: 'Approve quote' }).click()
  await expect(page.getByRole('alert')).toHaveText('That code didn’t work. Check it, or send a new code.')
})

test('a link without its secret, or one that no longer works, says so', async ({ page }) => {
  const requests = await mockLink(page)
  await page.goto('/quote-preview')
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible()
  expect(requests).toEqual([])

  await page.route(`**${path}`, route => route.fulfill({ status: 404, json: { error: { code: 'QUOTE_PREVIEW_UNAVAILABLE', message: 'Quote response unavailable' } } }))
  await page.goto(`/quote-preview#${token}`)
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible()
})
