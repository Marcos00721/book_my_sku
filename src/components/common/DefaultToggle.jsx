import { Star } from 'lucide-react'
import { Tooltip } from './Tooltip'

/**
 * Pill that marks a record as the default for one purpose (e.g. "Primary",
 * "Billing"). Pressed = this record is the default; clicking toggles it.
 * `title` replaces the hint, for example to say why the pill is disabled.
 */
export function DefaultToggle({ label, active, setLabel, clearLabel, title, ...props }) {
  const name = active ? clearLabel : setLabel
  return (
    <Tooltip content={title || name}>
      <button type="button" className="default-toggle" aria-pressed={active} aria-label={name} {...props}>
        <Star size={14} aria-hidden="true" fill={active ? 'currentColor' : 'none'} />
        {label}
      </button>
    </Tooltip>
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
