import { z } from 'zod'
import { formatNumber, isValidInternationalPhone, isValidPhoneNumber } from '../utils/phone'
import { optionalEmailSchema, textField } from './fieldSchemas'

export { optionalEmailSchema }

// US numbers as 10 digits; numbers from other countries start with + and the country code.
export const contactPhoneSchema = z.string().trim()
  .max(40, 'Use no more than 40 characters.')
  .refine(
    value => !value || isValidPhoneNumber(value) || (value.startsWith('+') && isValidInternationalPhone(value)),
    'Enter a 10-digit US number, or start with + and the country code.',
  )
  .default('')

export const contactFieldsSchema = z.object({
  name: textField(160, 'Enter the contact’s name.'),
  email: optionalEmailSchema,
  phone: contactPhoneSchema,
  jobTitle: textField(120).default(''),
  // Only shown on the client page, where the contact can become the primary or billing contact.
  primary: z.boolean().default(false),
  billing: z.boolean().default(false),
})

export const contactFormSchema = contactFieldsSchema.superRefine((values, context) => {
  if (!values.email && !values.phone) {
    context.addIssue({ code: 'custom', path: ['email'], message: 'Add an email or a phone number, so your team can reach this person.' })
  }
  if (values.billing && !values.email) {
    context.addIssue({ code: 'custom', path: ['email'], message: 'The billing contact needs an email. Quotes and invoices are sent by email.' })
  }
})

export function contactToFormValues(contact, roles = {}) {
  return {
    name: contact?.name || '',
    email: contact?.email || '',
    phone: formatNumber(contact?.phone || ''),
    jobTitle: contact?.jobTitle || '',
    primary: Boolean(roles.primary),
    billing: Boolean(roles.billing),
  }
}

export function buildContactPayload(values) {
  return {
    name: values.name.trim(),
    email: values.email.trim() || null,
    phone: values.phone.trim() || null,
    jobTitle: values.jobTitle.trim() || null,
  }
}
