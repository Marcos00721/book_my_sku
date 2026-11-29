import { z } from 'zod'
import { emailFieldSchema, phoneFieldSchema, textField, websiteField } from './fieldSchemas'

const futureInstant = z.string().refine(value => Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.now(), 'Choose a future date and time.')
const amountSchema = z.union([z.string().regex(/^\d+$/, 'Enter a whole amount in cents.'), z.number()])
  .pipe(z.coerce.number().int().min(1).max(100_000_000, 'Use no more than 100,000,000 cents.'))

export const assistedEvidenceSchema = z.object({
  reason: textField(500, 'Enter a reason.'),
  requestReference: textField(160, 'Enter the request reference.'),
  verifiedChannel: z.enum(['verified_email', 'verified_call', 'signed_request']),
})

const termsSchema = z.discriminatedUnion('termsKind', [
  z.object({ termsKind: z.literal('complimentary') }),
  z.object({ termsKind: z.literal('deferred'), startsAt: futureInstant, unitAmountMinor: amountSchema }),
])

export const assistedCreateSchema = z.discriminatedUnion('scope', [
  assistedEvidenceSchema.extend({
    scope: z.literal('organization'), firstName: textField(80, 'Enter your first name.'),
    lastName: textField(80).default(''), email: emailFieldSchema,
    companyName: textField(160, 'Enter your company name.'), contactNumber: phoneFieldSchema,
    companyWebsite: websiteField(500, true), expiresAt: futureInstant,
  }),
  assistedEvidenceSchema.extend({
    scope: z.literal('seat'), email: emailFieldSchema,
    organizationId: z.string().trim().regex(/^[a-f\d]{24}$/i, 'Enter a valid workspace ID.'),
    role: z.enum(['admin', 'member', 'viewer']), expiresAt: futureInstant,
  }),
])

export function validateAssistedForm(form, { scope, edit = false } = {}) {
  const result = scope
    ? assistedCreateSchema.safeParse({ ...form, scope })
    : assistedEvidenceSchema.safeParse(form)
  if (!result.success) return result
  if (edit || scope === 'organization') {
    const terms = termsSchema.safeParse(form)
    if (!terms.success) return terms
  }
  return result
}
