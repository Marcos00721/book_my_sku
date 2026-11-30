import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useSageAction } from '../../hooks/useSageAction'
import { sageCapabilities, sagePath, sageRead } from '../../services/sage'
import { Action, ErrorNotice, Field, Status } from '../workspace/Elements'

export function SageOperation({ initial, operationId }) {
  const workspace = useWorkspace()
  const id = initial?.id || operationId
  const path = id && /^[a-f0-9]{24}$/.test(id) ? sagePath(workspace.base, `/operations/${id}`) : null
  const resource = useResource(path, { load: sageRead })
  const action = useSageAction({ idempotent: false })
  const operation = resource.data || (!resource.error && initial)
  const capability = sageCapabilities(workspace)
  const canRetry = operation?.images?.some(image => image.state !== 'applied') && workspace.canWrite('products.edit') && (operation.kind === 'refresh' ? capability.refresh : capability.import)
  return <section className="sage-section sage-stack"><h3>Import progress</h3>
    <ErrorNotice error={resource.error || action.error} />
    {operation && <><Status value={operation.state} />
      {operation.images?.map(image => <p key={image.index}>Image {image.index + 1}: {image.state === 'applied' ? 'Ready to associate' : image.state}</p>)}
      {operation.images?.length > 0 && <p>Ready images can be associated in product setup or the Images tab.</p>}
      <div className="actions"><Action variant="secondary" disabled={action.pending || resource.loading} onClick={resource.reload}>Refresh import status</Action>
        {canRetry && <Action disabled={action.pending || action.error?.code === 'SAGE_MEDIA_RETRY_LIMIT'} onClick={async () => {
          const next = await action.run(`${path}/retry-images`, {})
          if (next) resource.accept(next)
        }}>{action.pending ? 'Retrieving images…' : 'Retrieve or retry images'}</Action>}
      </div></>}
    {!initial && !operation && !resource.loading && !resource.error && <Field label="Import status" value="Unavailable" disabled />}
  </section>
}
