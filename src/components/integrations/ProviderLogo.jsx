import { MicrosoftMark } from '../mail/MicrosoftMark'
import '../../styles/integrations.css'

const files = { sage: '/logos/sage.svg', stripe: '/logos/stripe.svg' }

/** A service's own logo on a white tile, so brand colours stay right in dark mode. The heading beside it names the service. */
export function ProviderLogo({ provider }) {
  return <span className={`provider-logo is-${provider}`} aria-hidden="true">
    {files[provider] ? <img src={files[provider]} alt="" /> : <MicrosoftMark size={26} />}
  </span>
}
