import { useEffect } from 'react'
import { CheckCircle2, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { cancelRequest, mailError, outboundPath } from '../../services/mail'

const UNDO_FOR_MS = 10000

/**
 * "Email sent" with Undo. Undo cancels the email while the sending service hasn't
 * picked it up yet; the server says whether that is still possible (`canCancel`).
 */
export function SentNotice({ sent, undone, close }) {
  const workspace = useWorkspace()
  const status = useResource(outboundPath(workspace.base, sent.outboundId))
  const cancel = useMutation()
  const waiting = cancel.pending || Boolean(cancel.error)

  useEffect(() => {
    if (waiting) return
    const timer = setTimeout(close, UNDO_FOR_MS)
    return () => clearTimeout(timer)
  }, [waiting, close])

  async function undo() {
    const result = await cancel.run(...cancelRequest(workspace.base, status.data))
    if (result) undone(sent)
  }

  const canUndo = Boolean(status.data?.canCancel) && (!cancel.error || cancel.uncertain)
  return <div className="project-success mail-sent-notice" role="status">
    <CheckCircle2 size={18} aria-hidden="true" />
    <span>{cancel.error ? mailError(cancel.error).message : 'Email sent.'}</span>
    {canUndo && <button type="button" className="mail-undo" disabled={cancel.pending} onClick={undo}>
      {cancel.pending ? 'Undoing…' : cancel.uncertain ? 'Retry' : 'Undo'}
    </button>}
    <button type="button" onClick={close} aria-label="Dismiss message"><X size={16} aria-hidden="true" /></button>
  </div>
}
