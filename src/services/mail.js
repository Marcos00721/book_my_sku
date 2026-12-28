import { api, ApiError, apiSharesPageOrigin, downloadBytes } from './api'
import { queryPath, readData } from './workspace'

// Personal email accounts (Microsoft 365 Outlook or SMTP), drafts, review and send.
// Contract: backend docs mail-connection-foundation.md, mail-microsoft-oauth.md,
// mail-drafts-api.md, mail-confirmation-api.md and mail-controlled-graph.md.

export const mailPath = (base, path = '') => `${base}/mail${path}`

// ---------- Settings from the frontend environment ----------

// Must match one `id` in the backend's MAIL_GRAPH_REDIRECT_PROFILES_JSON.
export const graphRedirectProfileId = import.meta.env.VITE_MAIL_GRAPH_REDIRECT_PROFILE || 'web'

// Optional profiles the operator sets up (backend docs mail-outlook.com.md and
// mail-reply-evidence.md). Empty means that option is hidden.
// Personal Outlook.com / Hotmail / Live sending: an `id` in MAIL_GRAPH_CONSUMER_REDIRECT_PROFILES_JSON.
export const graphPersonalProfileId = String(import.meta.env.VITE_MAIL_GRAPH_CONSUMER_REDIRECT_PROFILE || '').trim()
// Reply checking (read-only access): ids in MAIL_REPLY_REDIRECT_PROFILES_JSON (work or school)
// and MAIL_GRAPH_CONSUMER_READ_REDIRECT_PROFILES_JSON (personal).
const graphReadProfileId = String(import.meta.env.VITE_MAIL_REPLY_REDIRECT_PROFILE || '').trim()
const graphPersonalReadProfileId = String(import.meta.env.VITE_MAIL_GRAPH_CONSUMER_READ_REDIRECT_PROFILE || '').trim()

// Microsoft sends the person back to the API, which checks its secure cookie and
// the address it was called on. That only works where the app and the API share
// one address, so Outlook sign-in is offered there and nowhere else.
export const outlookSignInHere = apiSharesPageOrigin
// Personal Outlook is offered when it is set up and sign-in can work here.
export const personalOutlookOffered = outlookSignInHere && Boolean(graphPersonalProfileId)

// Approved SMTP profile IDs (backend MAIL_SMTP_ENDPOINT_PROFILES_JSON). The API has
// no endpoint that lists them, so the frontend is told about them here.
export const smtpProfileIds = String(import.meta.env.VITE_MAIL_SMTP_PROFILES || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)

// ---------- Connections and senders ----------

export const connectionsPath = (base) => queryPath(mailPath(base, '/connections'), { limit: '50' })
export const connectionPath = (base, id) => mailPath(base, `/connections/${id}`)
export const senderPath = (base, connectionId, senderId) => `${connectionPath(base, connectionId)}/senders/${senderId}`

// Write helpers return [method, path, body] for useMutation().run(...request), which
// keeps the same Idempotency-Key when an uncertain request is retried.

export function createSmtpRequest(base, details) {
  return ['post', mailPath(base, '/connections'), smtpConnection(details)]
}

export function replaceSmtpRequest(base, connection, details) {
  return ['post', `${connectionPath(base, connection.id)}/replace`, {
    expectedRevision: connection.revision,
    expectedEpoch: connection.epoch,
    connection: smtpConnection(details),
  }]
}

function smtpConnection({ label, endpointProfileId, username, password }) {
  return {
    provider: 'smtp',
    label: label.trim(),
    config: { kind: 'smtp', endpointProfileId: endpointProfileId.trim() },
    credential: { username, password },
  }
}

export function disconnectRequest(base, connection) {
  return ['post', `${connectionPath(base, connection.id)}/disconnect`, {
    expectedRevision: connection.revision,
    expectedEpoch: connection.epoch,
  }]
}

export function addSenderRequest(base, connection, { address, displayName, replyTo }) {
  return ['post', `${connectionPath(base, connection.id)}/senders`, {
    expectedRevision: connection.revision,
    expectedEpoch: connection.epoch,
    address: address.trim(),
    displayName: displayName.trim(),
    ...(replyTo?.trim() ? { replyTo: replyTo.trim() } : {}),
  }]
}

export function readSender(base, connectionId, senderId, options) {
  return readData(senderPath(base, connectionId, senderId), options)
}

// ---------- Outlook sign-in (Microsoft 365 or personal Outlook) ----------
// The browser holds a short-lived HttpOnly cookie for the flow, so the app and API
// must be served from the same HTTPS origin (see .env.example).

export const isPersonalOutlook = (connection) => connection?.accountKind === 'consumer'
export const outlookLabel = (connection) => (isPersonalOutlook(connection) ? 'Personal Outlook' : 'Outlook (Microsoft 365)')

// The profile that matches the account type; '' when this app isn't set up for it
// or Outlook sign-in can't work at this address.
export function outlookProfileFor(connection, { personal = isPersonalOutlook(connection), replies = false } = {}) {
  if (!outlookSignInHere) return ''
  if (replies) return personal ? graphPersonalReadProfileId : graphReadProfileId
  return personal ? graphPersonalProfileId : graphRedirectProfileId
}

// `connection` null = a new account. `replies` = ask to check this account for replies.
export async function startOutlookConnection(base, connection, { personal = false, replies = false } = {}) {
  const redirectProfileId = outlookProfileFor(connection, { personal: connection ? isPersonalOutlook(connection) : personal, replies })
  if (!redirectProfileId) throw new ApiError('This option isn’t set up on this server yet. Ask your administrator.', { code: 'MAIL_PROFILE_MISSING' })
  const current = connection && {
    mode: 'reconnect',
    redirectProfileId,
    connectionId: connection.id,
    expectedEpoch: connection.epoch,
    expectedRevision: connection.revision,
  }
  const body = !connection
    ? { mode: 'create', redirectProfileId }
    : replies
      ? { ...current, purpose: 'inbound_metadata', expectedReadRevision: connection.replyDetection?.readConsent?.revision ?? null }
      : current
  const response = await api.post(mailPath(base, '/graph/flows'), body)
  const url = microsoftSignInUrl(response?.data?.authorizationUrl)
  // Microsoft's return link doesn't say which kind of sign-in this was; remember it here.
  try {
    sessionStorage.setItem(flowKey, replies ? 'replies' : 'send')
  } catch {
    /* Blocked storage: the dialog falls back to the sending wording. */
  }
  return url
}

export function stopReplyCheckingRequest(base, connection) {
  return ['post', `${connectionPath(base, connection.id)}/reply-consent/revoke`, {
    expectedRevision: connection.replyDetection.readConsent.revision,
    erase: false,
  }]
}

// Only ever navigate to Microsoft's own sign-in page.
function microsoftSignInUrl(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.hostname === 'login.microsoftonline.com' && !url.username && !url.password)
      return url.href
  } catch {
    /* fall through */
  }
  throw new ApiError('The Microsoft sign-in link could not be verified. Please try again.', { code: 'INVALID_SIGN_IN_URL' })
}

export async function inspectOutlookConnection(base, handle) {
  const response = await api.post(mailPath(base, '/graph/flows/inspect'), { handle })
  return response.data
}

export function completeOutlookRequest(base, handle, confirmedMailbox) {
  return ['post', mailPath(base, '/graph/flows/complete'), {
    handle,
    confirmedMailbox,
    confirmIdentity: true,
  }]
}

// Microsoft sends the user back to /app/integrations/email/complete#mail-connect=<handle>.
// Take the handle once, remove it from the address bar and keep it in memory only.
const flowKey = 'bms.mail.flow'
let connectHandle = null
let connectPurpose = 'send'
export function takeOutlookHandle() {
  const match = /(?:^#|&)mail-connect=([^&]+)/.exec(window.location.hash)
  if (match) {
    connectHandle = decodeURIComponent(match[1])
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    try {
      connectPurpose = sessionStorage.getItem(flowKey) === 'replies' ? 'replies' : 'send'
      sessionStorage.removeItem(flowKey)
    } catch {
      connectPurpose = 'send'
    }
  }
  return connectHandle
}
// 'replies' when the sign-in was to allow reply checking, else 'send'.
export const outlookHandlePurpose = () => connectPurpose
export function forgetOutlookHandle() {
  connectHandle = null
  connectPurpose = 'send'
}

// ---------- Remembered IDs (no secrets, no message content) ----------
// The API has no "list senders" or "list sent emails" endpoint, so the browser
// remembers which sender belongs to a connection and which send belongs to a draft.

function readStore(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}
function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage full or blocked: the IDs are a convenience only. */
  }
}

const sendersKey = (organizationId) => `bms.mail.senders.${organizationId}`
export function knownSenderIds(organizationId, connectionId) {
  const ids = readStore(sendersKey(organizationId))[connectionId]
  return Array.isArray(ids) ? ids.filter((id) => /^[a-f0-9]{24}$/i.test(id)) : []
}
export function rememberSender(organizationId, connectionId, senderId) {
  const store = readStore(sendersKey(organizationId))
  const ids = new Set(Array.isArray(store[connectionId]) ? store[connectionId] : [])
  ids.add(senderId)
  store[connectionId] = [...ids]
  writeStore(sendersKey(organizationId), store)
}

const sendsKey = (organizationId) => `bms.mail.sends.${organizationId}`
export function draftSends(organizationId, draftId) {
  const sends = readStore(sendsKey(organizationId))[draftId]
  return Array.isArray(sends) ? sends : []
}
export function rememberSend(organizationId, draftId, send) {
  const store = readStore(sendsKey(organizationId))
  const sends = Array.isArray(store[draftId]) ? store[draftId] : []
  store[draftId] = [...sends.filter((item) => item.id !== send.id), send]
  writeStore(sendsKey(organizationId), store)
}

// ---------- Drafts, review and send ----------

export const draftsPath = (base, projectId, after) =>
  queryPath(mailPath(base, '/drafts'), { kind: 'project', recordId: projectId, limit: '10', after })
export const draftPath = (base, draftId) => mailPath(base, `/drafts/${draftId}`)

export function saveDraftRequest(base, draft, selection) {
  return draft
    ? ['patch', draftPath(base, draft.id), { ...selection, expectedRevision: draft.revision }]
    : ['post', mailPath(base, '/drafts'), selection]
}

export function reviewRequest(base, draft) {
  return ['post', `${draftPath(base, draft.id)}/reviews`, { expectedRevision: draft.revision }]
}

// Without `authorizeDispatch` the server only records the confirmed email; it never sends it.
export function confirmRequest(base, review, send) {
  return ['post', mailPath(base, `/reviews/${review.id}/confirm`), {
    token: review.token,
    ...(send ? { authorizeDispatch: true } : {}),
  }]
}

export const outboundPath = (base, outboundId) => mailPath(base, `/outbound/${outboundId}`)
export function cancelRequest(base, status) {
  return ['post', `${outboundPath(base, status.id)}/cancel`, { expectedRevision: status.revision }]
}

// Attachment links from the API start with /api/v1; the API client adds that itself.
export function downloadAttachment(downloadPath) {
  return downloadBytes(downloadPath.replace(/^\/api\/v1/, ''))
}

// ---------- Recipients ----------

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/

// "Jane Doe <jane@example.com>, bob@example.com" -> [{ address, displayName }]
export function parseRecipients(text) {
  const recipients = []
  const invalid = []
  for (const part of String(text || '').split(/[,;\n]/).map((value) => value.trim()).filter(Boolean)) {
    const named = /^(.*)<([^<>]+)>$/.exec(part)
    const address = (named ? named[2] : part).trim()
    const displayName = (named ? named[1] : '').trim().replace(/^"|"$/g, '').trim()
    if (!EMAIL.test(address) || address.length > 254 || displayName.length > 160) invalid.push(part)
    else recipients.push({ address, displayName: displayName || address })
  }
  return { recipients, invalid }
}

export function formatRecipients(list = []) {
  return list.map(({ address, displayName }) => (displayName && displayName !== address ? `${displayName} <${address}>` : address)).join(', ')
}

// ---------- Plain-language errors ----------

const messages = {
  NOT_FOUND: 'Email isn’t switched on for this server yet. Ask your administrator to enable it.',
  MAIL_DISABLED: 'Email isn’t switched on for this server yet. Ask your administrator to enable it.',
  MAIL_UNAVAILABLE: 'Email isn’t available right now. Please try again shortly.',
  MAIL_GRAPH_DISABLED: 'Outlook connections aren’t switched on for this server yet.',
  MAIL_DRAFTS_DISABLED: 'Email drafts aren’t switched on for this server yet.',
  MAIL_CONFIRMATIONS_DISABLED: 'Reviewing and sending emails isn’t switched on for this server yet.',
  MAIL_SCHEMA_REQUIRED: 'The email database setup hasn’t been applied on this server yet. Ask your administrator.',
  MAIL_ACCESS_DENIED: 'You don’t have permission to do this. Ask your workspace owner to turn on Email in Roles & permissions.',
  MAIL_KEY_UNAVAILABLE: 'The server’s email encryption keys aren’t set up. Ask your administrator.',
  MAIL_INPUT_INVALID: 'Some details aren’t valid. Check the fields and try again.',
  MAIL_ENDPOINT_PROFILE_UNAVAILABLE: 'That mail server profile isn’t approved on this server. Check the profile name with your administrator.',
  MAIL_CONNECTION_CHANGED: 'This email account changed since you opened it. Reload and try again.',
  MAIL_CONNECTION_NOT_FOUND: 'This email account no longer exists. Reload the page.',
  MAIL_SENDER_LIMIT: 'This account already has the maximum of 20 sender addresses.',
  MAIL_SENDER_NOT_FOUND: 'That sender address no longer exists. Reload the page.',
  MAIL_OAUTH_RESTART_REQUIRED: 'The Microsoft sign-in can’t be finished. Start connecting Outlook again.',
  MAIL_OAUTH_EXPIRED: 'The Microsoft sign-in expired (it lasts 10 minutes). Start connecting Outlook again.',
  MAIL_OAUTH_BROWSER_REQUIRED: 'Finish the Microsoft sign-in in the same browser you started it in, then try again.',
  MAIL_GRAPH_MAILBOX_UNAVAILABLE: 'This Microsoft account has no Outlook mailbox to send from. Sign in with an account that has one.',
  MAIL_GRAPH_IDENTITY_INVALID: graphPersonalProfileId
    ? 'Microsoft couldn’t confirm this account. Use “Personal Outlook” for Outlook.com, Hotmail or Live, and “Outlook (Microsoft 365)” for work or school accounts.'
    : 'Microsoft couldn’t confirm this account. Personal Outlook.com accounts aren’t supported here yet; use a work or school account.',
  MAIL_PROFILE_MISSING: 'This option isn’t set up on this server yet. Ask your administrator.',
  INBOUND_DISABLED: 'Checking for replies isn’t switched on for this server yet.',
  INBOUND_READ_CONSENT_REQUIRED: 'Reply checking is already off for this account.',
  INBOUND_ACCOUNT_CHANGED: 'This account changed since you turned on reply checking. Turn it on again.',
  INBOUND_ACCOUNT_PROOF_REQUIRED: 'Microsoft couldn’t confirm this is the same mailbox. Sign in with the mailbox you send from.',
  INBOUND_GRANT_CHANGED: 'Reply checking changed since you opened this page. Reload and try again.',
  GRAPH_READ_ACCESS_UNQUALIFIED: 'Reply checking hasn’t been approved for this mailbox yet. Ask your administrator.',
  MAIL_GRAPH_CONSENT_REQUIRED: 'Microsoft needs permission to send mail for this account. Ask your Microsoft 365 admin to approve the app.',
  MAIL_GRAPH_UNAVAILABLE: 'Microsoft didn’t respond. Please try again in a moment.',
  MAIL_CREDENTIAL_UNAVAILABLE: 'Your Outlook sign-in has expired. Reconnect the account in Integrations → Email.',
  MAIL_SOURCE_CHANGED: 'The project changed after this draft was saved. Edit the draft and save it again.',
  MAIL_SOURCE_NOT_FOUND: 'This project can’t be found any more.',
  MAIL_SOURCE_UNAVAILABLE: 'Projects can’t be linked to emails on this server yet. Ask your administrator.',
  MAIL_SENDER_UNAVAILABLE: 'The “From” address on this draft can’t be used any more. Edit the draft and choose a connected account.',
  MAIL_MESSAGE_NOT_FOUND: 'This draft no longer exists. Reload the page.',
  MAIL_REVIEW_EXPIRED: 'The review expired after 10 minutes. Review the email again.',
  MAIL_REVIEW_USED: 'This email was already confirmed.',
  MAIL_REVIEW_CHANGED: 'The draft or account changed after you reviewed it. Review it again.',
  MAIL_REVIEW_NOT_FOUND: 'This review no longer exists. Review the email again.',
  MAIL_DISPATCH_NOT_AVAILABLE: 'Sending isn’t available for your account right now. Your account or a recipient may be outside the approved sending list.',
  MAIL_OUTBOUND_CANCELLATION_CLOSED: 'It’s too late to cancel: this email is already being sent.',
  MAIL_OUTBOUND_CHANGED: 'This email’s status changed. Refresh to see the latest.',
  MAIL_OUTBOUND_NOT_FOUND: 'This sent email can’t be found.',
  MAIL_QUOTE_UNAVAILABLE: 'The quote PDF can’t be attached right now. Check the quote is still active and try again.',
  MAIL_QUOTE_PRIVATE_REQUIRED: 'Drafts with attachments can’t be shared.',
  MAIL_DOCUMENT_UNAVAILABLE: 'The attached document changed or isn’t ready. Edit the draft and attach it again.',
  MAIL_DOCUMENT_SELECTION_INVALID: 'The attached document can’t be used with this email.',
  MAIL_PREVIEW_TOO_LARGE: 'This email is too large to show.',
  VERSION_CONFLICT: 'This changed while you were working. Reload and try again.',
  IDEMPOTENCY_CONFLICT: 'This request was already used for different details. Reload and try again.',
}

export function mailError(error) {
  if (!error) return null
  const code = error.code === 'REQUEST_FAILED' && error.status === 404 ? 'NOT_FOUND' : error.code
  const text = messages[code] || (/SCHEMA_UNAVAILABLE$/.test(code || '') ? messages.MAIL_SCHEMA_REQUIRED : null)
  if (!text) return error
  return new ApiError(text, {
    status: error.status,
    code: error.code,
    requestId: error.requestId,
    fields: error.fields,
    retryAfterMs: error.retryAfterMs,
  })
}
