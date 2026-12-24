import { useState } from 'react'
import { Check, Copy, Eye, EyeOff, Link2, LoaderCircle, Power, RefreshCw, UserRound } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { askConfirm } from '../common/confirm'
import { Action, Dialog, ErrorNotice, Field, Loading } from '../workspace/Elements'
import { LeadOwnerPicker } from './LeadPickers'

export function LeadFormSettings({ close }) {
  const workspace = useWorkspace()
  const resource = useResource(workspace.owner ? `${workspace.base}/inquiry-form` : null)
  const mutation = useMutation()
  const [ownerId, setOwnerId] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [message, setMessage] = useState('')
  const [reviewedRevision, setReviewedRevision] = useState(null)
  const latest = useResource(mutation.error?.status === 409 ? `${workspace.base}/inquiry-form` : null)
  const locked = mutation.pending || mutation.uncertain
  const writable = workspace.owner && workspace.writesAllowed
  const conflict = mutation.error?.status === 409
  const record = resource.data
  if (!workspace.owner) return null

  async function save(kind) {
    if (!mutation.uncertain && !writable) return
    if (kind === 'rotate' && !await askConfirm({
      title: 'Regenerate intake link?', message: 'The previous link becomes invalid immediately. Anyone using it will need the new one.',
      confirmLabel: 'Regenerate link', tone: 'danger',
    })) return
    const path = `${workspace.base}/inquiry-form${kind === 'rotate' ? '/rotate' : ''}`
    const result = await mutation.run(kind === 'rotate' ? 'post' : 'patch', path, {
      expectedRevision: reviewedRevision ?? record.revision,
      ...(kind === 'owner' ? { ownerId } : kind === 'disable' ? { enabled: false } : kind === 'enable' ? { enabled: true } : {}),
    })
    if (result) done()
  }

  function done() {
    setOwnerId('')
    setRevealed(false)
    setReviewedRevision(null)
    setMessage('Intake settings updated.')
    resource.accept(null)
    resource.reload()
  }

  const currentOwnerId = record?.owner?.id || ''
  const linkProblem = record && record.linkState !== 'available' && (({
    'owner-unavailable': 'Choose an eligible owner to recover this link.',
    'signing-unavailable': 'Signing configuration is unavailable. Regenerate after configuration is restored.',
  })[record.linkState] || 'The link is unavailable right now.')

  // One main action at a time in the footer: recover an uncertain save, save a new owner,
  // or turn the form off or on.
  function mainAction() {
    if (mutation.uncertain) {
      return <Action disabled={mutation.pending || !writable} onClick={async () => { if (await mutation.run()) done() }}>Retry same request</Action>
    }
    if (ownerId) {
      return <Action disabled={!writable || locked || conflict} onClick={() => save('owner')}>
        {mutation.pending && <LoaderCircle className="lead-intake-spinner" size={16} aria-hidden="true" />}Save form owner
      </Action>
    }
    if (record.enabled) {
      return <Action variant="secondary" className="lead-intake-danger" disabled={!writable || locked || conflict} onClick={() => save('disable')}>
        <Power size={16} aria-hidden="true" />Disable form
      </Action>
    }
    if (record.publicIntakeAvailable) {
      return <Action disabled={!writable || locked || record.linkState !== 'available' || conflict} onClick={() => save('enable')}>
        <Power size={16} aria-hidden="true" />Turn on form
      </Action>
    }
    return null
  }

  return <Dialog title="Lead intake settings" description="Manage the form owner and private intake link for your workspace."
    className="lead-intake-dialog" size="md" close={close} locked={locked} hasUnsavedChanges={Boolean(ownerId) || mutation.uncertain}>
    <div className="lead-intake-content">
    {record && <div className="lead-intake-notice" role="status">
      <strong>{formStatus(record).title}</strong><p>{formStatus(record).detail}</p>
    </div>}
    <ErrorNotice error={resource.error?.code === 'INQUIRY_FORM_NOT_PROVISIONED'
      ? { ...resource.error, message: 'Form was not provisioned.' } : resource.error} retry={resource.reload} />
    {resource.loading || (!record && !resource.error) ? <Loading variant="form" label="Loading intake settings…" /> : record && <div className="lead-intake-sections">
      <section className="lead-intake-section" aria-label="Form ownership">
        <h3 className="lead-intake-section-heading"><UserRound size={17} aria-hidden="true" />Form ownership</h3>
        <p className="lead-intake-help">Choose the workspace member responsible for this intake form.</p>
        {workspace.can('inquiries.edit')
          ? <LeadOwnerPicker label="Form owner" compact disabled={locked || !writable}
              value={ownerId || currentOwnerId} selectedLabel={record.owner?.label}
              emptyLabel={currentOwnerId ? false : 'Choose an owner'}
              onChange={value => setOwnerId(value === currentOwnerId ? '' : value)} />
          : <p className="lead-intake-owner"><span>Form owner</span><strong>{record.owner?.label || 'Unavailable'}</strong></p>}
        {record.owner?.eligible === false && <p className="lead-intake-help lead-intake-warn">This owner can no longer take requests. Choose another member.</p>}
      </section>
      <section className="lead-intake-section" aria-label="Private intake link">
        <h3 className="lead-intake-section-heading"><Link2 size={17} aria-hidden="true" />Private intake link</h3>
        <p className="lead-intake-help">Keep this link private. Reveal or copy it when you need it.</p>
        {linkProblem && <p className="lead-intake-help lead-intake-warn">{linkProblem}</p>}
        {record.url && <div className="lead-intake-link">
          <Field label="Private intake URL" className="lead-intake-url" type={revealed ? 'text' : 'password'} value={record.url} readOnly autoComplete="off" spellCheck={false} />
          <Action variant="secondary" className="lead-intake-reveal" aria-label={revealed ? 'Hide link' : 'Reveal link'} title={revealed ? 'Hide link' : 'Reveal link'} aria-pressed={revealed} onClick={() => setRevealed(value => !value)}>
            {revealed ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
          </Action>
          <Action variant="secondary" aria-label="Copy link" onClick={async () => {
            try { await navigator.clipboard.writeText(record.url); setMessage('Link copied.') }
            catch { setMessage('Copy is unavailable. Reveal the link and copy it manually.') }
          }}><Copy size={16} aria-hidden="true" />Copy</Action>
        </div>}
        <div className="lead-intake-maintenance">
          <div>
            <h4>Regenerate link</h4>
            <p className="lead-intake-help">Replace this link and immediately invalidate the previous one.{record.enabled && ' Turn the form off first.'}</p>
          </div>
          <Action variant="secondary" className="lead-intake-danger" aria-label="Regenerate link" disabled={!writable || locked || record.enabled || conflict} onClick={() => save('rotate')}>
            <RefreshCw size={16} aria-hidden="true" />Regenerate
          </Action>
        </div>
      </section>
      <ErrorNotice error={mutation.error} />
      {conflict && <section className="notice" aria-label="Review settings conflict">
        <p>Your selection is preserved. Review the current form before retrying.</p>
        <ErrorNotice error={latest.error} retry={latest.reload} />
        {latest.data && <><p>Current owner: {latest.data.owner?.label || 'Unavailable'}</p><Action variant="secondary" onClick={() => {
          setReviewedRevision(latest.data.revision)
          setRevealed(false)
          resource.accept(latest.data)
          mutation.reset()
        }}>Use latest settings revision</Action></>}
      </section>}
      {message && <p className="notice lead-success lead-intake-feedback" role="status"><Check size={16} aria-hidden="true" />{message}</p>}
      {mutation.uncertain && <p className="notice">The outcome is uncertain. Retry the same request to recover it safely.</p>}
    </div>}
    </div>
    {record && <footer className="lead-intake-footer">
      <p>{mutation.uncertain ? 'Recover the last request to continue.' : ownerId ? 'Owner change is not saved yet.' : 'Settings apply to this workspace.'}</p>
      <div className="lead-intake-footer-actions">
        <Action variant="secondary" disabled={locked} onClick={async () => {
          if (!ownerId || await askConfirm({ title: 'Discard changes?', message: 'The new form owner is not saved yet. Close anyway?',
            confirmLabel: 'Discard', cancelLabel: 'Keep editing', tone: 'danger' })) close()
        }}>Close</Action>
        {mainAction()}
      </div>
    </footer>}
  </Dialog>
}

// What the owner needs to know first: can customers use the link right now?
function formStatus(record) {
  if (record.enabled) return { title: 'Your form is on', detail: 'Anyone with the link can send you a request. It shows up in Leads.' }
  if (!record.publicIntakeAvailable) {
    return { title: 'Public forms are switched off on the server', detail: 'Your developer needs to switch them on before this form can take requests.' }
  }
  return { title: 'Your form is off', detail: 'Turn it on to start taking requests through the link.' }
}
