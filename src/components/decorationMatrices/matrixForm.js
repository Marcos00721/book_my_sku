import { OPEN_END, chargeName, chargeTypes, isOpenEnd } from '../../utils/decorationRules'

// The editor keeps everything as text while the user types, then converts
// back to the API shape on save. No React in this file.

const ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/
const RATE_PATTERN = /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$/
const MAX_NUMBER = 1_000_000
export const MAX_CHARGES = 20
export const MAX_ROWS = 100
export const MAX_BYTES = 60_000

export const blankContent = { name: '', currency: 'USD', supplierId: null, methodId: null, rules: [] }

const isTable = type => type === 'color' || type === 'stitch'
const text = value => (value == null ? '' : String(value))
const localKey = () => crypto.randomUUID()

function uniqueId(base, taken) {
  if (!taken.includes(base)) return base
  let index = 2
  while (taken.includes(`${base}_${index}`)) index++
  return `${base}_${index}`
}

export function toForm(content) {
  return {
    name: content.name || '',
    currency: content.currency || 'USD',
    supplierId: content.supplierId || null,
    methodId: content.methodId || null,
    charges: (content.rules || []).map(rule => ({
      key: localKey(),
      source: rule,
      id: rule.id,
      type: rule.type,
      basis: (rule.type === 'setup' ? rule.occurrence : rule.quantityBasis) || '',
      cost: text(rule.cost),
      sale: text(rule.sale),
      rows: (rule.cells || []).map(cell => ({
        key: localKey(),
        source: cell,
        id: cell.id,
        qtyFrom: text(cell.quantity.min),
        qtyTo: isOpenEnd(cell.quantity.maxExclusive) ? '' : text(cell.quantity.maxExclusive - 1),
        unitFrom: text(cell.parameter.min),
        unitTo: isOpenEnd(cell.parameter.maxExclusive) ? '' : text(cell.parameter.maxExclusive - 1),
        offered: cell.available !== false,
        cost: text(cell.cost),
        sale: text(cell.sale),
      })),
    })),
  }
}

export function newCharge(type, charges) {
  return {
    key: localKey(),
    id: uniqueId(chargeTypes[type].newId, charges.map(charge => charge.id)),
    type,
    basis: '',
    cost: '',
    sale: '',
    rows: isTable(type) ? [newRow([], type)] : [],
  }
}

/** A new row carries on where the last one stopped, so price breaks are quick to enter. */
export function newRow(rows, type) {
  const last = rows.at(-1)
  const row = {
    key: localKey(),
    id: uniqueId('cell_1', rows.map(item => item.id)),
    qtyFrom: '1',
    qtyTo: '',
    unitFrom: '1',
    unitTo: type === 'stitch' ? '' : '1',
    offered: true,
    cost: '',
    sale: '',
  }
  if (last) {
    row.unitFrom = last.unitFrom
    row.unitTo = last.unitTo
    if (last.qtyTo && Number(last.qtyTo) < MAX_NUMBER) row.qtyFrom = String(Number(last.qtyTo) + 1)
  }
  return row
}

const range = (from, to) => ({ min: Number(from), maxExclusive: to ? Number(to) + 1 : OPEN_END })

export function toContent(form) {
  return {
    name: form.name,
    currency: form.currency,
    supplierId: form.supplierId || null,
    methodId: form.methodId || null,
    rules: form.charges.map(charge => {
      const setup = charge.type === 'setup'
      const rule = {
        ...charge.source,
        id: charge.id,
        type: charge.type,
        quantityBasis: setup ? undefined : charge.basis || undefined,
        occurrence: setup ? charge.basis || undefined : undefined,
        chargeUnit: charge.basis ? (setup ? 'setup_occurrence' : 'decorated_item') : undefined,
      }
      if (isTable(charge.type)) {
        rule.cells = charge.rows.map(row => ({
          ...row.source,
          id: row.id,
          quantity: range(row.qtyFrom, row.qtyTo),
          parameter: range(row.unitFrom, row.unitTo),
          available: row.offered,
          cost: row.offered ? row.cost || null : null,
          sale: row.offered ? row.sale || null : null,
        }))
      } else {
        rule.cost = charge.cost || null
        rule.sale = charge.sale || null
      }
      return rule
    }),
  }
}

/** Returns the first problem in plain words, or '' when the form can be saved. */
export function checkForm(form) {
  const seen = new Set()
  for (const charge of form.charges) {
    const title = chargeTypes[charge.type].title
    if (!ID_PATTERN.test(charge.id)) return `Give every charge a name that starts with a letter (check “${title}”).`
    if (seen.has(charge.id)) return `Two charges are both named “${chargeName(charge.id)}”. Give each a different name.`
    seen.add(charge.id)
    const name = chargeName(charge.id)

    if (!isTable(charge.type)) {
      if (badRate(charge.cost) || badRate(charge.sale)) return `${name}: enter prices as numbers, like 25 or 25.50.`
      continue
    }
    const unit = chargeTypes[charge.type].unit.toLowerCase()
    for (const [index, row] of charge.rows.entries()) {
      const where = `${name}, row ${index + 1}`
      if (badNumber(row.qtyFrom, true) || badNumber(row.qtyTo)) return `${where}: quantity must be a whole number from 1 to 1,000,000.`
      if (badNumber(row.unitFrom, true) || badNumber(row.unitTo)) return `${where}: ${unit} must be a whole number from 1 to 1,000,000.`
      if (row.qtyTo && Number(row.qtyTo) < Number(row.qtyFrom)) return `${where}: the “to” quantity can’t be smaller than the “from” quantity.`
      if (row.unitTo && Number(row.unitTo) < Number(row.unitFrom)) return `${where}: the “to” ${unit} can’t be smaller than the “from” ${unit}.`
      if (row.offered && (badRate(row.cost) || badRate(row.sale))) return `${where}: enter prices as numbers, like 1.25.`
    }
    const clash = overlappingRows(charge.rows)
    if (clash) return `${name}: rows ${clash[0]} and ${clash[1]} cover the same quantity and ${unit}. Each combination needs just one price.`
  }
  if (new TextEncoder().encode(JSON.stringify(toContent(form))).length > MAX_BYTES) {
    return 'This matrix is too large to save. Remove some rows or charges.'
  }
  return ''
}

const badRate = value => Boolean(value) && !RATE_PATTERN.test(value)

function badNumber(value, required = false) {
  if (!value) return required
  const number = Number(value)
  return !Number.isInteger(number) || number < 1 || number > MAX_NUMBER
}

function overlappingRows(rows) {
  const boxes = rows.map(row => ({ quantity: range(row.qtyFrom, row.qtyTo), unit: range(row.unitFrom, row.unitTo) }))
  for (let a = 0; a < boxes.length; a++) {
    for (let b = a + 1; b < boxes.length; b++) {
      const overlap = (x, y) => x.min < y.maxExclusive && y.min < x.maxExclusive
      if (overlap(boxes[a].quantity, boxes[b].quantity) && overlap(boxes[a].unit, boxes[b].unit)) return [a + 1, b + 1]
    }
  }
  return null
}
