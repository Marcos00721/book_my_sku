import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { connectionsPath } from '../../services/mail'
import { sagePath, sageRead } from '../../services/sage'
import { readStripeConnection, stripeConnectionPath } from '../../services/stripe'
import { Badge } from '../common/Badge'
import { ProviderLogo } from './ProviderLogo'

/** Integrations: one card per service this member can manage. */
export function IntegrationCards({ showWorkspace, showEmail }) {
  return <div className="integration-grid">
    {showWorkspace && <><SageCard /><StripeCard /></>}
    {showEmail && <EmailCard />}
  </div>
}

const isConnected = (item) => (item.status || item.state) === 'connected'

function SageCard() {
  const { base } = useWorkspace()
  const { data } = useResource(sagePath(base, '/connection'), { load: sageRead })
  return <IntegrationCard provider="sage" title="SAGE" connected={data && isConnected(data)}
    description="Search supplier products and import them into your catalog." action="Manage SAGE connection" />
}

function StripeCard() {
  const { base } = useWorkspace()
  const { data } = useResource(stripeConnectionPath(base), { load: readStripeConnection })
  return <IntegrationCard provider="stripe" title="Stripe" connected={data && isConnected(data)}
    description="Let clients pay invoices by card or bank transfer (ACH)." action="Manage Stripe connection" />
}

function EmailCard() {
  const { base } = useWorkspace()
  const { data } = useResource(connectionsPath(base))
  return <IntegrationCard provider="email" title="Email (Outlook / SMTP)" connected={data && (data.items || []).some(isConnected)}
    description="Email clients from your own mailbox, straight from a project." action="Manage email accounts" />
}

// connected is empty while the status loads or if it can't be read: then no badge, never a wrong one.
function IntegrationCard({ provider, title, description, action, connected }) {
  return <section className="panel integration-card">
    <div className="integration-card-top">
      <ProviderLogo provider={provider} />
      {typeof connected === 'boolean' && <Badge tone={connected ? 'success' : 'default'}>{connected ? 'Connected' : 'Not connected'}</Badge>}
    </div>
    <h2>{title}</h2>
    <p>{description}</p>
    <Link className="app-link" to={`/app/integrations/${provider}`}>{action}<ArrowRight size={16} aria-hidden="true" /></Link>
  </section>
}
