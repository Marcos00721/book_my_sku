import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Mail, Send } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { identityKey, identityLabel, useSendingIdentities } from '../../../hooks/useSendingIdentities'
import { api } from '../../../services/api'
import { mailError } from '../../../services/mail'
import { sendQuoteRequest } from '../../../api/projects'
import { Action, Dialog, ErrorNotice, Field, ListSkeleton } from '../../workspace/Elements'

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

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
 * "Send by email": one request makes the quote final (if it isn't yet), puts the approval
 * link in its PDF and queues one email from the user's own mailbox.
 *   target      { expectedQuoteRevision } for the saved quote, or { issuedRevisionId } for a shared version
 *   recipient   { name, email } of the quote's contact, or null
 *   done(data)  the quote is final; `data.email.queued` says whether the email went out
 */
export function SendQuoteDialog({ reference, project, target, recipient, close, done }) {
  const workspace = useWorkspace()
  const identities = useSendingIdentities()
  const [form, setForm] = useState(() => ({
    identity: '',
    to: recipient?.email || '',
    subject: `Your quote for ${project.name}`,
    text: `Hi${recipient?.name ? ` ${recipient.name.split(' ')[0]}` : ''},\n\nPlease find our quote attached. You can approve it online with the link inside the PDF, or reply to this email with any changes.\n\nThank you,\n${workspace.organization?.name || ''}`.trimEnd(),
  }))
  const [errors, setErrors] = useState({})
  const [state, setState] = useState({ pending: false, error: null, result: null })
  // A repeated try must reuse the same request and key, so a second email is never queued.
  const attempt = useRef({ key: null, body: '' })
  const identity = identities.items.find(item => identityKey(item) === form.identity) || identities.items[0]
  const result = state.result
  // Once the quote is final, a new try names that exact version.
  const retry = result ? (result.email.queued === null ? 'same_request' : result.email.retry) : null
  const set = field => event => {
    setForm(current => ({ ...current, [field]: event.target.value }))
    setErrors(current => ({ ...current, [field]: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    const problems = {}
    if (!EMAIL.test(form.to.trim())) problems.to = 'Enter the client’s email address.'
    if (!form.subject.trim()) problems.subject = 'Add a subject.'
    if (!form.text.trim()) problems.text = 'Write a short message.'
    if (Object.keys(problems).length) return setErrors(problems)

    const address = form.to.trim()
    const body = {
      ...(result && retry === 'new_request' ? { issuedRevisionId: result.quote.issuedRevisionId } : target),
      sender: {
        connectionId: identity.connection.id, senderId: identity.sender.id,
        connectionEpoch: identity.connection.epoch, senderRevision: identity.sender.revision,
      },
      message: {
        to: [{ address, displayName: address === recipient?.email && recipient.name ? recipient.name : address }],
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

  const noSender = !identities.loading && !identities.error && !identities.items.length
  const locked = state.pending

  return <Dialog title="Send the quote by email" size="lg" close={result ? () => done(result) : close} locked={locked}
    description="It goes from your own mailbox with the quote PDF. The PDF has the link where your client approves.">
    {identities.loading ? <ListSkeleton variant="list" label="Loading your email accounts…" /> : <form className="quote-send" onSubmit={submit} noValidate>
      <ErrorNotice error={mailError(identities.error)} retry={identities.reload} />
      {noSender && <p className="notice mail-notice">
        <Mail size={16} aria-hidden="true" />
        <span>{identities.accounts ? 'None of your email accounts can send from this device yet.' : 'You haven’t connected an email account.'}{' '}
          Connect one in <Link to="/app/integrations/email">Integrations → Email</Link>, or copy the client link instead.</span>
      </p>}

      <div className="quote-form-grid">
        {identities.items.length > 1
          ? <Field label="From" value={identity ? identityKey(identity) : ''} disabled={locked} onChange={set('identity')}>
              {identities.items.map(item => <option key={identityKey(item)} value={identityKey(item)}>{identityLabel(item)}</option>)}
            </Field>
          : identity && <Field label="From" value={identityLabel(identity)} readOnly />}
        <Field label="To" type="email" value={form.to} required disabled={locked} error={errors.to} autoComplete="off" onChange={set('to')} />
      </div>
      {!recipient?.email && <div className="quote-callout is-warning">
        <AlertTriangle size={16} aria-hidden="true" />
        <p>This quote has no contact with an email address, so the PDF will have no approval link. Your client can still reply to the email, and you record their approval.</p>
      </div>}
      <Field label="Subject" value={form.subject} required maxLength={200} disabled={locked} error={errors.subject} onChange={set('subject')} />
      <label className="quote-textarea">
        <span>Message</span>
        <textarea rows={7} value={form.text} maxLength={5000} disabled={locked} aria-invalid={Boolean(errors.text) || undefined} onChange={set('text')} />
        {errors.text && <small className="field-error" role="alert">{errors.text}</small>}
      </label>

      {result && <div className="quote-callout is-warning" role="alert">
        <AlertTriangle size={16} aria-hidden="true" />
        <p>Quote {result.quote.quoteNumber} is ready, but the email wasn’t sent. {reasons[result.email.code || result.pdf?.code] || 'Something stopped it.'}
          {retry ? ' You can try again: your client won’t get it twice.' : ' Copy the client link instead, or check the Email tab.'}</p>
      </div>}
      <ErrorNotice error={mailError(state.error)} />

      <div className="dialog-footer">
        <Action variant="secondary" onClick={result ? () => done(result) : close} disabled={locked}>{result ? 'Close' : 'Cancel'}</Action>
        {(!result || retry) && <Action type="submit" disabled={locked || !identity}>
          <Send size={16} aria-hidden="true" />{locked ? 'Sending…' : result ? 'Try again' : 'Send quote'}
        </Action>}
      </div>
    </form>}
  </Dialog>
}
