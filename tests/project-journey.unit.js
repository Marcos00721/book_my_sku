import assert from 'node:assert/strict'
import { test } from 'node:test'
import { STEP_KEYS, journeyStatus, quoteIsOutdated, stepFromAddress } from '../src/components/projects/journey/journeySteps.js'

// Small builders for the API payloads the project steps read.
const line = (quantity = 100) => ({ _id: 'line-1', quantityEach: quantity, selections: quantity ? [{ id: 'sel-1', demandEach: quantity }] : [] })
const lines = (...items) => ({ setRevision: 1, items })
const nothing = { latestRevisionId: null, draftComparison: 'not_checked', revision: null }
const goods = { latestRevisionId: 'g1', draftComparison: 'same', revision: { items: [] } }
const decoration = { latestRevisionId: 'd1', draftComparison: 'same', revision: { placements: [{}] } }
const draft = (overrides = {}) => ({
  latestRevisionId: 'q1', revision: { goodsEvidence: { _id: 'g1' }, decorationEvidence: { _id: 'd1' }, selectedChargesSubtotal: '1410.20', treatments: [] }, ...overrides,
})
const noQuote = { quote: null, issued: null }
const finalQuote = ({ status = 'active', ...preparation } = {}) => ({
  quote: { quoteNumber: 'QTE-1', status, preparation: { expectedSetRevision: 1, combinedDraftRevisionId: 'q1', ...preparation } }, issued: { issuedRevisionId: 'i1' },
})
const ready = { lines: lines(line()), goods, decoration, draft: draft(), quote: noQuote }
const full = { quote: true, invoices: true }
const states = status => Object.fromEntries(status.steps.map(step => [step.key, step.state]))
const step = (status, key) => status.steps.find(item => item.key === key)

test('a new project starts with products and everything after it waits', () => {
  const status = journeyStatus({ lines: lines(), goods: nothing, decoration: nothing, draft: nothing, quote: noQuote }, full)
  assert.deepEqual(status.steps.map(item => item.key), STEP_KEYS)
  assert.deepEqual(states(status), { products: 'todo', quote: 'locked', approval: 'locked', invoice: 'locked' })
  assert.equal(status.recommended, 'products')
  assert.equal(step(status, 'quote').blockedBy, 'products')
})

test('links to the older steps open the products', () => {
  for (const old of ['project', 'prices', 'customize', 'charging']) assert.equal(stepFromAddress(old), 'products')
  assert.equal(stepFromAddress('quote'), 'quote')
  assert.equal(stepFromAddress('nonsense'), null)
  assert.equal(stepFromAddress(null), null)
})

test('the step bar says what the products still need', () => {
  const data = { goods: nothing, decoration: nothing, draft: nothing, quote: noQuote }
  assert.equal(step(journeyStatus({ ...data, lines: lines(line(), line(0)) }, full), 'products').short, 'Quantity missing')
  // Logos are optional: blank products can be quoted too.
  assert.equal(step(journeyStatus({ ...data, lines: lines(line()) }, full), 'products').short, 'Almost ready')
  assert.match(step(journeyStatus({ ...data, lines: lines(line()) }, full), 'products').detail, /logos if you need them/)
  assert.equal(step(journeyStatus({ ...data, lines: lines(line()), decoration }, full), 'products').short, 'Almost ready')
})

test('blank products (no logos) are done once their total is saved', () => {
  const blank = draft({ revision: { goodsEvidence: { _id: 'g1' }, decorationEvidence: { kind: 'none', decorationHeadRevision: 0 }, selectedChargesSubtotal: '900.00', treatments: [] } })
  const status = journeyStatus({ ...ready, decoration: nothing, draft: blank }, full)
  assert.equal(step(status, 'products').state, 'done')
  assert.equal(step(status, 'products').short, '$900.00')
  assert.equal(status.recommended, 'quote')
  // A logo added after a blank total means the total has to be updated.
  assert.equal(step(journeyStatus({ ...ready, draft: blank }, full), 'products').state, 'attention')
})

test('saved products show the exact total and open the quote', () => {
  const status = journeyStatus(ready, full)
  assert.equal(step(status, 'products').state, 'done')
  assert.equal(step(status, 'products').short, '$1,410.20')
  assert.equal(status.recommended, 'quote')
})

test('a total made from older products, prices or logos has to be updated', () => {
  for (const change of [
    { goods: { ...goods, draftComparison: 'changed' } },
    { decoration: { ...decoration, draftComparison: 'changed' } },
    { goods: { ...goods, latestRevisionId: 'g2' } },
  ]) {
    const status = journeyStatus({ ...ready, ...change }, full)
    assert.equal(step(status, 'products').state, 'attention')
    assert.equal(step(status, 'quote').state, 'locked')
    assert.equal(status.recommended, 'products')
  }
})

test('a final quote waits for the client, then the order unlocks the invoice', () => {
  const base = { ...ready, quote: finalQuote() }
  const loadingOrders = journeyStatus(base, full)
  assert.equal(states(loadingOrders).approval, 'loading')
  assert.equal(loadingOrders.loading, true)

  const waiting = journeyStatus({ ...base, orders: { items: [] } }, full)
  assert.deepEqual(states(waiting), { products: 'done', quote: 'done', approval: 'todo', invoice: 'locked' })
  assert.equal(waiting.recommended, 'approval')

  const ordered = journeyStatus({ ...base, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [] } }, full)
  assert.equal(step(ordered, 'approval').short, 'SO-1')
  assert.equal(ordered.recommended, 'invoice')

  const invoiced = journeyStatus({ ...base, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [{ status: 'issued', invoiceNumber: 'INV-1' }] } }, full)
  assert.equal(invoiced.allDone, true)
  assert.equal(invoiced.recommended, 'invoice')
})

test('changing the products after a final quote asks for a new version', () => {
  const quote = finalQuote({ combinedDraftRevisionId: 'older', expectedSetRevision: 0 })
  assert.equal(quoteIsOutdated(quote, draft()), true)
  assert.equal(quoteIsOutdated(finalQuote(), draft()), false)
  assert.equal(quoteIsOutdated(noQuote, draft()), false)
  const status = journeyStatus({ ...ready, quote, orders: { items: [] } }, full)
  assert.equal(step(status, 'quote').state, 'attention')
  assert.equal(step(status, 'quote').short, 'New version needed')
})

test('an expired quote needs attention; an approved one stays done even after it expires', () => {
  const base = { ...ready, quote: finalQuote({ status: 'expired' }) }
  const expired = journeyStatus({ ...base, orders: { items: [] } }, full)
  assert.equal(states(expired).quote, 'attention')
  assert.equal(states(expired).approval, 'locked')

  // After approval the products are fixed, whatever happens to the prices.
  const approved = journeyStatus({ ...base, goods: { ...goods, draftComparison: 'changed' }, orders: { items: [{ orderNumber: 'SO-1' }] }, invoices: { items: [] } }, full)
  assert.deepEqual(states(approved), { products: 'done', quote: 'done', approval: 'done', invoice: 'todo' })
})

test('missing access is shown as such and never suggested', () => {
  const noPrices = journeyStatus({ lines: lines(line()) }, { quote: false, invoices: false })
  assert.deepEqual(states(noPrices), { products: 'done', quote: 'no-access', approval: 'no-access', invoice: 'no-access' })
  assert.equal(noPrices.recommended, 'products')

  const noInvoices = journeyStatus({ ...ready, quote: finalQuote(), orders: { items: [{ orderNumber: 'SO-1' }] } }, { quote: true, invoices: false })
  assert.equal(states(noInvoices).invoice, 'no-access')
  assert.equal(noInvoices.recommended, 'approval')
})

test('where sharing makes a quote final, the step says "share" and notices unshared changes', () => {
  const readiness = { state: 'ready', blockers: [], changes: [] }
  const fresh = journeyStatus({ ...ready, quote: { ...noQuote, readiness } }, full)
  assert.equal(step(fresh, 'quote').title, 'Share the quote')
  assert.equal(step(fresh, 'quote').state, 'todo')

  const shared = { ...finalQuote(), readiness: { ...readiness, state: 'issued' } }
  const withClient = journeyStatus({ ...ready, quote: shared, orders: { items: [] } }, full)
  assert.equal(step(withClient, 'quote').state, 'done')
  assert.equal(step(withClient, 'quote').detail, 'Quote QTE-1 is with your client.')

  // Saved changes the client doesn't have yet: the step asks to share again.
  const changed = { ...shared, quote: { ...shared.quote, changedSinceIssue: true } }
  const waiting = journeyStatus({ ...ready, quote: changed, orders: { items: [] } }, full)
  assert.equal(step(waiting, 'quote').state, 'attention')
  assert.equal(step(waiting, 'quote').short, 'Share again')
  assert.equal(waiting.recommended, 'quote')
})
