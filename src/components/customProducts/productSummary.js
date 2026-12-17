// Short descriptions of a product's options and price, for the list and the product page.
// Plain functions (no React).

import { formatMoney } from '../projects/quote/money'

const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`

/** "3 colors · 4 sizes" or "One version"; null while colors and sizes are not set up. */
export function optionSummary(configuration) {
  if (!configuration || configuration.mode === 'unresolved') return null
  const parts = (configuration.dimensions || [])
    .filter(({ values }) => values?.length)
    .map(({ label, values }) => plural(values.length, label.trim().toLowerCase()))
  return parts.length ? parts.join(' · ') : 'One version'
}

/**
 * The lowest current price for one piece, from `GET …/pricing/tables`.
 * `{ amount: "$4.50", from: true }` when bigger orders cost less; null without a price.
 */
export function startingPrice(tables) {
  const prices = (tables || [])
    .flatMap((table) => table.breaks || [])
    .map((row) => row.price)
    .filter((price) => Number(price) > 0)
  if (!prices.length) return null
  const lowest = prices.reduce((low, price) => (Number(price) < Number(low) ? price : low))
  return { amount: formatMoney(lowest), from: prices.some((price) => Number(price) !== Number(lowest)) }
}
