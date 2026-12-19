import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields } from './fieldSchemas'

export const managementFormSchema = z.object({
  relationshipStatus: z.enum(['prospect', 'customer', 'dormant']),
  accountManagerId: z.string().default(''),
  // Optional for relationship and manager changes; archiving and restoring still need one.
  reason: textField(250).default(''),
})

export const archiveRestoreFormSchema = z.object({
  reason: textField(250, 'Add a short note for the history.'),
})

export const addressFormSchema = z.object({
  // Optional: an empty name is saved as "Main office", "Billing address" or "Shipping address".
  label: textField(80).default(''),
  companyName: textField(160, 'Enter the company name for the address.'),
  usage: z.enum(['billing', 'shipping', 'both']),
  active: z.boolean().default(true),
  line1: textField(160, 'Enter the street address.'),
  line2: textField(160).default(''),
  city: textField(100, 'Enter the city.'),
  postalCode: textField(32, 'Enter the postal code.'),
  country: countryFieldSchema,
  // `__none__` is set by the address form when the country has no states.
  stateCode: z.union([z.literal('__none__'), stateFieldSchema.pipe(z.string().min(1, 'Choose a state.'))]),
  region: textField(100).default(''),
  // Not saved on the address: after saving, it becomes the client's default for these.
  defaultBilling: z.boolean().default(false),
  defaultShipping: z.boolean().default(false),
}).superRefine(validateAddressFields)

/**
 * `companyName` fills the company for a new address (usually the client's name).
 * `defaults` says which defaults this address already holds, or should hold when new.
 */
export function addressToFormValues(address, { companyName = '', defaults = {} } = {}) {
  return {
    label: address?.label || '',
    companyName: address?.companyName || (address?.id ? '' : companyName),
    usage: address?.usage || 'billing',
    active: address?.active ?? true,
    line1: address?.address?.line1 || '',
    line2: address?.address?.line2 || '',
    city: address?.address?.city || '',
    postalCode: address?.address?.postalCode || '',
    country: address?.address?.country || (address?.id ? '' : DEFAULT_COUNTRY),
    stateCode: address?.address?.stateCode || '',
    region: address?.address?.region || '',
    defaultBilling: Boolean(defaults.billing),
    defaultShipping: Boolean(defaults.shipping),
  }
}

export const carriers = ['UPS', 'FedEx', 'DHL', 'USPS']

// The server refuses < and > in shipping account text.
const plainShippingText = max => textField(max).refine(value => !/[<>]/.test(value), 'Remove < and > from this field.')

/** A client's own carrier account, used to bill shipping to them. */
export function shippingAccountFormSchema({ isNew }) {
  return z.object({
    carrier: z.string().default('UPS'),
    otherCarrier: plainShippingText(80).default(''),
    nickname: plainShippingText(80).default(''),
    accountNumber: plainShippingText(64).default(''),
    billingPostalCode: plainShippingText(20).default(''),
    billingCountry: z.string().trim().toUpperCase().regex(/^(?:[A-Z]{2})?$/, 'Choose a country.').default(''),
    makeDefault: z.boolean().default(false),
  }).superRefine((values, context) => {
    if (values.carrier === 'other' && !values.otherCarrier) {
      context.addIssue({ code: 'custom', path: ['otherCarrier'], message: 'Enter the carrier’s name.' })
    }
    if (isNew && !values.accountNumber) {
      context.addIssue({ code: 'custom', path: ['accountNumber'], message: 'Enter the account number.' })
    }
  })
}

export function shippingAccountToFormValues(account, { makeDefault = false } = {}) {
  const known = carriers.includes(account?.carrier)
  return {
    carrier: !account?.carrier ? 'UPS' : known ? account.carrier : 'other',
    otherCarrier: account?.carrier && !known ? account.carrier : '',
    nickname: account?.nickname || '',
    accountNumber: '',
    billingPostalCode: account?.billingPostalCode || '',
    billingCountry: account?.billingCountry || '',
    makeDefault,
  }
}
