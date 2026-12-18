import { z } from 'zod'
import { hasRichTextContent, toEditorHtml } from '../utils/richText'
import { notesHtmlSchema } from './richTextSchemas'
import { textField, validateAddressFields, websiteField } from './fieldSchemas'
import { contactPhoneSchema, optionalEmailSchema } from './contactFormSchema'

export const clientFormSchema = z.object({
  name: textField(160, 'Enter the client’s name.'),
  accountLabel: textField(120).default(''),
  // "acme.com" is accepted and saved as "https://acme.com".
  website: websiteField(300, true),
  industryId: z.string().default(''),
  notesHtml: notesHtmlSchema,
})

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
export const clientCreateSchema = clientFormSchema.extend({
  addContact: z.boolean().default(false),
  contact: z.object({ name: looseText, jobTitle: looseText, email: looseText, phone: looseText }),
  addAddress: z.boolean().default(false),
  address: z.object({
    companyName: looseText, line1: looseText, line2: looseText, city: looseText, postalCode: looseText,
    country: looseText, stateCode: looseText, alsoShipping: z.boolean().default(true),
  }),
}).superRefine((values, context) => {
  const forward = (prefix, result) => {
    for (const issue of result.error?.issues || []) {
      context.addIssue({ code: 'custom', path: [prefix, ...issue.path], message: issue.message })
    }
  }
  if (values.addContact) forward('contact', firstContactSchema.safeParse(values.contact))
  if (values.addAddress) forward('address', firstAddressSchema.safeParse(values.address))
})

const emptyContact = { name: '', jobTitle: '', email: '', phone: '' }

/** Map a Client record into RHF default values. */
export function clientToFormValues(client) {
  return {
    name: client?.name || '',
    accountLabel: client?.accountLabel || '',
    website: client?.website || '',
    industryId: client?.industryId || '',
    notesHtml: toEditorHtml(client?.notesHtml || ''),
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

  if (!client) {
    return Object.fromEntries(
      Object.entries(next).filter(([key, value]) => value != null && (key !== 'notesHtml' || value !== '')),
    )
  }

  const keys = dirtyFields
    ? Object.keys(dirtyFields).filter((key) => key in next)
    : Object.keys(next)

  const payload = {}
  for (const key of keys) {
    const previous = key === 'notesHtml' ? toEditorHtml(client.notesHtml || '') : client[key] ?? null
    if (next[key] !== previous) payload[key] = next[key]
  }
  return payload
}

/** The first contact and billing address from the Add client form, ready to send. */
export function buildCreateExtras(values) {
  const contact = values.addContact ? {
    name: values.contact.name,
    jobTitle: values.contact.jobTitle || null,
    email: values.contact.email || null,
    phone: values.contact.phone || null,
  } : null
  const address = values.addAddress ? {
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
  } : null
  return { contact, address }
}
