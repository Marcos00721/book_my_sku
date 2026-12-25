// Plain words and small helpers shared by the client screens (no React here).
import { queryPath, readData } from '../../services/workspace'
import { formatNumber, stripPhoneFormatting } from '../../utils/phone'

export const relationships = {
  prospect: { label: 'Prospect', tone: 'info', help: 'Hasn’t ordered yet.' },
  customer: { label: 'Customer', tone: 'success', help: 'Has ordered from you.' },
  dormant: { label: 'Dormant', tone: 'default', help: 'No recent orders.' },
}

export function relationshipLabel(value) {
  return relationships[value]?.label || 'Not set'
}

// The account manager's state, in words. Only states that need someone to act get a note.
export function managerNote(state) {
  if (state === 'unavailable') return 'This person is no longer available. Choose a new account manager.'
  if (state === 'reassignment_needed') return 'This person left the team. Choose a new account manager.'
  return ''
}

export const usageLabels = { billing: 'Billing', shipping: 'Shipping', both: 'Billing & shipping' }

export const addressPurposes = [
  { key: 'billing', label: 'Billing', field: 'defaultBillingAddressId' },
  { key: 'shipping', label: 'Shipping', field: 'defaultShippingAddressId' },
]

export function canServe(address, purpose) {
  return address.usage === 'both' || address.usage === purpose
}

/**
 * What a new address is most likely for. A client with no default addresses gets one
 * address for both, so nobody types the same address twice. `wanted` is what a link
 * asked for ("add a shipping address"); without it, the purpose still missing wins.
 */
export function suggestedUsage(client, wanted = '') {
  const billing = Boolean(client?.defaultBillingAddressId)
  const shipping = Boolean(client?.defaultShippingAddressId)
  if (!billing && !shipping) return 'both'
  if (wanted) return wanted
  return billing && !shipping ? 'shipping' : 'billing'
}

/** False only when the server says the address is missing something. */
export function addressComplete(address) {
  return address?.readiness?.complete !== false
}

/** The address the way it is written on an envelope, one line per entry. */
export function postalLines(address, countries = []) {
  const postal = address?.address || {}
  const country = postal.countryName || countries.find(item => item.code === postal.country)?.name || postal.country
  const place = [
    postal.city,
    postal.region || postal.stateName || postal.stateCode?.split('-').at(-1),
    postal.postalCode,
  ].filter(Boolean).join(', ')
  return [postal.line1, postal.line2, place, country].filter(Boolean)
}

/** A `tel:` link. Ten digits without a country code are US numbers, like everywhere else in the app. */
export function phoneHref(phone) {
  const raw = String(phone || '').trim()
  const digits = stripPhoneFormatting(raw)
  if (raw.startsWith('+')) return `tel:+${digits}`
  return `tel:+${digits.length === 10 ? `1${digits}` : digits}`
}

export function phoneLabel(phone) {
  return formatNumber(phone || '')
}

/** Search anywhere in the name, code or label, ignoring capitals and accents. */
export function normalizeSearch(value) {
  return String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export function clientMatches(client, search) {
  const needle = normalizeSearch(search)
  if (!needle) return true
  return [client.name, client.clientCode, client.accountLabel, client.summary?.primaryContactName]
    .some(value => normalizeSearch(value).includes(needle))
}

// ---------- Payment terms and tax ----------

/** The usual choices. Anything else is saved as custom terms with its own wording. */
export const paymentTermDays = [0, 7, 15, 30, 45, 60, 90]

export function standardTermsLabel(days) {
  return days === 0 ? 'Due on receipt' : `Net ${days}`
}

export function isStandardTerms(terms) {
  return Boolean(terms) && paymentTermDays.includes(terms.days) && standardTermsLabel(terms.days) === terms.label
}

/** When an invoice on these terms is due, in words. */
export function termsDueText(days) {
  if (days === 0) return 'Invoices are due on the invoice date.'
  return `Invoices are due ${days} ${days === 1 ? 'day' : 'days'} after the invoice date.`
}

export function contactMatches(contact, search) {
  const needle = normalizeSearch(search)
  if (!needle) return true
  if ([contact.name, contact.email, contact.jobTitle, contact.phone].some(value => normalizeSearch(value).includes(needle))) return true
  // A phone number matches however it is typed: "555-123", "(555) 123" or "555123".
  const digits = stripPhoneFormatting(needle)
  return /^[\d\s().+-]+$/.test(needle) && digits.length > 0 && stripPhoneFormatting(contact.phone).includes(digits)
}

/**
 * Every page of a client's contacts or addresses. Clients rarely have more than a few dozen,
 * so search and filters run in the browser: any case, anywhere in the name.
 * Passed to `useResource` as `load`, so it must stay a module-level function.
 */
export async function readAllPages(path, options) {
  const items = []
  let after
  for (let page = 0; page < 20; page += 1) {
    const data = await readData(queryPath(path, { after }), options)
    items.push(...(data.items || []))
    if (!data.next) return { items, complete: true }
    after = data.next
  }
  return { items, complete: false }
}

export function csvCell(value) {
  const text = String(value ?? '')
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function clientsCsv(clients, industryName = () => '') {
  const header = [
    'Client name', 'Client code', 'Account label', 'Industry', 'Website', 'Primary contact', 'Account manager',
    'Contacts', 'Open projects', 'Payment terms', 'Tax exempt', 'Status', 'Added',
  ]
  // Counts the viewer may not see are left blank, never shown as 0.
  const count = (value, availability) => (availability === 'available' && value != null ? value : '')
  const rows = clients.map(client => [
    client.name,
    client.clientCode,
    client.accountLabel,
    industryName(client.industryId),
    client.website,
    client.summary?.primaryContactName,
    client.summary?.accountManagerLabel,
    count(client.summary?.activeContactCount, client.summary?.contactsAvailability),
    count(client.summary?.openProjectCount, client.summary?.projectsAvailability),
    client.paymentTerms?.label,
    client.taxExempt ? 'Yes' : 'No',
    client.status === 'archived' ? 'Archived' : 'Active',
    client.createdAt ? client.createdAt.slice(0, 10) : '',
  ])
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
}

export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  // The byte order mark makes Excel read the file as UTF-8.
  const blob = new Blob(['\uFEFF', text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
