import { useEffect, useState } from 'react'
import { RefreshCw, XCircle } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { cancelRequest, mailError, outboundPath } from '../../services/mail'
import { dateLabel } from '../../utils/format'
import { askConfirm } from '../common/confirm'
import { Badge } from '../common/Badge'
import { Action, ErrorNotice } from '../workspace/Elements'

const IN_PROGRESS = ['awaiting_submission', 'leased', 'submitting']
const POLL_MS = 4000
const POLL_FOR_MS = 2 * 60 * 1000

function describe(state, dispatch) {
  switch (state) {
    case 'awaiting_submission':
      return dispatch
        ? { label: 'Waiting to send', tone: 'info', detail: 'Waiting for the sending service to pick it up.' }
        : { label: 'Confirmed · not sent', tone: 'default', detail: 'Recorded without sending. It won’t be sent; edit the draft to send a new version.' }
    case 'leased':
    case 'submitting':
      return { label: 'Sending…', tone: 'info', detail: 'Handing the email to the mail provider.' }
    case 'accepted':
      return { label: 'Sent', tone: 'success', detail: 'Accepted by the mail provider. Delivery to the inbox isn’t tracked.' }
    case 'rejected':
      return { label: 'Rejected', tone: 'danger', detail: 'The mail provider refused this email. Check the recipients and account, then edit and send a new version.' }
    case 'uncertain':
      return { label: 'Result unknown', tone: 'warning', detail: 'We can’t tell whether this email went out. Don’t send it again until you’ve checked your Outlook Sent Items.' }
    case 'not_submitted':
      return { label: 'Not sent', tone: 'warning', detail: 'This email wasn’t sent. Edit the draft to try again.' }
    case 'cancelled':
      return { label: 'Cancelled', tone: 'default', detail: 'Cancelled before sending.' }
    default:
      return { label: 'Unknown', tone: 'default', detail: '' }
  }
}

/** Status of one confirmed email. Never offers Send again. */
export function SendStatus({ send }) {
  const workspace = useWorkspace()
  const resource = useResource(outboundPath(workspace.base, send.id), { retainDataOnError: true })
  const cancel = useMutation()
  const [pollUntil] = useState(() => Date.now() + POLL_FOR_MS)
  const status = resource.data
  const { reload } = resource

  useEffect(() => {
    if (!status || !send.dispatch || !IN_PROGRESS.includes(status.submissionState) || Date.now() > pollUntil) return
    const timer = setTimeout(reload, POLL_MS)
    return () => clearTimeout(timer)
  }, [status, send.dispatch, pollUntil, reload])

  async function cancelSend() {
    const ok = await askConfirm({
      title: 'Cancel this email?',
      message: 'It won’t be sent. To send it later, edit the draft and review it again.',
      confirmLabel: 'Cancel email',
      cancelLabel: 'Keep it',
      tone: 'danger',
    })
    if (!ok) return
    const result = await cancel.run(...cancelRequest(workspace.base, status))
    if (result || cancel.error) reload()
  }

  const info = describe(status?.submissionState, send.dispatch)
  return <div className="mail-send-status">
    <div className="mail-send-status-head">
      <Badge tone={status ? info.tone : 'default'}>{status ? info.label : resource.loading ? 'Checking…' : 'Status unavailable'}</Badge>
      <span className="muted">{send.dispatch ? 'Sent' : 'Confirmed'} {dateLabel(send.at)} · version {send.draftRevision}</span>
      <Action variant="text-button" onClick={reload} aria-label="Refresh status"><RefreshCw size={14} aria-hidden="true" /></Action>
      {status?.canCancel && <Action variant="text-button" disabled={cancel.pending} onClick={cancelSend}>
        <XCircle size={15} aria-hidden="true" />{cancel.pending ? 'Cancelling…' : 'Cancel'}
      </Action>}
    </div>
    {status && info.detail && <p className="muted mail-hint">{info.detail}</p>}
    <ErrorNotice error={mailError(resource.error)} />
    <ErrorNotice error={mailError(cancel.error)} />
  </div>
}
