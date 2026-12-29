import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { identityKey, useSendingIdentities } from '../../hooks/useSendingIdentities'
import { forgetEmailDrafts, prepareEmailDrafts } from '../../api/projects'
import { ApiError } from '../../services/api'
import { draftPath, mailError } from '../../services/mail'
import { readData } from '../../services/workspace'
import { Action, ErrorNotice } from '../workspace/Elements'
import { EmailComposeDialog } from './EmailComposeDialog'
import { EmailReviewDialog } from './EmailReviewDialog'
import { SentNotice } from './SentNotice'
import '../../styles/mail.css'

/**
 * "Email …" for an issued invoice or purchase order. One request to the server fills a
 * private draft: who it goes to, the text from the company's template and the PDF. It opens
 * ready to send; the user changes what they like and presses Send. Nothing goes out before that.
 *   project  { reference, name }
 *   request  { kind: 'invoice', invoiceId } | { kind: 'purchase_order', poIds }
 */
export function DocumentEmailButton({ project, request, label, variant = 'secondary' }) {
  const workspace = useWorkspace()
  // The mail accounts are read only once the button is used, not for every row of a list.
  const [started, setStarted] = useState(0)
  if (!workspace.canWrite('mail.add')) return null
  return started
    ? <EmailFlow key={started} project={project} request={request} label={label} variant={variant} again={() => setStarted(value => value + 1)} />
    : <Action variant={variant} onClick={() => setStarted(1)}><Mail size={15} aria-hidden="true" />{label}</Action>
}

function EmailFlow({ project, request, label, variant, again }) {
  const workspace = useWorkspace()
  const identities = useSendingIdentities()
  const [step, setStep] = useState({ name: 'preparing' }) // preparing | compose | review | problem | idle
  const [error, setError] = useState(null)
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(null) // { draftId, outboundId }
  const asked = useRef(null)
  // Sending also needs edit access to the project the email belongs to.
  const canSend = workspace.canWrite('projects.edit')

  useEffect(() => {
    if (identities.loading || asked.current) return
    // With several addresses the first one is proposed; "From" can be changed before sending.
    // With one, or none known on this device, the server uses the person's only address.
    const first = identities.items.length > 1 ? identities.items[0] : null
    const body = first ? {
      ...request,
      sender: { connectionId: first.connection.id, senderId: first.sender.id, connectionEpoch: first.connection.epoch, senderRevision: first.sender.revision },
    } : request
    asked.current = body
    prepareEmailDrafts(workspace.base, project.reference, body).then(data => {
      const ready = (data.drafts || []).find(entry => entry.draft)
      if (!ready) return setStep({ name: 'problem', text: problemText((data.drafts || [])[0]?.code) })
      // The compose window needs the "From" account on this device; without it the draft is
      // shown as it is, ready to confirm.
      const known = identities.items.some(item => identityKey(item) === `${ready.draft.connectionId}:${ready.draft.senderId}`)
      return setStep({ name: known ? 'compose' : 'review', draft: ready.draft })
    }).catch(failure => {
      if (failure.code === 'MAIL_SENDER_REQUIRED') return setStep({ name: 'problem', account: true })
      return setError(friendly(failure))
    })
  }, [identities.loading, identities.items, request, project.reference, workspace.base])

  const forget = () => forgetEmailDrafts(workspace.base, project.reference, asked.current)

  async function undone({ draftId }) {
    setSent(null)
    setNote('Sending undone.')
    try {
      setStep({ name: 'compose', draft: await readData(draftPath(workspace.base, draftId)) })
    } catch {
      /* The draft is in the project's Email tab. */
    }
  }

  const busy = step.name === 'preparing' && !error
  return <>
    <Action variant={variant} disabled={busy || step.name === 'compose' || step.name === 'review'} onClick={again}>
      <Mail size={15} aria-hidden="true" />{busy ? 'Preparing the email…' : label}
    </Action>
    {sent && <SentNotice key={sent.outboundId} sent={sent} undone={undone} close={() => setSent(null)} />}
    {note && !sent && <p className="mail-document-email muted" role="status">{note}</p>}
    {step.name === 'problem' && <p className="mail-document-email field-error" role="alert">
      {step.account
        ? <>You haven’t connected an email account yet. Connect one in <Link to="/app/integrations/email">Integrations → Email</Link>, then try again.</>
        : step.text}
    </p>}
    <ErrorNotice error={error} />

    {step.name === 'compose' && <EmailComposeDialog project={project} draft={step.draft} identities={identities} quoteActive={null} contact={null}
      canSend={canSend} close={() => setStep({ name: 'idle' })}
      saved={() => { setStep({ name: 'idle' }); setNote('Draft saved. You’ll find it in the Email tab.') }}
      drafted={() => {}}
      sent={email => { forget(); setStep({ name: 'idle' }); setNote(''); setSent(email) }} />}
    {step.name === 'review' && <EmailReviewDialog draft={step.draft} close={() => setStep({ name: 'idle' })}
      confirmed={didSend => {
        forget()
        setStep({ name: 'idle' })
        setNote(didSend ? 'Email sent. Its status is in the Email tab.' : 'Email confirmed without sending.')
      }} />}
  </>
}

// Why a document got no draft, in the user's words.
function problemText(code = '') {
  if (code.startsWith('SUPPLIER_')) return 'This supplier has no main contact with an email address. Choose one on the supplier page, then try again.'
  if (code === 'MAIL_DRAFT_RECIPIENT_REQUIRED') return 'The client contact on this document has no email address. Add one, then try again.'
  if (code === 'MAIL_DRAFT_SOURCE_CHANGED') return 'The document, client or contact changed. Check it, then try again.'
  if (code === 'MAIL_SENDER_UNAVAILABLE') return 'Your email account changed. Try again.'
  if (code === 'MAIL_DRAFT_FACT_UNAVAILABLE') return 'The email text needs a value that isn’t certain yet, such as an amount. Try again in a moment.'
  if (code === 'PO_PDF_NOT_READY' || code.startsWith('PDF_')) return 'The PDF isn’t ready yet. Finish the PDF, then try again.'
  return `The email couldn’t be prepared${code ? ` (${code})` : ''}. Please try again.`
}

const requestMessages = {
  MAIL_SENDER_SELECTION_REQUIRED: 'You have more than one email address to send from. Open Integrations → Email on this device once, then try again.',
  MASTER_DATA_SEED_SUPPORT_REQUIRED: 'Your company’s email template needs attention. Please contact support.',
  COST_OWNER_REQUIRED: 'Only the workspace owner can email purchase orders: the PDF shows cost prices.',
  INVOICE_ACCESS_DENIED: 'You need edit access to invoices to email one.',
  IDEMPOTENCY_CONFLICT: 'This email was already started with other details. Try again.',
}

function friendly(error) {
  const text = requestMessages[error.code]
  if (!text) return mailError(error)
  return new ApiError(text, { status: error.status, code: error.code, requestId: error.requestId })
}
