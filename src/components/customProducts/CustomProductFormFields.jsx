import { useId } from 'react'
import { Lock, Plus } from 'lucide-react'
import { useWatch } from 'react-hook-form'
import { theme } from '@/crm-theme'
import { useResource } from '../../hooks/useResource'
import { customProductPaths } from '../../services/customProductApi'
import { queryPath } from '../../services/workspace'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { FormTextField } from '../forms/FormTextField'
import { Action, ErrorNotice } from '../workspace/Elements'

function ProductFormSection({ title, children }) {
  return (
    <section className="custom-product-form-section">
      <h3 className="custom-product-form-section-title">{title}</h3>
      <div className="custom-product-form-section-body">{children}</div>
    </section>
  )
}

/**
 * Async options via shared FormSelectField (same chrome as Client forms).
 * While the list loads, the field keeps its label and size and says so inside.
 */
function OptionsSelect({
  name,
  path,
  label,
  required = false,
  disabled = false,
  selectedLabel,
  placeholder,
  loadingLabel,
  hint,
}) {
  const resource = useResource(queryPath(path, { limit: 50 }))
  const items = resource.data?.items || []
  const selectedValue = useWatch({ name }) || ''
  const loading = resource.loading && !items.length

  return (
    <div className="min-w-0">
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <FormSelectField
        name={name}
        label={label}
        required={required}
        hint={hint}
        aria-busy={loading || undefined}
        disabled={disabled || loading || Boolean(resource.error)}
      >
        <option value="">
          {loading
            ? loadingLabel || 'Loading…'
            : placeholder || (required ? 'Choose an option' : 'Not set')}
        </option>
        {selectedValue &&
          !items.some(
            (item) => String(item.id || item._id) === String(selectedValue),
          ) && (
            <option value={selectedValue}>
              {selectedLabel || 'Current selection'} (saved)
            </option>
          )}
        {items.map((item) => (
          <option key={item.id || item._id} value={item.id || item._id}>
            {item.label || item.name}
          </option>
        ))}
      </FormSelectField>
    </div>
  )
}

/** A value that can't be changed here, laid out like the fields around it. */
function FixedValue({ label, value, hint }) {
  const id = useId()
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className="custom-product-form-fixed min-w-0"
    >
      <span id={`${id}-label`} className={theme.label}>{label}</span>
      <p className="custom-product-form-fixed-value">
        <Lock size={14} aria-hidden="true" />
        <span>{value}</span>
      </p>
      {hint ? (
        <p className="mt-xs text-xs leading-relaxed text-text-muted">{hint}</p>
      ) : null}
    </div>
  )
}

/** Shared add/edit fields — must render inside AppFormProvider. */
export function CustomProductFormFields({
  productsBase,
  product = null,
  disabled = false,
  autoFocusName = false,
  supplierSelectedLabel,
  categorySelectedLabel,
  onAddSupplier,
  imageField,
}) {
  const isEdit = Boolean(product)

  return (
    <div className="custom-product-form-fields">
      <div className="custom-product-form-overview">
        <ProductFormSection title="Product details">
          {/* Two even columns: name and supplier, then item code and category. */}
          <div className="custom-product-form-details">
            <FormTextField
              name="name"
              label="Product name"
              required
              maxLength={160}
              autoFocus={autoFocusName}
              disabled={disabled}
              placeholder="e.g. Classic polo"
            />
            {isEdit ? (
              <FixedValue
                label="Supplier"
                value={product.supplier?.name || 'Supplier unavailable'}
                hint="To change the supplier, make a copy of this product."
              />
            ) : (
              <div className="custom-product-form-supplier">
                <OptionsSelect
                  name="supplierId"
                  path={customProductPaths.supplierOptions(productsBase)}
                  label="Supplier"
                  required
                  disabled={disabled}
                  selectedLabel={supplierSelectedLabel}
                  placeholder="Choose a supplier"
                  loadingLabel="Loading suppliers…"
                />
                {onAddSupplier ? (
                  <Action
                    type="button"
                    variant="text-button"
                    disabled={disabled}
                    onClick={onAddSupplier}
                    className="custom-product-form-add-supplier"
                  >
                    <Plus size={14} aria-hidden="true" />
                    New supplier
                  </Action>
                ) : null}
              </div>
            )}
            <FormTextField
              name="supplierItemCode"
              label="Supplier item code"
              hint="Type it exactly as the supplier writes it. A code can only be used once."
              maxLength={120}
              disabled={disabled}
              placeholder="e.g. 001-Ab"
            />
            <OptionsSelect
              name="categoryId"
              path={customProductPaths.categoryOptions(productsBase)}
              label="Product category"
              disabled={disabled}
              selectedLabel={categorySelectedLabel}
              loadingLabel="Loading categories…"
            />
          </div>
        </ProductFormSection>
        {imageField}
      </div>

      <ProductFormSection title="Notes (optional)">
        <div className="custom-product-form-grid custom-product-form-notes">
          <FormTextEditor
            name="description"
            label="Description"
            disabled={disabled}
            rows={4}
            placeholder="Short public-facing description"
          />
          <FormTextEditor
            name="privateNotes"
            label="Private notes"
            hint="Only your team sees these. Clients never do."
            disabled={disabled}
            rows={4}
            placeholder="Internal notes for your team"
          />
        </div>
      </ProductFormSection>
    </div>
  )
}
