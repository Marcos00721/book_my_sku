import { dateLabel, money } from '../../utils/format'

function phaseDuration(phase) {
  return phase.months == null
    ? 'Renews monthly'
    : `For ${phase.months} month${phase.months === 1 ? '' : 's'}`
}

export function CheckoutTerms({
  preview,
  checked,
  change,
  disabled = false,
  subscriptionCheckout = preview.checkoutMode === 'subscription',
  seats = null,
  updating = false,
  // Show the prices only, with no box to tick (the billing terms page).
  readOnly = false,
  children,
}) {
  const hasFreePhase =
    preview.firstCharge?.trialMonths > 0 ||
    preview.offer.phases.some((phase) => phase.unitAmountMinor === 0)
  return (
    <div className={children ? 'billing-checkout-layout' : undefined}>
      <div className={children ? 'billing-offer-details' : undefined}>
        {children && <h3>Plan pricing</h3>}
        {seats}
        <div
          className={`billing-quote${updating ? ' is-updating' : ''}`}
          aria-busy={updating || undefined}
        >
          <div className="billing-phases">
            {preview.offer.phases.map((phase, index) => (
              <div className="price-phase price-phase--split" key={index}>
                <div>
                  <span className="eyebrow">
                    {phase.kind === 'standard'
                      ? 'THEN, ONGOING'
                      : phase.kind.toUpperCase()}
                  </span>
                  <strong>
                    {money(phase.unitAmountMinor, preview.offer.currency)}
                  </strong>
                  <small>per seat / {preview.offer.interval}</small>
                  {!subscriptionCheckout && <small>{phaseDuration(phase)}</small>}
                </div>
                {subscriptionCheckout && (
                  <div className="price-phase-total">
                    <span className="eyebrow">
                      {preview.initialQuantity} seat{preview.initialQuantity === 1 ? '' : 's'} × {money(phase.unitAmountMinor, preview.offer.currency)}
                    </span>
                    <strong>{money(phase.unitAmountMinor * preview.initialQuantity, preview.offer.currency)}</strong>
                    <small>per {preview.offer.interval} · {phaseDuration(phase)}</small>
                  </div>
                )}
              </div>
            ))}
          </div>
          {subscriptionCheckout && preview.firstCharge && (
            <div className="notice" aria-label="First charge estimate">
              <p>
                {preview.firstCharge.trialMonths > 0 ? 'First installment after the trial: ' : 'First installment at Checkout: '}
                <strong>{money(preview.firstCharge.amountMinor, preview.firstCharge.currency)}</strong>
                {' '}total for {preview.firstCharge.quantity} seat{preview.firstCharge.quantity === 1 ? '' : 's'}.
              </p>
              {preview.firstCharge.trialMonths > 0 && (
                <p>
                  Estimated date: {dateLabel(preview.firstCharge.estimatedAt)} if you complete Checkout now.
                  {' '}Your {preview.firstCharge.trialMonths}-month trial starts when Checkout creates your subscription; the actual charge date depends on when you complete it.
                </p>
              )}
              {preview.firstCharge.amountMinor === 0 && <p>This installment is zero due. Review the later paid phases above.</p>}
            </div>
          )}
          <p className="muted">
            {subscriptionCheckout
              ? `Includes ${preview.initialQuantity} paid seat${preview.initialQuantity === 1 ? '' : 's'}, including you. Adding more seats later may cost extra.`
              : `Starts with ${preview.initialQuantity} owner seat. Pending invitations reserve paid seats.`}
            {hasFreePhase ? ' A card is needed even for the free months.' : ''}
            {preview.taxes === 'not_enabled' ? ' No tax is added to these prices.' : ''}
          </p>
        </div>
      </div>
      {!readOnly && <div className={children ? 'billing-consent' : undefined}>
        {children && <h3>Review &amp; pay</h3>}
        {children && <p className="muted">Tick the box to agree, then finish on Stripe’s secure page.</p>}
        <label className="check-label">
          <input
            type="checkbox"
            required
            checked={checked}
            disabled={disabled}
            onChange={(event) => change(event.target.checked)}
          />
          <span>
            I agree to recurring billing at the prices and durations shown above.{' '}
            <a
              className="app-link"
              href={preview.consent.termsUrl}
              target="_blank"
              rel="noreferrer"
            >
              Read recurring terms
            </a>
          </span>
        </label>
        {children}
      </div>}
    </div>
  )
}
