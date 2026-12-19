import { useEffect, useId, useRef, useState } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { useMutation } from '../../hooks/useMutation'
import { mutate, readData } from '../../services/workspace'
import {
  supplierAddressFormSchema,
  supplierAddressToFormValues,
  supplierContactFormSchema,
  supplierContactRestoreSchema,
  supplierContactToFormValues,
} from '../../schemas/supplierChildFormSchemas'
import { SelectField } from '../common/SelectField'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormCheckbox } from '../forms/FormCheckbox'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview } from '../workspace/RecordTools'
import { GeographyFields } from '../workspace/GeographyFields'
import { Dialog, SaveFooter } from '../workspace/Elements'
import {
  addressPurpose,
  addressPurposeList,
  addressPurposes,
  contactPurposes,
  purposeLabel,
} from './supplierPurposes'
import '../../styles/clients.css'

function PurposeFields({
  name = 'purposes',
  options,
  legend,
  disabled = false,
  required = false,
  placeholder = 'Select responsibilities',
  searchPlaceholder = 'Search responsibilities',
  hint,
}) {
  const {
    setValue,
    formState: { errors, isSubmitting },
  } = useFormContext()
  const selected = useWatch({ name }) || []
  const locked = disabled || isSubmitting
  const error = errors[name]

  function change(next) {
    if (locked) return
    setValue(name, next, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    })
  }

  return (
    <SelectField
      name={name}
      label={legend}
      required={required}
      error={error?.message}
      hint={hint}
      multiple
      value={selected}
      options={options.map((value) => ({ value, label: purposeLabel(value) }))}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      disabled={locked}
      onChange={(event) => change(event.target.value)}
    />
  )
}

function AddressGeography({ onChanged }) {
  const { watch, setValue, formState } = useFormContext()
  const values = {
    country: watch('country') || '',
    stateCode: watch('stateCode') || '',
    region: watch('region') || '',
  }

  return (
    <div
      className="form-grid"
      onChangeCapture={() => onChanged?.()}
    >
      <GeographyFields
        values={values}
        errors={{
          country: formState.errors.country?.message,
          stateCode: formState.errors.stateCode?.message,
        }}
        change={(patch) => {
          onChanged?.()
          for (const [key, value] of Object.entries(patch)) {
            setValue(key, value, { shouldDirty: true, shouldValidate: true })
          }
        }}
      />
    </div>
  )
}

/** "Primary contact" checkbox, with who it replaces. */
function PrimaryContactField({ locked, replaces }) {
  const checked = useWatch({ name: 'primary' })
  return (
    <fieldset className="client-contact-roles" disabled={locked}>
      <legend>Role at this supplier</legend>
      <FormCheckbox name="primary">
        <strong>Primary contact</strong>
        <span className="muted"> · Purchase orders are emailed to this person.{checked && replaces ? ` Replaces ${replaces}.` : ''}</span>
      </FormCheckbox>
    </fieldset>
  )
}

/**
 * One checkbox per purpose the address serves: "make this the default … address".
 * A new address starts as the default for every purpose that has no default yet.
 */
function DefaultForFields({ locked, isNew, holderOf }) {
  const id = useId()
  const { setValue } = useFormContext()
  const purposes = useWatch({ name: 'purposes' }) || []
  const defaultFor = useWatch({ name: 'defaultFor' }) || []
  const previous = useRef(purposes)

  useEffect(() => {
    const before = previous.current
    previous.current = purposes
    const added = purposes.filter(key => !before.includes(key))
    const removed = before.filter(key => !purposes.includes(key))
    if (!added.length && !removed.length) return
    const next = new Set(defaultFor.filter(key => purposes.includes(key)))
    if (isNew) for (const key of added) if (!holderOf(key)) next.add(key)
    const list = [...next]
    if (list.length !== defaultFor.length || list.some(key => !defaultFor.includes(key))) {
      setValue('defaultFor', list, { shouldDirty: true })
    }
    // Runs only when the chosen purposes change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purposes.join(',')])

  if (!purposes.length) return null
  function toggle(key, checked) {
    const next = checked ? [...new Set([...defaultFor, key])] : defaultFor.filter(value => value !== key)
    setValue('defaultFor', next, { shouldDirty: true, shouldTouch: true })
  }
  return (
    <fieldset className="client-contact-roles" disabled={locked}>
      <legend>Default address for</legend>
      {addressPurposeList.filter(purpose => purposes.includes(purpose.key)).map(purpose => {
        const holder = holderOf(purpose.key)
        const checked = defaultFor.includes(purpose.key)
        return (
          <div key={purpose.key}>
            <label htmlFor={`${id}-${purpose.key}`} className="flex items-start gap-sm text-sm leading-relaxed">
              <input
                id={`${id}-${purpose.key}`}
                type="checkbox"
                checked={checked}
                onChange={event => toggle(purpose.key, event.target.checked)}
                className="mt-xs size-icon shrink-0 accent-primary"
              />
              <span>
                <strong>{purpose.label}</strong>
                <span className="muted"> · {purpose.help}{checked && holder ? ` Replaces ${holder}.` : ''}</span>
              </span>
            </label>
          </div>
        )
      })}
    </fieldset>
  )
}

function ContactFormFields({ locked, showPrimary, replaces }) {
  return (
    <div className="supplier-form-fields">
      <div className="form-grid">
        <FormTextField
          name="name"
          label="Name"
          required
          maxLength={160}
          autoFocus
          disabled={locked}
        />
        <FormTextField
          name="jobTitle"
          label="Job title"
          maxLength={120}
          disabled={locked}
          placeholder="Account manager"
        />
      </div>
      <div className="form-grid">
        <FormTextField
          name="email"
          label="Email"
          type="email"
          required
          maxLength={254}
          disabled={locked}
          placeholder="name@example.com"
        />
        <FormPhoneField
          name="phone"
          label="Phone"
          international
          disabled={locked}
          placeholder="555-123-4567"
          hint="Outside the US? Start with + and the country code."
        />
      </div>
      <PurposeFields
        options={contactPurposes}
        legend="Contact responsibilities"
        disabled={locked}
        hint="What this person handles. For your team only; it does not change who gets emails."
      />
      {showPrimary && <PrimaryContactField locked={locked} replaces={replaces} />}
    </div>
  )
}

function AddressFormFields({ locked, isNew, showDefaults, holderOf, onGeographyChanged }) {
  return (
    <div className="supplier-form-fields">
      <FormTextField
        name="label"
        label="Label"
        maxLength={80}
        autoFocus
        disabled={locked}
        placeholder="Main warehouse"
      />
      <div className="form-grid">
        <FormTextField
          name="line1"
          label="Address line 1"
          maxLength={160}
          disabled={locked}
        />
        <FormTextField
          name="line2"
          label="Address line 2"
          maxLength={160}
          disabled={locked}
        />
      </div>
      <div className="form-grid">
        <FormTextField
          name="city"
          label="City"
          maxLength={100}
          disabled={locked}
        />
        <FormTextField
          name="postalCode"
          label="Postal code"
          maxLength={32}
          disabled={locked}
        />
      </div>
      <AddressGeography onChanged={onGeographyChanged} />
      <PurposeFields
        options={Object.keys(addressPurposes)}
        legend="Address purposes"
        required
        placeholder="Select address purposes"
        searchPlaceholder="Search address purposes"
        disabled={locked}
        hint="Ordering goes on purchase orders. Receiving is where blank goods go for decorating."
      />
      {showDefaults && <DefaultForFields locked={locked} isNew={isNew} holderOf={holderOf} />}
    </div>
  )
}

function RestoreContactForm({ locked }) {
  return (
    <div className="supplier-form-fields">
      <p className="client-form-note">Add a current email to restore this contact. They won’t become the primary contact again by themselves.</p>
      <FormTextField
        name="email"
        label="Email"
        type="email"
        required
        maxLength={254}
        autoFocus
        disabled={locked}
      />
    </div>
  )
}

function ChildConflictReview({ error, path, onReview, isContact }) {
  const values = useWatch()
  return (
    <ConflictReview
      error={error}
      path={path}
      values={
        isContact
          ? {
              name: values.name || '',
              email: values.email || '',
              phone: values.phone || '',
              jobTitle: values.jobTitle || '',
              purposes: values.purposes || [],
            }
          : {
              label: values.label || '',
              line1: values.line1 || '',
              line2: values.line2 || '',
              city: values.city || '',
              postalCode: values.postalCode || '',
              country: values.country || '',
              stateCode: values.stateCode || '',
              purposes: values.purposes || [],
            }
      }
      onReview={onReview}
    />
  )
}

/** The defaults change a save needs: `{ primaryContact: … }` or `{ ordering: …, receiving: null }`. Empty when nothing changes. */
function defaultChanges({ isContact, values, defaults, child }) {
  const pointer = { id: child._id, expectedRevision: child.revision }
  if (isContact) {
    const holds = defaults.primaryContactId === child._id
    return values.primary === holds ? {} : { primaryContact: values.primary ? pointer : null }
  }
  const changes = {}
  // Purposes the address no longer serves are cleared by the server already.
  for (const key of values.purposes || []) {
    const holds = defaults[addressPurpose(key).field] === child._id
    const wants = (values.defaultFor || []).includes(key)
    if (wants !== holds) changes[key] = wants ? pointer : null
  }
  return changes
}

/**
 * Add, edit or restore one supplier contact or address.
 * `defaults` is the supplier's current defaults record (with its revision), or null when the
 * person cannot change defaults. `holderName(field)` names the record that holds a default now.
 * `saved({ record, warning })` runs after saving.
 */
export function SupplierChildEditor({ kind, base, record, defaults, holderName = () => '', close, saved, onDefaultsConflict }) {
  const isContact = kind === 'contacts'
  const restoring = isContact && record.status === 'archived'
  const isNew = !record._id
  const mutation = useMutation()
  const [finishing, setFinishing] = useState(false)
  const locked = mutation.pending || mutation.uncertain || finishing
  const [revision, setRevision] = useState(record.revision)
  const [geographyChanged, setGeographyChanged] = useState(false)
  const canSetDefaults = Boolean(defaults)
  const childPath = `${base}/${kind}${isNew ? '' : `/${record._id}`}`

  const holdsPrimary = !isNew && defaults?.primaryContactId === record._id
  const heldPurposes = isNew || !defaults
    ? []
    : addressPurposeList.filter(purpose => defaults[purpose.field] === record._id).map(purpose => purpose.key)
  // A new contact becomes the primary contact when there is none yet; a new address the default for free purposes.
  const startPrimary = isNew ? Boolean(defaults && !defaults.primaryContactId) : holdsPrimary
  const startDefaultFor = isNew
    ? (record.defaultFor || (record.purposes || ['ordering']).filter(key => defaults && !defaults[addressPurpose(key).field]))
    : heldPurposes

  const schema = restoring
    ? supplierContactRestoreSchema
    : isContact
      ? supplierContactFormSchema
      : supplierAddressFormSchema

  const form = useAppForm(schema, {
    defaultValues: restoring
      ? { email: record.email || '' }
      : isContact
        ? supplierContactToFormValues(record, { primary: startPrimary })
        : supplierAddressToFormValues(record, { defaultFor: startDefaultFor }),
  })

  useEffect(() => {
    const fields = mutation.error?.fields
    if (!Array.isArray(fields)) return
    for (const field of fields) {
      const name = field?.field?.replace(/^address\./, '')
      if (name && field.message) {
        form.setError(name, {
          type: 'server',
          message: String(field.message),
        })
      }
    }
  }, [form, mutation.error])

  // A stale defaults revision saves nothing: fetch the current defaults so a retry can succeed.
  useEffect(() => {
    if (mutation.error?.code === 'VERSION_CONFLICT') onDefaultsConflict?.()
  }, [mutation.error, onDefaultsConflict])

  function holderOf(key) {
    const field = addressPurpose(key).field
    if (!defaults?.[field] || defaults[field] === record._id) return ''
    return holderName(field) || 'another address'
  }
  const primaryReplaces = defaults?.primaryContactId && defaults.primaryContactId !== record._id
    ? holderName('primaryContactId') || 'the current primary contact'
    : ''

  function contactBody(values) {
    return {
      name: values.name.trim(),
      email: values.email.trim(),
      phone: values.phone.trim() || null,
      jobTitle: values.jobTitle.trim() || null,
      purposes: values.purposes || [],
    }
  }

  function addressBody(values) {
    const address = {
      line1: values.line1.trim() || null,
      line2: values.line2.trim() || null,
      city: values.city.trim() || null,
      postalCode: values.postalCode.trim() || null,
    }
    if (isNew || geographyChanged) {
      Object.assign(address, {
        country: values.country || null,
        stateCode: values.stateCode || null,
      })
    }
    return { label: values.label.trim() || null, purposes: values.purposes || [], address }
  }

  async function onSubmit(values) {
    if (mutation.uncertain) {
      const result = await mutation.run()
      if (result) saved({ record: result.data?.contact || result.data?.address || null })
      return
    }

    if (restoring) {
      const result = await mutation.run('post', `${childPath}/restore`, { expectedRevision: revision, email: values.email.trim() })
      if (result) saved({ record: result.data?.contact || null })
      return
    }

    const body = isContact ? contactBody(values) : addressBody(values)

    if (isNew) {
      if (canSetDefaults) {
        if (isContact && values.primary) body.setDefaults = { expectedRevision: defaults.revision, primaryContact: true }
        const chosen = isContact ? [] : (values.defaultFor || []).filter(key => body.purposes.includes(key))
        if (chosen.length) body.setDefaults = { expectedRevision: defaults.revision, purposes: chosen }
      }
      const result = await mutation.run('post', childPath, body)
      if (result) saved({ record: result.data?.contact || result.data?.address || null })
      return
    }

    // Editing: save the fields only when they changed, then move the defaults.
    const dirty = Object.keys(form.formState.dirtyFields).filter(key => key !== 'primary' && key !== 'defaultFor')
    const wantsDefaults = canSetDefaults && Object.keys(defaultChanges({
      isContact, values, defaults, child: { ...record, revision },
    })).length > 0
    if (!dirty.length && !geographyChanged) {
      if (!wantsDefaults) return close()
      const changes = defaultChanges({ isContact, values, defaults, child: { ...record, revision } })
      const result = await mutation.run('put', `${base}/defaults`, { expectedRevision: defaults.revision, ...changes })
      if (result) saved({ record })
      return
    }

    const result = await mutation.run('patch', childPath, { ...body, expectedRevision: revision })
    if (!result) return
    const child = result.data?.contact || result.data?.address || record
    if (!canSetDefaults) return saved({ record: child })
    setFinishing(true)
    try {
      // The save answers with the current defaults; an older replayed answer may not, so read them then.
      const current = result.data?.defaults || (await readData(`${base}/defaults`)).defaults
      const changes = defaultChanges({ isContact, values, defaults: current, child })
      if (Object.keys(changes).length) await mutate('put', `${base}/defaults`, { expectedRevision: current.revision, ...changes })
      saved({ record: child })
    } catch (error) {
      saved({
        record: child,
        warning: `The ${isContact ? 'contact' : 'address'} was saved, but its default couldn’t be changed: ${error.message || 'please try again'}. Use the star buttons on the ${isContact ? 'contact' : 'address'}.`,
      })
    }
  }

  const title = `${isNew ? 'Add' : restoring ? 'Restore' : 'Edit'} ${isContact ? 'contact' : 'address'}`

  return (
    <Dialog
      size={restoring ? 'sm' : 'lg'}
      className="supplier-form-dialog"
      title={title}
      close={close}
      locked={locked}
      hasUnsavedChanges={form.formState.isDirty}
    >
      <AppFormProvider
        form={form}
        onSubmit={onSubmit}
        animated={false}
        className="supplier-form"
      >
        {restoring ? (
          <RestoreContactForm locked={locked} />
        ) : isContact ? (
          <ContactFormFields locked={locked} showPrimary={canSetDefaults} replaces={primaryReplaces} />
        ) : (
          <AddressFormFields
            locked={locked}
            isNew={isNew}
            showDefaults={canSetDefaults}
            holderOf={holderOf}
            onGeographyChanged={() => setGeographyChanged(true)}
          />
        )}

        {!restoring ? (
          <ChildConflictReview
            error={mutation.error}
            path={isNew ? null : childPath}
            onReview={(current) => setRevision(current.revision)}
            isContact={isContact}
          />
        ) : null}

        <SaveFooter
          mutation={{ ...mutation, pending: mutation.pending || finishing }}
          close={close}
          label={isNew ? `Add ${isContact ? 'contact' : 'address'}` : restoring ? 'Restore' : 'Save'}
          onClear={() => setGeographyChanged(false)}
        />
      </AppFormProvider>
    </Dialog>
  )
}
