import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Check, CheckCircle2, CreditCard, KeyRound, Mail, Pencil, Plug, Search, Unplug } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useSageAction } from '../../hooks/useSageAction'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { sagePath, sageRead } from '../../services/sage'
import { askConfirm } from '../../components/common/confirm'
import { Action, ErrorNotice, Field, Loading, PageHeader, PermissionDenied } from '../../components/workspace/Elements'
import { ButtonLink } from '../../components/common/ButtonLink'
import { SageFeedback } from '../../components/sage/SageShared'
import { MailAccounts } from '../../components/mail/MailAccounts'
import { StripeConnection } from '../../components/integrations/StripeConnection'
import '../../styles/sage.css'

const headers = {
  sage: { title: 'SAGE', description: 'Your connection to the SAGE product catalog.' },
  email: { title: 'Email', description: 'Connect the mailbox you email clients from. Each teammate connects their own account; nobody else can send from yours.' },
  stripe: { title: 'Stripe', description: 'Connect the Stripe account that receives card and ACH payments on this workspace’s invoices.' },
}

// SAGE is a workspace connection (owners only). Email accounts are personal, so
// every member with Mail access manages their own here.
export function IntegrationsPage() {
  const workspace = useWorkspace()
  const { provider } = useParams()
  const canSage = workspace.owner
  const canEmail = workspace.can('mail.view')
  const allowed = provider === 'sage' || provider === 'stripe' ? canSage : provider === 'email' ? canEmail : canSage || canEmail
  if (!allowed) return <PermissionDenied />
  const header = headers[provider] || { title: 'Integrations', description: 'Connect services to this workspace.' }
  return <><PageHeader title={header.title} description={header.description} />
    {provider === 'sage' ? <SageConnection key={workspace.base} />
      : provider === 'stripe' ? <StripeConnection key={workspace.base} />
      : provider === 'email' ? <MailAccounts key={workspace.base} />
        : <div className="sage-stack">
          {canSage && <section className="panel sage-integration-card">
            <div className="sage-provider-mark"><Plug size={24} aria-hidden="true" /></div>
            <div><h2>SAGE</h2><p>Connect your SAGE account to search supplier products and import them into your catalog.</p></div>
            <Link className="app-link" to="/app/integrations/sage">Manage SAGE connection</Link>
          </section>}
          {canSage && <section className="panel sage-integration-card">
            <div className="sage-provider-mark"><CreditCard size={24} aria-hidden="true" /></div>
            <div><h2>Stripe</h2><p>Connect a Stripe account so clients can pay invoices by card or bank transfer (ACH).</p></div>
            <Link className="app-link" to="/app/integrations/stripe">Manage Stripe connection</Link>
          </section>}
          {canEmail && <section className="panel sage-integration-card">
            <div className="sage-provider-mark"><Mail size={24} aria-hidden="true" /></div>
            <div><h2>Email (Outlook / SMTP)</h2><p>Connect your own mailbox to email clients from a project’s Email tab.</p></div>
            <Link className="app-link" to="/app/integrations/email">Manage email accounts</Link>
          </section>}
        </div>}
  </>
}

function SageConnection() {
  const workspace = useWorkspace()
  const path = sagePath(workspace.base, '/connection')
  const resource = useResource(path, { load: sageRead })
  const action = useSageAction()
  const [account, setAccount] = useState('')
  const [login, setLogin] = useState('')
  const [key, setKey] = useState('')
  const [feedback, setFeedback] = useState('')
  const [intentKind, setIntentKind] = useState(null)
  const [editing, setEditing] = useState(false)
  useDraftGuard(Boolean(account || login || key || action.uncertain))
  const disabled = action.blocked || !workspace.writesAllowed || resource.loading || !resource.data
  const connected = resource.data?.status === 'connected'
  const tested = Boolean(resource.data?.testedAt)
  const canBrowse = workspace.can('sage.view') && workspace.can('products.view')

  function accepted(result, kind) {
    if (!result) return
    resource.accept(result)
    setAccount(''); setLogin(''); setKey('')
    setEditing(false)
    setFeedback(kind === 'test' ? 'Connection test completed.' : kind === 'disconnect' ? 'SAGE disconnected.' : 'SAGE connection saved. Test the connection before browsing.')
  }
  async function submit(kind, body) {
    setFeedback(''); setIntentKind(kind)
    accepted(await action.run(`${path}/${kind}`, body), kind)
  }
  function cancelEdit() {
    setAccount(''); setLogin(''); setKey('')
    setEditing(false)
    action.reset()
  }
  function testConnection() {
    void submit('test', { expectedRevision: resource.data.revision })
  }
  async function disconnect() {
    if (await askConfirm({ title: 'Disconnect SAGE?', message: 'You won’t be able to search or import new SAGE products. Products and pricing already saved in BookMySku will stay.', confirmLabel: 'Disconnect', cancelLabel: 'Keep connection', tone: 'danger' }))
      void submit('disconnect', { expectedRevision: resource.data.revision })
  }
  if (resource.loading) return <Loading label="Loading SAGE connection…" />
  return <div className="sage-stack sage-connection-page">
    <Link className="app-link sage-integrations-back" to="/app/integrations">All integrations</Link>
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {feedback && <p className="sage-connection-feedback" role="status"><Check size={18} aria-hidden="true" />{feedback}</p>}
    <section className="panel sage-account-panel">
      {connected && !editing ? <>
        <div className="sage-connected-layout">
          <div className="sage-account-summary">
            <div className="sage-account-heading">
              <span className="sage-connected-icon"><CheckCircle2 size={24} aria-hidden="true" /></span>
              <div><h2>SAGE is connected</h2><p>Your account details are saved for this workspace.</p></div>
            </div>
            <dl className="sage-account-facts">
              <div><dt>SAGE account</dt><dd>{resource.data.accountHint ? `Ending in ${resource.data.accountHint.replace(/^\*+/, '')}` : 'Account saved'}</dd></div>
              <div><dt>Last connection check</dt><dd>{tested ? new Date(resource.data.testedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not checked yet'}</dd></div>
            </dl>
            <p className="sage-key-saved"><KeyRound size={16} aria-hidden="true" />Your authentication key is saved and hidden.</p>
          </div>
          <aside className="sage-next-action">
            <h3>{tested ? 'Find your next product' : 'Check your connection'}</h3>
            <p>{tested ? 'Search SAGE for supplier products, then choose what to add to your catalog.' : 'Run a quick check to make sure your saved SAGE details work.'}</p>
            {!tested ? <Action disabled={disabled} onClick={testConnection}>{action.pending && intentKind === 'test' ? 'Checking connection…' : 'Test connection'}</Action>
              : canBrowse ? <ButtonLink to="/app/products/sage"><Search size={16} aria-hidden="true" />Browse SAGE products</ButtonLink>
                : <p>Catalog access is managed in Roles &amp; permissions.</p>}
          </aside>
        </div>
        <div className="sage-account-actions">
          <div className="actions"><Action variant="secondary" disabled={disabled} onClick={() => { action.reset(); setEditing(true); setFeedback('') }}><Pencil size={16} aria-hidden="true" />Change account</Action>
            {tested && <Action variant="text-button" disabled={disabled} onClick={testConnection}>{action.pending && intentKind === 'test' ? 'Checking connection…' : 'Test connection'}</Action>}
            {!tested && canBrowse && <Link className="app-link" to="/app/products/sage">Browse SAGE products</Link>}
          </div>
          <Action variant="text-button" className="sage-disconnect-action" disabled={disabled} onClick={disconnect}><Unplug size={16} aria-hidden="true" />Disconnect</Action>
        </div>
      </> : <>
        <div className="sage-account-heading">
          <span className="sage-setup-icon"><Plug size={24} aria-hidden="true" /></span>
          <div><h2>{connected ? 'Change SAGE account' : 'Connect your SAGE account'}</h2>
            <p>{connected ? 'Your current account stays connected until you save the new details.' : 'Add your SAGE details to find and import supplier products.'}</p></div>
        </div>
        <div className="sage-connect-layout">
          <form autoComplete="off" onSubmit={event => {
            event.preventDefault()
            void submit('configure', { expectedRevision: resource.data.revision, acctId: Number(account), ...(login.trim() ? { loginId: login.trim() } : {}), key })
          }}>
            <fieldset disabled={disabled} className="sage-stack"><legend className="sr-only">SAGE account details</legend>
              <div className="sage-credential-grid">
                <Field label="SAGE Account ID" placeholder="Your account number" type="number" min="1" max="9007199254740991" step="1" required autoFocus={editing} value={account} onChange={event => setAccount(event.target.value)} />
                <Field label="Login ID" placeholder="Your SAGE login" maxLength={256} value={login} onChange={event => setLogin(event.target.value)} hint="Use your licensed login to access full product details. Optional when saving." />
                <Field className="sage-credential-key" label="Authentication key" type="password" required maxLength={2048} autoComplete="new-password" value={key} onChange={event => setKey(event.target.value)} hint="Enter your SAGE key. It will be hidden after saving." />
              </div>
              <div className="actions"><Action type="submit">{action.pending && intentKind === 'configure' ? 'Saving account…' : connected ? 'Save new account' : 'Connect SAGE'}</Action>
                {connected && <Action variant="secondary" onClick={cancelEdit}>Cancel</Action>}</div>
            </fieldset>
          </form>
          <aside className="sage-setup-help"><h3>Need your SAGE details?</h3><p>Use the account number, login and authentication key for your company’s SAGE account.</p><p>If you don’t have them, ask the person who manages SAGE for your company.</p></aside>
        </div>
      </>}
      <SageFeedback action={action} retry={async () => accepted(await action.retry(), intentKind)} />
    </section>
  </div>
}
