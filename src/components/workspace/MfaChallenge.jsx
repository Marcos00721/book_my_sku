import { useEffect, useId, useState } from 'react'
import { LoaderCircle, ShieldCheck, Smartphone } from 'lucide-react'
import { getAuthClient } from '../../services/auth'
import { AuthNotice } from '../auth/AuthNotice'
import { CodeInput } from '../auth/CodeInput'
import { Action, Field } from './Elements'
import '../../styles/mfa.css'

export function MfaChallenge({ verified }) {
  const [factors, setFactors] = useState([])
  const [factorId, setFactorId] = useState('')
  const [enrollment, setEnrollment] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loadingFactors, setLoadingFactors] = useState(true)
  const [factorAttempt, setFactorAttempt] = useState(0)
  const [factorLoadFailed, setFactorLoadFailed] = useState(false)
  const titleId = useId()
  useEffect(() => {
    let active = true
    getAuthClient()
      .auth.mfa.listFactors()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setError(error)
          setFactorLoadFailed(true)
        } else {
          const verifiedFactors = (data.totp || []).filter(
            (item) => item.status === 'verified',
          )
          setFactors(verifiedFactors)
          setFactorId(verifiedFactors[0]?.id || '')
        }
      })
      .catch((error) => {
        if (active) {
          setError(error)
          setFactorLoadFailed(true)
        }
      })
      .finally(() => {
        if (active) setLoadingFactors(false)
      })
    return () => {
      active = false
    }
  }, [factorAttempt])
  function retryFactors() {
    setLoadingFactors(true)
    setFactorLoadFailed(false)
    setError(null)
    setFactorAttempt((attempt) => attempt + 1)
  }
  async function enroll() {
    setBusy(true)
    setError(null)
    try {
      const { data, error } = await getAuthClient().auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `BookMySku ${new Date().toISOString().slice(0, 10)}`,
      })
      if (error) throw error
      setEnrollment(data)
      setFactorId(data.id)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  async function submit(event) {
    event.preventDefault()
    if (busy || !factorId || !/^[0-9]{6}$/.test(code)) return
    setBusy(true)
    setError(null)
    try {
      const { error } = await getAuthClient().auth.mfa.challengeAndVerify({
        factorId,
        code,
      })
      if (error) throw error
      setCode('')
      setEnrollment(null)
      verified()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  const settingUp = Boolean(enrollment) || (!loadingFactors && !factorLoadFailed && !factorId)
  return (
    <section className="mfa-card" aria-labelledby={titleId} aria-busy={busy || loadingFactors}>
      <header className="mfa-heading">
        <span className="mfa-badge"><ShieldCheck aria-hidden="true" />Two-step verification</span>
        <h1 id={titleId}>{settingUp ? 'Set up your authenticator' : 'Confirm with your authenticator'}</h1>
        <p>
          {settingUp
            ? 'Connect an authenticator app, such as Google Authenticator or Microsoft Authenticator, to protect your admin access.'
            : 'One last step to keep your platform secure. Open your authenticator app to continue.'}
        </p>
      </header>
      {error && (
        <AuthNotice tone="error" icon>
          {error.message || 'This request could not be completed.'}
        </AuthNotice>
      )}
      {loadingFactors ? (
        <AuthNotice icon={<LoaderCircle className="auth-spinner" />}>Loading your authenticators…</AuthNotice>
      ) : factorLoadFailed ? (
        <Action className="mfa-submit" onClick={retryFactors}>Try again</Action>
      ) : !factorId ? (
        <Action className="mfa-submit" disabled={busy} onClick={enroll}>
          {busy && <LoaderCircle className="auth-spinner" aria-hidden="true" />}
          {busy ? 'Setting up…' : 'Set up authenticator'}
        </Action>
      ) : (
        <form className="mfa-form" onSubmit={submit}>
          {enrollment?.totp?.qr_code && (
            <div className="mfa-enrollment">
              <img
                width="150"
                height="150"
                alt="Scan this QR code with your authenticator app"
                src={
                  enrollment.totp.qr_code.startsWith('data:')
                    ? enrollment.totp.qr_code
                    : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(enrollment.totp.qr_code)}`
                }
              />
              <p>Scan the code, then enter the six-digit code from your app.</p>
            </div>
          )}
          {factors.length > 1 && (
            <Field
              label="Authenticator"
              disabled={busy}
              value={factorId}
              onChange={(event) => setFactorId(event.target.value)}
            >
              {factors.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendly_name || 'Authenticator'}
                </option>
              ))}
            </Field>
          )}
          <CodeInput label="Authenticator code" value={code} onChange={setCode} disabled={busy} />
          <Action className="mfa-submit" type="submit" disabled={busy || code.length !== 6}>
            {busy && <LoaderCircle className="auth-spinner" aria-hidden="true" />}
            {busy ? 'Verifying…' : 'Verify and continue'}
          </Action>
          {!enrollment && (
            <p className="mfa-help"><Smartphone aria-hidden="true" /> Codes refresh automatically. Use the latest one in your app.</p>
          )}
        </form>
      )}
    </section>
  )
}
