import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'
import { mockGeography } from './helpers/geography'

const id = '507f1f77bcf86cd799439031'
const billing = `/applications/${id}/billing`
const stripeUrl = 'https://checkout.stripe.com/c/pay/subscription-original'

async function setup(page, { trial = 0, complete = true, handle = async () => false } = {}) {
  await mockSignedIn(page)
  await mockGeography(page)
  const state = {
    calls: [],
    current: {
      actorId: '507f1f77bcf86cd799439099',
      nextAction: complete ? 'review_offer' : 'complete_company',
      application: { id, status: 'approved', mode: 'shared' },
      platform: { ready: true },
      setup: {
        revision: 4, complete, locked: complete, industry: 'Distributor',
        address: { line1: '1 Main Street', line2: '', city: 'Jaipur', postalCode: '302001', country: 'IN', stateCode: 'IN-RJ' },
      },
      provisioning: complete ? { status: 'prepared' } : null,
      billing: { flowVersion: 4, status: 'not_started', billingEligible: false, synchronization: 'current', quantity: 1 },
      offer: {
        flowVersion: 4, checkoutMode: 'subscription', state: 'available', checkoutAllowed: true,
        initialQuantity: 1, pendingInvitationsReserveSeats: true, taxes: 'not_enabled',
        offer: { revision: 3, currency: 'usd', interval: 'month', phases: [
          ...(trial ? [{ kind: 'trial', months: trial, unitAmountMinor: 0 }] : []),
          { kind: 'discount', months: 2, unitAmountMinor: 2450 },
          { kind: 'standard', months: null, unitAmountMinor: 4900 },
        ] },
        firstCharge: { amountMinor: 2450, currency: 'usd', quantity: 1, trialMonths: trial, estimatedAt: '2026-12-15T00:00:00Z', timing: 'relative_to_checkout_completion' },
        consent: { termsVersion: 'recurring-v1', termsUrl: 'https://example.com/terms' },
      },
      invitations: { items: [] }, workspaces: { items: [], next: null },
    },
  }
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Subscription Checkout</h1>' }))
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    if (path.startsWith('/reference/')) return route.fallback()
    state.calls.push({ path, method: request.method(), body: request.postDataJSON(), key: request.headers()['idempotency-key'] })
    const reply = data => route.fulfill({ json: { data } })
    if (await handle({ path, request, route, reply, state })) return
    if (path === '/onboarding/journey') return reply(state.current)
    if (path === '/onboarding/setup' && request.method() === 'GET') return reply(state.current.setup)
    if (path === `${billing}/offer`) {
      const quantity = Number(new URL(request.url()).searchParams.get('quantity') || 1)
      return reply({
        ...state.current.offer,
        initialQuantity: quantity,
        firstCharge: { ...state.current.offer.firstCharge, quantity, amountMinor: state.current.offer.firstCharge.amountMinor * quantity },
      })
    }
    if (path === `${billing}/checkout`) return reply({ status: 'checkout_pending', checkoutUrl: stripeUrl })
    if (path === `${billing}/refresh`) return reply(state.current.billing)
    return route.fulfill({ status: 500, json: { error: { code: 'UNEXPECTED_REQUEST', message: `Unexpected ${path}` } } })
  })
  return state
}

// The price follows the seat box by itself: no "Review" click.
async function chooseSeats(page, quantity = '1') {
  await page.getByRole('spinbutton', { name: 'Number of seats' }).fill(quantity)
  const seats = Number(quantity)
  await expect(page.getByLabel('First charge estimate')).toContainText(`total for ${seats} seat${seats === 1 ? '' : 's'}.`)
  await expect(page.getByRole('checkbox', { name: /I agree to recurring billing/ })).toBeEnabled()
}

for (const trial of [0, 1]) {
  test(`flow 4 ${trial ? 'trial' : 'paid offer'} needs explicit consent and one subscription Checkout`, async ({ page }) => {
    const state = await setup(page, { trial })
    await page.goto('/setup')
    await chooseSeats(page)
    const pay = page.getByRole('button', { name: trial ? 'Start trial' : 'Pay and subscribe', exact: true })
    await expect(pay).toBeDisabled()
    // Nothing to refresh before a payment exists; the badge says what is next.
    await expect(page.getByRole('button', { name: 'Refresh billing status', exact: true })).toHaveCount(0)
    await expect(page.getByLabel('Workspace billing').locator('.status').first()).toHaveText('awaiting payment')
    await expect(page.getByRole('button', { name: /Review seat pricing|Change seats/ })).toHaveCount(0)
    await expect(page.getByLabel('First charge estimate')).toContainText('$24.50')
    if (trial) await expect(page.getByLabel('First charge estimate')).toContainText('actual charge date depends on when you complete it')
    await expect(page.getByRole('button', { name: /^(Prepare workspace|Activate workspace|Start subscription)$/ })).toHaveCount(0)
    expect(state.calls.filter(call => call.method !== 'GET')).toEqual([])
    await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
    await pay.click()
    await expect(page).toHaveURL(stripeUrl)
    const writes = state.calls.filter(call => call.method !== 'GET')
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ path: `${billing}/checkout`, body: { expectedOfferRevision: 3, recurringConsent: true, termsVersion: 'recurring-v1', quantity: 1 } })
    expect(writes[0].key).toMatch(/^[\da-f-]{36}$/)
  })
}

test('company completion waits for automatic preparation, checks again by itself, then requests fresh payment consent', async ({ page }) => {
  await page.clock.install()
  const state = await setup(page, { complete: false, handle: async ({ path, reply, state }) => {
    if (path !== '/onboarding/setup/complete') return false
    state.current.setup = { ...state.current.setup, complete: true, locked: true, revision: 5 }
    state.current.billing.status = 'preparing'
    state.current.offer = { state: 'preparing', checkoutAllowed: false, checkoutMode: 'subscription' }
    state.current.nextAction = 'wait_provisioning'
    // The server names the end of the worker's two-minute slot; the page must
    // still look again within seconds.
    state.current.retryAfter = new Date(Date.now() + 120000).toISOString()
    await reply(state.current.setup)
    return true
  } })
  const preparedOffer = structuredClone(state.current.offer)
  await page.goto('/setup')
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Save company details|Finish setup/ })).toHaveCount(0)
  await expect(page.getByText(/Saved revision/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  await expect(page.getByText('Your workspace is being prepared automatically.', { exact: false })).toBeVisible()
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual(['/onboarding/setup/complete'])
  await expect.poll(() => page.evaluate(async () =>
    (await navigator.locks.query()).held.some(lock => lock.name.startsWith('bookmysku:journey:')))).toBe(true)
  state.current.offer = preparedOffer
  state.current.billing.status = 'not_started'
  state.current.provisioning = { status: 'prepared' }
  state.current.nextAction = 'review_offer'
  state.current.retryAfter = null
  // No "Check current status" click: the page checks again within seconds.
  await page.clock.fastForward(9000)
  await expect(page.getByRole('spinbutton', { name: 'Number of seats' })).toBeVisible()
  await chooseSeats(page)
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toBeDisabled()
  expect(state.calls.filter(call => call.path.endsWith('/checkout'))).toEqual([])
})

test('uncertain subscription Checkout preserves the exact body and UUID', async ({ page }) => {
  let attempts = 0
  const state = await setup(page, { handle: async ({ path, route }) => {
    if (path !== `${billing}/checkout` || ++attempts > 1) return false
    await route.abort('failed')
    return true
  } })
  await page.goto('/setup')
  await chooseSeats(page, '5')
  await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
  await page.getByRole('button', { name: 'Pay and subscribe', exact: true }).click()
  await page.getByRole('button', { name: 'Retry same Checkout', exact: true }).click()
  await expect(page).toHaveURL(stripeUrl)
  const writes = state.calls.filter(call => call.path === `${billing}/checkout`)
  expect(writes).toHaveLength(2)
  expect(writes[0].body.quantity).toBe(5)
  expect(writes[1]).toEqual(writes[0])
})

test('changed subscription offer needs new consent and uses the new revision', async ({ page }) => {
  let attempts = 0
  const state = await setup(page, { handle: async ({ path, route, state }) => {
    if (path !== `${billing}/checkout` || ++attempts > 1) return false
    state.current.offer.offer.revision = 4
    state.current.offer.consent.termsVersion = 'recurring-v3'
    await route.fulfill({ status: 409, json: { error: { code: 'OFFER_REVISION_CONFLICT', message: 'Review the changed offer.' } } })
    return true
  } })
  await page.goto('/setup')
  await chooseSeats(page)
  await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
  await page.getByRole('button', { name: 'Pay and subscribe', exact: true }).click()
  await page.getByRole('button', { name: 'Reload offer and review again' }).click()
  await chooseSeats(page)
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
  await page.getByRole('button', { name: 'Pay and subscribe', exact: true }).click()
  await expect(page).toHaveURL(stripeUrl)
  expect(state.calls.filter(call => call.path === `${billing}/checkout`).map(call => call.body.expectedOfferRevision)).toEqual([3, 4])
})

test('billing return reconciles once, then reads journey without Start or activation writes', async ({ page }) => {
  const state = await setup(page, { handle: async ({ path, reply, state }) => {
    if (path !== `${billing}/refresh`) return false
    state.current.nextAction = 'wait_billing'
    state.current.offer = { state: 'billing_started', checkoutAllowed: false, checkoutMode: 'subscription' }
    state.current.billing = { ...state.current.billing, status: 'checkout_pending', synchronization: 'pending' }
    await reply(state.current.billing)
    return true
  } })
  await page.goto('/billing/return?payment=success')
  await expect(page.getByRole('navigation', { name: 'Setup progress' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Payment confirmed', exact: true })).toHaveCount(0)
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${billing}/refresh`])
  const refreshIndex = state.calls.findIndex(call => call.path === `${billing}/refresh`)
  expect(state.calls[refreshIndex + 1].path).toBe('/onboarding/journey')
})

test('flow 4 recovery opens the original verified payment link without new Checkout', async ({ page }) => {
  const state = await setup(page, { handle: async ({ path, reply }) => {
    if (path !== `${billing}/recovery`) return false
    await reply({ state: 'payment_required', nextAction: 'open_payment_page', reason: 'subscription_checkout_required', paymentUrl: stripeUrl })
    return true
  } })
  state.current.nextAction = 'recover_payment'
  state.current.billing.status = 'checkout_pending'
  state.current.offer = { state: 'billing_started', checkoutAllowed: false }
  await page.goto('/setup')
  await page.getByRole('button', { name: 'Resume payment / recover', exact: true }).click()
  await page.getByRole('link', { name: 'Continue secure payment' }).click()
  await expect(page).toHaveURL(stripeUrl)
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${billing}/recovery`])
})

test('verified subscription return opens the active workspace without manual activation', async ({ page }) => {
  await page.clock.install()
  const state = await setup(page, { handle: async ({ path, reply, state }) => {
    if (path === `${billing}/refresh`) {
      state.current = { ...state.current, nextAction: 'open_workspace', setup: null, billing: null, offer: null }
      await reply({ flowVersion: 4, status: 'active', billingEligible: true })
      return true
    }
    if (path === billing) {
      await reply({ flowVersion: 4, status: 'active', billingEligible: true })
      return true
    }
    if (path === '/organizations') {
      await reply({ items: [], next: null })
      return true
    }
    return false
  } })
  await page.goto('/billing/return?payment=success')
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'What happens next' })).toContainText('Workspace ready')
  await page.clock.fastForward(2900)
  await expect(page).toHaveURL('/app')
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${billing}/refresh`])
})

test('a legacy account keeps its Prepare and Start flow when the offer advertises new admission', async ({ page }) => {
  const state = await setup(page)
  state.current.billing = { ...state.current.billing, flowVersion: 2, status: 'card_ready', startRequired: true }
  state.current.offer.state = 'awaiting_start'
  state.current.offer.checkoutAllowed = false
  state.current.provisioning = null
  state.current.nextAction = 'prepare_workspace'
  await page.goto('/setup')
  await expect(page.getByRole('button', { name: 'Prepare workspace', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toHaveCount(0)
  state.current.nextAction = 'review_and_start'
  state.current.provisioning = { status: 'prepared' }
  await page.getByRole('button', { name: 'Check current status', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Start subscription', exact: true })).toBeDisabled()
  expect(state.calls.filter(call => call.method !== 'GET')).toEqual([])
})

test('a newer unverified reconciliation overrides an earlier eligible billing read', async ({ page }) => {
  const state = await setup(page, { handle: async ({ path, reply }) => {
    if (path === billing) {
      await reply({ flowVersion: 4, status: 'active', billingEligible: true })
      return true
    }
    if (path === `${billing}/refresh`) {
      await reply({ flowVersion: 4, status: 'past_due', billingEligible: false })
      return true
    }
    if (path === '/organizations') {
      await reply({ items: [], next: null })
      return true
    }
    return false
  } })
  state.current = { ...state.current, nextAction: 'open_workspace', setup: null, billing: null, offer: null }
  await page.goto('/billing/return')
  await expect(page).toHaveURL('/app')
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toHaveCount(0)
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${billing}/refresh`])
})

test('an invalid return status shows a retry and never starts another payment', async ({ page }) => {
  let reads = 0
  const state = await setup(page, { handle: async ({ path, reply }) => {
    if (path !== '/onboarding/journey' || ++reads !== 2) return false
    await reply({})
    return true
  } })
  await page.goto('/billing/return')
  await expect(page.getByRole('alert')).toContainText('unexpected setup status')
  await page.getByRole('button', { name: 'Reload latest data', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Setup progress' })).toBeVisible()
  expect(state.calls.filter(call => call.method !== 'GET').map(call => call.path)).toEqual([`${billing}/refresh`, `${billing}/refresh`])
})


test('seat box validates, prices itself and resets consent when seats change', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/setup')
  const seats = page.getByRole('spinbutton', { name: 'Number of seats' })
  const consent = page.getByRole('checkbox', { name: /I agree to recurring billing/ })
  const pay = page.getByRole('button', { name: 'Pay and subscribe', exact: true })
  // The one-seat price from setup shows at once, without another request.
  await expect(page.getByLabel('First charge estimate')).toContainText('$24.50 total for 1 seat.')
  await expect(page.getByRole('button', { name: 'Remove a seat' })).toBeDisabled()
  for (const value of ['', '0', '-1', '1.5', '1001']) {
    await seats.fill(value)
    await expect(seats).toHaveAttribute('aria-invalid', 'true')
    await expect(consent).toBeDisabled()
    await expect(pay).toBeDisabled()
  }
  expect(state.calls.filter(call => call.path.endsWith('/offer'))).toEqual([])
  await chooseSeats(page, '5')
  await expect(page.getByLabel('First charge estimate')).toContainText('$122.50 total for 5 seats.')
  await expect(page.getByLabel('First charge estimate')).not.toContainText('per seat')
  await expect(page.locator('.price-phase').filter({ hasText: 'DISCOUNT' })).toContainText('5 seats × $24.50$122.50per month')
  await expect(page.locator('.price-phase').filter({ hasText: 'THEN, ONGOING' })).toContainText('$245.00')
  await expect(page.getByText('Includes 5 paid seats, including you.', { exact: false })).toBeVisible()
  await consent.check()
  // Enter in the seat box never sends the user to payment.
  await seats.press('Enter')
  await expect(page).toHaveURL('/setup')
  await page.getByRole('button', { name: 'Add a seat' }).click()
  await expect(seats).toHaveValue('6')
  await expect(consent).not.toBeChecked()
  for (let n = 0; n < 3; n++) await page.getByRole('button', { name: 'Remove a seat' }).click()
  await expect(seats).toHaveValue('3')
  await expect(page.getByLabel('First charge estimate')).toContainText('$73.50 total for 3 seats.')
  await expect(consent).toBeEnabled()
  await expect(consent).not.toBeChecked()
  await expect(pay).toBeDisabled()
  await consent.check()
  await pay.click()
  await expect(page).toHaveURL(stripeUrl)
  expect(state.calls.filter(call => call.path.endsWith('/checkout')).map(call => call.body.quantity)).toEqual([3])
  expect(state.calls.filter(call => call.path.endsWith('/offer')).at(-1)).toBeTruthy()
})

test('seat quote failure preserves selection and does not allow payment', async ({ page }) => {
  await setup(page, { handle: async ({ path, route }) => {
    if (!path.endsWith('/offer')) return false
    await route.fulfill({ status: 503, json: { error: { message: 'Pricing is temporarily unavailable.' } } })
    return true
  } })
  await page.goto('/setup')
  await page.getByRole('spinbutton', { name: 'Number of seats' }).fill('5')
  await expect(page.getByText('Pricing is temporarily unavailable.')).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: 'Number of seats' })).toHaveValue('5')
  await expect(page.getByRole('checkbox', { name: /I agree to recurring billing/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toBeDisabled()
})

for (const amountMinor of [2450, 0]) {
  test(`five-seat trial displays the backend first-charge total for a ${amountMinor ? 'discounted' : 'zero-due'} offer`, async ({ page }) => {
    const state = await setup(page, { trial: 1 })
    state.current.offer.offer.phases[1].unitAmountMinor = amountMinor
    state.current.offer.firstCharge.amountMinor = amountMinor
    await page.goto('/setup')
    await chooseSeats(page, '5')
    const estimate = page.getByLabel('First charge estimate')
    await expect(estimate).toContainText(`First installment after the trial: $${(amountMinor * 5 / 100).toFixed(2)} total for 5 seats.`)
    await expect(estimate).not.toContainText('per seat')
    await expect(page.locator('.price-phase').filter({ hasText: 'TRIAL' })).toContainText('5 seats × $0.00$0.00per month')
    await expect(page.locator('.price-phase').filter({ hasText: 'THEN, ONGOING' })).toContainText('5 seats × $49.00$245.00per month')
    if (!amountMinor) await expect(estimate).toContainText('This installment is zero due.')
    await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
    await page.getByRole('button', { name: 'Start trial', exact: true }).click()
    await expect(page).toHaveURL(stripeUrl)
    expect(state.calls.filter(call => call.path.endsWith('/checkout')).map(call => call.body.quantity)).toEqual([5])
  })
}

test('a quote for a different seat count cannot authorize checkout', async ({ page }) => {
  const state = await setup(page, { handle: async ({ path, reply, state }) => {
    if (!path.endsWith('/offer')) return false
    await reply(state.current.offer)
    return true
  } })
  await page.goto('/setup')
  await page.getByRole('spinbutton', { name: 'Number of seats' }).fill('5')
  await expect(page.getByText('Seat pricing could not be confirmed.', { exact: false })).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: 'Number of seats' })).toHaveValue('5')
  await expect(page.getByRole('checkbox', { name: /I agree to recurring billing/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Pay and subscribe', exact: true })).toBeDisabled()
  expect(state.calls.filter(call => call.path.endsWith('/checkout'))).toEqual([])
})

test('when the setup offer has no usable price, the seat box loads one before showing payment', async ({ page }) => {
  const state = await setup(page, { handle: async ({ path, reply, state }) => {
    if (path !== '/onboarding/journey') return false
    await reply({ ...state.current, offer: { ...state.current.offer, firstCharge: null } })
    return true
  } })
  await page.goto('/setup')
  await chooseSeats(page, '1')
  expect(state.calls.filter(call => call.path.endsWith('/offer')).length).toBeGreaterThan(0)
  await page.getByRole('checkbox', { name: /I agree to recurring billing/ }).check()
  await page.getByRole('button', { name: 'Pay and subscribe', exact: true }).click()
  await expect(page).toHaveURL(stripeUrl)
})

// Catalog sync: optional SAGE step after a confirmed payment, once the workspace is live.
const organizationId = '507f1f77bcf86cd799439011'
const sage = `/organizations/${organizationId}/sage/connection`

async function paidWithWorkspace(page, sageHandle) {
  return setup(page, { handle: async ({ path, reply, route, request, state }) => {
    if (path === `${billing}/refresh`) {
      state.current = {
        ...state.current, nextAction: 'open_workspace', setup: null, billing: null, offer: null,
        workspaces: { items: [{ id: organizationId, status: 'active', owner: true }], next: null },
      }
      await reply({ flowVersion: 4, status: 'active', billingEligible: true })
      return true
    }
    if (path === billing) {
      await reply({ flowVersion: 4, status: 'active', billingEligible: true })
      return true
    }
    if (path === '/organizations') {
      await reply({ items: [{ id: organizationId, status: 'active' }], next: null })
      return true
    }
    if (path.startsWith(sage)) return sageHandle({ path, reply, route, request })
    return false
  } })
}

async function reachCatalogSync(page) {
  await page.goto('/billing/return?payment=success')
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toBeVisible()
  await page.clock.fastForward(2900)
  await expect(page.getByRole('heading', { name: 'Sync your SAGE catalog', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Setup progress' }).locator('[aria-current="step"]')).toHaveText(/Catalog sync/)
}

test('after payment, catalog sync saves and checks SAGE in one click, then opens the workspace', async ({ page }) => {
  await page.clock.install()
  const state = await paidWithWorkspace(page, async ({ path, reply, request }) => {
    if (path === sage && request.method() === 'GET') await reply({ status: 'not_configured', revision: 0 })
    else if (path === `${sage}/configure`) await reply({ status: 'connected', revision: 1, accountHint: '***789' })
    else if (path === `${sage}/test`) await reply({ status: 'connected', revision: 1, testedAt: '2026-12-24T10:00:00Z' })
    else return false
    return true
  })
  await reachCatalogSync(page)
  await page.getByLabel('SAGE Account ID').fill('123789')
  await page.getByLabel('Authentication key').fill('secret-key')
  await page.getByRole('button', { name: 'Connect & sync' }).click()
  await expect(page.getByRole('heading', { name: 'Catalog sync is on', exact: true })).toBeVisible()
  const writes = state.calls.filter(call => call.path.startsWith(sage) && call.method === 'POST')
  expect(writes.map(call => [call.path, call.body])).toEqual([
    [`${sage}/configure`, { expectedRevision: 0, acctId: 123789, key: 'secret-key' }],
    [`${sage}/test`, { expectedRevision: 1 }],
  ])
  expect(writes.every(call => /^[\da-f-]{36}$/.test(call.key))).toBe(true)
  await page.clock.fastForward(1600)
  await expect(page).toHaveURL('/app')
})

test('catalog sync can be skipped without saving anything', async ({ page }) => {
  await page.clock.install()
  const state = await paidWithWorkspace(page, async ({ path, reply, request }) => {
    if (path !== sage || request.method() !== 'GET') return false
    await reply({ status: 'not_configured', revision: 0 })
    return true
  })
  await reachCatalogSync(page)
  await page.getByRole('button', { name: 'Skip for now', exact: true }).click()
  await expect(page).toHaveURL('/app')
  expect(state.calls.filter(call => call.path.startsWith(sage) && call.method !== 'GET')).toEqual([])
})

test('catalog sync skips itself when SAGE is switched off', async ({ page }) => {
  await page.clock.install()
  const state = await paidWithWorkspace(page, async ({ path, route }) => {
    if (path !== sage) return false
    await route.fulfill({ status: 503, json: { error: { code: 'SAGE_DISABLED', message: 'SAGE disabled' } } })
    return true
  })
  await page.goto('/billing/return?payment=success')
  await expect(page.getByRole('heading', { name: 'Subscription confirmed', exact: true })).toBeVisible()
  await page.clock.fastForward(2900)
  await expect(page).toHaveURL('/app')
  expect(state.calls.some(call => call.path === sage)).toBe(true)
  expect(state.calls.filter(call => call.path.startsWith(sage) && call.method !== 'GET')).toEqual([])
})

test('a failed connection check keeps the saved account and offers to check again or skip', async ({ page }) => {
  await page.clock.install()
  let checks = 0
  const state = await paidWithWorkspace(page, async ({ path, reply, route, request }) => {
    if (path === sage && request.method() === 'GET') await reply({ status: 'not_configured', revision: 0 })
    else if (path === `${sage}/configure`) await reply({ status: 'connected', revision: 1 })
    else if (path === `${sage}/test` && ++checks === 1)
      await route.fulfill({ status: 422, json: { error: { code: 'SAGE_CREDENTIALS_REJECTED', message: 'SAGE rejected these details.' } } })
    else if (path === `${sage}/test`) await reply({ status: 'connected', revision: 1, testedAt: '2026-12-24T10:00:00Z' })
    else return false
    return true
  })
  await reachCatalogSync(page)
  await page.getByLabel('SAGE Account ID').fill('123789')
  await page.getByLabel('Authentication key').fill('wrong-key')
  await page.getByRole('button', { name: 'Connect & sync' }).click()
  await expect(page.getByText('connection check didn’t pass', { exact: false })).toBeVisible()
  await expect(page.getByLabel('Authentication key')).toHaveValue('')
  await page.getByRole('button', { name: 'Check again', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Catalog sync is on', exact: true })).toBeVisible()
  expect(state.calls.filter(call => call.path === `${sage}/test`).map(call => call.body)).toEqual([{ expectedRevision: 1 }, { expectedRevision: 1 }])
})

test('company details ask for a state before anything is sent, and show server field problems on the field', async ({ page }) => {
  let rejected = false
  const state = await setup(page, { complete: false, handle: async ({ path, route, reply, request, state }) => {
    if (path === '/onboarding/setup' && request.method() === 'PATCH') {
      state.current.setup = { ...state.current.setup, ...request.postDataJSON(), revision: 5 }
      await reply(state.current.setup)
      return true
    }
    if (path !== '/onboarding/setup/complete' || rejected) return false
    rejected = true
    await route.fulfill({ status: 409, json: { error: {
      code: 'SETUP_INCOMPLETE', message: 'Complete the required company setup fields',
      fields: [{ field: 'address.city', message: 'This field is required.' }],
    } } })
    return true
  } })
  state.current.setup = { revision: 0, complete: false, locked: false, industry: '', address: {} }
  await page.goto('/setup')
  // The cursor starts in the first field, and the address fields can autofill.
  await expect(page.getByLabel('Industry')).toBeFocused()
  await expect(page.getByLabel('Address line 1')).toHaveAttribute('autocomplete', 'address-line1')
  await expect(page.getByLabel('Postal code')).toHaveAttribute('autocomplete', 'postal-code')
  await page.getByLabel('Industry').fill('Promotional products')
  await page.getByLabel('Address line 1').fill('1 Main Street')
  await page.getByLabel('City').fill('Austin')
  await page.getByLabel('Postal code').fill('78701')
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  await expect(page.getByText('Choose a state.', { exact: true })).toBeVisible()
  expect(state.calls.filter(call => call.method !== 'GET')).toEqual([])
  await page.getByRole('button', { name: 'State', exact: true }).click()
  await page.getByRole('option', { name: 'Texas', exact: true }).click()
  await expect(page.getByText('Choose a state.', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save and continue', exact: true }).click()
  // A problem only the server found lands on its own field.
  await expect(page.getByLabel('City')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('p[id$="-error"]').filter({ hasText: 'This field is required.' })).toBeVisible()
})

test('setup hides the Workspace button until a workspace exists', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/setup')
  await expect(page.getByRole('button', { name: 'Check current status', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Workspace', exact: true })).toHaveCount(0)
  expect(state.current.workspaces.items).toEqual([])
})

test('setup is always light and has no theme switch, even when dark is saved', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
  await page.goto('/setup')
  await expect(page.getByRole('button', { name: 'Check current status', exact: true })).toBeVisible()
  await expect(page.locator('html')).not.toHaveClass(/(^|\s)dark(\s|$)/)
  await expect(page.getByRole('button', { name: /Switch to (light|dark) mode/ })).toHaveCount(0)
  // The saved choice is kept for the workspace.
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark')
})
