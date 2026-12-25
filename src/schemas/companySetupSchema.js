import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields } from './fieldSchemas'

const companySetupFields = z.object({
  industry: textField(100, 'Industry is required'),
  line1: textField(160, 'Address line 1 is required'),
  line2: textField(160).default(''),
  city: textField(100, 'City is required'),
  postalCode: textField(24),
  country: countryFieldSchema,
  stateCode: stateFieldSchema,
  region: textField(100).default(''),
})

/** The server's rules for one country, from GET /reference/countries. */
export function countryRules(countries, code) {
  return (countries || []).find((item) => item.code === code) || null
}

/** Until the country's rule is known, a postal code is asked for as before. */
export function postalCodeRequired(rules) {
  return rules?.postalRequirement ? rules.postalRequirement === 'required' : true
}

export function stateRequired(rules) {
  return rules?.stateRequirement === 'required'
}

/**
 * Company details form (setup). Add/remove fields in companySetupFields.
 * `countries` is the server's country list: with it the form asks for a state
 * and a postal code exactly where the server does, before anything is sent.
 */
export function companySetupSchema(countries = []) {
  return companySetupFields.superRefine((values, context) => {
    validateAddressFields(values, context)
    const rules = countryRules(countries, values.country)
    if (postalCodeRequired(rules) && !values.postalCode)
      context.addIssue({ code: 'custom', path: ['postalCode'], message: 'Postal code is required' })
    if (stateRequired(rules) && !values.stateCode)
      context.addIssue({
        code: 'custom',
        path: ['stateCode'],
        message: `Choose a ${(rules.stateLabel || 'state').toLowerCase()}.`,
      })
  })
}

export const companySetupFormSchema = companySetupSchema()

// Server field names (409 SETUP_INCOMPLETE and 400 field errors) → form fields.
const SERVER_FIELDS = {
  industry: 'industry',
  'address.line1': 'line1',
  'address.line2': 'line2',
  'address.city': 'city',
  'address.postalCode': 'postalCode',
  'address.country': 'country',
  'address.stateCode': 'stateCode',
}

/** [[formField, message]] for the server's field problems the form can show. */
export function companySetupFieldErrors(error) {
  return (Array.isArray(error?.fields) ? error.fields : [])
    .filter((item) => SERVER_FIELDS[item?.field] && typeof item.message === 'string' && item.message.trim())
    .map((item) => [SERVER_FIELDS[item.field], item.message.trim()])
}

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