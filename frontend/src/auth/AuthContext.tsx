import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  loadAuthenticatedUser,
  logoutUser,
  type AuthenticatedUser,
} from './authService'
import { AppApiError, onAccessDenied } from '../services/appApi'

type AuthenticationStatus =
  | 'checking'
  | 'authenticated'
  | 'unauthenticated'
  | 'error'

type AuthContextValue = {
  status: AuthenticationStatus
  user: AuthenticatedUser | null
  isAdministrator: boolean
  sessionError: string
  refreshSession: () => Promise<
    AuthenticatedUser | null
  >
  signOutCurrentUser: () => Promise<void>
}

const AuthContext =
  createContext<AuthContextValue | null>(null)

type AuthProviderProps = {
  children: ReactNode
}

export function AuthProvider({
  children,
}: AuthProviderProps) {
  const [status, setStatus] =
    useState<AuthenticationStatus>('checking')

  const [user, setUser] =
    useState<AuthenticatedUser | null>(null)
  const [sessionError, setSessionError] = useState('')
  const generation = useRef(0)

  useEffect(() => onAccessDenied((error) => {
    generation.current += 1
    setUser(null)
    setSessionError(error.message)
    setStatus('error')
  }), [])

  const refreshSession = useCallback(async () => {
    const current = ++generation.current
    setUser(null)
    setSessionError('')
    setStatus('checking')

    try {
      const authenticatedUser =
        await loadAuthenticatedUser()

      if (current !== generation.current) return null

      setUser(authenticatedUser)
      setStatus('authenticated')

      return authenticatedUser
    } catch (error) {
      if (current !== generation.current) return null
      setUser(null)
      setSessionError(error instanceof AppApiError ? error.message : '')
      setStatus(error instanceof AppApiError ? 'error' : 'unauthenticated')

      return null
    }
  }, [])

  const signOutCurrentUser =
    useCallback(async () => {
      generation.current += 1
      setUser(null)
      setStatus('checking')
      try {
        await logoutUser()
      } finally {
        setUser(null)
        setSessionError('')
        setStatus('unauthenticated')
      }
    }, [])

  useEffect(() => {
    void refreshSession()
  }, [refreshSession])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      sessionError,
      isAdministrator:
        user?.role === 'Administrator',
      refreshSession,
      signOutCurrentUser,
    }),
    [
      status,
      user,
      sessionError,
      refreshSession,
      signOutCurrentUser,
    ],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error(
      'useAuth must be used inside AuthProvider.',
    )
  }

  return context
}
