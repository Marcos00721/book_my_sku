import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Info, Paperclip, Send, Trash2, X } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useMutation } from '../../hooks/useMutation'
import { identityKey } from '../../hooks/useSendingIdentities'
import { ApiError } from '../../services/api'
import { readData } from '../../services/workspace'
import { customerQuotePath, projectPath, readQuotePdf, requestQuotePdf } from '../../api/projects'
import { confirmRequest, mailError, rememberSend, reviewRequest, saveDraftRequest } from '../../services/mail'
import { askConfirm } from '../common/confirm'
import { ErrorNotice } from '../workspace/Elements'
import { ComposeWindow, FromRow, IconButton, RecipientFields } from './ComposeWindow'
import { collectRecipients, RECIPIENT_FIELDS, recipientChips } from './recipients'

// The mail API accepts 48 KB of JSON per request; keep plain-text messages well inside it.
const MAX_MESSAGE = 30000

/**
 * Writing an email for a project, in the shared compose window. Save draft keeps a private
 * draft. Send sends the email at once: it saves the draft, then asks the server for its
 * exact copy and confirms it, with no second screen.
 *   saved()    a draft was saved and the window can close
 *   drafted()  a draft was saved but the window stays open (sending goes on, or failed)
 *   sent({ draftId, outboundId })  the email is on its way
 */
export function EmailComposeDialog({ project, draft, identities, quoteActive, contact, canSend, close, saved, drafted, sent }) {
  const workspace = useWorkspace()
  const mutation = useMutation() // saves the draft
  const reviewing = useMutation() // the server's exact copy of it
  const confirming = useMutation() // sends that copy
  const fieldId = useId()
  const inputs = useRef({})
  const lastSelection = useRef(null)
  // The draft as this window last saved it. `snapshot` is the form it was saved from;
  // null means the next Send saves again first.
  const stored = useRef(draft ? { id: draft.id, revision: draft.revision, snapshot: null } : null)
  const [intent, setIntent] = useState('save') // save | send
  const [preparing, setPreparing] = useState('')
  const [prepError, setPrepError] = useState(null)
  const [problems, setProblems] = useState([])
  const [form, setForm] = useState(() => initialForm({ project, draft, identities, quoteActive, contact }))
  const [typing, setTyping] = useState({ to: '', cc: '', bcc: '' })
  const snapshot = JSON.stringify([form, typing])
  const [baseline, setBaseline] = useState(snapshot)
  const [kept, setKept] = useState(Boolean(draft)) // a saved draft exists
  const [held, setHeld] = useState(false) // saved, but this account may not send it
  const dirty = snapshot !== baseline
  const uncertain = mutation.uncertain || reviewing.uncertain || confirming.uncertain
  const busy = Boolean(preparing) || mutation.pending || reviewing.pending || confirming.pending
  const locked = busy || uncertain
  // A send that failed for a clear reason; the draft itself is saved.
  const sendFailed = Boolean((reviewing.error && !reviewing.uncertain) || (confirming.error && !confirming.uncertain))
  const noAccounts = !identities.items.length
  const title = draft ? 'Edit email' : 'New email'

  // New emails start in To; prepared ones start at the end of the message.
  const startIn = useRef(form.to.length ? 'body' : 'to')
  useEffect(() => {
    const target = inputs.current[startIn.current]
    target?.focus()
    if (startIn.current === 'body' && target) target.setSelectionRange(target.value.length, target.value.length)
  }, [])

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const update = (field) => (event) => set(field, event.target.value)

  async function discard() {
    if (locked) return
    if (dirty && !(await confirmDiscard(kept))) return
    close()
  }

  async function submit(nextIntent) {
    if (busy) return
    setIntent(nextIntent)
    setHeld(false)
    // Save first, unless this window already saved exactly this form. After a send that
    // failed, save again too: that links the draft to the project as it is now.
    if (mutation.uncertain || sendFailed || stored.current?.snapshot !== snapshot) {
      let selection = mutation.uncertain ? lastSelection.current : null
      if (!selection) {
        const identity = identities.items.find((item) => identityKey(item) === form.from)
        const [to, cc, bcc] = RECIPIENT_FIELDS.map((field) => collectRecipients(form[field], typing[field]))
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

        reviewing.reset()
        confirming.reset()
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
            // A draft takes one kind of document. Invoice and PO PDFs came with the draft and stay on it.
            ...(quoteDocuments ? { quoteDocuments } : keptDocuments(form.documents)),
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
      const result = await mutation.run(...saveDraftRequest(workspace.base, stored.current, selection))
      if (!result) return
      lastSelection.current = null
      stored.current = { id: result.data.id || stored.current?.id, revision: result.data.revision, snapshot }
      setBaseline(snapshot)
      setKept(true)
      if (nextIntent !== 'send') return saved()
      drafted()
    } else if (nextIntent !== 'send') return saved()

    // Send. After an unclear answer, Retry repeats that same step, so nothing goes out twice.
    let prepared = null
    if (!confirming.uncertain) {
      const result = await reviewing.run(...reviewRequest(workspace.base, stored.current))
      if (!result) return
      prepared = result.data
      if (!prepared.canSubmit) return setHeld(true)
    }
    const result = await confirming.run(...(prepared ? confirmRequest(workspace.base, prepared, true) : []))
    if (!result) return
    const outboundId = String(result.data.id)
    rememberSend(workspace.organization.id, stored.current.id, {
      id: outboundId,
      draftRevision: stored.current.revision,
      dispatch: true,
      at: new Date().toISOString(),
    })
    sent({ draftId: stored.current.id, outboundId })
  }

  const sendLabel = busy && intent === 'send' ? 'Sending…' : uncertain && intent === 'send' ? 'Retry' : 'Send'
  const saveLabel = busy && intent === 'save' ? 'Saving…' : uncertain && intent === 'save' ? 'Retry' : 'Save draft'

  return <ComposeWindow title={title} note="Save draft keeps a private draft. Send sends the email straight away."
    locked={locked} dirty={dirty} confirmLeave={() => confirmDiscard(kept)} discard={discard} submit={() => void submit(canSend ? 'send' : 'save')}>
    {noAccounts && <p className="mail-composer-banner"><Info size={15} aria-hidden="true" />
      <span>No account to send from yet. <Link to="/app/integrations/email">Connect Outlook in Integrations → Email</Link>, then come back.</span></p>}
    <fieldset className="mail-composer-fields" disabled={locked}>
      <legend className="sr-only">Email details</legend>
      <FromRow id={`${fieldId}-from`} identities={identities} value={form.from} onChange={(value) => set('from', value)} />
      <RecipientFields id={fieldId} value={form} typing={typing} inputs={inputs} setChips={set}
        setTyping={(field, text) => setTyping((current) => ({ ...current, [field]: text }))} />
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
      {(form.attachQuote || form.documents.length > 0) && <div className="mail-compose-attachments">
        {form.attachQuote && <span className="mail-attachment">
          <FileText size={18} aria-hidden="true" />
          <span><strong>Quote PDF</strong><small>The current issued quote, attached when you save</small></span>
          <button type="button" aria-label="Remove the quote PDF" onClick={() => set('attachQuote', false)}><X size={14} /></button>
        </span>}
        {form.documents.map((item) => <span key={item.artifactId} className="mail-attachment is-fixed">
          <FileText size={18} aria-hidden="true" />
          <span><strong>{item.filename || item.documentNumber}</strong><small>{item.kind === 'frozen_po_pdf' ? 'Purchase order PDF' : 'Invoice PDF'}</small></span>
        </span>)}
      </div>}
    </fieldset>

    {(problems.length > 0 || preparing || uncertain || held || sendFailed) && <div className="mail-compose-messages">
      {problems.length > 0 && <ul className="mail-problems" role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {preparing && <p className="muted" role="status">{preparing}</p>}
      {mutation.uncertain && <p className="notice">We couldn’t confirm whether the draft was saved. Retry to recover it safely; it won’t be saved twice.</p>}
      {(reviewing.uncertain || confirming.uncertain) && <p className="notice">We couldn’t confirm that the email was sent. Retry: it’s safe, and it won’t be sent twice.</p>}
      {held && <p className="notice" role="alert">Your draft is saved, but it wasn’t sent. Sending isn’t switched on for your account yet, or a recipient isn’t on the approved list.</p>}
      {sendFailed && <p className="muted" role="status">The email wasn’t sent. It’s saved as a draft.</p>}
    </div>}
    <ErrorNotice error={mailError(prepError)} />
    <ErrorNotice error={mailError(mutation.error)} />
    <ErrorNotice error={mailError(reviewing.error)} />
    <ErrorNotice error={mailError(confirming.error)} />

    <footer className="mail-composer-toolbar">
      {canSend && <button type="submit" className="mail-send-button" disabled={busy || noAccounts || (uncertain && intent !== 'send')}
        aria-keyshortcuts="Control+Enter">
        {sendLabel}<Send size={15} aria-hidden="true" />
      </button>}
      <button type={canSend ? 'button' : 'submit'} className={canSend ? 'mail-save-button' : 'mail-send-button'}
        disabled={busy || noAccounts || (uncertain && intent !== 'save')} onClick={canSend ? () => void submit('save') : undefined}>
        {saveLabel}
      </button>
      {(quoteActive || form.attachQuote) && !form.documents.length && <IconButton label="Attach the current quote PDF" pressed={form.attachQuote} disabled={locked}
        onClick={() => set('attachQuote', !form.attachQuote)}><Paperclip size={17} /></IconButton>}
      <span className="mail-compose-spacer" />
      {form.body.length > MAX_MESSAGE * 0.8 && <small className="mail-compose-count">{form.body.length.toLocaleString()} / {MAX_MESSAGE.toLocaleString()}</small>}
      <IconButton label={kept ? 'Discard changes' : 'Discard draft'} disabled={locked} onClick={discard}><Trash2 size={17} /></IconButton>
    </footer>
  </ComposeWindow>
}

function confirmDiscard(kept) {
  return askConfirm({
    title: kept ? 'Discard your changes?' : 'Discard this email?',
    message: kept ? 'Your changes will be lost. The saved draft stays as it was.' : 'This email hasn’t been saved and will be lost.',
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
      documents: (draft.attachments || []).filter((item) => ['frozen_po_pdf', 'frozen_invoice_pdf'].includes(item.kind)),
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
    documents: [],
  }
}

// Invoice and purchase order PDFs of a draft the server prepared: saving names them again
// by ID, and the server attaches the exact stored files. `documents` are its attachments.
function keptDocuments(documents) {
  const orders = documents.filter((item) => item.kind === 'frozen_po_pdf')
  if (orders.length) return { poDocuments: orders.map((item) => ({ orderId: item.orderId, poId: item.poId, artifactId: item.artifactId })) }
  const invoices = documents.filter((item) => item.kind === 'frozen_invoice_pdf')
  if (invoices.length)
    return { invoiceDocuments: invoices.map((item) => ({ invoiceId: item.invoiceId, expectedDocumentHash: item.documentHash, artifactId: item.artifactId })) }
  return {}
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
