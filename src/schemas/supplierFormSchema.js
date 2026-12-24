import { z } from 'zod'
import { formatNumber } from '../utils/phone'
import { hasRichTextContent, toEditorHtml } from '../utils/richText'
import { isStandardTerms, standardTermsLabel } from '../components/clients/clientText'
import { notesHtmlSchema } from './richTextSchemas'
import { contactPhoneSchema } from './contactFormSchema'
import { isPlainText, optionalEmailSchema, textField, websiteField } from './fieldSchemas'

const CAPABILITIES = ['supplier', 'decorator', 'fulfillment']
const MAX_TERM_DAYS = 365

export const supplierCapabilityOptions = [
  { value: 'supplier', label: 'Supplies products' },
  { value: 'decorator', label: 'Decorates products' },
  { value: 'fulfillment', label: 'Fulfillment' },
]

// One line of plain text, as the server keeps it (no < or >, no line breaks).
function plainLine(max) {
  return textField(max).refine(value => !/[<>]/.test(value), 'Remove < and > from this field.').default('')
}

// A portal link must never carry a password or token. The server refuses these too.
const secretKeys = /^(password|passwd|secret|token|access_token|refresh_token|api_key|apikey|authorization)$/i
export function hasSecretInLink(value) {
  try {
    const url = new URL(value)
    return [...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()].some(key => secretKeys.test(key))
  } catch {
    return false
  }
}

// Payment terms are a choice ("Net 30") or, with "Other", their own wording plus the days.
function checkPaymentTerms(values, context) {
  if (values.paymentTermsChoice !== 'custom') return
  if (!values.paymentTermsLabel) {
    context.addIssue({ code: 'custom', path: ['paymentTermsLabel'], message: 'Enter the terms as the supplier states them.' })
  }
  const days = values.paymentTermsDays
  if (!/^\d+$/.test(days) || Number(days) > MAX_TERM_DAYS) {
    context.addIssue({ code: 'custom', path: ['paymentTermsDays'], message: `Enter a whole number of days from 0 to ${MAX_TERM_DAYS}.` })
  }
}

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
  tagIds: z.array(z.string()).default([]),
  // Buying preferences. They are hints for purchase orders, never a promise by the supplier.
  paymentTermsChoice: z.string().default(''),
  paymentTermsLabel: plainLine(120),
  paymentTermsDays: z.string().trim().default(''),
  orderTerms: plainLine(500),
  supportsProofHold: z.enum(['', 'yes', 'no']).default(''),
  fobPoint: plainLine(200),
  preferredCarrierService: plainLine(200),
  // The supplier's ordering website and the username for it. No password is ever kept.
  portalUrl: websiteField(300, true).refine(value => !value || !hasSecretInLink(value), 'Remove the password or token from this link.'),
  portalUsername: z.string().refine(value => isPlainText(value), 'Remove invalid characters from this field.')
    .transform(value => value.trim()).pipe(z.string().max(200, 'Use no more than 200 characters.')).default(''),
}).superRefine(checkPaymentTerms)

function termsToFormValues(terms) {
  if (!terms) return { paymentTermsChoice: '', paymentTermsLabel: '', paymentTermsDays: '' }
  if (isStandardTerms(terms)) return { paymentTermsChoice: String(terms.days), paymentTermsLabel: '', paymentTermsDays: '' }
  return { paymentTermsChoice: 'custom', paymentTermsLabel: terms.label, paymentTermsDays: String(terms.days) }
}

function paymentTermsFromForm(values) {
  const choice = values.paymentTermsChoice
  if (!choice) return null
  if (choice === 'custom') return { label: values.paymentTermsLabel.trim(), days: Number(values.paymentTermsDays) }
  const days = Number(choice)
  return { label: standardTermsLabel(days), days }
}

const proofHoldValue = { '': null, yes: true, no: false }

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
    tagIds: [...(supplier?.tagIds || [])].sort(),
    ...termsToFormValues(supplier?.paymentTerms),
    orderTerms: supplier?.orderTerms || '',
    supportsProofHold: supplier?.supportsProofHold === true ? 'yes' : supplier?.supportsProofHold === false ? 'no' : '',
    fobPoint: supplier?.fobPoint || '',
    preferredCarrierService: supplier?.preferredCarrierService || '',
    portalUrl: supplier?.portalUrl || '',
    portalUsername: supplier?.portalUsername || '',
  }
}

// Form fields that together make one saved field.
const savedField = { paymentTermsChoice: 'paymentTerms', paymentTermsLabel: 'paymentTerms', paymentTermsDays: 'paymentTerms' }

function sameValue(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    return JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort())
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') return a.label === b.label && a.days === b.days
  return (a ?? null) === (b ?? null)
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
    tagIds: [...(values.tagIds || [])].sort(),
    paymentTerms: paymentTermsFromForm(values),
    orderTerms: values.orderTerms.trim() || null,
    supportsProofHold: proofHoldValue[values.supportsProofHold] ?? null,
    fobPoint: values.fobPoint.trim() || null,
    preferredCarrierService: values.preferredCarrierService.trim() || null,
    portalUrl: values.portalUrl.trim() || null,
    portalUsername: values.portalUsername.trim() || null,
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
    ? [...new Set(Object.keys(dirtyFields).map(key => savedField[key] || key).filter((key) => key in next))]
    : Object.keys(next)

  const payload = {}
  for (const key of keys) {
    const previous = key === 'notesHtml' ? toEditorHtml(supplier.notesHtml || '') : supplier[key] ?? null
    if (!sameValue(next[key], previous)) payload[key] = next[key]
  }
  return payload
}
