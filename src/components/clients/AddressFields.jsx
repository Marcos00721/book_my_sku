import { useEffect } from 'react'
import { get, useFormContext, useWatch } from 'react-hook-form'
import { useResource } from '../../hooks/useResource'
import { FormTextField } from '../forms/FormTextField'
import { GeographyFields } from '../workspace/GeographyFields'

export const NO_STATE = '__none__'

/**
 * Country and state. `prefix` places the values under a group (for example "address.").
 * `changed` runs when the user picks a different country or state.
 */
function AddressGeography({ prefix, changed }) {
  const { setValue, formState } = useFormContext()
  const name = field => `${prefix}${field}`
  const [country = '', stateCode = '', region = ''] = useWatch({ name: [name('country'), name('stateCode'), name('region')] })
  const countries = useResource('/reference/countries')
  const match = (countries.data?.countries || []).find(item => item.code === country)

  // Countries without states save "no state", which the form must still accept.
  useEffect(() => {
    if (!country) return
    if (match?.stateRequirement === 'not_applicable') {
      if (stateCode !== NO_STATE) setValue(name('stateCode'), NO_STATE, { shouldDirty: true, shouldValidate: true })
    } else if (stateCode === NO_STATE) {
      setValue(name('stateCode'), '', { shouldDirty: true, shouldValidate: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `name` only joins the fixed prefix
  }, [match, setValue, country, stateCode, prefix])

  return (
    <div className="form-grid client-address-wide">
      <GeographyFields
        requireState
        values={{ country, stateCode: stateCode === NO_STATE ? '' : stateCode, region }}
        errors={{
          country: get(formState.errors, name('country'))?.message,
          stateCode: get(formState.errors, name('stateCode'))?.message,
        }}
        change={patch => {
          changed?.()
          for (const [key, value] of Object.entries(patch)) {
            setValue(name(key), value, { shouldDirty: true, shouldValidate: true })
          }
        }}
      />
    </div>
  )
}

/** Company, street, city, postal code, country and state. Render inside a `.form-grid`. */
export function AddressFields({ prefix = '', disabled = false, changed }) {
  const name = field => `${prefix}${field}`
  return (
    <>
      <FormTextField name={name('companyName')} label="Company name" className="client-address-wide" required maxLength={160}
        autoComplete="organization" disabled={disabled} hint="As it should appear on quotes and invoices." />
      <FormTextField name={name('line1')} label="Address line 1" required maxLength={160} autoComplete="address-line1" disabled={disabled} placeholder="Street and number" />
      <FormTextField name={name('line2')} label="Address line 2" maxLength={160} autoComplete="address-line2" disabled={disabled} placeholder="Suite, floor (optional)" />
      <FormTextField name={name('city')} label="City" required maxLength={100} autoComplete="address-level2" disabled={disabled} />
      <FormTextField name={name('postalCode')} label="Postal code" required maxLength={32} autoComplete="postal-code" disabled={disabled} />
      <AddressGeography prefix={prefix} changed={changed} />
    </>
  )
}
