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
  const header = ['Supplier name', 'Supplier code', 'Type', 'Tags', 'Website', 'General email', 'Phone', 'Our account number', 'Status', 'Added']
  const rows = suppliers.map(supplier => [
    supplier.name,
    supplier.supplierCode,
    capabilityNames(supplier).join(', '),
    (supplier.tags || []).map(tag => tag.label).filter(Boolean).join(', '),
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
 * What a purchase order still needs from this supplier, read from the server's defaults summary.
 * Purchase orders are emailed to the primary contact and carry the ordering address.
 * A decorator also needs a receiving address, where blank goods are delivered.
 * `hasContacts` / `hasAddresses` decide whether the fix is "add" or "choose".
 */
export function summaryReadiness({ supplier, summary, hasContacts, hasAddresses }) {
  const steps = []
  const contactSlot = summary?.selected?.primaryContact || { state: 'unset', record: null }
  const contact = contactSlot.state === 'selected' ? contactSlot.record : null
  const recipient = summary?.recipientReadiness || {}
  const contactCode = contactSlot.state === 'unset'
    ? 'SUPPLIER_PRIMARY_CONTACT_REQUIRED'
    : contactSlot.state === 'unavailable' ? 'SUPPLIER_PRIMARY_CONTACT_UNAVAILABLE' : recipient.reasonCode
  const contactDone = Boolean(contact) && (recipient.eligible === true || (!recipient.reasonCode && Boolean(contact.email)))
  const contactTodo = {
    SUPPLIER_PRIMARY_CONTACT_REQUIRED: { text: 'The person purchase orders are emailed to.', fix: hasContacts ? 'choose-contact' : 'add-contact' },
    SUPPLIER_PRIMARY_CONTACT_UNAVAILABLE: { text: 'The chosen contact is no longer available. Choose another.', fix: hasContacts ? 'choose-contact' : 'add-contact' },
    SUPPLIER_PRIMARY_CONTACT_ARCHIVED: { text: `${contact?.name || 'The chosen contact'} is archived. Choose an active contact.`, fix: 'choose-contact' },
    SUPPLIER_CONTACT_EMAIL_INVALID: {
      text: contact?.email ? `${contact.name}’s email doesn’t look right. Purchase orders are sent by email.` : `${contact?.name || 'The primary contact'} has no email. Purchase orders are sent by email.`,
      fix: 'fix-contact',
    },
  }[contactCode] || { text: contact && !contact.email ? `${contact.name} has no email. Purchase orders are sent by email.` : 'The person purchase orders are emailed to.', fix: contact ? 'fix-contact' : hasContacts ? 'choose-contact' : 'add-contact' }
  steps.push({
    key: 'primary-contact',
    title: 'Primary contact',
    done: contactDone,
    doneText: `Purchase orders are emailed to ${contact?.name}.`,
    todoText: contactTodo.text,
    fix: contactTodo.fix,
  })
  const purposes = ['ordering', ...((supplier.capabilities || []).includes('decorator') ? ['receiving'] : [])]
  for (const key of purposes) {
    const purpose = addressPurpose(key)
    const slot = summary?.selected?.[key] || { state: 'unset', reasonCode: 'SUPPLIER_ADDRESS_UNSET', record: null }
    const address = slot.state === 'selected' ? slot.record : null
    const name = address ? addressName(address) : ''
    const code = slot.reasonCode
    const todo = {
      SUPPLIER_ADDRESS_UNSET: { text: purpose.help, fix: hasAddresses ? 'choose-address' : 'add-address' },
      SUPPLIER_ADDRESS_UNAVAILABLE: { text: 'The chosen address is no longer available. Choose another.', fix: hasAddresses ? 'choose-address' : 'add-address' },
      SUPPLIER_ADDRESS_ARCHIVED: { text: `${name || 'The chosen address'} is archived. Choose an active address.`, fix: 'choose-address' },
      SUPPLIER_ADDRESS_PURPOSE_MISMATCH: { text: `${name || 'The chosen address'} isn’t marked for ${purpose.label.toLowerCase()}.`, fix: 'finish-address' },
      SUPPLIER_ADDRESS_INCOMPLETE: { text: `${name || 'The chosen address'} is missing ${missingText(address, key) || 'some details'}.`, fix: 'finish-address' },
      SUPPLIER_ARCHIVED: { text: 'Restore the supplier first.', fix: '' },
    }[code] || { text: purpose.help, fix: address ? 'finish-address' : hasAddresses ? 'choose-address' : 'add-address' }
    steps.push({
      key: `${key}-address`,
      purpose: key,
      title: `${purpose.label} address`,
      done: Boolean(address) && !code,
      doneText: purpose.help,
      todoText: todo.text,
      fix: todo.fix,
    })
  }
  return steps
}

/** Buying preferences in words, for the overview. Empty ones are left out. */
export function buyingPreferences(supplier) {
  const rows = []
  if (supplier.paymentTerms) {
    const { label, days } = supplier.paymentTerms
    rows.push(['Payment terms', label === `Net ${days}` || (days === 0 && label === 'Due on receipt') ? label : `${label} (${days} ${days === 1 ? 'day' : 'days'})`])
  }
  if (supplier.supportsProofHold === true) rows.push(['Holds for proof approval', 'Yes'])
  if (supplier.supportsProofHold === false) rows.push(['Holds for proof approval', 'No'])
  if (supplier.orderTerms) rows.push(['Order conditions', supplier.orderTerms])
  if (supplier.fobPoint) rows.push(['FOB point', supplier.fobPoint])
  if (supplier.preferredCarrierService) rows.push(['Preferred carrier', supplier.preferredCarrierService])
  return rows
}
