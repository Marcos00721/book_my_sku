import { expect, test } from '@playwright/test'

// The public lead form behind a workspace's private link. The visitor is never signed in.
const token = `v1.${'a'.repeat(32)}.${'B_-c'.repeat(10)}xyz`
const submitPath = `/api/v1/public/inquiry-forms/${token}/submissions`

async function mockForm(page, respond = route => route.fulfill({ status: 202, json: { data: { receipt: '0b6f1c2e-6a59-4d0e-9a51-6f2f2b9f3c11' } } })) {
  const requests = []
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    requests.push({ path: url.pathname, method: request.method(), body: request.postDataJSON(), headers: request.headers() })
    if (url.pathname === submitPath && request.method() === 'POST') return respond(route, requests.length)
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not mocked' } } })
  })
  return requests
}

async function fillForm(page, message = 'Need 200 tees') {
  await page.getByLabel('Company name').fill('Acme Studio')
  await page.getByLabel('Your name').fill('Morgan Lee')
  await page.getByLabel('Email address').fill('morgan@acme.test')
  await page.getByLabel('What do you need?').fill(message)
}

test('the private link opens the form without signing in and sends the request', async ({ page }) => {
  const requests = await mockForm(page)
  await page.goto(`/inquiry-forms/${token}`)
  await expect(page).toHaveURL(`/inquiry-forms/${token}`)
  await expect(page.getByRole('heading', { name: 'Tell us what you need' })).toBeVisible()

  await fillForm(page, '200 tees <navy>\nLogo on the front\n\nDeliver to "Chicago" & Denver')
  await page.getByLabel('Phone').fill('+1 415 555 0123')
  await page.getByLabel('When do you need it?').fill('2030-05-01')
  await page.getByRole('button', { name: 'Send request' }).click()

  await expect(page.getByRole('heading', { name: 'Thank you, your request was sent' })).toBeVisible()
  await expect(page.getByText('The team will get back to you at morgan@acme.test.')).toBeVisible()
  const sent = requests.filter(item => item.path === submitPath)
  expect(sent).toHaveLength(1)
  expect(sent[0].body).toEqual({
    companyName: 'Acme Studio', contactName: 'Morgan Lee', email: 'morgan@acme.test', phone: '415-555-0123',
    requestedInHandsDate: '2030-05-01',
    // Typed text stays text: no HTML from the visitor gets through.
    requirement: '<p>200 tees &lt;navy&gt;<br>Logo on the front</p><p>Deliver to &quot;Chicago&quot; &amp; Denver</p>',
  })
  expect(sent[0].headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
  expect(sent[0].headers.authorization).toBeUndefined()
  // Nothing else is read: the visitor sees no workspace data.
  expect(requests.filter(item => item.path !== submitPath)).toEqual([])

  await page.getByRole('button', { name: 'Send another request' }).click()
  await expect(page.getByLabel('Company name')).toHaveValue('')
})

test('missing details are shown next to their fields and nothing is sent', async ({ page }) => {
  const requests = await mockForm(page)
  await page.goto(`/inquiry-forms/${token}`)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Enter your company name.')).toBeVisible()
  await expect(page.getByText('Enter your name.')).toBeVisible()
  await expect(page.getByText('Enter your email address.')).toBeVisible()
  await expect(page.getByText('Tell us what you need.')).toBeVisible()
  await page.getByLabel('Email address').fill('not-an-email')
  await expect(page.getByText(/Enter a valid email address/)).toBeVisible()
  expect(requests).toEqual([])
})

test('a lost answer is sent again with the same key, so only one lead is made', async ({ page }) => {
  const requests = await mockForm(page, (route, count) => count === 1
    ? route.abort('connectionreset')
    : route.fulfill({ status: 202, json: { data: { receipt: '0b6f1c2e-6a59-4d0e-9a51-6f2f2b9f3c11' } } }))
  await page.goto(`/inquiry-forms/${token}`)
  await fillForm(page)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText(/couldn’t be sent. Check your internet connection/)).toBeVisible()
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByRole('heading', { name: 'Thank you, your request was sent' })).toBeVisible()
  const keys = requests.map(item => item.headers['idempotency-key'])
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
})

test('a form that is switched off says so in plain words', async ({ page }) => {
  await mockForm(page, route => route.fulfill({ status: 503, json: { error: { code: 'INQUIRY_PUBLIC_UNAVAILABLE', message: 'Inquiry submission unavailable' } } }))
  await page.goto(`/inquiry-forms/${token}`)
  await fillForm(page)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('This form isn’t taking requests right now. Please contact the company directly.')).toBeVisible()
  await expect(page.getByLabel('Company name')).toHaveValue('Acme Studio')
})

test('a broken link says so instead of showing the login page', async ({ page }) => {
  const requests = await mockForm(page)
  await page.goto('/inquiry-forms/not-a-real-link')
  await expect(page.getByRole('heading', { name: 'This link doesn’t work' })).toBeVisible()
  await expect(page).toHaveURL('/inquiry-forms/not-a-real-link')
  await expect(page.getByRole('button', { name: 'Send request' })).toHaveCount(0)
  expect(requests).toEqual([])
})

for (const width of [375, 1440]) {
  test(`the public form fits ${width}px without sideways scrolling`, async ({ page }) => {
    await mockForm(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/inquiry-forms/${token}`)
    await expect(page.getByRole('button', { name: 'Send request' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
}
