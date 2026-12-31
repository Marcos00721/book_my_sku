import { useCallback, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Inbox, KeyRound, Mail, RefreshCw, Server, ShieldCheck, Unplug, UserPlus } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import {
  connectionsPath,
  disconnectRequest,
  graphPersonalProfileId,
  knownSenderIds,
  mailError,
  outlookLabel,
  outlookProfileFor,
  senderPath,
  startOutlookConnection,
  stopReplyCheckingRequest,
  takeOutlookHandle,
} from '../../services/mail'
import { dateLabel } from '../../utils/format'
import { askConfirm } from '../common/confirm'
import { Badge } from '../common/Badge'
import { SuccessNotice } from '../projects/SuccessNotice'
import { OutlookConfirmDialog, SenderDialog, SmtpAccountDialog } from './MailAccountDialogs'
import { MicrosoftMark } from './MicrosoftMark'
import { Action, ErrorNotice, ListSkeleton } from '../workspace/Elements'
import '../../styles/projects.css'
import '../../styles/mail.css'

const stateLabels = {
  connected: { label: 'Connected', tone: 'success' },
  pending: { label: 'Saved · not verified', tone: 'warning' },
  disconnected: { label: 'Disconnected', tone: 'default' },
}

/** Integrations → Email: the current member's own Outlook and SMTP accounts. */
export function MailAccounts() {
  const workspace = useWorkspace()
  const location = useLocation()
  const navigate = useNavigate()
  const resource = useResource(connectionsPath(workspace.base))
  // Read once: Microsoft returns to /app/integrations/email/complete#mail-connect=<handle>.
  const [handle, setHandle] = useState(() => takeOutlookHandle())
  const [dialog, setDialog] = useState(null) // { kind: 'smtp' | 'replace' | 'sender', connection?, suggestedAddress? }
  const [flash, setFlash] = useState('')
  const [starting, setStarting] = useState(null) // connection id, 'replies:<id>', 'new' or 'new-personal'
  const [startError, setStartError] = useState(null)
  const disconnect = useMutation()
  const stopReplies = useMutation()
  const clearFlash = useCallback(() => setFlash(''), [])

  const items = resource.data?.items || []
  const empty = Boolean(resource.data) && !items.length
  const canAdd = workspace.canWrite('mail.add')
  const canEdit = workspace.canWrite('mail.edit')
  const canDelete = workspace.canWrite('mail.delete')
  const returnedWithoutHandle = location.pathname.endsWith('/complete') && !handle

  async function connectOutlook(connection, { personal = false, replies = false } = {}) {
    setStartError(null)
    setStarting(connection ? `${replies ? 'replies:' : ''}${connection.id}` : personal ? 'new-personal' : 'new')
    try {
      window.location.assign(await startOutlookConnection(workspace.base, connection, { personal, replies }))
    } catch (error) {
      setStartError(error)
      setStarting(null)
    }
  }

  async function confirmStopReplies(connection) {
    const ok = await askConfirm({
      title: 'Stop checking for replies?',
      message: `BookMySku will stop looking in ${connection.label} for replies. You can still send email from it, and turn reply checking on again later.`,
      confirmLabel: 'Stop checking',
      cancelLabel: 'Keep checking',
    })
    if (!ok) return
    const result = await stopReplies.run(...stopReplyCheckingRequest(workspace.base, connection))
    if (result) {
      setFlash('Reply checking is off for this account.')
      resource.reload()
    }
  }

  async function confirmDisconnect(connection) {
    const ok = await askConfirm({
      title: 'Disconnect this account?',
      message: `${connection.label} will be disconnected and its saved login removed. Drafts that use it can’t be sent until you pick another account.`,
      confirmLabel: 'Disconnect',
      cancelLabel: 'Keep account',
      tone: 'danger',
    })
    if (!ok) return
    const result = await disconnect.run(...disconnectRequest(workspace.base, connection))
    if (result) {
      setFlash('Account disconnected.')
      resource.reload()
    }
  }

  function finishCompletion(mailbox, purpose) {
    setHandle(null)
    if (mailbox) setFlash(purpose === 'replies'
      ? `Reply checking is on for ${mailbox.address}. The first check can take a while.`
      : `${mailbox.address} is connected. You can now email clients from a project’s Email tab.`)
    resource.reload()
    if (location.pathname.endsWith('/complete')) navigate('/app/integrations/email', { replace: true })
  }

  return <div className="mail-page">
    <Link className="app-link mail-back" to="/app/integrations"><ArrowLeft size={16} aria-hidden="true" />All integrations</Link>
    <SuccessNotice message={flash} onClose={clearFlash} />
    {handle && <OutlookConfirmDialog handle={handle} close={() => finishCompletion(null)} connected={finishCompletion} />}
    {returnedWithoutHandle && <p className="notice">There’s no Microsoft sign-in to finish. If you were connecting Outlook, start again below.</p>}
    <ErrorNotice error={mailError(resource.error)} retry={resource.reload} />
    <ErrorNotice error={mailError(startError)} />
    <ErrorNotice error={mailError(disconnect.error)} />
    <ErrorNotice error={mailError(stopReplies.error)} />

    {/* With no account yet, connecting one is the whole page. After that, the accounts come first. */}
    {!empty && <section className="panel mail-panel" aria-label="Your email accounts">
      <header className="mail-panel-head">
        <h2>Your accounts</h2>
        <button type="button" className="mail-icon-button" aria-label="Refresh accounts" onClick={resource.reload}><RefreshCw size={16} aria-hidden="true" /></button>
      </header>
      {resource.loading && !resource.data && <div className="mail-panel-loading"><ListSkeleton variant="list" rows={2} label="Loading email accounts…" /></div>}
      {resource.error && !resource.data && <p className="muted mail-panel-loading">We couldn’t load your accounts. Use the refresh button to try again.</p>}
      {items.length > 0 && <ul className="mail-account-list">{items.map((connection) => <ConnectionCard key={connection.id} connection={connection}
        busy={Boolean(starting) || disconnect.pending || stopReplies.pending}
        starting={starting === connection.id}
        startingReplies={starting === `replies:${connection.id}`}
        canEdit={canEdit} canAdd={canAdd} canDelete={canDelete}
        reconnect={() => connectOutlook(connection)}
        checkReplies={() => connectOutlook(connection, { replies: true })}
        stopReplies={() => confirmStopReplies(connection)}
        addSender={() => setDialog({ kind: 'sender', connection })}
        replace={() => setDialog({ kind: 'replace', connection })}
        remove={() => confirmDisconnect(connection)} />)}</ul>}
    </section>}

    {(empty || (canAdd && (resource.data || resource.error))) && <section className="panel mail-panel" aria-label="Add an email account">
      <header className={`mail-panel-head ${empty ? 'is-welcome' : ''}`}>
        {empty && <span className="mail-provider-icon is-welcome"><Mail size={24} aria-hidden="true" /></span>}
        <div>
          <h2>{empty ? 'No email accounts yet' : items.length ? 'Add another account' : 'Add an account'}</h2>
          {empty && <p>{canAdd
            ? 'Connect your mailbox to email clients straight from your projects.'
            : 'You don’t have access to add one. Ask your workspace owner.'}</p>}
        </div>
      </header>
      {canAdd && <>
        <ul className="mail-options">
          <ProviderOption icon={<MicrosoftMark />} title="Outlook (Microsoft 365)"
            description={graphPersonalProfileId ? 'Your work or school account.' : 'Your work or school account. Personal Outlook.com accounts aren’t supported yet.'}>
            <Action variant={empty ? '' : 'secondary'} className={empty ? '' : 'is-outlined'} disabled={Boolean(starting)} onClick={() => connectOutlook(null)}>
              {starting === 'new' ? 'Opening Microsoft…' : 'Connect Outlook'}
            </Action>
          </ProviderOption>
          {graphPersonalProfileId && <ProviderOption icon={<MicrosoftMark />} title="Personal Outlook"
            description="An Outlook.com, Hotmail or Live address.">
            <Action variant="secondary" className="is-outlined" disabled={Boolean(starting)} onClick={() => connectOutlook(null, { personal: true })}>
              {starting === 'new-personal' ? 'Opening Microsoft…' : 'Connect personal Outlook'}
            </Action>
          </ProviderOption>}
          <ProviderOption icon={<Server size={20} aria-hidden="true" />} title="SMTP" note="Can’t send yet"
            description="Save the login for an approved mail server.">
            <Action variant="secondary" className="is-outlined" disabled={Boolean(starting)} onClick={() => setDialog({ kind: 'smtp' })}>
              Add SMTP account
            </Action>
          </ProviderOption>
        </ul>
        <p className="mail-panel-foot"><ShieldCheck size={16} aria-hidden="true" />For Outlook, you sign in on Microsoft’s own page. BookMySku never sees your password.</p>
      </>}
    </section>}

    {(dialog?.kind === 'smtp' || dialog?.kind === 'replace') && <SmtpAccountDialog connection={dialog.connection} close={() => setDialog(null)}
      saved={(receipt, form) => {
        resource.reload()
        // A new or replaced login has no verified sender yet: ask for the address next.
        setDialog({
          kind: 'sender',
          connection: { id: String(receipt.id), revision: receipt.revision, epoch: receipt.epoch },
          suggestedAddress: /@/.test(form.username) ? form.username : '',
        })
        setFlash(dialog.kind === 'replace' ? 'New login saved.' : 'SMTP account saved.')
      }} />}
    {dialog?.kind === 'sender' && <SenderDialog connection={dialog.connection} suggestedAddress={dialog.suggestedAddress} close={() => setDialog(null)}
      saved={() => {
        setDialog(null)
        setFlash('Sender address added.')
        resource.reload()
      }} />}
  </div>
}

function ConnectionCard({ connection, busy, starting, startingReplies, canEdit, canAdd, canDelete, reconnect, checkReplies, stopReplies, addSender, replace, remove }) {
  const workspace = useWorkspace()
  const graph = connection.provider === 'graph'
  const state = stateLabels[connection.state] || { label: connection.state, tone: 'default' }
  const senderIds = knownSenderIds(workspace.organization.id, connection.id)
  const disconnected = connection.state === 'disconnected'
  // A personal Outlook account needs its own sign-in profile; without one, Reconnect can't work here.
  const canSignIn = Boolean(outlookProfileFor(connection))

  return <li className={`mail-account ${disconnected ? 'is-disconnected' : ''}`}>
    <div className="mail-account-head">
      <span className="mail-provider-icon">{graph ? <MicrosoftMark /> : <Server size={20} aria-hidden="true" />}</span>
      <div className="mail-account-title">
        <div className="mail-account-name">
          <h3>{connection.label}</h3>
          <Badge tone={state.tone}>{state.label}</Badge>
        </div>
        <p className="muted">{graph ? outlookLabel(connection) : 'SMTP'} · added {dateLabel(connection.createdAt)}</p>
      </div>
      <div className="mail-account-actions">
        {graph && canEdit && canSignIn && <Action variant="secondary" className="is-outlined" disabled={busy} onClick={reconnect}>
          <RefreshCw size={16} aria-hidden="true" />{starting ? 'Opening Microsoft…' : 'Reconnect'}
        </Action>}
        {!graph && canEdit && <Action variant="secondary" className="is-outlined" disabled={busy} onClick={replace}><KeyRound size={16} aria-hidden="true" />{disconnected ? 'Reconnect with new login' : 'Change login'}</Action>}
        {!disconnected && canDelete && <Action variant="text-button" className="mail-disconnect" disabled={busy} onClick={remove}><Unplug size={16} aria-hidden="true" />Disconnect</Action>}
      </div>
    </div>

    {!disconnected && <div className="mail-account-rows">
      <div className="mail-account-row">
        <h4>Sends as</h4>
        <div>
          {senderIds.length
            ? <ul>{senderIds.map((id) => <SenderRow key={id} connection={connection} senderId={id} />)}</ul>
            : <p>{graph
              ? 'This device doesn’t know this account’s sender address. Reconnect to use it here.'
              : 'No sender address added on this device yet.'}</p>}
          {!graph && <p className="muted">You can’t send from SMTP yet, because the server can’t verify its addresses.</p>}
        </div>
        {!graph && canAdd && <Action variant="text-button" disabled={busy} onClick={addSender}><UserPlus size={16} aria-hidden="true" />Add sender address</Action>}
      </div>
      {graph && <ReplyChecking connection={connection} busy={busy} starting={startingReplies}
        canEdit={canEdit} turnOn={checkReplies} turnOff={stopReplies} />}
    </div>}
  </li>
}

function ProviderOption({ icon, title, note, description, children }) {
  return <li className="mail-option">
    <span className="mail-provider-icon">{icon}</span>
    <div>
      <div className="mail-account-name"><h3>{title}</h3>{note && <Badge>{note}</Badge>}</div>
      <p className="muted">{description}</p>
    </div>
    {children}
  </li>
}

// What the server says about checking this mailbox for replies (backend docs mail-reply-evidence.md).
// Never read "no reply found yet" as "no reply": checks run about every 30 minutes.
const replyStates = {
  INBOUND_SCHEMA_REQUIRED: 'Reply checking isn’t set up on this server yet.',
  INBOUND_READ_CONSENT_REQUIRED: 'Off. Turn it on to let BookMySku notice when a client or supplier answers your emails.',
  INBOUND_ACCOUNT_CHANGED: 'Paused because this account changed. Turn it on again to keep checking.',
  GRAPH_READ_ACCESS_UNQUALIFIED: 'On, but this mailbox is waiting for approval before checks start.',
  INBOUND_TASKS_DISABLED: 'On, but checks are paused on this server right now.',
  READ_SYNCHRONIZING: 'On. Getting ready: the first check of your inbox and sent mail is still running.',
  PROVIDER_BACKOFF: 'On. Microsoft asked BookMySku to slow down, so the next check is a little later.',
  REPLY_DETECTION_READY: 'On. BookMySku checks for replies about every 30 minutes.',
}

function ReplyChecking({ connection, busy, starting, canEdit, turnOn, turnOff }) {
  const status = connection.replyDetection
  // Hidden until the server offers reply checking.
  if (!status || status.reasonCode === 'INBOUND_DISABLED') return null
  const consent = status.readConsent
  const reading = consent?.state === 'active'
  const canStart = canEdit && Boolean(outlookProfileFor(connection, { replies: true }))
    && (status.nextAction?.kind === 'review_read_consent' || status.reasonCode === 'INBOUND_ACCOUNT_CHANGED')
  const outcome = status.latestOutcome
  return <div className="mail-account-row">
    <h4>Replies</h4>
    <div>
      <p>{replyStates[status.reasonCode] || 'Status not available right now.'}</p>
      {outcome?.recordedAt && <p className="muted">
        {outcome.disposition === 'response_received' ? 'Last reply found' : 'Last message to look at'} {dateLabel(outcome.recordedAt)}
      </p>}
      {canStart && <p className="muted">BookMySku looks only at who wrote and when, not the message text. You can turn this off at any time.</p>}
    </div>
    {canStart && <Action variant="secondary" className="is-outlined" disabled={busy} onClick={turnOn}>
      <Inbox size={16} aria-hidden="true" />{starting ? 'Opening Microsoft…' : 'Check for replies'}
    </Action>}
    {reading && canEdit && <Action variant="text-button" disabled={busy} onClick={turnOff}>Stop checking replies</Action>}
  </div>
}

function SenderRow({ connection, senderId }) {
  const workspace = useWorkspace()
  const sender = useResource(senderPath(workspace.base, connection.id, senderId))
  if (sender.loading) return <li className="muted">Loading sender…</li>
  // A sender from an older login or another workspace member: nothing to show.
  if (!sender.data) return null
  const verified = sender.data.proofState === 'verified'
  return <li className="mail-sender">
    <span><strong>{sender.data.displayName}</strong> &lt;{sender.data.address}&gt;</span>
    <Badge tone={verified ? 'success' : sender.data.proofState === 'revoked' ? 'danger' : 'warning'}>
      {verified ? 'Ready to send from' : sender.data.proofState === 'revoked' ? 'Revoked' : 'Not verified'}
    </Badge>
  </li>
}
