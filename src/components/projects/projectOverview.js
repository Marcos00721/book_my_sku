// Reads the summary the server sends with each project (`overview`, `responsibilities`),
// so the list and the project header need no request per row.
// Everything here only describes and links: what a person may do is decided by the step itself.

// Server section -> the step of the project that shows it.
const stepOf = { products: 'products', draft: 'products', quotes: 'quote', sales_orders: 'approval', procurement: 'approval', invoices: 'invoice' }

// The server's reason codes in plain words. `tone` colors the link: 'warning' needs
// the user, 'info' waits for someone else, '' is simply what comes next.
const byCode = {
  NO_PROJECT_LINES: ['Add products', ''],
  QUOTE_DRAFT_INCOMPLETE: ['Finish the prices', ''],
  QUOTE_DRAFT_OUTDATED: ['Update the prices', 'warning'],
  QUOTE_READY_TO_SEND: ['Share the quote', ''],
  QUOTE_AWAITING_APPROVAL: ['Waiting for the client', 'info'],
  QUOTE_CHANGES_REQUESTED: ['Client asked for changes', 'warning'],
  QUOTE_UNAVAILABLE: ['Check the quote', 'warning'],
  AGREEMENT_CANCELLED: ['Order cancelled', 'warning'],
  PURCHASE_EXCEPTION_OPEN: ['Fix a purchase order problem', 'warning'],
  INVOICE_PAYMENT_REVIEW_REQUIRED: ['Check the payments', 'warning'],
  CUSTOMER_DUE: ['Collect the payment', ''],
  PROJECT_CLIENT_ARCHIVED: ['Client is archived', 'warning'],
}

// Actions the server sends without a code.
const byLabel = {
  'Open Quote draft': 'Make the quote',
  'Review and record customer approval': 'Record the approval',
  'Open accepted Sales Order': 'See the order',
  'Open Purchase Orders': 'Order from suppliers',
  'Review invoice eligibility': 'Send the invoice',
}

export const hasOverview = project => Boolean(project?.overview)

/** The one thing to do next on a project: { label, step, tone }, or null when the server names nothing. */
export function nextStep(project) {
  const overview = project?.overview
  const action = overview?.nextActions?.[0]
  if (!action) return null
  // An approved project with nothing invoiced yet: the invoice is the step that moves it on.
  const invoices = overview.invoices
  if (!action.code && action.section === 'sales_orders' && invoices?.availability === 'available' && !invoices.issuedCount) {
    return { label: invoices.openDraftCount ? 'Finish the invoice' : 'Send the invoice', step: 'invoice', tone: '' }
  }
  const [label, tone] = byCode[action.code] || [byLabel[action.label] || action.label, '']
  return { label, tone, step: stepOf[action.section] || null }
}

/**
 * The money on a project: the approved order when there is one, else the quote the client has.
 * { state: 'available', kind: 'Order' | 'Quote', number, total } | { state: 'unavailable' } | null (nothing to show).
 */
export function projectAmount(overview) {
  const { order, quote } = overview || {}
  if (order?.availability === 'available' && order.accepted) {
    return { state: 'available', kind: 'Order', number: order.accepted.orderNumber, total: order.accepted.total }
  }
  if (quote?.availability === 'available' && quote.issued) {
    return { state: 'available', kind: 'Quote', number: quote.issued.quoteNumber, total: quote.issued.total }
  }
  // Never show "nothing" for something that could not be read.
  if (order?.availability === 'unavailable' || quote?.availability === 'unavailable') return { state: 'unavailable' }
  return null
}

/** The name the server sends for one of the project's people ('ownerId', 'clientRepId', …), or ''. */
export function staffName(project, field = 'ownerId') {
  return project?.responsibilities?.find(item => item.field === field)?.actor?.label || ''
}

const paymentWords = {
  unpaid: 'Not paid yet', partially_paid: 'Partly paid', paid: 'Paid', no_payment_due: 'Nothing to pay', requires_review: 'Check the payments',
}

/**
 * The few facts shown at the top of an open project: [{ key, label, value, detail, tone }].
 * Hidden sections are left out; one that could not be read says so instead of showing zero.
 */
export function projectFacts(overview) {
  if (!overview) return []
  const facts = []
  const unread = (key, label) => facts.push({ key, label, value: 'Couldn’t load', detail: 'Refresh to try again', tone: 'muted' })
  const amount = projectAmount(overview)
  if (amount?.state === 'available') facts.push({ key: 'amount', label: amount.kind, value: amount.total, money: true, detail: amount.number })
  else if (amount) unread('amount', 'Quote')

  const invoices = overview.invoices
  if (invoices?.availability === 'unavailable') unread('payment', 'Payment')
  else if (invoices?.availability === 'available' && invoices.issuedCount > 0) {
    const payment = invoices.payment
    const due = payment?.outstanding && Number(payment.outstanding) > 0 ? payment.outstanding : null
    facts.push({
      key: 'payment', label: 'Payment',
      value: paymentWords[payment?.status] || `${invoices.issuedCount} invoice${invoices.issuedCount === 1 ? '' : 's'} sent`,
      detail: due ? { money: due, text: 'still to pay' } : `${invoices.issuedCount} invoice${invoices.issuedCount === 1 ? '' : 's'} sent`,
      tone: payment?.status === 'paid' ? 'success' : payment?.status === 'requires_review' ? 'warning' : '',
    })
  }

  const purchases = overview.purchases
  if (purchases?.availability === 'unavailable') unread('purchases', 'Supplier orders')
  else if (purchases?.availability === 'available' && purchases.activeCount > 0) {
    facts.push({
      key: 'purchases', label: 'Supplier orders',
      value: `${purchases.receivedCount} of ${purchases.activeCount} received`,
      detail: purchases.openExceptionCount ? `${purchases.openExceptionCount} with a problem` : '',
      tone: purchases.openExceptionCount ? 'warning' : purchases.receivedCount === purchases.activeCount ? 'success' : '',
    })
  }
  return facts
}
