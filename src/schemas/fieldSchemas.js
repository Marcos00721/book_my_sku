import { z } from 'zod'
import { isValidPhoneNumber } from '../utils/phone'

export const isPlainText = value => value.isWellFormed() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)

export function textField(max, requiredMessage) {
  return z.string().refine(isPlainText, 'Remove invalid characters from this field.')
    .transform(value => value.trim().normalize('NFC'))
    .pipe(requiredMessage
      ? z.string().min(1, requiredMessage).max(max, `Use no more than ${max} characters.`)
      : z.string().max(max, `Use no more than ${max} characters.`))
}

export const emailFieldSchema = z.string().trim()
  .min(1, 'Enter your email address.')
  .max(254, 'Use no more than 254 characters.')
  .email('Enter a valid email address.')

export const optionalEmailSchema = z.string().trim()
  .max(254, 'Use no more than 254 characters.')
  .refine(value => !value || emailFieldSchema.safeParse(value).success, 'Enter a valid email address.')
  .default('')

export const phoneFieldSchema = z.string().trim()
  .refine(value => isValidPhoneNumber(value), 'Enter a valid 10-digit phone number.')

export const optionalPhoneSchema = z.string().trim()
  .refine(value => !value || isValidPhoneNumber(value), 'Enter a valid 10-digit phone number.')
  .default('')

export function isHttpWebsite(value) {
  if (!/^https?:\/\/[^/\\]/i.test(value) || /[\s\\\p{Cc}\p{Cf}]/u.test(value)) return false
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/, '')
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      host.length <= 253 && host.includes('.') && host.split('.').every(label =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  } catch { return false }
}

export function websiteField(max = 300, allowBareDomain = false) {
  return z.string().trim()
    .transform(value => value && allowBareDomain && !value.includes('://') ? `https://${value}` : value)
    .pipe(z.string().max(max, `Use no more than ${max} characters.`))
    .refine(value => !value || isHttpWebsite(value), 'Enter a valid HTTP or HTTPS website.')
    .default('')
}

// Pre-selected country on new addresses: "United States" in the backend reference list.
export const DEFAULT_COUNTRY = 'US'
export const countryFieldSchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Choose a country.')
export const stateFieldSchema = z.string().trim().regex(/^(?:[A-Z]{2}-[A-Z0-9-]{1,8})?$/, 'Choose a valid state.').default('')

// Countries with established formats; other countries retain their own postal conventions.
export function validateAddressFields(values, context) {
  const formats = {
    US: /^\d{5}(?:-\d{4})?$/,
    CA: /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTVWXYZ] ?\d[ABCEGHJ-NPRSTVWXYZ]\d$/i,
    IN: /^[1-9]\d{5}$/,
  }
  if (values.postalCode && formats[values.country] && !formats[values.country].test(values.postalCode)) {
    context.addIssue({ code: 'custom', path: ['postalCode'], message: 'Enter a valid postal code for the selected country.' })
  }
  if (values.stateCode && values.stateCode !== '__none__' && !values.stateCode.startsWith(`${values.country}-`)) {
    context.addIssue({ code: 'custom', path: ['stateCode'], message: 'Choose a state belonging to the selected country.' })
  }
}
