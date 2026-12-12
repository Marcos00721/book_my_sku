import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STEP_KEYS, journeyStatus } from '../src/components/projects/journey/journeySteps.js'

// Small builders for the API payloads the project steps read.
const line = (quantity = 100) => ({ _id: 'line-1', quantityEach: quantity, selections: [{ id: 'sel-1', demandEach: quantity }] })
const lines = (...items) => ({ setRevision: 1, items })
const goods = (overrides = {}) => ({ latestRevisionId: null, draftComparison: 'not_checked', revision: null, ...overrides })
const savedGoods = (overrides = {}) => goods({
  latestRevisionId: 'g1', draftComparison: 'same',
  revision: { items: [{ estimate: { goodsSale: '200.00' } }, { estimate: { goodsSale: '100.50' } }] }, ...overrides,
})
const decoration = (overrides = {}) => ({ latestRevisionId: null, draftComparison: 'not_checked', revision: null, ...overrides })
const savedDecoration = (overrides = {}) => decoration({ latestRevisionId: 'd1', draftComparison: 'same', revision: { placements: [{}], decorationSale: '50.00' }, ...overrides })
const draft = (overrides = {}) => ({ latestRevisionId: null, revision: null, ...overrides })
const savedDraft = treatment => draft({
  latestRevisionId: 'q1',
  revision: { goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' }, treatments: [{ componentId: 'c1', treatment }] },
})
const quote = (overrides = {}) => ({ quote: null, issued: null, ...overrides })
const finalQuote = (status = 'active') => quote({ quote: { quoteNumber: 'QTE-1', status }, issued: { issuedRevisionId: 'i1' } })
const full = { quote: true, invoices: true }
const states = status => Object.fromEntries(status.steps.map(step => [step.key, step.state]))

test('a new project suggests adding products and waits on everything after it', () => {
  const status = journeyStatus({ lines: lines(), goods: goods(), decoration: decoration(), draft: draft(), quote: quote() }, full)
  assert.deepEqual(status.steps.map(step => step.key), STEP_KEYS)
  assert.equal(status.recommended, 'products')
  assert.deepEqual(states(status), {
    project: 'done', products: 'todo', prices: 'locked', customize: 'locked',
    charging: 'locked', quote: 'locked', approval: 'locked', invoice: 'locked',
  })
  assert.equal(status.steps.find(step => step.key === 'quote').blockedBy, 'products')
})

test('lines without any quantity do not count as products', () => {
  const empty = { _id: 'line-1', quantityEach: 0, selections: [{ id: 'sel-1', demandEach: 0 }] }
  const status = journeyStatus({ lines: lines(empty), goods: goods(), decoration: decoration(), draft: draft(), quote: quote() }, full)
  assert.equal(status.recommended, 'products')
})

test('saved prices show the exact subtotal and the next step is customization', () => {
  const status = journeyStatus({ lines: lines(line(150)), goods: savedGoods(), decoration: decoration(), draft: draft(), quote: quote() }, full)
  const prices = status.steps.find(step => step.key === 'prices')
  assert.equal(prices.state, 'done')
  assert.equal(prices.short, '$300.50')
  assert.equal(status.steps.find(step => step.key === 'products').short, '1 product')
  assert.equal(status.recommended, 'customize')
  assert.equal(status.steps.find(step => step.key === 'charging').blockedBy, 'customize')
})

test('prices saved before the products changed need attention and become the suggestion', () => {
  const status = journeyStatus({
    lines: lines(line()), goods: savedGoods({ draftComparison: 'changed' }), decoration: savedDecoration(), draft: savedDraft('charge_separately'), quote: quote(),
  }, full)
  assert.equal(states(status).prices, 'attention')
  assert.equal(status.recommended, 'prices')
})

test('the charging choice only counts when it was built from the prices saved now', () => {
  const stale = draft({ latestRevisionId: 'q1', revision: { goodsEvidence: { _id: 'old' }, decorationEvidence: { _id: 'd1' }, treatments: [] } })
  const status = journeyStatus({ lines: lines(line()), goods: savedGoods(), decoration: savedDecoration(), draft: stale, quote: quote() }, full)
  assert.equal(states(status).charging, 'attention')
  assert.equal(states(status).quote, 'locked')
  assert.equal(status.recommended, 'charging')

  const current = journeyStatus({ lines: lines(line()), goods: savedGoods(), decoration: savedDecoration(), draft: savedDraft('included_in_goods'), quote: quote() }, full)
  assert.equal(states(current).charging, 'done')
  assert.match(current.steps.find(step => step.key === 'charging').detail, /included in the product price/)
  assert.equal(current.recommended, 'quote')
})

test('a final quote waits for the client, then the order unlocks the invoice', () => {
  const base = { lines: lines(line()), goods: savedGoods(), decoration: savedDecoration(), draft: savedDraft('charge_separately'), quote: finalQuote() }
  const loadingOrders = journeyStatus(base, full)
  assert.equal(states(loadingOrders).approval, 'loading')
  assert.equal(loadingOrders.loading, true)

  const waiting = journeyStatus({ ...base, orders: { items: [] } }, full)
  assert.equal(states(waiting).quote, 'done')
  assert.equal(waiting.recommended, 'approval')
  assert.equal(states(waiting).invoice, 'locked')

  const ordered = journeyStatus({ ...base, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [] } }, full)
  assert.equal(ordered.steps.find(step => step.key === 'approval').short, 'SO-1')
  assert.equal(ordered.recommended, 'invoice')

  const invoiced = journeyStatus({ ...base, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [{ status: 'issued', invoiceNumber: 'INV-1' }] } }, full)
  assert.equal(invoiced.allDone, true)
  assert.equal(invoiced.recommended, 'invoice')
})

test('an expired quote needs attention; an approved one stays done even after it expires', () => {
  const base = { lines: lines(line()), goods: savedGoods(), decoration: savedDecoration(), draft: savedDraft('charge_separately'), quote: finalQuote('expired') }
  const expired = journeyStatus({ ...base, orders: { items: [] } }, full)
  assert.equal(states(expired).quote, 'attention')
  assert.equal(states(expired).approval, 'locked')

  const approved = journeyStatus({ ...base, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [] } }, full)
  assert.equal(states(approved).quote, 'done')
  assert.equal(states(approved).approval, 'done')
})

test('missing access is shown as such and never suggested', () => {
  const noQuote = journeyStatus({ lines: lines(line()) }, { quote: false, invoices: false })
  assert.equal(states(noQuote).prices, 'no-access')
  assert.equal(states(noQuote).invoice, 'no-access')
  assert.equal(noQuote.recommended, 'products')

  const base = { lines: lines(line()), goods: savedGoods(), decoration: savedDecoration(), draft: savedDraft('charge_separately'), quote: finalQuote(), orders: { items: [{ orderNumber: 'SO-1' }] } }
  const noInvoices = journeyStatus(base, { quote: true, invoices: false })
  assert.equal(states(noInvoices).invoice, 'no-access')
  assert.equal(noInvoices.recommended, 'approval')
})
