import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, FileText, Info, Send, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { identityKey, useSendingIdentities } from '../../../hooks/useSendingIdentities'
import { api } from '../../../services/api'
import { mailError } from '../../../services/mail'
import { sendQuoteRequest } from '../../../api/projects'
import { askConfirm } from '../../common/confirm'
import { ComposeWindow, FromRow, IconButton, RecipientFields } from '../../mail/ComposeWindow'
import { collectRecipients, RECIPIENT_FIELDS, recipientChips } from '../../mail/recipients'
import { ErrorNotice } from '../../workspace/Elements'

const MAX_MESSAGE = 5000

// Why a quote was made final but its email didn't go out.
const reasons = {
  PDF_NOT_READY: 'The PDF is still being prepared.',
  PDF_RENDER_UNAVAILABLE: 'The PDF couldn’t be made right now.',
  FILES_UNAVAILABLE: 'File storage isn’t available right now.',
  QUOTE_SEND_INTERRUPTED: 'Sending was interrupted.',
  MAIL_QUEUE_UNCONFIRMED: 'We couldn’t confirm that the email was queued.',
  MAIL_SENDER_UNAVAILABLE: 'Your email account isn’t available. Reconnect it under Integrations → Email.',
  MAIL_DISPATCH_NOT_AVAILABLE: 'Sending email isn’t switched on for this server yet.',
  MAIL_DISABLED: 'Sending email isn’t switched on for this server yet.',
}

/**
 * "Send by email", in the same compose window as the Email tab. One request makes the quote
 * final (if it isn't yet), puts the approval link in its PDF and queues one email from the
 * user's own mailbox.
 *   target      { expectedQuoteRevision } for the saved quote, or { issuedRevisionId } for a shared version
 *   recipient   { name, email } of the quote's contact, or null
 *   done(data)  the quote is final; `data.email.queued` says whether the email went out
 */
export function SendQuoteDialog({ reference, project, target, recipient, close, done }) {
  const workspace = useWorkspace()
  const identities = useSendingIdentities()
  const fieldId = useId()
  const inputs = useRef({})
  const [form, setForm] = useState(() => ({
    from: '',
    to: recipient?.email ? recipientChips([{ address: recipient.email, displayName: recipient.name || recipient.email }]) : [],
    cc: [],
    bcc: [],
    subject: `Your quote for ${project.name}`,
    text: `Hi${recipient?.name ? ` ${recipient.name.split(' ')[0]}` : ''},\n\nPlease find our quote attached. You can approve it online with the link inside the PDF, or reply to this email with any changes.\n\nThank you,\n${workspace.organization?.name || ''}`.trimEnd(),
  }))
  const [typing, setTyping] = useState({ to: '', cc: '', bcc: '' })
  const [initial] = useState(() => JSON.stringify([form, typing]))
  const [problems, setProblems] = useState([])
  const [state, setState] = useState({ pending: false, error: null, result: null })
  // A repeated try must reuse the same request and key, so a second email is never queued.
  const attempt = useRef({ key: null, body: '' })
  const identity = identities.items.find(item => identityKey(item) === form.from) || identities.items[0]
  const result = state.result
  // Once the quote is final, a new try names that exact version.
  const retry = result ? (result.email.queued === null ? 'same_request' : result.email.retry) : null
  const locked = state.pending
  const noSender = !identities.loading && !identities.error && !identities.items.length
  // Typed words that closing would lose. Once the quote is final there is nothing to ask about.
  const dirty = !result && JSON.stringify([form, typing]) !== initial

  // With the client already filled in, start at the end of the message; otherwise in To.
  const startIn = useRef(form.to.length ? 'text' : 'to')
  useEffect(() => {
    const field = inputs.current[startIn.current]
    field?.focus()
    if (startIn.current === 'text' && field) field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  function set(field, value) {
    setForm(current => ({ ...current, [field]: value }))
    setProblems([])
  }

  const confirmLeave = () => askConfirm({
    title: 'Discard this email?',
    message: 'The email hasn’t been sent and what you typed will be lost. The quote itself is not changed.',
    confirmLabel: 'Discard',
    cancelLabel: 'Keep writing',
    tone: 'danger',
  })

  async function discard() {
    if (locked) return
    if (result) return done(result)
    if (dirty && !(await confirmLeave())) return
    close()
  }

  async function submit() {
    if (locked || !identity || (result && !retry)) return
    const [to, cc, bcc] = RECIPIENT_FIELDS.map(field => collectRecipients(form[field], typing[field]))
    const found = []
    if (!to.recipients.length) found.push('Add your client’s email address in To.')
    const invalid = [...to.invalid, ...cc.invalid, ...bcc.invalid]
    if (invalid.length) found.push(`Check these addresses: ${invalid.join(', ')}`)
    if (!form.subject.trim()) found.push('Add a subject.')
    if (/[\r\n\t]/.test(form.subject)) found.push('The subject must be one line.')
    if (!form.text.trim()) found.push('Write a short message.')
    setProblems(found)
    if (found.length) return

    const body = {
      ...(result && retry === 'new_request' ? { issuedRevisionId: result.quote.issuedRevisionId } : target),
      sender: {
        connectionId: identity.connection.id, senderId: identity.sender.id,
        connectionEpoch: identity.connection.epoch, senderRevision: identity.sender.revision,
      },
      message: {
        to: to.recipients,
        ...(cc.recipients.length ? { cc: cc.recipients } : {}),
        ...(bcc.recipients.length ? { bcc: bcc.recipients } : {}),
        subject: form.subject.trim(),
        text: form.text.trim(),
      },
    }
    const [, path, payload] = sendQuoteRequest(workspace.base, reference, body)
    const json = JSON.stringify(payload)
    if (attempt.current.body !== json) attempt.current = { key: crypto.randomUUID(), body: json }

    setState({ pending: true, error: null, result })
    try {
      const answer = (await api.post(path, payload, { idempotencyKey: attempt.current.key })).data
      if (answer.email.queued) return done(answer)
      setState({ pending: false, error: null, result: answer })
    } catch (error) {
      setState({ pending: false, error, result })
    }
    return undefined
  }

  return <ComposeWindow title="Send the quote by email" locked={locked} dirty={dirty} confirmLeave={confirmLeave} discard={discard} submit={submit}
    note="Send emails the quote PDF from your own mailbox straight away. The PDF has the link where your client approves.">
    {noSender && <p className="mail-composer-banner"><Info size={15} aria-hidden="true" />
      <span>{identities.accounts ? 'None of your email accounts can send from this device yet.' : 'You haven’t connected an email account.'}{' '}
        <Link to="/app/integrations/email">Connect one in Integrations → Email</Link>, or copy the client link instead.</span></p>}
    {!recipient?.email && <p className="mail-composer-banner is-warning"><AlertTriangle size={15} aria-hidden="true" />
      <span>This quote has no contact with an email address, so the PDF will have no approval link. Your client can still reply to the email, and you record their approval.</span></p>}

    <fieldset className="mail-composer-fields" disabled={locked}>
      <legend className="sr-only">Email details</legend>
      <FromRow id={`${fieldId}-from`} identities={identities} value={identity ? identityKey(identity) : ''} onChange={value => set('from', value)} />
      <RecipientFields id={fieldId} value={form} typing={typing} inputs={inputs} setChips={set}
        setTyping={(field, text) => { setTyping(current => ({ ...current, [field]: text })); setProblems([]) }} />
      <div className="mail-compose-row">
        <input className="mail-compose-input mail-compose-subject" aria-label="Subject" placeholder="Subject" maxLength={200}
          value={form.subject} onChange={event => set('subject', event.target.value)} onKeyDown={event => {
            // Enter moves on to the message, as in most mail apps; it never sends.
            if (event.key !== 'Enter' || event.ctrlKey || event.metaKey) return
            event.preventDefault()
            inputs.current.text?.focus()
          }} />
      </div>
      <textarea ref={node => { inputs.current.text = node }} className="mail-compose-body" aria-label="Message"
        maxLength={MAX_MESSAGE} value={form.text} onChange={event => set('text', event.target.value)} />
      <div className="mail-compose-attachments">
        <span className="mail-attachment">
          <FileText size={18} aria-hidden="true" />
          <span><strong>Quote PDF</strong><small>Attached for you, with the link where your client approves</small></span>
        </span>
      </div>
    </fieldset>

    {(problems.length > 0 || result) && <div className="mail-compose-messages">
      {problems.length > 0 && <ul className="mail-problems" role="alert">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}
      {result && <p className="notice" role="alert">
        Quote {result.quote.quoteNumber} is ready, but the email wasn’t sent. {reasons[result.email.code || result.pdf?.code] || 'Something stopped it.'}
        {retry ? ' You can try again: your client won’t get it twice.' : ' Copy the client link instead, or check the Email tab.'}
      </p>}
    </div>}
    <ErrorNotice error={mailError(identities.error)} retry={identities.reload} />
    <ErrorNotice error={mailError(state.error)} />

    <footer className="mail-composer-toolbar">
      {(!result || retry) && <button type="submit" className="mail-send-button" disabled={locked || !identity} aria-keyshortcuts="Control+Enter">
        {locked ? 'Sending…' : result ? 'Try again' : 'Send'}<Send size={15} aria-hidden="true" />
      </button>}
      <span className="mail-compose-spacer" />
      {form.text.length > MAX_MESSAGE * 0.8 && <small className="mail-compose-count">{form.text.length.toLocaleString()} / {MAX_MESSAGE.toLocaleString()}</small>}
      {!result && <IconButton label="Discard" disabled={locked} onClick={discard}><Trash2 size={17} /></IconButton>}
    </footer>
  </ComposeWindow>
}
