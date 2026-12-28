import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Mail, Paperclip, Pencil, Plus, RefreshCw, Send, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useResource } from '../../hooks/useResource'
import { useSendingIdentities } from '../../hooks/useSendingIdentities'
import { customerQuotePath } from '../../api/projects'
import { cancelRequest, draftPath, draftSends, draftsPath, formatRecipients, mailError, outboundPath } from '../../services/mail'
import { readData } from '../../services/workspace'
import { dateLabel } from '../../utils/format'
import { SuccessNotice } from '../projects/SuccessNotice'
import { Action, CursorPager, Empty, ErrorNotice, ListSkeleton } from '../workspace/Elements'
import { EmailComposeDialog } from './EmailComposeDialog'
import { EmailReviewDialog } from './EmailReviewDialog'
import { SendStatus } from './SendStatus'
import '../../styles/mail.css'

const blockerText = {
  source_changed: 'The project changed after this draft was saved. Edit and save the draft to use the latest project.',
  sender_changed: 'The sender address changed. Edit the draft and choose who it’s from.',
  connection_changed: 'The email account was reconnected or changed. Edit the draft and choose who it’s from.',
  sender_unavailable: 'The “From” account is no longer available. Edit the draft and choose another.',
}

/** Project → Email tab: write and send emails linked to this project; drafts are private. */
export function ProjectEmail({ project }) {
  const workspace = useWorkspace()
  const [pages, setPages] = useState([])
  const [version, setVersion] = useState(0)
  const drafts = useResource(draftsPath(workspace.base, project._id, pages.at(-1)))
  const identities = useSendingIdentities()
  const quote = useResource(customerQuotePath(workspace.base, project.reference))
  const contact = useResource(project.contactId && workspace.can('contacts.view')
    ? `${workspace.base}/clients/${project.clientId}/contacts/${project.contactId}` : null)
  const [compose, setCompose] = useState(null) // { draft? }
  const [reviewing, setReviewing] = useState(null) // draft detail
  const [flash, setFlash] = useState('')
  const clearFlash = useCallback(() => setFlash(''), [])
  const [justSent, setJustSent] = useState(null) // { draftId, outboundId }
  const clearSent = useCallback(() => setJustSent(null), [])

  const quoteActive = quote.data?.quote?.status === 'active' && quote.data.issued ? quote.data.quote : null
  const canCreate = workspace.canWrite('mail.add')
  const canEdit = workspace.canWrite('mail.edit')
  // Confirming an email also needs edit access to the project it belongs to.
  const canSend = workspace.canWrite('mail.add') && workspace.canWrite('projects.edit')
  const items = drafts.data?.items || []

  function refresh() {
    drafts.reload()
    identities.reload()
    setVersion((value) => value + 1)
  }

  // Undo worked: the email is a draft again, so open it for more changes as mail apps do.
  async function undone({ draftId }) {
    setJustSent(null)
    setFlash('Sending undone.')
    refresh()
    try {
      const draft = await readData(draftPath(workspace.base, draftId))
      setCompose((current) => current || { draft })
    } catch {
      /* The draft is still in the list below. */
    }
  }

  return <section className="panel mail-project" aria-label="Project email">
    <SuccessNotice message={flash} onClose={clearFlash} />
    {justSent && <SentNotice key={justSent.outboundId} sent={justSent} undone={undone} close={clearSent} />}
    <div className="mail-section-heading">
      <div>
        <h2>Email</h2>
        <p className="muted">Write to the client from your own mailbox. Drafts are private to you.</p>
      </div>
      <div className="actions">
        <Action variant="text-button" onClick={refresh}><RefreshCw size={15} aria-hidden="true" />Refresh</Action>
        {canCreate && <Action disabled={identities.loading || Boolean(compose)} onClick={() => setCompose({})}><Plus size={16} aria-hidden="true" />New email</Action>}
      </div>
    </div>

    {!identities.loading && !identities.error && !identities.items.length && <p className="notice mail-notice">
      <Mail size={16} aria-hidden="true" />
      <span>{identities.accounts ? 'None of your email accounts can send from this device yet.' : 'You haven’t connected an email account.'}{' '}
        Connect Outlook in <Link to="/app/integrations/email">Integrations → Email</Link>.</span>
    </p>}
    <ErrorNotice error={mailError(identities.error)} retry={identities.reload} />
    <ErrorNotice error={mailError(drafts.error)} retry={drafts.reload} />

    {drafts.loading ? <ListSkeleton variant="list" label="Loading emails…" /> : drafts.data && <>
      {items.length
        ? <ul className="mail-draft-list">{items.map((item) => <DraftCard key={`${item.id}:${item.revision}:${version}`} draftId={item.id}
            canEdit={canEdit && !identities.loading} composing={Boolean(compose)} canSend={canSend}
            edit={(draft) => setCompose({ draft })}
            review={(draft) => setReviewing(draft)} />)}</ul>
        : <Empty title="No emails yet" icon={<Mail size={22} aria-hidden="true" />}>
            {quoteActive ? 'Send the client their quote: start a new email and attach the quote PDF.' : 'Start a new email to the client about this project.'}
          </Empty>}
      <CursorPager count={items.length} label="email" pages={pages} setPages={setPages} next={drafts.data.next} />
    </>}

    {compose && <EmailComposeDialog project={project} draft={compose.draft} identities={identities}
      quoteActive={quoteActive} contact={contact.data} canSend={canSend} close={() => setCompose(null)}
      saved={() => {
        setCompose(null)
        setFlash('Draft saved.')
        refresh()
      }}
      drafted={refresh}
      sent={(email) => {
        setCompose(null)
        setFlash('')
        setJustSent(email)
        refresh()
      }} />}
    {reviewing && <EmailReviewDialog draft={reviewing} close={() => setReviewing(null)}
      confirmed={(sent) => {
        setReviewing(null)
        setFlash(sent ? 'Email sent to the outbox. Its status updates below.' : 'Email confirmed without sending.')
        refresh()
      }} />}
  </section>
}

const UNDO_FOR_MS = 10000

/**
 * "Email sent" with Undo. Undo cancels the email while the sending service hasn't
 * picked it up yet; the server says whether that is still possible (`canCancel`).
 */
function SentNotice({ sent, undone, close }) {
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

function DraftCard({ draftId, canEdit, composing, canSend, edit, review }) {
  const workspace = useWorkspace()
  const resource = useResource(draftPath(workspace.base, draftId))
  const draft = resource.data
  const sends = draftSends(workspace.organization.id, draftId).slice().reverse()

  if (resource.loading) return <li className="mail-draft"><span className="muted">Loading email…</span></li>
  if (!draft) return <li className="mail-draft"><ErrorNotice error={mailError(resource.error)} retry={resource.reload} /></li>

  // One draft version can be confirmed once; edit it to send a new version.
  const usedVersion = sends.some((send) => send.draftRevision === draft.revision)
  const blocked = draft.blockers?.length > 0
  const attachments = draft.attachments || []

  return <li className="mail-draft">
    <div className="mail-draft-head">
      <div className="mail-draft-title">
        <h3>{draft.subject}</h3>
        <p className="muted">To {formatRecipients(draft.to)}{draft.cc?.length ? ` · Cc ${formatRecipients(draft.cc)}` : ''}</p>
        <p className="muted">From {draft.from ? formatRecipients([draft.from]) : 'an account that changed'} · saved {dateLabel(draft.updatedAt)}</p>
      </div>
      <div className="actions">
        {canEdit && <Action variant="secondary" disabled={composing} title={composing ? 'Finish or close the email you’re writing first.' : undefined}
          onClick={() => edit(draft)}><Pencil size={15} aria-hidden="true" />Edit</Action>}
        {canSend && !usedVersion && <Action disabled={blocked} onClick={() => review(draft)}><Send size={15} aria-hidden="true" />Review &amp; send</Action>}
      </div>
    </div>
    <p className="mail-draft-preview">{draft.text.length > 220 ? `${draft.text.slice(0, 220)}…` : draft.text}</p>
    {attachments.length > 0 && <p className="muted mail-hint"><Paperclip size={14} aria-hidden="true" /> {attachments.map((item) => item.filename).join(', ')}</p>}
    {blocked && <ul className="mail-blockers">{draft.blockers.map((code) => <li key={code}><AlertTriangle size={14} aria-hidden="true" />{blockerText[code] || code}</li>)}</ul>}
    {!canSend && !usedVersion && <p className="muted mail-hint">You need edit access to this project to send emails from it.</p>}
    {sends.map((send) => <SendStatus key={send.id} send={send} />)}
  </li>
}
