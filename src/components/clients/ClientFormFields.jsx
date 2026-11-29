import { Link } from 'react-router-dom'
import { useWatch } from 'react-hook-form'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { queryPath } from '../../services/workspace'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { ErrorNotice, Loading } from '../workspace/Elements'

function IndustryField({ path, disabled }) {
  const resource = useResource(queryPath(path, { limit: 50 }))
  const items = resource.data?.items || []
  const industryId = useWatch({ name: 'industryId' }) || ''

  return (
    <>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      {resource.loading && !items.length ? (
        <Loading variant="field" label="Loading industries…" />
      ) : (
        <FormSelectField
          name="industryId"
          label="Industry"
          disabled={disabled || Boolean(resource.error)}
        >
          <option value="">Select industry</option>
          {industryId &&
            !items.some(
              (item) => String(item.id || item._id) === String(industryId),
            ) && <option value={industryId}>Current selection</option>}
          {items.map((item) => (
            <option key={item.id || item._id} value={item.id || item._id}>
              {item.label || item.name}
            </option>
          ))}
        </FormSelectField>
      )}
    </>
  )
}

function ClientDuplicateHints() {
  const workspace = useWorkspace()
  const name = useWatch({ name: 'name' }) || ''
  const trimmed = name.trim()
  const debouncedName = useDebouncedValue(trimmed, 400)
  const waiting = Boolean(trimmed) && trimmed !== debouncedName
  const resource = useResource(
    debouncedName
      ? queryPath(`${workspace.base}/clients/duplicate-candidates`, {
          name: debouncedName,
        })
      : null,
  )
  const matches = resource.data?.items || []
  if (!trimmed) return null
  if (waiting || resource.loading) {
    return (
      <p className="client-form-hint muted">Checking for similar clients…</p>
    )
  }
  if (resource.error) {
    return (
      <p className="client-form-hint muted">
        Could not check for duplicates. You can still save.
      </p>
    )
  }
  if (!matches.length) return null
  return (
    <aside className="client-form-duplicates" aria-label="Possible duplicates">
      <p className="client-form-duplicates-title">Similar clients found</p>
      <ul>
        {matches.map((item) => {
          const id = item.id || item._id
          const label = [item.name, item.clientCode, item.accountLabel]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={id}>
              <Link className="app-link" to={`/app/clients/${id}`}>
                {label || 'Open client'}
              </Link>
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

/** Shared add/edit fields — must render inside AppFormProvider / FormProvider. */
export function ClientFormFields({ disabled = false, autoFocusName = false, layout = 'dialog' }) {
  const workspace = useWorkspace()
  const isPage = layout === 'page'

  return (
    <div className={`client-form-fields${isPage ? ' client-form-fields--page' : ''}`}>
      {isPage && (
        <header className="client-edit-section-heading">
          <h2>Company details</h2>
          <p>Keep the company profile up to date. Only the client name is required.</p>
        </header>
      )}
      <fieldset className="form-grid client-profile-fields" disabled={disabled}>
        <div className="client-form-name">
          <FormTextField
            name="name"
            label="Client name"
            required
            maxLength={160}
            autoFocus={autoFocusName}
          />
          <ClientDuplicateHints />
        </div>
        <FormTextField
          name="accountLabel"
          label="Account label"
          maxLength={120}
        />
        <FormTextField
          name="website"
          label="Website"
          type="url"
          maxLength={300}
          placeholder="https://example.com"
        />
        <div>
          <IndustryField
            path={`${workspace.base}/clients/industry-options`}
          />
        </div>
      </fieldset>
      <FormTextEditor
        name="notesHtml"
        label="Notes"
        className={isPage ? 'client-edit-notes' : ''}
        hint={isPage ? 'Add useful context and preferences for your team.' : undefined}
        basicFormatting
        maxLength={0}
        maxBytes={16384}
        rows={5}
        placeholder="Write a note…"
        readOnly={disabled}
      />
    </div>
  )
}
