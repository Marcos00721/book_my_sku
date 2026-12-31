import { useState } from 'react'
import { Check, Copy, Link2, Link2Off } from 'lucide-react'
import { useWorkspace } from '../../../hooks/WorkspaceContext'
import { useMutation } from '../../../hooks/useMutation'
import { createClientLinkRequest, turnOffClientLinkRequest } from '../../../api/projects'
import { dateLabel } from '../../../utils/format'
import { Action, ErrorNotice, Field } from '../../workspace/Elements'
import { quoteLinkError } from './clientLink'

/**
 * A private link where the client sees this quote, approves it with a code sent to their
 * email, or asks for changes. Making a new link turns off the old one. The server shows a
 * link only when it is made, so after a reload the user makes a fresh one.
 */
export function ApprovalLink({ reference, issued }) {
  const workspace = useWorkspace()
  const create = useMutation()
  const turnOff = useMutation()
  const [link, setLink] = useState(null)
  const [copied, setCopied] = useState(false)

  async function make() {
    const result = await create.run(...createClientLinkRequest(workspace.base, reference, issued))
    if (result) {
      setLink(result.data)
      setCopied(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function stop() {
    const result = await turnOff.run(...turnOffClientLinkRequest(workspace.base, reference, link))
    if (result) setLink({ ...link, ...result.data, url: null, revoked: true })
  }

  const busy = create.pending || turnOff.pending
  const live = link?.url && !link.revoked
  return <div className="quote-client-link">
    <div className="quote-client-link-head">
      <Link2 size={16} aria-hidden="true" />
      <div>
        <strong>Approval link for your client</strong>
        <p className="muted">They can see this quote, approve it with a code sent to their email, or ask for changes. No login needed.</p>
      </div>
    </div>
    {live && <div className="quote-client-link-row">
      <Field className="quote-client-link-field" label="Approval link" value={link.url} readOnly onFocus={event => event.target.select()} />
      <Action variant="secondary" onClick={copy}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}</Action>
      <Action variant="text-button" className="project-line-remove" disabled={busy} onClick={stop}><Link2Off size={16} aria-hidden="true" />Turn off</Action>
    </div>}
    {live && <p className="muted quote-client-link-note">Works until {dateLabel(link.expiresAt)}. Anyone with the link can see the quote, so send it only to your client.</p>}
    {link?.revoked && <p className="muted quote-client-link-note">The link is off. Your client can’t open it any more.</p>}
    {!live && <Action variant="secondary" disabled={busy} onClick={make}>
      <Link2 size={16} aria-hidden="true" />{create.pending ? 'Making link…' : create.uncertain ? 'Retry' : link ? 'Make a new link' : 'Make approval link'}
    </Action>}
    <ErrorNotice error={quoteLinkError(create.error || turnOff.error)} />
  </div>
}
