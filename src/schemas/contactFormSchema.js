import { z } from 'zod'
import { formatNumber } from '../utils/phone'
import { optionalEmailSchema, optionalPhoneSchema, textField } from './fieldSchemas'

export const contactFormSchema = z.object({
  name: textField(160, 'Name is required'),
  email: optionalEmailSchema,
  phone: optionalPhoneSchema,
  jobTitle: textField(120).default(''),
})

export function contactToFormValues(contact) {
  return {
    name: contact?.name || '',
    email: contact?.email || '',
    phone: formatNumber(contact?.phone || ''),
    jobTitle: contact?.jobTitle || '',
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
