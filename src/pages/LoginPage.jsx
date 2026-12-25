import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/auth/AuthLayout'
import { AuthNotice } from '../components/auth/AuthNotice'
import { AuthPageContent } from '../components/auth/AuthPageContent'
import { AppFormProvider } from '../components/forms/AppFormProvider'
import { FormPasswordField } from '../components/forms/FormPasswordField'
import { FormSubmitButton } from '../components/forms/FormSubmitButton'
import { FormTextField } from '../components/forms/FormTextField'
import { useAppForm } from '../components/forms/useAppForm'
import { PageLoader } from '../components/common/Loader'
import { useAuthSession } from '../hooks/useAuthSession'
import { loginFormSchema } from '../schemas/authSchemas'
import { getAuthClient } from '../services/auth'
import { hasPendingInvitation } from '../services/invitation'

// `invitedEmail`: the invitation page knows this person already has an account,
// so the email is filled in and there is no "Create an account" link.
export function LoginPage({ returnTo, invitedEmail = '' }) {
  const navigate = useNavigate()
  const { session, loading } = useAuthSession()
  const destination = returnTo || (hasPendingInvitation() ? '/team/accept' : '/continue')
  const [error, setError] = useState('')
  const loginForm = useAppForm(loginFormSchema, {
    defaultValues: { email: invitedEmail, password: '' },
  })

  async function handleLoginSubmit({ email, password }) {
    setError('')
    try {
      const { error } = await getAuthClient().auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })
      if (error) throw error
      navigate(destination, {
        replace: true,
      })
    } catch (failure) {
      setError(failure.message)
    }
  }

  if (loading) return <PageLoader label="Checking your session…" />
  if (session) return <Navigate to={destination} replace />

  return (
    <AuthLayout variant="login" tone="lagoon">
      <AuthPageContent
        id="login-title"
        eyebrow={invitedEmail ? 'Team invitation' : 'Your workspace awaits'}
        title="Welcome back."
        description={
          invitedEmail
            ? 'Sign in to accept your team invitation.'
            : 'Sign in and pick up right where you left off.'
        }
      >
        <AppFormProvider
          form={loginForm}
          onSubmit={handleLoginSubmit}
          animated={false}
          aria-labelledby="login-title"
          className="space-y-lg"
        >
          {error && (
            <AuthNotice tone="error" icon>
              {error}
            </AuthNotice>
          )}
          <FormTextField
            name="email"
            label="Email address"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@company.com"
            icon={<Mail />}
            required
            startHere={!invitedEmail}
          />
          <div>
            <FormPasswordField
              name="password"
              label="Password"
              autoComplete="current-password"
              placeholder="Enter your password"
              required
              startHere={Boolean(invitedEmail)}
            />
            <div className="flex justify-end">
              <Link to="/forgot-password" className="app-link auth-link">
                Forgot password?
              </Link>
            </div>
          </div>
          <FormSubmitButton pendingLabel="Signing in…" showArrow={false}>
            Sign in
          </FormSubmitButton>
        </AppFormProvider>
        {!invitedEmail && (
          <p className="auth-switch">
            New to BookMySKU?{' '}
            <Link to="/register" className="app-link">
              Create an account
            </Link>
          </p>
        )}
      </AuthPageContent>
    </AuthLayout>
  )
}
