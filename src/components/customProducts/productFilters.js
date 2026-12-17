// Search, filter and count products in the browser: the whole list is already loaded.
// Plain functions (no React).

export const STATUSES = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'draft', label: 'Draft' },
  { value: 'archived', label: 'Archived' },
]

const statusOf = (product) => product.status || 'draft'

/** Lower case and without accents, so typing "cafe" finds "Café". */
function plain(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Every typed word must appear somewhere: name, codes, supplier or category. */
function matches(product, words) {
  const text = plain([
    product.name,
    product.productCode,
    product.supplierItemCode,
    product.supplier?.name,
    product.category?.label,
  ].join(' '))
  return words.every((word) => text.includes(word))
}

/**
 * The products to show, and how many each status tab would show with the other filters on.
 *   filters  { search, status, supplier, category }
 */
export function filterProducts(products, { search = '', status = 'all', supplier = '', category = '' }) {
  const words = plain(search).split(/\s+/).filter(Boolean)
  const counts = Object.fromEntries(STATUSES.map(({ value }) => [value, 0]))
  const items = []
  for (const product of products) {
    if (supplier && product.supplierId !== supplier) continue
    if (category && (product.categoryId || '') !== category) continue
    if (words.length && !matches(product, words)) continue
    const state = statusOf(product)
    counts.all += 1
    counts[state] = (counts[state] || 0) + 1
    if (status === 'all' || state === status) items.push(product)
  }
  return { items, counts }
}

/** The suppliers that have products, by name: [{ value, label }]. */
export function supplierOptions(products) {
  return options(products, (product) => [product.supplierId, product.supplier?.name || 'Unknown supplier'])
}

/** The categories that have products, by name: [{ value, label }]. */
export function categoryOptions(products) {
  return options(products, (product) => [product.categoryId, product.category?.label || 'Unknown category'])
}

function options(products, pick) {
  const found = new Map()
  for (const product of products) {
    const [value, label] = pick(product)
    if (value && !found.has(value)) found.set(value, { value, label })
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label))
}

/** Reads the filters from the page address, ignoring anything that isn't valid. */
export function filtersFromParams(params) {
  const status = params.get('status')
  return {
    search: params.get('q') || '',
    status: STATUSES.some(({ value }) => value === status) ? status : 'all',
    supplier: params.get('supplier') || '',
    category: params.get('category') || '',
    page: Math.max(0, (Number.parseInt(params.get('page'), 10) || 1) - 1),
  }
}

const paramNames = { search: 'q', status: 'status', supplier: 'supplier', category: 'category', page: 'page' }

/** The page address after a change. Changing a filter goes back to the first page. */
export function paramsWith(params, change) {
  const next = new URLSearchParams(params)
  const values = 'page' in change ? change : { ...change, page: 0 }
  for (const [key, value] of Object.entries(values)) {
    const name = paramNames[key]
    const empty = key === 'status' ? value === 'all' : !value
    if (empty) next.delete(name)
    else next.set(name, key === 'page' ? String(value + 1) : value)
  }
  return next
}
