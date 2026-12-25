import { modulePermissionAction, permissionActions } from './permissions'

// Words shown on the Roles screen. Permission keys, scopes and access checks
// live in permissions.js and are never changed here.

/** Areas in the order of the sidebar. `noun` is used inside sentences. */
export const roleModules = [
  { id: 'inquiries', title: 'Leads', noun: 'leads', hint: 'New requests from customers' },
  { id: 'projects', title: 'Projects', noun: 'projects', hint: 'Quotes, orders and purchasing' },
  { id: 'invoices', title: 'Invoices', noun: 'invoices', hint: 'Bills sent to clients' },
  { id: 'clients', title: 'Clients', noun: 'clients', hint: 'Companies you sell to' },
  { id: 'contacts', title: 'Contacts', noun: 'contacts', hint: 'People at each client' },
  { id: 'suppliers', title: 'Suppliers', noun: 'suppliers', hint: 'Companies you buy from' },
  { id: 'products', title: 'Products', noun: 'products', hint: 'Your catalog and selling prices' },
  { id: 'sage', title: 'SAGE catalog', noun: 'the SAGE catalog', hint: 'Products brought in from SAGE' },
  { id: 'mail', title: 'Email', noun: 'email', hint: 'Emails written from projects' },
  { id: 'master_data', title: 'Reference lists', noun: 'reference lists', hint: 'Dropdown values used across records' },
  { id: 'diagnostics', title: 'Diagnostics', noun: 'diagnostics', hint: 'Technical status information' },
]

/** `module.action` → [label, one-line description]. */
export const permissionText = {
  'inquiries.view': ['See leads', 'Open the Leads list and each lead'],
  'inquiries.add': ['Add leads', 'Create a lead by hand'],
  'inquiries.edit': ['Edit and assign leads', 'Change a lead, set its owner and stage, turn it into a project'],
  'projects.view': ['See projects', 'Open projects and their history'],
  'projects.add': ['Start projects', 'Create a project for a client'],
  'projects.edit': ['Work on projects', 'Edit, assign the team, build quotes and orders'],
  'invoices.view': ['See invoices', 'View the invoices on a project'],
  'invoices.add': ['Create invoices', 'Start an invoice for an order'],
  'invoices.edit': ['Edit and issue invoices', 'Change, prepare and issue invoices'],
  'invoices.delete': ['Delete draft invoices', 'Remove an invoice that was not issued'],
  'clients.view': ['See clients', 'Open the client list and profiles'],
  'clients.add': ['Add clients', 'Create clients and their addresses'],
  'clients.edit': ['Edit clients', 'Change details and restore archived clients'],
  'clients.delete': ['Archive clients', 'Hide a client from the lists'],
  'contacts.view': ['See contacts', 'See the people at a client'],
  'contacts.add': ['Add contacts', 'Add a person to a client'],
  'contacts.edit': ['Edit contacts', 'Change a contact'],
  'contacts.delete': ['Remove contacts', 'Archive a contact'],
  'suppliers.view': ['See suppliers', 'Open suppliers, their addresses and contacts'],
  'suppliers.add': ['Add suppliers', 'Create suppliers, addresses and contacts'],
  'suppliers.edit': ['Edit suppliers', 'Change details, restore and import'],
  'suppliers.delete': ['Archive suppliers', 'Archive a supplier or remove its addresses and contacts'],
  'products.view': ['See products', 'Products and selling prices. Costs stay with the owner'],
  'products.add': ['Add products', 'Create or copy a product. The owner sets the prices'],
  'products.edit': ['Edit products', 'Details, photos and mockups'],
  'products.delete': ['Archive products', 'Hide a product from the catalog'],
  'sage.view': ['Browse SAGE', 'Search the SAGE catalog'],
  'sage.add': ['Add from SAGE', 'Finish a product brought in from SAGE'],
  'sage.edit': ['Refresh from SAGE', 'Update a product from SAGE'],
  'mail.view': ['See email', 'The Email tab on projects and their own email account'],
  'mail.add': ['Write email', 'Connect an email account and write emails'],
  'mail.edit': ['Edit email drafts', 'Change drafts and the email connection'],
  'mail.delete': ['Remove email', 'Disconnect an account, delete drafts, cancel queued email'],
  'master_data.view': ['See reference lists', 'Needed for quotes, orders, invoices and most reports'],
  'master_data.edit': ['Edit lead sources and supplier tags', 'Only these two lists. The rest stay with the owner'],
  'diagnostics.view': ['See diagnostics', 'Technical status information'],
}

/** Permissions that can remove records or touch money. Value completes "can …". */
export const sensitiveAccess = {
  'invoices.add': 'create invoices',
  'invoices.edit': 'change and issue invoices',
  'invoices.delete': 'delete draft invoices',
  'clients.delete': 'archive clients',
  'contacts.delete': 'remove contacts',
  'suppliers.delete': 'archive suppliers',
  'products.delete': 'archive products',
  'mail.delete': 'disconnect email accounts',
}

// What an area needs from other areas before it is useful. These mirror the
// checks the app already makes; `actions: null` means any access to the area.
const moduleNeeds = {
  contacts: [{ actions: null, need: ['clients.view'], why: 'Contacts are opened from a client.' }],
  projects: [
    { actions: ['edit'], need: ['clients.view', 'products.view', 'master_data.view'], why: 'Quotes and orders use clients, products and reference lists.' },
    { actions: ['add'], need: ['clients.view'], why: 'Every project is started for a client.' },
  ],
  invoices: [{ actions: null, need: ['projects.view', 'clients.view', 'products.view', 'master_data.view'], why: 'Invoices are made inside a project.' }],
  sage: [{ actions: null, need: ['products.view'], why: 'SAGE products open inside Products.' }],
}

export const levelLabels = { none: 'No access', view: 'View only', edit: 'Can edit', full: 'Full access', custom: 'Custom' }

const moduleOf = (key) => String(key).split('.')[0]
const usable = (entry) => entry.enabled && entry.scopes.length > 0
const grantFor = (entry) => ({ key: entry.key, scope: entry.scopes[0] })

/** Simple levels an area offers, built only from actions that are switched on. */
function levelsFor(actions) {
  const has = (action) => actions.includes(action)
  const levels = [{ id: 'none', actions: [] }]
  if (!has('view')) return levels
  levels.push({ id: 'view', actions: ['view'] })
  const edit = ['view', 'add', 'edit'].filter(has)
  if (edit.length > 1) levels.push({ id: 'edit', actions: edit })
  if (has('delete')) levels.push({ id: 'full', actions: permissionActions.filter(has) })
  return levels
}

/**
 * Turns the catalog (already filtered by modulePermissionCatalog) into areas.
 * Each entry keeps its raw key and scope, so saves send the server's own names.
 */
export function buildAccessModules(catalog) {
  return roleModules.flatMap((module) => {
    const entries = catalog
      .filter((entry) => moduleOf(entry.key) === module.id)
      .map((entry) => ({ ...entry, action: modulePermissionAction(entry.key), usable: usable(entry) }))
      .sort((a, b) => permissionActions.indexOf(a.action) - permissionActions.indexOf(b.action))
    if (!entries.length) return []
    const available = entries.filter((entry) => entry.usable)
    return [{ ...module, entries, available, levels: levelsFor(available.map((entry) => entry.action)) }]
  })
}

/** The actions of one area that are in `grants`. */
export function selectedActions(module, grants) {
  return module.available.filter((entry) => grants.some((grant) => grant.key === entry.key)).map((entry) => entry.action)
}

export function levelOf(module, grants) {
  const chosen = selectedActions(module, grants)
  const match = module.levels.find((level) => level.actions.length === chosen.length && level.actions.every((action) => chosen.includes(action)))
  return match ? match.id : 'custom'
}

/** `grants` with one area replaced by the given actions. */
export function withActions(module, grants, actions) {
  const keys = new Set(module.entries.map((entry) => entry.key))
  return [
    ...grants.filter((grant) => !keys.has(grant.key)),
    ...module.available.filter((entry) => actions.includes(entry.action)).map(grantFor),
  ]
}

/** Grants this screen can show and save: known, switched on, with a valid scope. */
export function visibleGrants(modules, grants = []) {
  return grants.filter((grant) => modules.some((module) => module.available.some((entry) => entry.key === grant.key && entry.scopes.includes(grant.scope))))
}

/**
 * Grants a role already has that this screen does not show (newer server
 * permissions). They are sent back unchanged so saving never removes them.
 * The server rejects switched-off permissions, so only live ones are kept.
 */
export function keptGrants(modules, rawCatalog = [], grants = []) {
  const shown = new Set(modules.flatMap((module) => module.entries.map((entry) => entry.key)))
  return grants.filter((grant) => !shown.has(grant.key) &&
    rawCatalog.some((entry) => entry.key === grant.key && entry.enabled && (entry.scopes || []).includes(grant.scope)))
}

/** Saved order: the catalog's order, then the grants kept from the server. */
export function orderedGrants(modules, grants, kept = []) {
  const order = modules.flatMap((module) => module.entries.map((entry) => entry.key))
  return [...grants].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).concat(kept)
}

function entryFor(modules, name) {
  const [moduleId, action] = name.split('.')
  return modules.find((module) => module.id === moduleId)?.available.find((entry) => entry.action === action)
}

/** Access in other areas this area still needs: `{ why, entries }` or null. */
export function missingNeeds(modules, module, grants) {
  const chosen = selectedActions(module, grants)
  if (!chosen.length) return null
  const active = (moduleNeeds[module.id] || []).filter((rule) => !rule.actions || rule.actions.some((action) => chosen.includes(action)))
  const entries = []
  let why = ''
  for (const rule of active) {
    const missing = rule.need.map((name) => entryFor(modules, name))
      .filter((entry) => entry && !grants.some((grant) => grant.key === entry.key))
    if (missing.length && !why) why = rule.why
    for (const entry of missing) if (!entries.includes(entry)) entries.push(entry)
  }
  return entries.length ? { why, entries } : null
}

export function addEntries(grants, entries) {
  return [...grants, ...entries.filter((entry) => !grants.some((grant) => grant.key === entry.key)).map(grantFor)]
}

export function labelFor(entry) {
  return permissionText[`${moduleOf(entry.key)}.${entry.action}`]?.[0] || entry.label || entry.key
}

export function descriptionFor(entry) {
  return permissionText[`${moduleOf(entry.key)}.${entry.action}`]?.[1] || ''
}

/** What `grants` allows that is sensitive, as phrases completing "can …". */
export function sensitiveIn(modules, grants) {
  return modules.flatMap((module) => module.available
    .filter((entry) => grants.some((grant) => grant.key === entry.key))
    .map((entry) => sensitiveAccess[`${module.id}.${entry.action}`])
    .filter(Boolean))
}

export function joinList(items) {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

const actionWords = { view: 'view', add: 'add', edit: 'edit', delete: 'archive' }

/**
 * A role in plain sentences, e.g. "Can view and edit leads and projects.
 * Can only view products." With `withRest`, also names the areas left out.
 */
export function describeAccess(modules, grants, { withRest = false } = {}) {
  const byLevel = { full: [], edit: [], view: [], none: [] }
  const custom = []
  for (const module of modules) {
    if (!module.available.length) continue
    const level = levelOf(module, grants)
    if (level === 'custom') custom.push(`${module.title}: ${joinList(selectedActions(module, grants).map((action) => actionWords[action]))} only.`)
    else byLevel[level].push(module.noun)
  }
  const sentences = [
    byLevel.full.length && `Full access to ${joinList(byLevel.full)}.`,
    byLevel.edit.length && `Can view and edit ${joinList(byLevel.edit)}.`,
    byLevel.view.length && `Can only view ${joinList(byLevel.view)}.`,
    ...custom,
  ].filter(Boolean)
  if (!sentences.length) return 'No access to anything yet.'
  if (withRest && byLevel.none.length) sentences.push(`No access to ${joinList(byLevel.none)}.`)
  return sentences.join(' ')
}
