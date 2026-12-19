import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields, emailFieldSchema } from './fieldSchemas'
import { contactPhoneSchema } from './contactFormSchema'
import {
  addressPurposes,
  contactPurposes,
} from '../components/suppliers/supplierPurposes'
import { formatNumber } from '../utils/phone'

const CONTACT_PURPOSE_VALUES = contactPurposes
const ADDRESS_PURPOSE_VALUES = Object.keys(addressPurposes)

export const supplierContactFormSchema = z.object({
  name: textField(160, 'Name is required'),
  // Purchase orders are emailed, so a supplier contact always needs an email.
  email: emailFieldSchema,
  phone: contactPhoneSchema,
  jobTitle: textField(120).default(''),
  purposes: z.array(z.enum(CONTACT_PURPOSE_VALUES)).default([]),
  // Make this person the supplier's primary contact.
  primary: z.boolean().default(false),
})

export const supplierContactRestoreSchema = z.object({
  email: emailFieldSchema,
})

export const supplierAddressFormSchema = z
  .object({
    label: textField(80).default(''),
    line1: textField(160).default(''),
    line2: textField(160).default(''),
    city: textField(100).default(''),
    postalCode: textField(32).default(''),
    country: countryFieldSchema,
    stateCode: stateFieldSchema,
    region: textField(100).default(''),
    purposes: z
      .array(z.enum(ADDRESS_PURPOSE_VALUES))
      .min(1, 'Select at least one address purpose'),
    // The purposes this address is the supplier's default for.
    defaultFor: z.array(z.enum(ADDRESS_PURPOSE_VALUES)).default([]),
  })
  .superRefine(validateAddressFields)

export function supplierContactToFormValues(record, { primary = false } = {}) {
  return {
    name: record?.name || '',
    email: record?.email || '',
    phone: formatNumber(record?.phone || ''),
    jobTitle: record?.jobTitle || '',
    purposes: Array.isArray(record?.purposes) ? [...record.purposes] : [],
    primary: Boolean(primary),
  }
}

export function supplierAddressToFormValues(record, { defaultFor = [] } = {}) {
  const purposes = Array.isArray(record?.purposes)
    ? [...record.purposes]
    : record?._id
      ? []
      : ['ordering']
  return {
    label: record?.label || '',
    line1: record?.address?.line1 || '',
    line2: record?.address?.line2 || '',
    city: record?.address?.city || '',
    postalCode: record?.address?.postalCode || '',
    country: record?.address?.country || (record?._id ? '' : DEFAULT_COUNTRY),
    stateCode: record?.address?.stateCode || '',
    region: record?.address?.region || '',
    purposes,
    defaultFor: defaultFor.filter(key => purposes.includes(key)),
  }
}
