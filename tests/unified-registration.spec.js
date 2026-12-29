import { expect, test } from '@playwright/test'
import { authUrl, makeSession, mockOnboardingStatus, mockSignedIn, user } from './helpers/auth'

const application = {
  id: '507f1f77bcf86cd799439011', status: 'pending', revision: 0,
  companyName: 'Studio Goods', email: 'alex@example.com',
}

test('cross-device email confirmation resumes the saved application and shows status without another form', async ({ page }) => {
  const writes = []
  await mockOnboardingStatus(page, application)
  await page.route(`${authUrl}/auth/v1/verify`, route => {
    expect(route.request().postDataJSON()).toMatchObject({ token_hash: 'test-confirmation-hash', type: 'email' })
    return route.fulfill({ json: makeSession() })
  })
  await page.route('**/api/v1/registration/resume', route => {
    writes.push({ body: route.request().postDataJSON(), authorization: route.request().headers().authorization })
    return route.fulfill({ json: { data: { termsVersion: 'v2', application, phase: 'pending', recovery: null } } })
  })
  await page.goto('/auth/callback?token_hash=test-confirmation-hash&type=email')
  await expect(page).toHaveURL('/register')
  await expect(page.getByRole('heading', { name: 'Application received', exact: true })).toBeVisible()
  await expect(page.getByLabel('Company name')).toHaveCount(0)
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  expect(writes).toEqual([{ body: {}, authorization: 'Bearer registration-access-token' }])
})

test('a verified application still being reconciled keeps its status and throttles resume', async ({ page }) => {
  await mockSignedIn(page)
  let resumes = 0
  await page.route('**/api/v1/registration/resume', route => {
    resumes++
    return route.fulfill({ json: { data: { application: null, termsVersion: 'v2', phase: 'awaiting_email_verification', recovery: null } } })
  })
  await page.goto('/register')
  await expect(page.getByRole('heading', { name: 'We’re checking your application', exact: true })).toBeVisible()
  await expect(page.getByLabel('Company name')).toHaveCount(0)
  await page.getByRole('button', { name: 'Refresh application status', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Please wait a minute')
  expect(resumes).toBe(1)
})

test('registration recovery stays on status when the backend requires support', async ({ page }) => {
  await mockSignedIn(page)
  await page.route('**/api/v1/registration/resume', route => route.fulfill({ json: { data: {
    application: null, termsVersion: 'v2', phase: 'awaiting_email_verification', recovery: 'retry_or_contact_support',
  } } }))
  await page.goto('/register')
  await expect(page.getByLabel('Company name')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Please refresh later or contact support')
})

test('resending signup confirmation observes cooldown and uses the original normalized email', async ({ page }) => {
  await page.clock.install()
  let resend
  await page.route(`${authUrl}/auth/v1/signup*`, route => route.fulfill({ json: { ...user, email_confirmed_at: null, identities: [{ provider: 'email' }] } }))
  await page.route(`${authUrl}/auth/v1/resend*`, route => {
    resend = route.request().postDataJSON()
    return route.fulfill({ json: {} })
  })
  await page.goto('/register')
  await page.getByLabel('First name').fill('Alex')
  await page.getByLabel('Email address').fill('Alex@Example.com')
  await page.getByLabel('Phone', { exact: true }).fill('4155550123')
  await page.getByLabel('Company name').fill('Studio Goods')
  await page.getByLabel('Password', { exact: true }).fill('StrongPassword1')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create account and apply', exact: true }).click()
  await expect(page.getByRole('button', { name: /Resend the email in/ })).toBeDisabled()
  await page.clock.fastForward(61000)
  await page.getByRole('button', { name: 'Resend confirmation email', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('If a confirmation can be sent')
  expect(resend).toMatchObject({ email: 'alex@example.com', type: 'signup' })
  await expect(page.getByRole('button', { name: /Resend the email in/ })).toBeDisabled()
})

test('when invitation setup is unavailable, team signup still creates only a sign-in, without an owner application', async ({ page }) => {
  let signup
  await page.route(`${authUrl}/auth/v1/signup*`, route => {
    signup = route.request().postDataJSON()
    return route.fulfill({ json: { ...user, email_confirmed_at: null, identities: [{ provider: 'email' }] } })
  })
  await page.route('**/invitations/*/account', route => route.fulfill({
    status: 503,
    json: { error: { code: 'INVITATION_AUTH_UNAVAILABLE', message: 'Invitation account setup is temporarily unavailable' } },
  }))
  await page.goto('/team/accept#organizationId=507f1f77bcf86cd799439011&invitationId=507f1f77bcf86cd799439041&token=test-invitation')
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable')
  await page.getByRole('button', { name: 'Sign in instead', exact: true }).click()
  await page.getByRole('link', { name: 'Create an account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Join your team.', exact: true })).toBeVisible()
  await expect(page.getByLabel('Company name')).toHaveCount(0)
  await page.getByLabel('Email address').fill('alex@example.com')
  await page.getByLabel('Password', { exact: true }).fill('StrongPassword1')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('return to your invitation')
  expect(signup.data?.bookmysku_application).toBeUndefined()
})

test('a refresh keeps Check your email and the typed details; a different email reopens the filled form', async ({ page }) => {
  await page.route(`${authUrl}/auth/v1/signup*`, route => route.fulfill({ json: { ...user, email_confirmed_at: null, identities: [{ provider: 'email' }] } }))
  await page.goto('/register')
  await expect(page.getByLabel('First name')).toBeFocused()
  await page.getByLabel('First name').fill('Alex')
  await page.getByLabel('Email address').fill('alex@example.com')
  await page.getByLabel('Phone', { exact: true }).fill('4155550123')
  await page.getByLabel('Company name').fill('Studio Goods')
  await page.getByLabel('Password', { exact: true }).fill('StrongPassword1')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create account and apply', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('alex@example.com')
  await expect(page.getByLabel('Company name')).toHaveCount(0)
  // The password and the terms tick are never kept.
  expect(await page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)))).not.toContain('StrongPassword1')
  await page.getByRole('button', { name: 'Use a different email', exact: true }).click()
  await expect(page.getByLabel('First name')).toHaveValue('Alex')
  await expect(page.getByLabel('Company name')).toHaveValue('Studio Goods')
  await expect(page.getByLabel('Phone', { exact: true })).toHaveValue('415-555-0123')
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
})

test('leaving the first field empty shows no error, so links under it stay where they are', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByLabel('Email address')).toBeFocused()
  await page.getByLabel('Password', { exact: true }).focus()
  await expect(page.getByText('Enter your email address.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('Enter your email address.')).toBeVisible()
})

test('a pending application hides the workspace button and moves on to setup when approved, without a click', async ({ page }) => {
  await page.clock.install()
  let current = application
  await mockSignedIn(page)
  await page.route('**/api/v1/onboarding/journey', route => route.fulfill({ json: { data: {
    actorId: '507f1f77bcf86cd799439099', application: current,
    nextAction: current.status === 'approved' ? 'complete_company' : 'await_review',
    invitations: { items: [] }, workspaces: { items: [], next: null },
  } } }))
  await page.route('**/api/v1/registration/resume', route => route.fulfill({ json: { data: { application: current, termsVersion: 'v2', phase: current.status, recovery: null } } }))
  await page.goto('/register')
  await expect(page.getByRole('heading', { name: 'Application received', exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('this page moves on to setup by itself')
  await expect(page.getByRole('link', { name: 'Open an existing workspace' })).toHaveCount(0)
  current = { ...application, status: 'approved', revision: 1 }
  await expect(async () => {
    await page.clock.runFor(70000)
    await expect(page).toHaveURL('/setup', { timeout: 1000 })
  }).toPass({ timeout: 30000 })
})

test('an application with an existing workspace keeps the workspace button', async ({ page }) => {
  await mockSignedIn(page)
  await page.route('**/api/v1/onboarding/journey', route => route.fulfill({ json: { data: {
    actorId: '507f1f77bcf86cd799439099', application, nextAction: 'await_review',
    invitations: { items: [] }, workspaces: { items: [{ id: '507f1f77bcf86cd799439011', name: 'Studio Goods', status: 'active' }], next: null },
  } } }))
  await page.route('**/api/v1/registration/resume', route => route.fulfill({ json: { data: { application, termsVersion: 'v2', phase: 'pending', recovery: null } } }))
  await page.goto('/register')
  await expect(page.getByRole('link', { name: 'Open an existing workspace' })).toBeVisible()
})

test('the terms link opens the Terms and Conditions page in a new tab and keeps the form', async ({ page, context }) => {
  await page.goto('/register')
  await page.getByLabel('First name').fill('Alex')
  const link = page.getByRole('link', { name: 'Terms and Conditions', exact: true })
  await expect(link).toHaveAttribute('target', '_blank')
  const opened = context.waitForEvent('page')
  await link.click()
  const terms = await opened
  await expect(terms).toHaveURL('/terms')
  await expect(terms.getByRole('heading', { level: 1, name: 'Terms and Conditions', exact: true })).toBeVisible()
  await expect(terms.getByText('Version v2')).toBeVisible()
  await expect(terms).toHaveTitle('Terms and Conditions | BookMySku')
  // The sign-up tab is untouched: same address, typed details kept, box not ticked by the link.
  await expect(page).toHaveURL('/register')
  await expect(page.getByLabel('First name')).toHaveValue('Alex')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
})
