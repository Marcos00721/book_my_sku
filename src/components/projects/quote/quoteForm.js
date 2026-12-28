// Plain helpers for the customer quote form (no React here).

// Charge choices shown to the user for tax and freight. Only tax can be exempt.
export const chargeChoices = [
  { value: 'unknown', label: 'Not decided yet' },
  { value: 'supplied_amount', label: 'Add an amount' },
  { value: 'exempt', label: 'Tax exempt', taxOnly: true },
  { value: 'explicitly_excluded', label: 'Not included in this quote' },
]

export const EXEMPT_NOTE = 'Tax exempt'

// Turn a saved preparation into simple form values (all strings/booleans).
// `paymentTerms` is the structured { label, days } the terms text came from (the client's terms), or null.
export function formFromPreparation(preparation = {}) {
  return {
    billingAddressId: preparation.billingAddress?.id || '',
    shippingAddressId: preparation.shippingAddress?.id || '',
    contactId: preparation.contact?.id || '',
    taxKind: preparation.tax?.kind || 'unknown',
    taxAmount: preparation.tax?.amount || '',
    taxNote: preparation.tax?.explanation || '',
    freightKind: preparation.freight?.kind || 'unknown',
    freightAmount: preparation.freight?.amount || '',
    freightNote: preparation.freight?.explanation || '',
    validUntil: dateInputValue(preparation.validity?.validUntil),
    customerTerms: preparation.customerTerms || '',
    paymentTerms: preparation.commercialSnapshot?.paymentTerms || null,
    savedTerms: Boolean(preparation.customerTerms),
    productionChargesComplete: preparation.productionChargesComplete === true,
    // Only for a revised version of an approved quote.
    changeReason: preparation.changeReason || '',
  }
}

/**
 * A new quote starts with the client's payment terms and tax exemption.
 * The terms keep their number of days, so the invoice due date can be worked out later.
 */
export function withClientDefaults(form, client) {
  const next = { ...form }
  if (client?.paymentTerms?.label) {
    next.customerTerms = client.paymentTerms.label
    next.paymentTerms = { label: client.paymentTerms.label, days: client.paymentTerms.days }
  }
  if (client?.taxExempt) {
    next.taxKind = 'exempt'
    next.taxNote = EXEMPT_NOTE
  }
  return next
}

// The current versions of your company details. The quote is saved with them, so it can't be
// finalized if the details change in between. GET /quote sends them, also before the first save.
// Null when company setup isn't complete; never guess them.
export function issuerVersions(quoteData) {
  const issuer = quoteData?.issuerPreparation
  if (issuer?.availability !== 'available') return null
  return {
    expectedIssuerApplicationRevision: issuer.expectedIssuerApplicationRevision,
    expectedCompanySetupRevision: issuer.expectedCompanySetupRevision,
  }
}

// The company details changed after the quote was saved with the older versions.
export const companyDetailsChanged = error => error?.code === 'QUOTE_ISSUER_CHANGED'

/**
 * Build the full `preparation` object the API expects.
 * `context` carries the server versions the user never types:
 * project, setRevision, draft (current combined draft), client, issuer (see issuerVersions), addresses, contacts.
 */
export function buildPreparation(form, context) {
  const { addresses, contacts } = context
  const preparation = preparationPins(context)

  const billing = addresses.find(address => address.id === form.billingAddressId)
  if (billing) preparation.billingAddress = { id: billing.id, revision: billing.revision }
  const shipping = addresses.find(address => address.id === form.shippingAddressId)
  if (shipping) preparation.shippingAddress = { id: shipping.id, revision: shipping.revision }
  const contact = contacts.find(item => item._id === form.contactId)
  if (contact) preparation.contact = { id: contact._id, revision: contact.__v }

  preparation.tax = buildCharge(form.taxKind, form.taxAmount, form.taxNote)
  preparation.freight = buildCharge(form.freightKind === 'exempt' ? 'unknown' : form.freightKind, form.freightAmount, form.freightNote)
  Object.assign(preparation, buildTerms(form))
  if (form.validUntil) preparation.validity = validityFromDate(form.validUntil)
  preparation.productionChargesComplete = form.productionChargesComplete
  if (form.changeReason?.trim()) preparation.changeReason = form.changeReason.trim()
  return preparation
}

/**
 * The terms text, plus its number of days while the text is still the client's terms
 * (so the invoice can work out its due date). Clearing the text clears saved terms.
 */
export function buildTerms(form) {
  const text = form.customerTerms.trim()
  if (text && form.paymentTerms && text === form.paymentTerms.label.trim()) {
    return { customerTerms: text, paymentTerms: { label: form.paymentTerms.label.trim(), days: form.paymentTerms.days } }
  }
  // Typed terms have no days of their own; the server stores them without any.
  if (text) return { customerTerms: text }
  return form.savedTerms || form.paymentTerms ? { customerTerms: '' } : {}
}

function buildCharge(kind, amount, note) {
  if (kind === 'supplied_amount') {
    const charge = { kind, amount: normalizeAmount(amount) }
    if (note.trim()) charge.explanation = note.trim()
    return charge
  }
  if (kind === 'exempt') return { kind, explanation: note.trim() || EXEMPT_NOTE }
  if (kind === 'explicitly_excluded') return { kind, explanation: note.trim() }
  return { kind: 'unknown' }
}

// The server versions a quote is saved with: the project, its products, the saved total,
// the client and your company details. The user never types these.
export function preparationPins({ project, setRevision, draft, client, issuer }) {
  const pins = {
    expectedProjectRevision: project.revision,
    expectedSetRevision: setRevision,
    clientId: project.clientId,
  }
  if (draft?.latestRevisionId) {
    pins.combinedDraftRevisionId = draft.latestRevisionId
    pins.expectedDraftRevision = draft.draftRevision
  }
  if (client) pins.expectedClientVersion = client.__v
  if (issuer) {
    pins.expectedIssuerApplicationRevision = issuer.expectedIssuerApplicationRevision
    pins.expectedCompanySetupRevision = issuer.expectedCompanySetupRevision
  }
  return pins
}

// "44" -> "44.00", "44.5" -> "44.50". The API needs exactly two decimals.
export function normalizeAmount(value) {
  const text = String(value).trim()
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return text
  const [whole, cents = ''] = text.split('.')
  return `${Number(whole)}.${cents.padEnd(2, '0')}`
}

// Checks before saving, keyed by form field so each message shows next to its field.
// `forIssue` adds the fields a quote needs before it can be previewed and finalized.
export function checkFormFields(form, { forIssue = false, revising = false } = {}) {
  const problems = {}
  for (const [prefix, label] of [['tax', 'Tax'], ['freight', 'Freight']]) {
    const kind = form[`${prefix}Kind`]
    const amount = String(form[`${prefix}Amount`]).trim()
    const note = form[`${prefix}Note`].trim()
    if (kind === 'supplied_amount' && !/^\d+(\.\d{1,2})?$/.test(amount)) {
      problems[`${prefix}Amount`] = `Enter an amount like 25 or 25.50.`
    } else if (kind === 'supplied_amount' && Number(amount) === 0 && !note) {
      problems[`${prefix}Note`] = 'Add a short note when the amount is 0.'
    }
    if (kind === 'explicitly_excluded' && !note) {
      problems[`${prefix}Note`] = `Add a short note for your client, e.g. "${label} billed separately".`
    }
    if (/[<>]/.test(form[`${prefix}Note`])) problems[`${prefix}Note`] = 'Please don’t use < or >.'
  }
  if (/[<>]/.test(form.customerTerms)) problems.customerTerms = 'Please don’t use < or >.'
  if (/[<>]/.test(form.changeReason || '')) problems.changeReason = 'Please don’t use < or >.'
  else if (revising && forIssue && !form.changeReason?.trim()) problems.changeReason = 'Say briefly what changed, e.g. “Client asked for 50 more shirts”.'
  if (forIssue) {
    if (!form.billingAddressId) problems.billingAddressId = 'Choose a billing address.'
    if (!form.validUntil) problems.validUntil = 'Choose until when the quote is valid.'
    if (!form.productionChargesComplete) problems.productionChargesComplete = 'Please confirm before you preview the quote.'
  }
  return problems
}

// The same checks as a list of sentences.
export function checkForm(form) {
  return Object.values(checkFormFields(form))
}

// The quote is valid until the end of the chosen day, in the user's own time zone.
export function validityFromDate(date) {
  return {
    validUntil: new Date(`${date}T23:59:00`).toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }
}

function dateInputValue(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function validityLabel(validity) {
  if (!validity?.validUntil) return 'Not set'
  return new Date(validity.validUntil).toLocaleString(undefined, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: validity.timezone || undefined,
  })
}

// Friendly text for the blockers GET /quote and issue-review return.
const fieldNames = {
  combinedDraftRevisionId: 'the latest total (go to Products and click “See the quote”)',
  expectedDraftRevision: 'the latest total (go to Products and click “See the quote”)',
  expectedProjectRevision: 'the project details',
  expectedSetRevision: 'the project products',
  clientId: 'the client',
  expectedClientVersion: 'the client',
  billingAddress: 'a billing address',
  expectedIssuerApplicationRevision: 'your company setup',
  expectedCompanySetupRevision: 'your company setup',
  customerTerms: 'customer terms',
  validity: 'a valid-until date',
  tax: 'a tax choice',
  freight: 'a freight (delivery) choice',
  productionChargesComplete: 'confirmation that all production charges are included',
  contact: 'a contact person with an email address',
  issuer: 'your company setup',
  goods: 'a price for every product (go to Products)',
  decoration: 'the logo choices (go to Products)',
  treatments: 'how logos are charged (go to Products)',
  draft: 'the latest total (go to Products and click “See the quote”)',
}

export function quoteBlockerMessages(blockers = []) {
  const messages = blockers.map(blocker => `Add ${fieldNames[blocker.field] || blocker.field || blocker.code}.`)
  return [...new Set(messages)]
}

const statusLabels = { unissued: 'Not issued', active: 'Active', expired: 'Expired', withdrawn: 'Withdrawn', superseded: 'Replaced' }
const statusTones = { unissued: 'default', active: 'success', expired: 'warning', withdrawn: 'danger', superseded: 'default' }
export function statusLabel(status) { return statusLabels[status] || status }
export function statusTone(status) { return statusTones[status] || 'default' }
