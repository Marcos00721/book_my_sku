// Turns a search answer into the rows of the search window. Plain functions (no React).
import { Boxes, Building2, FileText, FolderKanban, Truck, UserRound, UserRoundSearch } from 'lucide-react'
import { leadStages } from '../../services/leads'

export const SEARCH_GRANTS = [
  'inquiries.view', 'projects.view', 'clients.view', 'suppliers.view', 'products.view', 'invoices.view',
]

const documentNames = { quote: 'Quote', order: 'Order', invoice: 'Invoice', purchase_order: 'Purchase order' }
const line = (...parts) => parts.filter(Boolean).join(' · ')
const archived = (item) => (item.status === 'archived' ? { label: 'Archived' } : null)

// list: where "See all" opens. Contacts and documents have no list of their own.
const types = {
  leads: {
    label: 'Leads', Icon: UserRoundSearch, list: '/app/leads?',
    row: (item) => ({
      to: `/app/leads/${item.id}`,
      title: item.name || item.contactName || item.email || 'Unnamed lead',
      detail: line(item.name && item.contactName, item.email),
      badge: leadStages[item.stage],
    }),
  },
  projects: {
    label: 'Projects', Icon: FolderKanban, list: '/app/projects?',
    row: (item) => ({
      to: `/app/projects/${encodeURIComponent(item.reference)}`,
      title: item.name,
      detail: line(item.reference, item.clientName),
    }),
  },
  clients: {
    label: 'Clients', Icon: Building2, list: '/app/clients?status=all&',
    row: (item) => ({ to: `/app/clients/${item.id}`, title: item.name, detail: item.code, badge: archived(item) }),
  },
  contacts: {
    label: 'Contacts', Icon: UserRound,
    row: (item) => ({
      to: `/app/clients/${item.clientId}?tab=contacts`,
      title: item.name,
      detail: line(item.clientName, item.jobTitle, item.email),
      badge: archived(item),
    }),
  },
  suppliers: {
    label: 'Suppliers', Icon: Truck, list: '/app/suppliers?status=all&',
    row: (item) => ({ to: `/app/suppliers/${item.id}`, title: item.name, detail: line(item.code, item.email), badge: archived(item) }),
  },
  products: {
    label: 'Products', Icon: Boxes, list: '/app/products?',
    row: (item) => ({
      to: `/app/products/${item.id}`,
      title: item.name,
      detail: line(item.code, item.supplierItemCode),
      badge: item.status === 'draft' ? { label: 'Draft' } : archived(item),
    }),
  },
  documents: {
    label: 'Quotes, orders and invoices', Icon: FileText,
    row: (item) => item.project && {
      to: `/app/projects/${encodeURIComponent(item.project.reference)}`,
      title: item.number,
      detail: line(documentNames[item.kind], item.project.name),
    },
  },
}

export const typeLabel = (type) => types[type]?.label || type

/** Pages whose name or description has the text; pages that start with it come first. */
export function pageGroup(pages, text) {
  const wanted = text.trim().toLowerCase()
  const rank = ({ label }) => (label.toLowerCase().startsWith(wanted) ? 0 : 1)
  const rows = pages
    .filter(({ label, description = '' }) => !wanted || `${label} ${description}`.toLowerCase().includes(wanted))
    .sort((a, b) => rank(a) - rank(b))
    .map(({ to, label, description, Icon }) => ({ key: `page:${to}`, to, title: label, detail: description, Icon }))
  return rows.length ? [{ key: 'pages', label: wanted ? 'Pages' : 'Go to', rows }] : []
}

/** The record groups to show. A type this version doesn't know is left out. */
export function recordGroups(groups, query) {
  const text = query.toLowerCase()
  return groups.flatMap(({ type, items, more }) => {
    const known = types[type]
    if (!known) return []
    const rows = items.flatMap((item) => {
      const row = known.row(item)
      return row ? [{ key: `${type}:${item.id}`, Icon: known.Icon, ...row }] : []
    })
    if (!rows.length) return []
    // Lists search by name, so a "See all" after a number search could open an empty list.
    const listed = known.list && rows.some(({ title }) => title.toLowerCase().includes(text))
    if (more && listed) {
      rows.push({ key: `${type}:all`, to: `${known.list}q=${encodeURIComponent(query)}`, title: `See all matching ${known.label.toLowerCase()}`, all: true })
    }
    return [{ key: type, label: known.label, rows, narrow: more && !listed }]
  })
}

/** The title cut around the first match: [before, match, after]. */
export function splitMatch(title, text) {
  const wanted = text.trim().toLowerCase()
  const lower = title.toLowerCase()
  const at = wanted && lower.length === title.length ? lower.indexOf(wanted) : -1
  return at < 0 ? [title, '', ''] : [title.slice(0, at), title.slice(at, at + wanted.length), title.slice(at + wanted.length)]
}
