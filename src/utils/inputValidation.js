import { emailFieldSchema, isPlainText } from '../schemas/fieldSchemas'
import { isValidPhoneNumber } from './phone'

/** Native forms need the same checks as forms backed by a schema. */
export function inputValidationMessage(input) {
  const { value, type, required, maxLength, minLength } = input
  if (type === 'password') return '' // Passwords are never trimmed or normalized.
  if (required && !value.trim()) return 'This field is required.'
  if (!value) return ''
  if (maxLength >= 0 && value.length > maxLength) return `Use no more than ${maxLength} characters.`
  if (minLength > 0 && value.length < minLength) return `Use at least ${minLength} characters.`
  if (type === 'email' && !emailFieldSchema.safeParse(value).success) return 'Enter a valid email address.'
  if (type === 'tel' && !isValidPhoneNumber(value)) return 'Enter a valid 10-digit phone number.'
  if (['text', 'email', 'tel', 'url'].includes(type) && !isPlainText(value)) return 'Remove invalid characters from this field.'
  return ''
}
