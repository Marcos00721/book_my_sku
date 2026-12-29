// The built-in page at /terms, unless the terms are published somewhere else.
const termsUrl = import.meta.env.VITE_REGISTRATION_TERMS_URL || '/terms'

/** Opens the terms in a new tab, so a half-filled form is never lost. */
export function TermsLink({ children = 'Terms and Conditions' }) {
  return (
    <a className="app-link" href={termsUrl} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}
