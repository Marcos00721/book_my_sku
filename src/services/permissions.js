export const permissionActions = ['view', 'add', 'edit', 'delete']
export const permissionLabels = { view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete' }
const moduleActions = {
  clients: permissionActions,
  contacts: permissionActions,
  suppliers: permissionActions,
  products: permissionActions,
  mail: permissionActions,
  inquiries: ['view', 'add', 'edit'],
  projects: ['view', 'add', 'edit'],
  invoices: permissionActions,
  sage: ['view', 'add', 'edit'],
  // Edit lets a member manage lead sources; the other reference lists stay owner-only.
  master_data: ['view', 'edit'],
  diagnostics: ['view'],
}

// Staging's earlier contract names these creation grants `.create`. Keep the
// compatibility boundary on explicit server grants; the app still uses `.add`.
const creationGrantAliases = Object.freeze({
  'clients.create': 'clients.add',
  'contacts.create': 'contacts.add',
  'suppliers.create': 'suppliers.add',
  'products.create': 'products.add',
  'inquiries.create': 'inquiries.add',
  'projects.create': 'projects.add',
})

// The deployed SAGE contract uses three catalog capabilities, all scoped to
// `all`. Translate effective grants for UI checks, but preserve catalog keys and
// scopes in role/admin writes so the serving backend receives its own contract.
const sageGrantAliases = Object.freeze({
  'sage.catalog.view': 'sage.view',
  'sage.catalog.import': 'sage.add',
  'sage.catalog.refresh': 'sage.edit',
})

export function modulePermissionAction(key) {
  if (Object.hasOwn(sageGrantAliases, key)) return sageGrantAliases[key].split('.')[1]
  return isModulePermission(key) ? key.split('.')[1] : null
}

function effectiveGrant({ key, scope }) {
  if (Object.hasOwn(sageGrantAliases, key) && scope === 'all') {
    const canonical = sageGrantAliases[key]
    return { key: canonical, scope: canonical.endsWith('.add') ? 'none' : 'all' }
  }
  return { key: Object.hasOwn(creationGrantAliases, key) ? creationGrantAliases[key] : key, scope }
}

// Permission names and scopes come from the backend's four-action contract.
export function isModulePermission(key) {
  if (typeof key !== 'string') return false
  const [module, action, extra] = key.split('.')
  return Boolean(Object.hasOwn(moduleActions, module) && moduleActions[module].includes(action) && extra === undefined)
}

export function modulePermissionCatalog(items = []) {
  return items.filter(({ key }) => modulePermissionAction(key)).map((entry) => ({
    ...entry,
    scopes: (entry.scopes || []).filter((scope) => scope === (Object.hasOwn(sageGrantAliases, entry.key) ? 'all' : entry.key.endsWith('.add') ? 'none' : 'all')),
  })).sort((a, b) => a.key.split('.')[0].localeCompare(b.key.split('.')[0]) ||
    permissionActions.indexOf(modulePermissionAction(a.key)) - permissionActions.indexOf(modulePermissionAction(b.key)))
}

// The View grants each backend report checks (see the backend's docs/*-report*-api.md).
// A report is only offered when every grant is present, so it never opens on a 403.
const salesView = ['projects.view', 'products.view', 'master_data.view', 'clients.view']
export const reportRequirements = Object.freeze({
  inquiries: ['inquiries.view'],
  quotes: [...salesView, 'contacts.view'],
  'sales-orders': salesView,
  'client-commercial': salesView,
  'product-decoration-sales': salesView,
  invoices: ['projects.view', 'clients.view', 'invoices.view', 'contacts.view'],
  projects: ['projects.view'],
  'purchase-orders': [...salesView, 'suppliers.view'],
  fulfillment: [...salesView, 'suppliers.view'],
})

const routeModules = {
  leads: 'inquiries',
  projects: 'projects',
  clients: 'clients',
  suppliers: 'suppliers',
  products: 'products',
  'master-data': 'master_data',
}

// One policy for navigation, direct URLs, tabs and actions. Owner status never
// substitutes for an enabled grant; the server returns owners' effective grants.
export function createWorkspacePermissions(permissions, access) {
  const grants = new Set((permissions?.grants || [])
    .map(effectiveGrant)
    .filter(({ key, scope }) => isModulePermission(key) && scope === (key.endsWith('.add') ? 'none' : 'all'))
    .map(({ key }) => key))
  const owner = permissions?.owner === true
  const can = (key) => grants.has(key) && (!key.startsWith('contacts.') || grants.has('clients.view'))
  const canWrite = (key) => can(key) && !key.endsWith('.view') && access?.writesAllowed === true
  function canVisit(pathname) {
    try { pathname = decodeURIComponent(pathname) } catch { return false }
    pathname = pathname.replace(/\/+$/, '')
    if (/^\/organizations\/[^/]+\/inquiries\/[^/]+\/?$/.test(pathname)) return can('inquiries.view')
    const [, app, section, ...parts] = pathname.split('/')
    if (app !== 'app') return false
    if (!section) return true
    if (['team', 'roles', 'billing'].includes(section)) return owner
    if (section === 'integrations') {
      // SAGE and Stripe are workspace connections (owners). Email accounts are personal.
      if (parts.length === 0) return owner || can('mail.view')
      if (parts.length === 1 && (parts[0] === 'sage' || parts[0] === 'stripe')) return owner
      if (parts[0] === 'stripe' && parts.length === 2 && parts[1] === 'callback') return owner
      return parts[0] === 'email' && (parts.length === 1 || (parts.length === 2 && parts[1] === 'complete')) && can('mail.view')
    }
    if (section === 'invoice-payments') {
      return parts.length === 1 && (parts[0] === 'success' || parts[0] === 'cancel') && can('invoices.view')
    }
    if (section === 'products' && parts[0] === 'sage') return parts.length === 1 && can('products.view') && can('sage.view')
    if (section === 'reports') {
      const allowed = (id) => Object.hasOwn(reportRequirements, id) && reportRequirements[id].every(can)
      if (parts.length === 0) return Object.keys(reportRequirements).some(allowed)
      return parts.length === 1 && allowed(parts[0])
    }
    if (section === 'decoration-matrices') return owner && can('master_data.view')
    const module = routeModules[section]
    if (!module || !can(`${module}.view`)) return false
    return parts.at(-1) !== 'edit' || canWrite(`${module}.edit`)
  }
  return { can, canWrite, canVisit, canViewCosts: owner && can('products.view') }
}
