// The eight steps that take a project from "new" to "invoiced".
// Plain data and functions (no React) so the rules are easy to read and test.
// Keys and labels are front-end only: the API objects behind them keep their names
// (goods pricing, decoration pricing, quote draft, customer quote, sales order, invoice).

import { formatMoney, sumMoney } from '../quote/money.js'
import { draftUsesCurrentPrices } from '../quote/quoteHelpers.js'

export const STEP_KEYS = ['project', 'products', 'prices', 'customize', 'charging', 'quote', 'approval', 'invoice']

export const stepCopy = {
  project: {
    label: 'Project',
    title: 'Your project details',
    hint: 'Who it’s for, what it is and when it’s due. You can change these at any time.',
  },
  products: {
    label: 'Products',
    title: 'What products does your client need?',
    hint: 'Choose the products your client wants, then enter how many of each size or color.',
  },
  prices: {
    label: 'Prices',
    title: 'Check your product prices.',
    hint: 'Prices are taken automatically from your product pricing. Check them, then save.',
  },
  customize: {
    label: 'Customize',
    title: 'Does your product need printing or embroidery?',
    hint: 'Pick the product, where the design goes and how it’s applied. Add at least one to continue.',
  },
  charging: {
    label: 'Charging',
    title: 'How would you like to charge for customization?',
    hint: 'Show printing and embroidery as their own lines on the quote, or keep them inside the product price.',
  },
  quote: {
    label: 'Quote',
    title: 'Your quote is almost ready!',
    hint: 'Add the billing address, tax and delivery charges, then preview the quote before you finalize it.',
  },
  approval: {
    label: 'Approval',
    title: 'Great! Has your client approved the quote?',
    hint: 'When your client says yes, record who approved it and how. We’ll create the confirmed order for you.',
  },
  invoice: {
    label: 'Invoice',
    title: 'It’s time to create your invoice.',
    hint: 'Bill your client for the confirmed order: everything at once, or just part of it.',
  },
}

// Only lines with at least one quantity count as "products the client needs".
export function activeLines(lines) {
  return (lines?.items || []).filter(line => line.selections.some(selection => selection.demandEach > 0))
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
  const { lines, goods, decoration, draft, quote, orders, invoices } = data
  const result = {}
  const set = (key, value) => { result[key] = { key, ...value } }
  const firstOpen = keys => keys.find(key => result[key].state !== 'done')

  // 1. Project: it exists, so this step is always done.
  set('project', { state: 'done', short: 'Created', detail: 'Project created.' })

  // 2. Products
  const active = activeLines(lines)
  if (!lines) set('products', { state: 'loading' })
  else if (active.length) {
    const items = active.reduce((sum, line) => sum + (Number(line.quantityEach) || 0), 0)
    set('products', { state: 'done', short: plural(active.length, 'product'), detail: `${plural(active.length, 'product')} · ${plural(items, 'item')} in total.` })
  } else {
    set('products', { state: 'todo', short: 'Not started', detail: 'No products with a quantity yet.' })
  }
  const productsDone = result.products.state === 'done'

  // 3–6 and 7 need read access to products, master data and clients.
  if (!access.quote) {
    for (const key of ['prices', 'customize', 'charging', 'quote', 'approval']) {
      set(key, { state: 'no-access', short: 'Access needed', detail: 'You need more access to see this step.' })
    }
  } else {
    // 3. Prices
    if (!goods) set('prices', { state: 'loading' })
    else if (!productsDone) set('prices', { state: 'locked', short: 'Waiting', blockedBy: 'products' })
    else if (goods.latestRevisionId && goods.draftComparison === 'changed') {
      set('prices', { state: 'attention', short: 'Needs update', detail: 'Your products or project changed after prices were saved. Refresh the prices.' })
    } else if (goods.latestRevisionId) {
      const subtotal = sumMoney((goods.revision?.items || []).map(item => item.estimate?.goodsSale ?? null))
      set('prices', { state: 'done', short: subtotal ? formatMoney(subtotal) : 'Saved', detail: subtotal ? `Prices saved. Products subtotal ${formatMoney(subtotal)}.` : 'Prices saved.' })
    } else {
      set('prices', { state: 'todo', short: 'Not saved', detail: 'Prices are not saved yet.' })
    }

    // 4. Customize (decoration pricing)
    if (!decoration) set('customize', { state: 'loading' })
    else if (!productsDone) set('customize', { state: 'locked', short: 'Waiting', blockedBy: 'products' })
    else if (decoration.latestRevisionId && decoration.draftComparison === 'changed') {
      set('customize', { state: 'attention', short: 'Needs update', detail: 'Your products or project changed after this was saved. Check it and save again.' })
    } else if (decoration.latestRevisionId) {
      const count = decoration.revision?.placements?.length || 0
      const total = decoration.revision?.decorationSale
      set('customize', {
        state: 'done',
        short: total ? formatMoney(total) : 'Saved',
        detail: [count ? `${plural(count, 'customization')} saved` : 'Saved', total && `Customization cost ${formatMoney(total)}`].filter(Boolean).join(' · ') + '.',
      })
    } else {
      set('customize', { state: 'todo', short: 'Not added', detail: 'A quote needs at least one printing or embroidery option.' })
    }

    // 5. Charging (quote draft)
    const draftReady = Boolean(goods && decoration && draftUsesCurrentPrices(draft, goods, decoration))
    if (!goods || !decoration || draft === undefined || draft === null) set('charging', { state: 'loading' })
    else if (!goods.latestRevisionId || !decoration.latestRevisionId) {
      set('charging', { state: 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'prices', 'customize']) || (!goods.latestRevisionId ? 'prices' : 'customize') })
    } else if (draftReady) {
      set('charging', { state: 'done', short: 'Saved', detail: treatmentSummary(draft.revision?.treatments) })
    } else if (draft.latestRevisionId) {
      set('charging', { state: 'attention', short: 'Needs update', detail: 'Prices changed since you chose. Confirm how to charge again.' })
    } else {
      set('charging', { state: 'todo', short: 'Not chosen', detail: 'Choose how customization appears on the quote.' })
    }

    // 6. Quote
    const customerQuote = quote?.quote
    const issued = quote?.issued
    const status = customerQuote?.status
    const hasOrder = Boolean(orders?.items?.length)
    if (quote === undefined || quote === null) set('quote', { state: 'loading' })
    else if (issued && (status === 'active' || hasOrder)) {
      set('quote', { state: 'done', short: customerQuote.quoteNumber, detail: `Quote ${customerQuote.quoteNumber} is final.` })
    } else if (issued && status === 'expired') {
      set('quote', { state: 'attention', short: 'Expired', detail: `Quote ${customerQuote.quoteNumber} has expired. Reopen it or make a new version.` })
    } else if (!draftReady) {
      set('quote', { state: 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'prices', 'customize', 'charging']) || 'charging' })
    } else if (customerQuote?.preparation) {
      set('quote', { state: 'todo', short: 'Draft saved', detail: 'Your quote draft is saved. Preview it, then finalize.' })
    } else {
      set('quote', { state: 'todo', short: 'Not started', detail: 'Add the billing details, then preview and finalize.' })
    }

    // 7. Approval (sales order)
    const quoteFinal = Boolean(issued && status === 'active')
    if (issued && (orders === undefined || orders === null)) set('approval', { state: 'loading' })
    else if (hasOrder) {
      const order = orders.items[0]
      set('approval', { state: 'done', short: order.orderNumber, detail: `Order ${order.orderNumber} confirmed.` })
    } else if (!quoteFinal) {
      set('approval', { state: 'locked', short: 'Waiting', blockedBy: firstOpen(['products', 'prices', 'customize', 'charging', 'quote']) || 'quote' })
    } else {
      set('approval', { state: 'todo', short: 'With client', detail: `Quote ${customerQuote.quoteNumber} is waiting for your client’s answer.` })
    }
  }

  // 8. Invoice
  const hasOrder = Boolean(orders?.items?.length)
  if (!access.invoices) {
    set('invoice', { state: 'no-access', short: 'Access needed', detail: 'You need invoice access to see this step.' })
  } else if (!hasOrder) {
    set('invoice', { state: result.approval.state === 'loading' ? 'loading' : 'locked', short: 'Waiting', blockedBy: firstOpen(STEP_KEYS.slice(0, 7)) || 'approval' })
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
    || 'project'
  return { steps, loading, allDone, recommended }
}

function treatmentSummary(treatments = []) {
  const kinds = new Set(treatments.map(item => item.treatment))
  if (kinds.size === 1 && kinds.has('charge_separately')) return 'Customization is charged as its own line on the quote.'
  if (kinds.size === 1 && kinds.has('included_in_goods')) return 'Customization is included in the product price.'
  return 'Some customization is charged separately, some is included in the product price.'
}

// "Status" words for the badge on the guide card.
export function stateLabel(step) {
  if (step.state === 'done') return step.key === 'project' ? 'Created' : 'Done'
  if (step.state === 'attention') return 'Needs update'
  if (step.state === 'locked') return 'Not yet available'
  if (step.state === 'no-access') return 'Access needed'
  if (step.state === 'loading') return 'Checking…'
  return 'To do'
}

export function stateTone(step) {
  return { done: 'success', attention: 'warning', todo: 'primary' }[step.state] || 'default'
}
