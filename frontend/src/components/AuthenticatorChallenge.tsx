import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  confirmAuthenticatorSignIn,
  getMfaErrorMessage,
  isAuthenticatorCode,
  isMfaSessionExpired,
} from '../auth/mfaService'

type Props = {
  onComplete: () => Promise<void>
  onCancel: () => void
}

export default function AuthenticatorChallenge({ onComplete, onCancel }: Props) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    input.current?.focus()
    return () => { mounted.current = false }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || expired) return
    if (!isAuthenticatorCode(code)) {
      setError('Enter the six-digit code from your authenticator app.')
      input.current?.focus()
      return
    }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await confirmAuthenticatorSignIn(code)
      if (!mounted.current) return
      setCode('')
      if (!result.isSignedIn || result.nextStep.signInStep !== 'DONE') {
        setExpired(true)
        setError('Sign-in needs another verification step. Return to sign in and try again.')
        return
      }
      await onComplete()
    } catch (failure) {
      if (!mounted.current) return
      setCode('')
      setExpired(isMfaSessionExpired(failure))
      setError(getMfaErrorMessage(failure))
      input.current?.focus()
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <section className="auth-card">
      <header className="auth-heading">
        <span>Secure sign in</span>
        <h2>Check your authenticator app</h2>
        <p>Enter its current six-digit code to finish signing in to BuzzHub.</p>
        <p>Lost your authenticator or replacing your device? Contact an Administrator for recovery.</p>
      </header>
      {error && <p id="mfa-sign-in-error" className="auth-form-message is-error" role="alert">{error}</p>}
      <form className="auth-form" onSubmit={handleSubmit} noValidate aria-busy={busy}>
        <div className="auth-field">
          <label htmlFor="mfa-sign-in-code">Authenticator code</label>
          <input
            ref={input}
            id="mfa-sign-in-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            disabled={busy || expired}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'mfa-sign-in-error' : undefined}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              setError('')
            }}
          />
        </div>
        <button className="auth-primary-button" type="submit" disabled={busy || expired}>
          {busy ? 'Verifying...' : 'Verify and sign in'}
        </button>
        <button className="auth-secondary-button" type="button" disabled={busy} onClick={onCancel}>
          Return to sign in
        </button>
      </form>
    </section>
  )
}
