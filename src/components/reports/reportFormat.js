// Formatting and plain-English labels shared by every report.
// Reports send counts as numbers or exact digit strings, and money as exact
// decimal strings ("1234.50"). Nothing here does float maths on money.
import { formatMoney } from '../projects/quote/money.js'

export { formatMoney }

// 1234 or "1234" -> "1,234". Digit strings stay exact through BigInt.
export function formatCount(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value.toLocaleString()
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value).toLocaleString()
  return '—'
}

// A null total means the source was incomplete, never zero.
export function moneyOrNote(value, note = 'Incomplete') {
  return value === null || value === undefined ? note : formatMoney(value)
}

// "SUPPLIER_PROOF_HOLD" -> "Supplier proof hold", for codes we have no wording for.
export function humanize(code) {
  const text = String(code || '').toLowerCase().replaceAll('_', ' ').trim()
  return text ? text[0].toUpperCase() + text.slice(1) : 'Unknown'
}

// The current person in one of a project's roles (owner, order rep…).
export function responsible(row, field) {
  return row.responsibilities?.find((entry) => entry.field === field)?.actor?.label || ''
}

// Opens the project, on the step that holds this record (quote, approval or invoice).
export function projectHref(reference, step) {
  return `/app/projects/${encodeURIComponent(reference)}${step ? `?step=${step}` : ''}`
}

// The person's own time zone, sent to reports that work out "today" or "past due".
export function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

// Start of a calendar day in the person's time zone, as the exact instant the API wants.
export function localDayStart(isoDate, addDays = 0) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day + addDays).toISOString()
}

// Select options: "Any …" first (sends nothing), then each state from a labels map.
export function choices(anyLabel, map) {
  return [
    { value: '', label: anyLabel },
    ...Object.entries(map).map(([value, entry]) => ({ value, label: entry.label || entry })),
  ]
}

// Badge text and colour for each state a report can return.
export const labels = {
  lifecycle: {
    open: { label: 'Open', tone: 'info' },
    completed: { label: 'Completed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'default' },
  },
  deadline: {
    missing: { label: 'No date', tone: 'default' },
    elapsed: { label: 'Date passed', tone: 'danger' },
    today: { label: 'Due today', tone: 'warning' },
    upcoming: { label: 'Upcoming', tone: 'info' },
  },
  area: {
    commercial: 'Sales',
    fulfillment: 'Delivery',
    receivables: 'Payments',
    authority: 'Access',
  },
  quote: {
    active: { label: 'Active', tone: 'success' },
    expired: { label: 'Expired', tone: 'warning' },
    withdrawn: { label: 'Withdrawn', tone: 'default' },
    unissued: { label: 'Not sent yet', tone: 'info' },
  },
  invoice: {
    unpaid: { label: 'Unpaid', tone: 'warning' },
    partially_paid: { label: 'Part paid', tone: 'info' },
    paid: { label: 'Paid', tone: 'success' },
    requires_review: { label: 'Needs review', tone: 'danger' },
    cancelled: { label: 'Cancelled', tone: 'default' },
    fully_credited: { label: 'Credited', tone: 'default' },
    no_payment_required: { label: 'Nothing to pay', tone: 'default' },
  },
  progress: {
    complete: { label: 'Complete', tone: 'success' },
    incomplete: { label: 'In progress', tone: 'info' },
    exception: { label: 'Problem', tone: 'danger' },
  },
  closure: {
    open: { label: 'Open', tone: 'info' },
    closed: { label: 'Closed', tone: 'default' },
  },
  sent: {
    not_recorded: 'Not sent',
    mail_reserved: 'Email queued',
    submission_admitted: 'Emailed',
    manual_communication_recorded: 'Sent (noted by team)',
  },
  supplierRole: { goods: 'Goods', decoration: 'Decoration' },
  order: {
    active: { label: 'Active', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'default' },
  },
  itemKind: { goods: 'Product', decoration: 'Decoration', cancelled_scope: 'Cancelled order' },
  decorationType: { run: 'Run charge', extra: 'Extra charge', setup: 'Setup' },
  stage: { handoff: 'Handoff', arrival: 'Arrival', production: 'Production', exception: 'Problem' },
}

// The backend's project blocker codes, in plain words.
const blockerWords = {
  COMMERCIAL_CHANGE_PENDING: 'Order change waiting',
  COMMERCIAL_HOLD_OPEN: 'Order on hold',
  FULFILLMENT_OUTSTANDING: 'Delivery not finished',
  BILLING_COVERAGE_INCOMPLETE: 'Not fully invoiced',
  FINANCIAL_OPERATION_PENDING: 'Payment step waiting',
  CUSTOMER_DUE: 'Client owes money',
  CUSTOMER_ALLOCATED_EXCESS: 'Client overpaid',
  CUSTOMER_UNAPPLIED_FUNDS: 'Payment not matched',
  CUSTOMER_RECONCILIATION_REQUIRED: 'Payments need checking',
  BILLING_SOURCE_REVIEW_REQUIRED: 'Invoice source needs checking',
  NO_PO_FULFILLMENT_OVERLAP: 'Delivery records overlap',
  NO_PO_ORIGINAL_SCOPE_REVIEW_REQUIRED: 'Original order needs checking',
}

export function blockerLabel(code) {
  return blockerWords[code] || humanize(code)
}

export function blockerText(items) {
  return (items || []).map((item) => blockerLabel(item.code)).join('; ')
}
