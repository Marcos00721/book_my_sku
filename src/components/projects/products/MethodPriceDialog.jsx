import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useResource } from '../../../hooks/useResource'
import { MatrixEditor } from '../../decorationMatrices/MatrixEditor'
import { Dialog, ErrorNotice, ListSkeleton } from '../../workspace/Elements'

/**
 * The price list of a logo method, opened from a project. Without a `matrixId` it makes a
 * new one. Saving also makes the prices ready to use, so the user can go straight on.
 */
export function MethodPriceDialog({ matrixId, intro, close, saved }) {
  const workspace = useWorkspace()
  const base = `${workspace.base}/decoration-matrices`
  const matrix = useResource(matrixId ? `${base}/${matrixId}` : null)
  if (matrixId && !matrix.data) {
    return <Dialog title="Logo price" close={close}>
      {matrix.error ? <ErrorNotice error={matrix.error} retry={matrix.reload} /> : <ListSkeleton variant="list" label="Loading the prices…" />}
    </Dialog>
  }
  return <MatrixEditor publish base={base} matrix={matrix.data || null} intro={intro} close={close} saved={saved} />
}
