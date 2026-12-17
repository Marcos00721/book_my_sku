const OBJECT_ID = /\b[a-f\d]{24}\b/gi
const PURE_OBJECT_ID = /^[a-f\d]{24}$/i

const ENTITY_LABELS = {
  client: 'Client',
  supplier: 'Supplier',
  contact: 'Contact',
  address: 'Address',
  note: 'Note',
  defaults: 'Defaults',
}

const FIELD_LABELS = {
  name: 'Name',
  website: 'Website',
  accountLabel: 'Account label',
  industryId: 'Industry',
  notesChanged: 'Notes updated',
  email: 'Email',
  phone: 'Phone',
  jobTitle: 'Job title',
  active: 'Active',
  status: 'Status',
  label: 'Label',
  companyName: 'Company name',
  usage: 'Usage',
  relationshipStatus: 'Relationship',
  accountManagerId: 'Account manager',
  defaultBillingAddressId: 'Billing default',
  defaultShippingAddressId: 'Shipping default',
  text: 'Note',
  reason: 'Reason',
  capabilities: 'Capabilities',
  accountNumber: 'Account number',
  purposes: 'Purposes',
  supplierCode: 'Supplier code',
  primaryContactId: 'Primary contact',
  orderingAddressId: 'Ordering address',
  shipFromAddressId: 'Ship-from address',
  returnsAddressId: 'Returns address',
  receivingAddressId: 'Receiving address',
  // Products
  supplierId: 'Supplier',
  supplierItemCode: 'Supplier item code',
  categoryId: 'Category',
  description: 'Description',
  privateNotes: 'Private notes',
  notesHtml: 'Notes',
  configuration: 'Colors and sizes',
  variant: 'Variant',
  correctionReason: 'Reason for the change',
  productCode: 'Product code',
  partCode: 'Part code',
  // Reference lists
  sortOrder: 'Position in the list',
  version: 'Version',
}

const STATUS_LABELS = {
  draft: 'Draft',
  active: 'Active',
  archived: 'Archived',
  selectable: 'Available',
}

// What each saved change was, in the past tense, for history lists.
const HISTORY_ACTIONS = {
  create: 'Created',
  update: 'Edited',
  copy: 'Copied from another product',
  archive: 'Archived',
  restore: 'Restored',
  activate: 'Made active',
  draft: 'Draft saved',
  publish: 'Published',
  reorder: 'Order changed',
  sage_import: 'Imported from SAGE',
  sage_refresh: 'Updated from SAGE',
}

/** Remove raw MongoDB ObjectIds from any display string. */
export function stripObjectIds(value) {
  if (value == null) return ''
  return String(value)
    .replace(OBJECT_ID, '')
    .replace(/\s*[·|,—-]\s*(?=\s|$)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function isObjectId(value) {
  return typeof value === 'string' && PURE_OBJECT_ID.test(value.trim())
}

/** Human title for an activity action key. */
export function activityActionLabel(action) {
  if (!action) return 'Activity'
  const parts = String(action)
    .split('.')
    .map((part) => part.replaceAll('_', ' ').trim())
    .filter(Boolean)
  if (!parts.length) return 'Activity'
  // Prefer the verb ("renamed") over "Client · Renamed" — entity is shown separately.
  const verb = parts.at(-1)
  return verb.charAt(0).toUpperCase() + verb.slice(1)
}

/** Title for one entry in a history list, e.g. "product.update" → "Edited". */
export function historyActionLabel(action) {
  const verb = String(action || '').split('.').at(-1)
  return HISTORY_ACTIONS[verb] || activityActionLabel(action)
}

export function activityEntityLabel(type) {
  return ENTITY_LABELS[type] || String(type || 'Record')
}

/** Turn a code word such as "polo_shirts" or "salesUnit" into "Polo shirts" / "Sales unit". */
export function readableKey(key) {
  const words = String(key || '')
    .replace(/Id$/, '')
    .replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')
    .replaceAll(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}

export function activityFieldLabel(field) {
  if (!field) return 'Field'
  return FIELD_LABELS[field] || readableKey(field) || 'Field'
}

/** A product's options in words: "Color: Red, Blue · Size: S, M". */
export function productConfigurationText(configuration) {
  if (!configuration || typeof configuration !== 'object') return '—'
  if (configuration.mode === 'single') return 'One version only'
  const options = (configuration.dimensions || [])
    .filter((option) => option?.values?.length)
    .map((option) => `${option.label}: ${option.values.map((value) => value.label).join(', ')}`)
  return configuration.mode === 'variants' && options.length ? options.join(' · ') : 'Not set up yet'
}

/** One variant in words: "Red / M · Part code PC-1 · Case of 12". */
export function productVariantText(variant) {
  if (!variant || typeof variant !== 'object') return '—'
  const choice = (variant.selections || []).map((pick) => pick.valueLabel).filter(Boolean).join(' / ')
  const parts = [choice || 'One version']
  if (variant.partCode) parts.push(`Part code ${variant.partCode}`)
  const { procurementUnit, salesUnitsPerProcurementUnit } = variant.units || {}
  if (procurementUnit && salesUnitsPerProcurementUnit > 1) {
    parts.push(`${readableKey(procurementUnit)} of ${salesUnitsPerProcurementUnit}`)
  }
  if (variant.status === 'archived') parts.push('Removed')
  return parts.join(' · ')
}

export function activityActorLabel(actor) {
  const cleaned = stripObjectIds(actor?.label)
  return cleaned || 'Actor unavailable'
}

/**
 * Format activity before/after values without leaking raw MongoDB ids.
 */
export function formatActivityValue(value, field) {
  if (value == null || value === '') return '—'
  if (field === 'configuration') return productConfigurationText(value)
  if (field === 'variant') return productVariantText(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (isObjectId(value)) return '—'
  if (field === 'status' && typeof value === 'string') return STATUS_LABELS[value] || readableKey(value)
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      if (!value.length) return '—'
      const parts = value
        .map((item) => formatActivityValue(item, field))
        .filter((item) => item && item !== '—')
      return parts.length ? parts.join(', ') : '—'
    }
    const entries = Object.entries(value).filter(
      ([key, item]) =>
        item != null &&
        item !== '' &&
        !/^(id|_id|.*Id)$/i.test(key) &&
        !isObjectId(item),
    )
    if (!entries.length) return '—'
    return entries
      .map(
        ([key, item]) =>
          `${activityFieldLabel(key)}: ${formatActivityValue(item, key)}`,
      )
      .join(' · ')
  }

  const cleaned = stripObjectIds(value)
  if (!cleaned || isObjectId(cleaned)) return '—'
  return cleaned
}
