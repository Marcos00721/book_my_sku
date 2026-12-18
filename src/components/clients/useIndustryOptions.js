import { useResource } from '../../hooks/useResource'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { queryPath } from '../../services/workspace'

/** The workspace's industry choices for clients. Off when `enabled` is false. */
export function useIndustryOptions(enabled = true) {
  const workspace = useWorkspace()
  return useResource(enabled && workspace.base ? queryPath(`${workspace.base}/clients/industry-options`, { limit: 50 }) : null)
}
