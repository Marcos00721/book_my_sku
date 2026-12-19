import { z } from 'zod'
import { hasRichTextContent, toEditorHtml } from '../utils/richText'
import { isStandardTerms, standardTermsLabel } from '../components/clients/clientText'
import { notesHtmlSchema } from './richTextSchemas'
import { textField, validateAddressFields, websiteField } from './fieldSchemas'
import { contactPhoneSchema, optionalEmailSchema } from './contactFormSchema'

const MAX_TERM_DAYS = 365

// Payment terms are a choice ("Net 30") or, with "Other", custom wording plus the days until an invoice is due.
function checkPaymentTerms(values, context) {
  if (values.paymentTermsChoice !== 'custom') return
  if (!values.paymentTermsLabel) {
    context.addIssue({ code: 'custom', path: ['paymentTermsLabel'], message: 'Enter the terms as they should appear on quotes.' })
  }
  const days = values.paymentTermsDays
  if (!/^\d+$/.test(days) || Number(days) > MAX_TERM_DAYS) {
    context.addIssue({ code: 'custom', path: ['paymentTermsDays'], message: `Enter a whole number of days from 0 to ${MAX_TERM_DAYS}.` })
  }
}

const clientFields = z.object({
  name: textField(160, 'Enter the client’s name.'),
  accountLabel: textField(120).default(''),
  // "acme.com" is accepted and saved as "https://acme.com".
  website: websiteField(300, true),
  industryId: z.string().default(''),
  notesHtml: notesHtmlSchema,
  paymentTermsChoice: z.string().default(''),
  paymentTermsLabel: textField(120).default(''),
  paymentTermsDays: z.string().trim().default(''),
  taxExempt: z.boolean().default(false),
})

export const clientFormSchema = clientFields.superRefine(checkPaymentTerms)

const NO_STATE = '__none__'

const firstContactSchema = z.object({
  name: textField(160, 'Enter the contact’s name.'),
  jobTitle: textField(120).default(''),
  email: optionalEmailSchema,
  phone: contactPhoneSchema,
}).superRefine((values, context) => {
  if (!values.email && !values.phone) {
    context.addIssue({ code: 'custom', path: ['email'], message: 'Add an email or a phone number.' })
  }
})

const firstAddressSchema = z.object({
  companyName: textField(160, 'Enter the name to print on quotes and invoices.'),
  line1: textField(160, 'Enter the street address.'),
  line2: textField(160).default(''),
  city: textField(100, 'Enter the city.'),
  postalCode: textField(32, 'Enter the postal code.'),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Choose a country.'),
  stateCode: z.string().trim().min(1, 'Choose a state.'),
}).superRefine(validateAddressFields)

// Optional sections hold loose text; the strict rules above run only when the section is switched on,
// so half-typed text in a switched-off section never blocks saving.
const looseText = z.string().trim().default('')

/** Add client: the company, plus an optional first contact and billing address. */
export const clientCreateSchema = clientFields.extend({
  addContact: z.boolean().default(false),
  contact: z.object({ name: looseText, jobTitle: looseText, email: looseText, phone: looseText }),
  addAddress: z.boolean().default(false),
  address: z.object({
    companyName: looseText, line1: looseText, line2: looseText, city: looseText, postalCode: looseText,
    country: looseText, stateCode: looseText, alsoShipping: z.boolean().default(true),
  }),
}).superRefine((values, context) => {
  checkPaymentTerms(values, context)
  const forward = (prefix, result) => {
    for (const issue of result.error?.issues || []) {
      context.addIssue({ code: 'custom', path: [prefix, ...issue.path], message: issue.message })
    }
  }
  if (values.addContact) forward('contact', firstContactSchema.safeParse(values.contact))
  if (values.addAddress) forward('address', firstAddressSchema.safeParse(values.address))
})

const emptyContact = { name: '', jobTitle: '', email: '', phone: '' }

function termsToFormValues(terms) {
  if (!terms) return { paymentTermsChoice: '', paymentTermsLabel: '', paymentTermsDays: '' }
  if (isStandardTerms(terms)) return { paymentTermsChoice: String(terms.days), paymentTermsLabel: '', paymentTermsDays: '' }
  return { paymentTermsChoice: 'custom', paymentTermsLabel: terms.label, paymentTermsDays: String(terms.days) }
}

/** The payment terms the form describes, as the API stores them: `{ label, days }` or null. */
export function paymentTermsFromForm(values) {
  const choice = values.paymentTermsChoice
  if (!choice) return null
  if (choice === 'custom') return { label: values.paymentTermsLabel.trim(), days: Number(values.paymentTermsDays) }
  const days = Number(choice)
  return { label: standardTermsLabel(days), days }
}

const sameTerms = (a, b) => (a?.label ?? null) === (b?.label ?? null) && (a?.days ?? null) === (b?.days ?? null)

/** Map a Client record into RHF default values. */
export function clientToFormValues(client) {
  return {
    name: client?.name || '',
    accountLabel: client?.accountLabel || '',
    website: client?.website || '',
    industryId: client?.industryId || '',
    notesHtml: toEditorHtml(client?.notesHtml || ''),
    ...termsToFormValues(client?.paymentTerms),
    taxExempt: client?.taxExempt === true,
  }
}

export function clientCreateDefaults(name = '') {
  return {
    ...clientToFormValues({ name }),
    addContact: false,
    contact: emptyContact,
    addAddress: false,
    address: { companyName: '', line1: '', line2: '', city: '', postalCode: '', country: 'US', stateCode: '', alsoShipping: true },
  }
}

/**
 * Build create/patch body. For edit, only dirty (and actually changed) fields.
 * Patch always needs `expectedVersion`.
 */
export function buildClientPayload(values, { client, dirtyFields } = {}) {
  const next = {
    name: values.name.trim(),
    website: values.website.trim() || null,
    accountLabel: values.accountLabel.trim() || null,
    industryId: values.industryId || null,
    notesHtml: hasRichTextContent(values.notesHtml) ? values.notesHtml : '',
  }

  const paymentTerms = paymentTermsFromForm(values)
  const taxExempt = values.taxExempt === true

  if (!client) {
    return {
      ...Object.fromEntries(
        Object.entries(next).filter(([key, value]) => value != null && (key !== 'notesHtml' || value !== '')),
      ),
      // Sent only when set, so a plain new client stays a plain request.
      ...(paymentTerms ? { paymentTerms } : {}),
      ...(taxExempt ? { taxExempt } : {}),
    }
  }

  const keys = dirtyFields
    ? Object.keys(dirtyFields).filter((key) => key in next)
    : Object.keys(next)

  const payload = {}
  for (const key of keys) {
    const previous = key === 'notesHtml' ? toEditorHtml(client.notesHtml || '') : client[key] ?? null
    if (next[key] !== previous) payload[key] = next[key]
  }
  if (!sameTerms(paymentTerms, client.paymentTerms)) payload.paymentTerms = paymentTerms
  if (taxExempt !== (client.taxExempt === true)) payload.taxExempt = taxExempt
  return payload
}

/**
 * The first contact and billing address from the Add client form, sent with the client itself.
 * The server saves all of it or none of it, and makes them the client's defaults.
 */
export function buildCreateChildren(values, { contact: allowContact = true, address: allowAddress = true } = {}) {
  const children = {}
  if (values.addContact && allowContact) {
    children.contact = {
      name: values.contact.name,
      jobTitle: values.contact.jobTitle || null,
      email: values.contact.email || null,
      phone: values.contact.phone || null,
    }
  }
  if (values.addAddress && allowAddress) {
    children.billingAddress = {
      label: 'Main office',
      companyName: values.address.companyName,
      usage: values.address.alsoShipping ? 'both' : 'billing',
      address: {
        line1: values.address.line1,
        line2: values.address.line2 || null,
        city: values.address.city,
        postalCode: values.address.postalCode,
        country: values.address.country,
        stateCode: values.address.stateCode === NO_STATE ? null : values.address.stateCode,
      },
    }
  }
  return children
}
