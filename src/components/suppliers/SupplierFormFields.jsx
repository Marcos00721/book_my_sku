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
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { paymentTermDays, standardTermsLabel } from '../clients/clientText'
import { Action } from '../workspace/Elements'
import { SupplierTagField } from './SupplierTags'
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

/** Payment terms, order conditions and shipping hints. They prefill purchase orders, nothing more. */
function BuyingFields({ disabled = false }) {
  const choice = useWatch({ name: 'paymentTermsChoice' }) || ''
  return (
    <FormSection title="Buying preferences">
      <p className="supplier-form-hint muted">Filled in on new purchase orders, where you check them before sending.</p>
      <div className="form-grid">
        <FormSelectField name="paymentTermsChoice" label="Payment terms" searchable={false} disabled={disabled}
          hint="What this supplier gives you to pay.">
          <option value="">Not set</option>
          {paymentTermDays.map(value => <option key={value} value={String(value)}>{standardTermsLabel(value)}</option>)}
          <option value="custom">Other terms…</option>
        </FormSelectField>
        <FormSelectField name="supportsProofHold" label="Holds orders for proof approval" searchable={false} disabled={disabled}
          hint="Will they wait for your proof approval before producing?">
          <option value="">Not known</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </FormSelectField>
        {choice === 'custom' && (
          <>
            <FormTextField name="paymentTermsLabel" label="Terms as stated" required maxLength={120} disabled={disabled}
              placeholder="e.g. 50% deposit, balance net 30" autoComplete="off" />
            <FormTextField name="paymentTermsDays" label="Days to pay" required inputMode="numeric"
              maxLength={3} disabled={disabled} placeholder="30" autoComplete="off" />
          </>
        )}
        <FormTextField name="fobPoint" label="FOB point" maxLength={200} disabled={disabled}
          placeholder="e.g. Supplier dock" autoComplete="off" />
        <FormTextField name="preferredCarrierService" label="Preferred carrier and service" maxLength={200} disabled={disabled}
          placeholder="e.g. UPS Ground" autoComplete="off" />
      </div>
      <FormTextField name="orderTerms" label="Order conditions" maxLength={500} disabled={disabled}
        placeholder="e.g. No substitutions, minimum 48 pieces" autoComplete="off" />
    </FormSection>
  )
}

/** The supplier's ordering website. Only the link and the username are kept, never a password. */
function PortalFields({ disabled = false }) {
  return (
    <FormSection title="Ordering portal">
      <div className="form-grid">
        <FormTextField name="portalUrl" label="Portal link" maxLength={300} disabled={disabled}
          placeholder="orders.supplier.com" inputMode="url" autoComplete="off" />
        <FormTextField name="portalUsername" label="Username" maxLength={200} disabled={disabled}
          autoComplete="off" spellCheck={false} />
      </div>
      <p className="supplier-form-hint muted">No password is saved here. Keep passwords in your password manager.</p>
    </FormSection>
  )
}

/** Shared add/edit fields — must render inside AppFormProvider / FormProvider. */
export function SupplierFormFields({
  disabled = false,
  autoFocusName = false,
  excludeId,
  requiredCapability,
  supplier,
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

      <div className="form-grid">
        <CapabilityFields
          disabled={disabled}
          requiredCapability={requiredCapability}
        />
        <SupplierTagField supplier={supplier} disabled={disabled} />
      </div>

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
      <BuyingFields disabled={disabled} />
      <PortalFields disabled={disabled} />
      <FormTextEditor
        name="notesHtml"
        label="Notes"
        placeholder="Lead times, minimums, anything the team should know…"
        readOnly={disabled}
        pictures={false}
        picturesHint="Pictures can’t go in supplier notes. Add them on the supplier’s Files tab instead."
      />
    </div>
  )
}
