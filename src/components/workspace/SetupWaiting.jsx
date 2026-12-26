import { LoaderCircle } from 'lucide-react'
import { Status } from './Elements'

/**
 * One quiet panel for a step the server finishes by itself. It has no button:
 * the setup page looks again on its own and moves on when the step is done.
 */
export function SetupWaiting({ title, status = 'in progress', children }) {
  return (
    <section
      className="panel setup-preparation-panel"
      aria-label={title}
      aria-live="polite"
    >
      <div className="setup-preparation-heading">
        <span className="setup-preparation-icon" aria-hidden="true">
          <LoaderCircle size={24} className="spin" />
        </span>
        <div className="setup-preparation-copy">
          <h2>{title}</h2>
          <p className="muted">{children}</p>
        </div>
        <Status value={status} />
      </div>
    </section>
  )
}
