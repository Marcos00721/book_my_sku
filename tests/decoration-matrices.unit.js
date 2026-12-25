import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addBreak, cellAt, checkForm, formProblems, newCharge, parseRate, pasteBlock, pastedBlock, publishProblems, removeBreak, scaleCharge, scaleRate,
  setBreak, setCell, tableHints, toContent, toForm,
} from '../src/components/decorationMatrices/matrixForm.js'

const form = (...charges) => ({ name: 'Screen print', currency: 'USD', supplierId: null, methodId: null, charges })
const range = (min, maxExclusive) => ({ min, maxExclusive })
const cell = (id, quantity, parameter, sale, cost = null) => ({ id, quantity, parameter, available: true, cost, sale })
const rule = cells => ({ id: 'print_price', type: 'color', quantityBasis: 'good', chargeUnit: 'decorated_item', cells })
const saved = cells => ({ name: 'Screen print', currency: 'USD', supplierId: null, methodId: null, rules: [rule(cells)] })
const labels = list => list.map(item => `${item.from}-${item.to || 'up'}`)

/** Five quantities and four color counts, typed the way a person does it. */
function typicalTable() {
  let charge = newCharge('color', [])
  for (const start of ['50', '100', '250', '500']) {
    charge = addBreak(charge, 'quantities')
    charge = setBreak(charge, 'quantities', charge.quantities.at(-1).key, { from: start })
  }
  for (let added = 0; added < 3; added++) charge = addBreak(charge, 'units')
  return charge
}

test('each quantity is typed once: where the next one starts closes the one before', () => {
  const charge = typicalTable()
  assert.deepEqual(labels(charge.quantities), ['1-49', '50-99', '100-249', '250-499', '500-up'])
  assert.deepEqual(labels(charge.units), ['1-1', '2-2', '3-3', '4-4'])
  const content = toContent(form(charge))
  assert.equal(content.rules[0].cells.length, 20)
  assert.deepEqual(content.rules[0].cells[0], { id: 'cell_1', quantity: range(1, 50), parameter: range(1, 2), available: true, cost: null, sale: null })
  assert.equal(new Set(content.rules[0].cells.map(item => item.id)).size, 20)
  assert.equal(checkForm(form(charge)), '')
})

test('removing the last quantity opens the one before it again, and its prices go with it', () => {
  let charge = typicalTable()
  charge = setCell(charge, charge.quantities[4], charge.units[0], { sale: '1.10' })
  charge = removeBreak(charge, 'quantities', charge.quantities[4].key)
  assert.deepEqual(labels(charge.quantities), ['1-49', '50-99', '100-249', '250-up'])
  assert.equal(toContent(form(charge)).rules[0].cells.some(item => item.sale === '1.10'), false)
})

test('a saved table opens in quantity order, whatever order the server returns it in', () => {
  const cells = []
  let number = 0
  for (const quantity of [range(1, 50), range(50, 100), range(100, null)]) {
    for (const parameter of [range(1, 2), range(2, 3), range(3, 4), range(4, 5)]) cells.push(cell(`cell_1_${number += 1}`, quantity, parameter, `${number}.00`))
  }
  const byId = cells.toSorted((a, b) => (a.id < b.id ? -1 : 1))
  assert.equal(byId[1].id, 'cell_1_10')
  const [charge] = toForm(saved(byId)).charges
  assert.equal(charge.layout, 'grid')
  assert.deepEqual(labels(charge.quantities), ['1-49', '50-99', '100-up'])
  assert.equal(cellAt(charge, charge.quantities[1], charge.units[2]).sale, '7.00')
  // Nothing was touched, so the same cells are saved again, ids and "and up" included.
  const again = toContent(toForm(saved(byId))).rules[0].cells.toSorted((a, b) => (a.id < b.id ? -1 : 1))
  assert.deepEqual(again, byId)
})

test('a gap that was already in a saved table is not filled with an empty price', () => {
  const start = toForm(saved([cell('a', range(1, 50), range(1, 2), '1.00'), cell('b', range(50, null), range(2, 3), '2.00')]))
  assert.equal(toContent(start).rules[0].cells.length, 2)
  const [charge] = start.charges
  const typed = setCell(charge, charge.quantities[0], charge.units[1], { sale: '1.50' })
  const cells = toContent({ ...start, charges: [typed] }).rules[0].cells
  assert.equal(cells.length, 3)
  assert.deepEqual(cells[1], { id: 'cell_1', quantity: range(1, 50), parameter: range(2, 3), available: true, cost: null, sale: '1.50' })
})

test('saved prices whose ranges cross each other open as a list and save unchanged', () => {
  const cells = [cell('a', range(1, 100), range(1, 3), '1.00'), cell('b', range(1, 50), range(3, 4), '2.00')]
  const opened = toForm(saved(cells))
  assert.equal(opened.charges[0].layout, 'list')
  assert.equal(opened.charges[0].rows.length, 2)
  assert.equal(checkForm(opened), '')
})

test('problems name the quantity and colors, and point at the exact box', () => {
  let charge = newCharge('color', [])
  charge = addBreak(charge, 'quantities')
  charge = setBreak(charge, 'quantities', charge.quantities[1].key, { from: '50' })
  charge = setBreak(charge, 'quantities', charge.quantities[0].key, { to: '' })
  const [overlap] = formProblems(form(charge))
  assert.equal(overlap.message, 'Print price: quantities 1+ and 50+ overlap. Each one needs its own row.')
  assert.equal(overlap.target, `${charge.key}/quantities/${charge.quantities[1].key}`)

  const priced = newCharge('color', [])
  const bad = setCell(priced, priced.quantities[0], priced.units[0], { sale: '1.' })
  assert.equal(formProblems(form(bad))[0].message, 'Print price, 1+ pieces with 1 color: enter prices as numbers, like 1.25.')
  assert.equal(formProblems({ ...form(), name: ' ' })[0].message, 'Enter a name.')
  assert.deepEqual(publishProblems(form()).map(item => item.target), ['supplier', 'method', 'charges'])
})

test('an empty row or column left at the end is ignored', () => {
  const charge = addBreak(addBreak(newCharge('color', []), 'quantities'), 'units')
  assert.equal(charge.quantities[1].from, '')
  assert.equal(checkForm(form(charge)), '')
  assert.equal(toContent(form(charge)).rules[0].cells.length, 2)
})

test('a block copied from a spreadsheet fills the table from the box it is pasted in', () => {
  const charge = typicalTable()
  const block = pastedBlock('2.10\t2.60\t3.10\t3.60\r\n1.80\t$2.30\t2.80\t3.30\r\n1,25\t1,250.50\t\t9\t77\r\n')
  const result = pasteBlock(charge, charge.quantities[0], charge.units[0], 'sale', block)
  assert.deepEqual([result.filled, result.unreadable, result.outside], [10, 1, 1])
  assert.equal(cellAt(result.charge, charge.quantities[1], charge.units[1]).sale, '2.30')
  assert.equal(cellAt(result.charge, charge.quantities[2], charge.units[0]).sale, '')
  assert.equal(cellAt(result.charge, charge.quantities[2], charge.units[1]).sale, '1250.50')
  assert.equal(cellAt(result.charge, charge.quantities[0], charge.units[0]).cost, '')
  assert.equal(pastedBlock('2.50\r\n'), null)
})

test('pasted text is only a price when it clearly is one', () => {
  assert.equal(parseRate('$1,250.50'), '1250.50')
  assert.equal(parseRate(' .5 '), '0.5')
  assert.equal(parseRate('007'), '7')
  assert.equal(parseRate(''), '')
  for (const unclear of ['1,25', '2.5 each', '-3', '1.2345678', 'n/a']) assert.equal(parseRate(unclear), null)
})

test('raising prices by a percent is exact, and keeps at most six decimals', () => {
  assert.equal(scaleRate('2.30', '5'), '2.415')
  assert.equal(scaleRate('2.30', '-10'), '2.07')
  assert.equal(scaleRate('10', '2.5'), '10.25')
  assert.equal(scaleRate('0.333333', '33.33'), '0.444433')
  assert.equal(scaleRate('2.30', '-100'), '2.30')
  let charge = newCharge('color', [])
  charge = setCell(charge, charge.quantities[0], charge.units[0], { sale: '2.00', cost: '1.00' })
  const raised = scaleCharge(charge, ['sale'], '10')
  assert.deepEqual([cellAt(raised, charge.quantities[0], charge.units[0]).sale, cellAt(raised, charge.quantities[0], charge.units[0]).cost], ['2.20', '1.00'])
  assert.equal(scaleCharge({ ...newCharge('setup', []), sale: '50', cost: '20' }, ['sale', 'cost'], '10').cost, '22.00')
})

test('quantities without a price are pointed out before saving', () => {
  let charge = newCharge('color', [])
  charge = setBreak(charge, 'quantities', charge.quantities[0].key, { from: '12', to: '49' })
  charge = addBreak(charge, 'quantities')
  charge = setBreak(charge, 'quantities', charge.quantities[1].key, { from: '100', to: '499' })
  assert.equal(tableHints(charge).some(hint => hint.includes('still empty')), false)
  charge = setCell(charge, charge.quantities[0], charge.units[0], { sale: '2.00' })
  assert.deepEqual(tableHints(charge), [
    'No price for 1–11 pieces.',
    'No price for 50–99 pieces.',
    'No price for more than 499 pieces. Leave the last “to” box empty for “and up”.',
    '1 client price is still empty.',
  ])
})
