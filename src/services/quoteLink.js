// The client's page behind a quote approval link: /quote-preview#<secret>.
// The secret is taken out of the address bar at once and kept only in memory.
import { quoteLinkApi } from './api'

const path = '/public/quotes/preview'
export const isQuoteLinkToken = token => /^[a-f0-9]{24}\.[A-Za-z0-9_-]{43}$/.test(token || '')
// The one-time code from the approval email.
export const isApprovalCode = code => /^[A-Za-z0-9_-]{43}$/.test(code || '')

let heldToken = null
export function takeQuoteLinkToken() {
  const hash = window.location.hash.slice(1)
  if (hash) {
    heldToken = decodeURIComponent(hash)
    window.history.replaceState(null, '', window.location.pathname)
  }
  return heldToken
}

export function readQuoteLink(token) {
  return quoteLinkApi.get(path, token).then(response => response.data)
}

// `operationKey` stays the same when the same answer is sent again, so it never counts twice.
export function answerQuoteLink(token, body) {
  return quoteLinkApi.post(path, body, token).then(response => response.data)
}
