// The steps that take a project from "new" to "invoiced".
// Plain data and functions (no React) so the rules are easy to read and test.
// Keys and labels are front-end only: the API objects behind them keep their names
// (goods pricing, decoration pricing, quote draft, customer quote, sales order, invoice).

import { formatMoney } from '../quote/money.js'
import { draftUsesCurrentPrices, isBlankDraft } from '../quote/quoteHelpers.js'

export const STEP_KEYS = ['products', 'quote', 'purchase', 'invoice']

// Links from before products, prices, logos and charging became one screen, and from when
// the client's approval was a step of its own: it is part of the quote now.
const oldSteps = { project: 'products', prices: 'products', customize: 'products', charging: 'products', approval: 'quote' }

// The step asked for in the address (?step=quote), or null.
export function stepFromAddress(value) {
  const key = oldSteps[value] || value
  return STEP_KEYS.includes(key) ? key : null
}

export const stepCopy = {
  products: {
    label: 'Products',
    title: 'What does your client need?',
    hint: 'Add the products, type how many, and add a logo. The total updates as you type.',
  },
  quote: {
    label: 'Quote',
    title: 'Make the quote',
    hint: 'Check the client’s details, tax and delivery. Then preview the quote before you finalize it.',
  },
  purchase: {
    label: 'Purchase orders',
    title: 'Order from your suppliers',
    hint: 'One purchase order per supplier. Press “Order”, add what it costs, done.',
  },
  invoice: {
    label: 'Invoice',
    title: 'Send the invoice',
    hint: 'Bill your client for the order: everything at once, or just part of it.',
  },
}

const hasQuantity = line => line.selections.some(selection => selection.demandEach > 0)

// Only lines with at least one quantity count as "products the client needs".
export function activeLines(lines) {
  return (lines?.items || []).filter(hasQuantity)
}

function plural(count, word) {
  return `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`
}

/**
 * Where each step stands.
 *
 * data: API payloads, `undefined`/`null` while not loaded
 *   { lines, goods, decoration, draft, quote, orders, invoices, purchasing }
 *   purchasing: the purchasing plan's answer, or { failed: true } when it couldn't be read
 *   revising: an approved quote is open for changes; beingChanged: its new version isn't shared yet
 * access: { quote: boolean, invoices: boolean, purchase: boolean, issue: boolean (may place orders) }
 *
 * Each step gets:
 *   state: 'done' | 'todo' | 'attention' | 'locked' | 'no-access' | 'loading'
 *   short: a few words for the step bar ("2 products", "$300.00", "QTE-…")
 *   detail: one sentence for the guide card
 *   blockedBy: key of the step to finish first (only when locked)
 */
export function journeyStatus(data, access) {
  const { draft, quote, orders, invoices, revising = false, beingChanged = false } = data
  const result = { products: productsStatus(data, access) }
  const set = (key, value) => { result[key] = { key, ...value } }
  const firstOpen = keys => keys.find(key => result[key].state !== 'done')

  if (!access.quote) {
    set('quote', { state: 'no-access', short: 'Access needed', detail: 'You need more access to see this step.' })
  } else {
    const customerQuote = quote?.quote
    const issued = quote?.issued
    const status = customerQuote?.status
    const hasOrder = Boolean(orders?.items?.length)
    // A server where sharing a quote is what makes it final: there is no finalize step.
    const direct = Boolean(quote?.readiness)

    // Quote
    if (quote === undefined || quote === null) set('quote', { state: 'loading' })
    // Without the orders we can't tell "waiting" from "approved".
    else if (issued && (orders === undefined || orders === null)) set('quote', { state: 'loading' })
    else if (issued && hasOrder && !revising) set('quote', { state: 'done', short: 'Approved', detail: `Quote ${customerQuote.quoteNumber} is approved.` })
    else if (issued && status === 'active' && result.products.state === 'done' && quoteIsOutdated(quote, draft)) {
      set('quote', { state: 'attention', short: 'New version needed', detail: `You changed the products after quote ${customerQuote.quoteNumber}. Finalize a new version and send it to your client.` })
    } else if (issued && status === 'active' && customerQuote.changedSinceIssue) {
      set('quote', { state: 'attention', short: 'Share again', detail: `You changed quote ${customerQuote.quoteNumber} after sharing it. Share it again so your client gets the new version.` })
    } else if (issued && status === 'active' && beingChanged) {
      set('quote', { state: 'todo', short: 'Being changed', detail: 'Change the quote, then share the new version with your client.' })
    } else if (issued && status === 'active') {
      set('quote', { state: 'todo', short: 'With client', detail: `Quote ${customerQuote.quoteNumber} is waiting for your client’s answer.` })
    } else if (issued && status === 'expired') {
      set('quote', { state: 'attention', short: 'Expired', detail: `Quote ${customerQuote.quoteNumber} has expired. Reopen it or make a new version.` })
    } else if (result.products.state === 'loading') set('quote', { state: 'loading' })
    else if (result.products.state !== 'done') set('quote', { state: 'locked', short: 'Waiting', blockedBy: 'products' })
    else if (customerQuote?.preparation) {
      set('quote', { state: 'todo', short: 'Draft saved', detail: direct ? 'Your quote is saved. Share it with your client when it looks right.' : 'Your quote draft is saved. Preview it, then finalize.' })
    } else {
      set('quote', { state: 'todo', short: 'Not started', detail: direct ? 'Check the details, then share it with your client.' : 'Add the billing details, then preview and finalize.' })
    }
    if (direct) {
      result.quote.title = 'Share the quote'
      result.quote.hint = 'Check the details, then send it. Your client can approve it online.'
      if (result.quote.state === 'attention' && status === 'expired') result.quote.detail = `Quote ${customerQuote.quoteNumber} has expired. Reopen it, or change it and share it again.`
    }
    // The client's answer is part of this step: it is only done when they said yes.
    if (result.quote.short === 'With client') {
      result.quote.title = 'Waiting for your client'
      result.quote.hint = 'They can approve online with the link. If they say yes by email, phone or in person, record it here.'
    } else if (result.quote.state === 'done') {
      result.quote.title = 'Quote approved'
      result.quote.hint = 'Next, order from your suppliers and send the invoice.'
    }
  }

  // Invoice
  const hasOrder = Boolean(orders?.items?.length)
  const waitsForOrder = { state: result.quote.state === 'loading' ? 'loading' : 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'quote']) || 'quote' }
  result.purchase = purchaseStatus({ ...data, hasOrder, waitsForOrder }, access)
  if (!access.invoices) {
    set('invoice', { state: 'no-access', short: 'Access needed', detail: 'You need invoice access to see this step.' })
  } else if (!hasOrder) {
    set('invoice', waitsForOrder)
  } else if (invoices === undefined || invoices === null) {
    set('invoice', { state: 'loading' })
  } else {
    const issuedInvoices = (invoices.items || []).filter(item => item.status === 'issued')
    const drafts = (invoices.items || []).filter(item => item.status !== 'issued')
    if (issuedInvoices.length) {
      const numbers = issuedInvoices.map(item => item.invoiceNumber)
      set('invoice', {
        state: 'done',
        short: plural(issuedInvoices.length, 'invoice'),
        detail: `${numbers.slice(0, 2).join(', ')}${numbers.length > 2 ? ` +${numbers.length - 2}` : ''} issued.`,
      })
    } else if (drafts.length) {
      set('invoice', { state: 'todo', short: 'Draft started', detail: 'A draft invoice is waiting to be finished.' })
    } else {
      set('invoice', { state: 'todo', short: 'Not started', detail: 'No invoices yet.' })
    }
  }

  const steps = STEP_KEYS.map((key, index) => ({ ...stepCopy[key], ...result[key], number: index + 1 }))
  const loading = steps.some(step => step.state === 'loading')
  // Ordering from suppliers never holds up the invoice: a project can be finished without it,
  // and it isn't suggested to someone who can only wait for the owner.
  const allDone = steps.every(step => step.key === 'purchase' || step.state === 'done')
  const open = !allDone && steps.find(step => !step.waiting && (step.state === 'todo' || step.state === 'attention'))
  // The step we suggest next: the first one that still needs work.
  // With nothing left to do, the last step the user can see.
  const recommended = open?.key
    || [...steps].reverse().find(step => step.state === 'done')?.key
    || 'products'
  return { steps, loading, allDone, recommended }
}

// Products: the products themselves, their quantities, prices, logos and how logos are charged.
function productsStatus({ lines, goods, decoration, draft, quote, orders }, access) {
  const key = 'products'
  if (!lines) return { key, state: 'loading' }
  const active = activeLines(lines)
  const count = plural(lines.items.length, 'product')

  // An approved order is fixed, and so is a final quote made from exactly these products.
  const quoteIsFinal = quote?.issued && quote.quote?.status === 'active'
  if (orders?.items?.length || (quoteIsFinal && quote.quote.preparation?.expectedSetRevision === lines.setRevision)) {
    const number = quote?.quote?.quoteNumber
    return { key, state: 'done', short: count, detail: number ? `${count} in quote ${number}.` : `${count} ordered.` }
  }

  if (!lines.items.length) return { key, state: 'todo', short: 'Not started', detail: 'No products yet.' }
  const waiting = lines.items.length - active.length
  if (waiting) {
    return { key, state: 'todo', short: 'Quantity missing', detail: `${plural(waiting, 'product')} still ${waiting === 1 ? 'needs' : 'need'} a quantity.` }
  }
  if (!access.quote) return { key, state: 'done', short: count, detail: `${count} with quantities.` }
  if (!goods || !decoration || !draft) return { key, state: 'loading' }

  const changed = goods.draftComparison === 'changed' || decoration.draftComparison === 'changed'
  const blank = !decoration.latestRevisionId && isBlankDraft(draft)
  if (goods.latestRevisionId && (decoration.latestRevisionId || blank) && !changed && draftUsesCurrentPrices(draft, goods, decoration)) {
    const subtotal = draft.revision.selectedChargesSubtotal
    return { key, state: 'done', short: subtotal ? formatMoney(subtotal) : count, detail: blank ? `${count}, blank (no logos), prices saved.` : `${count}, prices and logos saved.` }
  }
  if (draft.latestRevisionId) {
    return { key, state: 'attention', short: 'Check the total', detail: 'Something changed since the last total. Click “See the quote” to update it.' }
  }
  if (!decoration.latestRevisionId) return { key, state: 'todo', short: 'Almost ready', detail: 'Add logos if you need them, then click “See the quote”.' }
  return { key, state: 'todo', short: 'Almost ready', detail: 'Click “See the quote” to continue.' }
}

// Purchase orders: how many of the suppliers' orders are placed.
function purchaseStatus({ purchasing, hasOrder, waitsForOrder }, access) {
  const key = 'purchase'
  if (!access.purchase) return { key, state: 'no-access', short: 'Access needed', detail: 'You need more access to see this step.' }
  if (!hasOrder) return { key, ...waitsForOrder }
  if (!purchasing) return { key, state: 'loading' }
  if (purchasing.failed) return { key, state: 'todo', short: 'Open to check' }
  const drafts = (purchasing.plan?.drafts || []).filter(item => item.lines.length)
  if (!drafts.length) return { key, state: 'todo', short: 'Not started' }
  const placed = new Set((purchasing.issuedPOs || []).filter(po => po.status !== 'withdrawn').map(po => po.draftId))
  const count = drafts.filter(item => placed.has(item.id)).length
  if (count === drafts.length) return { key, state: 'done', short: `${count} ordered` }
  return { key, state: 'todo', short: `${count} of ${drafts.length} ordered`, waiting: access.issue === false }
}

// The final quote was made from an older version of the products and prices.
export function quoteIsOutdated(quote, draft) {
  const used = quote?.quote?.preparation?.combinedDraftRevisionId
  return Boolean(quote?.issued && used && draft?.latestRevisionId && draft.latestRevisionId !== used)
}

// "Status" words for screen readers on the step bar.
export function stateLabel(step) {
  if (step.state === 'done') return 'Done'
  if (step.state === 'attention') return 'Needs update'
  if (step.state === 'locked') return 'Not yet available'
  if (step.state === 'no-access') return 'Access needed'
  if (step.state === 'loading') return 'Checking…'
  return 'To do'
}
