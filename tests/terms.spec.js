import { expect, test } from '@playwright/test'

test('the contents follow the reading position and jump to a section', async ({ page }) => {
  await page.goto('/terms')
  await expect(page.getByRole('heading', { level: 1, name: 'Terms and Conditions', exact: true })).toBeVisible()
  const contents = page.getByRole('navigation', { name: 'On this page' })
  await expect(contents.getByRole('link', { name: /Agreement to these terms/ })).toHaveAttribute('aria-current', 'location')
  await contents.getByRole('link', { name: /Subscription and payment/ }).click()
  await expect(page).toHaveURL('/terms#billing')
  await expect(page.getByRole('heading', { level: 2, name: /Subscription and payment/ })).toBeInViewport()
  await expect(contents.getByRole('link', { name: /Subscription and payment/ })).toHaveAttribute('aria-current', 'location')
  // The contents stay in view while the text scrolls.
  await expect(contents.getByRole('link', { name: /Agreement to these terms/ })).toBeInViewport()
  // A short section near the end stays marked after it is picked.
  await contents.getByRole('link', { name: /Changes to these terms/ }).click()
  await expect(contents.getByRole('link', { name: /Changes to these terms/ })).toHaveAttribute('aria-current', 'location')
  await expect(contents.locator('[aria-current]')).toHaveCount(1)
})

test('a link to a section opens at that section', async ({ page }) => {
  await page.goto('/terms#liability')
  await expect(page.getByRole('heading', { level: 2, name: /Limit of liability/ })).toBeInViewport()
})

test('the theme switch works on the terms page and the choice is kept', async ({ page }) => {
  await page.goto('/terms')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)
  // Sign-in screens stay light.
  await page.goto('/login')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('on a phone the contents are a bar that opens and closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/terms')
  const contents = page.getByRole('navigation', { name: 'On this page' })
  const bar = contents.getByRole('button', { name: /On this page/ })
  await expect(bar).toHaveAttribute('aria-expanded', 'false')
  await expect(contents.getByRole('link', { name: /Your data/ })).toBeHidden()
  await bar.click()
  await contents.getByRole('link', { name: /Your data/ }).click()
  await expect(bar).toHaveAttribute('aria-expanded', 'false')
  await expect(bar).toContainText('7. Your data')
  await expect(page.getByRole('heading', { level: 2, name: /Your data/ })).toBeInViewport()
  await expect(bar).toBeInViewport()
  // Nothing is wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
