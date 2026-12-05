import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields } from './fieldSchemas'

/** Company details form (setup). Add/remove fields here. */
export const companySetupFormSchema = z.object({
  industry: textField(100, 'Industry is required'),
  line1: textField(160, 'Address line 1 is required'),
  line2: textField(160).default(''),
  city: textField(100, 'City is required'),
  postalCode: textField(24, 'Postal code is required'),
  country: countryFieldSchema,
  stateCode: stateFieldSchema,
  region: textField(100).default(''),
}).superRefine(validateAddressFields)

export function companySetupDefaults(setup = {}) {
  const address = setup.address || {}
  return {
    industry: setup.industry || '',
    line1: address.line1 || '',
    line2: address.line2 || '',
    city: address.city || '',
    postalCode: address.postalCode || '',
    country: address.country || DEFAULT_COUNTRY,
    stateCode: address.stateCode || '',
    region: address.region || '',
  }
}

export function companySetupPayload(values) {
  return {
    industry: values.industry.trim(),
    address: {
      line1: values.line1.trim(),
      line2: values.line2.trim(),
      city: values.city.trim(),
      postalCode: values.postalCode.trim(),
      country: values.country.trim().toUpperCase(),
      stateCode: values.stateCode.trim(),
    },
  }
}