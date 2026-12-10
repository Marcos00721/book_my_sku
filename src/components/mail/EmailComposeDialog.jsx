import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { AlertCircle, ChevronDown, FileText, Info, Maximize2, Minimize2, Minus, Paperclip, Send, Trash2, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { identityKey, identityLabel } from '../../hooks/useSendingIdentities'
import { ApiError } from '../../services/api'
import { readData } from '../../services/workspace'
import { customerQuotePath, projectPath, readQuotePdf, requestQuotePdf } from '../../api/projects'
import { draftPath, formatRecipients, mailError, parseRecipients, saveDraftRequest } from '../../services/mail'
import { askConfirm } from '../common/confirm'
import { ErrorNotice } from '../workspace/Elements'

// The mail API accepts 48 KB of JSON per request; keep plain-text messages well inside it.
const MAX_MESSAGE = 30000
const FIELDS = ['to', 'cc', 'bcc']

/**
 * Gmail-style compose window, docked bottom-right. It can be minimised or made full
 * screen, and the page stays usable behind it. Saving keeps a private draft; Send
 * saves it and opens the exact review, so nothing goes out until that is confirmed.
 */
export function EmailComposeDialog({ project, draft, identities, quoteActive, contact, canSend, close, saved, send }) {
  const workspace = useWorkspace()
  const mutation = useMutation()
  const titleId = useId()
  const noteId = useId()
  const root = useRef(null)
  const inputs = useRef({})
  const bypassTab = useRef(false)
  const lastSelection = useRef(null)
  const [view, setView] = useState('docked') // docked | minimized | full
  const [intent, setIntent] = useState('save') // save | send
  const [preparing, setPreparing] = useState('')
  const [prepError, setPrepError] = useState(null)
  const [problems, setProblems] = useState([])
  const [form, setForm] = useState(() => initialForm({ project, draft, identities, quoteActive, contact }))
  const [typing, setTyping] = useState({ to: '', cc: '', bcc: '' })
  const [shown, setShown] = useState(() => ({ cc: form.cc.length > 0, bcc: form.bcc.length > 0 }))
  const [initial] = useState(() => JSON.stringify([form, typing]))
  const dirty = JSON.stringify([form, typing]) !== initial
  const busy = Boolean(preparing) || mutation.pending
  const locked = busy || mutation.uncertain
  const noAccounts = !identities.items.length
  const title = draft ? 'Edit email' : 'New email'

  useDraftGuard(dirty)

  // Switching project tabs would close this window; ask first, as leaving the page does.
  useEffect(() => {
    if (!dirty) return
    const guard = (event) => {
      const tab = event.target.closest?.('[role="tab"]')
      if (!tab || bypassTab.current || root.current?.contains(tab)) return
      event.preventDefault()
      event.stopPropagation()
      void confirmDiscard(draft).then((ok) => {
        if (!ok) return
        bypassTab.current = true
        tab.click()
        bypassTab.current = false
      })
    }
    document.addEventListener('click', guard, true)
    return () => document.removeEventListener('click', guard, true)
  }, [dirty, draft])

  // New emails start in To; prepared ones start at the end of the message.
  const startIn = useRef(form.to.length ? 'body' : 'to')
  useEffect(() => {
    const target = inputs.current[startIn.current]
    target?.focus()
    if (startIn.current === 'body' && target) target.setSelectionRange(target.value.length, target.value.length)
  }, [])

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const update = (field) => (event) => set(field, event.target.value)

  function reveal(field) {
    setShown((current) => ({ ...current, [field]: true }))
    requestAnimationFrame(() => inputs.current[field]?.focus())
  }

  async function discard() {
    if (locked) return
    if (dirty && !(await confirmDiscard(draft))) return
    close()
  }

  async function submit(nextIntent) {
    if (busy) return
    setIntent(nextIntent)
    let selection = mutation.uncertain ? lastSelection.current : null
    if (!selection) {
      const identity = identities.items.find((item) => identityKey(item) === form.from)
      const [to, cc, bcc] = FIELDS.map((field) => collect(form[field], typing[field]))
      const found = []
      if (!identity) found.push('Choose who the email is from.')
      if (!to.recipients.length) found.push('Add at least one address in To.')
      const invalid = [...to.invalid, ...cc.invalid, ...bcc.invalid]
      if (invalid.length) found.push(`Check these addresses: ${invalid.join(', ')}`)
      if (!form.subject.trim()) found.push('Add a subject.')
      if (/[\r\n\t]/.test(form.subject)) found.push('The subject must be one line.')
      if (!form.body.trim()) found.push('Write a message.')
      setProblems(found)
      if (found.length) return

      setPrepError(null)
      try {
        // Link the draft to the project as it is right now.
        setPreparing('Checking the project…')
        const current = await readData(projectPath(workspace.base, project.reference))
        let quoteDocuments
        if (form.attachQuote) {
          setPreparing('Preparing the quote PDF…')
          quoteDocuments = [await quotePdfSelection(workspace.base, project.reference)]
        }
        selection = {
          connectionId: identity.connection.id,
          senderId: identity.sender.id,
          connectionEpoch: identity.connection.epoch,
          senderRevision: identity.sender.revision,
          primaryRecord: { kind: 'project', id: String(current._id), revision: current.revision },
          payload: {
            to: to.recipients,
            cc: cc.recipients,
            bcc: bcc.recipients,
            subject: form.subject.trim(),
            text: form.body,
            html: null,
            attachments: [],
            documentVersions: [],
          },
          ...(quoteDocuments ? { quoteDocuments } : {}),
        }
      } catch (error) {
        setPrepError(error)
        return
      } finally {
        setPreparing('')
      }
    }
    // A retry after an unclear result repeats the exact same request, so it is never saved twice.
    lastSelection.current = selection
    const result = await mutation.run(...saveDraftRequest(workspace.base, draft, selection))
    if (!result) return
    lastSelection.current = null
    if (nextIntent !== 'send') return saved(result.data)
    try {
      setPreparing('Opening the review…')
      send(await readData(draftPath(workspace.base, result.data?.id || draft.id)))
    } catch {
      // The draft is saved; it can still be reviewed from the list.
      saved(result.data)
    }
  }

  function keyDown(event) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      if (view === 'full') setView('docked')
      else void discard()
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && view !== 'minimized') {
      event.preventDefault()
      void submit(canSend ? 'send' : 'save')
    }
  }

  const sendLabel = busy && intent === 'send' ? 'Sending…' : mutation.uncertain && intent === 'send' ? 'Retry' : 'Send'
  const saveLabel = busy && intent === 'save' ? 'Saving…' : mutation.uncertain && intent === 'save' ? 'Retry' : 'Save draft'

  return createPortal(<div className={`mail-composer is-${view}`}>
    {view === 'full' && <div className="mail-composer-scrim" aria-hidden="true" onClick={() => setView('docked')} />}
    <section ref={root} role="dialog" aria-labelledby={titleId} aria-describedby={noteId} className="mail-composer-window" onKeyDown={keyDown}>
      <header className="mail-composer-bar">
        <h2 id={titleId}>
          <button type="button" className="mail-composer-title" aria-expanded={view !== 'minimized'}
            onClick={() => setView(view === 'minimized' ? 'docked' : 'minimized')}>{title}</button>
        </h2>
        <IconButton label={view === 'minimized' ? 'Restore' : 'Minimize'} onClick={() => setView(view === 'minimized' ? 'docked' : 'minimized')}>
          <Minus size={16} />
        </IconButton>
        <IconButton className="mail-composer-full-toggle" label={view === 'full' ? 'Exit full screen' : 'Full screen'}
          onClick={() => setView(view === 'full' ? 'docked' : 'full')}>
          {view === 'full' ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </IconButton>
        <IconButton label="Close" disabled={locked} onClick={discard}><X size={17} /></IconButton>
      </header>
      <p id={noteId} className="sr-only">Saving keeps a private draft. Send opens a final review; nothing is sent until you confirm it.</p>

      <form className="mail-composer-form" hidden={view === 'minimized'} noValidate
        onSubmit={(event) => { event.preventDefault(); void submit(canSend ? 'send' : 'save') }}>
        {noAccounts && <p className="mail-composer-banner"><Info size={15} aria-hidden="true" />
          <span>No account to send from yet. <Link to="/app/integrations/email">Connect Outlook in Integrations → Email</Link>, then come back.</span></p>}
        <fieldset className="mail-composer-fields" disabled={locked}>
          <legend className="sr-only">Email details</legend>
          <div className="mail-compose-row">
            <label className="mail-compose-label" htmlFor={`${titleId}-from`}>From</label>
            <span className="mail-compose-select-wrap">
              <select id={`${titleId}-from`} className="mail-compose-select" value={form.from} onChange={update('from')}>
                <option value="">{noAccounts ? 'No account connected' : 'Choose an account'}</option>
                {identities.items.map((item) => <option key={identityKey(item)} value={identityKey(item)}>{identityLabel(item)}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </span>
          </div>
          <RecipientRow id={`${titleId}-to`} label="To" chips={form.to} text={typing.to}
            inputRef={(node) => { inputs.current.to = node }}
            setChips={(chips) => set('to', chips)} setText={(text) => setTyping((current) => ({ ...current, to: text }))}
            trailing={(!shown.cc || !shown.bcc) && <span className="mail-compose-toggles">
              {!shown.cc && <button type="button" onClick={() => reveal('cc')}>Cc</button>}
              {!shown.bcc && <button type="button" onClick={() => reveal('bcc')}>Bcc</button>}
            </span>} />
          {['cc', 'bcc'].filter((field) => shown[field]).map((field) => <RecipientRow key={field} id={`${titleId}-${field}`}
            label={field === 'cc' ? 'Cc' : 'Bcc'} hint={field === 'bcc' ? 'Hidden from other recipients' : ''}
            chips={form[field]} text={typing[field]} inputRef={(node) => { inputs.current[field] = node }}
            setChips={(chips) => set(field, chips)} setText={(text) => setTyping((current) => ({ ...current, [field]: text }))} />)}
          <div className="mail-compose-row">
            <input className="mail-compose-input mail-compose-subject" aria-label="Subject" placeholder="Subject" maxLength={998}
              value={form.subject} onChange={update('subject')} onKeyDown={(event) => {
                // Enter moves on to the message, as in most mail apps; it never sends.
                if (event.key !== 'Enter' || event.ctrlKey || event.metaKey) return
                event.preventDefault()
                inputs.current.body?.focus()
              }} />
          </div>
          <textarea ref={(node) => { inputs.current.body = node }} className="mail-compose-body" aria-label="Message"
            maxLength={MAX_MESSAGE} value={form.body} onChange={update('body')} />
          {form.attachQuote && <div className="mail-compose-attachments">
            <span className="mail-attachment">
              <FileText size={18} aria-hidden="true" />
              <span><strong>Quote PDF</strong><small>The current issued quote, attached when you save</small></span>
              <button type="button" aria-label="Remove the quote PDF" onClick={() => set('attachQuote', false)}><X size={14} /></button>
            </span>
          </div>}
        </fieldset>

        {(problems.length > 0 || preparing || mutation.uncertain) && <div className="mail-compose-messages">
          {problems.length > 0 && <ul className="mail-problems" role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
          {preparing && <p className="muted" role="status">{preparing}</p>}
          {mutation.uncertain && <p className="notice">We couldn’t confirm whether the draft was saved. Retry to recover it safely; it won’t be saved twice.</p>}
        </div>}
        <ErrorNotice error={mailError(prepError)} />
        <ErrorNotice error={mailError(mutation.error)} />

        <footer className="mail-composer-toolbar">
          {canSend && <button type="submit" className="mail-send-button" disabled={busy || noAccounts || (mutation.uncertain && intent !== 'send')}
            aria-keyshortcuts="Control+Enter">
            {sendLabel}<Send size={15} aria-hidden="true" />
          </button>}
          <button type={canSend ? 'button' : 'submit'} className={canSend ? 'mail-save-button' : 'mail-send-button'}
            disabled={busy || noAccounts || (mutation.uncertain && intent !== 'save')} onClick={canSend ? () => void submit('save') : undefined}>
            {saveLabel}
          </button>
          {(quoteActive || form.attachQuote) && <IconButton label="Attach the current quote PDF" pressed={form.attachQuote} disabled={locked}
            onClick={() => set('attachQuote', !form.attachQuote)}><Paperclip size={17} /></IconButton>}
          <span className="mail-compose-spacer" />
          {form.body.length > MAX_MESSAGE * 0.8 && <small className="mail-compose-count">{form.body.length.toLocaleString()} / {MAX_MESSAGE.toLocaleString()}</small>}
          <IconButton label={draft ? 'Discard changes' : 'Discard draft'} disabled={locked} onClick={discard}><Trash2 size={17} /></IconButton>
        </footer>
      </form>
    </section>
  </div>, document.body)
}

function IconButton({ label, pressed, className = '', children, ...props }) {
  return <button type="button" className={`mail-icon-button ${className}`} aria-label={label} title={label} aria-pressed={pressed} {...props}>
    {children}
  </button>
}

/** One recipient line: addresses become chips as you type a comma, press Enter or leave the field. */
function RecipientRow({ id, label, hint, chips, text, setChips, setText, inputRef, trailing }) {
  function commit(value = text) {
    if (!value.trim()) return setText('')
    setChips(addChips(chips, value))
    setText('')
  }
  function change(event) {
    const value = event.target.value
    const cut = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'), value.lastIndexOf('\n'))
    if (cut < 0) return setText(value)
    setChips(addChips(chips, value.slice(0, cut)))
    setText(value.slice(cut + 1).trimStart())
  }
  function keyDown(event) {
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      commit()
    } else if (event.key === 'Backspace' && !text && chips.length) {
      // Bring the last address back for editing rather than deleting it outright.
      event.preventDefault()
      setText(chips.at(-1).raw)
      setChips(chips.slice(0, -1))
    }
  }

  return <div className="mail-compose-row">
    <label className="mail-compose-label" htmlFor={id}>{label}</label>
    <div className="mail-chips">
      {chips.map((chip, index) => <span key={`${chip.raw}:${index}`} className={`mail-chip ${chip.valid ? '' : 'is-invalid'}`}
        title={chip.valid ? chip.address : 'Not a valid email address'}>
        {chip.valid
          ? <span className="mail-chip-avatar" aria-hidden="true">{chip.displayName.trim().charAt(0)}</span>
          : <AlertCircle size={15} aria-hidden="true" />}
        <span className="mail-chip-text">{chip.valid ? chip.displayName : chip.raw}</span>
        <button type="button" aria-label={`Remove ${chip.valid ? chip.address : chip.raw}`}
          onClick={() => setChips(chips.filter((_, other) => other !== index))}><X size={13} /></button>
      </span>)}
      <input ref={inputRef} id={id} className="mail-compose-input" type="text" autoComplete="off" spellCheck={false}
        placeholder={chips.length ? '' : hint || ''} value={text} onChange={change} onKeyDown={keyDown} onBlur={() => commit()} />
    </div>
    {trailing}
  </div>
}

// Chips keep what was typed; invalid ones stay visible so they can be fixed.
function toChips(text) {
  return String(text || '').split(/[,;\n]/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const [recipient] = parseRecipients(part).recipients
    return recipient ? { valid: true, ...recipient, raw: formatRecipients([recipient]) } : { valid: false, raw: part }
  })
}

// Saved recipients become chips directly: a name such as "Lee, Morgan" must not be split at its comma.
function recipientChips(list = []) {
  return list.map(({ address, displayName }) => (parseRecipients(address).recipients.length === 1
    ? { valid: true, address, displayName: displayName || address, raw: formatRecipients([{ address, displayName }]) }
    : { valid: false, raw: address }))
}

function addChips(chips, text) {
  const seen = new Set(chips.filter((chip) => chip.valid).map((chip) => chip.address.toLowerCase()))
  const added = toChips(text).filter((chip) => {
    if (!chip.valid) return true
    const key = chip.address.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return [...chips, ...added]
}

function collect(chips, text) {
  const all = addChips(chips, text)
  return {
    recipients: all.filter((chip) => chip.valid).map(({ address, displayName }) => ({ address, displayName })),
    invalid: all.filter((chip) => !chip.valid).map((chip) => chip.raw),
  }
}

function confirmDiscard(draft) {
  return askConfirm({
    title: draft ? 'Discard your changes?' : 'Discard this email?',
    message: draft ? 'Your changes will be lost. The saved draft stays as it was.' : 'This email hasn’t been saved and will be lost.',
    confirmLabel: 'Discard',
    cancelLabel: 'Keep writing',
    tone: 'danger',
  })
}

function initialForm({ project, draft, identities, quoteActive, contact }) {
  if (draft) {
    const key = `${draft.connectionId}:${draft.senderId}`
    return {
      from: identities.items.some((item) => identityKey(item) === key) ? key : '',
      to: recipientChips(draft.to),
      cc: recipientChips(draft.cc),
      bcc: recipientChips(draft.bcc),
      subject: draft.subject || '',
      body: draft.text || '',
      attachQuote: (draft.attachments || []).some((item) => item.kind === 'frozen_quote_pdf'),
    }
  }
  const firstName = contact?.name?.trim().split(/\s+/)[0]
  return {
    from: identities.items.length === 1 ? identityKey(identities.items[0]) : '',
    to: contact?.email ? recipientChips([{ address: contact.email, displayName: contact.name || contact.email }]) : [],
    cc: [],
    bcc: [],
    subject: quoteActive?.quoteNumber ? `Quote ${quoteActive.quoteNumber} – ${project.name}` : project.name,
    body: `Hi${firstName ? ` ${firstName}` : ''},\n\n${quoteActive ? 'Please find your quote attached.\n\n' : ''}`,
    attachQuote: Boolean(quoteActive),
  }
}

// The server attaches the exact issued quote PDF; the browser only names it.
async function quotePdfSelection(base, reference) {
  const data = await readData(customerQuotePath(base, reference))
  const issued = data.issued
  if (data.quote?.status !== 'active' || !issued)
    throw new ApiError('There’s no active issued quote to attach. Issue the quote first, or remove the quote PDF.', { code: 'QUOTE_NOT_ACTIVE' })
  let artifact = await requestQuotePdf(base, reference, issued)
  for (let tries = 0; artifact.readiness !== 'ready' && tries < 15; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    artifact = await readQuotePdf(base, reference, artifact.artifactId)
  }
  if (artifact.readiness !== 'ready')
    throw new ApiError('The quote PDF is still being prepared. Try saving again in a minute.', { code: 'QUOTE_PDF_PENDING' })
  return {
    purpose: 'current_quote',
    issuedRevisionId: issued.issuedRevisionId,
    expectedDocumentHash: issued.documentHash,
    validityOperationId: issued.validityOperationId,
    artifactId: artifact.artifactId,
  }
}
