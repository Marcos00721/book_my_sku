import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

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

async function mockJourney(page, data) {
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', route => new URL(route.request().url()).pathname.endsWith('/onboarding/journey')
    ? route.fulfill({ json: { data } })
    : route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Route not found' } } }))
}

test('the billing terms link opens the offer the server holds, with nothing to tick', async ({ page }) => {
  await mockSignedIn(page)
  await mockJourney(page, journey)
  await page.goto('/billing-terms')
  const terms = page.getByRole('region', { name: 'Recurring billing terms' })
  await expect(terms).toContainText('$25.00')
  await expect(terms).toContainText('per seat / month')
  await expect(terms).toContainText('For 2 months')
  await expect(terms).toContainText('Terms version: recurring-v1')
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(page).toHaveURL(/\/billing-terms$/)
})

test('an account with no offer is told so, and is not sent to sign in', async ({ page }) => {
  await mockSignedIn(page)
  await mockJourney(page, { ...journey, offer: null, nextAction: 'open_workspace' })
  await page.goto('/billing-terms')
  await expect(page.getByText('There is no billing offer to show for this account right now.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Continue' })).toBeVisible()
  await expect(page).toHaveURL(/\/billing-terms$/)
})

test('signed out, the billing terms page asks to sign in instead of jumping to the sign-in page', async ({ page }) => {
  await mockJourney(page, journey)
  await page.goto('/billing-terms')
  await expect(page.getByRole('heading', { name: 'Billing terms' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page).toHaveURL(/\/billing-terms$/)
})
