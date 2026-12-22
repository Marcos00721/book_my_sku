import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkspacePermissions, isModulePermission, modulePermissionAction, modulePermissionCatalog } from '../src/services/permissions.js'

const policy = (keys = [], options = {}) => createWorkspacePermissions({
  owner: options.owner === true,
  grants: keys.map((key) => ({ key, scope: key.endsWith('.add') ? 'none' : 'all' })),
}, { writesAllowed: options.writesAllowed !== false })

test('SAGE catalog and integration routes enforce distinct workspace authorities', () => {
  const member = policy(['products.view', 'sage.view'])
  assert.equal(member.canVisit('/app/products/sage'), true)
  assert.equal(member.canVisit('/app/integrations'), false)
  assert.equal(member.canVisit('/app/integrations/sage'), false)
  assert.equal(policy(['products.view'], { owner: true }).canVisit('/app/products/sage'), false)
  assert.equal(policy(['sage.view']).canVisit('/app/products/sage'), false)
  assert.equal(policy([], { owner: true }).canVisit('/app/integrations/sage'), true)
  assert.equal(policy([], { owner: true }).canVisit('/app/integrations/email'), false)
  assert.equal(member.canVisit('/app/products/sage/unknown'), false)
})

test('email integration is personal: Mail View opens Integrations → Email but never SAGE', () => {
  const mailer = policy(['mail.view'])
  assert.equal(mailer.canVisit('/app/integrations'), true)
  assert.equal(mailer.canVisit('/app/integrations/email'), true)
  assert.equal(mailer.canVisit('/app/integrations/email/complete'), true)
  assert.equal(mailer.canVisit('/app/integrations/sage'), false)
  assert.equal(mailer.canVisit('/app/integrations/email/other'), false)
  assert.equal(mailer.canVisit('/app/integrations/sage/complete'), false)
  assert.equal(policy([], { owner: true }).canVisit('/app/integrations'), true)
  assert.equal(policy([], { owner: true }).canVisit('/app/integrations/stripe'), true)
  assert.equal(policy([], { owner: true }).canVisit('/app/integrations/stripe/callback'), true)
  assert.equal(mailer.canVisit('/app/integrations/stripe'), false)
  assert.equal(mailer.canVisit('/app/integrations/stripe/callback'), false)
  assert.equal(policy(['invoices.view']).canVisit('/app/invoice-payments/success'), true)
  assert.equal(policy(['invoices.view']).canVisit('/app/invoice-payments/cancel'), true)
  assert.equal(policy(['invoices.view']).canVisit('/app/invoice-payments/other'), false)
  assert.equal(mailer.canVisit('/app/invoice-payments/success'), false)
})

test('deployed SAGE catalog grants authorize only their exact action and supported scope', () => {
  for (const owner of [false, true]) {
    const response = { owner, grants: [
      { key: 'products.view', scope: 'all' },
      { key: 'sage.catalog.view', scope: 'all' },
    ] }
    const before = structuredClone(response)
    const viewer = createWorkspacePermissions(response, { writesAllowed: true })
    assert.equal(viewer.canVisit('/app/products/sage'), true)
    assert.equal(viewer.can('sage.view'), true)
    assert.equal(viewer.can('sage.add'), false)
    assert.equal(viewer.can('sage.edit'), false)
    assert.deepEqual(response, before)
    assert.equal(createWorkspacePermissions({ owner, grants: [{ key: 'products.view', scope: 'all' }] }).canVisit('/app/products/sage'), false)
    assert.equal(createWorkspacePermissions({ owner, grants: [{ key: 'sage.catalog.view', scope: 'all' }] }).canVisit('/app/products/sage'), false)
    for (const [key, action] of [['sage.catalog.view', 'view'], ['sage.catalog.import', 'add'], ['sage.catalog.refresh', 'edit']]) {
      const rights = createWorkspacePermissions({ owner, grants: [{ key, scope: 'all' }] }, { writesAllowed: true })
      for (const target of ['view', 'add', 'edit']) assert.equal(rights.can(`sage.${target}`), target === action)
      assert.equal(rights.can('products.add'), false)
      assert.equal(rights.can('products.edit'), false)
      const paused = createWorkspacePermissions({ owner, grants: [{ key, scope: 'all' }] }, { writesAllowed: false })
      assert.equal(paused.canWrite(`sage.${action}`), false)
      for (const scope of ['none', 'assigned', undefined]) {
        assert.equal(createWorkspacePermissions({ owner, grants: [{ key, scope }] }).can(`sage.${action}`), false)
      }
    }
  }
})

test('deployed SAGE catalog entries keep their raw save keys, scopes and disabled state', () => {
  const raw = [
    { key: 'sage.catalog.refresh', label: 'Refresh SAGE', scopes: ['all', 'assigned'], enabled: false },
    { key: 'sage.catalog.import', label: 'Import SAGE', scopes: ['all', 'none'], enabled: true },
    { key: 'sage.catalog.view', label: 'View SAGE', scopes: ['all'], enabled: true },
    { key: 'sage.catalog.delete', scopes: ['all'], enabled: true },
  ]
  const before = structuredClone(raw)
  const entries = modulePermissionCatalog(raw)
  assert.deepEqual(entries.map(entry => entry.key), ['sage.catalog.view', 'sage.catalog.import', 'sage.catalog.refresh'])
  assert.deepEqual(entries.map(entry => entry.scopes), [['all'], ['all'], ['all']])
  assert.deepEqual(entries.map(entry => modulePermissionAction(entry.key)), ['view', 'add', 'edit'])
  assert.equal(entries[2].enabled, false)
  assert.deepEqual(raw, before)
})

test('only current four-action keys and scopes grant access, including for owners', () => {
  for (const key of ['clients.create', 'clients.history.view', 'products.pricing.cost', 'inquiries.delete', 'pricing.edit', 'constructor.edit']) {
    assert.equal(isModulePermission(key), false)
    assert.equal(policy([key], { owner: true }).can(key), false)
  }
  assert.equal(policy([], { owner: true }).can('clients.view'), false)
  assert.equal(createWorkspacePermissions({ grants: [{ key: 'clients.add', scope: 'all' }] }).can('clients.add'), false)
  assert.equal(createWorkspacePermissions({ grants: [{ key: 'clients.view', scope: 'assigned' }] }).can('clients.view'), false)
})

test('view, add, edit and delete are independent; paused billing keeps reads', () => {
  const rights = policy(['clients.view', 'clients.add', 'clients.delete'])
  assert.equal(rights.can('clients.edit'), false)
  assert.equal(rights.canWrite('clients.add'), true)
  assert.equal(rights.canWrite('clients.delete'), true)
  assert.equal(rights.canWrite('clients.view'), false)
  const paused = policy(['clients.view', 'clients.edit'], { writesAllowed: false })
  assert.equal(paused.canVisit('/app/clients'), true)
  assert.equal(paused.canWrite('clients.edit'), false)
  assert.equal(paused.canVisit('/app/clients/record/edit/'), false)
})

test('sidebar and direct routes share module, edit and owner requirements', () => {
  const viewer = policy(['clients.view'])
  assert.equal(viewer.canVisit('/app/clients/record'), true)
  assert.equal(viewer.canVisit('/app/clients/record/edit'), false)
  assert.equal(viewer.canVisit('/app/clients/record/%65dit/'), false)
  for (const path of ['/app/suppliers', '/app/team', '/app/roles', '/app/billing', '/app/decoration-matrices']) {
    assert.equal(viewer.canVisit(path), false)
  }
  assert.equal(policy(['clients.edit']).canVisit('/app/clients'), false)
  assert.equal(policy(['inquiries.view']).canVisit('/organizations/org/inquiries/record'), true)
  assert.equal(policy().canVisit('/organizations/org/inquiries/record'), false)
  assert.equal(policy(['master_data.view'], { owner: true }).canVisit('/app/decoration-matrices'), true)
})

test('Contacts require Clients View and costs require current ownership and Products View', () => {
  assert.equal(policy(['contacts.view', 'contacts.add']).can('contacts.view'), false)
  assert.equal(policy(['clients.view', 'contacts.view']).can('contacts.view'), true)
  assert.equal(policy(['products.view', 'products.edit', 'products.pricing.cost']).canViewCosts, false)
  assert.equal(policy(['products.view'], { owner: true }).canViewCosts, true)
  assert.equal(policy([], { owner: true }).canViewCosts, false)
})

test('Projects routes require their own View grant and supported actions remain independent', () => {
  const viewer = policy(['projects.view'])
  assert.equal(viewer.canVisit('/app/projects'), true)
  assert.equal(viewer.canVisit('/app/projects/PRJ-0123ABCD'), true)
  assert.equal(viewer.canWrite('projects.add'), false)
  assert.equal(policy(['projects.add']).canVisit('/app/projects'), false)
  assert.equal(policy(['inquiries.view'], { owner: true }).canVisit('/app/projects'), false)
  assert.equal(policy(['projects.view'], { writesAllowed: false }).canVisit('/app/projects'), true)
  assert.equal(isModulePermission('projects.delete'), false)
})

test('explicit staging create grants authorize only the matching Add action with none scope', () => {
  for (const owner of [false, true]) {
    for (const module of ['clients', 'contacts', 'suppliers', 'products', 'inquiries', 'projects']) {
      const response = { owner, grants: [
        { key: `${module}.create`, scope: 'none' },
        ...(module === 'contacts' ? [{ key: 'clients.view', scope: 'all' }] : []),
      ] }
      const before = structuredClone(response)
      const rights = createWorkspacePermissions(response, { writesAllowed: true })
      assert.equal(rights.can(`${module}.add`), true)
      assert.equal(rights.canWrite(`${module}.add`), true)
      for (const action of ['view', 'edit', 'delete', 'create']) assert.equal(rights.can(`${module}.${action}`), false)
      assert.deepEqual(response, before)
      const paused = createWorkspacePermissions(response, { writesAllowed: false })
      assert.equal(paused.can(`${module}.add`), true)
      assert.equal(paused.canWrite(`${module}.add`), false)
      for (const scope of ['all', 'assigned', undefined]) {
        assert.equal(createWorkspacePermissions({ owner, grants: [{ key: `${module}.create`, scope }] }).can(`${module}.add`), false)
      }
    }
  }
})

test('creation compatibility keeps owner, contact-parent and unsupported-module restrictions', () => {
  assert.equal(createWorkspacePermissions({ owner: true, grants: [] }).can('projects.add'), false)
  assert.equal(createWorkspacePermissions({ grants: [{ key: 'contacts.create', scope: 'none' }] }).can('contacts.add'), false)
  for (const key of ['mail.create', 'sage.create', 'constructor', 'toString', 'projects.assign', 'inquiries.stage']) {
    const rights = createWorkspacePermissions({ owner: true, grants: [{ key, scope: 'none' }] }, { writesAllowed: true })
    assert.equal(rights.can(key), false)
    assert.equal(rights.can('projects.add'), false)
    assert.equal(rights.can('mail.add'), false)
    assert.equal(rights.can('sage.add'), false)
  }
})

test('role catalog removes obsolete actions and scopes and orders the four actions', () => {
  const entries = modulePermissionCatalog([
    { key: 'clients.delete', scopes: ['all'] },
    { key: 'clients.create', scopes: ['none'] },
    { key: 'clients.edit', scopes: ['assigned', 'all'] },
    { key: 'clients.view', scopes: ['all'] },
    { key: 'clients.add', scopes: ['none', 'all'] },
    { key: 'clients.history.view', scopes: ['all'] },
  ])
  assert.deepEqual(entries.map(({ key }) => key), ['clients.view', 'clients.add', 'clients.edit', 'clients.delete'])
  assert.deepEqual(entries.map(({ scopes }) => scopes), [['all'], ['none'], ['all'], ['all']])
})

test('reports open only with every View grant their backend report checks', () => {
  const sales = ['projects.view', 'products.view', 'master_data.view', 'clients.view']
  const leads = policy(['inquiries.view'])
  assert.equal(leads.canVisit('/app/reports'), true)
  assert.equal(leads.canVisit('/app/reports/inquiries'), true)
  assert.equal(leads.canVisit('/app/reports/projects'), false)
  assert.equal(policy(['clients.view']).canVisit('/app/reports'), false)
  assert.equal(policy([], { owner: true }).canVisit('/app/reports'), false)
  const seller = policy(sales)
  assert.equal(seller.canVisit('/app/reports/sales-orders'), true)
  assert.equal(seller.canVisit('/app/reports/client-commercial'), true)
  assert.equal(seller.canVisit('/app/reports/quotes'), false)
  assert.equal(policy([...sales, 'contacts.view']).canVisit('/app/reports/quotes'), true)
  assert.equal(seller.canVisit('/app/reports/purchase-orders'), false)
  assert.equal(policy([...sales, 'suppliers.view']).canVisit('/app/reports/fulfillment'), true)
  assert.equal(policy(['projects.view', 'clients.view', 'invoices.view']).canVisit('/app/reports/invoices'), false)
  assert.equal(policy(['projects.view', 'clients.view', 'invoices.view', 'contacts.view']).canVisit('/app/reports/invoices'), true)
  assert.equal(seller.canVisit('/app/reports/unknown'), false)
  assert.equal(seller.canVisit('/app/reports/sales-orders/extra'), false)
})
