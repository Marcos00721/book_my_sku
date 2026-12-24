// Supplier requests shared by the supplier screens. Plain helpers, no React.
import { api, ApiError, downloadBytes, postBytes } from './api'
import { queryPath, readData } from './workspace'

export const SUPPLIER_PAGE_SIZE = 25

/**
 * One page of the supplier list. The server searches name, code and email (anywhere in them),
 * applies the type, tags and status, and counts every status for the same search.
 * Several tags mean suppliers that have all of them.
 */
export function supplierListPath(base, { search = '', status = 'active', capability = '', tagIds = [], after, limit = SUPPLIER_PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  const text = search.trim().slice(0, 80)
  if (text) {
    query.set('searchBy', 'any')
    query.set('search', text)
  }
  if (capability) query.set('capability', capability)
  for (const id of tagIds) query.append('tagId', id)
  query.set('status', status)
  query.set('limit', String(limit))
  if (after) query.set('after', after)
  return `${base}/suppliers?${query}`
}

/** Every supplier for the list's current filters, page by page. Used only when someone exports. */
export async function readMatchingSuppliers(base, filters, options) {
  const items = []
  let after
  for (let page = 0; page < 400; page += 1) {
    const data = await readData(supplierListPath(base, { ...filters, after, limit: 50 }), options)
    items.push(...(data.items || []))
    if (!data.next) break
    after = data.next
  }
  return items
}

/** The status counts, or null when the server couldn't count them (never shown as zero). */
export function supplierCounts(data) {
  const counts = data?.counts
  if (!counts || counts.availability !== 'available') return null
  return { all: counts.all, active: counts.active, archived: counts.archived }
}

/** Active supplier tags to choose from. The server searches by the start of the label. */
export function supplierTagOptionsPath(base, search = '') {
  return queryPath(`${base}/suppliers/tag-options`, { search: search.trim().slice(0, 80), limit: 50 })
}

/** The tag labels on a supplier, keeping archived ones and marking ones that are gone. */
export function supplierTags(supplier) {
  if (Array.isArray(supplier?.tags)) {
    return supplier.tags.map(tag => ({
      id: tag.id,
      label: tag.label || 'Unavailable tag',
      archived: tag.status === 'archived',
      unavailable: tag.availability === 'unavailable' || !tag.label,
    }))
  }
  return (supplier?.tagIds || []).map(id => ({ id, label: 'Tag', archived: false, unavailable: true }))
}

// ---------- CSV import ----------

export function importsPath(base) {
  return `${base}/suppliers/imports`
}

/** The exact header the import expects, as a file to save. */
export function readImportTemplate(base) {
  return downloadBytes(`${importsPath(base)}/template`)
}

/** Send the CSV for checking. Nothing is saved yet; returns the batch to review. */
export async function previewImport(base, file, { signal, onProgress } = {}) {
  const bytes = await file.arrayBuffer()
  const response = await postBytes(`${importsPath(base)}/preview`, bytes, {
    signal,
    onProgress,
    headers: { 'Content-Type': 'text/csv; charset=utf-8' },
  })
  const batch = response.body?.data
  if (!batch?.id) throw new ApiError('The server returned an unexpected response.', { status: 502, code: 'INVALID_RESPONSE' })
  return batch
}

/** Every row of a batch (the list pages through them), with the latest batch details. */
export async function readImportRows(base, batchId, options) {
  const rows = []
  let after
  let batch = null
  for (let page = 0; page < 2000; page += 1) {
    const data = await readData(queryPath(`${importsPath(base)}/${encodeURIComponent(batchId)}`, { limit: 50, after }), options)
    batch = data.batch || batch
    rows.push(...(data.items || []))
    if (!data.next) break
    after = data.next
  }
  return { batch, rows }
}

/** Save one row's choice. The answer carries the new batch revision and, if matches changed, `needsDecision`. */
export async function decideImportRow(base, batchId, ordinal, body) {
  const result = await api.patch(`${importsPath(base)}/${encodeURIComponent(batchId)}/rows/${ordinal}`, body)
  return result?.data
}

/**
 * Start (or continue) creating the suppliers. The same key and body continue the same import:
 * the server answers "admitted" while rows are still being created.
 */
export async function commitImport(base, batchId, body, key) {
  const result = await api.post(`${importsPath(base)}/${encodeURIComponent(batchId)}/commit`, body, { idempotencyKey: key })
  return result?.data
}

const importErrors = {
  SUPPLIER_IMPORT_TEMPLATE_INVALID: 'This file doesn’t use the supplier template. Download the template, copy your rows into it and try again.',
  SUPPLIER_IMPORT_CSV_INVALID: 'This file couldn’t be read as a CSV. Save it as “CSV UTF-8” and try again.',
  SUPPLIER_IMPORT_EMPTY: 'This file has no supplier rows under the header.',
  SUPPLIER_IMPORT_SIZE_UNSUPPORTED: 'This file is larger than 25 MB. Split it into smaller files.',
  SUPPLIER_IMPORT_EXPIRED: 'This review timed out after 10 minutes without changes. Upload the file again.',
  SUPPLIER_IMPORT_CHANGED: 'The review changed in the meantime. It has been reloaded; check it and try again.',
  SUPPLIER_IMPORT_MATCHES_CHANGED: 'The matching suppliers changed. Check the row again.',
  SUPPLIER_IMPORT_ROW_INVALID: 'This row has problems, so it can only be skipped. Fix it in the file and upload again.',
  SUPPLIER_IMPORT_NOT_FOUND: 'This import is no longer available. Upload the file again.',
  SUPPLIER_IMPORT_SCHEMA_REQUIRED: 'Supplier import isn’t switched on for your workspace yet.',
  PAYLOAD_TOO_LARGE: 'This file is larger than 25 MB. Split it into smaller files.',
}

export function supplierImportError(error) {
  if (!error) return null
  const message = importErrors[error.code] || (error.status === 413 ? importErrors.PAYLOAD_TOO_LARGE : null)
  if (!message) return error
  return new ApiError(message, { status: error.status === 409 ? 0 : error.status, code: error.code, requestId: error.requestId })
}

/** A row problem from the server, in words. */
export function importIssueText(issue) {
  const field = String(issue?.field || 'row')
  const code = String(issue?.code || '')
  const names = {
    row: 'Row', 'supplier.name': 'Name', 'supplier.capabilities': 'Capabilities', 'supplier.website': 'Website',
    'supplier.email': 'Email', 'supplier.phone': 'Phone', 'supplier.accountNumber': 'Account number', 'supplier.notesHtml': 'Notes',
    'contact.name': 'Contact name', 'contact.email': 'Contact email', 'contact.phone': 'Contact phone', 'contact.jobTitle': 'Contact job title',
    'contact.purposes': 'Contact purposes', primaryContact: 'Primary contact', address: 'Address', 'address.purposes': 'Address purposes',
    'address.address': 'Address', addressDefaults: 'Default address purposes',
  }
  const name = names[field] || field.replace(/^(supplier|contact|address)\./, '').replace(/_/g, ' ')
  if (code === 'column_count') return 'This row has the wrong number of columns.'
  if (code === 'cell_too_large') return `${name}: too long.`
  if (code === 'invalid_boolean') return 'Primary contact: use true, false or leave it blank.'
  if (code === 'email_required') return 'Contact email: required when a contact is given.'
  if (code === 'too_small') return `${name}: required.`
  if (code === 'too_big') return `${name}: too long.`
  return `${name}: not valid.`
}
