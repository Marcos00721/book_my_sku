import { useState } from 'react'
import { Check, CheckCircle2, ExternalLink, Info, Unplug } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { askConfirm } from '../common/confirm'
import { Badge } from '../common/Badge'
import { Action, ErrorNotice, Loading } from '../workspace/Elements'
import {
  disconnectStripeRequest,
  readStripeConnection,
  startStripeConnection,
  stripeConnectionPath,
} from '../../services/stripe'
import { ProviderLogo } from './ProviderLogo'
import '../../styles/sage.css'
import '../../styles/stripe.css'

function Capability({ value }) {
  if (value === true) return <Badge tone="success">Enabled</Badge>
  if (value === false) return <Badge tone="warning">Not enabled</Badge>
  return <span className="stripe-unknown">Not reported</span>
}

export function StripeConnection() {
  const workspace = useWorkspace()
  const path = stripeConnectionPath(workspace.base)
  const resource = useResource(path, { load: readStripeConnection })
  const disconnect = useMutation()
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)
  const [feedback, setFeedback] = useState('')
  const connected = resource.data?.status === 'connected'
  const disabled = !workspace.writesAllowed || resource.loading || !resource.data || starting || disconnect.pending

  async function connect() {
    setStartError(null)
    setFeedback('')
    setStarting(true)
    try {
      window.location.assign(await startStripeConnection(workspace.base, workspace.organization.id))
    } catch (error) {
      setStartError(error)
      setStarting(false)
    }
  }

  async function disconnectAccount() {
    const confirmed = await askConfirm({
      title: 'Disconnect Stripe?',
      message: 'New card and ACH invoice payments will stop. Payments already sent to Stripe stay in that account.',
      confirmLabel: 'Disconnect',
      cancelLabel: 'Keep connection',
      tone: 'danger',
    })
    if (!confirmed) return
    const result = await disconnect.run(...disconnectStripeRequest(workspace.base, resource.data))
    if (result?.data) {
      resource.accept(result.data)
      setFeedback('Stripe disconnected.')
    }
  }

  if (resource.loading) return <Loading label="Loading Stripe connection…" />
  const data = resource.data
  const accountName = data?.accountName || data?.displayName
  const accountId = data?.accountId
  const setupIncomplete = connected && (data.chargesEnabled === false || data.payoutsEnabled === false)

  return <div className="sage-stack sage-connection-page">
    <ErrorNotice error={resource.error} retry={resource.reload} />
    <ErrorNotice error={startError} />
    <ErrorNotice error={disconnect.error} />
    {feedback && <p className="sage-connection-feedback" role="status"><Check size={18} aria-hidden="true" />{feedback}</p>}
    <section className="panel sage-account-panel">
      {connected ? <>
        <div className="sage-account-summary">
          <div className="sage-account-heading">
            <ProviderLogo provider="stripe" />
            <div>
              <h2>Stripe is connected<CheckCircle2 size={20} aria-hidden="true" /></h2>
              <p>Invoice payments go to this Stripe account.</p>
            </div>
          </div>
          <dl className="sage-account-facts stripe-account-facts">
            <div>
              <dt>Account</dt>
              <dd>
                {accountName || accountId || 'Connected'}
                {accountName && accountId && <small className="stripe-account-id">{accountId}</small>}
              </dd>
            </div>
            <div><dt>Payments</dt><dd><Capability value={data.chargesEnabled} /></dd></div>
            <div><dt>Payouts</dt><dd><Capability value={data.payoutsEnabled} /></dd></div>
          </dl>
          {setupIncomplete && (
            <p className="stripe-setup-hint">
              <Info size={16} aria-hidden="true" />
              <span>Stripe turns these on once it has everything it needs for this account. Finish any open steps in your <a className="app-link" href="https://dashboard.stripe.com/" target="_blank" rel="noreferrer">Stripe Dashboard</a>.</span>
            </p>
          )}
        </div>
        <div className="sage-account-actions">
          <Action variant="secondary" disabled={disabled} onClick={connect}>{starting ? 'Opening Stripe…' : 'Reconnect Stripe'}</Action>
          <Action variant="text-button" className="sage-disconnect-action" disabled={disabled} onClick={disconnectAccount}>
            <Unplug size={16} aria-hidden="true" />Disconnect
          </Action>
        </div>
      </> : <div className="sage-connect-layout">
        <div className="sage-connect-main">
          <div className="sage-account-heading">
            <ProviderLogo provider="stripe" />
            <div>
              <h2>Connect Stripe</h2>
              <p>Let clients pay your invoices online. It takes three steps.</p>
            </div>
          </div>
          <div className="stripe-connect-main">
            <ol className="stripe-steps">
              <li><strong>Sign in to Stripe</strong><span>Use an existing Stripe account or create a new one.</span></li>
              <li><strong>Choose the account</strong><span>Pick the account that should receive invoice payments.</span></li>
              <li><strong>Come back here</strong><span>Stripe returns you to BookMySku once the connection is ready.</span></li>
            </ol>
            <div className="actions">
              <Action disabled={disabled} onClick={connect}>
                {starting ? 'Opening Stripe…' : 'Connect Stripe'}
                {!starting && <ExternalLink size={16} aria-hidden="true" />}
              </Action>
            </div>
          </div>
        </div>
        <aside className="sage-setup-help">
          <h3>Good to know</h3>
          <p>Clients pay on Stripe’s secure checkout page, by card or bank transfer (ACH).</p>
          <p>The money goes to your own Stripe account. You can disconnect at any time.</p>
        </aside>
      </div>}
    </section>
  </div>
}
