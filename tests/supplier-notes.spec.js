import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const org = '507f1f77bcf86cd799439011'
const id = '507f1f77bcf86cd799439022'
const root = `/organizations/${org}/suppliers`
const path = `${root}/${id}`

async function setup(page, { failFirstWrite = false } = {}) {
  await mockSignedIn(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('https://fonts.googleapis.com/**', route => route.abort())
  await page.route('https://fonts.gstatic.com/**', route => route.abort())
  const writes = []
  let supplier = { _id: id, name: 'QA Supplier', capabilities: ['supplier'], notesHtml: '<p>Existing <strong>notes</strong></p>', status: 'active', revision: 1 }
  await page.route('**/api/v1/**', async route => {
    const request = route.request()
    const current = new URL(request.url()).pathname.replace('/api/v1', '')
    let data = { items: [], next: null }
    expect(current).not.toContain('/notes')
    if (current === '/organizations') data = { items: [{ id: org, name: 'QA Studio', status: 'active' }], next: null }
    else if (current.endsWith('/permissions')) data = { owner: true, grants: ['suppliers.view', 'suppliers.add', 'suppliers.edit'].map(key => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
    else if (current.endsWith('/access')) data = { state: 'normal', writesAllowed: true }
    else if ((current === root && request.method() === 'POST') || (current === path && request.method() === 'PATCH')) {
      const body = request.postDataJSON()
      expect(body).not.toHaveProperty('notes')
      if ('notesHtml' in body) expect(typeof body.notesHtml).toBe('string')
      writes.push({ body, key: request.headers()['idempotency-key'] })
      if (failFirstWrite && writes.length === 1) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Please retry.' } } })
      supplier = { ...supplier, ...body, revision: request.method() === 'POST' ? 0 : supplier.revision + 1 }
      data = supplier
    } else if (current === path) data = supplier
    await route.fulfill({ json: { data } })
  })
  return writes
}

test('supplier notes create, load, edit and clear through the parent API', async ({ page }) => {
  const writes = await setup(page)
  await page.goto('/app/suppliers')
  await page.locator('.page-heading').getByRole('button', { name: 'Create', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Business name', exact: true }).fill('New supplier')
  const notes = dialog.getByRole('textbox', { name: 'Notes', exact: true })
  await notes.fill('Supplier briefing')
  await notes.press('ControlOrMeta+a')
  await dialog.getByRole('button', { name: 'Bold', exact: true }).click()
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page).toHaveURL(`/app/suppliers/${id}`)
  await expect(page.locator('.rich-text strong')).toHaveText('Supplier briefing')
  expect(writes[0].body).toEqual({ name: 'New supplier', capabilities: ['supplier'], notesHtml: '<p><strong>Supplier briefing</strong></p>' })

  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  await expect(notes.locator('strong')).toHaveText('Supplier briefing')
  await dialog.getByRole('textbox', { name: 'Account number', exact: true }).fill('ABC')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes[1].body).toEqual({ accountNumber: 'ABC', expectedRevision: 0 })

  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  await notes.fill('')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes[2].body).toEqual({ notesHtml: '', expectedRevision: 1 })
  await expect(page.getByText('No notes yet.', { exact: true })).toBeVisible()
})

test('supplier notes retry keeps the original request and UUID', async ({ page }) => {
  const writes = await setup(page, { failFirstWrite: true })
  await page.goto(`/app/suppliers/${id}`)
  await page.getByRole('button', { name: 'Edit details', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Notes', exact: true }).fill('Updated notes')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  await dialog.getByRole('button', { name: 'Retry same request', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
  expect(writes[0].key).toMatch(/^[a-f\d-]{36}$/i)
  await expect(page.locator('.rich-text')).toContainText('Updated notes')
})
