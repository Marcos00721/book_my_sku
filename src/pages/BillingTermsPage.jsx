import { ButtonLink } from '../components/common/ButtonLink'
import { PageLoader } from '../components/common/Loader'
import { CheckoutTerms } from '../components/workspace/CheckoutTerms'
import { ErrorNotice, PageHeader } from '../components/workspace/Elements'
import { useAuthSession } from '../hooks/useAuthSession'
import { useResource } from '../hooks/useResource'
import '../styles/billing.css'

/**
 * /billing-terms: where the "Read recurring terms" link and Stripe's consent
 * line point. It shows the offer the server holds for the signed-in account
 * (prices, durations, seats) and nothing else: no terms text is written here.
 */
export function BillingTermsPage() {
  const auth = useAuthSession()
  const signedIn = Boolean(auth.session?.user?.email_confirmed_at)
  const journey = useResource(signedIn ? '/onboarding/journey' : null)

  if (auth.loading) return <PageLoader label="Checking your sign-in…" />
  if (!signedIn)
    return (
      <div className="setup-layout">
        <PageHeader
          title="Billing terms"
          description="Sign in to see the recurring billing terms offered to your account."
        />
        <ButtonLink variant="secondary" to="/login">Sign in</ButtonLink>
      </div>
    )
  if (journey.loading) return <PageLoader label="Loading your billing terms…" />
  if (journey.error)
    return (
      <div className="setup-layout">
        <PageHeader title="Billing terms" />
        <ErrorNotice error={journey.error} retry={journey.reload} />
      </div>
    )

  const preview = journey.data?.offer
  if (!preview?.offer?.phases?.length)
    return (
      <div className="setup-layout">
        <PageHeader
          title="Billing terms"
          description="There is no billing offer to show for this account right now."
        />
        <ButtonLink variant="secondary" to="/continue">Continue</ButtonLink>
      </div>
    )
  return (
    <div className="setup-layout">
      <PageHeader
        title="Billing terms"
        description="The recurring billing offer for your account, as it stands now."
      />
      <section className="panel billing-panel" aria-label="Recurring billing terms">
        <CheckoutTerms preview={preview} readOnly />
        {preview.consent?.termsVersion && (
          <p className="muted">Terms version: {preview.consent.termsVersion}</p>
        )}
      </section>
    </div>
  )
}
