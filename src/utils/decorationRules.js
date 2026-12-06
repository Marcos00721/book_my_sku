// Plain-language labels for decoration matrix charges ("rules" in the API).

export const OPEN_END = 1_000_001 // API upper bound (exclusive) meaning "and up".

export const chargeTypes = {
  color: { title: 'Price by number of colors', short: 'Print (colors)', unit: 'Colors', newId: 'print_price' },
  stitch: { title: 'Price by stitch count', short: 'Embroidery (stitches)', unit: 'Stitches', newId: 'embroidery_price' },
  setup: { title: 'Setup charge', short: 'Setup charge', newId: 'setup' },
  extra: { title: 'Extra charge', short: 'Extra charge', newId: 'extra_charge' },
}

// Which pieces a per-piece charge counts.
export const quantityBasisLabels = {
  attempted: 'Every piece sent for decoration',
  received: 'Pieces received back',
  good: 'Good pieces only',
}

// How often a setup charge applies.
export const occurrenceLabels = {
  per_design: 'Once per design',
  per_location: 'Once per location',
  per_batch: 'Once per batch',
  per_order: 'Once per order',
}

/** A charge is saved with an id like "rush_fee"; people see "Rush fee". */
export function chargeName(id) {
  const text = String(id || '').replaceAll('_', ' ')
  return text ? text[0].toUpperCase() + text.slice(1) : 'Unnamed charge'
}

/** Turns what the user types ("Rush fee") into a valid id ("rush_fee"). */
export function chargeIdFromName(name) {
  return name
    .toLowerCase()
    .replace(/\s/g, '_')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^[^a-z]+/, '')
    .slice(0, 64)
}

/** "1–99", "12", "500+" for a { min, maxExclusive } range. */
export function rangeLabel(range) {
  if (!range) return '—'
  const from = range.min.toLocaleString()
  if (range.maxExclusive >= OPEN_END) return `${from}+`
  const last = range.maxExclusive - 1
  return last <= range.min ? from : `${from}–${last.toLocaleString()}`
}

export function rateLabel(value, currency = 'USD') {
  if (value == null || value === '') return '—'
  return currency === 'USD' ? `$${value}` : `${value} ${currency}`
}
