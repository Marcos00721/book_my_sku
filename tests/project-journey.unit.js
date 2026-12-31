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
const full = { quote: true, invoices: true, purchase: true, issue: true }
const ordered = { items: [{ orderNumber: 'SO-1' }] }
const plan = (...ids) => ({ drafts: ids.map(id => ({ id, lines: [{ id: `${id}-line` }] })) })
const states = status => Object.fromEntries(status.steps.map(step => [step.key, step.state]))
const step = (status, key) => status.steps.find(item => item.key === key)

test('a new project starts with products and everything after it waits', () => {
  const status = journeyStatus({ lines: lines(), goods: nothing, decoration: nothing, draft: nothing, quote: noQuote }, full)
  assert.deepEqual(status.steps.map(item => item.key), STEP_KEYS)
  assert.deepEqual(states(status), { products: 'todo', quote: 'locked', purchase: 'locked', invoice: 'locked' })
  assert.equal(status.recommended, 'products')
  assert.equal(step(status, 'quote').blockedBy, 'products')
})

test('links to the older steps open the products', () => {
  for (const old of ['project', 'prices', 'customize', 'charging']) assert.equal(stepFromAddress(old), 'products')
  assert.equal(stepFromAddress('quote'), 'quote')
  // The client's approval is part of the quote now.
  assert.equal(stepFromAddress('approval'), 'quote')
  assert.equal(stepFromAddress('purchase'), 'purchase')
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
  assert.equal(states(loadingOrders).quote, 'loading')
  assert.equal(loadingOrders.loading, true)

  const waiting = journeyStatus({ ...base, orders: { items: [] } }, full)
  assert.deepEqual(states(waiting), { products: 'done', quote: 'todo', purchase: 'locked', invoice: 'locked' })
  assert.equal(step(waiting, 'quote').short, 'With client')
  assert.equal(step(waiting, 'invoice').blockedBy, 'quote')
  assert.equal(waiting.recommended, 'quote')

  const approved = journeyStatus({ ...base, orders: ordered, purchasing: { plan: null }, invoices: { items: [] } }, full)
  assert.deepEqual(states(approved), { products: 'done', quote: 'done', purchase: 'todo', invoice: 'todo' })
  assert.equal(step(approved, 'quote').short, 'Approved')
  assert.equal(approved.recommended, 'purchase')

  // Purchase orders never hold up the end of the project.
  const invoiced = journeyStatus({ ...base, orders: ordered, purchasing: { plan: null }, invoices: { items: [{ status: 'issued', invoiceNumber: 'INV-1' }] } }, full)
  assert.equal(invoiced.allDone, true)
  assert.equal(invoiced.recommended, 'invoice')
})

test('the purchase orders step counts the orders that are placed', () => {
  const base = { ...ready, quote: finalQuote(), orders: ordered, invoices: { items: [] } }
  const status = (purchasing, access = full) => journeyStatus({ ...base, purchasing }, access)
  assert.equal(step(status(null), 'purchase').state, 'loading')
  // A failed read opens the step (with its retry) instead of loading for ever.
  assert.equal(step(status({ failed: true }), 'purchase').state, 'todo')

  const half = { plan: plan('a', 'b'), issuedPOs: [{ draftId: 'a', status: 'approved_not_sent' }, { draftId: 'b', status: 'withdrawn' }] }
  assert.equal(step(status(half), 'purchase').short, '1 of 2 ordered')
  const all = { plan: { drafts: [...plan('a').drafts, { id: 'old', lines: [] }] }, issuedPOs: [{ draftId: 'a', status: 'approved_not_sent' }] }
  assert.equal(step(status(all), 'purchase').state, 'done')
  assert.equal(status(all).recommended, 'invoice')

  // The team can only wait for the owner there, so the invoice is suggested instead.
  const team = { ...full, issue: false }
  assert.equal(status(half, team).recommended, 'invoice')
  assert.equal(status({ plan: null }, team).recommended, 'purchase')
  assert.equal(step(status(half, { ...full, purchase: false }), 'purchase').state, 'no-access')
})

test('an approved quote opened for changes is not done until the client approves again', () => {
  const base = { ...ready, quote: finalQuote(), orders: ordered, purchasing: { plan: null }, invoices: { items: [] }, revising: true }
  assert.equal(step(journeyStatus({ ...base, beingChanged: true }, full), 'quote').short, 'Being changed')
  assert.equal(step(journeyStatus({ ...base, beingChanged: false }, full), 'quote').short, 'With client')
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
  assert.equal(states(expired).purchase, 'locked')

  // After approval the products are fixed, whatever happens to the prices.
  const approved = journeyStatus({ ...base, goods: { ...goods, draftComparison: 'changed' }, orders: ordered, purchasing: { plan: null }, invoices: { items: [] } }, full)
  assert.deepEqual(states(approved), { products: 'done', quote: 'done', purchase: 'todo', invoice: 'todo' })
})

test('missing access is shown as such and never suggested', () => {
  const noPrices = journeyStatus({ lines: lines(line()) }, { quote: false, invoices: false })
  assert.deepEqual(states(noPrices), { products: 'done', quote: 'no-access', purchase: 'no-access', invoice: 'no-access' })
  assert.equal(noPrices.recommended, 'products')

  const noInvoices = journeyStatus({ ...ready, quote: finalQuote(), orders: { items: [{ orderNumber: 'SO-1' }] } }, { quote: true, invoices: false })
  assert.equal(states(noInvoices).invoice, 'no-access')
  assert.equal(noInvoices.recommended, 'quote')
})

test('where sharing makes a quote final, the step says "share" and notices unshared changes', () => {
  const readiness = { state: 'ready', blockers: [], changes: [] }
  const fresh = journeyStatus({ ...ready, quote: { ...noQuote, readiness } }, full)
  assert.equal(step(fresh, 'quote').title, 'Share the quote')
  assert.equal(step(fresh, 'quote').state, 'todo')

  const shared = { ...finalQuote(), readiness: { ...readiness, state: 'issued' } }
  const withClient = journeyStatus({ ...ready, quote: shared, orders: { items: [] } }, full)
  assert.equal(step(withClient, 'quote').state, 'todo')
  assert.equal(step(withClient, 'quote').title, 'Waiting for your client')

  // Saved changes the client doesn't have yet: the step asks to share again.
  const changed = { ...shared, quote: { ...shared.quote, changedSinceIssue: true } }
  const waiting = journeyStatus({ ...ready, quote: changed, orders: { items: [] } }, full)
  assert.equal(step(waiting, 'quote').state, 'attention')
  assert.equal(step(waiting, 'quote').short, 'Share again')
  assert.equal(waiting.recommended, 'quote')
})
