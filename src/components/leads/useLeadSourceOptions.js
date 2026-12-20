import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'

/** Can this member see the workspace's lead sources (Trade show, Referral…)? */
export function canSeeLeadSources(workspace) {
  return workspace.can('master_data.view')
}

/** Can this member add or change lead sources? The owner, or anyone given Reference lists → Edit. */
export function canManageLeadSources(workspace) {
  return (workspace.owner || workspace.can('master_data.edit')) && workspace.writesAllowed
}

/** The active lead sources, in the order the team set. Pass `enabled: false` to skip loading. */
export function useLeadSourceOptions(enabled = true) {
  const workspace = useWorkspace()
  return useResource(enabled && canSeeLeadSources(workspace)
    ? queryPath(`${workspace.base}/master-data/lead_source`, { status: 'active', limit: 50 })
    : null)
}
