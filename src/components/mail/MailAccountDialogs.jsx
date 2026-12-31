import { useEffect, useState } from 'react'
import { AtSign, Check, Eye, EyeOff, Info, LockKeyhole, Reply, Server, ShieldCheck, Tag, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import {
  addSenderRequest,
  completeOutlookRequest,
  createSmtpRequest,
  forgetOutlookHandle,
  inspectOutlookConnection,
  outlookHandlePurpose,
  mailError,
  rememberSender,
  replaceSmtpRequest,
  smtpProfileIds,
} from '../../services/mail'
import { MicrosoftMark } from './MicrosoftMark'
import { Action, Dialog, ErrorNotice, Field, Loading } from '../workspace/Elements'

function MutationProblems({ mutation }) {
  return <>
    <ErrorNotice error={mailError(mutation.error)} />
    {mutation.uncertain && <p className="notice">We couldn’t confirm whether this was saved. Retry to recover it safely; it won’t be saved twice.</p>}
  </>
}

function Footer({ mutation, close, label, pendingLabel }) {
  return <div className="dialog-footer">
    <Action variant="secondary" disabled={mutation.pending || mutation.uncertain} onClick={close}>Cancel</Action>
    <Action type="submit" disabled={mutation.pending}>
      {!mutation.pending && !mutation.uncertain && <Check size={16} aria-hidden="true" />}
      {mutation.pending ? pendingLabel : mutation.uncertain ? 'Retry' : label}
    </Action>
  </div>
}

function PasswordField({ label, disabled, ...props }) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return <Field {...props} label={label} disabled={disabled} type={visible ? 'text' : 'password'} icon={<LockKeyhole />}
    trailing={<button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible}
      disabled={disabled} onClick={() => setVisible((value) => !value)}
      className="form-control-trailing absolute inset-y-none right-none z-10 flex w-control cursor-pointer items-center justify-center text-text-muted hover:text-primary focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed">
      <Icon aria-hidden="true" className="size-icon shrink-0" />
    </button>} />
}

function Section({ title, children }) {
  return <fieldset className="mail-form-section">
    <legend>{title}</legend>
    {children}
  </fieldset>
}

/** Add an SMTP account, or replace the login of an existing one. */
export function SmtpAccountDialog({ connection, close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [form, setForm] = useState({
    label: connection?.label || 'My SMTP mailbox',
    endpointProfileId: smtpProfileIds[0] || '',
    username: '',
    password: '',
  })
  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))

  async function submit(event) {
    event.preventDefault()
    const request = connection ? replaceSmtpRequest(workspace.base, connection, form) : createSmtpRequest(workspace.base, form)
    const result = await mutation.run(...request)
    if (result) saved(result.data, form)
  }

  return <Dialog title={connection ? 'Change SMTP login' : 'Add an SMTP account'} size="md" className="mail-dialog"
    description={connection ? 'Enter the new username and password. You’ll add the sender address again afterwards.' : 'Save the login for the mail server you send from. Only you can use this account.'}
    close={close} locked={mutation.pending || mutation.uncertain} hasUnsavedChanges>
    <form className="mail-form" autoComplete="off" onSubmit={submit}>
      <div className="mail-callout" role="note">
        <Info size={18} aria-hidden="true" />
        <div>
          <strong>Saved for later: SMTP can’t send yet</strong>
          <p>The server can’t verify SMTP senders yet. To email clients today, connect Outlook instead.</p>
        </div>
      </div>

      <div className="mail-form-sections">
        <Section title="Account">
          <Field label="Account name" required maxLength={160} icon={<Tag />} value={form.label} onChange={update('label')}
            disabled={mutation.pending} hint="Only you see this name." />
        </Section>

        <Section title="Mail server">
          {smtpProfileIds.length
            ? <Field label="Server" required value={form.endpointProfileId} onChange={update('endpointProfileId')}
                disabled={mutation.pending} hint="Approved by your administrator.">
                {smtpProfileIds.map((id) => <option key={id} value={id}>{id}</option>)}
              </Field>
            : <Field label="Server profile ID" required maxLength={64} pattern="[a-z0-9_\-]{1,64}" icon={<Server />}
                placeholder="approved-submission-profile" spellCheck={false} autoCapitalize="off"
                disabled={mutation.pending} value={form.endpointProfileId} onChange={update('endpointProfileId')}
                hint="Ask your administrator for the approved ID." />}
        </Section>

        <Section title="Sign in">
          <div className="mail-two-columns">
            <Field label="Username" required maxLength={1024} icon={<AtSign />} autoComplete="off" spellCheck={false} autoCapitalize="off"
              placeholder="you@company.com" disabled={mutation.pending} value={form.username} onChange={update('username')} />
            <PasswordField label="Password" required maxLength={1024} autoComplete="new-password"
              disabled={mutation.pending} value={form.password} onChange={update('password')} />
          </div>
          <p className="mail-secure-note"><ShieldCheck size={15} aria-hidden="true" />Encrypted when saved. Your password is never shown again.</p>
        </Section>
      </div>

      <MutationProblems mutation={mutation} />
      <Footer mutation={mutation} close={close} label={connection ? 'Save new login' : 'Save account'} pendingLabel="Saving…" />
    </form>
  </Dialog>
}

/** Add the address an SMTP account sends from. */
export function SenderDialog({ connection, suggestedAddress = '', close, saved }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [form, setForm] = useState({ address: suggestedAddress, displayName: '', replyTo: '' })
  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))

  async function submit(event) {
    event.preventDefault()
    const result = await mutation.run(...addSenderRequest(workspace.base, connection, form))
    if (!result) return
    rememberSender(workspace.organization.id, connection.id, result.data.id)
    saved(result.data)
  }

  const preview = form.address.trim() ? `${form.displayName.trim() || 'Your name'} <${form.address.trim()}>` : null
  return <Dialog title="Add sender address" size="md" className="mail-dialog" description="Choose how your emails appear in the client’s inbox."
    close={close} locked={mutation.pending || mutation.uncertain} hasUnsavedChanges>
    <form className="mail-form" onSubmit={submit}>
      <div className="mail-form-sections">
        <Section title="From">
          <div className="mail-two-columns">
            <Field label="Display name" required maxLength={160} icon={<UserRound />} placeholder="Alex at BookMySku"
              disabled={mutation.pending} value={form.displayName} onChange={update('displayName')} />
            <Field label="Email address" type="email" required maxLength={254} icon={<AtSign />} spellCheck={false}
              disabled={mutation.pending} value={form.address} onChange={update('address')} />
          </div>
          {preview && <p className="mail-from-preview"><span>Clients will see</span><strong>{preview}</strong></p>}
        </Section>
        <Section title="Replies (optional)">
          <Field label="Reply-to address" type="email" maxLength={254} icon={<Reply />} spellCheck={false}
            disabled={mutation.pending} value={form.replyTo} onChange={update('replyTo')} hint="Leave empty to get replies at the address above." />
        </Section>
      </div>
      <MutationProblems mutation={mutation} />
      <Footer mutation={mutation} close={close} label="Add sender" pendingLabel="Adding…" />
    </form>
  </Dialog>
}

/** After Microsoft sign-in: show the mailbox Microsoft returned and ask the user to confirm it. */
export function OutlookConfirmDialog({ handle, close, connected }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const [preview, setPreview] = useState({ loading: true, data: null, error: null })
  // Read once: was this sign-in to send email, or to let BookMySku check for replies?
  const [replies] = useState(() => outlookHandlePurpose() === 'replies')

  useEffect(() => {
    let active = true
    inspectOutlookConnection(workspace.base, handle)
      .then((data) => { if (active) setPreview({ loading: false, data, error: null }) })
      .catch((error) => { if (active) setPreview({ loading: false, data: null, error }) })
    return () => { active = false }
  }, [workspace.base, handle])

  function dismiss() {
    forgetOutlookHandle()
    close()
  }

  async function confirm() {
    const result = await mutation.run(...completeOutlookRequest(workspace.base, handle, preview.data.address))
    if (!result) return
    // Reply checking returns the read permission, not a sender.
    if (result.data.senderId) rememberSender(workspace.organization.id, result.data.connectionId, result.data.senderId)
    forgetOutlookHandle()
    connected(preview.data, replies ? 'replies' : 'send')
  }

  const mailbox = preview.data
  return <Dialog title={replies ? 'Check this mailbox for replies?' : mailbox?.mode === 'reconnect' ? 'Reconnect this mailbox?' : 'Connect this mailbox?'}
    description={replies ? 'Microsoft signed you in. Check this is the mailbox you send from.' : 'Microsoft signed you in. Check this is the mailbox you want to send from.'}
    close={dismiss} locked={mutation.pending || mutation.uncertain}>
    {preview.loading && <Loading label="Checking your Microsoft account…" />}
    <ErrorNotice error={mailError(preview.error)} />
    {preview.error && <div className="dialog-footer"><Action onClick={dismiss}>Close</Action></div>}
    {mailbox && <div className="mail-form">
      <div className="mail-mailbox-preview">
        <span className="mail-provider-icon"><MicrosoftMark /></span>
        <div>
          <strong>{mailbox.displayName || mailbox.address}</strong>
          <span>{mailbox.address}</span>
        </div>
      </div>
      <p className="muted">{replies
        ? 'About every 30 minutes, BookMySku will look for replies to emails you sent from here. It looks only at who wrote and when, not the message text. You can turn this off at any time.'
        : 'BookMySku can send email from this address only after you review and confirm each message. It can’t read your inbox.'}</p>
      <MutationProblems mutation={mutation} />
      <div className="dialog-footer">
        <Action variant="secondary" disabled={mutation.pending || mutation.uncertain} onClick={dismiss}>Cancel</Action>
        <Action disabled={mutation.pending} onClick={confirm}>{mutation.pending ? (replies ? 'Turning on…' : 'Connecting…') : mutation.uncertain ? 'Retry' : replies ? `Yes, check ${mailbox.address}` : `Yes, use ${mailbox.address}`}</Action>
      </div>
    </div>}
  </Dialog>
}
