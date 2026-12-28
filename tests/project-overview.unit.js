import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextStep, projectAmount, projectFacts, staffName } from '../src/components/projects/projectOverview.js'

const available = fields => ({ availability: 'available', ...fields })
const action = (section, label, code) => ({ kind: 'navigate', section, label, ...(code && { code }), grantsAuthority: false })

test('the next step is said in plain words and points at the right step', () => {
  assert.equal(nextStep({}), null)
  assert.equal(nextStep({ overview: { nextActions: [] } }), null)
  assert.deepEqual(nextStep({ overview: { nextActions: [action('products', 'Select Products', 'NO_PROJECT_LINES')] } }), { label: 'Add products', tone: '', step: 'products' })
  assert.deepEqual(nextStep({ overview: { nextActions: [action('quotes', 'Send the Quote', 'QUOTE_READY_TO_SEND')] } }), { label: 'Share the quote', tone: '', step: 'quote' })
  assert.deepEqual(nextStep({ overview: { nextActions: [action('quotes', 'Review customer approval', 'QUOTE_AWAITING_APPROVAL')] } }), { label: 'Waiting for the client', tone: 'info', step: 'quote' })
  assert.deepEqual(nextStep({ overview: { nextActions: [action('draft', 'Open Quote draft')] } }), { label: 'Make the quote', tone: '', step: 'products' })
  // A code or label this app doesn't know yet still shows, in the server's words.
  assert.deepEqual(nextStep({ overview: { nextActions: [action('project', 'Review lifecycle attention', 'PROJECT_LIFECYCLE_REVIEW_REQUIRED')] } }),
    { label: 'Review lifecycle attention', tone: '', step: null })
})

test('an approved project with nothing invoiced points at the invoice', () => {
  const approved = invoices => ({ overview: { invoices, nextActions: [action('sales_orders', 'Open accepted Sales Order'), action('invoices', 'Review invoice eligibility')] } })
  assert.deepEqual(nextStep(approved(available({ issuedCount: 0, openDraftCount: 0 }))), { label: 'Send the invoice', step: 'invoice', tone: '' })
  assert.deepEqual(nextStep(approved(available({ issuedCount: 0, openDraftCount: 1 }))), { label: 'Finish the invoice', step: 'invoice', tone: '' })
  assert.deepEqual(nextStep(approved(available({ issuedCount: 1, openDraftCount: 0 }))), { label: 'See the order', tone: '', step: 'approval' })
  // Invoices this person may not see are never guessed at.
  assert.deepEqual(nextStep(approved({ availability: 'restricted' })), { label: 'See the order', tone: '', step: 'approval' })
})

test('the amount is the approved order, else the shared quote, and never a guess', () => {
  const quote = available({ issued: { quoteNumber: 'Q-1', total: '900.00' } })
  assert.deepEqual(projectAmount({ quote, order: available({ accepted: { orderNumber: 'SO-1', total: '1250.00' } }) }), { state: 'available', kind: 'Order', number: 'SO-1', total: '1250.00' })
  assert.deepEqual(projectAmount({ quote, order: available({ accepted: null }) }), { state: 'available', kind: 'Quote', number: 'Q-1', total: '900.00' })
  assert.equal(projectAmount({ quote: available({ issued: null }), order: available({ accepted: null }) }), null)
  assert.equal(projectAmount({ quote: { availability: 'restricted' }, order: { availability: 'restricted' } }), null)
  assert.deepEqual(projectAmount({ quote: { availability: 'unavailable' }, order: available({ accepted: null }) }), { state: 'unavailable' })
  assert.equal(projectAmount(undefined), null)
})

test('the owner name comes with the project', () => {
  const project = { responsibilities: [{ field: 'ownerId', role: 'Project owner', actor: { id: 'a', label: 'Alex Smith' } }, { field: 'orderRepId', role: 'Order representative', actor: null }] }
  assert.equal(staffName(project), 'Alex Smith')
  assert.equal(staffName(project, 'orderRepId'), '')
  assert.equal(staffName({}), '')
})

test('the facts at the top of a project leave out what is hidden and admit what could not be read', () => {
  assert.deepEqual(projectFacts(null), [])
  const facts = projectFacts({
    quote: available({ issued: { quoteNumber: 'Q-1', total: '900.00' } }),
    order: available({ accepted: { orderNumber: 'SO-1', total: '1250.00' } }),
    invoices: available({ issuedCount: 1, openDraftCount: 0, payment: { status: 'partially_paid', outstanding: '750.00' } }),
    purchases: available({ activeCount: 2, receivedCount: 1, openExceptionCount: 0 }),
  })
  assert.deepEqual(facts.map(fact => [fact.key, fact.label, fact.value]), [
    ['amount', 'Order', '1250.00'], ['payment', 'Payment', 'Partly paid'], ['purchases', 'Supplier orders', '1 of 2 received'],
  ])
  assert.deepEqual(facts[1].detail, { money: '750.00', text: 'still to pay' })

  const hidden = projectFacts({ quote: { availability: 'restricted' }, order: { availability: 'restricted' }, invoices: { availability: 'restricted' }, purchases: { availability: 'restricted' } })
  assert.deepEqual(hidden, [])
  const unread = projectFacts({ quote: available({ issued: null }), order: available({ accepted: null }), invoices: { availability: 'unavailable' }, purchases: available({ activeCount: 0 }) })
  assert.deepEqual(unread.map(fact => [fact.key, fact.value]), [['payment', 'Couldn’t load']])
})
