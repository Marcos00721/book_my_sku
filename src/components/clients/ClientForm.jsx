import { Fragment, useEffect, useId, useState } from 'react'
import { get, useFormContext, useWatch } from 'react-hook-form'
import { AlertCircle, Building2, MapPin, NotebookPen, Receipt, UserRound } from 'lucide-react'
import { useMutation } from '../../hooks/useMutation'
import { useNoteImages } from '../../hooks/useNoteImages'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import {
  buildClientPayload,
  buildCreateChildren,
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
import { ClientBillingFields, ClientCompanyFields, ClientNotesField } from './ClientFormFields'
import '../../styles/clients.css'

const FIELD_NAMES = ['name', 'website', 'accountLabel', 'industryId', 'notesHtml']
// Notes problems the server names by code, in plain words.
const noteErrors = {
  NOTES_IMAGE_UPLOAD_REQUIRED: 'A picture in the notes wasn’t uploaded. Remove it, then add it again with Insert image.',
  CLIENT_NOTE_IMAGE_INVALID: 'A picture in the notes is no longer available. Remove it, then add it again.',
  NOTES_HTML_INVALID: 'The notes are too long or have formatting that can’t be saved. Shorten them and try again.',
}

const fieldLabels = {
  name: 'Client name',
  website: 'Website',
  accountLabel: 'Account label',
  industryId: 'Industry',
  notesHtml: 'Notes',
  paymentTermsLabel: 'Terms as printed',
  paymentTermsDays: 'Invoice due after (days)',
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
      <p className="client-form-note">Add at least an email or a phone number. They become the billing contact too, and quotes and invoices go to their email.</p>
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

// The list row for a client that was just added, so it reads right without reloading the list.
function newClientSummary(contact, workspace) {
  const contacts = workspace.can('contacts.view')
  const projects = workspace.can('projects.view')
  return {
    primaryContactName: contacts ? contact?.name ?? null : null,
    activeContactCount: contacts ? (contact ? 1 : 0) : null,
    contactsAvailability: contacts ? 'available' : 'unavailable',
    openProjectCount: projects ? 0 : null,
    projectsAvailability: projects ? 'available' : 'unavailable',
    accountManagerLabel: null,
  }
}

/**
 * Add client, or edit a client's details.
 * Adding can also take the first contact and billing address, so the client is ready to quote.
 * The server saves the client, contact and address together, or nothing at all.
 * `saved(client)` runs after saving.
 */
export function ClientForm({ path, client, close, saved, initialName = '' }) {
  const workspace = useWorkspace()
  const isNew = !client
  // The server checks these for the contact and address sent with a new client.
  const canAddAddress = workspace.canWrite('clients.edit')
  const canAddContact = canAddAddress && workspace.canWrite('contacts.add') && workspace.can('contacts.view')
  const [version, setVersion] = useState(client?.__v)
  const mutation = useMutation()
  const locked = mutation.pending || mutation.uncertain

  // Pictures in the notes are uploaded as this client's files, so they need a saved client.
  const pictures = useNoteImages(isNew ? null : `${path}/files`)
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
      const known = noteErrors[field?.code]
      if (name === 'notesHtml' && known) {
        form.setError(name, { type: 'server', message: known })
      } else if (name && FIELD_NAMES.includes(name) && typeof field.message === 'string' && field.message.trim()) {
        form.setError(name, { type: 'server', message: field.message.trim() })
      }
    }
    if (noteErrors[mutation.error?.code]) form.setError('notesHtml', { type: 'server', message: noteErrors[mutation.error.code] })
  }, [form, mutation.error])

  async function onSubmit(values) {
    const payload = buildClientPayload(values, { client, dirtyFields: form.formState.dirtyFields })
    if (!isNew && !Object.keys(payload).length) {
      form.setError('name', { type: 'manual', message: 'Nothing has changed yet.' })
      return
    }
    const result = await mutation.run(isNew ? 'post' : 'patch', path, {
      ...payload,
      ...(isNew ? buildCreateChildren(values, { contact: canAddContact, address: canAddAddress }) : { expectedVersion: version }),
    })
    if (!result) return
    // A new client comes back with its contact and address too; the client page loads those itself.
    const record = { ...result.data }
    for (const key of ['contact', 'billingAddress', 'contactDefaults']) delete record[key]
    if (isNew) record.summary = newClientSummary(result.data.contact, workspace)
    saved(record)
  }

  return (
    <Dialog
      size="lg"
      className="client-dialog"
      title={isNew ? 'Add client' : 'Edit client'}
      description={isNew
        ? canAddAddress
          ? 'Only the name is needed. Add the main contact and billing address now to be ready to quote.'
          : 'Only the name is needed. Someone who can edit clients adds their contacts and addresses.'
        : undefined}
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
            {isNew && canAddContact && (
              <OptionalSection name="addContact" icon={UserRound} title="Main contact" tag="Recommended"
                description="The person you deal with. They become the primary contact." disabled={locked}>
                <FirstContactFields />
              </OptionalSection>
            )}
            {isNew && canAddAddress && (
              <OptionalSection name="addAddress" icon={MapPin} title="Billing address" tag="Needed for quotes"
                description="Where invoices go. You can add more addresses later." disabled={locked}>
                <BillingAddressFields />
              </OptionalSection>
            )}
            <Section icon={Receipt} title="Payment terms and tax" description="Filled in on new quotes and invoices. You can still change them on each quote.">
              <ClientBillingFields disabled={locked} />
            </Section>
            {isNew ? (
              <details className="client-form-more">
                <summary><NotebookPen size={16} aria-hidden="true" /> Add a note</summary>
                <ClientNotesField rows={4} disabled={locked} />
              </details>
            ) : (
              <div className="client-form-section">
                <ClientNotesField disabled={locked} pictures={pictures || false} />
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
          <SaveFooter
            mutation={mutation}
            close={close}
            label={isNew ? 'Add client' : 'Save changes'}
          />
        </footer>
      </AppFormProvider>
    </Dialog>
  )
}
