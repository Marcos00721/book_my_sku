import { useWatch } from 'react-hook-form'
import { Info } from 'lucide-react'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { queryPath } from '../../services/workspace'
import { TextLink } from '../common/TextLink'
import { FormSelectField } from '../forms/FormSelectField'
import { FormTextField } from '../forms/FormTextField'
import { FormTextEditor } from '../forms/FormTextEditor'
import { ErrorNotice, Loading } from '../workspace/Elements'
import { useIndustryOptions } from './useIndustryOptions'

function IndustryField({ disabled }) {
  const resource = useIndustryOptions()
  const items = resource.data?.items || []
  const industryId = useWatch({ name: 'industryId' }) || ''

  if (resource.loading && !items.length) return <Loading variant="field" label="Loading industries…" />
  return (
    <div>
      <ErrorNotice error={resource.error} retry={resource.reload} />
      <FormSelectField name="industryId" label="Industry" disabled={disabled || Boolean(resource.error)}>
        <option value="">Not set</option>
        {industryId && !items.some(item => String(item.id || item._id) === String(industryId)) && (
          <option value={industryId}>Current industry</option>
        )}
        {items.map(item => (
          <option key={item.id || item._id} value={item.id || item._id}>{item.label || item.name}</option>
        ))}
      </FormSelectField>
    </div>
  )
}

// Similar names already in the workspace, so nobody adds the same company twice.
function ClientDuplicateHints({ excludeId }) {
  const workspace = useWorkspace()
  const name = useWatch({ name: 'name' }) || ''
  const trimmed = name.trim()
  const debouncedName = useDebouncedValue(trimmed, 400)
  const waiting = Boolean(trimmed) && trimmed !== debouncedName
  const resource = useResource(debouncedName
    ? queryPath(`${workspace.base}/clients/duplicate-candidates`, { name: debouncedName })
    : null)
  const matches = (resource.data?.items || []).filter(item => (item.id || item._id) !== excludeId)
  if (!trimmed) return null
  if (waiting || resource.loading) return <p className="client-form-hint muted">Checking for similar clients…</p>
  if (resource.error) return <p className="client-form-hint muted">Could not check for similar clients. You can still save.</p>
  if (!matches.length) return null
  return (
    <aside className="client-form-duplicates" aria-label="Possible duplicates">
      <Info size={16} aria-hidden="true" />
      <div>
        <p className="client-form-duplicates-title">Already in your clients?</p>
        <ul>
          {matches.map(item => {
            const id = item.id || item._id
            return (
              <li key={id}>
                <TextLink to={`/app/clients/${id}`} target="_blank" rel="noreferrer">
                  {[item.name, item.clientCode].filter(Boolean).join(' · ') || 'Open client'}
                </TextLink>
              </li>
            )
          })}
        </ul>
      </div>
    </aside>
  )
}

/** Name, industry, website and label. Must render inside an AppFormProvider. */
export function ClientCompanyFields({ disabled = false, clientId }) {
  return (
    <div className="form-grid client-company-fields">
      <div className="client-form-name">
        <FormTextField name="name" label="Client name" required maxLength={160} disabled={disabled}
          placeholder="Company or organization name" autoComplete="organization" />
        <ClientDuplicateHints excludeId={clientId} />
      </div>
      <IndustryField disabled={disabled} />
      <FormTextField name="website" label="Website" maxLength={300} disabled={disabled} placeholder="acme.com" inputMode="url" />
      <FormTextField name="accountLabel" label="Account label" maxLength={120} disabled={disabled}
        placeholder="e.g. Key account" hint="Optional tag your team uses." />
    </div>
  )
}

export function ClientNotesField({ disabled = false, rows = 5 }) {
  return (
    <FormTextEditor
      name="notesHtml"
      label="Notes"
      hint="Preferences and anything your team should know. Only your team sees these."
      rows={rows}
      placeholder="e.g. Prefers navy and white. Always send a proof first."
      readOnly={disabled}
    />
  )
}
