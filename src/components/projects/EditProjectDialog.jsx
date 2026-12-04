import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { projectPath } from '../../api/projects'
import { Dialog, ErrorNotice, Loading } from '../workspace/Elements'
import { ProjectForm } from './ProjectForm'

// Opens the edit form from the project list. List rows don't carry every
// field (like the revision), so we read the full project first.
export function EditProjectDialog({ reference, close, saved }) {
  const workspace = useWorkspace()
  const resource = useResource(projectPath(workspace.base, reference))

  if (resource.data) return <ProjectForm project={resource.data} close={close} saved={saved} />

  return <Dialog title="Edit project" description={reference} close={close}>
    {resource.loading
      ? <Loading label="Loading project…" />
      : <ErrorNotice error={resource.error} retry={resource.reload} />}
  </Dialog>
}
