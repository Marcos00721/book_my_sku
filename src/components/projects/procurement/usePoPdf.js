import { useState } from 'react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { downloadPoPdf, preparePoDocuments, readPoDocuments, readPoPrintViews } from '../../../api/projects'
import { saveFile } from '../../../utils/saveFile'

/**
 * Downloads a purchase order's PDF. Issuing a PO prepares it, so it is usually there already:
 * one request finds it. Otherwise it is made (or finished) first. Withdrawn POs get a
 * "historical" copy.
 */
export function usePoPdf(reference, orderId, po) {
  const workspace = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function download() {
    const selection = po.status === 'withdrawn' ? 'historical' : 'current'
    const fallbackName = `${po.documentNumber}.pdf`
    setBusy(true)
    setError(null)
    try {
      const stored = await readPoDocuments(workspace.base, reference, orderId, [po.id]).catch(() => null)
      const ready = (stored?.poDocuments || []).find(item => item.selection === selection && item.readiness === 'ready' && item.downloadPath)
      if (ready) return saveFile(await downloadPoPdf(ready.downloadPath), ready.filename || fallbackName)

      const views = await readPoPrintViews(workspace.base, reference, orderId, [po.id])
      const view = views.documentViews[0]
      const request = { poId: po.id, expectedPayloadHash: view.payloadHash, expectedHtmlSha256: view.htmlSha256, selection }
      let manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      // An interrupted render can be retried once, explicitly naming the artifact.
      if (manifest.readiness !== 'ready' && manifest.retryAllowed) {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId,
          [{ ...request, retry: { artifactId: manifest.artifactId, expectedArtifactRevision: manifest.artifactRevision } }])).documents[0]
      } else if (manifest.readiness === 'recover_exact_bytes') {
        manifest = (await preparePoDocuments(workspace.base, reference, orderId, [request])).documents[0]
      }
      if (manifest.readiness !== 'ready' || !manifest.downloadPath) throw new Error('The PDF isn’t ready yet. Please try again in a minute.')
      return saveFile(await downloadPoPdf(manifest.downloadPath), manifest.filename || fallbackName)
    } catch (problem) {
      return setError(problem)
    } finally {
      setBusy(false)
    }
  }

  return { download, busy, error }
}
