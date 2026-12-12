import { Clock3 } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { Badge } from '../../components/common/Badge'
import { ButtonLink } from '../../components/common/ButtonLink'
import { Action, Loading, PageHeader } from '../../components/workspace/Elements'
import { StripeResult } from '../../components/integrations/StripeResult'
import { formatMoney } from '../../components/projects/quote/money'
import {
  describePaymentStatus,
  invoicePaymentContext,
  invoicePaymentPath,
} from '../../services/stripe'

const resultTones = { success: 'success', warning: 'warning', danger: 'danger' }

// The API sends exact decimal strings like "20.00". Show USD the way project
// invoices do; any other currency keeps its code next to the amount.
function amountText(amount, currency) {
  if (!amount) return null
  const usd = !currency || String(currency).toUpperCase() === 'USD'
  return usd && /^-?\d+(\.\d+)?$/.test(String(amount))
    ? formatMoney(amount)
    : [amount, currency].filter(Boolean).join(' ')
}

// Stripe Checkout returns here. The page only reads payment status. It never
// marks an invoice paid, and cancel never creates a replacement payment request.
export function InvoicePaymentReturnPage({ outcome }) {
  const workspace = useWorkspace()
  const context = invoicePaymentContext()
  const organizationMatches = !context?.organizationId || context.organizationId === workspace.organization.id
  const paymentRequestId = organizationMatches ? context?.paymentRequestId : null
  const payment = useResource(paymentRequestId ? invoicePaymentPath(workspace.base, paymentRequestId) : null)
  const canceled = outcome === 'cancel'
  const status = payment.data ? describePaymentStatus(payment.data) : null
  const invoiceNumber = payment.data?.invoiceNumber || context?.invoiceNumber
  const amount = amountText(payment.data?.amount || payment.data?.amountDue, payment.data?.currency)
  const projectHref = context?.projectReference ? `/app/projects/${context.projectReference}` : null
  const backLink = projectHref
    ? <ButtonLink to={projectHref}>Back to the project</ButtonLink>
    : <ButtonLink to="/app/projects" variant="secondary">Back to projects</ButtonLink>

  let content
  if (!organizationMatches) {
    content = <StripeResult tone="warning" title="Different workspace">
      <p role="status">This payment belongs to a different workspace than the one currently open. Switch to that workspace and open the invoice again.</p>
      <div className="actions">{backLink}</div>
    </StripeResult>
  } else if (!paymentRequestId) {
    content = <StripeResult tone="warning" title="Payment details unavailable">
      <p role="status">The original invoice payment could not be restored. Open the project invoice to see its balance. Nothing new was charged.</p>
      <div className="actions">{backLink}</div>
    </StripeResult>
  } else if (payment.loading) {
    content = <section className="panel stripe-result-loading"><Loading label="Checking payment status…" /></section>
  } else if (payment.error) {
    content = <StripeResult tone="danger" title="Payment status unavailable">
      <p role="alert">{payment.error.message || 'The payment status could not be loaded.'}</p>
      <p>Try again, or open the project invoice to see its balance.</p>
      {payment.error.requestId && <p className="stripe-support-reference">Support reference: {payment.error.requestId}</p>}
      <div className="actions">
        <Action variant="secondary" onClick={payment.reload}>Try again</Action>
        {backLink}
      </div>
    </StripeResult>
  } else if (status) {
    content = <StripeResult
      tone={resultTones[status.tone] || 'warning'}
      icon={status.label === 'Processing' || status.label === 'Pending' ? Clock3 : undefined}
      title="Payment status"
      badge={<Badge tone={status.tone}>{status.label}</Badge>}
    >
      <p>{status.detail}</p>
      {canceled && <p>No replacement payment request was created.</p>}
      <dl className="sage-account-facts stripe-account-facts">
        <div><dt>Invoice</dt><dd>{invoiceNumber || '—'}</dd></div>
        <div><dt>Amount</dt><dd>{amount || '—'}</dd></div>
        <div><dt>Project</dt><dd>{context?.projectReference || '—'}</dd></div>
      </dl>
      <div className="actions">{backLink}</div>
    </StripeResult>
  }

  return <>
    <PageHeader
      title={canceled ? 'Payment canceled' : 'Invoice payment'}
      description={canceled
        ? 'Checkout was left before a new charge. The original payment request is unchanged.'
        : 'This page shows the payment status already stored for the invoice. Arriving here does not mark the invoice paid.'}
    />
    {content}
  </>
}
