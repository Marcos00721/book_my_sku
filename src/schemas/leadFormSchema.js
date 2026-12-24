import { z } from 'zod'
import { hasRichTextContent } from '../utils/richText'
import { isValidInternationalPhone } from '../utils/phone'
import { cleanPlainText } from '../utils/plainText'
import { notesHtmlSchema } from './richTextSchemas'

// The server keeps at most this many characters of requirement HTML, formatting included.
export const LEAD_REQUIREMENT_LIMIT = 2000

// Measured the way the server measures it: line endings normalized, trimmed, NFC.
export function requirementSize(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().normalize('NFC').length
}

// One line of plain text. Pasted tabs and hidden characters are removed, not reported.
export const plainTextField = (limit, missing = 'This field is required.') => z.string()
  .transform(cleanPlainText)
  .pipe(z.string().trim().min(1, missing).max(limit, `Use no more than ${limit} characters.`))

// Rich text keeps its line breaks; every other hidden character is removed.
const cleanRichText = value => value.replace(/\r\n/g, '\n').replace(/\t/g, ' ')
  .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, character => (character === '\n' ? character : ''))

export const leadFormSchema = z.object({
  companyName: plainTextField(160, 'Enter the company name.'),
  contactName: plainTextField(160, 'Enter the contact’s name.'),
  email: plainTextField(254, 'Enter an email address.')
    .pipe(z.email('Enter a valid email address, like name@company.com.')),
  phone: z.string().transform(cleanPlainText).pipe(z.string().trim()
    .max(40, 'Use no more than 40 characters.')
    .refine(value => !value || isValidInternationalPhone(value),
      'Enter a valid phone number with 7 to 15 digits. Add the country code if it is outside the US.'))
    .default(''),
  requestedInHandsDate: z.union([z.literal(''), z.iso.date('Enter a valid date.')]).default(''),
  requirement: z.string()
    .transform(value => cleanRichText(value).trim())
    .pipe(z.string().min(1, 'Describe what the customer needs.'))
    .refine(hasRichTextContent, 'Describe what the customer needs.')
    .refine(value => requirementSize(value) <= LEAD_REQUIREMENT_LIMIT,
      `This is too long to save. Shorten it to ${LEAD_REQUIREMENT_LIMIT.toLocaleString()} characters or fewer (formatting counts too).`),
})

// The server stores at most 16 KB of notes HTML, formatting included.
export const LEAD_NOTES_BYTES = 16384

// Team notes: only staff see them, never the public form.
export const leadNotesField = notesHtmlSchema
  .refine(value => new TextEncoder().encode(value).length <= LEAD_NOTES_BYTES,
    'These notes are too long to save. Shorten them a little.')

// Staff save what they know now and fill in the rest later: every detail may be empty,
// but what is filled in must be valid. An empty field is never sent as an empty value.
const optionalText = limit => z.string().transform(cleanPlainText)
  .pipe(z.string().trim().max(limit, `Use no more than ${limit} characters.`))

export const leadStaffSchema = z.object({
  companyName: optionalText(160),
  contactName: optionalText(160),
  email: optionalText(254).refine(value => !value || z.email().safeParse(value).success,
    'Enter a valid email address, like name@company.com.'),
  phone: leadFormSchema.shape.phone,
  requestedInHandsDate: leadFormSchema.shape.requestedInHandsDate,
  // An empty editor still holds markup like <p></p>; that counts as no requirement.
  requirement: z.string()
    .transform(value => cleanRichText(value).trim())
    .transform(value => (hasRichTextContent(value) ? value : ''))
    .refine(value => requirementSize(value) <= LEAD_REQUIREMENT_LIMIT,
      `This is too long to save. Shorten it to ${LEAD_REQUIREMENT_LIMIT.toLocaleString()} characters or fewer (formatting counts too).`),
  notesHtml: leadNotesField,
})

// A reason for closing or reopening a lead. Required only for those changes.
export const leadReasonField = z.string().transform(cleanPlainText)
  .pipe(z.string().trim().max(500, 'Use no more than 500 characters.'))

export const leadEditSchema = leadStaffSchema.extend({
  transition: z.string(),
  reason: leadReasonField,
}).refine(value => value.transition !== 'close' || Boolean(value.reason), {
  path: ['reason'], message: 'Enter a reason for this change.',
})

export const leadReopenSchema = z.object({
  reason: leadReasonField.pipe(z.string().min(1, 'Enter a reason for reopening.')),
})

export const leadConversionSchema = z.object({ name: plainTextField(160, 'Enter a project name.') })
