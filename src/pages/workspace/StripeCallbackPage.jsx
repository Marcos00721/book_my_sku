import { useEffect, useState } from 'react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { Action, PageHeader } from '../../components/workspace/Elements'
import { ButtonLink } from '../../components/common/ButtonLink'
import { StripeResult } from '../../components/integrations/StripeResult'
import {
  completeStripeCallback,
  rememberedStripeOrganizationId,
  stripeOAuthMessage,
  stripeOAuthReturn,
} from '../../services/stripe'

// Stripe Connect sends the browser here with ?code&state, or ?error.
// Those parameters are removed before this page renders. The signed-in session
// is the workspace session; the organization is the one stored before redirect.
export function StripeCallbackPage() {
  const workspace = useWorkspace()
  const [oauth] = useState(stripeOAuthReturn)
  const rememberedId = rememberedStripeOrganizationId()
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const organizationMatches = Boolean(rememberedId) && workspace.organization.id === rememberedId
  const denied = Boolean(oauth?.error)
  const canSubmit = Boolean(oauth?.code && oauth?.state) && !denied && organizationMatches
  const pending = canSubmit && !result && !error

  useEffect(() => {
    if (!canSubmit) return undefined
    let active = true
    completeStripeCallback(workspace.base, oauth)
      .then(data => { if (active) setResult(data) })
      .catch(failure => { if (active) setError(failure) })
    return () => { active = false }
  }, [canSubmit, oauth, workspace.base])

  function retry() {
    setResult(null)
    setError(null)
    completeStripeCallback(workspace.base, oauth).then(setResult).catch(setError)
  }

  const connected = result?.status === 'connected' || result?.connected === true
  let message = null
  if (denied) message = stripeOAuthMessage(oauth.error)
  else if (!oauth?.code || !oauth?.state) message = stripeOAuthMessage()
  else if (!organizationMatches) message = 'The workspace that started this Stripe connection could not be restored. Open Integrations in that workspace and start again. Nothing was connected.'
  else if (result && !connected) message = 'Stripe did not confirm the connection. You can start again from Integrations.'

  const settingsLink = <ButtonLink to="/app/integrations/stripe" variant={connected ? 'primary' : 'secondary'}>Back to Stripe settings</ButtonLink>

  return <>
    <PageHeader title="Stripe" description="Finish connecting the Stripe account that receives invoice payments." />
    {pending ? (
      <StripeResult tone="pending" title="Connecting Stripe">
        <p role="status">Finishing the Stripe connection… Keep this page open.</p>
      </StripeResult>
    ) : connected ? (
      <StripeResult tone="success" title="Connection complete">
        <p role="status">
          Stripe is connected for this workspace.
          {result.accountName ? ` Invoice payments now go to ${result.accountName}.` : ''}
        </p>
        <div className="actions">{settingsLink}</div>
      </StripeResult>
    ) : error ? (
      <StripeResult tone="danger" title="Stripe couldn’t finish connecting">
        <p role="alert">{error.message || 'The connection could not be completed.'}</p>
        {error.requestId && <p className="stripe-support-reference">Support reference: {error.requestId}</p>}
        <div className="actions">
          {canSubmit && <Action onClick={retry}>Try again</Action>}
          {settingsLink}
        </div>
      </StripeResult>
    ) : (
      <StripeResult tone="warning" title={denied && oauth.error === 'access_denied' ? 'Connection canceled' : 'Stripe wasn’t connected'}>
        <p role="status">{message}</p>
        <div className="actions">{settingsLink}</div>
      </StripeResult>
    )}
  </>
}
