export function dateLabel(value) {
  if (value == null || value === '') return '—'
  const date = new Date(
    typeof value === 'number' && value < 1e12 ? value * 1000 : value,
  )
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}
// A calendar date (YYYY-MM-DD), such as a requested in-hands date. It names a day, not a
// moment, so it is shown as that day everywhere instead of shifting with the time zone.
export function calendarDateLabel(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  if (!match) return value || '—'
  const [year, month, day] = match.slice(1).map(Number)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}
// Today as YYYY-MM-DD in the person's own time zone (not UTC, which can be a day off).
export function todayIsoDate() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
// Member labels can arrive as "Name · <internal id>". Show only the name;
// internal ids are never meant for the user.
export function memberLabel(item, fallback = 'Workspace member') {
  const raw = typeof item === 'string' ? item : item?.label || item?.name || ''
  const name = String(raw)
    .split(' · ')
    .filter((part) => !/^[0-9a-f]{24}$/i.test(part.trim()))
    .join(' · ')
    .trim()
  return name || fallback
}
const ADDRESS_FIELD_LABELS = {
  label: 'label', companyName: 'company name', line1: 'street address', line2: 'address line 2',
  city: 'city', region: 'state', stateCode: 'state', postalCode: 'postal code', country: 'country',
}
// "address.postalCode" -> "postal code", for "Missing: ..." hints.
export function addressFieldLabel(field) {
  const key = String(field || '').replace(/^address\./, '')
  return ADDRESS_FIELD_LABELS[key] || key.replace(/([A-Z])/g, ' $1').replaceAll('_', ' ').toLowerCase()
}
export function money(amount, currency = 'USD') {
  return Number.isSafeInteger(amount)
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
        amount / 100,
      )
    : '—'
}
