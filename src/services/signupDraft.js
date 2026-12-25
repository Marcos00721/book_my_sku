// Keeps a sign-up alive across a page refresh, in this browser tab only.
// The password and the terms tick are never stored.
const DRAFT_KEY = 'bookmysku:signup-draft'
const SENT_KEY = 'bookmysku:signup-sent'
const SENT_MAX_AGE_MS = 24 * 60 * 60 * 1000
const DRAFT_FIELDS = ['firstName', 'lastName', 'email', 'contactNumber', 'companyName', 'companyWebsite']

function read(key) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key))
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

function write(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage may be unavailable; sign-up still works without it. */
  }
}

/** The fields typed so far, as plain text. */
export function readSignupDraft() {
  const saved = read(DRAFT_KEY) || {}
  return Object.fromEntries(
    DRAFT_FIELDS.map((field) => [field, typeof saved[field] === 'string' ? saved[field] : '']),
  )
}

export function saveSignupDraft(values) {
  write(DRAFT_KEY, Object.fromEntries(
    DRAFT_FIELDS.map((field) => [field, typeof values?.[field] === 'string' ? values[field] : '']),
  ))
}

/** The address a confirmation email went to, and when. */
export function readSignupSent() {
  const saved = read(SENT_KEY)
  if (typeof saved?.email !== 'string' || !saved.email || !Number.isFinite(saved.sentAt)) return null
  const age = Date.now() - saved.sentAt
  return age >= 0 && age < SENT_MAX_AGE_MS ? { email: saved.email, sentAt: saved.sentAt } : null
}

export function saveSignupSent(email) {
  write(SENT_KEY, { email, sentAt: Date.now() })
}

export function clearSignupSent() {
  try {
    sessionStorage.removeItem(SENT_KEY)
  } catch {
    /* Nothing to clear. */
  }
}

export function clearSignup() {
  clearSignupSent()
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    /* Nothing to clear. */
  }
}
