// Small helpers shared by the Invoice tab. Money stays as exact "12.34" strings.

// Plain-language text for the reasons an invoice can't be issued yet.
const blockerText = {
  INVOICE_SOURCE_CHANGED: 'The sales order changed after this draft was saved. Edit the draft to use the latest order.',
  INVOICE_OBLIGATION_REVIEW_REQUIRED: 'The sales order was changed after an earlier invoice, so some items can’t be billed yet.',
  INVOICE_QUANTITY_UNAVAILABLE: 'Some of these quantities were already billed on another invoice. Lower the quantities.',
  INVOICE_DECORATION_UNRESOLVED: 'The order’s decoration charges aren’t complete, so it can’t be invoiced yet.',
  INVOICE_TAX_UNRESOLVED: 'Enter the tax amount (use 0.00 if there is none).',
  INVOICE_FREIGHT_UNRESOLVED: 'Enter the freight amount (use 0.00 if there is none).',
  INVOICE_ACCEPTED_CHARGE_OVERRIDE: 'Tax or freight is already set on the order and can’t be changed here.',
  INVOICE_CHARGE_SELECTION_INVALID: 'One of the selected charges can’t be billed.',
  INVOICE_CHARGE_UNAVAILABLE: 'One of the selected charges was already billed on another invoice.',
  INVOICE_CONTACT_REVIEW_REQUIRED: 'Choose the client contact for this invoice.',
  INVOICE_DATES_REQUIRED: 'Choose the invoice date and the due date.',
  INVOICE_DATES_INVALID: 'The due date must be on or after the invoice date.',
  INVOICE_CHARGE_RESOLUTION_CHANGED: 'Tax and freight must match the amounts used on this order’s earlier invoice.',
  INVOICE_FINAL_CHARGES_REQUIRED: 'This invoice bills everything that’s left, so it must also include every remaining charge.',
}

export function invoiceBlockerText(blocker) {
  const code = typeof blocker === 'string' ? blocker : blocker?.code
  return blockerText[code] || String(code || 'Something needs attention.').replaceAll('_', ' ').toLowerCase()
}

const errorText = {
  INVOICE_NOTHING_REMAINING: 'Everything on this order is already on an invoice.',
  INVOICE_APPROVAL_REQUIRED: 'Record your client’s approval first. That creates the order to invoice.',
  INVOICE_AGREEMENT_CANCELLED: 'This order was cancelled, so it can’t be invoiced.',
  INVOICE_SCHEMA_REQUIRED: 'Invoices aren’t switched on for this workspace yet. Ask your workspace owner.',
  INVOICE_CUSTOMER_CHANGED: 'The project’s client changed after the order was confirmed, so this order can’t be invoiced.',
  INVOICE_CONTACT_CHANGED: 'The client contact changed since the order was confirmed. Choose the contact again.',
  INVOICE_ALREADY_ISSUED: 'This invoice was already issued. Refresh to see it.',
  INVOICE_REVIEW_CHANGED: 'Something changed since you reviewed this invoice. Review it again before issuing.',
  INVOICE_SOURCE_CHANGED: 'The sales order changed. Reload and review the invoice again.',
  INVOICE_ORDER_NOT_FOUND: 'This sales order is no longer available.',
  INVOICE_DRAFT_NOT_FOUND: 'This draft invoice was removed. Refresh the list.',
  INVOICE_QUANTITY_UNAVAILABLE: 'Some of these quantities were already billed. Lower the quantities.',
  INVOICE_SELECTION_REQUIRED: 'Choose at least one product to bill.',
  INVOICE_NUMBER_UNAVAILABLE: 'An invoice number couldn’t be assigned. Please try again in a moment.',
  INVOICE_DOCUMENT_CHANGED: 'This invoice changed. Refresh and try again.',
  PERMISSION_DENIED: 'You don’t have permission to do this. Ask your workspace owner for Invoice access.',
}

// Keeps the original error details (status, support reference) with a friendlier message.
export function friendlyInvoiceError(error) {
  if (!error) return null
  const message = errorText[error.code] || blockerText[error.code]
  return message ? { ...error, code: error.code, status: error.status, requestId: error.requestId, message } : error
}

// "12" → "12.00", "12.5" → "12.50". Returns null for anything that isn't a plain amount.
export function normalizeAmount(text) {
  const value = String(text ?? '').trim().replace(/^\$/, '').replaceAll(',', '')
  const match = /^(\d{1,15})(?:\.(\d{0,2}))?$/.exec(value)
  if (!match) return null
  const whole = match[1].replace(/^0+(?=\d)/, '')
  return `${whole}.${(match[2] || '').padEnd(2, '0')}`
}

export function isZeroAmount(value) {
  return /^0+(\.0+)?$/.test(String(value ?? ''))
}

// Today's date as YYYY-MM-DD in the user's own time zone.
export function todayIso() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function addDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

// Calendar dates (YYYY-MM-DD) shown without a time-zone shift.
export function calendarDate(iso) {
  if (!iso) return '—'
  const [year, month, day] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day)))
}

export function dueText(invoiceDate, dueDate) {
  if (!dueDate) return '—'
  return invoiceDate === dueDate ? 'Due on receipt' : calendarDate(dueDate)
}

// "Red / Large · SKU-1" for a product option.
export function optionText(display) {
  const options = (display?.attributes || []).map(attribute => attribute.value).filter(Boolean).join(' / ')
  return [options || 'Standard option', display?.partCode].filter(Boolean).join(' · ')
}

export function capitalize(text = '') {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function chargeTitle(charge) {
  if (charge.kind === 'tax') return 'Tax'
  if (charge.kind === 'freight') return 'Freight'
  return capitalize(charge.description || 'Decoration')
}

// Which revision/hash of a sales order a new invoice should be built from.
// After an approved change the "effective" agreement is the one to bill.
export function orderSource(order) {
  const effective = order.effective
  return {
    orderId: order.orderId,
    orderRevisionId: effective?.agreementRevisionId || order.orderRevisionId,
    expectedDocumentHash: effective?.agreementHash || order.documentHash,
  }
}

export function orderDocument(order) {
  return order.effective?.document || order.document
}

export function orderIsActive(order) {
  return !order.effective || order.effective.status === 'active'
}

/**
 * The status shown for an invoice row: Draft, Issued, Paid or Overdue.
 * Payments come from the issued detail's balance when it is available.
 */
export function invoiceStatus(item, detail) {
  if (item.status !== 'issued') return { label: 'Draft', tone: 'default' }
  const balance = detail?.payment?.balance
  if (balance && isZeroAmount(balance.outstanding) && !isZeroAmount(detail.invoiceTotal)) return { label: 'Paid', tone: 'success' }
  const due = detail?.document?.dueDate
  if (due && due < todayIso() && (!balance || !isZeroAmount(balance.outstanding))) return { label: 'Overdue', tone: 'warning' }
  return { label: 'Issued', tone: 'info' }
}
