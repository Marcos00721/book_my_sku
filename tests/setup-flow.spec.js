import { expect, test } from '@playwright/test'
import { makeSession, mockSignedIn } from './helpers/auth'
import { mockGeography } from './helpers/geography'

const applicationId = '507f1f77bcf86cd799439031'
const root = `/applications/${applicationId}/billing`
const completeSetup = {
  revision: 4,
  industry: 'Distributor',
  asiNumber: '',
  address: {
    line1: '1 Main Street',
    line2: '',
    city: 'Jaipur',
    country: 'IN',
    stateCode: 'IN-RJ',
    region: 'Rajasthan',
    postalCode: '302001',
  },
  complete: true,
  locked: false,
}
const offer = {
  state: 'awaiting_start',
  checkoutAllowed: false,
  offer: {
    revision: 3,
    currency: 'usd',
    interval: 'month',
    phases: [{ kind: 'standard', months: null, unitAmountMinor: 4900 }],
  },
  consent: {
    termsVersion: 'recurring-v2',
    termsUrl: 'https://example.com/terms',
  },
}
function journey(overrides = {}) {
  return {
    version: 1,
    actorId: '507f1f77bcf86cd799439099',
    observedAt: new Date().toISOString(),
    application: {
      id: applicationId,
      status: 'approved',
      mode: 'shared',
      companyName: 'Acme Promotions',
    },
    verification: { verified: true },
    registration: { phase: 'approved', recovery: null },
    setup: structuredClone(completeSetup),
    provisioning: null,
    billing: {
      flowVersion: 2,
      status: 'card_ready',
      quantity: 1,
      synchronization: 'current',
      startRequired: true,
      billingEligible: false,
    },
    offer: structuredClone(offer),
    platform: { ready: true, reason: null },
    workspaces: { items: [], next: null },
    invitations: { items: [], more: false },
    assisted: null,
    retryAfter: null,
    nextAction: 'prepare_workspace',
    ...overrides,
  }
}
async function mockFlow(page, initial, handle = async () => false, session) {
  await mockSignedIn(page, session)
  await mockGeography(page)
  const state = { current: initial, calls: [], fail: false }
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    if (path.startsWith('/reference/')) return route.fallback()
    state.calls.push({
      path,
      method: request.method(),
      body: request.postDataJSON(),
    })
    const reply = (data) => route.fulfill({ json: { data } })
    if (path === '/onboarding/journey') {
      if (state.denied)
        return route.fulfill({
          status: 403,
          json: {
            error: {
              code: 'ACCOUNT_DISABLED',
              message: 'Account access is disabled.',
            },
          },
        })
      if (state.fail)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Status temporarily unavailable.',
            },
          },
        })
      return reply(state.current)
    }
    if (await handle({ path, request, route, reply, state })) return
    if (path === `${root}/refresh`) return reply(state.current.billing)
    if (path === '/onboarding/setup' && request.method() === 'GET')
      return reply(state.current.setup)
    return route.fulfill({
      status: 500,
      json: {
        error: {
          code: 'UNEXPECTED_REQUEST',
          message: 'Unexpected API call in setup regression.',
        },
      },
    })
  })
  return state
}

test('finishing company details with an unavailable platform keeps payment incomplete', async ({ page }) => {
  const state = await mockFlow(page, journey({
    nextAction: 'complete_company',
    setup: { ...completeSetup, complete: false },
    platform: { ready: false, reason: null },
    billing: { flowVersion: 4, status: 'not_started', billingEligible: false },
  }), async ({ path, reply, state }) => {
    if (path !== '/onboarding/setup/finish') return false
    state.current.setup = { ...state.current.setup, complete: true, revision: 5 }
    state.current.platform = { ready: false, reason: 'MASTER_DATA_TEMPLATE_UNAVAILABLE' }
    state.current.nextAction = 'contact_support'
    await reply({ setup: state.current.setup, journey: state.current })
    return true
  })
  await page.goto('/setup')
  await expect(page.getByLabel('Industry', { exact: true })).toHaveValue('Distributor')
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  await expect(page.getByText(/Workspace setup is temporarily unavailable/)).toBeVisible()
  const steps = page.getByRole('navigation', { name: 'Setup progress' })
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Payment/)
  await expect(steps.locator('li').filter({ hasText: 'Payment' })).not.toHaveClass(/is-done/)
  await expect(steps.locator('li').filter({ hasText: 'Workspace' })).not.toHaveClass(/is-active|is-done/)
  await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toHaveCount(0)
  await expect(page.getByText(/Your confirmed payment remains in place/)).toHaveCount(0)
  await expect(page).toHaveURL('/setup')
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path))
    .toEqual(['/onboarding/setup/finish'])
  // Finish brought the next step with it: no second journey read.
  expect(state.calls.filter(call => call.path === '/onboarding/journey')).toHaveLength(1)
})

for (const [nextAction, status] of [
  ['await_offer', 'not_started'],
  ['prepare_workspace', 'card_ready'],
  ['wait_provisioning', 'preparing'],
  ['contact_support', 'past_due'],
]) {
  test(`${nextAction} with ${status} never confirms payment from a return URL`, async ({ page }) => {
    const state = await mockFlow(page, journey({
      nextAction,
      setup: { ...completeSetup, locked: true },
      billing: { flowVersion: 4, status, billingEligible: false },
      offer: { state: 'awaiting_offer', checkoutAllowed: false },
    }))
    await page.goto('/setup?payment=success')
    const steps = page.getByRole('navigation', { name: 'Setup progress' })
    await expect(steps.locator('[aria-current="step"]')).toHaveText(/Payment/)
    await expect(steps.locator('li').filter({ hasText: 'Payment' })).not.toHaveClass(/is-done/)
    await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toHaveCount(0)
    expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${root}/refresh`])
  })
}

// After a subscription payment the page only follows the server: no Refresh,
// Recover or Continue button, and the workspace opens by itself.
const afterPaymentButtons = /Check current status|Refresh billing status|Resume|Recover|Continue to workspace|Continue payment/
test('after payment the page has no button: it confirms the payment, waits and opens the workspace by itself', async ({ page }) => {
  await page.clock.install()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const state = await mockFlow(page, journey({
    nextAction: 'wait_billing',
    setup: { ...completeSetup, locked: true },
    billing: { flowVersion: 4, status: 'checkout_pending', synchronization: 'pending', billingEligible: false },
    offer: { state: 'billing_started' },
  }), async ({ path, reply }) => {
    if (path !== '/organizations') return false
    await reply({ items: [], next: null })
    return true
  })
  await page.goto('/setup')
  const steps = page.getByRole('navigation', { name: 'Setup progress' })
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Payment/)
  // Not confirmed yet: one quiet panel that says what is happening.
  await expect(page.getByRole('heading', { name: 'Checking your payment', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: /confirmed/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: afterPaymentButtons })).toHaveCount(0)
  // The server confirms the payment and starts opening the workspace.
  state.current.billing = {
    flowVersion: 4, status: 'active', synchronization: 'current', billingEligible: true,
    activationEligible: true, activationRecovery: { state: 'retry_pending' },
  }
  await page.clock.fastForward(4500)
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toBeVisible()
  await expect(page.locator('.setup-celebration-ring')).toHaveCount(2)
  // The checklist shows the real state: paid, workspace still being set up.
  const next = page.getByRole('list', { name: 'What happens next' })
  await expect(next.getByRole('listitem')).toHaveText([
    'Payment received (done)',
    'Setting up your workspace (in progress)',
    'Opening your workspace (next)',
  ])
  await expect(steps.locator('[aria-current="step"]')).toHaveText(/Workspace/)
  await expect(steps.locator('li').filter({ hasText: 'Payment' })).toHaveClass(/is-done/)
  // It stays there while the server works: no timer moves on, no button shows.
  await page.clock.fastForward(2900)
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: afterPaymentButtons })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Pay and subscribe|Start trial/ })).toHaveCount(0)
  await expect(page).toHaveURL('/setup')
  // The workspace is open: the journey no longer carries billing or setup.
  state.current = journey({ nextAction: 'open_workspace', setup: null, billing: null, offer: null })
  await page.clock.fastForward(20000)
  await expect(page).toHaveURL('/app')
  // Only reads: no refresh, recovery, Checkout or activation was sent, and the
  // payment this page already saw confirmed was not read again.
  expect(state.calls.every(call => call.method === 'GET')).toBe(true)
  expect(state.calls.some(call => call.path === root)).toBe(false)
})

test('a platform check that is still running waits by itself and then shows the offer', async ({ page }) => {
  await page.clock.install()
  const state = await mockFlow(page, journey({
    nextAction: 'wait_platform',
    setup: { ...completeSetup, locked: false },
    billing: { flowVersion: 4, status: 'not_started', synchronization: 'current', billingEligible: false, quantity: 1 },
    offer: { ...offer, state: 'available', checkoutAllowed: false, checkoutMode: 'subscription', flowVersion: 4 },
    platform: { ready: false, reason: 'SCHEMA_READINESS_UNKNOWN', retryable: true },
    retryAfter: new Date(Date.now() + 4000).toISOString(),
  }))
  await page.goto('/setup')
  await expect(page.getByRole('heading', { name: 'Checking that everything is ready', exact: true })).toBeVisible()
  // Not a support case, no payment offered, and nothing to press.
  await expect(page.getByText(/support/i)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Pay and subscribe|Check current status|Prepare workspace/ })).toHaveCount(0)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  state.current = {
    ...state.current,
    nextAction: 'review_offer',
    platform: { ready: true, reason: null },
    retryAfter: null,
    offer: { ...state.current.offer, checkoutAllowed: true },
  }
  await page.clock.fastForward(5500)
  await expect(page.getByRole('heading', { name: 'Your workspace plan', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Checking that everything is ready', exact: true })).toHaveCount(0)
  expect(state.calls.every(call => call.method === 'GET')).toBe(true)
})

test('a sign-in that lands on a platform check goes to setup, not to a dead-end screen', async ({ page }) => {
  await mockFlow(page, journey({
    nextAction: 'wait_platform',
    billing: { flowVersion: 4, status: 'not_started', billingEligible: false },
    offer: { state: 'available', checkoutAllowed: false, checkoutMode: 'subscription' },
    platform: { ready: false, reason: 'PLATFORM_READINESS_UNKNOWN', retryable: true },
  }), async ({ path, route }) => {
    if (path !== '/admin/me') return false
    await route.fulfill({ status: 403, json: { error: { code: 'PLATFORM_ACCESS_REQUIRED', message: 'Platform administrator access is required.' } } })
    return true
  })
  await page.goto('/continue')
  await expect(page).toHaveURL('/setup')
  await expect(page.getByRole('heading', { name: 'Checking that everything is ready', exact: true })).toBeVisible()
})

test('an already active workspace verifies billing and celebrates before opening the app', async ({ page }) => {
  await page.clock.install()
  const state = await mockFlow(page, journey({
    nextAction: 'open_workspace', setup: null, billing: null, offer: null,
    workspaces: { items: [{ id: '507f1f77bcf86cd799439011', status: 'active', owner: true }], next: null },
  }), async ({ path, reply }) => {
    if (path === root) {
      await reply({ status: 'active', billingEligible: true })
      return true
    }
    if (path === '/organizations') {
      await reply({ items: [], next: null })
      return true
    }
    return false
  })
  await page.goto('/setup?payment=success')
  await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toBeVisible()
  await page.clock.pauseAt(new Date(Date.now() + 100))
  await expect(page).toHaveURL('/setup?payment=success')
  await expect(page.getByRole('list', { name: 'What happens next' }).getByRole('listitem')).toHaveText([
    'Payment received (done)',
    'Workspace ready (done)',
    'Opening your workspace (in progress)',
  ])
  expect(state.calls.filter(call => call.path === root)).toHaveLength(1)
  await page.clock.fastForward(2900)
  await expect(page).toHaveURL('/app')
  expect(state.calls.every(call => call.method === 'GET')).toBe(true)
})

for (const unavailable of [false, true]) {
  test(`an active workspace never celebrates ${unavailable ? 'unavailable' : 'unverified'} billing from a return flag`, async ({ page }) => {
    const state = await mockFlow(page, journey({
      nextAction: 'open_workspace', setup: null, billing: null, offer: null,
    }), async ({ path, reply, route }) => {
      if (path === root) {
        if (unavailable) await route.fulfill({ status: 503, json: { error: { code: 'SERVICE_UNAVAILABLE' } } })
        else await reply({ status: 'active', billingEligible: false })
        return true
      }
      if (path === '/organizations') {
        await reply({ items: [], next: null })
        return true
      }
      return false
    })
    await page.goto('/setup?payment=success')
    await expect(page).toHaveURL('/app')
    await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toHaveCount(0)
    expect(state.calls.filter(call => call.path === root)).toHaveLength(1)
    expect(state.calls.every(call => call.method === 'GET')).toBe(true)
  })
}

test('reduced motion advances verified payment without confetti animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFlow(page, journey({
    nextAction: 'wait_provisioning',
    setup: { ...completeSetup, locked: true },
    billing: { flowVersion: 4, status: 'active', billingEligible: true },
    provisioning: { status: 'pending', provisioning: { state: 'in_progress' } },
    offer: { state: 'billing_started' },
  }))
  await page.goto('/setup?payment=success')
  await expect(page.getByRole('navigation', { name: 'Setup progress' }).locator('[aria-current="step"]'))
    .toHaveText(/Workspace/)
  await expect(page.locator('.setup-celebration-ring')).toHaveCount(0)
})

test('setup loads its current revision once and preserves entered company details when status refresh fails', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
  )
  await page.goto('/setup')
  const industry = page.getByLabel('Industry', { exact: true })
  // The fields open at once; the saved copy loads behind them.
  await expect(industry).toBeEnabled()
  await expect
    .poll(() => state.calls.map((call) => call.path))
    .toEqual(['/onboarding/journey', '/onboarding/setup'])
  await expect(
    page.getByRole('button', { name: 'Save and continue', exact: true }),
  ).toBeEnabled()
  await industry.fill('My unsaved classification')
  state.fail = true
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect(page.getByRole('alert')).toContainText(
    'Status temporarily unavailable',
  )
  await expect(industry).toHaveValue('My unsaved classification')
  // A failed status read is tried once more before the error shows.
  expect(
    state.calls
      .filter((call) => call.method === 'GET')
      .map((call) => call.path),
  ).toEqual([
    '/onboarding/journey',
    '/onboarding/setup',
    '/onboarding/journey',
    '/onboarding/journey',
  ])
})

test('workspace preparation and subscription start follow nextAction with separate explicit consent', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey(),
    async ({ path, request, reply, state }) => {
      if (path === '/onboarding/setup/prepare') {
        expect(request.postDataJSON()).toEqual({})
        state.current = journey({
          nextAction: 'review_and_start',
          provisioning: { status: 'prepared' },
          setup: { ...completeSetup, locked: true },
        })
        await reply({ status: 'prepared' })
        return true
      }
      if (path === `${root}/start`) {
        expect(request.postDataJSON()).toEqual({
          expectedOfferRevision: 3,
          recurringConsent: true,
          termsVersion: 'recurring-v2',
        })
        state.current = journey({
          nextAction: 'wait_billing',
          setup: { ...completeSetup, locked: true },
          provisioning: { status: 'prepared' },
          offer: { state: 'billing_started' },
        })
        await reply({ status: 'processing' })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  await expect(
    page.getByRole('button', { name: 'Prepare workspace', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toHaveCount(0)
  expect(state.calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
  await page
    .getByRole('button', { name: 'Prepare workspace', exact: true })
    .click()
  const start = page.getByRole('button', {
    name: 'Start subscription',
    exact: true,
  })
  await expect(start).toBeDisabled()
  await page
    .getByRole('checkbox', {
      name: /I explicitly agree to start recurring billing/,
    })
    .check()
  await start.click()
  await expect(
    page.getByRole('heading', {
      name: 'Your billing confirmation is processing',
      exact: true,
    }),
  ).toBeVisible()
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual(['/onboarding/setup/prepare', `${root}/start`])
  expect(
    state.calls.filter((call) => call.path === '/onboarding/journey'),
  ).toHaveLength(3)
  await expect(
    page.getByRole('button', { name: 'Activate workspace', exact: true }),
  ).toHaveCount(0)
})

test('waiting states poll reads with backoff and do not reconcile or activate another worker operation', async ({
  page,
}) => {
  await page.clock.install()
  const state = await mockFlow(page, journey({ nextAction: 'wait_billing' }))
  await page.goto('/setup?payment=success')
  await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Refresh billing status', exact: true }),
  ).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Prepare workspace', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toHaveCount(0)
  // The first check comes after a few seconds, the next one twice as late.
  await page.clock.fastForward(4500)
  await expect.poll(() => state.calls.length).toBe(2)
  await page.clock.fastForward(2500)
  expect(state.calls).toHaveLength(2)
  await page.clock.fastForward(5000)
  await expect.poll(() => state.calls.length).toBe(3)
  expect(
    state.calls.every(
      (call) => call.path === '/onboarding/journey' && call.method === 'GET',
    ),
  ).toBe(true)
})

test('Finish uses the loaded setup revision, adopts the coordinator journey and never starts billing', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
    async ({ path, request, reply, state }) => {
      if (path === '/onboarding/setup/finish') {
        const { expectedRevision, ...fields } = request.postDataJSON()
        expect(expectedRevision).toBe(4)
        expect(fields).toEqual({
          industry: 'Education',
          address: {
            line1: '1 Main Street',
            line2: '',
            city: 'Jaipur',
            postalCode: '302001',
            country: 'IN',
            stateCode: 'IN-RJ',
          },
        })
        state.current = {
          ...state.current,
          nextAction: 'review_and_start',
          setup: {
            ...state.current.setup,
            industry: fields.industry,
            complete: true,
            revision: 5,
          },
        }
        await reply({ setup: state.current.setup, journey: state.current })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  await page.getByLabel('Industry', { exact: true }).fill('Education')
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toBeDisabled()
  // One request saves and completes, and brings the next step back with it.
  expect(
    state.calls
      .filter((call) => call.method !== 'GET')
      .map((call) => call.path),
  ).toEqual(['/onboarding/setup/finish'])
  expect(
    state.calls.filter((call) => call.path === '/onboarding/journey'),
  ).toHaveLength(1)
  expect(
    state.calls.filter(
      (call) => call.path === '/onboarding/setup' && call.method === 'GET',
    ),
  ).toHaveLength(1)
  expect(
    state.calls.some((call) =>
      /checkout|billing\/start|setup\/prepare|onboarding\/activate/.test(
        call.path,
      ),
    ),
  ).toBe(false)
  await expect(
    page.getByRole('button', { name: 'Save and continue', exact: true }),
  ).toHaveCount(0)
})

test('a newer journey does not silently rebase a local company draft; conflicts require review', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
    async ({ path, request, route, reply, state }) => {
      if (path === '/onboarding/setup' && request.method() === 'GET') {
        await reply(state.current.setup)
        return true
      }
      if (path === '/onboarding/setup/finish') {
        const { expectedRevision, ...fields } = request.postDataJSON()
        if (expectedRevision !== state.current.setup.revision)
          await route.fulfill({
            status: 409,
            json: {
              error: {
                code: 'SETUP_CHANGED',
                message: 'Review the newer company details.',
              },
            },
          })
        else {
          state.current.setup = {
            ...state.current.setup,
            ...fields,
            revision: expectedRevision + 1,
            complete: true,
          }
          await reply({ setup: state.current.setup, journey: state.current })
        }
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  const industry = page.getByLabel('Industry', { exact: true })
  await industry.fill('My local company draft')
  state.current.setup = {
    ...state.current.setup,
    revision: 5,
    industry: 'Another tab value',
  }
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect(industry).toHaveValue('My local company draft')
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click()
  const review = page.getByRole('region', {
    name: 'Review conflicting changes',
  })
  await expect(review).toContainText('Another tab value')
  expect(
    state.calls.find((call) => call.method === 'POST').body.expectedRevision,
  ).toBe(4)
  await review
    .getByRole('button', { name: 'Use current revision and keep my edits' })
    .click()
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click()
  await expect
    .poll(() => state.current.setup.industry)
    .toBe('My local company draft')
  expect(
    state.calls.filter((call) => call.method === 'POST').at(-1).body
      .expectedRevision,
  ).toBe(5)
  expect(
    state.calls.filter((call) => call.method !== 'GET').map((call) => call.path),
  ).toEqual(['/onboarding/setup/finish', '/onboarding/setup/finish'])
})

test('an existing member goes to the workspace without owner onboarding or billing reads', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'open_workspace',
      setup: null,
      application: null,
      billing: null,
      offer: null,
    }),
    async ({ path, reply }) => {
      if (path === '/organizations') {
        await reply({ items: [], next: null })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  await expect(page).toHaveURL('/app')
  expect(
    state.calls.some((call) =>
      /onboarding\/me|onboarding\/setup|\/billing|assisted/.test(call.path),
    ),
  ).toBe(false)
})

test('an authorization failure clears the old company snapshot and payment controls', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
  )
  await page.goto('/setup')
  await expect(page.getByLabel('Industry', { exact: true })).toBeEnabled()
  state.denied = true
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect(page.getByRole('alert')).toContainText('ACCOUNT_DISABLED')
  await expect(page.getByLabel('Industry', { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toHaveCount(0)
  expect(state.calls.every((call) => call.method === 'GET')).toBe(true)
})

test('activation requires an explicit eligible nextAction and refreshes the existing workspace', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'activate_workspace',
      billing: {
        flowVersion: 1,
        status: 'active',
        billingEligible: true,
        quantity: 1,
      },
      offer: { state: 'billing_started' },
      setup: { ...completeSetup, locked: true },
    }),
    async ({ path, request, reply, state }) => {
      if (path === '/onboarding/activate') {
        expect(request.postDataJSON()).toEqual({})
        state.current = journey({ nextAction: 'open_workspace', setup: null })
        await reply({ status: 'active' })
        return true
      }
      if (path === '/organizations') {
        await reply({ items: [], next: null })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  const activate = page.getByRole('button', {
    name: 'Activate workspace',
    exact: true,
  })
  await expect(activate).toBeVisible()
  expect(state.calls.some((call) => call.method === 'POST')).toBe(false)
  await activate.click()
  await expect(page).toHaveURL('/app')
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual(['/onboarding/activate'])
})

test('a provisioning lock preserves the local draft and stops autosave and Finish', async ({
  page,
}) => {
  await page.clock.install()
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
  )
  await page.goto('/setup')
  const industry = page.getByLabel('Industry', { exact: true })
  await industry.fill('Keep this draft for review')
  state.current = journey({
    nextAction: 'wait_provisioning',
    setup: { ...completeSetup, locked: true },
    provisioning: { status: 'pending', provisioning: { state: 'in_progress' } },
  })
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect(industry).toHaveValue('Keep this draft for review')
  await expect(industry).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Save and continue', exact: true }),
  ).toBeDisabled()
  await page.clock.fastForward(2000)
  expect(state.calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
})

test('a Finish whose answer was lost is sent again unchanged, with the fields locked meanwhile', async ({
  page,
}) => {
  let attempts = 0
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
    async ({ path, route, reply, state }) => {
      if (path !== '/onboarding/setup/finish') return false
      if (++attempts === 1) {
        // The save happened on the server, but its answer never arrived.
        state.current = journey({
          nextAction: 'review_and_start',
          setup: { ...completeSetup, complete: true, revision: 5 },
        })
        await route.fulfill({
          status: 503,
          json: {
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Try later.' },
          },
        })
        return true
      }
      await reply({ setup: state.current.setup, journey: state.current })
      return true
    },
  )
  await page.goto('/setup')
  const industry = page.getByLabel('Industry', { exact: true })
  await industry.fill('Education')
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  await expect(page.getByRole('alert').first()).toContainText(
    'We could not confirm that your details were saved.',
  )
  const retry = page.getByRole('button', {
    name: 'Try again',
    exact: true,
  })
  await expect(retry).toBeEnabled()
  // The same request must go again, so the fields cannot change before it.
  await expect(industry).toBeDisabled()
  await retry.click()
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toBeDisabled()
  const finishes = state.calls.filter(
    (call) => call.path === '/onboarding/setup/finish',
  )
  expect(finishes).toHaveLength(2)
  expect(finishes[1].body).toEqual(finishes[0].body)
  expect(finishes[0].body.expectedRevision).toBe(4)
  expect(finishes[0].body.industry).toBe('Education')
  expect(
    state.calls
      .filter((call) => call.method !== 'GET')
      .map((call) => call.path),
  ).toEqual(['/onboarding/setup/finish', '/onboarding/setup/finish'])
})

test('a prepared workspace with pending Checkout offers delayed recovery of the original session', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-05T10:00:00Z') })
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'wait_billing',
      setup: { ...completeSetup, locked: true },
      provisioning: { status: 'prepared', provisioning: { state: 'prepared' } },
      billing: {
        flowVersion: 2,
        status: 'checkout_creating',
        synchronization: 'pending',
        revision: 2,
        quantity: 1,
      },
      offer: { state: 'billing_started', checkoutAllowed: false },
      retryAfter: '2026-11-05T10:03:00Z',
    }),
    async ({ path, request, reply, state }) => {
      if (path === `${root}/recovery`) {
        expect(request.postDataJSON()).toEqual({})
        state.current = {
          ...state.current,
          nextAction: 'recover_payment',
          retryAfter: null,
          billing: {
            ...state.current.billing,
            status: 'checkout_pending',
            synchronization: 'current',
            revision: 3,
          },
        }
        await reply({
          state: 'payment_required',
          nextAction: 'open_payment_page',
          reason: 'card_setup_required',
          paymentUrl: 'https://checkout.stripe.com/c/pay/original-session',
        })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  await expect(
    page.getByRole('heading', {
      name: 'Your secure card setup is being prepared',
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'Your company details are saved and locked. Your workspace is prepared; complete the card and billing steps below.',
      { exact: true },
    ),
  ).toBeVisible()
  const resume = page.getByRole('button', {
    name: 'Resume existing Checkout',
    exact: true,
  })
  await expect(resume).toBeDisabled()
  await page.screenshot({
    path: 'test-results/setup-checkout-pending.png',
    fullPage: true,
  })
  await page.clock.fastForward(121000)
  await expect(resume).toBeDisabled()
  expect(state.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  await page.clock.fastForward(64000)
  await expect(resume).toBeEnabled()
  await resume.click()
  await expect(
    page.getByRole('link', { name: 'Continue secure payment' }),
  ).toHaveAttribute(
    'href',
    'https://checkout.stripe.com/c/pay/original-session',
  )
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual([`${root}/recovery`])
  expect(
    await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    ),
  ).not.toContain('original-session')
})

test('pending recovery honors HTTP retry timing and never creates a replacement Checkout', async ({
  page,
}) => {
  await page.clock.install()
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'wait_billing',
      setup: { ...completeSetup, locked: true },
      provisioning: { status: 'prepared' },
      billing: {
        flowVersion: 2,
        status: 'checkout_creating',
        synchronization: 'pending',
        quantity: 1,
      },
      offer: { state: 'billing_started' },
    }),
    async ({ path, route }) => {
      if (path === `${root}/recovery`) {
        await route.fulfill({
          status: 503,
          headers: { 'Retry-After': '400' },
          json: {
            error: {
              code: 'BILLING_RETRY_REQUIRED',
              message: 'The existing request is still processing.',
            },
          },
        })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  const resume = page.getByRole('button', {
    name: 'Resume existing Checkout',
    exact: true,
  })
  await expect(resume).toBeDisabled()
  await page.clock.fastForward(124000)
  await expect(resume).toBeEnabled()
  await resume.click()
  await expect(page.getByRole('alert')).toContainText('BILLING_RETRY_REQUIRED')
  await page.clock.fastForward(125000)
  await expect(resume).toBeDisabled()
  await page.clock.fastForward(280000)
  await expect(resume).toBeEnabled()
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual([`${root}/recovery`])
})

test('saved-card consent resets on an offer update before explicit start and activation', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'review_and_start',
      setup: { ...completeSetup, locked: true },
      provisioning: { status: 'prepared' },
    }),
    async ({ path, request, reply, state }) => {
      if (path === `${root}/start`) {
        expect(request.postDataJSON()).toEqual({
          expectedOfferRevision: 4,
          recurringConsent: true,
          termsVersion: 'recurring-v3',
        })
        state.current = {
          ...state.current,
          nextAction: 'wait_billing',
          billing: {
            ...state.current.billing,
            status: 'start_pending',
            synchronization: 'pending',
          },
          offer: { state: 'billing_started' },
        }
        await reply(state.current.billing)
        return true
      }
      if (path === '/onboarding/activate') {
        state.current = {
          ...state.current,
          nextAction: 'open_workspace',
          setup: null,
        }
        await reply({ status: 'active' })
        return true
      }
      if (path === '/organizations') {
        await reply({ items: [], next: null })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  const consent = page.getByRole('checkbox', {
    name: /I explicitly agree to start recurring billing/,
  })
  await expect(
    page.getByRole('link', { name: 'Read recurring terms', exact: true }),
  ).toHaveAttribute('href', 'https://example.com/terms')
  await consent.check()
  state.current = {
    ...state.current,
    offer: {
      ...offer,
      offer: { ...offer.offer, revision: 4 },
      consent: { ...offer.consent, termsVersion: 'recurring-v3' },
    },
  }
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect(consent).not.toBeChecked()
  const start = page.getByRole('button', {
    name: 'Start subscription',
    exact: true,
  })
  await expect(start).toBeDisabled()
  expect(state.calls.filter((call) => call.method === 'POST')).toHaveLength(0)
  await consent.check()
  await start.click()
  await expect(
    page.getByRole('heading', {
      name: 'Your billing confirmation is processing',
      exact: true,
    }),
  ).toBeVisible()
  state.current = {
    ...state.current,
    nextAction: 'activate_workspace',
    billing: {
      ...state.current.billing,
      status: 'active',
      synchronization: 'current',
      billingEligible: true,
    },
  }
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Activate workspace', exact: true })
    .click()
  await expect(page).toHaveURL('/app')
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual([`${root}/start`, '/onboarding/activate'])
})

test('automatic checks stop at their budget and a manual check restarts bounded polling', async ({
  page,
}) => {
  await page.clock.install()
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'wait_billing',
      setup: { ...completeSetup, locked: true },
      billing: {
        flowVersion: 2,
        status: 'start_pending',
        synchronization: 'pending',
      },
      offer: { state: 'billing_started' },
    }),
    undefined,
    // The bounded polling window exceeds the ordinary 15-minute test session.
    // Keep identity valid while the fake clock exercises that window.
    {
      ...makeSession(),
      expires_in: 7200,
      expires_at: Math.floor(Date.now() / 1000) + 7200,
    },
  )
  await page.goto('/setup')
  await expect(
    page.getByRole('heading', {
      name: 'Your billing confirmation is processing',
      exact: true,
    }),
  ).toBeVisible()
  const seats = page
    .getByText('Paid seats', { exact: true })
    .locator('..')
    .locator('dd')
  const waitForPollOwner = () =>
    expect
      .poll(() =>
        page.evaluate(async () => {
          const locks = await navigator.locks.query()
          return locks.held.some((lock) =>
            lock.name.startsWith('bookmysku:journey:'),
          )
        }),
      )
      .toBe(true)
  await waitForPollOwner()
  // The box holds the number and a small caption under it.
  const shows = (quantity) => new RegExp(`^${quantity}\\s*Seats`)
  // About 3s, 6s, 12s… and never more than five minutes apart: eight checks.
  for (const [index, delay] of [
    4500, 7500, 13500, 25500, 49500, 97500, 193500, 301500,
  ].entries()) {
    state.current = {
      ...state.current,
      billing: { ...state.current.billing, quantity: index + 2 },
    }
    await page.clock.fastForward(delay)
    await expect.poll(() => state.calls.length).toBe(index + 2)
    // Wait for the response to render before advancing the next timer.
    await expect(seats).toHaveText(shows(index + 2))
    if (index < 7) await waitForPollOwner()
  }
  await expect(
    page.getByText(/Automatic checks have paused after several attempts/),
  ).toBeVisible()
  await page.clock.fastForward(600000)
  expect(state.calls).toHaveLength(9)
  state.current = {
    ...state.current,
    billing: { ...state.current.billing, quantity: 10 },
  }
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect.poll(() => state.calls.length).toBe(10)
  await expect(seats).toHaveText(shows(10))
  await waitForPollOwner()
  await page.clock.fastForward(4500)
  await expect.poll(() => state.calls.length).toBe(11)
  expect(state.calls.every((call) => call.method === 'GET')).toBe(true)
})

test('recovery never renders an unverified provider payment URL', async ({
  page,
}) => {
  await page.clock.install()
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'wait_billing',
      setup: { ...completeSetup, locked: true },
      billing: {
        flowVersion: 2,
        status: 'checkout_creating',
        synchronization: 'pending',
      },
      offer: { state: 'billing_started' },
    }),
    async ({ path, reply }) => {
      if (path === `${root}/recovery`) {
        await reply({
          state: 'payment_required',
          nextAction: 'open_payment_page',
          paymentUrl: 'https://checkout.stripe.com.attacker.example/pay',
        })
        return true
      }
      return false
    },
  )
  await page.goto('/setup')
  const resume = page.getByRole('button', {
    name: 'Resume existing Checkout',
    exact: true,
  })
  await expect(resume).toBeDisabled()
  await page.clock.fastForward(124000)
  await expect(resume).toBeEnabled()
  await resume.click()
  await expect(page.getByRole('alert')).toContainText(
    'payment link could not be verified',
  )
  await expect(
    page.getByRole('link', { name: 'Continue secure payment' }),
  ).toHaveCount(0)
  expect(
    state.calls
      .filter((call) => call.method === 'POST')
      .map((call) => call.path),
  ).toEqual([`${root}/recovery`])
})

test('two tabs for the same account share one automatic journey poll owner', async ({
  page,
}) => {
  const time = new Date('2026-11-05T10:00:00Z')
  const pending = journey({
    nextAction: 'wait_billing',
    setup: { ...completeSetup, locked: true },
    billing: {
      flowVersion: 2,
      status: 'start_pending',
      synchronization: 'pending',
    },
    offer: { state: 'billing_started' },
  })
  await page.clock.install({ time })
  const first = await mockFlow(page, structuredClone(pending))
  await page.goto('/setup')
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await navigator.locks.query()).held.some((lock) =>
          lock.name.startsWith('bookmysku:journey:'),
        ),
      ),
    )
    .toBe(true)
  const secondPage = await page.context().newPage()
  await secondPage.clock.install({ time })
  const second = await mockFlow(secondPage, structuredClone(pending))
  await secondPage.goto('/setup')
  await expect(
    secondPage.getByRole('heading', {
      name: 'Your billing confirmation is processing',
      exact: true,
    }),
  ).toBeVisible()
  await secondPage.clock.fastForward(64000)
  expect(second.calls).toHaveLength(1)
  await page.clock.fastForward(4500)
  await expect.poll(() => first.calls.length).toBe(2)
  expect(second.calls).toHaveLength(1)
  expect(
    [...first.calls, ...second.calls].every((call) => call.method === 'GET'),
  ).toBe(true)
  await secondPage.close()
})

test('a journey read that fails once is tried again, with no error screen and no reload', async ({
  page,
}) => {
  await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
  )
  let attempts = 0
  await page.route('**/api/v1/onboarding/journey', (route) =>
    ++attempts === 1
      ? route.fulfill({
          status: 503,
          json: {
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Status temporarily unavailable.',
            },
          },
        })
      : route.fallback(),
  )
  await page.goto('/setup')
  await expect(page.getByLabel('Industry', { exact: true })).toBeEnabled()
  await expect(page.getByText('Status temporarily unavailable')).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('a journey read the server refuses is not repeated', async ({ page }) => {
  await mockFlow(page, journey())
  let attempts = 0
  await page.route('**/api/v1/onboarding/journey', (route) => {
    attempts++
    return route.fulfill({
      status: 429,
      json: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
    })
  })
  await page.goto('/setup')
  await expect(page.getByRole('alert')).toContainText('Too many requests')
  expect(attempts).toBe(1)
})

test('signing in reads the journey once and hands it to setup', async ({
  page,
}) => {
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
    async ({ path, route }) => {
      if (path !== '/admin/me') return false
      await route.fulfill({
        status: 403,
        json: {
          error: {
            code: 'PLATFORM_ACCESS_REQUIRED',
            message: 'Platform administrator access is required.',
          },
        },
      })
      return true
    },
  )
  await page.goto('/continue')
  await expect(page).toHaveURL('/setup')
  await expect(page.getByLabel('Industry', { exact: true })).toBeEnabled()
  await expect
    .poll(() => state.calls.map((call) => call.path))
    .toEqual(['/admin/me', '/onboarding/journey', '/onboarding/setup'])
  // A manual check still asks the server.
  await page
    .getByRole('button', { name: 'Check current status', exact: true })
    .click()
  await expect
    .poll(
      () =>
        state.calls.filter((call) => call.path === '/onboarding/journey')
          .length,
    )
    .toBe(2)
})

test('a company save refused for a stale sign-in is sent again after one refresh', async ({
  page,
}) => {
  let refreshes = 0
  const saves = []
  const state = await mockFlow(
    page,
    journey({
      nextAction: 'complete_company',
      setup: { ...completeSetup, complete: false },
    }),
    async ({ path, request, route, reply, state }) => {
      if (path !== '/onboarding/setup/finish') return false
      saves.push({
        body: request.postDataJSON(),
        authorization: request.headers().authorization,
      })
      if (saves.length === 1) {
        await route.fulfill({
          status: 401,
          json: {
            error: {
              code: 'UNAUTHENTICATED',
              message: 'A valid access token is required',
            },
          },
        })
        return true
      }
      const { expectedRevision, ...fields } = request.postDataJSON()
      state.current = {
        ...state.current,
        nextAction: 'review_and_start',
        setup: {
          ...state.current.setup,
          ...fields,
          revision: expectedRevision + 1,
          complete: true,
        },
      }
      await reply({ setup: state.current.setup, journey: state.current })
      return true
    },
  )
  await page.route(
    'https://registration-test.supabase.co/auth/v1/token?grant_type=refresh_token',
    (route) => {
      refreshes++
      return route.fulfill({ json: makeSession('refreshed-access-token') })
    },
  )
  await page.goto('/setup')
  await page.getByLabel('Industry', { exact: true }).fill('Education')
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: 'Start subscription', exact: true }),
  ).toBeDisabled()
  expect(refreshes).toBe(1)
  expect(saves).toHaveLength(2)
  expect(saves[1].body).toEqual(saves[0].body)
  expect(saves[1].authorization).toBe('Bearer refreshed-access-token')
  expect(state.current.setup.industry).toBe('Education')
})
