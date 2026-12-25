import { OPEN_END, basisLabels, chargeName, chargeTypes, isOpenEnd, projectBasis } from '../../utils/decorationRules.js'

// The editor keeps everything as text while the user types, then converts
// back to the API shape on save. No React in this file.
//
// A price table is edited as a grid: quantities down the side, colors or stitches
// across the top, and one box per combination. The API stores one "cell" per box.
// Saved cells that don't line up as a grid are edited as a plain list instead.

const ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/
const RATE_PATTERN = /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$/
const MAX_NUMBER = 1_000_000
export const MAX_CHARGES = 20
export const MAX_ROWS = 100 // prices in one table
export const MAX_BYTES = 60_000

export const blankContent = { name: '', currency: 'USD', supplierId: null, methodId: null, rules: [] }

const isTable = type => type === 'color' || type === 'stitch'
const text = value => (value == null ? '' : String(value))
const localKey = () => crypto.randomUUID()
const unitWord = type => chargeTypes[type].unit.toLowerCase()

function uniqueId(base, taken) {
  if (!taken.includes(base)) return base
  let index = 2
  while (taken.includes(`${base}_${index}`)) index++
  return `${base}_${index}`
}

// ---------- Ranges ----------

const rangeEnd = range => (isOpenEnd(range.maxExclusive) ? Infinity : range.maxExclusive)
const rangeKey = range => `${range.min}:${isOpenEnd(range.maxExclusive) ? 'up' : range.maxExclusive}`
const rangeText = range => ({ from: text(range.min), to: isOpenEnd(range.maxExclusive) ? '' : text(range.maxExclusive - 1) })
const range = (from, to) => ({ min: Number(from), maxExclusive: to ? Number(to) + 1 : OPEN_END })
const byStart = (a, b) => a.min - b.min || rangeEnd(a) - rangeEnd(b)

/** A range the user did not change is saved exactly as the server sent it. */
function savedRange(entry) {
  if (entry.source) {
    const was = rangeText(entry.source)
    if (was.from === entry.from && was.to === entry.to) return entry.source
  }
  return range(entry.from, entry.to)
}

/** "50–99", "500+" or "2", from what is typed in a quantity, colors or stitches heading. */
export function breakLabel(entry) {
  const from = Number(entry.from)
  if (!entry.from || !Number.isFinite(from)) return '?'
  if (!entry.to) return `${from.toLocaleString()}+`
  const to = Number(entry.to)
  return to <= from ? from.toLocaleString() : `${from.toLocaleString()}–${to.toLocaleString()}`
}

/** "50–99 pieces with 2 colors" */
export function cellLabel(type, quantity, unit) {
  const count = breakLabel(unit)
  const word = unitWord(type)
  return `${breakLabel(quantity)} pieces with ${count} ${count === '1' ? word.replace(/s$/, '') : word}`
}

// ---------- Grid ----------

export const cellKey = (quantity, unit) => `${quantity.key}|${unit.key}`
const emptyCell = { offered: true, cost: '', sale: '' }

/** The box for one quantity and one colors/stitches heading. A box nobody typed in yet is empty. */
export const cellAt = (charge, quantity, unit) => charge.cells[cellKey(quantity, unit)] || emptyCell

const cellHasValue = cell => Boolean(cell.cost || cell.sale || !cell.offered)

/** A heading left completely empty, with nothing typed under it, is ignored when saving. */
function isBlank(charge, axis, entry) {
  if (entry.from || entry.to) return false
  const others = axis === 'quantities' ? charge.units : charge.quantities
  return others.every(other => !cellHasValue(axis === 'quantities' ? cellAt(charge, entry, other) : cellAt(charge, other, entry)))
}

const usedBreaks = (charge, axis) => charge[axis].filter(entry => !isBlank(charge, axis, entry))

function firstBreak(type, axis) {
  return { key: localKey(), from: '1', to: axis === 'units' && type === 'color' ? '1' : '', touched: true }
}

/**
 * Adds a quantity (or a colors/stitches heading) that carries on where the last one stopped.
 * After an open-ended heading ("100 and up") the new one starts empty: typing where it
 * starts closes the heading before it.
 */
export function addBreak(charge, axis) {
  const list = charge[axis]
  const last = list.at(-1)
  if (!last) return { ...charge, [axis]: [firstBreak(charge.type, axis)] }
  const entry = { key: localKey(), from: '', to: '', touched: true }
  if (last.to && Number(last.to) < MAX_NUMBER) {
    entry.from = String(Number(last.to) + 1)
    // Colors are counted one by one: after "3" comes "4".
    if (axis === 'units' && charge.type === 'color' && last.from === last.to) entry.to = entry.from
  }
  return { ...charge, [axis]: [...list, entry] }
}

/** Changes where a heading starts or stops. */
export function setBreak(charge, axis, key, patch) {
  const list = charge[axis].map(entry => ({ ...entry }))
  const index = list.findIndex(entry => entry.key === key)
  if (index < 0) return charge
  Object.assign(list[index], patch, { touched: true })
  if ('to' in patch) list[index].auto = false
  const before = list[index - 1]
  if ('from' in patch && before && (!before.to || before.auto)) {
    const start = Number(patch.from)
    const fits = patch.from && Number.isInteger(start) && start > Number(before.from)
    before.to = fits ? String(start - 1) : ''
    before.auto = Boolean(fits)
    before.touched = true
  }
  return { ...charge, [axis]: list }
}

export function removeBreak(charge, axis, key) {
  const index = charge[axis].findIndex(entry => entry.key === key)
  if (index < 0) return charge
  const list = charge[axis].filter(entry => entry.key !== key).map(entry => ({ ...entry }))
  // The heading before it was closed by this one; it is open-ended again.
  const before = list[index - 1]
  if (before?.auto && index === list.length) {
    before.to = ''
    before.auto = false
  }
  const cells = Object.fromEntries(Object.entries(charge.cells).filter(([name]) => {
    const [quantity, unit] = name.split('|')
    return (axis === 'quantities' ? quantity : unit) !== key
  }))
  return { ...charge, [axis]: list, cells }
}

export function setCell(charge, quantity, unit, patch) {
  const cell = { ...cellAt(charge, quantity, unit), ...patch, absent: false }
  return { ...charge, cells: { ...charge.cells, [cellKey(quantity, unit)]: cell } }
}

/** True when the price in a box is not the one that was saved. */
export function cellChanged(cell, field) {
  return text(cell.source?.[field]) !== cell[field]
}

// ---------- Typing and pasting prices ----------

/** What a price box keeps while the user types: digits and one decimal point, never "1,25" or "$5". */
export function cleanRate(value) {
  const [whole, ...rest] = value.replace(/[^0-9.]/g, '').split('.')
  return rest.length ? `${whole}.${rest.join('').slice(0, 6)}` : whole
}

/**
 * A pasted value as a price: "$1,250.50" becomes "1250.50". Returns '' for an empty box
 * and null for anything that is not clearly a price, so "1,25" is never read as 125.
 */
export function parseRate(raw) {
  let value = String(raw ?? '').trim().replace(/^\$\s*/, '')
  if (!value) return ''
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)) value = value.replaceAll(',', '')
  if (/^\.\d+$/.test(value)) value = `0${value}`
  if (!/^\d+(\.\d+)?$/.test(value)) return null
  const [whole, fraction] = value.split('.')
  const result = [whole.replace(/^0+(?=\d)/, ''), fraction].filter(part => part != null).join('.')
  return RATE_PATTERN.test(result) ? result : null
}

/** Rows and columns of a copied block, or null when the text is a single value. */
export function pastedBlock(raw) {
  const lines = String(raw ?? '').replace(/\r/g, '').replace(/\n+$/, '').split('\n')
  if (lines.length === 1 && !lines[0].includes('\t')) return null
  return lines.map(line => line.split('\t'))
}

/**
 * Fills prices from a copied block, starting at one box and going right and down.
 * `field` is 'sale' or 'cost': a block pasted into a cost box fills costs.
 */
export function pasteBlock(charge, quantity, unit, field, block) {
  const top = charge.quantities.findIndex(entry => entry.key === quantity.key)
  const left = charge.units.findIndex(entry => entry.key === unit.key)
  let next = charge
  const result = { filled: 0, outside: 0, unreadable: 0 }
  block.forEach((line, down) => line.forEach((raw, across) => {
    const value = parseRate(raw)
    if (value === '') return
    const row = charge.quantities[top + down]
    const column = charge.units[left + across]
    if (!row || !column) result.outside += 1
    else if (value === null) result.unreadable += 1
    else {
      next = setCell(next, row, column, { [field]: value, offered: true })
      result.filled += 1
    }
  }))
  return { charge: next, ...result }
}

// ---------- Raise or lower every price ----------

/**
 * A price changed by a percentage, worked out exactly: 2.30 raised by 5% is 2.415.
 * It keeps up to six decimals, the most the server stores, and rounds half up after that.
 */
export function scaleRate(value, percent) {
  const match = /^(-?)(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(percent).trim())
  if (!RATE_PATTERN.test(value) || !match) return value
  const [whole, fraction = ''] = value.split('.')
  const millionths = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))
  const hundredths = BigInt(match[2]) * 100n + BigInt((match[3] || '').padEnd(2, '0'))
  const factor = 10_000n + (match[1] ? -hundredths : hundredths)
  if (factor <= 0n) return value
  const scaled = (millionths * factor + 5_000n) / 10_000n
  const decimals = (scaled % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0')
  const result = `${scaled / 1_000_000n}.${decimals}`
  return RATE_PATTERN.test(result) ? result : value
}

/** Raises (or, with a minus, lowers) the prices of one charge. `fields` lists 'sale', 'cost' or both. */
export function scaleCharge(charge, fields, percent) {
  const scale = item => Object.fromEntries(fields.filter(field => item[field]).map(field => [field, scaleRate(item[field], percent)]))
  if (!isTable(charge.type)) return { ...charge, ...scale(charge) }
  if (charge.layout === 'list') return { ...charge, rows: charge.rows.map(row => ({ ...row, ...scale(row) })) }
  return {
    ...charge,
    cells: Object.fromEntries(Object.entries(charge.cells).map(([key, cell]) => [key, { ...cell, ...scale(cell) }])),
  }
}

// ---------- From the API ----------

const formCell = cell => ({
  id: cell.id,
  source: cell,
  offered: cell.available !== false,
  cost: text(cell.cost),
  sale: text(cell.sale),
})

/** The grid for saved cells, or null when their ranges cross each other and can't be one. */
function gridFrom(type, cells) {
  const axis = pick => {
    const found = new Map()
    for (const cell of cells) found.set(rangeKey(pick(cell)), pick(cell))
    return [...found.values()].sort(byStart)
  }
  const apart = list => list.every((item, index) => index === 0 || rangeEnd(list[index - 1]) <= item.min)
  const quantityRanges = axis(cell => cell.quantity)
  const unitRanges = axis(cell => cell.parameter)
  if (!apart(quantityRanges) || !apart(unitRanges)) return null

  const heading = item => ({ key: localKey(), ...rangeText(item), source: item })
  // A table saved without prices opens with one empty box, which is only saved once it is used.
  const quantities = cells.length ? quantityRanges.map(heading) : [{ ...firstBreak(type, 'quantities'), touched: false }]
  const units = cells.length ? unitRanges.map(heading) : [{ ...firstBreak(type, 'units'), touched: false }]
  const saved = new Map(cells.map(cell => [`${rangeKey(cell.quantity)}|${rangeKey(cell.parameter)}`, cell]))
  const grid = {}
  for (const quantity of quantities) {
    for (const unit of units) {
      const cell = quantity.source && unit.source && saved.get(`${rangeKey(quantity.source)}|${rangeKey(unit.source)}`)
      grid[cellKey(quantity, unit)] = cell ? formCell(cell) : { ...emptyCell, absent: true }
    }
  }
  return { quantities, units, cells: grid }
}

const listRow = cell => ({
  key: localKey(),
  ...formCell(cell),
  qtyFrom: rangeText(cell.quantity).from,
  qtyTo: rangeText(cell.quantity).to,
  unitFrom: rangeText(cell.parameter).from,
  unitTo: rangeText(cell.parameter).to,
})

export function toForm(content) {
  return {
    name: content.name || '',
    currency: content.currency || 'USD',
    supplierId: content.supplierId || null,
    methodId: content.methodId || null,
    charges: (content.rules || []).map(rule => {
      const charge = {
        key: localKey(),
        source: rule,
        id: rule.id,
        type: rule.type,
        basis: (rule.type === 'setup' ? rule.occurrence : rule.quantityBasis) || '',
        cost: text(rule.cost),
        sale: text(rule.sale),
      }
      if (!isTable(rule.type)) return charge
      const cells = rule.cells || []
      const grid = gridFrom(rule.type, cells)
      if (grid) return { ...charge, layout: 'grid', ...grid, rows: [] }
      // The server returns cells in id order; people read them by quantity.
      const sorted = [...cells].sort((a, b) => byStart(a.quantity, b.quantity) || byStart(a.parameter, b.parameter))
      return { ...charge, layout: 'list', quantities: [], units: [], cells: {}, rows: sorted.map(listRow) }
    }),
  }
}

export function newCharge(type, charges) {
  const charge = {
    key: localKey(),
    id: uniqueId(chargeTypes[type].newId, charges.map(item => item.id)),
    type,
    basis: projectBasis(type),
    cost: '',
    sale: '',
  }
  if (!isTable(type)) return charge
  return { ...charge, layout: 'grid', quantities: [firstBreak(type, 'quantities')], units: [firstBreak(type, 'units')], cells: {}, rows: [] }
}

/** A new list row carries on where the last one stopped, so price breaks are quick to enter. */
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

// ---------- To the API ----------

const rates = item => ({
  available: item.offered,
  cost: item.offered ? item.cost || null : null,
  sale: item.offered ? item.sale || null : null,
})

/** The boxes of a grid that are saved: every one the user can see, except gaps that were already there. */
function gridCells(charge) {
  const result = []
  for (const quantity of usedBreaks(charge, 'quantities')) {
    for (const unit of usedBreaks(charge, 'units')) {
      const cell = cellAt(charge, quantity, unit)
      if (cell.absent && !quantity.touched && !unit.touched) continue
      result.push({ quantity, unit, cell })
    }
  }
  return result
}

function tableCells(charge) {
  if (charge.layout === 'list') {
    return charge.rows.map(row => ({
      ...row.source,
      id: row.id,
      quantity: range(row.qtyFrom, row.qtyTo),
      parameter: range(row.unitFrom, row.unitTo),
      ...rates(row),
    }))
  }
  const boxes = gridCells(charge)
  const taken = boxes.map(box => box.cell.id).filter(Boolean)
  return boxes.map(({ quantity, unit, cell }) => {
    const id = cell.id || uniqueId('cell_1', taken)
    if (!cell.id) taken.push(id)
    return { ...cell.source, id, quantity: savedRange(quantity), parameter: savedRange(unit), ...rates(cell) }
  })
}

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
        rule.cells = tableCells(charge)
      } else {
        rule.cost = charge.cost || null
        rule.sale = charge.sale || null
      }
      return rule
    }),
  }
}

/** Two forms with the same text here would save the same thing. */
export const contentText = form => JSON.stringify(toContent(form))

// ---------- Checks ----------

const badRate = value => Boolean(value) && !RATE_PATTERN.test(value)

function badNumber(value, required = false) {
  if (!value) return required
  const number = Number(value)
  return !Number.isInteger(number) || number < 1 || number > MAX_NUMBER
}

const overlap = (a, b) => a.min < b.maxExclusive && b.min < a.maxExclusive

function overlappingRows(rows) {
  const boxes = rows.map(row => ({ quantity: range(row.qtyFrom, row.qtyTo), unit: range(row.unitFrom, row.unitTo) }))
  for (let a = 0; a < boxes.length; a++) {
    for (let b = a + 1; b < boxes.length; b++) {
      if (overlap(boxes[a].quantity, boxes[b].quantity) && overlap(boxes[a].unit, boxes[b].unit)) return [a, b]
    }
  }
  return null
}

/** Marks where a problem is, so the screen can show it on the exact box. */
export const targets = {
  charge: (charge, field) => `${charge.key}/${field}`,
  heading: (charge, axis, entry) => `${charge.key}/${axis}/${entry.key}`,
  cell: (charge, quantity, unit, field) => `${charge.key}/cell/${cellKey(quantity, unit)}/${field}`,
  row: (charge, row) => `${charge.key}/row/${row.key}`,
}

function headingProblems(charge, axis, name, add) {
  const word = axis === 'quantities' ? 'quantity' : unitWord(charge.type)
  const list = usedBreaks(charge, axis)
  const sound = []
  for (const entry of list) {
    const target = targets.heading(charge, axis, entry)
    if (!entry.from) add(`${name}: enter where each ${axis === 'quantities' ? 'quantity' : `${word} heading`} starts.`, target)
    else if (badNumber(entry.from) || badNumber(entry.to)) add(`${name}: ${word} must be a whole number from 1 to 1,000,000.`, target)
    else if (entry.to && Number(entry.to) < Number(entry.from)) add(`${name}: the “to” ${word} can’t be smaller than the “from” ${word}.`, target)
    else sound.push(entry)
  }
  for (let a = 0; a < sound.length; a++) {
    for (let b = a + 1; b < sound.length; b++) {
      if (!overlap(range(sound[a].from, sound[a].to), range(sound[b].from, sound[b].to))) continue
      add(`${name}: ${axis === 'quantities' ? 'quantities' : word} ${breakLabel(sound[a])} and ${breakLabel(sound[b])} overlap. Each one needs its own ${axis === 'quantities' ? 'row' : 'column'}.`,
        targets.heading(charge, axis, sound[b]))
    }
  }
}

/** Everything that stops the form from being saved: [{ message, target }], most important first. */
export function formProblems(form) {
  const problems = []
  const add = (message, target) => problems.push({ message, target })
  if (!form.name.trim()) add('Enter a name.', 'name')
  const seen = new Set()
  for (const charge of form.charges) {
    const title = chargeTypes[charge.type].title
    if (!ID_PATTERN.test(charge.id)) {
      add(`Give every charge a name that starts with a letter (check “${title}”).`, targets.charge(charge, 'name'))
      continue
    }
    if (seen.has(charge.id)) add(`Two charges are both named “${chargeName(charge.id)}”. Give each a different name.`, targets.charge(charge, 'name'))
    seen.add(charge.id)
    const name = chargeName(charge.id)

    if (!isTable(charge.type)) {
      for (const field of ['cost', 'sale']) {
        if (badRate(charge[field])) add(`${name}: enter prices as numbers, like 25 or 25.50.`, targets.charge(charge, field))
      }
      continue
    }
    const unit = unitWord(charge.type)
    if (charge.layout === 'list') {
      const before = problems.length
      for (const [index, row] of charge.rows.entries()) {
        const where = `${name}, row ${index + 1}`
        const target = targets.row(charge, row)
        if (badNumber(row.qtyFrom, true) || badNumber(row.qtyTo)) add(`${where}: quantity must be a whole number from 1 to 1,000,000.`, target)
        else if (badNumber(row.unitFrom, true) || badNumber(row.unitTo)) add(`${where}: ${unit} must be a whole number from 1 to 1,000,000.`, target)
        else if (row.qtyTo && Number(row.qtyTo) < Number(row.qtyFrom)) add(`${where}: the “to” quantity can’t be smaller than the “from” quantity.`, target)
        else if (row.unitTo && Number(row.unitTo) < Number(row.unitFrom)) add(`${where}: the “to” ${unit} can’t be smaller than the “from” ${unit}.`, target)
        else if (row.offered && (badRate(row.cost) || badRate(row.sale))) add(`${where}: enter prices as numbers, like 1.25.`, target)
      }
      if (problems.length > before) continue
      const clash = overlappingRows(charge.rows)
      if (clash) {
        add(`${name}: rows ${clash[0] + 1} and ${clash[1] + 1} cover the same quantity and ${unit}. Each combination needs just one price.`,
          targets.row(charge, charge.rows[clash[1]]))
      }
      if (charge.rows.length > MAX_ROWS) add(`${name}: a table can hold up to ${MAX_ROWS} prices.`, targets.charge(charge, 'table'))
      continue
    }
    headingProblems(charge, 'quantities', name, add)
    headingProblems(charge, 'units', name, add)
    const quantities = usedBreaks(charge, 'quantities')
    const units = usedBreaks(charge, 'units')
    for (const quantity of quantities) {
      for (const column of units) {
        const cell = cellAt(charge, quantity, column)
        if (!cell.offered) continue
        for (const field of ['sale', 'cost']) {
          if (badRate(cell[field])) add(`${name}, ${cellLabel(charge.type, quantity, column)}: enter prices as numbers, like 1.25.`, targets.cell(charge, quantity, column, field))
        }
      }
    }
    if (quantities.length * units.length > MAX_ROWS) {
      add(`${name}: a table can hold up to ${MAX_ROWS} prices. Remove a row or a column.`, targets.charge(charge, 'table'))
    }
  }
  if (!problems.length && new TextEncoder().encode(contentText(form)).length > MAX_BYTES) {
    add('This matrix is too large to save. Remove some prices or charges.', 'form')
  }
  return problems
}

/** Returns the first problem in plain words, or '' when the form can be saved. */
export const checkForm = form => formProblems(form)[0]?.message || ''

/** What is still missing before the matrix can be published, in plain words. */
export function publishChecklist(content) {
  const result = []
  if (!content.supplierId) result.push('Choose the decorator.')
  if (!content.methodId) result.push('Choose the decoration method.')
  if (!content.rules.length) result.push('Add at least one charge.')
  for (const rule of content.rules) {
    const name = chargeName(rule.id)
    if (rule.type === 'setup' ? !rule.occurrence : !rule.quantityBasis) {
      result.push(`${name}: choose ${rule.type === 'setup' ? 'how often it’s charged' : 'which pieces are charged'}.`)
    }
    if (rule.cells && !rule.cells.length) result.push(`${name}: add at least one price.`)
  }
  return result
}

/** The same list for a form being edited, with the place each item is fixed. */
export function publishProblems(form) {
  const problems = []
  const add = (message, target) => problems.push({ message, target })
  if (!form.supplierId) add('Choose the decorator.', 'supplier')
  if (!form.methodId) add('Choose the decoration method.', 'method')
  if (!form.charges.length) add('Add at least one charge.', 'charges')
  const content = toContent(form)
  form.charges.forEach((charge, index) => {
    const name = chargeName(charge.id)
    const setup = charge.type === 'setup'
    if (!charge.basis) add(`${name}: choose ${setup ? 'how often it’s charged' : 'which pieces are charged'}.`, targets.charge(charge, 'basis'))
    if (isTable(charge.type) && !content.rules[index].cells.length) add(`${name}: add at least one price.`, targets.charge(charge, 'table'))
  })
  return problems
}

/** Everything that stops a project from using these prices. */
export function projectProblems(form) {
  if (!form.name.trim()) return [{ message: 'Enter a name.', target: 'name' }]
  const todo = publishProblems(form)
  const prices = form.charges.filter(charge => isTable(charge.type))
  if (form.supplierId && form.methodId && !prices.length) return [{ message: 'Add a price by number of colors or by stitch count.', target: 'charges' }]
  if (todo.length) return todo
  const problems = []
  const add = (message, target) => problems.push({ message, target })
  for (const charge of prices) {
    if (charge.basis !== projectBasis(charge.type)) {
      add(`${chargeName(charge.id)}: choose “${basisLabels(charge.type)[projectBasis(charge.type)]}”, so projects can use this price.`, targets.charge(charge, 'basis'))
    }
  }
  for (const charge of form.charges) {
    const name = chargeName(charge.id)
    if (!isTable(charge.type)) {
      if (!charge.sale) add(`${name}: enter the client price. Enter 0 if it’s free.`, targets.charge(charge, 'sale'))
    } else if (charge.layout === 'list') {
      charge.rows.forEach((row, index) => {
        if (row.offered && !row.sale) add(`${name}, row ${index + 1}: enter the client price.`, targets.row(charge, row))
      })
    } else {
      for (const { quantity, unit, cell } of gridCells(charge)) {
        if (cell.offered && !cell.sale) add(`${name}, ${cellLabel(charge.type, quantity, unit)}: enter the client price.`, targets.cell(charge, quantity, unit, 'sale'))
      }
    }
  }
  return problems
}

/** The first thing that stops a project from using these prices, or ''. */
export const checkForProject = form => projectProblems(form)[0]?.message || ''

/**
 * Things worth a look that don't stop a save: quantities nobody priced and empty client prices.
 * A quote for a quantity with no price gets no decoration price.
 */
export function tableHints(charge) {
  if (!isTable(charge.type) || charge.layout !== 'grid') return []
  const hints = []
  const quantities = usedBreaks(charge, 'quantities')
    .filter(entry => entry.from && !badNumber(entry.from) && !badNumber(entry.to))
    .map(entry => range(entry.from, entry.to))
    .sort(byStart)
  if (!quantities.length) return hints
  // While quantities overlap, that is the thing to fix first.
  if (quantities.some((item, index) => index > 0 && rangeEnd(quantities[index - 1]) > item.min)) return hints
  const pieces = (from, to) => (to == null ? `more than ${(from - 1).toLocaleString()}` : from === to ? from.toLocaleString() : `${from.toLocaleString()}–${to.toLocaleString()}`)
  if (quantities[0].min > 1) hints.push(`No price for ${pieces(1, quantities[0].min - 1)} pieces.`)
  quantities.forEach((item, index) => {
    const next = quantities[index + 1]
    if (next && item.maxExclusive < next.min) hints.push(`No price for ${pieces(item.maxExclusive, next.min - 1)} pieces.`)
  })
  const last = quantities.at(-1)
  if (!isOpenEnd(last.maxExclusive)) hints.push(`No price for ${pieces(last.maxExclusive)} pieces. Leave the last “to” box empty for “and up”.`)
  // A table nobody has started on needs no reminder.
  const boxes = gridCells(charge).filter(({ cell }) => cell.offered)
  const empty = boxes.filter(({ cell }) => !cell.sale).length
  if (empty && empty < boxes.length) hints.push(`${empty} client ${empty === 1 ? 'price is' : 'prices are'} still empty.`)
  return hints
}

/** A saved price list, with the piece count set to the one projects can use. */
export function forProject(form) {
  return {
    ...form,
    charges: form.charges.map(charge => charge.type === 'setup' ? charge : { ...charge, basis: projectBasis(charge.type) }),
  }
}
