import {
  Navigate,
  Outlet,
  useLocation,
} from 'react-router'

import { useAuth } from './AuthContext'

function SessionAccessError() {
  const { sessionError, refreshSession, signOutCurrentUser } = useAuth()
  return (
    <main className="authentication-loading-screen">
      <p role="alert">{sessionError}</p>
      <button className="auth-primary-button" onClick={() => { void refreshSession() }}>Retry access check</button>
      <button className="auth-secondary-button" onClick={() => { void signOutCurrentUser().catch(() => {}) }}>Sign out</button>
    </main>
  )
}

function AuthenticationLoadingScreen() {
  return (
    <main
      className="authentication-loading-screen"
      aria-live="polite"
      aria-busy="true"
    >
      <img
        src="/buzzhub-mark.svg"
        alt=""
        width="54"
        height="54"
      />

      <strong>Checking your BuzzHub session…</strong>
    </main>
  )
}

export function RequireAuthentication() {
  const location = useLocation()
  const { status, user } = useAuth()

  if (status === 'error') return <SessionAccessError />

  if (status === 'checking') {
    return <AuthenticationLoadingScreen />
  }

  if (status === 'unauthenticated') {
    const requestedPath =
      `${location.pathname}` +
      `${location.search}`

    return (
      <Navigate
        to="/auth/sign-in"
        replace
        state={{
          from: requestedPath,
        }}
      />
    )
  }

  if (user?.mfaReplacementRequired && location.pathname !== '/auth/mfa-setup') {
    return <Navigate to="/auth/mfa-setup" replace />
  }

  return <Outlet />
}

export function RequireAdministrator() {
  const { status, isAdministrator } =
    useAuth()

  if (status === 'error') return <SessionAccessError />

  if (status === 'checking') {
    return <AuthenticationLoadingScreen />
  }

  if (status === 'unauthenticated') {
    return (
      <Navigate
        to="/auth/sign-in"
        replace
      />
    )
  }

  if (!isAdministrator) {
    return (
      <Navigate
        to="/"
        replace
      />
    )
  }

  return <Outlet />
}

export function RedirectAuthenticatedUser() {
  const { status } = useAuth()

  if (status === 'error') return <SessionAccessError />

  if (status === 'checking') {
    return <AuthenticationLoadingScreen />
  }

  if (status === 'authenticated') {
    return (
      <Navigate
        to="/"
        replace
      />
    )
  }

  return <Outlet />
}
