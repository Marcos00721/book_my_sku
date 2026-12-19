// Plain words and small helpers shared by the supplier screens (no React here).
import { addressFieldLabel } from '../../utils/format'
import { stripPhoneFormatting } from '../../utils/phone'
import { csvCell, normalizeSearch } from '../clients/clientText'
import { addressPurpose } from './supplierPurposes'

export const capabilityLabels = { supplier: 'Supplier', decorator: 'Decorator', fulfillment: 'Fulfillment' }

export function capabilityNames(supplier) {
  return (supplier?.capabilities || []).map(value => capabilityLabels[value] || String(value))
}

/** "acme.com" for "https://www.acme.com/". */
export function websiteLabel(url) {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    const path = parsed.pathname === '/' ? '' : parsed.pathname
    return `${parsed.host.replace(/^www\./, '')}${path}`
  } catch {
    return url
  }
}

/**
 * Search anywhere in the name, code, email, website or account number, ignoring capitals and accents.
 * A phone number matches however it is typed: "555-123", "(555) 123" or "555123".
 */
export function supplierMatches(supplier, search) {
  const needle = normalizeSearch(search)
  if (!needle) return true
  const text = [supplier.name, supplier.supplierCode, supplier.email, supplier.accountNumber, websiteLabel(supplier.website)]
  if (text.some(value => normalizeSearch(value).includes(needle))) return true
  const digits = stripPhoneFormatting(needle)
  return /^[\d\s().+-]+$/.test(needle) && digits.length > 2 && stripPhoneFormatting(supplier.phone).includes(digits)
}

export function suppliersCsv(suppliers) {
  const header = ['Supplier name', 'Supplier code', 'Type', 'Website', 'General email', 'Phone', 'Our account number', 'Status', 'Added']
  const rows = suppliers.map(supplier => [
    supplier.name,
    supplier.supplierCode,
    capabilityNames(supplier).join(', '),
    supplier.website,
    supplier.email,
    supplier.phone,
    supplier.accountNumber,
    supplier.status === 'archived' ? 'Archived' : 'Active',
    supplier.createdAt ? supplier.createdAt.slice(0, 10) : '',
  ])
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
}

/** The supplier's defaults record, or an empty one while it loads. */
export function defaultsOf(resource) {
  return resource?.data?.defaults || null
}

/** Is this address complete enough to use for this purpose? */
export function addressReadyFor(address, purposeKey) {
  const forPurpose = address?.readiness?.purposes?.[purposeKey]
  return forPurpose ? forPurpose.complete !== false : address?.readiness?.complete !== false
}

/** What is still missing, as words: "city, postal code". */
export function missingText(address, purposeKey) {
  const fields = address?.readiness?.purposes?.[purposeKey]?.missingFields || address?.readiness?.missingFields || []
  return fields.map(addressFieldLabel).join(', ').toLowerCase()
}

export function addressName(address) {
  return address?.label || address?.address?.line1 || 'Untitled address'
}

/**
 * What a purchase order still needs from this supplier, each step with the fix the screen offers.
 * Purchase orders are emailed to the primary contact and carry the ordering address.
 * A decorator also needs a receiving address, where blank goods are delivered.
 */
export function orderReadiness({ supplier, defaults, contacts, addresses }) {
  const steps = []
  const primary = contacts.find(contact => contact._id === defaults.primaryContactId)
  steps.push({
    key: 'primary-contact',
    title: 'Primary contact',
    done: Boolean(primary?.email),
    doneText: `Purchase orders are emailed to ${primary?.name}.`,
    todoText: primary ? `${primary.name} has no email. Purchase orders are sent by email.` : 'The person purchase orders are emailed to.',
    fix: primary ? 'fix-contact' : contacts.length ? 'choose-contact' : 'add-contact',
  })
  const purposes = ['ordering', ...((supplier.capabilities || []).includes('decorator') ? ['receiving'] : [])]
  for (const key of purposes) {
    const purpose = addressPurpose(key)
    const chosen = addresses.find(address => address._id === defaults[purpose.field])
    const ready = chosen && addressReadyFor(chosen, key)
    const candidates = addresses.some(address => (address.purposes || []).includes(key))
    steps.push({
      key: `${key}-address`,
      purpose: key,
      title: `${purpose.label} address`,
      done: Boolean(ready),
      doneText: purpose.help,
      todoText: chosen ? `${addressName(chosen)} is missing ${missingText(chosen, key) || 'some details'}.` : purpose.help,
      fix: chosen ? 'finish-address' : candidates ? 'choose-address' : 'add-address',
    })
  }
  return steps
}
