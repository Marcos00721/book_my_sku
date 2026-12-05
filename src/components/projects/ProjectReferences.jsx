import { memberLabel } from '../../utils/format'
import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { TextLink } from '../common/TextLink'

export function ProjectClient({ clientId }) {
  const workspace = useWorkspace()
  const resource = useResource(clientId && workspace.can('clients.view') ? `${workspace.base}/clients/${clientId}` : null)
  if (!workspace.can('clients.view')) return <span className="muted">Client access required</span>
  if (resource.loading) return <span className="muted">Loading client…</span>
  if (!resource.data) return <span className="muted">Saved client unavailable</span>
  return <TextLink to={`/app/clients/${clientId}`} className="project-client-name">
    {resource.data.name}{resource.data.status === 'archived' ? ' (archived)' : ''}
  </TextLink>
}

export function ProjectMember({ actorId, options = [] }) {
  if (!actorId) return <span className="muted">Not assigned</span>
  const actor = options.find(option => option.actorId === actorId)
  return <span className="project-member" title={memberLabel(actor, 'Saved member')}>{memberLabel(actor, 'Saved member')}</span>
}
