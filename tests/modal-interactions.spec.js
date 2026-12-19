import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const id = '507f1f77bcf86cd799439022'

async function setup(page, mode) {
  await mockSignedIn(page)
  await page.addInitScript(theme => localStorage.setItem('theme', theme), mode)
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  const supplier = { _id: id, name: 'QA Supplier', supplierCode: 'SUP-000001', capabilities: ['supplier'], status: 'active', revision: 1 }
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    let data = { items: [], next: null }
    if (path === '/organizations') data = { items: [{ id: org, name: 'QA Studio', status: 'active' }] }
    else if (path.endsWith('/permissions')) data = { owner: true, grants: ['suppliers.view', 'suppliers.add', 'suppliers.edit'].map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
    else if (path.endsWith('/access')) data = { state: 'normal', writesAllowed: true }
    else if (path === `/organizations/${org}/suppliers`) {
      if (request.method() === 'POST') {
        writes.push(request.postDataJSON())
        data = { ...supplier, ...writes.at(-1) }
      } else data = { items: [supplier], next: null }
    } else if (path === `/organizations/${org}/suppliers/${id}`) data = supplier
    return route.fulfill({ json: { data } })
  })
  return writes
}

for (const mode of ['light', 'dark']) {
  for (const width of [390, 1920]) {
    test(`supplier modal click targets in ${mode} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 })
      const writes = await setup(page, mode)
      await page.goto('/app/suppliers')
      await expect(page.getByText('QA Supplier', { exact: true })).toBeVisible()
      await page.locator('.panel').hover()
      await page.screenshot({ path: testInfo.outputPath('listing.png') })
      await page.locator('.page-heading').getByRole('button', { name: 'Add supplier', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Add supplier', exact: true })
      await expect(dialog).toBeVisible()
      await expect.poll(() => dialog.evaluate(node => node.getAnimations().length)).toBe(0)
      await page.screenshot({ path: testInfo.outputPath('modal.png') })

      // Screen positions must hit the visible controls, including after hover.
      for (const name of ['Close dialog', 'Cancel', 'Add supplier']) {
        const button = dialog.getByRole('button', { name, exact: true })
        await button.scrollIntoViewIfNeeded()
        await expect.poll(() => button.evaluate(node => {
          const rect = node.getBoundingClientRect()
          return [0.2, 0.5, 0.8].every(fraction => node.contains(document.elementFromPoint(
            rect.left + rect.width * fraction, rect.top + rect.height / 2,
          )))
        })).toBe(true)
      }

      // Empty footer and dialog padding must not submit or dismiss the form.
      const footer = dialog.locator('.dialog-footer')
      await footer.click({ position: { x: 1, y: 1 } })
      await expect(dialog).toBeVisible()
      const bounds = await dialog.boundingBox()
      await page.mouse.click(bounds.x + 2, bounds.y + 2)
      await expect(dialog).toBeVisible()
      expect(writes).toEqual([])

      // A drag that starts inside is not a backdrop click.
      await page.mouse.move(bounds.x + 2, bounds.y + 2)
      await page.mouse.down()
      await page.mouse.move(2, 100)
      await page.mouse.up()
      await expect(dialog).toBeVisible()
      await page.mouse.click(2, 100)
      await expect(dialog).toHaveCount(0)
      await page.locator('.page-heading').getByRole('button', { name: 'Add supplier', exact: true }).click()

      await dialog.getByRole('textbox', { name: 'Business name', exact: true }).fill('New supplier')
      await dialog.locator('.dialog-footer').click({ position: { x: 1, y: 1 } })
      expect(writes).toEqual([])
      await page.mouse.click(2, 100)
      const confirm = page.getByRole('dialog', { name: 'Discard changes?', exact: true })
      await expect(confirm).toBeVisible()
      await expect.poll(() => confirm.evaluate(node => node.getAnimations().length)).toBe(0)
      const confirmBounds = await confirm.boundingBox()
      await page.mouse.click(confirmBounds.x + 2, confirmBounds.y + 2)
      await expect(confirm).toBeVisible()
      await confirm.getByRole('button', { name: 'Keep editing', exact: true }).click()
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('textbox', { name: 'Business name', exact: true })).toHaveValue('New supplier')
      await dialog.getByRole('button', { name: 'Business capabilities', exact: true }).click()
      await page.getByRole('option', { name: 'Decorates products', exact: true }).click()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeVisible()
      expect(writes).toEqual([])
      await dialog.getByRole('button', { name: 'Add supplier', exact: true }).click()
      await expect(page).toHaveURL(`/app/suppliers/${id}`)
      expect(writes).toHaveLength(1)
    })
  }
}
