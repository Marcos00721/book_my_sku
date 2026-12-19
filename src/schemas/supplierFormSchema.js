import { z } from 'zod'
import { formatNumber } from '../utils/phone'
import { hasRichTextContent, toEditorHtml } from '../utils/richText'
import { notesHtmlSchema } from './richTextSchemas'
import { contactPhoneSchema } from './contactFormSchema'
import { optionalEmailSchema, textField, websiteField } from './fieldSchemas'

const CAPABILITIES = ['supplier', 'decorator', 'fulfillment']

export const supplierCapabilityOptions = [
  { value: 'supplier', label: 'Supplies products' },
  { value: 'decorator', label: 'Decorates products' },
  { value: 'fulfillment', label: 'Fulfillment' },
]

export const supplierFormSchema = z.object({
  notesHtml: notesHtmlSchema,
  name: textField(160, 'Business name is required'),
  capabilities: z
    .array(z.enum(CAPABILITIES))
    .min(1, 'Select at least one capability')
    .max(3, 'Choose up to three capabilities.'),
  // "acme.com" is fine: https:// is added on save.
  website: websiteField(300, true),
  email: optionalEmailSchema,
  // US numbers as 10 digits; other countries start with + and the country code.
  phone: contactPhoneSchema,
  accountNumber: textField(120).default(''),
})

/** Map a Supplier record into RHF default values. */
export function supplierToFormValues(supplier, { name = '' } = {}) {
  const capabilities = Array.isArray(supplier?.capabilities)
    ? supplier.capabilities.filter((item) => CAPABILITIES.includes(item))
    : []
  return {
    name: supplier?.name || name,
    capabilities: capabilities.length ? capabilities : ['supplier'],
    website: supplier?.website || '',
    email: supplier?.email || '',
    phone: formatNumber(supplier?.phone || ''),
    accountNumber: supplier?.accountNumber || '',
    notesHtml: toEditorHtml(supplier?.notesHtml || ''),
  }
}

/**
 * Build create/patch body. For edit, only dirty (and actually changed) fields.
 * Patch always needs expectedRevision.
 */
export function buildSupplierPayload(values, { supplier, dirtyFields } = {}) {
  const next = {
    name: values.name.trim(),
    capabilities: [...values.capabilities].sort(),
    website: values.website.trim() || null,
    email: values.email.trim() || null,
    phone: values.phone.trim() || null,
    accountNumber: values.accountNumber.trim() || null,
    notesHtml: hasRichTextContent(values.notesHtml) ? values.notesHtml : '',
  }

  if (!supplier) {
    return Object.fromEntries(
      Object.entries(next).filter(([key, value]) => {
        if (key === 'notesHtml' && value === '') return false
        if (Array.isArray(value)) return value.length > 0
        return value != null
      }),
    )
  }

  const keys = dirtyFields
    ? Object.keys(dirtyFields).filter((key) => key in next)
    : Object.keys(next)

  const payload = {}
  for (const key of keys) {
    const previous = key === 'notesHtml' ? toEditorHtml(supplier.notesHtml || '') : supplier[key] ?? null
    const current = next[key]
    if (Array.isArray(current)) {
      const prevList = Array.isArray(previous) ? [...previous].sort() : []
      if (JSON.stringify(current) !== JSON.stringify(prevList)) {
        payload[key] = current
      }
      continue
    }
    if (current !== previous) payload[key] = current
  }
  return payload
}
