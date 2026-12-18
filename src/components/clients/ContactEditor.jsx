import { useEffect, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { mutate, queryPath, readData } from '../../services/workspace'
import {
  buildContactPayload,
  contactFormSchema,
  contactToFormValues,
  optionalEmailSchema,
} from '../../schemas/contactFormSchema'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormCheckbox } from '../forms/FormCheckbox'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { ConflictReview } from '../workspace/RecordTools'
import { Dialog, SaveFooter } from '../workspace/Elements'
import '../../styles/clients.css'

const FIELDS = ['name', 'email', 'phone', 'jobTitle']

function ContactConflictReview({ error, path, onReview }) {
  const [name, email, phone, jobTitle] = useWatch({ name: FIELDS })
  return (
    <ConflictReview
      error={error}
      path={path}
      values={{ name: name || '', email: email || '', phone: phone || '', jobTitle: jobTitle || '' }}
      onReview={onReview}
    />
  )
}

function ContactDuplicateHints({ path, excludeId }) {
  const email = useWatch({ name: 'email' }) || ''
  const trimmed = email.trim()
  const debouncedEmail = useDebouncedValue(trimmed, 400)
  const valid = Boolean(trimmed) && optionalEmailSchema.safeParse(trimmed).success
  const resource = useResource(valid && trimmed === debouncedEmail
    ? queryPath(`${path}/duplicate-candidates`, { email: debouncedEmail })
    : null)
  if (!valid || trimmed !== debouncedEmail) return null
  if (resource.error) return <p className="client-form-hint muted">Could not check this email. You can still save.</p>
  const matches = (resource.data?.items || []).filter(item => (item.id || item._id) !== excludeId)
  if (!matches.length) return null
  return (
    <aside className="client-form-duplicates" aria-label="Possible duplicates">
      <p className="client-form-duplicates-title">This client already has a contact with this email</p>
      <ul>{matches.map(item => <li key={item.id || item._id}>{item.name}</li>)}</ul>
    </aside>
  )
}

const ROLE_KEYS = ['primary', 'billing']

/**
 * Add or edit a client contact. `path` is the client's contacts path.
 * With `roles` (the client page passes `{ primary, billing }` for this contact, or which roles
 * are still free for a new one), the contact can be made the primary or billing contact here.
 * `saved(contact, { warning })` runs after saving.
 */
export function ContactEditor({ path, contact, roles, close, saved }) {
  const mutation = useMutation()
  const [version, setVersion] = useState(contact.__v)
  const [finishing, setFinishing] = useState(false)
  const locked = mutation.pending || mutation.uncertain || finishing
  const form = useAppForm(contactFormSchema, {
    defaultValues: contactToFormValues(contact, roles),
  })

  useEffect(() => {
    const frame = requestAnimationFrame(() => form.setFocus('name'))
    return () => cancelAnimationFrame(frame)
  }, [form])

  useEffect(() => {
    for (const field of mutation.error?.fields || []) {
      if (field?.field && FIELDS.includes(field.field) && field.message) {
        form.setError(field.field, { type: 'server', message: String(field.message) })
      }
    }
  }, [form, mutation.error])

  // Make the saved contact the primary or billing contact, or stop it being one.
  async function updateRoles(savedContact, values) {
    const current = await readData(`${path}/defaults`)
    const changes = {}
    for (const key of ROLE_KEYS) {
      const holds = current[`${key}ContactId`] === savedContact._id
      if (values[key] && !holds) changes[key] = { contactId: savedContact._id, expectedVersion: savedContact.__v }
      if (!values[key] && holds) changes[key] = null
    }
    if (!Object.keys(changes).length) return
    await mutate('patch', `${path}/defaults`, { expectedClientVersion: current.clientVersion, ...changes })
  }

  async function onSubmit(values) {
    const result = await mutation.run(
      contact._id ? 'patch' : 'post',
      contact._id ? `${path}/${contact._id}` : path,
      { ...buildContactPayload(values), ...(contact._id ? { expectedVersion: version } : {}) },
    )
    if (!result) return
    if (!roles) return saved(result.data, {})
    setFinishing(true)
    try {
      await updateRoles(result.data, values)
      saved(result.data, {})
    } catch (error) {
      saved(result.data, { warning: `The contact was saved, but its role couldn’t be changed: ${error.message || 'please try again'}. Use the Primary or Billing button on the contact.` })
    }
  }

  return (
    <Dialog
      size="md"
      className="client-form-dialog"
      title={contact._id ? 'Edit contact' : 'Add contact'}
      close={close}
      locked={locked}
    >
      <AppFormProvider form={form} onSubmit={onSubmit} animated={false} className="client-form client-contact-form">
        <div className="client-form-fields" onKeyDown={(event) => {
          // Enter in a field must not activate the form's default save button.
          if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
        }}>
          <div className="form-grid">
            <FormTextField name="name" label="Full name" required maxLength={160} autoComplete="name" disabled={locked} />
            <FormTextField name="jobTitle" label="Job title" maxLength={120} disabled={locked} autoComplete="organization-title" />
            <FormTextField name="email" label="Email" type="email" autoComplete="email" maxLength={254} disabled={locked}
              placeholder="name@company.com" />
            <FormPhoneField name="phone" label="Phone" international disabled={locked}
              placeholder="555-123-4567" hint="Outside the US? Start with + and the country code." />
          </div>
          <p className="client-form-note">Add at least an email or a phone number.</p>
          <ContactDuplicateHints path={path} excludeId={contact._id} />
          {roles && (
            <fieldset className="client-contact-roles" disabled={locked}>
              <legend>Role at this client</legend>
              <FormCheckbox name="primary">
                <strong>Primary contact</strong>
                <span className="muted"> · The main person you deal with.</span>
              </FormCheckbox>
              <FormCheckbox name="billing">
                <strong>Billing contact</strong>
                <span className="muted"> · Receives quotes and invoices. Needs an email.</span>
              </FormCheckbox>
            </fieldset>
          )}
        </div>
        <ContactConflictReview
          error={mutation.error}
          path={contact._id ? `${path}/${contact._id}` : null}
          onReview={(current) => setVersion(current.__v)}
        />
        <SaveFooter
          mutation={{ ...mutation, pending: mutation.pending || finishing }}
          close={close}
          label={contact._id ? 'Save contact' : 'Add contact'}
        />
      </AppFormProvider>
    </Dialog>
  )
}
