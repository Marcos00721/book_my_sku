import { Check, CircleSlash } from 'lucide-react'
import { leadSteps, leadStepState } from '../../services/leads'
import { LinkedLeadProject } from './LeadConversion'

function guidance(lead) {
  switch (lead.stage) {
    case 'new': return { title: 'Next: review the request', text: 'Check the details with the customer, then start reviewing.' }
    case 'reviewing': return { title: 'Next: decide if it’s a fit', text: 'Mark it qualified when the customer wants to go ahead, or close it if not.' }
    case 'qualified': return lead.clientId
      ? { title: 'Ready to become a project', text: 'Convert it to start the project with this client.' }
      : { title: 'Waiting for client selection', text: 'Link a client before this lead can become a project.' }
    case 'converted': return { title: 'Done: this lead is now a project' }
    default: return { title: 'Stage unknown', text: 'Refresh to load the latest details.' }
  }
}

/**
 * Where the lead is on its way to a project and what to do next. The main next step
 * sits in the page header; this strip holds the less common moves (return, close, reopen).
 */
export function LeadProgress({ lead, reference, actions }) {
  if (lead.stage === 'closed') {
    return (
      <section className="panel lead-progress lead-progress--closed" aria-label="Lead progress">
        <CircleSlash size={18} aria-hidden="true" />
        <div>
          <h2>Lead closed</h2>
          <p>{lead.closeReason ? <>Reason: <span>{lead.closeReason}</span></> : 'No reason was recorded.'}</p>
        </div>
        {actions && <div className="lead-next-actions">{actions}</div>}
      </section>
    )
  }
  const next = guidance(lead)
  return (
    <section className="panel lead-progress" aria-label="Lead progress">
      <ol className="lead-steps">
        {leadSteps.map((step, index) => {
          const state = leadStepState(step.key, lead.stage)
          return (
            <li key={step.key} className={`lead-step is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="lead-step-marker" aria-hidden="true">{state === 'done' ? <Check size={13} strokeWidth={3} /> : index + 1}</span>
              <span className="lead-step-label">{step.label}</span>
              {state === 'done' && <span className="sr-only">(done)</span>}
            </li>
          )
        })}
      </ol>
      <div className="lead-next">
        <div className="lead-next-text">
          <h2>{next.title}</h2>
          {next.text && <p>{next.text}</p>}
          {lead.stage === 'converted' && <LinkedLeadProject lead={lead} reference={reference} />}
        </div>
        {actions && <div className="lead-next-actions">{actions}</div>}
      </div>
    </section>
  )
}
