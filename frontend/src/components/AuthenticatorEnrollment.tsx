import AuthenticatorSetupCode from './AuthenticatorSetupCode'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  beginAuthenticatorSetup,
  enableAuthenticator,
  getMfaErrorMessage,
  isAuthenticatorCode,
  isMfaSessionExpired,
  verifyAndEnableAuthenticator,
  type AuthenticatorSetup,
} from '../auth/mfaService'

type Props = {
  accountName: string
  onReturn: () => void
  onEnabled?: () => Promise<void>
}

// The QR renderer must be browser-local. Never use a remote image/QR endpoint.
// Kept separate so the setup URI and manual key share one short-lived state.
export default function AuthenticatorEnrollment({ accountName, onReturn, onEnabled }: Props) {
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null)
  const [phase, setPhase] = useState<'start' | 'verify' | 'save' | 'complete'>('start')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (phase === 'verify' && !busy) input.current?.focus()
  }, [phase, busy])

  function showFailure(failure: unknown) {
    if (!mounted.current) return
    const sessionExpired = isMfaSessionExpired(failure)
    setError(getMfaErrorMessage(failure))
    setExpired(sessionExpired)
    setCode('')
    if (sessionExpired) setSetup(null)
  }

  async function startSetup() {
    if (pending.current || expired) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const details = await beginAuthenticatorSetup(accountName)
      if (!mounted.current) return
      setSetup(details)
      setPhase('verify')
    } catch (failure) {
      showFailure(failure)
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function savePreference() {
    await enableAuthenticator()
    await onEnabled?.()
    if (mounted.current) setPhase('complete')
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || expired) return
    if (phase === 'verify' && !isAuthenticatorCode(code)) {
      setError('Enter the six-digit code from your authenticator app.')
      input.current?.focus()
      return
    }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (phase === 'verify') {
        const enabled = await verifyAndEnableAuthenticator(code, () => {
          if (!mounted.current) return false
          setSetup(null)
          setCode('')
          setPhase('save')
          return true
        })
        if (enabled) await onEnabled?.()
        if (enabled && mounted.current) setPhase('complete')
      } else {
        await savePreference()
      }
    } catch (failure) {
      showFailure(failure)
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  function returnToSettings() {
    setSetup(null)
    setCode('')
    onReturn()
  }

  return (
    <section className="auth-card auth-card-wide" aria-busy={busy}>
      <header className="auth-heading">
        <span>Optional account security</span>
        <h2>{phase === 'complete' ? 'Authenticator enabled' : 'Set up your authenticator'}</h2>
        <p>{phase === 'complete'
          ? 'You will enter a code from your authenticator app when you sign in.'
          : 'Add BuzzHub to an authenticator app, then verify its code to enable MFA.'}</p>
      </header>

      {error && <p id="mfa-enrollment-error" className="auth-form-message is-error" role="alert">{error}</p>}

      {phase === 'start' && !expired && (
        <button className="auth-primary-button" type="button" disabled={busy} onClick={() => void startSetup()}>
          {busy ? 'Preparing setup...' : 'Set up authenticator'}
        </button>
      )}

      {setup && !expired && <AuthenticatorSetupCode setup={setup} />}

      {(phase === 'verify' || phase === 'save') && !expired && (
        <form className="auth-form" onSubmit={handleVerify} noValidate>
          {phase === 'verify' && (
            <div className="auth-field">
              <label htmlFor="mfa-setup-code">Authenticator code</label>
              <input
                ref={input}
                id="mfa-setup-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                disabled={busy}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'mfa-enrollment-error' : undefined}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  setError('')
                }}
              />
            </div>
          )}
          {phase === 'save' && <p role="status">Your code is verified. Finish saving to confirm MFA is enabled.</p>}
          <button className="auth-primary-button" type="submit" disabled={busy}>
            {busy ? 'Saving...' : phase === 'save' ? 'Finish enabling MFA' : 'Verify and enable MFA'}
          </button>
        </form>
      )}

      {phase === 'complete' && <p className="auth-form-message is-success" role="status">MFA is enabled for your account.</p>}
      <button className="auth-secondary-button" type="button" disabled={busy} onClick={returnToSettings}>
        {phase === 'complete' || phase === 'save' || expired ? 'Return to Settings' : 'Set up later'}
      </button>
    </section>
  )
}
