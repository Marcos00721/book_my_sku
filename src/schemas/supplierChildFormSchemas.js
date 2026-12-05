import { z } from 'zod'
import { DEFAULT_COUNTRY, countryFieldSchema, stateFieldSchema, textField, validateAddressFields, emailFieldSchema, optionalPhoneSchema } from './fieldSchemas'
import {
  addressPurposes,
  contactPurposes,
} from '../components/suppliers/supplierPurposes'
import { formatNumber } from '../utils/phone'

const CONTACT_PURPOSE_VALUES = contactPurposes
const ADDRESS_PURPOSE_VALUES = Object.keys(addressPurposes)

export const supplierContactFormSchema = z.object({
  name: textField(160, 'Name is required'),
  email: emailFieldSchema,
  phone: optionalPhoneSchema,
  jobTitle: textField(120).default(''),
  purposes: z.array(z.enum(CONTACT_PURPOSE_VALUES)).default([]),
  setAsDefault: z.boolean().default(false),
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
    setAsDefault: z.boolean().default(false),
  })
  .superRefine(validateAddressFields)

export function supplierContactToFormValues(record) {
  return {
    name: record?.name || '',
    email: record?.email || '',
    phone: formatNumber(record?.phone || ''),
    jobTitle: record?.jobTitle || '',
    purposes: Array.isArray(record?.purposes) ? [...record.purposes] : [],
    setAsDefault: false,
  }
}

export function supplierAddressToFormValues(record) {
  return {
    label: record?.label || '',
    line1: record?.address?.line1 || '',
    line2: record?.address?.line2 || '',
    city: record?.address?.city || '',
    postalCode: record?.address?.postalCode || '',
    country: record?.address?.country || (record?._id ? '' : DEFAULT_COUNTRY),
    stateCode: record?.address?.stateCode || '',
    region: record?.address?.region || '',
    purposes: Array.isArray(record?.purposes)
      ? [...record.purposes]
      : record?._id
        ? []
        : ['ordering'],
    setAsDefault: false,
  }
}
