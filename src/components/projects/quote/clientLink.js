// Plain words for the client approval link (staff side and the client's page).
// The server sends the same short message for all of these, so the code decides.
import { ApiError } from '../../../services/api'

const notOn = 'Client approval links aren’t switched on for this server yet.'

const messages = {
  QUOTE_CUSTOMER_PREVIEW_DISABLED: notOn,
  QUOTE_CUSTOMER_SCHEMA_REQUIRED: notOn,
  QUOTE_CUSTOMER_DEPENDENCIES_REQUIRED: notOn,
  QUOTE_PREVIEW_ORIGIN_REQUIRED: notOn,
  QUOTE_PREVIEW_STAFF_MEMBERSHIP_REQUIRED: 'Only members of this workspace can make client links.',
  QUOTE_AGREEMENT_CANCELLED: 'The approved order was cancelled, so this quote can’t be approved or changed here any more.',
  QUOTE_SOURCE_CHANGED: 'This quote changed. Reload the page and try again.',
  QUOTE_PREVIEW_CHANGED: 'This quote changed. Reload the page and try again.',
  QUOTE_PREVIEW_UNAVAILABLE: 'This link doesn’t work any more. It may have expired or been replaced. Ask for a new one.',
  QUOTE_CODE_DELIVERY_UNAVAILABLE: 'Approving online isn’t available right now. You can still ask for changes.',
  QUOTE_CODE_INVALID: 'That code didn’t work. Check it, or send a new code.',
  QUOTE_RECIPIENT_EMAIL_REQUIRED: 'This quote has no email address to send a code to.',
  IDEMPOTENCY_CONFLICT: 'This was already sent with different details. Reload the page and try again.',
}

export function quoteLinkError(error) {
  if (!error) return null
  const text = messages[error.code]
  if (!text) return error
  return new ApiError(text, { status: error.status, code: error.code, requestId: error.requestId })
}
