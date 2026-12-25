import { expect, test } from '@playwright/test'
import { mockSignedIn } from './helpers/auth'

const orgId = '507f1f77bcf86cd799439011'
const roleId = '507f1f77bcf86cd799439041'
const entry = (key, extra = {}) => ({ key, label: key, scopes: [key.endsWith('.add') ? 'none' : 'all'], enabled: true, ...extra })
const catalog = [
  entry('clients.view'), entry('clients.add'), entry('clients.edit'),
  entry('clients.delete', { enabled: false }),
  // Not part of the four-action contract: never shown on this screen.
  entry('clients.export', { scopes: [] }), entry('clients.history.view'),
  ...Object.entries({ contacts: ['view', 'add', 'edit', 'delete'], diagnostics: ['view'], inquiries: ['view', 'add', 'edit'], invoices: ['view', 'add', 'edit', 'delete'], mail: ['view', 'add', 'edit', 'delete'], master_data: ['view', 'edit'], products: ['view', 'add', 'edit', 'delete'], projects: ['view', 'add', 'edit'], sage: ['view', 'add', 'edit'], suppliers: ['view', 'add', 'edit', 'delete'] })
    .flatMap(([area, actions]) => actions.map((action) => entry(`${area}.${action}`))),
]
const savedRole = {
  id: roleId, name: 'Account manager', revision: 8, archived: false,
  grants: [{ key: 'clients.view', scope: 'all' }],
}

async function setup(page, { entries = catalog, roles = [savedRole], members = [], invitations = [] } = {}) {
  await mockSignedIn(page)
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const data = path.endsWith('/organizations')
      ? { items: [{ id: orgId, name: 'Acme Promotions', status: 'active' }], next: null }
      : path.endsWith('/permissions')
        ? { owner: true, grants: [] }
        : path.endsWith('/access')
          ? { state: 'normal', writesAllowed: true }
          : path.endsWith('/roles/catalog')
            ? { items: entries }
            : path.endsWith('/roles')
              ? { items: roles, next: null }
              : path.endsWith('/members')
                ? { items: members, next: null }
                : path.endsWith('/invitations')
                  ? { items: invitations, next: null }
                  : { items: [], next: null }
    return route.fulfill({ json: { data } })
  })
  await page.goto('/app/roles')
}

const level = (dialog, area, name) => dialog.getByRole('radiogroup', { name: `${area} access` }).getByRole('radio', { name, exact: true })
const member = (id, role = roleId) => ({ id, role: 'member', roleId: role, permissionRevision: 0, revision: 0 })

test('the list says in plain words what each role allows and who has it', async ({ page }) => {
  const archived = { id: '507f1f77bcf86cd799439042', name: 'Old role', revision: 1, archived: true, grants: [] }
  const sales = { id: '507f1f77bcf86cd799439043', name: 'Sales', revision: 2, archived: false, grants: ['inquiries.view', 'inquiries.add', 'inquiries.edit', 'suppliers.view', 'suppliers.add', 'suppliers.edit', 'suppliers.delete', 'contacts.view', 'contacts.add'].map((key) => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })) }
  await setup(page, {
    roles: [savedRole, sales, archived],
    members: [member('507f1f77bcf86cd799439051'), member('507f1f77bcf86cd799439052'), { id: '507f1f77bcf86cd799439053', role: 'owner', roleId: null }],
    invitations: [{ id: 'i1', roleId, state: 'ready' }, { id: 'i2', roleId, state: 'cancelled' }],
  })
  await expect(page.getByRole('heading', { name: 'Roles & permissions', level: 1 })).toBeVisible()
  const row = page.getByRole('row', { name: /Account manager/ })
  await expect(row).toContainText('Can only view clients.')
  await expect(row.getByRole('link', { name: '2 people, 1 invited' })).toHaveAttribute('href', '/app/team')
  const salesRow = page.getByRole('row', { name: /Sales/ })
  await expect(salesRow).toContainText('Full access to suppliers. Can view and edit leads. Contacts: view and add only.')
  await expect(salesRow).toContainText('No one yet')
  // Archived roles stay out of the way until asked for.
  await expect(page.getByText('Old role')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Show archived (1)' }).check()
  await expect(page.getByRole('row', { name: /Old role/ })).toContainText('archived')
  await expect(page.getByRole('row', { name: /Old role/ }).getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0)
})

test('create a role by picking one level per area', async ({ page }) => {
  await setup(page)
  let submitted
  await page.route(`**/organizations/${orgId}/roles`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    submitted = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { data: { ...submitted, id: roleId } } })
  })
  await page.getByRole('button', { name: 'Create role', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create role' })
  await expect(dialog.getByLabel('Role name')).toBeFocused()
  await expect(dialog.getByRole('button', { name: 'Save role', exact: true })).toBeDisabled()
  // A new role starts with nothing.
  await expect(dialog.getByText('No access to anything yet.')).toBeVisible()
  await expect(dialog.getByRole('radio', { name: 'No access', checked: true })).toHaveCount(11)
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await dialog.getByLabel('Role name').fill('Support team')
  // Areas follow the sidebar and use the app's own names.
  await expect(dialog.locator('.role-area-name strong')).toHaveText(['Leads', 'Projects', 'Invoices', 'Clients', 'Contacts', 'Suppliers', 'Products', 'SAGE catalog', 'Email', 'Reference lists', 'Diagnostics'])
  // Archive clients is switched off, so Clients offers no "Full access".
  await expect(dialog.getByRole('radiogroup', { name: 'Clients access' }).getByRole('radio')).toHaveCount(4)
  await expect(level(dialog, 'Clients', 'Full access')).toHaveCount(0)
  await expect(dialog.getByRole('radiogroup', { name: 'Leads access' }).getByRole('radio')).toHaveCount(4)
  await expect(dialog.getByRole('radiogroup', { name: 'Diagnostics access' }).getByRole('radio')).toHaveCount(2)
  await level(dialog, 'Clients', 'Can edit').check()
  await level(dialog, 'Leads', 'View only').check()
  await expect(dialog.locator('.role-summary')).toHaveText(/^Can view and edit clients\. Can only view leads\. No access to /)
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '“Support team” was saved.' })).toBeVisible()
  expect(submitted).toEqual({ name: 'Support team', grants: [
    { key: 'inquiries.view', scope: 'all' },
    { key: 'clients.view', scope: 'all' }, { key: 'clients.add', scope: 'none' }, { key: 'clients.edit', scope: 'all' },
  ] })
})

test('sensitive access is marked and confirmed before it is saved', async ({ page }) => {
  await setup(page)
  let submitted
  await page.route(`**/organizations/${orgId}/roles`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    submitted = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { data: { ...submitted, id: roleId } } })
  })
  await page.getByRole('button', { name: 'Create role', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create role' })
  await dialog.getByLabel('Role name').fill('Buyer')
  await level(dialog, 'Suppliers', 'Full access').check()
  await expect(dialog.getByText('Sensitive: can archive suppliers.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Allow sensitive actions?' })
  await expect(confirm).toContainText('This role will be able to archive suppliers.')
  await confirm.getByRole('button', { name: 'Go back' }).click()
  expect(submitted).toBeUndefined()
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await page.getByRole('dialog', { name: 'Allow sensitive actions?' }).getByRole('button', { name: 'Save role' }).click()
  await expect(dialog).toHaveCount(0)
  expect(submitted.grants.map((grant) => grant.key)).toEqual(['suppliers.view', 'suppliers.add', 'suppliers.edit', 'suppliers.delete'])
})

test('duplicate opens a filled-in copy, and a new role can start from a saved one', async ({ page }) => {
  await setup(page)
  let submitted
  await page.route(`**/organizations/${orgId}/roles`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    submitted = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { data: { ...submitted, id: roleId } } })
  })
  await page.getByRole('button', { name: 'Duplicate Account manager' }).click()
  let dialog = page.getByRole('dialog', { name: 'Create role' })
  await expect(dialog.getByLabel('Role name')).toHaveValue('Account manager copy')
  await expect(dialog.getByLabel('Start from')).toHaveText('Copy of Account manager')
  await expect(level(dialog, 'Clients', 'View only')).toBeChecked()
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(submitted).toEqual({ name: 'Account manager copy', grants: savedRole.grants })

  await page.getByRole('button', { name: 'Create role', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Create role' })
  await expect(dialog.getByLabel('Start from')).toHaveText('Blank (no access)')
  await dialog.getByLabel('Start from').click()
  await dialog.getByRole('option', { name: 'Copy of Account manager' }).click()
  await expect(dialog.getByLabel('Role name')).toHaveValue('Account manager copy')
  await expect(level(dialog, 'Clients', 'View only')).toBeChecked()
  // A name the user typed is kept when the starting point changes.
  await dialog.getByLabel('Role name').fill('Viewer')
  await dialog.getByLabel('Start from').click()
  await dialog.getByRole('option', { name: 'Blank (no access)' }).click()
  await expect(dialog.getByLabel('Role name')).toHaveValue('Viewer')
  await expect(level(dialog, 'Clients', 'No access')).toBeChecked()
})

test('deployed SAGE catalog keeps its raw keys and scopes when a level is chosen', async ({ page }) => {
  const entries = [
    { key: 'sage.catalog.view', label: 'View SAGE catalog', scopes: ['all'], enabled: true },
    { key: 'sage.catalog.import', label: 'Import SAGE products', scopes: ['all'], enabled: true },
    { key: 'sage.catalog.refresh', label: 'Refresh SAGE products', scopes: ['all'], enabled: true },
  ]
  const role = { ...savedRole, grants: [{ key: 'sage.catalog.view', scope: 'all' }, { key: 'sage.catalog.import', scope: 'all' }] }
  await setup(page, { entries, roles: [role] })
  let submitted
  await page.route(`**/roles/${roleId}`, (route) => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { data: role } })
  })
  await page.getByRole('button', { name: 'Edit Account manager' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit role' })
  // View + Add is not one of the simple levels, so the tick boxes are shown.
  await expect(level(dialog, 'SAGE catalog', 'Custom')).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Browse SAGE/ })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Add from SAGE/ })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Refresh from SAGE/ })).not.toBeChecked()
  await level(dialog, 'SAGE catalog', 'Can edit').check()
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(submitted).toEqual({ name: role.name, expectedRevision: 8, grants: entries.map((item) => ({ key: item.key, scope: 'all' })) })
})

test('saving keeps permissions this screen does not show', async ({ page }) => {
  const entries = [...catalog, entry('automations.view'), entry('automations.edit', { enabled: false }), entry('invoices.approve_payment')]
  const role = { ...savedRole, grants: [
    { key: 'automations.edit', scope: 'all' }, { key: 'automations.view', scope: 'all' },
    { key: 'clients.view', scope: 'all' }, { key: 'invoices.approve_payment', scope: 'all' },
  ] }
  await setup(page, { entries, roles: [role] })
  let submitted
  await page.route(`**/roles/${roleId}`, (route) => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { data: role } })
  })
  await page.getByRole('button', { name: 'Edit Account manager' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit role' })
  await expect(dialog.getByText('This role also has 2 other permissions that this screen does not show. Saving keeps them as they are.')).toBeVisible()
  await level(dialog, 'Clients', 'Can edit').check()
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // The switched-off one is left out because the server rejects it.
  expect(submitted).toEqual({ name: role.name, expectedRevision: 8, grants: [
    { key: 'clients.view', scope: 'all' }, { key: 'clients.add', scope: 'none' }, { key: 'clients.edit', scope: 'all' },
    { key: 'automations.view', scope: 'all' }, { key: 'invoices.approve_payment', scope: 'all' },
  ] })

  // A copy starts only with what the screen shows: nothing is granted unseen.
  let copied
  await page.route(`**/organizations/${orgId}/roles`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    copied = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { data: { ...copied, id: roleId } } })
  })
  await page.getByRole('button', { name: 'Duplicate Account manager' }).click()
  const copy = page.getByRole('dialog', { name: 'Create role' })
  await expect(copy.getByText(/does not show/)).toHaveCount(0)
  await copy.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(copy).toHaveCount(0)
  expect(copied.grants).toEqual([{ key: 'clients.view', scope: 'all' }])
})

test('needed access is offered in one click and never added unseen', async ({ page }) => {
  await setup(page, { roles: [{ ...savedRole, grants: [] }] })
  await page.getByRole('button', { name: 'Create role', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Create role' })
  await level(dialog, 'Contacts', 'View only').check()
  const contacts = dialog.getByRole('group', { name: 'Contacts' })
  await expect(contacts).toContainText('Contacts are opened from a client. Still missing: See clients.')
  await expect(level(dialog, 'Clients', 'No access')).toBeChecked()
  await contacts.getByRole('button', { name: 'Turn on' }).click()
  await expect(level(dialog, 'Clients', 'View only')).toBeChecked()
  await expect(contacts.getByRole('button', { name: 'Turn on' })).toHaveCount(0)

  // Under Custom, an action that needs View turns it on and says so.
  await level(dialog, 'Suppliers', 'Custom').check()
  const suppliers = dialog.getByRole('group', { name: 'Suppliers' })
  await suppliers.getByRole('checkbox', { name: /Edit suppliers/ }).check()
  await expect(suppliers.getByRole('checkbox', { name: /See suppliers/ })).toBeChecked()
  await expect(suppliers).toContainText('See suppliers was turned on too. The others need it.')
  await expect(suppliers.getByRole('checkbox', { name: /Archive suppliers/ })).toHaveAccessibleName(/Sensitive/)
  // Taking View away again warns, with a one-click fix.
  await suppliers.getByRole('checkbox', { name: /See suppliers/ }).uncheck()
  await expect(suppliers).toContainText('Without “See suppliers” the rest does nothing.')
  await suppliers.getByRole('button', { name: 'Turn on' }).click()
  await expect(suppliers.getByRole('checkbox', { name: /See suppliers/ })).toBeChecked()
})

test('a change that reaches several people asks first, and the list confirms the save', async ({ page }) => {
  await setup(page, { members: [member('507f1f77bcf86cd799439051'), member('507f1f77bcf86cd799439052')] })
  let submitted
  await page.route(`**/roles/${roleId}`, (route) => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { data: savedRole } })
  })
  await page.getByRole('button', { name: 'Edit Account manager' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit role' })
  await expect(dialog.getByText('2 people have this role.')).toBeVisible()
  await level(dialog, 'Leads', 'View only').check()
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Change access for 2 people?' })
  await expect(confirm).toContainText('2 people have this role and will get the change right away.')
  await confirm.getByRole('button', { name: 'Save role' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '“Account manager” was saved.' })).toBeVisible()
  expect(submitted).toEqual({ name: savedRole.name, expectedRevision: 8, grants: [{ key: 'inquiries.view', scope: 'all' }, { key: 'clients.view', scope: 'all' }] })
})

test('a role in use explains who must move first; an unused role is archived after one confirmation', async ({ page }) => {
  const unused = { id: '507f1f77bcf86cd799439043', name: 'Spare', revision: 4, archived: false, grants: [] }
  await setup(page, { roles: [savedRole, unused], members: [member('507f1f77bcf86cd799439051')] })
  const archives = []
  await page.route('**/roles/*/archive', (route) => {
    archives.push({ url: route.request().url(), body: route.request().postDataJSON() })
    return route.fulfill({ json: { data: { ...unused, archived: true } } })
  })
  await page.getByRole('button', { name: 'Archive Account manager' }).click()
  const inUse = page.getByRole('dialog', { name: 'This role is in use' })
  await expect(inUse).toContainText('1 person has this role. Give them another role on the Team page')
  await expect(inUse.getByRole('link', { name: 'Open Team' })).toHaveAttribute('href', '/app/team')
  await expect(inUse.getByRole('button', { name: 'Archive role' })).toHaveCount(0)
  await inUse.getByRole('button', { name: 'Close', exact: true }).click()
  expect(archives).toHaveLength(0)

  await page.getByRole('button', { name: 'Archive Spare' }).click()
  const dialog = page.getByRole('dialog', { name: 'Archive role' })
  await dialog.getByRole('button', { name: 'Archive role' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '“Spare” was archived.' })).toBeVisible()
  expect(archives).toHaveLength(1)
  expect(archives[0].url).toContain(`/roles/${unused.id}/archive`)
  expect(archives[0].body).toEqual({ expectedRevision: 4 })
})

test('a failed catalog disables the role buttons and one retry reloads it', async ({ page }) => {
  await setup(page)
  await expect(page.getByRole('button', { name: 'Edit Account manager' })).toBeEnabled()
  let fail = true
  let catalogRequests = 0
  await page.route('**/roles/catalog', (route) => {
    catalogRequests++
    return fail
      ? route.fulfill({ status: 500, json: { error: { message: 'Could not load permissions.' } } })
      : route.fulfill({ json: { data: { items: catalog } } })
  })
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Could not load permissions.')
  await expect(page.getByRole('button', { name: 'Create role', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Edit Account manager' })).toBeDisabled()
  fail = false
  const before = catalogRequests
  await page.getByRole('button', { name: 'Reload latest data' }).click()
  await expect(page.getByRole('button', { name: 'Create role', exact: true })).toBeEnabled()
  expect(catalogRequests).toBeGreaterThan(before)
})

test('uncertain role saves lock the draft and recover with the same payload and operation key', async ({ page }) => {
  await setup(page)
  const attempts = []
  await page.route(`**/roles/${roleId}`, (route) => {
    attempts.push({ body: route.request().postDataJSON(), key: route.request().headers()['idempotency-key'] })
    return attempts.length === 1
      ? route.fulfill({ status: 503, json: { error: { message: 'Save outcome is uncertain.' } } })
      : route.fulfill({ json: { data: savedRole } })
  })
  await page.getByRole('button', { name: 'Edit Account manager' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit role' })
  await dialog.getByRole('button', { name: 'Save role', exact: true }).click()
  await expect(dialog.getByLabel('Role name')).toBeDisabled()
  await expect(level(dialog, 'Clients', 'Can edit')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  await page.getByRole('button', { name: 'Dismiss error', exact: true }).click()
  await dialog.getByRole('button', { name: 'Retry same request' }).click()
  await expect(dialog).toHaveCount(0)
  expect(attempts).toHaveLength(2)
  expect(attempts[0].key).toBeTruthy()
  expect(attempts[1]).toEqual(attempts[0])
})

for (const [width, height] of [[375, 640], [834, 724], [834, 480], [1440, 900]]) {
  test(`the role window fits and scrolls to the last area at ${width}x${height} in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => localStorage.setItem('theme', 'light'))
    await setup(page)
    for (const mode of ['light', 'dark']) {
      if (mode === 'dark') await page.getByRole('button', { name: 'Switch to dark mode' }).click()
      await page.getByRole('button', { name: mode === 'light' ? 'Create role' : 'Edit Account manager', exact: true }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      // Measure only after the window has finished opening.
      await dialog.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
      const box = await dialog.boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.y + box.height).toBeLessThanOrEqual(height)
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      const areas = dialog.getByRole('region', { name: 'Role details' })
      expect(await areas.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`role-${mode}.png`), fullPage: true })
      const footer = dialog.locator('.dialog-footer')
      const footerBefore = await footer.boundingBox()
      await areas.hover()
      await page.mouse.wheel(0, 10000)
      const last = level(dialog, 'Diagnostics', 'View only')
      await expect(last).toBeInViewport()
      const listBox = await areas.boundingBox()
      await expect.poll(async () => {
        const lastBox = await last.boundingBox()
        return lastBox.y + lastBox.height <= listBox.y + listBox.height
      }).toBe(true)
      await last.check()
      await expect(last).toBeChecked()
      await page.screenshot({ path: testInfo.outputPath(`role-${mode}-scrolled.png`), fullPage: true })
      expect((await footer.boundingBox()).y).toBe(footerBefore.y)
      await expect(dialog.getByRole('button', { name: 'Save role', exact: true })).toBeInViewport()
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard' }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
  })
}
