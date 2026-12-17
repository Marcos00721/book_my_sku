import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { queryPath } from '../../services/workspace'

/** Team members who can own a lead. Pass the result to LeadOwnerPicker's `resource` to reuse it. */
export function useLeadOwnerOptions(enabled = true) {
  const workspace = useWorkspace()
  return useResource(enabled ? queryPath(`${workspace.base}/assignment-options`, { purpose: 'inquiry', limit: 50 }) : null)
}
