import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuthSession } from '../hooks/useAuthSession'
import {
  acceptInvitation,
  captureInvitation,
  clearInvitation,
  prepareInvitationAccount,
} from '../services/invitation'
import { ApiError } from '../services/api'
import { getAuthClient } from '../services/auth'
import { clearMutationIntents } from '../services/workspace'
import { invitationPasswordSchema } from '../schemas/authSchemas'
import { AuthLayout } from '../components/auth/AuthLayout'
import { AuthNotice } from '../components/auth/AuthNotice'
import { AuthPageContent } from '../components/auth/AuthPageContent'
import { BrandMark } from '../components/auth/BrandMark'
import { PageLoader } from '../components/common/Loader'
import { ButtonLink } from '../components/common/ButtonLink'
import { AppFormProvider } from '../components/forms/AppFormProvider'
import { FormPasswordField } from '../components/forms/FormPasswordField'
import { FormSubmitButton } from '../components/forms/FormSubmitButton'
import { useAppForm } from '../components/forms/useAppForm'
import {
  Action,
  Empty,
  ErrorNotice,
  PageHeader,
} from '../components/workspace/Elements'
import { LoginPage } from './LoginPage'

// The link in a team invitation email opens this page. The server decides the
// next screen: a new person sets a password and joins in one step; a person who
// already has an account signs in and accepts. (Backend docs: team-api.md.)
export function InvitationPage() {
  const [invitation] = useState(captureInvitation)
  if (!invitation)
    return (
      <div className="setup-layout">
        <Empty
          title="Open your latest invitation email"
          action={
            <ButtonLink to="/login">Back to sign in</ButtonLink>
          }
        >
          This invitation is missing or has already been handled. Ask the
          workspace owner to resend it if needed.
        </Empty>
      </div>
    )
  return <InvitationFlow invitation={invitation} />
}

// The invitation itself is over (expired, cancelled, used or replaced by a newer
// email). Anything else is a passing problem and the same link can be tried again.
const hasEnded = (error) => [400, 404, 409, 422].includes(error.status)

function InvitationFlow({ invitation }) {
  // {} while asking the server, then { account } or { error }.
  const [step, setStep] = useState({})
  // Set once the new password is saved; holds the error if joining then failed.
  const [passwordSaved, setPasswordSaved] = useState(null)
  const [joined, setJoined] = useState(false)

  useEffect(() => {
    let active = true
    prepareInvitationAccount(invitation).then(
      (account) => {
        if (active) setStep({ account })
      },
      (error) => {
        // Do not send a later sign-in back to an invitation that no longer exists.
        if (hasEnded(error)) clearInvitation()
        if (active) setStep({ error })
      },
    )
    return () => {
      active = false
    }
  }, [invitation])

  async function tryAgain() {
    setStep({})
    try {
      setStep({
        account: await prepareInvitationAccount(invitation, { fresh: true }),
      })
    } catch (error) {
      if (hasEnded(error)) clearInvitation()
      setStep({ error })
    }
  }

  function finish() {
    clearInvitation()
    setJoined(true)
  }

  if (joined)
    return (
      <Navigate
        to="/app"
        replace
        state={{ invitedOrganizationId: invitation.organizationId }}
      />
    )
  if (step.error) {
    const ended = hasEnded(step.error)
    return (
      <AuthLayout variant="login" tone="lagoon">
        <AuthPageContent
          id="invitation-title"
          eyebrow="Team invitation"
          title={
            ended
              ? 'This invitation has ended'
              : 'We could not open your invitation'
          }
          description={
            ended
              ? 'It may have expired, been cancelled, or already been used. Open your newest invitation email, or ask the workspace owner to send a new one.'
              : 'Your invitation is still safe. Please try again in a moment.'
          }
        >
          {ended ? (
            <ButtonLink to="/login">Back to sign in</ButtonLink>
          ) : (
            <div className="space-y-lg">
              <AuthNotice tone="error" icon>
                {step.error.message}
              </AuthNotice>
              <div className="actions">
                <Action onClick={tryAgain}>Try again</Action>
                {/* A person who already has an account can still sign in and accept. */}
                <Action
                  variant="secondary"
                  onClick={() =>
                    setStep({ account: { flow: 'sign_in', email: '' } })
                  }
                >
                  Sign in instead
                </Action>
              </div>
            </div>
          )}
        </AuthPageContent>
      </AuthLayout>
    )
  }
  if (!step.account) return <PageLoader label="Opening your invitation…" />
  if (step.account.flow === 'set_password' && !passwordSaved)
    return (
      <SetPassword
        invitation={invitation}
        account={step.account}
        onAccount={(account) => setStep({ account })}
        onEnded={(error) => {
          clearInvitation()
          setStep({ error })
        }}
        onSaved={(error) => setPasswordSaved({ error })}
        onJoined={finish}
      />
    )
  return (
    <JoinTeam
      invitation={invitation}
      email={step.account.email}
      firstError={passwordSaved?.error}
      onJoined={finish}
    />
  )
}

// A new team member: choose a password, then go straight into the workspace.
// The password goes only to the sign-in provider, never to our own server.
function SetPassword({
  invitation,
  account,
  onAccount,
  onEnded,
  onSaved,
  onJoined,
}) {
  const auth = useAuthSession()
  const form = useAppForm(invitationPasswordSchema, {
    defaultValues: { password: '' },
  })
  const [error, setError] = useState('')
  // The server's proof works once. Later tries reuse the session it opened.
  const verifiedUserId = useRef(null)

  async function openSetupSession() {
    const client = getAuthClient().auth
    let current = account
    let result = await client.verifyOtp({
      type: current.authType,
      token_hash: current.authTokenHash,
    })
    if (result.error) {
      // A used or expired proof: the same invitation link gives a new one.
      current = await prepareInvitationAccount(invitation, { fresh: true })
      onAccount(current)
      if (current.flow !== 'set_password') return null
      result = await client.verifyOtp({
        type: current.authType,
        token_hash: current.authTokenHash,
      })
      if (result.error) throw result.error
    }
    if (result.data.user?.id !== current.authUserId) {
      await client.signOut()
      throw new Error(
        'This invitation does not match the account that was opened. Open your newest invitation email and try again.',
      )
    }
    // Nothing saved for a person signed in here before may carry over.
    clearMutationIntents()
    verifiedUserId.current = current.authUserId
    return current
  }

  async function save({ password }) {
    setError('')
    const client = getAuthClient().auth
    try {
      let current = account
      if (verifiedUserId.current !== account.authUserId) {
        current = await openSetupSession()
        if (!current) return
      }
      const saved = await client.updateUser({ password })
      if (saved.error) {
        const { code, name, status } = saved.error
        if (name === 'AuthSessionMissingError' || [401, 403].includes(status))
          verifiedUserId.current = null
        // The password may be saved already (its answer was lost, or this is a
        // second try with the same password). Signing in below settles that
        // without saving again. Any other refusal is final.
        const maybeSaved =
          code === 'same_password' || !(status >= 400 && status < 500)
        if (!maybeSaved) throw saved.error
      }
      // A fresh password sign-in is the proof the server asks for before joining.
      const signedIn = await client.signInWithPassword({
        email: current.email,
        password,
      })
      if (signedIn.error) throw saved.error || signedIn.error
      if (signedIn.data.user?.id !== current.authUserId) {
        await client.signOut()
        throw new Error(
          'This invitation does not match the account that was opened. Open your newest invitation email and try again.',
        )
      }
    } catch (failure) {
      // Asking for a new proof found that the invitation itself is over.
      if (failure instanceof ApiError && hasEnded(failure)) {
        onEnded(failure)
        return
      }
      setError(
        !failure.status && failure.name?.startsWith('Auth')
          ? 'The connection was interrupted. Please try again.'
          : failure.message || 'Your password could not be saved. Try again.',
      )
      return
    }
    try {
      await acceptInvitation(invitation)
    } catch (failure) {
      // The password is saved. Only joining is left, on the next screen.
      onSaved(failure)
      return
    }
    onJoined()
  }

  const otherEmail =
    auth.session && auth.session.user.id !== account.authUserId
      ? auth.session.user.email
      : null

  return (
    <AuthLayout variant="login" tone="lagoon">
      <AuthPageContent
        id="set-password-title"
        eyebrow="Team invitation"
        title="Set your password"
        description={`Choose a password for ${account.email} to join your team.`}
      >
        <AppFormProvider
          form={form}
          onSubmit={save}
          animated={false}
          aria-labelledby="set-password-title"
          className="space-y-lg"
        >
          {error && (
            <AuthNotice tone="error" icon>
              {error}
            </AuthNotice>
          )}
          {otherEmail && (
            <AuthNotice>
              This browser is signed in as {otherEmail}. Setting this password
              signs you in as {account.email} instead.
            </AuthNotice>
          )}
          {/* Lets a password manager save the password under the right email. */}
          <input
            type="email"
            autoComplete="username"
            value={account.email}
            readOnly
            hidden
          />
          <FormPasswordField
            name="password"
            label="Password"
            autoComplete="new-password"
            hint="Use at least 8 characters."
            required
            startHere
          />
          <FormSubmitButton pendingLabel="Joining your team…" showArrow={false}>
            Set password and join
          </FormSubmitButton>
        </AppFormProvider>
      </AuthPageContent>
    </AuthLayout>
  )
}

// A person who already has an account: sign in, then accept.
function JoinTeam({ invitation, email, firstError, onJoined }) {
  const auth = useAuthSession()
  const [state, setState] = useState({
    pending: false,
    error: firstError || null,
  })
  if (auth.loading) return <PageLoader label="Checking your session…" />
  if (!auth.session)
    return <LoginPage returnTo="/team/accept" invitedEmail={email} />
  const signedInAs = auth.session.user.email
  // Only the invited email can accept, so do not offer a button that must fail.
  const otherAccount =
    Boolean(email) && signedInAs?.toLowerCase() !== email.toLowerCase()

  async function join() {
    setState({ pending: true, error: null })
    try {
      await acceptInvitation(invitation)
    } catch (error) {
      setState({ pending: false, error })
      return
    }
    onJoined()
  }

  return (
    <div className="setup-layout">
      <header className="setup-top">
        <BrandMark />
      </header>
      <PageHeader
        title="There’s a place for you here."
        eyebrow="TEAM INVITATION"
        description="Join your team using the verified email that received this invitation."
      />
      <section className="panel">
        <p>
          Signed in as <strong>{signedInAs}</strong>.
        </p>
        {otherAccount ? (
          <p className="notice">
            This invitation was sent to <strong>{email}</strong>. Sign in with
            that email to accept it.
          </p>
        ) : (
          <p className="muted">
            Your invitation uses an already reserved seat. Joining does not
            create an owner subscription.
          </p>
        )}
        <ErrorNotice error={state.error || auth.error} />
        <div className="actions">
          {otherAccount ? (
            <Action onClick={() => getAuthClient().auth.signOut()}>
              Sign in as {email}
            </Action>
          ) : (
            <>
              <Action
                disabled={
                  !auth.session.user.email_confirmed_at || state.pending
                }
                onClick={join}
              >
                {state.pending ? 'Joining…' : 'Accept invitation'}
              </Action>
              <Action
                variant="secondary"
                onClick={() => getAuthClient().auth.signOut()}
              >
                Use another account
              </Action>
            </>
          )}
        </div>
        {!otherAccount && !auth.session.user.email_confirmed_at && (
          <p className="notice">Confirm your sign-in email before accepting.</p>
        )}
      </section>
    </div>
  )
}
