import { AlertTriangle, Check } from 'lucide-react'
import { stateLabel } from './journeySteps'

/**
 * The step bar at the top of a project: Products → Quote → Approval → Invoice.
 * Done steps show a check, the step on screen is highlighted, and the step we
 * suggest next gets a soft "next" ring. Every step can be opened at any time.
 */
export function JourneyStepper({ steps, current, recommended, onSelect }) {
  return <nav className="journey-stepper" aria-label="Project progress">
    <ol style={{ '--journey-steps': steps.length }}>
      {steps.map(step => {
        const isCurrent = step.key === current
        const isNext = step.key === recommended && !isCurrent && step.state !== 'done'
        const className = ['journey-step', `is-${step.state}`, isCurrent && 'is-current', isNext && 'is-next'].filter(Boolean).join(' ')
        return <li key={step.key} className={className}>
          <button type="button" onClick={() => onSelect(step.key)} aria-current={isCurrent ? 'step' : undefined}
            aria-label={`Step ${step.number}: ${step.label} (${isNext ? 'next' : stateLabel(step).toLowerCase()})`}>
            <span className="journey-dot" aria-hidden="true">
              {step.state === 'done' ? <Check size={15} strokeWidth={2.75} />
                : step.state === 'attention' ? <AlertTriangle size={14} strokeWidth={2.5} />
                  : step.number}
            </span>
            <span className="journey-step-text" aria-hidden="true">
              <span className="journey-step-label">{step.label}</span>
              <span className="journey-step-short">{step.state === 'loading' ? 'Checking…' : step.short}</span>
            </span>
          </button>
        </li>
      })}
    </ol>
  </nav>
}
