import { Check } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { customerQuotePath, invoiceListPath, salesOrdersPath } from '../../api/projects'
import { Action } from '../workspace/Elements'

const quoteGrants = ['products.view', 'master_data.view', 'clients.view']

/**
 * The project's journey in three steps: Quote → Client approval → Invoice.
 * Shows where the project is and one button for the next thing to do.
 */
export function ProjectProgress({ project, goTo }) {
  const workspace = useWorkspace()
  const reference = project.reference
  const canQuote = quoteGrants.every(grant => workspace.can(grant))
  const canInvoice = canQuote && workspace.can('invoices.view')
  // Each step is only checked once the one before it has happened.
  const quote = useResource(canQuote ? customerQuotePath(workspace.base, reference) : null)
  const orders = useResource(canQuote && quote.data?.issued ? salesOrdersPath(workspace.base, reference) : null)
  const invoices = useResource(canInvoice && orders.data?.items?.length ? invoiceListPath(workspace.base, reference) : null)

  const issuedQuote = quote.data?.issued ? quote.data.quote : null
  const order = orders.data?.items?.[0]
  const issuedInvoices = (invoices.data?.items || []).filter(item => item.status === 'issued')

  const steps = [
    {
      key: 'quote', title: 'Quote', tab: 'quote', action: 'Build the quote',
      done: Boolean(issuedQuote),
      detail: issuedQuote ? `${issuedQuote.quoteNumber} sent` : 'Add products, price them and issue the quote.',
      known: canQuote,
    },
    {
      key: 'order', title: 'Client approval', tab: 'order', action: 'Record approval',
      done: Boolean(order),
      detail: order ? `Order ${order.orderNumber} confirmed` : 'Record the client’s approval to create the order.',
      known: canQuote,
    },
    {
      key: 'invoice', title: 'Invoice', tab: 'invoice', action: 'Create invoice',
      done: issuedInvoices.length > 0,
      detail: issuedInvoices.length
        ? `${issuedInvoices.map(item => item.invoiceNumber).slice(0, 2).join(', ')}${issuedInvoices.length > 2 ? ` +${issuedInvoices.length - 2}` : ''} issued`
        : 'Bill the client for the confirmed order.',
      known: canInvoice,
    },
  ]
  const loading = quote.loading || orders.loading || invoices.loading
  const next = steps.find(step => step.known && !step.done)
  const allDone = steps.every(step => step.done)

  return <section className="panel project-progress" aria-label="Project progress" aria-busy={loading}>
    <div className="project-progress-head">
      <h2>Progress</h2>
      {!loading && next && <Action onClick={() => goTo(next.tab)}>{next.action}</Action>}
    </div>
    <ol className="project-progress-steps">
      {steps.map((step, index) => {
        const current = !loading && next?.key === step.key
        return <li key={step.key} className={step.done ? 'is-done' : current ? 'is-current' : ''}>
          <button type="button" onClick={() => goTo(step.tab)} aria-current={current ? 'step' : undefined}>
            <span className="project-progress-mark" aria-hidden="true">{step.done ? <Check size={14} /> : index + 1}</span>
            <span className="project-progress-text">
              <strong>{step.title}</strong>
              <small>{loading ? 'Checking…' : step.known ? step.detail : 'Access needed to see this step.'}</small>
            </span>
          </button>
        </li>
      })}
    </ol>
    {!loading && allDone && <p className="muted project-progress-note">All set — this project has been quoted, approved and invoiced.</p>}
  </section>
}
