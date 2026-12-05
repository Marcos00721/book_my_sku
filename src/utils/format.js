export function dateLabel(value) {
  if (value == null || value === '') return '—'
  const date = new Date(
    typeof value === 'number' && value < 1e12 ? value * 1000 : value,
  )
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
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
