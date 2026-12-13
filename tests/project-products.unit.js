import assert from 'node:assert/strict'
import { test } from 'node:test'
import { multiplyMoney } from '../src/components/projects/quote/money.js'
import {
  buildGrid, buildLineEdit, buildOptions, cleanQuantity, estimateAmount, lineChanged, savedQuantities, totalQuantity,
} from '../src/components/projects/products/productHelpers.js'
import { buildLogosRequest, chargeChoices, chargeMode, currentLogos, logoAmount, logosOnQuote } from '../src/components/projects/products/logoHelpers.js'

const dimensions = [
  { id: 'size', label: 'Size', values: [{ id: 's', label: 'S' }, { id: 'm', label: 'M' }] },
  { id: 'color', label: 'Color', values: [{ id: 'red', label: 'Red' }, { id: 'navy', label: 'Navy' }] },
]
const entry = (dimension, value) => ({
  dimensionId: dimension.id, dimensionLabel: dimension.label, valueId: value.id, valueLabel: value.label,
})
const [size, color] = dimensions
const variants = color.values.flatMap(paint => size.values.map(fit => ({ id: `${paint.id}-${fit.id}`, partCode: null, selections: [entry(size, fit), entry(color, paint)] })))
const line = (demand, overrides = {}) => ({
  _id: 'line-1', revision: 3, productId: 'product-1', catalog: { productName: 'Crew tee', sourceDigest: 'digest' },
  selections: Object.entries(demand).map(([variantId, demandEach]) => ({
    id: `sel-${variantId}`, variantId, demandEach, display: { tuple: variants.find(item => item.id === variantId)?.selections || [] },
  })),
  ...overrides,
})
const product = { revision: 7, supplier: { revision: 2 } }

test('sizes go across the top and colors down the side, in the product’s own order', () => {
  const grid = buildGrid(buildOptions(line({}), variants), { dimensions })
  assert.equal(grid.kind, 'table')
  assert.deepEqual(grid.columns.map(item => item.label), ['S', 'M'])
  assert.deepEqual(grid.rows.map(row => row.label), ['Red', 'Navy'])
  assert.equal(grid.rows[1].cells[0].variantId, 'navy-s')
})

test('a product without choices gets one box, and one kind of choice gets a row of boxes', () => {
  assert.equal(buildGrid(buildOptions(line({}), [{ id: 'one', selections: [] }]), { dimensions: [] }).kind, 'single')
  const colorsOnly = color.values.map(paint => ({ id: paint.id, selections: [entry(color, paint)] }))
  const grid = buildGrid(buildOptions(line({}), colorsOnly), { dimensions: [color] })
  assert.equal(grid.kind, 'boxes')
  assert.deepEqual(grid.columns.map(item => item.label), ['Red', 'Navy'])
})

test('a saved size that is no longer sold is kept apart, so it can be cleared', () => {
  const grid = buildGrid(buildOptions(line({ 'red-s': 5, old: 2 }), variants), { dimensions })
  assert.deepEqual(grid.retired.map(item => item.variantId), ['old'])
})

test('quantity boxes only hold whole numbers', () => {
  assert.equal(cleanQuantity('1e3'), '13')
  assert.equal(cleanQuantity('-5'), '5')
  assert.equal(cleanQuantity('007'), '7')
  assert.equal(cleanQuantity('0'), '')
  assert.equal(totalQuantity({ a: '10', b: '', c: '5' }), 15)
})

test('only real changes are sent, and only increases are checked against the catalog', () => {
  const saved = line({ 'red-s': 100, 'red-m': 50 })
  const send = quantities => buildLineEdit({ line: saved, setRevision: 4, edit: { quantities }, product })
  assert.equal(lineChanged(saved, { quantities: savedQuantities(saved) }), false)
  assert.equal(send(savedQuantities(saved)), null)
  assert.deepEqual(send({ 'red-s': '60', 'red-m': '' }), {
    expectedSetRevision: 4, expectedLineRevision: 3, changes: { update: [{ selectionId: 'sel-red-s', demandEach: 60 }], remove: ['sel-red-m'] },
  })
  assert.deepEqual(send({ 'red-s': '150', 'red-m': '50', 'navy-s': '25' }), {
    expectedSetRevision: 4, expectedLineRevision: 3, expectedProductRevision: 7, expectedSupplierRevision: 2,
    changes: { add: [{ variantId: 'navy-s', demandEach: 25 }], update: [{ selectionId: 'sel-red-s', demandEach: 150 }] },
  })
  assert.match(send({ 'red-s': '999999', 'red-m': '999999' }), /can’t be more than 1,000,000/)
})

test('money is multiplied exactly and rounded to the cent like the server', () => {
  assert.equal(multiplyMoney('2.675', 144), '385.20')
  assert.equal(multiplyMoney('0.005', 1), '0.01')
  assert.equal(multiplyMoney('0.004999', 1), '0.00')
  assert.equal(multiplyMoney('19.99', 3), '59.97')
})

test('every size is priced by its own quantity', () => {
  const bands = [{ from: 1, until: 100, price: '5.00' }, { from: 100, until: null, price: '4.25' }]
  const choice = { rates: Object.fromEntries(variants.map(item => [item.id, bands])) }
  const options = buildOptions(line({}), variants)
  assert.deepEqual(estimateAmount(options, { 'red-s': '100', 'red-m': '50' }, choice), { state: 'ok', pieces: 150, amount: '675.00', rate: null })
  assert.equal(estimateAmount(options, { 'red-s': '10', 'red-m': '10' }, choice).rate, '5.00')
  assert.equal(estimateAmount(options, {}, choice).state, 'empty')
  assert.equal(estimateAmount(options, { 'red-s': '1' }, null).state, 'unknown')
  const late = estimateAmount(options, { 'red-s': '5' }, { rates: { 'red-s': [{ from: 24, until: null, price: '3.00' }] } })
  assert.equal(late.state, 'unpriced')
  assert.equal(late.startsAt, 24)
})

const placement = { placementId: 'p1', designKey: 'k1', designRevision: 1, lineId: 'line-1', selectionIds: ['sel-red-s'], matrixId: 'm1', locationId: 'front', runRuleId: 'print', parameter: 1 }
const savedLogos = placements => ({ decorationRevision: 1, revision: { placements } })

test('a logo on every size follows new sizes; a logo on some sizes does not', () => {
  const before = [line({ 'red-s': 10 })]
  const after = [line({ 'red-s': 10, 'navy-m': 5 })]
  assert.deepEqual(currentLogos(savedLogos([placement]), after, before)[0].selectionIds, ['sel-red-s', 'sel-navy-m'])
  const some = [line({ 'red-s': 10, 'red-m': 10 })]
  assert.deepEqual(currentLogos(savedLogos([placement]), [line({ 'red-s': 10, 'red-m': 10, 'navy-m': 5 })], some)[0].selectionIds, ['sel-red-s'])
  assert.deepEqual(currentLogos(savedLogos([placement]), [], before), [])
})

test('a logo that can’t be priced says why, on the right product', () => {
  const lines = { setRevision: 4, items: [line({ 'red-s': 10 })] }
  const request = overrides => buildLogosRequest({
    logos: [{ ...placement, ...overrides }], lines, options: [], locations: [], project: { revision: 3 }, decoration: { decorationRevision: 1 },
  })
  assert.match(request({ selectionIds: [] }).message, /have no quantity now/)
  assert.match(request({}).message, /no longer available/)
  assert.equal(request({}).lineId, 'line-1')
})

test('logo charges keep the earlier choice, and new ones follow the rest', () => {
  const components = [{ id: 'run', placementIds: ['p1'], sale: '150.00' }, { id: 'setup', placementIds: ['p1'], sale: '50.00' }]
  assert.equal(chargeMode(chargeChoices(components)), 'separate')
  assert.equal(logosOnQuote(components, chargeChoices(components)), '200.00')
  const included = chargeChoices(components, [{ componentId: 'run', treatment: 'included_in_goods' }])
  assert.equal(chargeMode(included), 'included')
  const mixed = chargeChoices(components, [{ componentId: 'run', treatment: 'included_in_goods' }, { componentId: 'setup', treatment: 'charge_separately' }])
  assert.equal(chargeMode(mixed), 'mixed')
  assert.equal(logosOnQuote(components, mixed), '50.00')
  assert.equal(logoAmount(components, 'p1'), '200.00')
  assert.equal(logoAmount([{ id: 'shared', placementIds: ['p1', 'p2'], sale: '50.00' }], 'p1'), null)
})
