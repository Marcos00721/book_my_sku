import { expect, test } from '@playwright/test'
import { authUrl, makeSession, mockSignedIn, user } from './helpers/auth'

// The link in a team invitation email (backend docs: team-api.md, "Frontend integration").
const otherOrg = '507f1f77bcf86cd799439011'
const invitedOrg = '507f1f77bcf86cd799439012'
const invitationId = '507f1f77bcf86cd799439041'
const token = 'invitation-secret-stays-in-memory'
const link = `/team/accept#organizationId=${invitedOrg}&invitationId=${invitationId}&token=${token}`
const password = 'StrongPassword1'
const setPassword = {
  flow: 'set_password',
  email: user.email,
  authUserId: user.id,
  authType: 'invite',
  authTokenHash: 'a'.repeat(56),
}

// The workspace the person lands in after joining. Returns the API calls made.
async function mockWorkspace(page) {
  const calls = []
  await page.route('**/api/v1/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    calls.push({ path, body: request.postData() })
    if (path === '/admin/me')
      return route.fulfill({
        status: 403,
        json: { error: { code: 'PLATFORM_ACCESS_REQUIRED', message: 'Platform administrator access is required.' } },
      })
    return route.fulfill({
      json: {
        data:
          path === '/organizations'
            ? {
                items: [
                  { id: otherOrg, name: 'Other Studio', status: 'active' },
                  { id: invitedOrg, name: 'Invited Studio', status: 'active' },
                ],
                next: null,
              }
            : path.endsWith('/permissions')
              ? { owner: false, organizationId: path.split('/')[2], role: { name: 'Sales' }, grants: [] }
              : path.endsWith('/access')
                ? { state: 'normal', writesAllowed: true, nextAction: 'none' }
                : { items: [], next: null },
      },
    })
  })
  return calls
}

// The sign-in provider. Returns the steps in the order they happened.
async function mockProvider(page, { verify } = {}) {
  const steps = []
  await page.route(`${authUrl}/auth/v1/verify`, (route) => {
    steps.push({ step: 'verify', body: route.request().postDataJSON() })
    const reply = verify?.(steps.filter((entry) => entry.step === 'verify').length)
    return route.fulfill(reply || { json: makeSession('setup-access-token') })
  })
  await page.route(`${authUrl}/auth/v1/user`, (route) => {
    if (route.request().method() === 'PUT')
      steps.push({
        step: 'password',
        body: route.request().postDataJSON(),
        authorization: route.request().headers().authorization,
      })
    return route.fulfill({ json: user })
  })
  await page.route(`${authUrl}/auth/v1/token?grant_type=password`, (route) => {
    steps.push({ step: 'sign-in', body: route.request().postDataJSON() })
    return route.fulfill({ json: makeSession('password-access-token') })
  })
  return steps
}

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
})

test('a new team member sets a password once and lands in the invited workspace', async ({ page }) => {
  const calls = await mockWorkspace(page)
  const steps = await mockProvider(page)
  let prepared
  let accepted
  await page.route(`**/invitations/${invitationId}/account`, (route) => {
    prepared = { body: route.request().postDataJSON(), authorization: route.request().headers().authorization }
    return route.fulfill({ json: { data: setPassword } })
  })
  await page.route(`**/invitations/${invitationId}/accept`, (route) => {
    accepted = {
      body: route.request().postDataJSON(),
      authorization: route.request().headers().authorization,
      key: route.request().headers()['idempotency-key'],
    }
    return route.fulfill({ json: { data: { state: 'accepted' } } })
  })

  await page.goto(link)
  await expect(page).toHaveURL('/team/accept')
  await expect(page.getByRole('heading', { name: 'Set your password', exact: true })).toBeVisible()
  await expect(page.getByText(`Choose a password for ${user.email}`)).toBeVisible()
  // No login screen and no email to type: the invitation link already proved the email.
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Email address' })).toHaveCount(0)
  expect(prepared).toEqual({ body: { token }, authorization: undefined })

  await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Set password and join', exact: true }).click()

  await expect(page).toHaveURL(/\/app(\/|$)/)
  expect(steps.map((entry) => entry.step)).toEqual(['verify', 'password', 'sign-in'])
  expect(steps[0].body).toMatchObject({ token_hash: setPassword.authTokenHash, type: 'invite' })
  expect(steps[1]).toMatchObject({ body: { password }, authorization: 'Bearer setup-access-token' })
  expect(steps[2].body).toMatchObject({ email: user.email, password })
  // Joining uses the fresh password sign-in, not the one-use setup session.
  expect(accepted.body).toEqual({ token })
  expect(accepted.authorization).toBe('Bearer password-access-token')
  expect(accepted.key).toMatch(/^[0-9a-f-]{36}$/)
  // The invited workspace opens, not just the first one on the list.
  await expect.poll(() => calls.some((call) => call.path === `/organizations/${invitedOrg}/permissions`)).toBe(true)
  expect(calls.some((call) => call.path === `/organizations/${otherOrg}/permissions`)).toBe(false)
  // The password goes to the sign-in provider only, and the link's secret is not kept.
  expect(calls.some((call) => call.body?.includes(password))).toBe(false)
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
  expect(stored).not.toContain(token)
  expect(stored).not.toContain(password)
})

test('a used or expired proof is replaced from the same invitation link', async ({ page }) => {
  await mockWorkspace(page)
  const steps = await mockProvider(page, {
    verify: (count) =>
      count === 1
        ? { status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' } }
        : null,
  })
  let preparations = 0
  await page.route(`**/invitations/${invitationId}/account`, (route) => {
    preparations++
    return route.fulfill({
      json: { data: { ...setPassword, authType: preparations === 1 ? 'invite' : 'email', authTokenHash: String(preparations).repeat(56) } },
    })
  })
  await page.route(`**/invitations/${invitationId}/accept`, (route) =>
    route.fulfill({ json: { data: { state: 'accepted' } } }),
  )
  await page.goto(link)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Set password and join', exact: true }).click()
  await expect(page).toHaveURL(/\/app(\/|$)/)
  expect(preparations).toBe(2)
  expect(steps.map((entry) => entry.step)).toEqual(['verify', 'verify', 'password', 'sign-in'])
  expect(steps[1].body).toMatchObject({ token_hash: '2'.repeat(56), type: 'email' })
})

test('when joining fails after the password is saved, only joining is retried', async ({ page }) => {
  await mockWorkspace(page)
  const steps = await mockProvider(page)
  await page.route(`**/invitations/${invitationId}/account`, (route) =>
    route.fulfill({ json: { data: setPassword } }),
  )
  const keys = []
  await page.route(`**/invitations/${invitationId}/accept`, (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    return keys.length === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: 'INVITATION_AUTH_UNAVAILABLE', message: 'Invitation account setup is temporarily unavailable' } },
        })
      : route.fulfill({ json: { data: { state: 'accepted' } } })
  })
  await page.goto(link)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Set password and join', exact: true }).click()
  await expect(page.getByText('temporarily unavailable')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Accept invitation', exact: true }).click()
  await expect(page).toHaveURL(/\/app(\/|$)/)
  expect(steps.filter((entry) => entry.step === 'password')).toHaveLength(1)
  // The retry is the same request, so it cannot use a second seat.
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
})

test('a refused password keeps the form and does not use the proof again', async ({ page }) => {
  await mockWorkspace(page)
  const steps = await mockProvider(page)
  let saves = 0
  await page.route(`${authUrl}/auth/v1/user`, (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: user })
    saves++
    return saves === 1
      ? route.fulfill({ status: 422, json: { code: 422, error_code: 'weak_password', msg: 'Password is known to be weak and easy to guess.' } })
      : route.fulfill({ json: user })
  })
  await page.route(`**/invitations/${invitationId}/account`, (route) =>
    route.fulfill({ json: { data: setPassword } }),
  )
  await page.route(`**/invitations/${invitationId}/accept`, (route) =>
    route.fulfill({ json: { data: { state: 'accepted' } } }),
  )
  await page.goto(link)
  await page.getByLabel('Password', { exact: true }).fill('password123')
  await page.getByRole('button', { name: 'Set password and join', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('weak and easy to guess')
  expect(steps.some((entry) => entry.step === 'sign-in')).toBe(false)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Set password and join', exact: true }).click()
  await expect(page).toHaveURL(/\/app(\/|$)/)
  expect(steps.filter((entry) => entry.step === 'verify')).toHaveLength(1)
})

test('an ended invitation says so and does not ask for a sign-in or a password', async ({ page }) => {
  await page.route(`**/invitations/${invitationId}/account`, (route) =>
    route.fulfill({ status: 409, json: { error: { code: 'INVITATION_INVALID', message: 'Invitation is invalid' } } }),
  )
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'This invitation has ended', exact: true })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Back to sign in', exact: true })).toBeVisible()
})

test('someone signed in with a different email is told which email was invited', async ({ page }) => {
  await mockSignedIn(page)
  await mockWorkspace(page)
  await page.route(`**/invitations/${invitationId}/account`, (route) =>
    route.fulfill({ json: { data: { flow: 'sign_in', email: 'invited@example.com' } } }),
  )
  await page.goto(link)
  await expect(page.getByText('This invitation was sent to invited@example.com')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign in as invited@example.com', exact: true })).toBeVisible()
})
