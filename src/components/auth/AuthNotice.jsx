import { CircleAlert } from 'lucide-react'

/**
 * Message box on the sign-in screens: grey for information, red for problems.
 * `icon` is true for the alert icon, or an element such as a spinner.
 */
export function AuthNotice({ tone = 'info', title, icon, children }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`auth-notice auth-notice-${tone}`}
    >
      {icon && (
        <span className="auth-notice-icon" aria-hidden="true">
          {icon === true ? <CircleAlert /> : icon}
        </span>
      )}
      <div className="auth-notice-body">
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  )
}
