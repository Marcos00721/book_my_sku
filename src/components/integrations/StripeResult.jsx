import { CheckCircle2, CircleAlert, CircleX, LoaderCircle } from 'lucide-react'
import '../../styles/sage.css'
import '../../styles/stripe.css'

const icons = {
  pending: LoaderCircle,
  success: CheckCircle2,
  warning: CircleAlert,
  danger: CircleX,
}

// The single result card on the pages Stripe sends people back to.
// Those pages load on a full redirect, so this pulls in its own styles.
export function StripeResult({ tone = 'pending', icon, title, badge, children }) {
  const Icon = icon || icons[tone] || CircleAlert
  return (
    <section className="panel stripe-result">
      <span className={`stripe-result-icon is-${tone}`}>
        <Icon size={24} aria-hidden="true" className={tone === 'pending' ? 'spin' : undefined} />
      </span>
      <div className="stripe-result-body">
        <div className="stripe-result-title">
          <h2>{title}</h2>
          {badge}
        </div>
        {children}
      </div>
    </section>
  )
}
