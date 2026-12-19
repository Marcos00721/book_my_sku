import '../../styles/status-pills.css'

/**
 * The status pills above a list, the same on every list page.
 *   label     names the group for screen readers, e.g. "Client status"
 *   options   [{ value, label, count }]; leave count out when it isn't known
 *   value     the pill that is on
 *   onChange  (value) => void
 */
export function StatusPills({ label, options, value, onChange }) {
  return (
    <div className="status-pills" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value || 'all'}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count != null && <span className="status-pill-count">{option.count}</span>}
        </button>
      ))}
    </div>
  )
}
