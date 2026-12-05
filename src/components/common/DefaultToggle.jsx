import { Star } from 'lucide-react'

/**
 * Pill that marks a record as the default for one purpose (e.g. "Primary",
 * "Billing"). Pressed = this record is the default; clicking toggles it.
 */
export function DefaultToggle({ label, active, setLabel, clearLabel, ...props }) {
  const name = active ? clearLabel : setLabel
  return (
    <button type="button" className="default-toggle" aria-pressed={active} aria-label={name} title={props.title || name} {...props}>
      <Star size={14} aria-hidden="true" fill={active ? 'currentColor' : 'none'} />
      {label}
    </button>
  )
}

/** Read-only version for people who cannot change defaults. */
export function DefaultBadges({ labels }) {
  if (!labels.length) return null
  return (
    <ul className="default-badges" aria-label="Defaults">
      {labels.map(label => <li key={label}><Star size={12} aria-hidden="true" fill="currentColor" />{label}</li>)}
    </ul>
  )
}
