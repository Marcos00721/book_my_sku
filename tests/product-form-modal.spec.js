import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

// The add and edit product windows: layout, closing with unsaved changes, and saving nothing.
const org = '507f1f77bcf86cd799439011'
const supplierId = '507f1f77bcf86cd799439022'
const productId = '507f1f77bcf86cd799439033'
const root = `/organizations/${org}`
const grants = ['products.view', 'products.add', 'products.edit', 'suppliers.view', 'suppliers.add', 'master_data.view']

const product = {
  id: productId, name: 'Travel mug', productCode: 'PRD-000002', status: 'draft', revision: 1,
  supplierId, supplier: { id: supplierId, name: 'Acme Supply', eligible: true, status: 'active' },
  supplierItemCode: 'MUG-01', category: null, categoryId: null, description: null, privateNotes: null,
  configuration: { mode: 'unresolved', dimensions: [] }, selectableVariantCount: 0, catalogSelectable: false,
  readiness: { status: 'draft', activationBlockers: [], restoreBlockers: [], warnings: [] },
}

async function setup(page, { owner, width = 1440 }) {
  const writes = []
  await page.setViewportSize({ width, height: 800 })
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const reply = data => route.fulfill({ json: { data } })
    if (request.method() !== 'GET') writes.push({ method: request.method(), path })
    if (path === '/organizations') return reply({ items: [{ id: org, name: 'Acme', status: 'active' }], next: null })
    if (path.endsWith('/permissions')) return reply({ owner, grants: grants.map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) })
    if (path === `${root}/access`) return reply({ writesAllowed: true, state: 'normal' })
    if (path.endsWith('/supplier-options')) return reply({ items: [{ id: supplierId, name: 'Acme Supply' }], next: null })
    if (path === `${root}/products/${productId}`) return reply(product)
    return reply({ items: [], next: null })
  })
  return writes
}

for (const width of [390, 1440]) {
  test(`the owner's New product window is laid out on the Products page at ${width}px`, async ({ page }) => {
    await setup(page, { owner: true, width })
    await page.goto('/app/products')
    await page.locator('.page-heading').getByRole('button', { name: 'New product' }).click()
    const dialog = page.getByRole('dialog', { name: 'New product' })
    // Its styles come with the window, not with the project page: the fields scroll, the buttons stay in view.
    await expect(dialog.getByRole('button', { name: 'Create product', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('group', { name: 'Product details' })).toBeVisible()
    const photo = dialog.getByRole('button', { name: 'Add photo' })
    const box = await photo.boundingBox()
    expect(box.width).toBeLessThan(120)
  })
}

test('Cancel asks before throwing away what was typed in New product', async ({ page }) => {
  const writes = await setup(page, { owner: true })
  await page.goto('/app/products')
  await page.locator('.page-heading').getByRole('button', { name: 'New product' }).click()
  const dialog = page.getByRole('dialog', { name: 'New product' })
  await dialog.getByLabel('Name').fill('Canvas tote')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Discard changes?', exact: true })
  await confirm.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Canvas tote')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await confirm.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('editing shows the fixed supplier, and saving nothing says so without a field error', async ({ page }) => {
  const writes = await setup(page, { owner: false })
  await page.goto(`/app/products/${productId}`)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit custom product' })
  await expect(dialog.getByRole('group', { name: 'Supplier' })).toContainText('Acme Supply')
  await expect(dialog.getByText('To change the supplier, make a copy of this product.')).toBeVisible()

  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog.getByRole('status').filter({ hasText: 'Nothing has changed yet.' })).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Product name', exact: true })).toHaveAttribute('aria-invalid', 'false')
  expect(writes).toEqual([])

  // The note goes once something is changed, and "Undo changes" puts the saved values back.
  const name = dialog.getByRole('textbox', { name: 'Product name', exact: true })
  await name.fill('Travel mug XL')
  await expect(dialog.getByText('Nothing has changed yet.')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Undo changes', exact: true }).click()
  await expect(name).toHaveValue('Travel mug')
})
