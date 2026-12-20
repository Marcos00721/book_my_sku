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

// The typed email, settled. Only a complete-looking address is checked.
function useEmailSearch() {
  const email = useWatch({ name: 'email' }) || ''
  const settled = useDebouncedValue(cleanPlainText(email).trim().toLocaleLowerCase(), 500)
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settled) && settled.length <= 80 ? settled : ''
}

/**
 * Warns when the same request may already be a lead: a company whose name starts the same
 * way, or the same email address. Search also matches contact names and emails, so every
 * reply is checked again here and an older reply never misleads.
 */
export function LeadDuplicateHint() {
  const workspace = useWorkspace()
  const company = useCompanySearch()
  const email = useEmailSearch()
  const allowed = workspace.can('inquiries.view')
  const byCompany = useResource(allowed && company.length >= 3 ? queryPath(`${workspace.base}/inquiries`, { search: company, limit: 10 }) : null)
  const byEmail = useResource(allowed && email ? queryPath(`${workspace.base}/inquiries`, { search: email, limit: 5 }) : null)
  const typed = company.toLocaleLowerCase()
  const found = new Map()
  for (const lead of company.length >= 3 ? byCompany.data?.items || [] : []) {
    if (String(acceptedLead(lead).companyName || '').toLocaleLowerCase().startsWith(typed)) found.set(lead._id, { lead, sameEmail: false })
  }
  for (const lead of email ? byEmail.data?.items || [] : []) {
    if (String(acceptedLead(lead).email || '').toLocaleLowerCase() === email) found.set(lead._id, { lead, sameEmail: true })
  }
  const matches = [...found.values()].slice(0, 3)
  if (!matches.length) return null
  return (
    <div className="lead-form-hint" role="status">
      <Info size={16} aria-hidden="true" />
      <div>
        <strong>{matches.length === 1 ? 'This lead may already exist' : 'These leads may already exist'}</strong>
        <ul>
          {matches.map(({ lead, sameEmail }) => (
            <li key={lead._id}>
              {acceptedLead(lead).companyName || 'Unnamed company'} · {leadStages[lead.stage]?.label || 'Unknown'} · added {dateLabel(lead.createdAt)}
              {sameEmail && <span className="lead-form-hint-tag"> · same email</span>}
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
