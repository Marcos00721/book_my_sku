import { z } from 'zod'
import { hasRichTextContent } from '../utils/richText'
import { isValidInternationalPhone } from '../utils/phone'

const plainText = (limit) => z.string()
  .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), 'Use plain text.')
  .pipe(z.string().trim().min(1, 'This field is required.').max(limit, `Use no more than ${limit} characters.`))

export const leadFormSchema = z.object({
  companyName: plainText(160),
  contactName: plainText(160),
  email: plainText(254).pipe(z.email('Enter a valid email address.')),
  phone: z.string().trim().max(40, 'Use no more than 40 characters.')
    .refine(value => !value || isValidInternationalPhone(value), 'Enter a valid phone number with 7 to 15 digits, including the country code if needed.').default(''),
  requestedInHandsDate: z.union([z.literal(''), z.iso.date('Enter a valid date.')]).default(''),
  requirement: z.string()
    .refine((value) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value.replace(/\r\n|\n/g, '')), 'Use valid paragraph text.')
    .transform((value) => value.replace(/\r\n/g, '\n').trim())
    .pipe(z.string().min(1, 'Describe the requirement.').max(2000, 'Use no more than 2000 characters, including formatting.'))
    .refine(hasRichTextContent, 'Describe the requirement.'),
})

export const leadEditSchema = leadFormSchema.extend({
  transition: z.string(),
  reason: z.string().trim().max(500, 'Use no more than 500 characters.')
    .refine(value => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), 'Use plain text.'),
}).refine(value => !['return', 'close'].includes(value.transition) || Boolean(value.reason), {
  path: ['reason'], message: 'Enter a reason for this change.',
})

export const leadConversionSchema = z.object({ name: leadFormSchema.shape.companyName })
