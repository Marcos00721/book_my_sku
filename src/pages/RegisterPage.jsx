import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Building2,
  Globe,
  LayoutDashboard,
  Mail,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/auth/AuthLayout'
import { AuthNotice } from '../components/auth/AuthNotice'
import { AuthPageContent } from '../components/auth/AuthPageContent'
import { RegistrationIdentity } from '../components/auth/RegistrationIdentity'
import { UnifiedRegistration } from '../components/auth/UnifiedRegistration'
import { Button } from '../components/common/Button'
import { ButtonLink } from '../components/common/ButtonLink'
import { AppFormProvider } from '../components/forms/AppFormProvider'
import { FormCheckbox } from '../components/forms/FormCheckbox'
import { FormSubmitButton } from '../components/forms/FormSubmitButton'
import { FormPhoneField } from '../components/forms/FormPhoneField'
import { FormTextField } from '../components/forms/FormTextField'
import { useAppForm } from '../components/forms/useAppForm'
import { formatNumber } from '../utils/phone'
import { api, ApiError } from '../services/api'
import { useAuthSession } from '../hooks/useAuthSession'
import { getAuthClient } from '../services/auth'
import { useJourneyStatus } from '../hooks/useJourneyStatus'
import { hasPendingInvitation } from '../services/invitation'
import { clearSignup } from '../services/signupDraft'
import { setupActions } from '../utils/setupProgress'
import {
  registerFormSchema,
  registrationApplicationSchema,
  onboardingStatusSchema,
} from '../schemas/authSchemas'

// A later check never comes sooner than this after the last one.
const MIN_CHECK_GAP_MS = 60000
// Automatic checks stop after this many; the button still works.
const AUTO_CHECK_LIMIT = 5

const defaultValues = {
  firstName: '',
  lastName: '',
  email: '',
  contactNumber: '',
  companyName: '',
  companyWebsite: '',
  termsAccepted: false,
}

export function RegisterPage() {
  const { session, loading, error } = useAuthSession()
  const navigate = useNavigate()
  const unifiedEnabled = import.meta.env.VITE_REGISTRATION_HOOK_ENABLED !== 'false'
  const invitationSignup = hasPendingInvitation()

  if (!loading && invitationSignup && session?.user.email_confirmed_at)
    return <Navigate to="/team/accept" replace />

  if (!loading && unifiedEnabled && !invitationSignup && (!session || !session.user.email_confirmed_at))
    return <UnifiedRegistration session={session} />

  return (
    <AuthLayout variant="register" tone="lagoon">
      <AuthPageContent
        id="register-title"
        eyebrow="Make room for what's next"
        title={invitationSignup ? 'Join your team.' : 'Start something great.'}
        description={invitationSignup ? 'Create your sign-in to accept your team invitation.' : 'Check your application status and continue setting up your workspace.'}
      >
        {error && (
          <AuthNotice tone="error" icon>
            {error.message}
          </AuthNotice>
        )}
        {loading ? (
          <p role="status">Loading your account...</p>
        ) : session?.user?.email_confirmed_at ? (
          <RegistrationApplication
            key={`${session.user.id}:${session.user.email}:${session.user.email_confirmed_at}`}
            session={session}
          />
        ) : (
          <RegistrationIdentity session={session} invitation={invitationSignup} />
        )}
        {session ? (
          // Already signed in here, so "Sign in" would lead nowhere.
          <p className="auth-switch">
            Not {session.user.email}?{' '}
            <button
              type="button"
              className="app-link"
              onClick={async () => {
                await getAuthClient().auth.signOut()
                navigate('/login', { replace: true })
              }}
            >
              Use another account
            </button>
          </p>
        ) : (
          <p className="auth-switch">
            Already have an account?{' '}
            <Link to="/login" className="app-link">
              Sign in
            </Link>
          </p>
        )}
      </AuthPageContent>
    </AuthLayout>
  )
}

function RegistrationApplication({ session }) {
  const registerForm = useAppForm(registerFormSchema, {
    defaultValues: { ...defaultValues, email: session.user.email },
  })
  const { reset, setValue } = registerForm
  const [error, setError] = useState(null)
  const [application, setApplication] = useState(null)
  const [termsVersion, setTermsVersion] = useState(null)
  const [phase, setPhase] = useState(null)
  const [recovery, setRecovery] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState(false)
  const submission = useRef(null)
  const retryAfter = useRef(0)
  const resumeAfter = useRef(0)
  const autoChecks = useRef(0)

  // The email is confirmed, so the saved sign-up fields are no longer needed.
  useEffect(() => clearSignup(), [])

  const loadStatus = useCallback(async (signal) => {
    if (Date.now() < resumeAfter.current)
      throw new ApiError('Your application is still processing. Please wait a minute before checking again.', {
        status: 429, code: 'RATE_LIMITED', retryAfterMs: resumeAfter.current - Date.now(),
      })
    const response = import.meta.env.VITE_REGISTRATION_HOOK_ENABLED !== 'false'
      ? await api.post('/registration/resume', {}, { signal })
      : await api.get('/onboarding/me', { signal })
    const result = onboardingStatusSchema.safeParse(response?.data)
    if (!result.success)
      throw new ApiError(
        'The server returned an unexpected registration status. Please try again.',
        { status: 502, code: 'INVALID_RESPONSE' },
      )
    if (result.data.phase === 'awaiting_email_verification')
      resumeAfter.current = Date.now() + 60000
    return result.data
  }, [])

  function applyStatus(status) {
    setApplication(status.application)
    setTermsVersion(status.termsVersion)
    setPhase(status.phase || null)
    setRecovery(status.recovery || null)
  }

  useEffect(() => {
    const controller = new AbortController()
    loadStatus(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) applyStatus(status)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [loadStatus])

  async function refreshStatus() {
    setError(null)
    setRefreshing(true)
    try {
      applyStatus(await loadStatus())
      setEditing(false)
    } catch (failure) {
      setError(failure)
    } finally {
      setRefreshing(false)
    }
  }

  // While the saved details are still being processed, check again without a
  // click: after the server's one-minute wait, then less and less often.
  const processing =
    !loading && !application && !recovery && phase === 'awaiting_email_verification'
  useEffect(() => {
    if (!processing || refreshing || autoChecks.current >= AUTO_CHECK_LIMIT)
      return undefined
    const wait =
      Math.max(resumeAfter.current - Date.now(), 0) +
      1000 +
      Math.min(240000, MIN_CHECK_GAP_MS * (2 ** autoChecks.current - 1))
    function check() {
      // A hidden tab waits until it is looked at again.
      if (document.visibilityState !== 'visible') {
        document.addEventListener('visibilitychange', check, { once: true })
        return
      }
      autoChecks.current += 1
      void refreshStatus()
    }
    const timer = setTimeout(check, wait)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
    // refreshStatus only uses stable setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processing, refreshing])

  function correctApplication() {
    reset({
      firstName: application.firstName ?? '',
      lastName: application.lastName ?? '',
      email: application.email,
      contactNumber: formatNumber(application.contactNumber ?? ''),
      companyName: application.companyName,
      companyWebsite: application.companyWebsite ?? '',
      termsAccepted: false,
    })
    setError(null)
    setEditing(true)
  }

  async function handleRegisterSubmit(values) {
    setError(null)
    if (Date.now() < retryAfter.current) {
      setError(
        new ApiError('Please wait before trying again.', {
          status: 429,
          code: 'RATE_LIMITED',
        }),
      )
      return
    }
    try {
      if (!termsVersion)
        throw new Error('Load the registration terms before submitting.')
      const payload = {
        ...values,
        termsVersion,
        ...(editing ? { expectedRevision: application.revision } : {}),
      }
      // Reuse the backend-required UUID when retrying the same submitted details.
      if (
        JSON.stringify(submission.current?.payload) !== JSON.stringify(payload)
      ) {
        submission.current = {
          key: crypto.randomUUID(),
          payload,
        }
      }

      const response = await api[editing ? 'put' : 'post'](
        editing ? '/onboarding/me' : '/onboarding',
        submission.current.payload,
        { idempotencyKey: submission.current.key },
      )
      const result = registrationApplicationSchema.safeParse(response?.data)
      if (!result.success)
        throw new ApiError(
          'The server returned an unexpected registration response. Retry the same details to recover your application.',
          { status: 502, code: 'INVALID_RESPONSE' },
        )
      submission.current = null
      setEditing(false)
      setApplication(result.data)
    } catch (failure) {
      if (failure.status > 0 && failure.status < 500) submission.current = null
      if (failure.retryAfterMs)
        retryAfter.current = Date.now() + failure.retryAfterMs
      for (const detail of failure.fields || []) {
        if (Object.hasOwn(defaultValues, detail.field))
          registerForm.setError(detail.field, {
            type: 'server',
            message: detail.message,
          })
      }
      setError(failure)
      if (
        ['TERMS_UPDATED', 'APPLICATION_EXISTS', 'APPLICATION_CHANGED'].includes(
          failure.code,
        )
      ) {
        try {
          applyStatus(await loadStatus())
          if (failure.code === 'TERMS_UPDATED') setValue('termsAccepted', false)
          else setEditing(false)
        } catch (refreshFailure) {
          setError(refreshFailure)
        }
      }
    }
  }

  return (
    <div className="space-y-lg">
      {error && (
        <AuthNotice tone="error" icon>
          <p>{error.message}</p>
          {error.requestId && (
            <p className="auth-notice-detail break-all">
              Support reference: {error.requestId}
            </p>
          )}
          {error.status === 401 && (
            <Link className="app-link" to="/login">
              Sign in again to continue
            </Link>
          )}
        </AuthNotice>
      )}
      {loading ? (
        <p role="status">Loading your application...</p>
      ) : application && !editing ? (
        <ApplicationStatus
          application={application}
          refreshing={refreshing}
          refreshStatus={refreshStatus}
          correctApplication={correctApplication}
        />
      ) : phase === 'awaiting_email_verification' && !recovery ? (
        <AuthNotice title="We’re checking your application">
          <p>Your email is verified. Your saved registration details are still being processed. This page checks again by itself in about a minute.</p>
          <Button
            variant="secondary"
            disabled={refreshing}
            onClick={refreshStatus}
            aria-busy={refreshing}
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={refreshing ? 'motion-safe:animate-spin' : undefined}
            />
            {refreshing ? 'Refreshing…' : 'Refresh application status'}
          </Button>
        </AuthNotice>
      ) : recovery === 'retry_or_contact_support' ? (
        <AuthNotice title="We’re checking your request">
          <p>Please refresh later or contact support. We will not create another application automatically.</p>
          <Button
            variant="secondary"
            disabled={refreshing}
            onClick={refreshStatus}
            aria-busy={refreshing}
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={refreshing ? 'motion-safe:animate-spin' : undefined}
            />
            {refreshing ? 'Refreshing…' : 'Refresh application status'}
          </Button>
        </AuthNotice>
      ) : !termsVersion ? (
        <Button
          variant="secondary"
          disabled={refreshing}
          onClick={refreshStatus}
          aria-busy={refreshing}
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={refreshing ? 'motion-safe:animate-spin' : undefined}
          />
          {refreshing ? 'Retrying…' : 'Retry loading application'}
        </Button>
      ) : (
        <AppFormProvider
          form={registerForm}
          onSubmit={handleRegisterSubmit}
          animated={false}
          aria-labelledby="register-title"
          className="space-y-lg"
        >
          {recovery === 'accept_current_terms' && <AuthNotice>Review and accept the current terms before resubmitting your application.</AuthNotice>}
          <div className="grid grid-cols-1 gap-lg sm:grid-cols-2">
            <FormTextField
              name="firstName"
              label="First name"
              autoComplete="given-name"
              placeholder="Alex"
              icon={<UserRound />}
              maxLength={80}
              required
            />
            <FormTextField
              name="lastName"
              label="Last name (optional)"
              autoComplete="family-name"
              placeholder="Morgan"
              icon={<UserRound />}
              maxLength={80}
            />
          </div>
          <FormTextField
            name="email"
            label="Email address"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@company.com"
            icon={<Mail />}
            maxLength={254}
            readOnly
            hint="Your verified sign-in email."
            required
          />
          <FormPhoneField
            name="contactNumber"
            label="Phone"
            placeholder=""
            showCountryCode={false}
            required
          />
          <FormTextField
            name="companyName"
            label="Company name"
            autoComplete="organization"
            placeholder="Your company or team"
            icon={<Building2 />}
            maxLength={160}
            required
          />
          <FormTextField
            name="companyWebsite"
            label="Company website (optional)"
            autoComplete="url"
            placeholder="https://example.com"
            icon={<Globe />}
            maxLength={500}
          />
          <div className="auth-terms">
            <FormCheckbox name="termsAccepted">
              I accept the registration terms ({termsVersion}).
              {import.meta.env.VITE_REGISTRATION_TERMS_URL && (
                <>
                  {' '}
                  <a
                    className="app-link"
                    href={import.meta.env.VITE_REGISTRATION_TERMS_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read terms
                  </a>
                </>
              )}
            </FormCheckbox>
          </div>
          <FormSubmitButton pendingLabel="Submitting application…" showArrow={false}>
            {editing ? 'Resubmit application' : 'Submit application'}
          </FormSubmitButton>
        </AppFormProvider>
      )}
    </div>
  )
}

// The saved application and what to do next. It keeps watching for the review
// result, so an approval moves on to setup without a click.
function ApplicationStatus({ application, refreshing, refreshStatus, correctApplication }) {
  const journey = useJourneyStatus()
  const reloadJourney = journey.reload
  const lastCheck = useRef(0)
  const nextAction = journey.data?.nextAction
  const reviewedStatus = journey.data?.application?.status
  const changed = Boolean(reviewedStatus) && reviewedStatus !== application.status
  const hasWorkspace = (journey.data?.workspaces?.items?.length || 0) > 0
  const watching = application.status === 'pending' && !journey.error

  // Coming back to this tab, for example from the approval email, checks at once.
  useEffect(() => {
    // Opening this screen has just checked.
    lastCheck.current = Date.now()
    function check() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastCheck.current < MIN_CHECK_GAP_MS) return
      lastCheck.current = Date.now()
      reloadJourney()
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [reloadJourney])

  // The review result arrived: load it once, with any feedback.
  useEffect(() => {
    if (changed) void refreshStatus()
    // refreshStatus only uses stable setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed])

  if (setupActions.has(nextAction)) return <Navigate to="/setup" replace />

  return (
    <>
      <RegistrationResult
        application={application}
        note={
          !watching
            ? null
            : journey.pollingExhausted
              ? 'Automatic checks have paused. Use Refresh status to check again.'
              : 'No need to refresh. When you are approved, this page moves on to setup by itself.'
        }
      />
      <div className="flex w-full flex-col gap-sm">
        {application.status === 'approved' && (
          <ButtonLink variant="primary" to="/setup">
            Continue to payment and company setup
            <ArrowRight size={16} aria-hidden="true" />
          </ButtonLink>
        )}
        {/* Only useful to someone who already has a workspace. */}
        {(hasWorkspace || journey.error) && (
          <ButtonLink variant="secondary" to="/app">
            <LayoutDashboard size={16} aria-hidden="true" />
            Open an existing workspace
          </ButtonLink>
        )}
        {application.status === 'rejected' && (
          <Button variant="secondary" onClick={correctApplication}>
            Correct application
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={refreshing}
          onClick={() => {
            lastCheck.current = Date.now()
            reloadJourney()
            void refreshStatus()
          }}
          aria-busy={refreshing}
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={refreshing ? 'motion-safe:animate-spin' : undefined}
          />
          {refreshing ? 'Refreshing…' : 'Refresh status'}
        </Button>
      </div>
    </>
  )
}

function RegistrationResult({ application, note = null }) {
  return (
    <AuthNotice
      title={
        application.status === 'pending'
          ? 'Application received'
          : 'Your application'
      }
    >
      <p className="break-words">
        {application.companyName} · {application.email}
      </p>
      <p className="auth-notice-muted">
        {application.status === 'pending'
          ? 'Your application is pending review.'
          : application.status === 'approved'
            ? 'Your application has been approved.'
            : 'Your existing application needs corrections before it can be reviewed again.'}
      </p>
      {application.status === 'rejected' && application.reason && (
        <p>Review feedback: {application.reason}</p>
      )}
      {note && <p className="auth-notice-muted">{note}</p>}
    </AuthNotice>
  )
}
