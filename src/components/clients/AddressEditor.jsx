import { useEffect, useRef, useState } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { useMutation } from '../../hooks/useMutation'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { mutate, readData } from '../../services/workspace'
import { addressFormSchema, addressToFormValues } from '../../schemas/clientTabFormSchemas'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormCheckbox } from '../forms/FormCheckbox'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { Dialog, SaveFooter } from '../workspace/Elements'
import { AddressFields, NO_STATE } from './AddressFields'
import { addressPurposes, canServe } from './clientText'
import '../../styles/clients.css'

const fallbackNames = { both: 'Main office', billing: 'Billing address', shipping: 'Shipping address' }

// Which defaults this address holds now (edit), or should take because the client has none yet (new).
function startingDefaults(address, client) {
  if (!client) return {}
  const roles = {}
  for (const purpose of addressPurposes) {
    roles[purpose.key] = address.id
      ? client[purpose.field] === address.id
      : !client[purpose.field] && canServe({ usage: address.usage || 'billing' }, purpose.key)
  }
  return roles
}

function DefaultChoices({ client, isNew }) {
  const { setValue } = useFormContext()
  const usage = useWatch({ name: 'usage' })
  const purposes = addressPurposes.filter(purpose => canServe({ usage }, purpose.key))
  const shownUsage = useRef(usage)
  // A new address offers to fill whichever default the client is still missing for its type.
  useEffect(() => {
    if (usage === shownUsage.current) return
    shownUsage.current = usage
    if (!isNew || !client) return
    const roles = startingDefaults({ usage }, client)
    setValue('defaultBilling', roles.billing)
    setValue('defaultShipping', roles.shipping)
  }, [usage, isNew, client, setValue])
  if (!client || !purposes.length) return null
  return (
    <fieldset className="client-address-defaults">
      <legend>Use for new quotes and orders</legend>
      {purposes.map(purpose => (
        <FormCheckbox key={purpose.key} name={purpose.key === 'billing' ? 'defaultBilling' : 'defaultShipping'}>
          Make this the default {purpose.key} address
        </FormCheckbox>
      ))}
    </fieldset>
  )
}

/**
 * Add or edit a client address. With `client`, the company name starts as the client's name
 * and the address can be made the default billing or shipping address in the same step.
 * `saved({ warning })` runs after saving; `warning` explains a default that could not be set.
 */
export function AddressEditor({ path, address, client, close, saved }) {
  const workspace = useWorkspace()
  // Defaults are a change to the client, so they need permission to edit clients.
  const defaultsClient = workspace.canWrite('clients.edit') ? client : null
  const mutation = useMutation()
  const [geographyChanged, setGeographyChanged] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const locked = mutation.pending || mutation.uncertain || finishing
  const form = useAppForm(addressFormSchema, {
    defaultValues: addressToFormValues(address, { companyName: client?.name, defaults: startingDefaults(address, defaultsClient) }),
  })

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus(address.id ? 'label' : 'line1'))
    return () => cancelAnimationFrame(frame)
  }, [form, address.id])

  async function updateDefaults(savedAddress, values) {
    const wanted = { billing: values.defaultBilling, shipping: values.defaultShipping }
    const current = await readData(path)
    const changes = {}
    for (const purpose of addressPurposes) {
      const holds = current[purpose.field] === savedAddress.id
      const want = Boolean(wanted[purpose.key]) && canServe(savedAddress, purpose.key) && savedAddress.active !== false
      if (want && !holds) changes[purpose.key] = { addressId: savedAddress.id, expectedRevision: savedAddress.revision }
      if (!want && holds) changes[purpose.key] = null
    }
    if (!Object.keys(changes).length) return
    await mutate('put', `${path}/address-defaults`, { expectedVersion: current.__v, ...changes })
  }

  async function onSubmit(values) {
    const stateCode = values.stateCode === NO_STATE ? null : values.stateCode || null
    const payload = {
      label: values.label.trim() || fallbackNames[values.usage],
      companyName: values.companyName.trim(),
      usage: values.usage,
      address: {
        line1: values.line1.trim(),
        line2: values.line2.trim() || null,
        city: values.city.trim(),
        postalCode: values.postalCode.trim(),
      },
      ...(address.id ? { expectedRevision: address.revision, active: values.active } : {}),
    }
    if (!address.id || geographyChanged) {
      payload.address.country = values.country || null
      payload.address.stateCode = stateCode
    }
    const result = await mutation.run(
      address.id ? 'patch' : 'post',
      `${path}/addresses${address.id ? `/${address.id}` : ''}`,
      payload,
    )
    if (!result) return
    if (!defaultsClient) return saved({})
    setFinishing(true)
    try {
      // An edit answers with { address, clientDefaults }; a new address answers with the address itself.
      await updateDefaults(result.data?.clientDefaults ? result.data.address : result.data, values)
      saved({})
    } catch (error) {
      saved({ warning: `The address was saved, but it couldn’t be made the default: ${error.message || 'please try again'}. Use the Billing or Shipping button on the address.` })
    }
  }

  return (
    <Dialog
      size="md"
      className="client-address-editor"
      title={address.id ? 'Edit address' : 'Add address'}
      close={close}
      locked={locked}
    >
      <AppFormProvider form={form} onSubmit={onSubmit} animated={false} className="client-address-form">
        <fieldset className="client-address-fields" disabled={locked}>
          <div className="form-grid">
            <FormSelectField name="usage" label="Used for" disabled={locked}>
              <option value="billing">Billing</option>
              <option value="shipping">Shipping</option>
              <option value="both">Billing &amp; shipping</option>
            </FormSelectField>
            <FormTextField name="label" label="Address name" maxLength={80} disabled={locked}
              placeholder={address.id ? '' : 'e.g. Head office'} hint="Optional. Helps tell addresses apart." />
            <AddressFields disabled={locked} changed={() => setGeographyChanged(true)} />
          </div>
          <DefaultChoices client={defaultsClient} isNew={!address.id} />
          {address.id ? (
            <div className="client-address-status">
              <FormCheckbox name="active">Active address</FormCheckbox>
              <p className="muted">Turning an address off, or changing what it’s used for, removes it as a default where it no longer fits.</p>
            </div>
          ) : null}
        </fieldset>
        <SaveFooter
          mutation={{ ...mutation, pending: mutation.pending || finishing }}
          close={close}
          label={address.id ? 'Save address' : 'Add address'}
          onClear={() => setGeographyChanged(false)}
        />
      </AppFormProvider>
    </Dialog>
  )
}
