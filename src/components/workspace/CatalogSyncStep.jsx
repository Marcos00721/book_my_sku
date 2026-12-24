import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, DatabaseZap } from 'lucide-react'
import { useResource } from '../../hooks/useResource'
import { useSageAction } from '../../hooks/useSageAction'
import { sagePath, sageRead } from '../../services/sage'
import { SageFeedback } from '../sage/SageShared'
import { Action, Field, Loading } from './Elements'
import '../../styles/sage.css'
import '../../styles/setup-catalog.css'

// After a successful connection, show the result briefly, then open the workspace.
const DONE_DELAY_MS = 1500

/**
 * Optional last setup step: connect the new workspace to SAGE. Save and the
 * connection check run from one click. If SAGE is off, the account cannot use
 * it, or it is already connected, the step skips itself.
 */
export function CatalogSyncStep({ organizationId, onDone }) {
  const path = sagePath(`/organizations/${organizationId}`, '/connection')
  const resource = useResource(path, { load: sageRead })
  const action = useSageAction()
  const [account, setAccount] = useState('')
  const [login, setLogin] = useState('')
  const [key, setKey] = useState('')
  // form → saving → checking → done; "saved" means saved but the check failed.
  const [phase, setPhase] = useState('form')
  const [intent, setIntent] = useState(null)
  const [revision, setRevision] = useState(null)
  const skipSelf = !resource.loading &&
    (Boolean(resource.error) || resource.data?.status === 'connected')

  useEffect(() => {
    if (skipSelf) onDone()
  }, [skipSelf, onDone])
  useEffect(() => {
    if (phase !== 'done') return undefined
    const timer = setTimeout(onDone, DONE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [phase, onDone])

  async function check(expectedRevision) {
    setPhase('checking')
    setIntent('test')
    const tested = await action.run(`${path}/test`, { expectedRevision })
    if (!tested) return setPhase('saved')
    setRevision(tested.revision ?? expectedRevision)
    setPhase('done')
  }
  async function connect(event) {
    event.preventDefault()
    setPhase('saving')
    setIntent('configure')
    const saved = await action.run(`${path}/configure`, {
      expectedRevision: revision ?? resource.data.revision,
      acctId: Number(account),
      ...(login.trim() ? { loginId: login.trim() } : {}),
      key,
    })
    if (!saved) return setPhase(revision == null ? 'form' : 'saved')
    setRevision(saved.revision)
    setKey('')
    await check(saved.revision)
  }
  async function retry() {
    const result = await action.retry()
    if (!result) return
    if (intent === 'configure') {
      setRevision(result.revision)
      setKey('')
      await check(result.revision)
    } else {
      setRevision(result.revision ?? revision)
      setPhase('done')
    }
  }

  if (resource.loading || skipSelf)
    return <Loading label="Checking catalog options…" />

  if (phase === 'done')
    return (
      <section className="panel catalog-sync-panel catalog-sync-done" role="status">
        <CheckCircle2 size={32} aria-hidden="true" />
        <div>
          <h2>Catalog sync is on</h2>
          <p className="muted">SAGE is connected. Opening your workspace…</p>
        </div>
        <Action onClick={onDone}>Open workspace</Action>
      </section>
    )

  const busy = action.pending || phase === 'saving' || phase === 'checking'
  return (
    <section className="panel catalog-sync-panel" aria-labelledby="catalog-sync-title">
      <div className="catalog-sync-heading">
        <span className="catalog-sync-icon" aria-hidden="true"><DatabaseZap size={22} /></span>
        <div>
          <h2 id="catalog-sync-title">Sync your SAGE catalog</h2>
          <p className="muted">
            Link your SAGE account to search supplier products and import them,
            with prices and images, straight into BookMySku.
          </p>
        </div>
        <span className="catalog-sync-optional">Optional</span>
      </div>
      {phase === 'saved' && (
        <p className="notice">
          Your SAGE account is saved, but the connection check didn’t pass.
          Check your details and connect again, or skip and check it later in
          Integrations.
        </p>
      )}
      <form className="catalog-sync-form" autoComplete="off" onSubmit={connect}>
        <fieldset disabled={busy || action.uncertain} className="sage-stack">
          <legend className="sr-only">SAGE account details</legend>
          <div className="sage-credential-grid">
            <Field
              label="SAGE Account ID"
              placeholder="Your account number"
              type="number"
              min="1"
              max="9007199254740991"
              step="1"
              required
              value={account}
              onChange={(event) => setAccount(event.target.value)}
            />
            <Field
              label="Login ID"
              placeholder="Your SAGE login"
              maxLength={256}
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              hint="Optional. A licensed login unlocks full product details."
            />
            <Field
              className="sage-credential-key"
              label="Authentication key"
              type="password"
              required
              maxLength={2048}
              autoComplete="new-password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              hint="It will be hidden after saving."
            />
          </div>
        </fieldset>
        <SageFeedback action={action} retry={retry} />
        <div className="catalog-sync-actions">
          <p className="muted catalog-sync-later">
            You can connect or change this any time in Integrations.
          </p>
          <div className="actions">
            {phase === 'saved' && (
              <Action
                variant="secondary"
                disabled={busy || action.uncertain}
                onClick={() => void check(revision)}
              >
                Check again
              </Action>
            )}
            <Action variant="secondary" disabled={action.pending} onClick={onDone}>
              Skip for now
            </Action>
            <Action type="submit" disabled={busy || action.uncertain}>
              {phase === 'saving'
                ? 'Saving your account…'
                : phase === 'checking'
                  ? 'Checking the connection…'
                  : <>Connect &amp; sync <ArrowRight size={15} aria-hidden="true" /></>}
            </Action>
          </div>
        </div>
      </form>
    </section>
  )
}
