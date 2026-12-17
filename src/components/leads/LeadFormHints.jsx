import { useWatch } from 'react-hook-form'
import { Building2, Info } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { queryPath } from '../../services/workspace'
import { acceptedLead, leadStages } from '../../services/leads'
import { dateLabel } from '../../utils/format'
import { cleanPlainText } from '../../utils/plainText'
import { Action } from '../workspace/Elements'

// The typed company name, settled and cut to what the list search accepts.
function useCompanySearch() {
  const companyName = useWatch({ name: 'companyName' }) || ''
  return useDebouncedValue(cleanPlainText(companyName).trim().slice(0, 80), 500)
}

/** Warns when leads for a company with the same start already exist, so it is not added twice. */
export function LeadDuplicateHint() {
  const workspace = useWorkspace()
  const search = useCompanySearch()
  const enabled = workspace.can('inquiries.view') && search.length >= 3
  const resource = useResource(enabled ? queryPath(`${workspace.base}/inquiries`, { search, limit: 3 }) : null)
  const typed = search.toLocaleLowerCase()
  // The server matches the start of the name; check again so an older reply never misleads.
  const matches = (enabled ? resource.data?.items || [] : [])
    .filter(lead => String(acceptedLead(lead).companyName || '').toLocaleLowerCase().startsWith(typed))
  if (!matches.length) return null
  return (
    <div className="lead-form-hint" role="status">
      <Info size={16} aria-hidden="true" />
      <div>
        <strong>{matches.length === 1 ? 'A lead for a similar company already exists' : 'Leads for similar companies already exist'}</strong>
        <ul>
          {matches.map(lead => (
            <li key={lead._id}>
              {acceptedLead(lead).companyName || 'Unnamed company'} · {leadStages[lead.stage]?.label || 'Unknown'} · added {dateLabel(lead.createdAt)}
            </li>
          ))}
        </ul>
        <p>Check it in Leads before adding the same request again.</p>
      </div>
    </div>
  )
}

/** Offers to link an existing client whose name matches, instead of creating a duplicate. */
export function LeadClientMatch({ clientId, onLink }) {
  const workspace = useWorkspace()
  const search = useCompanySearch()
  const enabled = !clientId && workspace.can('clients.view') && search.length >= 2
  const resource = useResource(enabled ? queryPath(`${workspace.base}/clients`, { state: 'active', search, limit: 3 }) : null)
  const typed = search.toLocaleLowerCase()
  const matches = (enabled ? resource.data?.items || [] : []).filter(client => {
    const name = String(client.name || '').toLocaleLowerCase()
    return name && (name.startsWith(typed) || typed.startsWith(name))
  }).slice(0, 2)
  if (!matches.length) return null
  return (
    <div className="lead-form-hint lead-form-hint--action">
      <Building2 size={16} aria-hidden="true" />
      <div>
        <strong>Already a client?</strong>
        <p>Link this lead to the existing client instead of creating a new one.</p>
        <div className="lead-form-hint-actions">
          {matches.map(client => (
            <Action key={client._id || client.id} variant="secondary" onClick={() => onLink(client)}>
              Link {client.name}
            </Action>
          ))}
        </div>
      </div>
    </div>
  )
}
