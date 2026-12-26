// Journey steps that belong to the application screen (/register).
export const registerActions = new Set([
  'verify_email',
  'choose_onboarding',
  'resume_registration',
  'submit_application',
  'correct_application',
  'await_review',
  'await_offer',
])

// Journey steps that belong to the setup screen (/setup).
export const setupActions = new Set([
  'complete_company',
  'prepare_workspace',
  'review_offer',
  'refresh_billing',
  'wait_platform',
  'wait_billing',
  'wait_provisioning',
  'review_and_start',
  'recover_payment',
  'activate_workspace',
])

export function setupStepFromJourney(journey, { editing = false } = {}) {
  const setup = journey?.setup
  if (!setup || !setup.complete || editing) return 'company'

  // A support or preparation action does not establish payment completion.
  return journey?.billing?.billingEligible === true ? 'workspace' : 'payment'
}
