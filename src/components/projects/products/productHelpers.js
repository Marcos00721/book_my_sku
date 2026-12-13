// Rules behind the Products screen: size and color boxes, quantities and live amounts.
// Plain functions (no React) so they are easy to read and test.

import { hasRichTextContent } from '../../../utils/richText.js'
import { multiplyMoney, sumMoney } from '../quote/money.js'

const MAX_QUANTITY = 1_000_000

// ---------- Options: every size / color the user can enter a quantity for ----------

// "Red / Large", or "Standard option" for a product without choices.
export function optionName(tuple) {
  return tuple.map(entry => entry.valueLabel).join(' / ') || 'Standard option'
}

function cleanTuple(entries) {
  return (entries || []).map((entry, index) => ({
    dimensionId: entry.dimensionId ?? `option-${index}`,
    dimensionLabel: entry.dimensionLabel ?? '',
    valueId: entry.valueId ?? entry.valueLabel,
    valueLabel: entry.valueLabel,
  }))
}

/**
 * The catalog's options plus the ones saved on the line. `variants` is undefined
 * until the catalog has loaded; then only the saved options are known.
 * `retired` marks a saved option that is no longer sold.
 */
export function buildOptions(line, variants) {
  const saved = new Map(line.selections.map(selection => [selection.variantId, selection]))
  const options = (variants || []).map(variant => ({
    variantId: variant.id,
    selectionId: saved.get(variant.id)?.id ?? null,
    tuple: cleanTuple(variant.selections),
    partCode: variant.partCode || '',
    retired: false,
  }))
  const known = new Set(options.map(option => option.variantId))
  for (const selection of line.selections) {
    if (known.has(selection.variantId)) continue
    options.push({
      variantId: selection.variantId,
      selectionId: selection.id,
      tuple: cleanTuple(selection.display?.tuple),
      partCode: selection.display?.partCode || '',
      retired: Boolean(variants),
    })
  }
  return nameOptions(options)
}

// Options that would read the same get their part code added, so they can be told apart.
function nameOptions(options) {
  const names = options.map(option => optionName(option.tuple))
  return options.map((option, index) => {
    const twin = names.some((name, other) => other !== index && name === names[index])
    return { ...option, name: twin && option.partCode ? `${names[index]} · ${option.partCode}` : names[index] }
  })
}

/**
 * Arrange options the way people read them:
 *   single  one "How many?" box
 *   boxes   one row of boxes (only sizes, or only colors)
 *   table   colors down the side, sizes across the top
 * Options that don't fit the product's current choices are listed under `retired`.
 */
export function buildGrid(options, configuration) {
  const live = options.filter(option => !option.retired)
  const retired = options.filter(option => option.retired)
  if (live.length === 1 && !live[0].tuple.length) {
    return { kind: 'single', columns: [], rows: [{ id: 'all', label: '', cells: live }], retired }
  }

  const dimensions = usedDimensions(live, configuration)
  const fits = dimensions.length > 0 && live.every(option => option.tuple.length === dimensions.length
    && dimensions.every(dimension => valueOf(option, dimension.id)))
  if (!fits) {
    return {
      kind: 'boxes', retired, rowLabel: '', columnLabel: '',
      columns: live.map(option => ({ id: option.variantId, label: option.name })),
      rows: [{ id: 'all', label: '', cells: live }],
    }
  }

  // Sizes go across the top, because that is how orders are written down.
  const across = dimensions.find(dimension => /size/i.test(dimension.label)) || dimensions.at(-1)
  const down = dimensions.filter(dimension => dimension !== across)
  const rows = new Map()
  for (const option of live) {
    const id = down.map(dimension => valueOf(option, dimension.id).valueId).join('|')
    if (!rows.has(id)) {
      rows.set(id, {
        id,
        label: down.map(dimension => valueOf(option, dimension.id).valueLabel).join(' / '),
        order: down.map(dimension => dimension.values.findIndex(value => value.id === valueOf(option, dimension.id).valueId)),
        byColumn: new Map(),
      })
    }
    rows.get(id).byColumn.set(valueOf(option, across.id).valueId, option)
  }
  const sorted = [...rows.values()].sort((a, b) => {
    for (let index = 0; index < a.order.length; index += 1) {
      if (a.order[index] !== b.order[index]) return a.order[index] - b.order[index]
    }
    return 0
  })
  return {
    kind: down.length ? 'table' : 'boxes',
    rowLabel: down.map(dimension => dimension.label).filter(Boolean).join(' / '),
    columnLabel: across.label,
    columns: across.values,
    rows: sorted.map(row => ({ id: row.id, label: row.label, cells: across.values.map(value => row.byColumn.get(value.id) || null) })),
    retired,
  }
}

function valueOf(option, dimensionId) {
  return option.tuple.find(entry => entry.dimensionId === dimensionId)
}

// The product's own order of colors and sizes, limited to the ones that can be ordered.
function usedDimensions(options, configuration) {
  const found = new Map()
  for (const option of options) {
    for (const entry of option.tuple) {
      if (!found.has(entry.dimensionId)) found.set(entry.dimensionId, { id: entry.dimensionId, label: entry.dimensionLabel, values: new Map() })
      found.get(entry.dimensionId).values.set(entry.valueId, entry.valueLabel)
    }
  }
  const setUp = configuration?.dimensions || []
  const order = [...setUp.map(dimension => dimension.id).filter(id => found.has(id)), ...[...found.keys()].filter(id => !setUp.some(dimension => dimension.id === id))]
  return order.map(id => {
    const dimension = found.get(id)
    const setUpDimension = setUp.find(item => item.id === id)
    const wanted = (setUpDimension?.values || []).map(value => value.id).filter(valueId => dimension.values.has(valueId))
    const extra = [...dimension.values.keys()].filter(valueId => !wanted.includes(valueId))
    return {
      id,
      label: setUpDimension?.label || dimension.label,
      values: [...wanted, ...extra].map(valueId => ({ id: valueId, label: dimension.values.get(valueId) })),
    }
  })
}

// ---------- Quantities: { [variantId]: "120" } as typed ----------

export function savedQuantities(line) {
  const result = {}
  for (const selection of line.selections) {
    if (selection.demandEach != null) result[selection.variantId] = String(selection.demandEach)
  }
  return result
}

// Digits only, without leading zeros, so a box never holds "1e3", "-5" or "0".
export function cleanQuantity(value) {
  return String(value).replace(/\D/g, '').replace(/^0+/, '')
}

export function totalQuantity(quantities) {
  return Object.values(quantities).reduce((sum, value) => sum + (Number(value) || 0), 0)
}

export function cleanNote(note) {
  return hasRichTextContent(note) ? note : ''
}

// `edit` holds what the user typed for this line: { quantities, note }. Both are optional.
export function lineChanged(line, edit) {
  if (!edit) return false
  if (edit.note !== undefined && cleanNote(edit.note) !== (line.note || '')) return true
  if (!edit.quantities) return false
  const saved = savedQuantities(line)
  return [...new Set([...Object.keys(saved), ...Object.keys(edit.quantities)])]
    .some(variantId => (saved[variantId] || '') !== (edit.quantities[variantId] || ''))
}

/**
 * The PATCH body for a changed line, null when nothing changed,
 * or a message when the change can't be saved.
 */
export function buildLineEdit({ line, setRevision, edit, product }) {
  if (!lineChanged(line, edit)) return null
  const add = []
  const update = []
  const remove = []
  // Asking for more than before must be checked against the current catalog.
  let needsCatalogCheck = false

  if (edit.quantities) {
    if (totalQuantity(edit.quantities) > MAX_QUANTITY) {
      return `The total for ${line.catalog.productName} can’t be more than 1,000,000.`
    }
    const saved = new Map(line.selections.map(selection => [selection.variantId, selection]))
    for (const selection of line.selections) {
      const quantity = Number(edit.quantities[selection.variantId]) || null
      if (quantity === null) {
        if (selection.demandEach != null) remove.push(selection.id)
      } else if (quantity !== selection.demandEach) {
        update.push({ selectionId: selection.id, demandEach: quantity })
        if (selection.demandEach == null || quantity > selection.demandEach) needsCatalogCheck = true
      }
    }
    for (const [variantId, value] of Object.entries(edit.quantities)) {
      if (value && !saved.has(variantId)) add.push({ variantId, demandEach: Number(value) })
    }
    if (add.length) needsCatalogCheck = true
  }

  const payload = { expectedSetRevision: setRevision, expectedLineRevision: line.revision }
  const changes = {}
  if (add.length) changes.add = add
  if (update.length) changes.update = update
  if (remove.length) changes.remove = remove
  if (Object.keys(changes).length) payload.changes = changes
  if (edit.note !== undefined && cleanNote(edit.note) !== (line.note || '')) payload.note = cleanNote(edit.note) || null
  if (!payload.changes && payload.note === undefined) return null
  if (needsCatalogCheck) {
    if (!product) return `${line.catalog.productName} is still loading. Try again in a moment.`
    payload.expectedProductRevision = product.revision
    payload.expectedSupplierRevision = product.supplier?.revision ?? 0
  }
  return payload
}

// ---------- Live amounts ----------

/**
 * What a product costs for the quantities on screen, using the selling prices
 * from its price list. Each size / color is priced by its own quantity, like the server does.
 *   state: 'empty'    no quantity yet
 *          'ok'       `amount` is known; `rate` too when every piece costs the same
 *          'unpriced' the price list has no price for `names`
 *          'unknown'  no price list to work with
 */
export function estimateAmount(options, quantities, choice) {
  const chosen = options.filter(option => Number(quantities[option.variantId]) > 0)
  const pieces = chosen.reduce((sum, option) => sum + Number(quantities[option.variantId]), 0)
  if (!chosen.length) return { state: 'empty', pieces: 0, amount: null }
  if (!choice?.rates) return { state: 'unknown', pieces, amount: null }

  const rates = chosen.map(option => priceFor(choice.rates[option.variantId], Number(quantities[option.variantId])))
  const missing = chosen.filter((option, index) => rates[index] === null)
  if (missing.length) {
    const startsAt = missing.map(option => firstPricedQuantity(choice.rates[option.variantId])).find(value => value > 1) || null
    return { state: 'unpriced', pieces, amount: null, names: missing.map(option => option.name), startsAt }
  }
  return {
    state: 'ok', pieces,
    amount: sumMoney(chosen.map((option, index) => multiplyMoney(rates[index], quantities[option.variantId]))),
    rate: rates.every(rate => rate === rates[0]) ? rates[0] : null,
  }
}

function priceFor(bands, quantity) {
  const band = (bands || []).find(item => quantity >= item.from && (item.until === null || quantity < item.until))
  return band?.price ?? null
}

function firstPricedQuantity(bands) {
  return (bands || []).find(band => band.price !== null)?.from ?? 0
}

export function pieces(count) {
  return `${count.toLocaleString()} ${count === 1 ? 'piece' : 'pieces'}`
}
