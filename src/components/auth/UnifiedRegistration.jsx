import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Building2, Globe, Mail, UserRound } from 'lucide-react'
import { AuthLayout } from './AuthLayout'
import { AuthNotice } from './AuthNotice'
import { AuthPageContent } from './AuthPageContent'
import { AppFormProvider } from '../forms/AppFormProvider'
import { FormCheckbox } from '../forms/FormCheckbox'
import { FormPasswordField } from '../forms/FormPasswordField'
import { FormSubmitButton } from '../forms/FormSubmitButton'
import { FormPhoneField } from '../forms/FormPhoneField'
import { FormTextField } from '../forms/FormTextField'
import { useAppForm } from '../forms/useAppForm'
import { unifiedSignupSchema } from '../../schemas/authSchemas'
import { authConfigured, getAuthClient } from '../../services/auth'
import {
  clearSignupSent,
  readSignupDraft,
  readSignupSent,
  saveSignupDraft,
  saveSignupSent,
} from '../../services/signupDraft'

const termsVersion = import.meta.env.VITE_REGISTRATION_TERMS_VERSION || ''
const RESEND_WAIT_SECONDS = 60

// A refresh keeps the wait that is left since the last email.
// No answer came back (connection lost or timed out): the request may still have gone
// through, so say that instead of "failed". Never say whether the address has an account.
function unclearOutcome(failure) {
  const unanswered = !failure?.status || failure.status >= 500 || /fetch|network|timeout/i.test(failure.name || '')
  if (!unanswered) return failure
  return new Error('We could not confirm whether your request went through. Check your inbox, or try again in a minute.')
}

function resendWaitLeft(sent) {
  if (!sent) return 0
  return Math.max(0, RESEND_WAIT_SECONDS - Math.floor((Date.now() - sent.sentAt) / 1000))
}

export function UnifiedRegistration({ session }) {
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null)
  // A refresh comes back to "Check your email", not to an empty form.
  const [restored] = useState(() => (session ? null : readSignupSent()))
  const [email, setEmail] = useState(restored?.email || '')
  const [resendWait, setResendWait] = useState(session ? RESEND_WAIT_SECONDS : resendWaitLeft(restored))
  const [resending, setResending] = useState(false)
  const form = useAppForm(unifiedSignupSchema, { defaultValues: {
    ...readSignupDraft(), termsAccepted:false, password:'',
  } })

  // Keep what was typed (never the password or the terms tick) for a refresh.
  useEffect(() => {
    const subscription = form.watch((values) => saveSignupDraft(values))
    return () => subscription.unsubscribe()
  }, [form])

  useEffect(() => {
    if (!resendWait) return
    const until = Date.now() + resendWait * 1000
    const timer = window.setTimeout(() => setResendWait(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 1000)
    return () => window.clearTimeout(timer)
  }, [resendWait])

  async function submit(values) {
    setError(null)
    setMessage('')
    if (!termsVersion) {
      setError(new Error('Registration terms are not configured. Please contact support.'))
      return
    }
    try {
      const { data, error: signupError } = await getAuthClient().auth.signUp({
        email: values.email,
        password: values.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: { bookmysku_application: {
            firstName: values.firstName,
            lastName: values.lastName || '',
            email: values.email,
            companyName: values.companyName,
            contactNumber: values.contactNumber,
            companyWebsite: values.companyWebsite || '',
            termsAccepted: true,
            termsVersion,
          } },
        },
      })
      if (signupError) throw signupError
      setEmail(values.email)
      saveSignupSent(values.email)
      form.reset({ ...form.getValues(), password: '' })
      setResendWait(RESEND_WAIT_SECONDS)
      if (data.session?.user?.email_confirmed_at) {
        navigate('/continue', { replace: true })
      }
    } catch (failure) {
      setError(unclearOutcome(failure))
    }
  }

  async function resend(address = email) {
    if (!address || resendWait || resending) return
    setError(null)
    setResending(true)
    try {
      const { error: resendError } = await getAuthClient().auth.resend({
        type: 'signup', email: address,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
      if (resendError) throw resendError
      setMessage('If a confirmation can be sent, it will arrive shortly.')
      setResendWait(RESEND_WAIT_SECONDS)
    } catch (failure) {
      setResendWait(RESEND_WAIT_SECONDS)
      setError(unclearOutcome(failure))
    } finally { setResending(false) }
  }

  // Wrong address? Go back to the form with everything still filled in.
  function changeEmail() {
    clearSignupSent()
    setEmail('')
    setMessage('')
    setError(null)
    setResendWait(0)
  }

  const confirmationEmail = session?.user.email || email
  const awaitingConfirmation = Boolean(session || email)

  return (
    <AuthLayout variant="register" tone="lagoon" wide={!awaitingConfirmation}>
      <AuthPageContent
        id="register-title"
        title="A clear start for your business"
        description="Create your sign-in and send your company details together."
      >
        {!termsVersion && <AuthNotice tone="error" icon>Registration is not available because the current terms version is not configured.</AuthNotice>}
        {error && <AuthNotice tone="error" icon>{error.message}</AuthNotice>}
        {!authConfigured && <AuthNotice tone="error" icon>Account registration is not configured. Please contact support.</AuthNotice>}
        {awaitingConfirmation ? (
          <AuthNotice title={session ? 'Confirm your email' : 'Check your email'}>
            <p className="wrap-break-words">
              If <strong>{confirmationEmail}</strong> can be used for a new account, a confirmation link is on its way. Check your inbox and your spam folder, then open the link to send your application for review.
            </p>
            {message && <p className="auth-notice-muted">{message}</p>}
            <button
              type="button"
              className="app-link auth-resend"
              disabled={resendWait > 0 || resending}
              onClick={() => { void resend(confirmationEmail) }}
            >
              {resendWait ? `Resend the email in ${resendWait}s` : resending ? 'Sending…' : 'Resend confirmation email'}
            </button>
            <p className="auth-notice-muted">Already have an account? <Link className="app-link" to="/login">Sign in</Link> or <Link className="app-link" to="/forgot-password">reset your password</Link>.</p>
            {!session && (
              <p className="auth-notice-muted">
                Wrong address?{' '}
                <button type="button" className="app-link auth-resend" onClick={changeEmail}>Use a different email</button>
              </p>
            )}
          </AuthNotice>
        ) : (
          <AppFormProvider form={form} onSubmit={submit} animated={false} aria-labelledby="register-title" className="auth-signup-grid">
            <FormTextField name="firstName" label="First name" autoComplete="given-name" icon={<UserRound />} maxLength={80} required startHere />
            <FormTextField name="lastName" label="Last name (optional)" autoComplete="family-name" icon={<UserRound />} maxLength={80} />
            <FormTextField className="auth-signup-full" name="email" label="Email address" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} icon={<Mail />} maxLength={254} required />
            <FormPhoneField className="auth-signup-full" name="contactNumber" label="Phone" placeholder="" showCountryCode={false} required />
            <FormTextField name="companyName" label="Company name" autoComplete="organization" icon={<Building2 />} maxLength={160} required />
            <FormTextField name="companyWebsite" label="Company website (optional)" autoComplete="url" placeholder="https://example.com" icon={<Globe />} maxLength={500} />
            <FormPasswordField className="auth-signup-full" name="password" label="Password" autoComplete="new-password" hint="Use at least 8 characters." required />
            <div className="auth-signup-full auth-terms">
              <FormCheckbox name="termsAccepted">
                I accept the registration terms ({termsVersion}).
                {import.meta.env.VITE_REGISTRATION_TERMS_URL && (
                  <> <a className="app-link whitespace-nowrap" href={import.meta.env.VITE_REGISTRATION_TERMS_URL} target="_blank" rel="noreferrer">Read terms</a></>
                )}
              </FormCheckbox>
            </div>
            <div className="auth-signup-full">
              <FormSubmitButton disabled={!termsVersion || !authConfigured} pendingLabel="Sending your application…" showArrow={false}>Create account and apply</FormSubmitButton>
            </div>
          </AppFormProvider>
        )}
        <p className="auth-switch">Already have an account? <Link to="/login" className="app-link">Sign in</Link></p>
      </AuthPageContent>
    </AuthLayout>
  )
}
