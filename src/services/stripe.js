import { ApiError } from './api'
import { mutate, readData } from './workspace'

// Organization Stripe Connect (card and ACH on invoices) and the signed-in
// Checkout return pages. Connecting an account is separate from a customer payment.
//
// OAuth return: /app/integrations/stripe/callback
//   POST { code, state } → /organizations/:organizationId/integrations/stripe/callback
// Checkout return (read only): /app/invoice-payments/success and /cancel
//   GET /organizations/:organizationId/invoice-payments/:paymentRequestId

const ORGANIZATION_KEY = 'bms.stripe.organizationId'
const PAYMENT_KEY = 'bms.invoice-payment'
const OBJECT_ID = /^[a-f0-9]{24}$/i
// "1001" for new projects, "PRJ-7K9M2X4A" for older ones.
const PROJECT_REFERENCE = /^(?:[1-9]\d{0,14}|PRJ-[0-9A-HJKMNP-TV-Z]{8})$/
const SAFE_TOKEN = /^[A-Za-z0-9_-]{1,64}$/

export const stripeCallbackPath = '/app/integrations/stripe/callback'
export const invoicePaymentSuccessPath = '/app/invoice-payments/success'
export const invoicePaymentCancelPath = '/app/invoice-payments/cancel'

const returnPaths = new Set([
  stripeCallbackPath,
  invoicePaymentSuccessPath,
  invoicePaymentCancelPath,
])

function currentPath() {
  return window.location.pathname.replace(/\/+$/, '') || '/'
}

function objectId(value) {
  return OBJECT_ID.test(value || '') ? value : null
}

function rememberOrganization(organizationId) {
  const id = objectId(organizationId)
  if (!id) return
  try { sessionStorage.setItem(ORGANIZATION_KEY, id) } catch { /* storage blocked */ }
}

// The Connect callback and Checkout return pages must reopen the workspace that
// started the redirect, not whichever organization is first in the account.
export function rememberedStripeOrganizationId() {
  if (typeof window === 'undefined' || !returnPaths.has(currentPath())) return null
  try { return objectId(sessionStorage.getItem(ORGANIZATION_KEY)) } catch { return null }
}

export function rememberStripeOrganization(organizationId) {
  rememberOrganization(organizationId)
}

// Drop code, state, and Stripe's error query before the app renders, navigates,
// or anything else can read the address bar. The one-time code stays in memory.
let oauthReturn = null
let invoicePaymentReturn = null

function captureBrowserReturn() {
  if (typeof window === 'undefined') return
  const path = currentPath()
  if (path === stripeCallbackPath) {
    const params = new URLSearchParams(window.location.search)
    oauthReturn = {
      code: params.get('code'),
      state: params.get('state'),
      error: params.get('error'),
    }
    stripAddressBar(path)
    return
  }
  if (path === invoicePaymentSuccessPath || path === invoicePaymentCancelPath) {
    const params = new URLSearchParams(window.location.search)
    const context = paymentContextFromParams(params)
    const hasContext = context.organizationId || context.paymentRequestId || context.projectReference || context.draftId
    // A refresh after the query is removed keeps the context saved on the first visit.
    if (hasContext) {
      if (context.organizationId) rememberOrganization(context.organizationId)
      try { sessionStorage.setItem(PAYMENT_KEY, JSON.stringify(context)) } catch { /* storage blocked */ }
      invoicePaymentReturn = context
    }
    stripAddressBar(path)
  }
}

function stripAddressBar(path) {
  if (!window.location.search && !window.location.hash) return
  window.history.replaceState(window.history.state, '', path)
}

function paymentContextFromParams(params) {
  const read = (...keys) => keys.map(key => params.get(key)).find(Boolean) || ''
  const invoiceNumber = read('invoiceNumber', 'invoice_number')
  return {
    organizationId: objectId(read('organizationId', 'organization_id')),
    paymentRequestId: objectId(read('paymentRequestId', 'payment_request_id')),
    projectReference: PROJECT_REFERENCE.test(read('projectReference', 'project_reference')) ? read('projectReference', 'project_reference') : null,
    draftId: objectId(read('draftId', 'draft_id')),
    invoiceId: objectId(read('invoiceId', 'invoice_id')),
    invoiceNumber: SAFE_TOKEN.test(invoiceNumber) ? invoiceNumber : null,
  }
}

captureBrowserReturn()

export function stripeOAuthReturn() {
  return oauthReturn
}

export function invoicePaymentContext() {
  if (invoicePaymentReturn) return invoicePaymentReturn
  try {
    const stored = JSON.parse(sessionStorage.getItem(PAYMENT_KEY) || 'null')
    if (!stored || typeof stored !== 'object') return null
    return {
      organizationId: objectId(stored.organizationId),
      paymentRequestId: objectId(stored.paymentRequestId),
      projectReference: PROJECT_REFERENCE.test(stored.projectReference || '') ? stored.projectReference : null,
      draftId: objectId(stored.draftId),
      invoiceId: objectId(stored.invoiceId),
      invoiceNumber: SAFE_TOKEN.test(stored.invoiceNumber || '') ? stored.invoiceNumber : null,
    }
  } catch {
    return null
  }
}

export function stripeConnectionPath(base) {
  return `${base}/integrations/stripe`
}

export async function readStripeConnection(path, options) {
  try {
    return await readData(path, options)
  } catch (error) {
    if (error.status === 404) return { status: 'disconnected', revision: 0 }
    throw error
  }
}

// Only Stripe's own OAuth screen. The code never travels in our storage.
export function stripeAuthorizeUrl(value) {
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname === 'connect.stripe.com' &&
      url.pathname === '/oauth/authorize'
    ) return url.href
  } catch { /* fall through */ }
  throw new ApiError('The Stripe connection link could not be verified. Please try again.', { code: 'INVALID_STRIPE_URL' })
}

export async function startStripeConnection(base, organizationId) {
  rememberOrganization(organizationId)
  const returnUrl = `${window.location.origin}${stripeCallbackPath}`
  const result = await mutate('post', `${stripeConnectionPath(base)}/connect`, { returnUrl })
  return stripeAuthorizeUrl(result?.authorizationUrl)
}

export function disconnectStripeRequest(base, connection) {
  return ['post', `${stripeConnectionPath(base)}/disconnect`, { expectedRevision: connection.revision }]
}

let callbackRequest = null
export function completeStripeCallback(base, { code, state }) {
  if (!callbackRequest) {
    callbackRequest = mutate('post', `${stripeConnectionPath(base)}/callback`, { code, state })
      .catch(error => {
        callbackRequest = null
        throw error
      })
  }
  return callbackRequest
}

export function stripeOAuthMessage(errorCode) {
  if (errorCode === 'access_denied') return 'Stripe authorization was canceled. No account was connected.'
  if (errorCode) return 'Stripe could not authorize this connection. Start again from Integrations.'
  return 'This page did not receive a Stripe authorization. Start again from Integrations.'
}

export function invoicePaymentPath(base, paymentRequestId) {
  return `${base}/invoice-payments/${paymentRequestId}`
}

const paidStatuses = new Set(['paid', 'succeeded'])
const processingStatuses = new Set(['processing', 'pending', 'requires_action', 'requires_capture'])

// Prefer the payment status over Checkout's own "complete", which only means
// the payer finished the Stripe page. ACH can still be pending after that.
export function paymentStatusValue(payload) {
  const paymentStatus = payload?.paymentStatus
  if (typeof paymentStatus === 'string' && paymentStatus.trim()) return paymentStatus.trim().toLowerCase()
  if (typeof payload?.status === 'string') return payload.status.trim().toLowerCase()
  return ''
}

export function describePaymentStatus(payload) {
  const status = paymentStatusValue(payload)
  if (paidStatuses.has(status)) {
    return {
      label: 'Paid',
      tone: 'success',
      detail: 'The payment is confirmed. This page did not change the invoice; it shows the status already recorded.',
    }
  }
  if (status === 'processing' || status === 'pending') {
    return {
      label: status === 'processing' ? 'Processing' : 'Pending',
      tone: 'warning',
      detail: 'The payment is still pending. Bank transfers (ACH) often stay processing after checkout. The invoice is not marked paid from this page.',
    }
  }
  if (processingStatuses.has(status)) {
    return {
      label: 'Pending',
      tone: 'warning',
      detail: 'Stripe still needs this payment to clear. The invoice is not marked paid from this page.',
    }
  }
  if (status === 'complete') {
    return {
      label: 'Not paid yet',
      tone: 'warning',
      detail: 'Checkout finished, but the payment is not confirmed. The invoice stays unpaid until the payment status says it has cleared.',
    }
  }
  if (status === 'failed' || status === 'expired') {
    return {
      label: 'Not paid',
      tone: 'danger',
      detail: 'The payment did not go through. The original payment request is unchanged.',
    }
  }
  return {
    label: 'Not paid',
    tone: 'default',
    detail: status === 'canceled' || status === 'cancelled'
      ? 'Checkout was canceled. The original payment request is still in place.'
      : 'The invoice is not paid. This page only shows the current payment status.',
  }
}
