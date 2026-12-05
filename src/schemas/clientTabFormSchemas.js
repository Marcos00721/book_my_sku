import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields } from './fieldSchemas'

export const managementFormSchema = z.object({
  relationshipStatus: z.enum(['prospect', 'customer', 'dormant']),
  accountManagerId: z.string().default(''),
  reason: textField(250, 'Reason is required'),
})

export const archiveRestoreFormSchema = z.object({
  reason: textField(250, 'Reason is required'),
})

export const addressFormSchema = z.object({
  label: textField(80, 'Label is required'),
  companyName: textField(160, 'Company name is required'),
  usage: z.enum(['billing', 'shipping', 'both']),
  active: z.boolean().default(true),
  line1: textField(160, 'Address line 1 is required'),
  line2: textField(160).default(''),
  city: textField(100, 'City is required'),
  postalCode: textField(32, 'Postal code is required'),
  country: countryFieldSchema,
  // `__none__` is set by the address form when the country has no states.
  stateCode: z.union([z.literal('__none__'), stateFieldSchema.pipe(z.string().min(1, 'State is required'))]),
  region: textField(100).default(''),
}).superRefine(validateAddressFields)

export function addressToFormValues(address) {
  return {
    label: address?.label || '',
    companyName: address?.companyName || '',
    usage: address?.usage || 'billing',
    active: address?.active ?? true,
    line1: address?.address?.line1 || '',
    line2: address?.address?.line2 || '',
    city: address?.address?.city || '',
    postalCode: address?.address?.postalCode || '',
    country: address?.address?.country || (address?.id ? '' : DEFAULT_COUNTRY),
    stateCode: address?.address?.stateCode || '',
    region: address?.address?.region || '',
  }
}
