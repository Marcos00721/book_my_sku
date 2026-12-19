import { ExternalLink } from 'lucide-react'
import { useFormContext, useWatch } from 'react-hook-form'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { queryPath } from '../../services/workspace'
import { supplierCapabilityOptions } from '../../schemas/supplierFormSchema'
import { Badge } from '../common/Badge'
import { SelectField } from '../common/SelectField'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { Action } from '../workspace/Elements'
import { capabilityNames } from './supplierText'

/**
 * Suppliers that already have this name. Only a hint: a separate supplier with the same name can still be added.
 * Links open in a new tab, so the form being filled in is kept.
 */
function SupplierDuplicateHints({ excludeId }) {
  const workspace = useWorkspace()
  const name = useWatch({ name: 'name' }) || ''
  const trimmed = name.trim()
  const debouncedName = useDebouncedValue(trimmed, 400)
  const waiting = Boolean(trimmed) && trimmed !== debouncedName
  const resource = useResource(
    debouncedName
      ? queryPath(`${workspace.base}/suppliers/duplicate-candidates`, {
          name: debouncedName,
          ...(excludeId ? { excludeId } : {}),
        })
      : null,
  )
  const matches = (resource.data?.items || []).filter(item => (item.id || item._id) !== excludeId)
  if (!trimmed || waiting || resource.loading) return null
  if (resource.error) {
    return (
      <p className="supplier-form-hint muted">
        Couldn’t check for suppliers with this name. You can still save.{' '}
        <Action variant="text-button" onClick={resource.reload}>Check again</Action>
      </p>
    )
  }
  if (!matches.length) return null
  return (
    <aside className="supplier-form-duplicates" aria-label="Possible duplicates">
      <p className="supplier-form-duplicates-title">
        {matches.length === 1 && !resource.data?.hasMore ? 'A supplier with this name is already in your list' : 'Suppliers with this name are already in your list'}
      </p>
      <ul>
        {matches.map((item) => {
          const id = item.id || item._id
          const details = [item.supplierCode, ...capabilityNames(item)].filter(Boolean).join(' · ')
          return (
            <li key={id}>
              <a className="app-link supplier-external-link" href={`/app/suppliers/${id}`} target="_blank" rel="noreferrer noopener">
                {item.name || 'Open supplier'}
                <ExternalLink size={13} aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              {details && <small className="muted"> {details}</small>}
              {item.status === 'archived' && <> <Badge>Archived</Badge></>}
            </li>
          )
        })}
      </ul>
      {resource.data?.hasMore && (
        <a className="app-link" href={`/app/suppliers?q=${encodeURIComponent(trimmed)}&status=all`} target="_blank" rel="noreferrer noopener">
          See all matches
        </a>
      )}
      <p className="muted">You can still add it as a separate supplier.</p>
    </aside>
  )
}

function CapabilityFields({ disabled = false, requiredCapability }) {
  const {
    setValue,
    formState: { errors, isSubmitting },
  } = useFormContext()
  const capabilities = useWatch({ name: 'capabilities' }) || []
  const locked = disabled || isSubmitting
  const error = errors.capabilities

  function change(next) {
    if (locked || (requiredCapability && !next.includes(requiredCapability))) return
    setValue('capabilities', next, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    })
  }

  return (
    <SelectField
      name="capabilities"
      label="Business capabilities"
      required
      multiple
      value={capabilities}
      options={supplierCapabilityOptions.map((option) => ({
        ...option,
        disabled: option.value === requiredCapability,
      }))}
      placeholder="Select capabilities"
      searchPlaceholder="Search capabilities"
      error={error?.message}
      disabled={locked}
      onChange={(event) => change(event.target.value)}
    />
  )
}

function FormSection({ title, children }) {
  return (
    <section className="supplier-form-section">
      <h3 className="supplier-form-section-title">{title}</h3>
      <div className="supplier-form-section-body">{children}</div>
    </section>
  )
}

/** Shared add/edit fields — must render inside AppFormProvider / FormProvider. */
export function SupplierFormFields({
  disabled = false,
  autoFocusName = false,
  excludeId,
  requiredCapability,
}) {
  return (
    <div className="supplier-form-fields">
      <FormSection title="Business details">
        <div className="form-grid">
          <FormTextField
            name="name"
            label="Business name"
            required
            maxLength={160}
            autoFocus={autoFocusName}
            disabled={disabled}
          />
          <FormTextField
            name="accountNumber"
            label="Account number"
            maxLength={120}
            disabled={disabled}
            hint="Your customer number with this supplier."
          />
        </div>
        <SupplierDuplicateHints excludeId={excludeId} />
      </FormSection>

      <CapabilityFields
        disabled={disabled}
        requiredCapability={requiredCapability}
      />

      <FormSection title="Contact details">
        <div className="form-grid supplier-contact-grid">
          <FormTextField
            name="website"
            label="Website"
            maxLength={300}
            disabled={disabled}
            placeholder="supplier.com"
            inputMode="url"
          />
          <FormTextField
            name="email"
            label="General email"
            type="email"
            maxLength={254}
            disabled={disabled}
            placeholder="orders@example.com"
          />
          <FormPhoneField
            name="phone"
            label="Phone"
            international
            disabled={disabled}
            placeholder="555-123-4567"
          />
        </div>
      </FormSection>
      <FormTextEditor
        name="notesHtml"
        label="Notes"
        placeholder="Lead times, minimums, anything the team should know…"
        readOnly={disabled}
      />
    </div>
  )
}
