import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const clientId = '507f1f77bcf86cd799439021'
const root = `/organizations/${org}/clients/${clientId}`

async function workspace(page, view = true) {
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const data =
      path === '/organizations'
        ? {
            items: [
              { id: org, name: 'QA Workspace', status: 'active', owner: false },
            ],
            next: null,
          }
        : path.endsWith('/permissions')
          ? {
              owner: false,
              organizationId: org,
              grants: [
                ...(view
                  ? [{ key: 'clients.view', scope: 'all' }]
                  : []),
              ],
            }
          : path.endsWith('/access')
            ? { state: 'normal', writesAllowed: true }
            : path === root
              ? { _id: clientId, name: 'BookMySKU QA Client', __v: 0 }
              : { items: [], next: null }
    await route.fulfill({ json: { data } })
  })
}

const event = {
  id: '507f1f77bcf86cd799439051',
  action: 'client.renamed',
  origin: 'api',
  actor: {
    id: '507f1f77bcf86cd799439061',
    label: 'QA Tester · actor-id',
    membershipStatus: 'current',
  },
  entity: { type: 'client', id: clientId },
  occurredAt: '2026-10-28T10:00:00Z',
  beforeRevision: 0,
  afterRevision: 1,
  changes: [
    {
      field: 'name',
      before: 'Old client',
      after: '<img src=x onerror=alert(1)>',
    },
  ],
}

test('history opens in a window, renders protected actor and changes as text, follows opaque cursors and clears on denial', async ({
  page,
}) => {
  await workspace(page)
  const seen = []
  let denied = false
  await page.route(`**${root}/activity?**`, async (route) => {
    const url = new URL(route.request().url())
    seen.push(Object.fromEntries(url.searchParams))
    expect(route.request().headers().authorization).toBe(
      'Bearer registration-access-token',
    )
    if (denied)
      return route.fulfill({
        status: 403,
        json: {
          error: {
            code: 'PERMISSION_DENIED',
            message: 'Permission is unavailable',
          },
        },
      })
    const second = url.searchParams.has('after')
    await route.fulfill({
      json: {
        data: {
          coverageStartedAt: '2026-10-24T00:00:00Z',
          items: [
            second
              ? {
                  ...event,
                  id: 'second-event',
                  actor: {
                    ...event.actor,
                    label: 'Former member · actor-id',
                    membershipStatus: 'former',
                  },
                  changes: [],
                }
              : event,
          ],
          next: second ? null : 'opaque_cursor_123',
        },
      },
    })
  })
  await page.goto(`/app/clients/${clientId}`)
  // History is a window, like on a product: there is no Activity tab.
  await expect(page.getByRole('tab', { name: 'Activity', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'History' })
  await expect(
    history.getByText('Detailed history unavailable before', { exact: false }),
  ).toBeVisible()
  // Each entry names the part that changed.
  await expect(history.getByRole('heading', { name: 'Client renamed', exact: true })).toBeVisible()
  await expect(
    history.getByText(/QA Tester.*actor-id/),
  ).toBeVisible()
  await history.getByText('View changes', { exact: true }).click()
  await expect(
    history.getByText('<img src=x onerror=alert(1)>', { exact: true }),
  ).toBeVisible()
  await expect(history.locator('article img')).toHaveCount(0)
  await history.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(
    history.getByText(/Former member.*actor-id/),
  ).toBeVisible()
  expect(seen.at(-1)).toEqual({ limit: '25', after: 'opaque_cursor_123' })
  await history.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(
    history.getByText(/QA Tester.*actor-id/),
  ).toBeVisible()
  denied = true
  await history.getByRole('button', { name: 'Refresh history' }).click()
  await expect(page.getByRole('alert')).toContainText('PERMISSION_DENIED')
  await expect(
    history.getByText(/QA Tester.*actor-id/),
  ).toHaveCount(0)
})

test('members without Clients View do not request client details or activity', async ({
  page,
}) => {
  await workspace(page, false)
  let requests = 0
  await page.route(`**${root}/activity**`, (route) => {
    requests++
    return route.abort()
  })
  await page.goto(`/app/clients/${clientId}`)
  await expect(
    page.getByRole('heading', { name: 'Access is limited', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'History', exact: true }),
  ).toHaveCount(0)
  expect(requests).toBe(0)
})
