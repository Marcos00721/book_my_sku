import { Fragment, useEffect, useId, useState } from 'react'
import { get, useFormContext, useWatch } from 'react-hook-form'
import { AlertCircle, Building2, MapPin, NotebookPen, UserRound } from 'lucide-react'
import { useMutation } from '../../hooks/useMutation'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { mutate, readData } from '../../services/workspace'
import {
  buildClientPayload,
  buildCreateExtras,
  clientCreateDefaults,
  clientCreateSchema,
  clientFormSchema,
  clientToFormValues,
} from '../../schemas/clientFormSchema'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormCheckbox } from '../forms/FormCheckbox'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview } from '../workspace/RecordTools'
import { Dialog, SaveFooter } from '../workspace/Elements'
import { AddressFields } from './AddressFields'
import { ClientCompanyFields, ClientNotesField } from './ClientFormFields'
import '../../styles/clients.css'

const FIELD_NAMES = ['name', 'website', 'accountLabel', 'industryId', 'notesHtml']

const fieldLabels = {
  name: 'Client name',
  website: 'Website',
  accountLabel: 'Account label',
  industryId: 'Industry',
  notesHtml: 'Notes',
  'contact.name': 'Contact name',
  'contact.jobTitle': 'Job title',
  'contact.email': 'Email',
  'contact.phone': 'Phone',
  'address.companyName': 'Company name on the address',
  'address.line1': 'Address line 1',
  'address.line2': 'Address line 2',
  'address.city': 'City',
  'address.postalCode': 'Postal code',
  'address.country': 'Country',
  'address.stateCode': 'State',
}

function ClientConflictReview({ error, path, onReview }) {
  const [name, website, accountLabel, industryId, notesHtml] = useWatch({ name: FIELD_NAMES })
  return (
    <ConflictReview
      error={error}
      path={path}
      values={{
        name: name || '',
        website: website || '',
        accountLabel: accountLabel || '',
        industryId: industryId || '',
        notesHtml: notesHtml || '',
      }}
      onReview={onReview}
    />
  )
}

/** A titled group of fields, laid out like the lead form. */
function Section({ icon: Icon, title, description, children }) {
  const headingId = useId()
  return (
    <section className="client-form-section" aria-labelledby={headingId}>
      <header className="client-form-section-heading">
        <span className="client-form-section-icon"><Icon size={16} aria-hidden="true" /></span>
        <div>
          <h3 id={headingId}>{title}</h3>
          {description && <p>{description}</p>}
        </div>
      </header>
      {children}
    </section>
  )
}

/** An optional part of the Add client form, switched on and off as a whole. */
function OptionalSection({ name, icon: Icon, title, description, tag, disabled, children }) {
  const id = useId()
  const { register } = useFormContext()
  const on = Boolean(useWatch({ name }))
  return (
    <section className={`client-form-option${on ? ' is-on' : ''}`}>
      <label className="client-form-option-toggle" htmlFor={id}>
        <span className="client-form-section-icon"><Icon size={16} aria-hidden="true" /></span>
        <span className="client-form-option-text">
          <span className="client-form-option-title">{title}{tag && <small>{tag}</small>}</span>
          <span className="client-form-option-description">{description}</span>
        </span>
        <input id={id} type="checkbox" role="switch" className="client-switch" disabled={disabled}
          aria-controls={`${id}-body`} {...register(name)} />
      </label>
      {on && <div id={`${id}-body`} className="client-form-option-body">{children}</div>}
    </section>
  )
}

// The address's company name follows the client's name until someone types their own.
function useCompanyNameFollowsClientName() {
  const { getFieldState, setValue } = useFormContext()
  const [name = '', addAddress] = useWatch({ name: ['name', 'addAddress'] })
  useEffect(() => {
    if (!addAddress || getFieldState('address.companyName').isDirty) return
    setValue('address.companyName', name.trim())
  }, [name, addAddress, getFieldState, setValue])
}

function FirstContactFields() {
  return (
    <>
      <div className="form-grid">
        <FormTextField name="contact.name" label="Full name" required maxLength={160} autoComplete="off" />
        <FormTextField name="contact.jobTitle" label="Job title" maxLength={120} autoComplete="off" />
        <FormTextField name="contact.email" label="Email" type="email" maxLength={254} autoComplete="off"
          autoCapitalize="none" spellCheck={false} placeholder="name@company.com" />
        <FormPhoneField name="contact.phone" label="Phone" international maxLength={40} autoComplete="off"
          placeholder="555-123-4567" hint="Outside the US? Start with + and the country code." />
      </div>
      <p className="client-form-note">Add at least an email or a phone number. With an email, they also get quotes and invoices.</p>
    </>
  )
}

function BillingAddressFields() {
  useCompanyNameFollowsClientName()
  return (
    <>
      <div className="form-grid">
        <AddressFields prefix="address." />
      </div>
      <FormCheckbox name="address.alsoShipping">Also use this as the shipping address</FormCheckbox>
    </>
  )
}

// After a failed save, name the fields to fix. Some may be scrolled out of view, so each name moves focus to its field.
function ClientFormErrors() {
  const { formState, setFocus } = useFormContext()
  if (!formState.submitCount) return null
  const fields = Object.keys(fieldLabels).filter(field => get(formState.errors, field))
  if (!fields.length) return null
  return (
    <div className="client-form-errors" role="alert">
      <AlertCircle size={16} aria-hidden="true" />
      <p>
        {fields.length === 1 ? 'Check this field: ' : `Check these ${fields.length} fields: `}
        {fields.map((field, index) => (
          <Fragment key={field}>
            {index > 0 && ', '}
            <button type="button" className="client-form-error-link" onClick={() => setFocus(field)}>
              {fieldLabels[field]}
            </button>
          </Fragment>
        ))}
      </p>
    </div>
  )
}

/**
 * Add the first contact and billing address to a client that was just created, and make them
 * the defaults. The client already exists, so a problem here never undoes it: each problem is
 * returned as a sentence for the client page to show.
 */
async function addExtras(clientPath, { contact, address }, { contactRoles = true, addressDefaults = true } = {}) {
  const problems = []
  if (contact) {
    let saved = null
    try {
      saved = await mutate('post', `${clientPath}/contacts`, contact)
    } catch (error) {
      problems.push(`The contact wasn’t saved (${error.message || 'request failed'}). Add it on the Contacts tab.`)
    }
    if (saved && !contactRoles) {
      problems.push('The contact was added. Someone who can edit contacts needs to make them the primary contact.')
    } else if (saved) {
      try {
        const defaults = await readData(`${clientPath}/contacts/defaults`)
        const pointer = { contactId: saved._id, expectedVersion: saved.__v }
        await mutate('patch', `${clientPath}/contacts/defaults`, {
          expectedClientVersion: defaults.clientVersion,
          primary: pointer,
          ...(saved.email ? { billing: pointer } : {}),
        })
      } catch {
        problems.push('The contact was added, but not made the primary contact. Use the Primary button on the Contacts tab.')
      }
    }
  }
  if (address) {
    let saved = null
    try {
      saved = await mutate('post', `${clientPath}/addresses`, address)
    } catch (error) {
      problems.push(`The billing address wasn’t saved (${error.message || 'request failed'}). Add it on the Addresses tab.`)
    }
    if (saved && !addressDefaults) {
      problems.push('The address was added. Someone who can edit clients needs to make it the default billing address.')
    } else if (saved) {
      try {
        const current = await readData(clientPath)
        const pointer = { addressId: saved.id, expectedRevision: saved.revision }
        await mutate('put', `${clientPath}/address-defaults`, {
          expectedVersion: current.__v,
          billing: pointer,
          ...(saved.usage === 'both' ? { shipping: pointer } : {}),
        })
      } catch {
        problems.push('The address was added, but not made the default. Use the Billing button on the Addresses tab.')
      }
    }
  }
  return problems
}

/**
 * Add client, or edit a client's details.
 * Adding can also take the first contact and billing address, so the client is ready to quote.
 * `saved(client, { warning })` runs after saving; `warning` says what still needs doing by hand.
 */
export function ClientForm({ path, client, close, saved, initialName = '' }) {
  const workspace = useWorkspace()
  const isNew = !client
  const canAddContact = workspace.canWrite('contacts.add')
  const permissions = {
    contactRoles: ['contacts.edit', 'contacts.delete'].some(key => workspace.canWrite(key)) || workspace.canWrite('clients.edit'),
    addressDefaults: workspace.canWrite('clients.edit'),
  }
  const [version, setVersion] = useState(client?.__v)
  const [finishing, setFinishing] = useState(false)
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain || finishing

  const form = useAppForm(isNew ? clientCreateSchema : clientFormSchema, {
    defaultValues: isNew ? clientCreateDefaults(initialName) : clientToFormValues(client),
  })

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('name'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    for (const field of mutation.error?.fields || []) {
      const name = field?.field
      if (name && FIELD_NAMES.includes(name) && typeof field.message === 'string' && field.message.trim()) {
        form.setError(name, { type: 'server', message: field.message.trim() })
      }
    }
  }, [form, mutation.error])

  async function onSubmit(values) {
    const payload = buildClientPayload(values, { client, dirtyFields: form.formState.dirtyFields })
    if (!isNew && !Object.keys(payload).length) {
      form.setError('name', { type: 'manual', message: 'Nothing has changed yet.' })
      return
    }
    const result = await mutation.run(isNew ? 'post' : 'patch', path, {
      ...payload,
      ...(isNew ? {} : { expectedVersion: version }),
    })
    if (!result) return
    const record = result.data
    const extras = isNew ? buildCreateExtras(values) : {}
    if (!extras.contact && !extras.address) return saved(record, {})
    setFinishing(true)
    const problems = await addExtras(`${path}/${record._id}`, extras, permissions)
    saved(record, problems.length ? { warning: problems.join(' ') } : {})
  }

  return (
    <Dialog
      size="lg"
      className="client-dialog"
      title={isNew ? 'Add client' : 'Edit client'}
      description={isNew ? 'Only the name is needed. Add the main contact and billing address now to be ready to quote.' : undefined}
      close={close}
      locked={locked}
      hasUnsavedChanges={form.formState.isDirty}
    >
      <AppFormProvider form={form} onSubmit={onSubmit} animated={false} className="client-dialog-form">
        {/* The div scrolls; the fieldset only locks the fields while saving. */}
        <div className="client-dialog-body">
          <fieldset className="client-dialog-fields" disabled={locked}>
            <Section icon={Building2} title="Company" description={isNew ? undefined : 'How the client appears across the app.'}>
              <ClientCompanyFields clientId={client?._id} />
            </Section>
            {isNew ? (
              <>
                {canAddContact && <OptionalSection name="addContact" icon={UserRound} title="Main contact" tag="Recommended"
                  description="The person you deal with. They become the primary contact." disabled={locked}>
                  <FirstContactFields />
                </OptionalSection>}
                <OptionalSection name="addAddress" icon={MapPin} title="Billing address" tag="Needed for quotes"
                  description="Where invoices go. You can add more addresses later." disabled={locked}>
                  <BillingAddressFields />
                </OptionalSection>
                <details className="client-form-more">
                  <summary><NotebookPen size={16} aria-hidden="true" /> Add a note</summary>
                  <ClientNotesField rows={4} disabled={locked} />
                </details>
              </>
            ) : (
              <div className="client-form-section">
                <ClientNotesField disabled={locked} />
              </div>
            )}
          </fieldset>
        </div>
        <footer className="client-dialog-footer">
          <ClientFormErrors />
          {!isNew && (
            <ClientConflictReview
              error={mutation.error}
              path={path}
              onReview={(current) => setVersion(current.__v)}
            />
          )}
          {finishing && <p className="client-dialog-progress" role="status">Adding the contact and address…</p>}
          <SaveFooter
            mutation={{ ...mutation, pending: mutation.pending || finishing }}
            close={close}
            label={isNew ? 'Add client' : 'Save changes'}
          />
        </footer>
      </AppFormProvider>
    </Dialog>
  )
}
