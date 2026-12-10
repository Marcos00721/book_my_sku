import { useEffect, useRef, useState } from 'react'
import { Download, Info, Send } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { confirmRequest, downloadAttachment, formatRecipients, mailError, rememberSend, reviewRequest } from '../../services/mail'
import { Action, Dialog, ErrorNotice, Loading } from '../workspace/Elements'

/**
 * Exact review before sending. The server freezes the message for 10 minutes and
 * says whether this account may send it (`canSubmit`). Confirming without sending
 * only records the email; it will never go out.
 */
export function EmailReviewDialog({ draft, close, confirmed }) {
  const workspace = useWorkspace()
  const prepare = useMutation()
  const confirm = useMutation()
  const [review, setReview] = useState(null)
  const [mode, setMode] = useState(null) // 'send' | 'record'
  const [now, setNow] = useState(() => Date.now())
  const started = useRef(false)

  async function load() {
    setReview(null)
    const result = await prepare.run(...reviewRequest(workspace.base, draft))
    if (result) setReview(result.data)
  }
  useEffect(() => {
    if (started.current) return
    started.current = true
    void load()
  })
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const secondsLeft = review ? Math.max(0, Math.floor((Date.parse(review.expiresAt) - now) / 1000)) : 0
  const expired = Boolean(review) && secondsLeft === 0
  const busy = prepare.pending || confirm.pending

  async function submit(send) {
    setMode(send ? 'send' : 'record')
    const result = await confirm.run(...confirmRequest(workspace.base, review, send))
    if (!result) return
    rememberSend(workspace.organization.id, draft.id, {
      id: String(result.data.id),
      draftRevision: draft.revision,
      dispatch: send,
      at: new Date().toISOString(),
    })
    confirmed(send)
  }

  const content = review?.review
  return <Dialog title="Review and send" size="lg" className="mail-review"
    description="This is exactly what will be sent. Check it carefully."
    close={close} locked={busy || confirm.uncertain}>
    {prepare.pending && <Loading label="Preparing the review…" />}
    <ErrorNotice error={mailError(prepare.error)} />
    {prepare.uncertain && <div className="actions"><Action onClick={load}>Retry</Action></div>}

    {content && <div className="mail-form">
      <dl className="mail-review-facts">
        <div><dt>From</dt><dd>{formatRecipients([content.from])}{content.replyTo && <span className="muted"> · replies to {content.replyTo}</span>}</dd></div>
        <div><dt>To</dt><dd>{formatRecipients(content.payload.to)}</dd></div>
        {content.payload.cc.length > 0 && <div><dt>Cc</dt><dd>{formatRecipients(content.payload.cc)}</dd></div>}
        {content.payload.bcc.length > 0 && <div><dt>Bcc</dt><dd>{formatRecipients(content.payload.bcc)}</dd></div>}
        <div><dt>Subject</dt><dd>{content.payload.subject}</dd></div>
      </dl>
      {/* Message text is untrusted: React renders it as plain text, never as HTML. */}
      <pre className="mail-message">{content.payload.text}</pre>
      {(review.attachmentDownloads || []).length > 0 && <ul className="mail-attachments">
        {review.attachmentDownloads.map((item, index) => <li key={item.artifactId}>
          <AttachmentLink path={item.downloadPath} filename={content.payload.attachments[index]?.filename || 'attachment.pdf'} />
        </li>)}
      </ul>}

      <p className={`mail-expiry ${secondsLeft < 60 ? 'is-urgent' : ''}`} role="timer">
        {expired ? 'This review has expired.' : `Confirm within ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}.`}
      </p>
      {!review.canSubmit && !expired && <p className="notice mail-notice"><Info size={16} aria-hidden="true" />
        <span>Sending isn’t switched on for your account, or a recipient isn’t on the approved list. You can confirm the email to record it, but it won’t be sent.</span></p>}

      <ErrorNotice error={mailError(confirm.error)} />
      {confirm.uncertain && <p className="notice">We couldn’t confirm the result. Retry: it’s safe, and the email won’t be sent twice.</p>}
      <div className="dialog-footer">
        <Action variant="secondary" disabled={busy || confirm.uncertain} onClick={close}>Cancel</Action>
        {expired ? <Action onClick={load} disabled={busy}>Review again</Action> : <>
          {!review.canSubmit && <Action variant="secondary" disabled={busy} onClick={() => submit(false)}>
            {confirm.pending && mode === 'record' ? 'Confirming…' : confirm.uncertain && mode === 'record' ? 'Retry' : 'Confirm without sending'}
          </Action>}
          {review.canSubmit && <Action disabled={busy} onClick={() => submit(true)}>
            <Send size={16} aria-hidden="true" />{confirm.pending && mode === 'send' ? 'Sending…' : confirm.uncertain && mode === 'send' ? 'Retry' : 'Send email'}
          </Action>}
        </>}
      </div>
    </div>}
  </Dialog>
}

function AttachmentLink({ path, filename }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function open() {
    setBusy(true)
    setError(null)
    try {
      const blob = await downloadAttachment(path)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy(false)
    }
  }
  return <>
    <Action variant="text-button" disabled={busy} onClick={open}><Download size={15} aria-hidden="true" />{busy ? 'Downloading…' : filename}</Action>
    <ErrorNotice error={mailError(error)} />
  </>
}
