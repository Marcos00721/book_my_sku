import { Shield } from 'lucide-react'
import { BrandMark } from './BrandMark'

export function AuthLayout({ variant, tone, wide = false, footer = 'Secure access to your business workspace', children }) {
  const shellClass = ['auth-shell', 'theme-light', `auth-${variant}`, tone && `auth-${tone}`, wide && 'auth-wide']
    .filter(Boolean)
    .join(' ')

  // Sign-in screens are always light. `theme-light` keeps this card light even
  // where it is shown inside a workspace address (a signed-out deep link).
  return (
    <div className={shellClass}>
      <main className="auth-main">
        <div className="auth-form-wrap">
          <div className="auth-form" key={variant}>
            <div className="auth-brand">
              <BrandMark />
            </div>
            {children}
          </div>
        </div>
        <footer className="auth-footer">
          <Shield size={14} aria-hidden="true" />
          <span>{footer}</span>
        </footer>
      </main>
    </div>
  )
}
