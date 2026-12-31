import { useState } from 'react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { downloadQuotePdf, readQuotePdf, requestQuotePdf } from '../../../api/projects'
import { saveFile } from '../../../utils/saveFile'

/** Downloads the PDF of a shared quote. Making one can take a few seconds, so we ask a few times. */
export function useQuotePdf(reference, issued) {
  const workspace = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function download() {
    setBusy(true)
    setError(null)
    try {
      let artifact = await requestQuotePdf(workspace.base, reference, issued)
      for (let tries = 0; artifact.readiness !== 'ready' && tries < 15; tries += 1) {
        await new Promise(resolve => setTimeout(resolve, 2000))
        artifact = await readQuotePdf(workspace.base, reference, artifact.artifactId)
      }
      if (artifact.readiness !== 'ready') throw new Error('The PDF is still being prepared. Please try again in a minute.')
      saveFile(await downloadQuotePdf(artifact.downloadPath), artifact.filename || 'quote.pdf')
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy(false)
    }
  }

  return { download, busy, error }
}
