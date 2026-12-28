// The steps that take a project from "new" to "invoiced".
// Plain data and functions (no React) so the rules are easy to read and test.
// Keys and labels are front-end only: the API objects behind them keep their names
// (goods pricing, decoration pricing, quote draft, customer quote, sales order, invoice).

import { formatMoney } from '../quote/money.js'
import { draftUsesCurrentPrices, isBlankDraft } from '../quote/quoteHelpers.js'

export const STEP_KEYS = ['products', 'quote', 'approval', 'invoice']

// Links from before products, prices, logos and charging became one screen.
const oldSteps = { project: 'products', prices: 'products', customize: 'products', charging: 'products' }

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
  approval: {
    label: 'Approval',
    title: 'Did your client say yes?',
    hint: 'Record who approved the quote and how. We’ll create the order for you.',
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
 *   { lines, goods, decoration, draft, quote, orders, invoices }
 * access: { quote: boolean, invoices: boolean }
 *
 * Each step gets:
 *   state: 'done' | 'todo' | 'attention' | 'locked' | 'no-access' | 'loading'
 *   short: a few words for the step bar ("2 products", "$300.00", "QTE-…")
 *   detail: one sentence for the guide card
 *   blockedBy: key of the step to finish first (only when locked)
 */
export function journeyStatus(data, access) {
  const { draft, quote, orders, invoices } = data
  const result = { products: productsStatus(data, access) }
  const set = (key, value) => { result[key] = { key, ...value } }
  const firstOpen = keys => keys.find(key => result[key].state !== 'done')

  if (!access.quote) {
    for (const key of ['quote', 'approval']) {
      set(key, { state: 'no-access', short: 'Access needed', detail: 'You need more access to see this step.' })
    }
  } else {
    const customerQuote = quote?.quote
    const issued = quote?.issued
    const status = customerQuote?.status
    const hasOrder = Boolean(orders?.items?.length)
    // A server where sharing a quote is what makes it final: there is no finalize step.
    const direct = Boolean(quote?.readiness)

    // Quote
    if (quote === undefined || quote === null) set('quote', { state: 'loading' })
    else if (issued && hasOrder) set('quote', { state: 'done', short: customerQuote.quoteNumber, detail: `Quote ${customerQuote.quoteNumber} is approved.` })
    else if (issued && status === 'active' && result.products.state === 'done' && quoteIsOutdated(quote, draft)) {
      set('quote', { state: 'attention', short: 'New version needed', detail: `You changed the products after quote ${customerQuote.quoteNumber}. Finalize a new version and send it to your client.` })
    } else if (issued && status === 'active' && customerQuote.changedSinceIssue) {
      set('quote', { state: 'attention', short: 'Share again', detail: `You changed quote ${customerQuote.quoteNumber} after sharing it. Share it again so your client gets the new version.` })
    } else if (issued && status === 'active') {
      set('quote', { state: 'done', short: customerQuote.quoteNumber, detail: `Quote ${customerQuote.quoteNumber} is ${direct ? 'with your client' : 'final'}.` })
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
      result.quote.hint = 'Check the details. Then copy the client link or send it by email: your client can approve it online.'
      if (result.quote.state === 'attention' && status === 'expired') result.quote.detail = `Quote ${customerQuote.quoteNumber} has expired. Reopen it, or change it and share it again.`
    }

    // Approval (sales order)
    const quoteFinal = Boolean(issued && status === 'active')
    if (issued && (orders === undefined || orders === null)) set('approval', { state: 'loading' })
    else if (hasOrder) {
      const order = orders.items[0]
      set('approval', { state: 'done', short: order.orderNumber, detail: `Order ${order.orderNumber} confirmed.` })
    } else if (!quoteFinal) {
      set('approval', { state: 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'quote']) || 'quote' })
    } else {
      set('approval', { state: 'todo', short: 'With client', detail: `Quote ${customerQuote.quoteNumber} is waiting for your client’s answer.` })
    }
  }

  // Invoice
  const hasOrder = Boolean(orders?.items?.length)
  if (!access.invoices) {
    set('invoice', { state: 'no-access', short: 'Access needed', detail: 'You need invoice access to see this step.' })
  } else if (!hasOrder) {
    set('invoice', { state: result.approval.state === 'loading' ? 'loading' : 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'quote', 'approval']) || 'approval' })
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
  const open = steps.find(step => step.state === 'todo' || step.state === 'attention')
  const allDone = steps.every(step => step.state === 'done')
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
