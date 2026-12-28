import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Link2Off, MailCheck, MessageSquare } from 'lucide-react'
import { theme } from '@/crm-theme'
import { AuthLayout } from '../components/auth/AuthLayout'
import { AuthPageContent } from '../components/auth/AuthPageContent'
import { FieldFrame } from '../components/common/FieldFrame'
import { Action, Field } from '../components/workspace/Elements'
import { QuoteDocument } from '../components/projects/quote/QuoteDocument'
import { quoteLinkError } from '../components/projects/quote/clientLink'
import { validityLabel } from '../components/projects/quote/quoteForm'
import { answerQuoteLink, isApprovalCode, isQuoteLinkToken, readQuoteLink, takeQuoteLinkToken } from '../services/quoteLink'
import '../styles/project-quote.css'

const footer = 'This page is only for the person this quote was sent to.'
// The server takes plain text only: no < or >, and no hidden control characters.
const hasBadText = value => /[<>]/.test(value)
  || [...value].some(ch => (ch.charCodeAt(0) < 32 && !'\n\r\t'.includes(ch)) || ch.charCodeAt(0) === 127)

/**
 * The client's page behind a quote approval link. They see the quote, approve it with a
 * code emailed to them, or ask for changes. No sign-in. Nothing happens just by opening it.
 */
export function QuoteLinkPage() {
  // Read once; the secret leaves the address bar straight away.
  const [token] = useState(() => takeQuoteLinkToken())
  const [state, setState] = useState({ loading: true, data: null, error: null })

  useEffect(() => {
    if (!isQuoteLinkToken(token)) return
    let active = true
    readQuoteLink(token)
      .then(data => { if (active) setState({ loading: false, data, error: null }) })
      .catch(error => { if (active) setState({ loading: false, data: null, error }) })
    return () => { active = false }
  }, [token])

  async function reload() {
    try {
      setState({ loading: false, data: await readQuoteLink(token), error: null })
    } catch (error) {
      setState(current => ({ ...current, error }))
    }
  }

  if (!isQuoteLinkToken(token) || (state.error && !state.data)) {
    const unavailable = !isQuoteLinkToken(token) || state.error?.status === 404
    return <AuthLayout variant="login" footer={footer}>
      <AuthPageContent id="quote-link-title" eyebrow="Your quote" title={unavailable ? 'This link doesn’t work' : 'The quote couldn’t be loaded'}
        description={unavailable
          ? 'It may have expired or been replaced by a newer one. Please ask the company that sent it for a new link.'
          : quoteLinkError(state.error).message}>
        <Link2Off size={28} aria-hidden="true" className="text-text-muted" />
        {!unavailable && <button type="button" className="app-link mt-lg min-h-touch text-sm" onClick={reload}>Try again</button>}
      </AuthPageContent>
    </AuthLayout>
  }

  if (state.loading) {
    return <AuthLayout variant="register" wide footer={footer}>
      <AuthPageContent id="quote-link-title" eyebrow="Your quote" title="Loading your quote…" description="" />
    </AuthLayout>
  }

  const { document, validity, status, actions = {} } = state.data
  const from = document?.issuer?.name
  return <AuthLayout variant="register" tone="quote" wide footer={footer}>
    <AuthPageContent id="quote-link-title" eyebrow="Your quote"
      title={from ? `Quote from ${from}` : 'Your quote'}
      description={`Valid until ${validityLabel(validity || document?.validity)}`}>
      <StatusNote status={status} />
      <div className="quote-link-document"><QuoteDocument document={document} validity={validity} /></div>
      <Answers token={token} actions={actions} emailAvailable={state.data.emailAvailable} answered={reload} />
    </AuthPageContent>
  </AuthLayout>
}

function StatusNote({ status }) {
  const notes = {
    approved: ['You approved this quote. Thank you! The team will be in touch about the next steps.', true],
    changes_requested: ['You asked for changes. The team will send you an updated quote.', false],
    agreement_cancelled: ['This order was cancelled, so the quote can’t be approved any more.', false],
    quote_unavailable: ['This quote can’t be approved any more. Please ask the team for a new one.', false],
  }
  const note = notes[status]
  if (!note) return null
  return <p role="status" className="quote-link-status">
    {note[1] && <CircleCheck size={18} aria-hidden="true" className="text-success" />}{note[0]}
  </p>
}

/** Approve (with an emailed code) or ask for changes. One key per answer, kept for retries. */
function Answers({ token, actions, emailAvailable, answered }) {
  const [mode, setMode] = useState(null) // 'approve' | 'change' | null
  const [codeSent, setCodeSent] = useState(false)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const keys = useRef({})

  if (!actions.approve && !actions.requestChange) return null

  // The same answer keeps the same key, so sending it again after a lost reply counts once.
  function keyFor(body) {
    const fingerprint = JSON.stringify(body)
    if (keys.current[body.action]?.fingerprint !== fingerprint) keys.current[body.action] = { fingerprint, key: crypto.randomUUID() }
    return keys.current[body.action].key
  }

  async function send(body) {
    setBusy(true)
    setProblem(null)
    try {
      const result = await answerQuoteLink(token, { ...body, operationKey: keyFor(body) })
      keys.current[body.action] = null
      return result
    } catch (error) {
      setProblem(quoteLinkError(error))
      return null
    } finally {
      setBusy(false)
    }
  }

  async function sendCode() {
    if (await send({ action: 'request_code' })) setCodeSent(true)
  }

  async function approve(event) {
    event.preventDefault()
    const problems = {}
    const buyerName = name.trim()
    const cleanCode = code.trim()
    if (!buyerName) problems.name = 'Add your name.'
    else if (hasBadText(buyerName)) problems.name = 'Please don’t use < or >.'
    if (!isApprovalCode(cleanCode)) problems.code = 'Paste the whole code from the email.'
    setErrors(problems)
    if (Object.keys(problems).length) return
    if (await send({ action: 'approve', buyerName, code: cleanCode })) answered()
  }

  async function askForChanges(event) {
    event.preventDefault()
    const text = note.trim()
    if (hasBadText(text)) return setErrors({ note: 'Please don’t use < or >.' })
    setErrors({})
    if (await send({ action: 'request_change', ...(text ? { note: text } : {}) })) answered()
  }

  return <section className="quote-link-answers" aria-label="Your answer">
    {!mode && <div className="quote-link-cta">
      <div>
        <h2>{actions.approve ? 'Happy with this quote?' : 'Want something changed?'}</h2>
        <p className="muted">{actions.approve && actions.requestChange ? 'Approve it online, or tell the team what to change.'
          : actions.approve ? 'You can approve it online. It takes a minute.' : 'Tell the team what to change and they’ll send an updated quote.'}</p>
      </div>
      <div className="quote-link-buttons">
        {actions.approve && <Action onClick={() => setMode('approve')}><CircleCheck size={16} aria-hidden="true" />Approve quote</Action>}
        {actions.requestChange && <Action variant="secondary" onClick={() => setMode('change')}><MessageSquare size={16} aria-hidden="true" />Ask for changes</Action>}
      </div>
    </div>}
    {!mode && !actions.approve && emailAvailable === false && <p className="muted">Approving online isn’t available right now. You can still ask for changes.</p>}

    {mode === 'approve' && !codeSent && <div className="quote-link-panel">
      <h2>Approve this quote</h2>
      <p className="muted">To make sure it’s you, we’ll email a code to the address this quote was sent to.</p>
      <div className="quote-link-buttons">
        <Action onClick={sendCode} disabled={busy}><MailCheck size={16} aria-hidden="true" />{busy ? 'Sending…' : 'Email me a code'}</Action>
        <Action variant="text-button" onClick={() => setMode(null)} disabled={busy}>Back</Action>
      </div>
    </div>}

    {mode === 'approve' && codeSent && <form className="quote-link-panel" onSubmit={approve} noValidate>
      <h2>Approve this quote</h2>
      <p className="muted">We sent a code to your email. It works for 10 minutes. Check your spam folder if you can’t see it.</p>
      <Field label="Your name" value={name} required maxLength={160} autoComplete="name" disabled={busy} error={errors.name}
        onChange={event => setName(event.target.value)} />
      <Field label="Code from the email" value={code} required autoComplete="one-time-code" spellCheck={false} disabled={busy}
        error={errors.code} onChange={event => setCode(event.target.value)} />
      <p className="muted">By approving, you agree to this quote as shown above, with its prices and terms.</p>
      <div className="quote-link-buttons">
        <Action type="submit" disabled={busy}>{busy ? 'Approving…' : 'Approve quote'}</Action>
        <Action variant="text-button" onClick={sendCode} disabled={busy}>Send a new code</Action>
      </div>
    </form>}

    {mode === 'change' && <form className="quote-link-panel" onSubmit={askForChanges} noValidate>
      <h2>Ask for changes</h2>
      <FieldFrame label="What would you like to change?" hint="Optional · The team gets your note and sends an updated quote." error={errors.note}>
        {({ id, describedBy, invalid }) => <textarea id={id} rows={4} value={note} maxLength={2000} disabled={busy}
          aria-invalid={invalid} aria-describedby={describedBy} onChange={event => setNote(event.target.value)}
          placeholder="e.g. Could we have 50 more shirts, in navy?"
          className={theme.cx(theme.input, invalid && theme.inputInvalid, 'h-auto resize-y px-md py-sm leading-relaxed')} />}
      </FieldFrame>
      <div className="quote-link-buttons">
        <Action type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send'}</Action>
        <Action variant="text-button" onClick={() => setMode(null)} disabled={busy}>Back</Action>
      </div>
    </form>}

    {problem && <p role="alert" className="quote-link-problem">{problem.message}</p>}
  </section>
}
