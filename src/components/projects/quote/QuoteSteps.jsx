import { Check } from 'lucide-react'

/**
 * The "1 Prices → 2 Decoration → 3 Combine → 4 Quote" bar.
 * steps: [{ key, label, done }]. Every step can be opened at any time.
 */
export function QuoteSteps({ steps, current, onSelect }) {
  return <ol className="quote-steps" aria-label="Quote steps">
    {steps.map((step, index) => {
      const active = step.key === current
      return <li key={step.key} className={[active && 'is-active', step.done && 'is-done'].filter(Boolean).join(' ')}>
        <button type="button" onClick={() => onSelect(step.key)} aria-current={active ? 'step' : undefined}>
          <span className="quote-step-number" aria-hidden="true">{step.done ? <Check size={14} /> : index + 1}</span>
          <span className="quote-step-label">{step.label}</span>
          {step.done && <span className="sr-only">(done)</span>}
        </button>
      </li>
    })}
  </ol>
}
