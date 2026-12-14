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

// The choices for "which pieces" or "how often", by kind of charge.
export const basisLabels = type => (type === 'setup' ? occurrenceLabels : quantityBasisLabels)

// The one choice a project can use today: the server refuses the others there.
export const projectBasis = type => (type === 'setup' ? 'per_location' : 'good')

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

/** The API stores "and up" as a missing or very large upper bound. */
export const isOpenEnd = maxExclusive => maxExclusive == null || maxExclusive >= OPEN_END

/** "1–99", "12", "500+" for a { min, maxExclusive } range. */
export function rangeLabel(range) {
  if (!range) return '—'
  const from = range.min.toLocaleString()
  if (isOpenEnd(range.maxExclusive)) return `${from}+`
  const last = range.maxExclusive - 1
  return last <= range.min ? from : `${from}–${last.toLocaleString()}`
}

/** "$6.50", "$0.125", "$1,200.00": always at least two decimals, never trailing zeros past them. */
export function rateLabel(value, currency = 'USD') {
  if (value == null || value === '') return '—'
  const [whole, fraction = ''] = String(value).split('.')
  const amount = `${Number(whole).toLocaleString('en-US')}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`
  return currency === 'USD' ? `$${amount}` : `${amount} ${currency}`
}

/** How a charge is applied, e.g. "Once per design" or "Good pieces only". */
export function basisLabel(rule) {
  return rule.type === 'setup' ? occurrenceLabels[rule.occurrence] : quantityBasisLabels[rule.quantityBasis]
}

const rangeKey = range => `${range.min}:${isOpenEnd(range.maxExclusive) ? 'up' : range.maxExclusive}`
const cellKey = cell => `${rangeKey(cell.quantity)}|${rangeKey(cell.parameter)}`
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

/** What changed between two saved copies of a matrix, as short plain sentences. */
export function describeChanges(before, after) {
  if (!before || !after) return []
  const lines = []
  if (before.name !== after.name) lines.push(`Renamed from “${before.name}” to “${after.name}”`)
  for (const [field, noun] of [['supplierId', 'decorator'], ['methodId', 'decoration method']]) {
    if (before[field] === after[field]) continue
    lines.push(!after[field] ? `Cleared the ${noun}` : before[field] ? `Changed the ${noun}` : `Chose the ${noun}`)
  }

  const previous = new Map(before.rules.map(rule => [rule.id, rule]))
  const current = new Set(after.rules.map(rule => rule.id))
  for (const rule of after.rules) {
    const name = chargeName(rule.id)
    const old = previous.get(rule.id)
    if (!old) {
      lines.push(`Added “${name}”`)
      continue
    }
    if (old.type !== rule.type) lines.push(`${name}: now ${chargeTypes[rule.type]?.title.toLowerCase() || 'a different charge'}`)
    if (basisLabel(old) !== basisLabel(rule)) lines.push(`${name}: now “${basisLabel(rule) || 'not decided'}”`)
    if (rule.cells || old.cells) {
      const was = new Map((old.cells || []).map(cell => [cellKey(cell), cell]))
      const now = new Map((rule.cells || []).map(cell => [cellKey(cell), cell]))
      const added = [...now.keys()].filter(key => !was.has(key)).length
      const removed = [...was.keys()].filter(key => !now.has(key)).length
      const changed = [...now].filter(([key, cell]) => {
        const prior = was.get(key)
        return prior && (prior.available !== cell.available || prior.cost !== cell.cost || prior.sale !== cell.sale)
      }).length
      const parts = [added && `${plural(added, 'price')} added`, changed && `${changed} changed`, removed && `${removed} removed`].filter(Boolean)
      if (parts.length) lines.push(`${name}: ${parts.join(', ')}`)
    } else {
      if (old.sale !== rule.sale) lines.push(`${name}: client price ${rateLabel(old.sale, after.currency)} → ${rateLabel(rule.sale, after.currency)}`)
      if (old.cost !== rule.cost) lines.push(`${name}: your cost ${rateLabel(old.cost, after.currency)} → ${rateLabel(rule.cost, after.currency)}`)
    }
  }
  for (const rule of before.rules) {
    if (!current.has(rule.id)) lines.push(`Removed “${chargeName(rule.id)}”`)
  }
  return lines
}
