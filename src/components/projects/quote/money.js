// The API sends money as exact decimal strings like "18.70" (never floats).
// Sums and quantity × price use whole numbers (BigInt), so nothing is lost to rounding.

export function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '—'
  const [whole, cents = '00'] = String(value).split('.')
  const negative = whole.startsWith('-')
  const digits = negative ? whole.slice(1) : whole
  const withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}$${withCommas}.${cents.padEnd(2, '0')}`
}

// Add "18.70" + "5.00" exactly by working in whole cents (no float rounding).
// Returns null if any amount is unknown.
export function sumMoney(values) {
  let cents = 0n
  for (const value of values) {
    if (value === null || value === undefined) return null
    const [whole, fraction = ''] = String(value).split('.')
    cents += BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2))
  }
  const text = cents.toString().padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

// 150 × "2.125" = "318.75". Same rounding as the server: half a cent rounds up.
// Unit prices can have up to 6 decimals.
export function multiplyMoney(rate, quantity) {
  if (rate === null || rate === undefined) return null
  const [whole, fraction = ''] = String(rate).split('.')
  const micros = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0').slice(0, 6))
  const cents = (micros * BigInt(quantity) + 5_000n) / 10_000n
  const text = cents.toString().padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

// A short friendly sentence for an API blocker code like "SALE_UNKNOWN".
const blockerText = {
  NO_SELECTIONS: 'No options chosen for this product.',
  DEMAND_INCOMPLETE: 'A quantity is missing.',
  CATALOG_UNITS_UNCONFIRMED: 'Packaging is not confirmed on the product.',
  LINE_SOURCE_CHANGED: 'The product changed in the catalog since it was added.',
  LINE_SOURCE_UNAVAILABLE: 'The product is no longer available in the catalog.',
  NO_APPLICABLE_SCHEDULE: 'No current price schedule applies.',
  AMBIGUOUS_SCHEDULE: 'More than one price schedule applies.',
  PROJECT_PRICING_VERSION_UNAVAILABLE: 'The chosen price schedule is not current.',
  PROJECT_PRICING_UNSUPPORTED: 'This kind of price schedule is not supported here.',
  PRICE_TABLE_VARIANT_UNPRICED: 'An option has no price in the price table.',
  SALE_UNKNOWN: 'No sale price for this quantity.',
  STALE_SOURCES: 'The product or its prices changed. Calculate again.',
  PRODUCT_ARCHIVED: 'The product is archived.',
  SUPPLIER_NOT_SELECTABLE: 'The supplier is not active.',
  VARIANT_NOT_SELECTABLE: 'An option is no longer available.',
  QUANTITY_LIMIT: 'The quantity is outside the price schedule.',
  DECORATION_CELL_MISSING: 'There is no logo price yet for this quantity with this many colors or stitches.',
  DECORATION_CELL_UNAVAILABLE: 'The price list says this isn’t offered for this quantity.',
  DECORATION_SALE_UNKNOWN: 'The logo has no client price yet.',
  DECORATION_RULE_INVALID: 'This decoration choice is not valid.',
  DECORATION_QUANTITY_BASIS_UNSUPPORTED: 'This decoration charge type is not supported.',
  DECORATION_SCOPE_UNSUPPORTED: 'This decoration setup type is not supported.',
  DECORATION_SOURCE_UNAVAILABLE: 'The decoration price list is no longer available.',
  DECORATION_VERSION_UNAVAILABLE: 'The decoration price list changed. Choose it again.',
}

export function blockerMessage(blocker) {
  const code = typeof blocker === 'string' ? blocker : blocker?.code
  if (!code) return 'Something needs attention.'
  return blockerText[code] || blocker?.message || code.replaceAll('_', ' ').toLowerCase()
}
