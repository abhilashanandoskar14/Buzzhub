import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react'
import {
  Link,
  useLocation,
  useNavigate,
} from 'react-router'

import { useAuth } from '../../auth/AuthContext'
import AuthenticatorChallenge from '../../components/AuthenticatorChallenge'
import AuthenticatorEnrollment from '../../components/AuthenticatorEnrollment'
import {
  getAuthErrorMessage,
} from '../../auth/authErrors'
import {
  authenticateUser,
  confirmUserRegistration,
  finishPasswordReset,
  registerUser,
  resendRegistrationCode,
  startPasswordReset,
} from '../../auth/authService'
import {
  listActiveTeams,
  type ActiveTeam,
} from '../../services/publicApi'

const allowedEmailPattern =
  /^[A-Z0-9._%+-]+@(forbesadvisor\.com|marketplace\.co)$/i

const passwordChecks = [
  {
    label: 'At least 12 characters',
    test: (password: string) =>
      password.length >= 12,
  },
  {
    label: 'One uppercase letter',
    test: (password: string) =>
      /[A-Z]/.test(password),
  },
  {
    label: 'One lowercase letter',
    test: (password: string) =>
      /[a-z]/.test(password),
  },
  {
    label: 'One number',
    test: (password: string) =>
      /\d/.test(password),
  },
  {
    label: 'One symbol',
    test: (password: string) =>
      /[^A-Za-z0-9]/.test(password),
  },
]

function isPasswordValid(password: string) {
  return passwordChecks.every((rule) =>
    rule.test(password),
  )
}

function maskEmail(email: string) {
  const [localPart, domain] = email.split('@')

  if (!localPart || !domain) {
    return 'your work email'
  }

  const visibleCharacters = localPart.slice(0, 2)
  const hiddenCharacters = '•'.repeat(
    Math.max(3, localPart.length - 2),
  )

  return (
    `${visibleCharacters}` +
    `${hiddenCharacters}@${domain}`
  )
}

function isSafeInternalPath(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//')
  )
}

type AuthHeadingProps = {
  eyebrow: string
  title: string
  description: string
}

function AuthHeading({
  eyebrow,
  title,
  description,
}: AuthHeadingProps) {
  return (
    <header className="auth-heading">
      <span>{eyebrow}</span>
      <h2>{title}</h2>
      <p>{description}</p>
    </header>
  )
}

type PasswordFieldProps = {
  id: string
  label: string
  value: string
  autoComplete: string
  placeholder: string
  error?: string
  disabled?: boolean
  onChange: (value: string) => void
}

function PasswordField({
  id,
  label,
  value,
  autoComplete,
  placeholder,
  error,
  disabled = false,
  onChange,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>

      <div
        className={`auth-input-with-icon ${
          error ? 'has-error' : ''
        }`}
      >
        <LockKeyhole
          size={18}
          aria-hidden="true"
        />

        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          disabled={disabled}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          onChange={(event) =>
            onChange(event.target.value)
          }
        />

        <button
          type="button"
          className="password-visibility"
          disabled={disabled}
          onClick={() =>
            setVisible((current) => !current)
          }
          aria-label={
            visible
              ? 'Hide password'
              : 'Show password'
          }
        >
          {visible ? (
            <EyeOff size={18} />
          ) : (
            <Eye size={18} />
          )}
        </button>
      </div>

      {error && (
        <span className="auth-field-error">
          {error}
        </span>
      )}
    </div>
  )
}

function PasswordRequirements({
  password,
}: {
  password: string
}) {
  return (
    <div className="password-requirements">
      {passwordChecks.map((rule) => {
        const passed = rule.test(password)

        return (
          <span
            key={rule.label}
            className={
              passed ? 'is-passed' : ''
            }
          >
            <Check size={13} />
            {rule.label}
          </span>
        )
      })}
    </div>
  )
}

type AuthMessageProps = {
  children: string
  tone?: 'error' | 'success'
}

function AuthMessage({
  children,
  tone = 'error',
}: AuthMessageProps) {
  return (
    <div
      className={`auth-form-message is-${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      {children}
    </div>
  )
}

export function SignInPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { refreshSession } = useAuth()

  const routeState = location.state as
    | {
        email?: string
        from?: string
        notice?: string
      }
    | null

  const [email, setEmail] = useState(
    routeState?.email ?? '',
  )
  const [password, setPassword] =
    useState('')
  const [emailError, setEmailError] =
    useState('')
  const [passwordError, setPasswordError] =
    useState('')
  const [serverError, setServerError] =
    useState('')
  const [submitting, setSubmitting] =
    useState(false)
  const [authenticatorRequired, setAuthenticatorRequired] = useState(false)
  const signInPending = useRef(false)

  const completeSignIn = async () => {
    const authenticatedUser = await refreshSession()
    if (!authenticatedUser) {
      throw new Error('The session could not be loaded.')
    }
    const destination = isSafeInternalPath(routeState?.from) ? routeState.from : '/'
    navigate(destination, { replace: true })
  }

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()

    if (signInPending.current) return

    const normalizedEmail =
      email.trim().toLowerCase()

    const validEmail =
      allowedEmailPattern.test(
        normalizedEmail,
      )
    const validPassword =
      password.length > 0

    setEmailError(
      validEmail
        ? ''
        : 'Enter a valid @forbesadvisor.com email address.',
    )

    setPasswordError(
      validPassword
        ? ''
        : 'Enter your password.',
    )

    setServerError('')

    if (!validEmail || !validPassword) {
      return
    }

    signInPending.current = true
    setSubmitting(true)

    try {
      const result =
        await authenticateUser({
          email: normalizedEmail,
          password,
        })

      const nextStep =
        result.nextStep.signInStep as string

      setPassword('')

      if (nextStep === 'DONE' && result.isSignedIn) {
        const authenticatedUser =
          await refreshSession()

        if (!authenticatedUser) {
          throw new Error(
            'The session could not be loaded.',
          )
        }

        const destination =
          isSafeInternalPath(
            routeState?.from,
          )
            ? routeState.from
            : '/'

        navigate(destination, {
          replace: true,
        })

        return
      }

      if (
        nextStep ===
        'CONFIRM_SIGN_UP'
      ) {
        navigate(
          '/auth/verify-email',
          {
            state: {
              email: normalizedEmail,
            },
          },
        )

        return
      }

      if (
        nextStep ===
        'RESET_PASSWORD'
      ) {
        navigate(
          '/auth/forgot-password',
          {
            state: {
              email: normalizedEmail,
            },
          },
        )

        return
      }

      if (nextStep === 'CONFIRM_SIGN_IN_WITH_TOTP_CODE') {
        setAuthenticatorRequired(true)
        return
      }

      setServerError(
        'Additional account verification is required. Contact a BuzzHub administrator.',
      )
    } catch (error) {
      setServerError(
        getAuthErrorMessage(
          error,
          'signIn',
        ),
      )
    } finally {
      signInPending.current = false
      setSubmitting(false)
    }
  }

  if (authenticatorRequired) {
    return (
      <AuthenticatorChallenge
        onComplete={completeSignIn}
        onCancel={() => {
          setAuthenticatorRequired(false)
          setPassword('')
          setServerError('')
        }}
      />
    )
  }

  return (
    <section className="auth-card">
      <AuthHeading
        eyebrow="Secure sign in"
        title="Welcome back"
        description="Sign in with your Forbes Advisor work account."
      />

      {routeState?.notice && (
        <AuthMessage tone="success">
          {routeState.notice}
        </AuthMessage>
      )}

      {serverError && (
        <AuthMessage>
          {serverError}
        </AuthMessage>
      )}

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="auth-field">
          <label htmlFor="sign-in-email">
            Work email
          </label>

          <div
            className={`auth-input-with-icon ${
              emailError
                ? 'has-error'
                : ''
            }`}
          >
            <Mail
              size={18}
              aria-hidden="true"
            />

            <input
              id="sign-in-email"
              type="email"
              value={email}
              disabled={submitting}
              autoComplete="email"
              placeholder="you@forbesadvisor.com"
              aria-invalid={Boolean(
                emailError,
              )}
              onChange={(event) => {
                setEmail(event.target.value)
                setEmailError('')
                setServerError('')
              }}
            />
          </div>

          {emailError && (
            <span className="auth-field-error">
              {emailError}
            </span>
          )}
        </div>

        <PasswordField
          id="sign-in-password"
          label="Password"
          value={password}
          disabled={submitting}
          autoComplete="current-password"
          placeholder="Enter your password"
          error={passwordError}
          onChange={(value) => {
            setPassword(value)
            setPasswordError('')
            setServerError('')
          }}
        />

        <div className="auth-form-links auth-align-right">
          <Link to="/auth/forgot-password">
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          className="auth-primary-button"
          disabled={submitting}
        >
          {submitting ? (
            <>
              <RefreshCw
                size={18}
                className="auth-team-spinner"
              />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      <div className="auth-divider">
        <span />
        <p>New to BuzzHub?</p>
        <span />
      </div>

      <Link
        to="/auth/register"
        className="auth-secondary-link"
      >
        Create your account
      </Link>
    </section>
  )
}

export function RegisterPage() {
  const navigate = useNavigate()

  const [fullName, setFullName] =
    useState('')
  const [email, setEmail] =
    useState('')
  const [team, setTeam] =
    useState('')
  const [password, setPassword] =
    useState('')
  const [confirmation, setConfirmation] =
    useState('')

  const [teams, setTeams] =
    useState<ActiveTeam[]>([])

  const [
    teamLoadStatus,
    setTeamLoadStatus,
  ] = useState<
    'loading' | 'ready' | 'error'
  >('loading')

  const [
    teamLoadError,
    setTeamLoadError,
  ] = useState('')

  const [
    teamRequestNumber,
    setTeamRequestNumber,
  ] = useState(0)

  const [errors, setErrors] = useState<
    Record<string, string>
  >({})

  const [serverError, setServerError] =
    useState('')
  const [submitting, setSubmitting] =
    useState(false)

  useEffect(() => {
    let isCurrentRequest = true

    setTeamLoadStatus('loading')
    setTeamLoadError('')

    listActiveTeams()
      .then((activeTeams) => {
        if (!isCurrentRequest) {
          return
        }

        setTeams(activeTeams)
        setTeamLoadStatus('ready')

        setTeam((currentTeam) => {
          const teamStillExists =
            activeTeams.some(
              (activeTeam) =>
                activeTeam.teamId ===
                currentTeam,
            )

          return teamStillExists
            ? currentTeam
            : ''
        })
      })
      .catch(() => {
        if (!isCurrentRequest) {
          return
        }

        setTeams([])
        setTeam('')
        setTeamLoadStatus('error')
        setTeamLoadError(
          'We could not load the active teams. Check your connection and try again.',
        )
      })

    return () => {
      isCurrentRequest = false
    }
  }, [teamRequestNumber])

  const retryTeamRequest = () => {
    setErrors((current) => ({
      ...current,
      team: '',
    }))

    setServerError('')

    setTeamRequestNumber(
      (current) => current + 1,
    )
  }

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()

    const nextErrors:
      Record<string, string> = {}

    const normalizedEmail =
      email.trim().toLowerCase()

    const selectedTeam = teams.find(
      (activeTeam) =>
        activeTeam.teamId === team,
    )

    if (fullName.trim().length < 2) {
      nextErrors.fullName =
        'Enter your full name.'
    }

    if (
      !allowedEmailPattern.test(
        normalizedEmail,
      )
    ) {
      nextErrors.email =
        'Use an @forbesadvisor.com or @marketplace.co email address.'
    }

    if (teamLoadStatus !== 'ready') {
      nextErrors.team =
        'Wait for the active teams to load.'
    } else if (!selectedTeam) {
      nextErrors.team =
        'Select your team.'
    }

    if (!isPasswordValid(password)) {
      nextErrors.password =
        'Your password does not meet all requirements.'
    }

    if (confirmation !== password) {
      nextErrors.confirmation =
        'Passwords do not match.'
    }

    setErrors(nextErrors)
    setServerError('')

    if (
      Object.keys(nextErrors).length > 0 ||
      !selectedTeam
    ) {
      return
    }

    setSubmitting(true)

    try {
      const result =
        await registerUser({
          fullName: fullName.trim(),
          email: normalizedEmail,
          teamId: selectedTeam.teamId,
          password,
        })

      const nextStep =
        result.nextStep.signUpStep as string

      if (
        nextStep ===
        'CONFIRM_SIGN_UP'
      ) {
        navigate(
          '/auth/verify-email',
          {
            state: {
              email: normalizedEmail,
              fullName:
                fullName.trim(),
              team:
                selectedTeam.name,
              teamId:
                selectedTeam.teamId,
            },
          },
        )

        return
      }

      if (nextStep === 'DONE') {
        navigate(
          '/auth/sign-in',
          {
            replace: true,
            state: {
              email: normalizedEmail,
              notice:
                'Your account was created. Sign in to continue.',
            },
          },
        )

        return
      }

      setServerError(
        'BuzzHub requires an additional registration step. Contact an administrator.',
      )
    } catch (error) {
      setServerError(
        getAuthErrorMessage(
          error,
          'register',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="auth-card auth-card-wide">
      <div
        className="auth-step-indicator"
        aria-label="Registration progress"
      >
        <span className="is-active">
          <i>1</i>
          Account
        </span>

        <div />

        <span>
          <i>2</i>
          Verify
        </span>
      </div>

      <AuthHeading
        eyebrow="Request access"
        title="Create your account"
        description="Register using your approved work email."
      />

      {serverError && (
        <AuthMessage>
          {serverError}
        </AuthMessage>
      )}

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="auth-field">
          <label htmlFor="register-name">
            Full name
          </label>

          <div
            className={`auth-input-with-icon ${
              errors.fullName
                ? 'has-error'
                : ''
            }`}
          >
            <UserRound
              size={18}
              aria-hidden="true"
            />

            <input
              id="register-name"
              type="text"
              value={fullName}
              disabled={submitting}
              autoComplete="name"
              placeholder="Enter your full name"
              aria-invalid={Boolean(
                errors.fullName,
              )}
              onChange={(event) => {
                setFullName(
                  event.target.value,
                )
                setServerError('')

                setErrors((current) => ({
                  ...current,
                  fullName: '',
                }))
              }}
            />
          </div>

          {errors.fullName && (
            <span className="auth-field-error">
              {errors.fullName}
            </span>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="register-email">
            Work email
          </label>

          <div
            className={`auth-input-with-icon ${
              errors.email
                ? 'has-error'
                : ''
            }`}
          >
            <Mail
              size={18}
              aria-hidden="true"
            />

            <input
              id="register-email"
              type="email"
              value={email}
              disabled={submitting}
              autoComplete="email"
              placeholder="you@forbesadvisor.com"
              aria-invalid={Boolean(
                errors.email,
              )}
              onChange={(event) => {
                setEmail(
                  event.target.value,
                )
                setServerError('')

                setErrors((current) => ({
                  ...current,
                  email: '',
                }))
              }}
            />
          </div>

          <span className="auth-field-hint">
            Use an @forbesadvisor.com or @marketplace.co email address.
          </span>

          {errors.email && (
            <span className="auth-field-error">
              {errors.email}
            </span>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="register-team">
            Team
          </label>

          <select
            id="register-team"
            value={team}
            disabled={
              submitting ||
              teamLoadStatus !== 'ready'
            }
            className={
              errors.team
                ? 'has-error'
                : ''
            }
            aria-invalid={Boolean(
              errors.team,
            )}
            aria-describedby={
              'register-team-status'
            }
            onChange={(event) => {
              setTeam(
                event.target.value,
              )
              setServerError('')

              setErrors((current) => ({
                ...current,
                team: '',
              }))
            }}
          >
            <option value="">
              {teamLoadStatus === 'loading'
                ? 'Loading active teams...'
                : teamLoadStatus ===
                    'error'
                  ? 'Teams unavailable'
                  : 'Select your team'}
            </option>

            {teams.map((activeTeam) => (
              <option
                key={activeTeam.teamId}
                value={activeTeam.teamId}
              >
                {activeTeam.name}
              </option>
            ))}
          </select>

          {teamLoadStatus ===
            'loading' && (
            <div
              id="register-team-status"
              className="auth-team-status"
              role="status"
              aria-live="polite"
            >
              <RefreshCw
                size={16}
                className="auth-team-spinner"
                aria-hidden="true"
              />

              <span>
                Loading the latest active
                teams…
              </span>
            </div>
          )}

          {teamLoadStatus ===
            'error' && (
            <div
              id="register-team-status"
              className="auth-team-status is-error"
              role="alert"
            >
              <span className="auth-team-status-copy">
                {teamLoadError}
              </span>

              <button
                type="button"
                className="auth-team-retry-button"
                onClick={
                  retryTeamRequest
                }
              >
                <RefreshCw
                  size={15}
                  aria-hidden="true"
                />
                Retry
              </button>
            </div>
          )}

          {teamLoadStatus ===
            'ready' && (
            <span
              id="register-team-status"
              className="auth-field-hint"
            >
              Team options are managed by
              BuzzHub administrators.
            </span>
          )}

          {errors.team && (
            <span className="auth-field-error">
              {errors.team}
            </span>
          )}
        </div>

        <PasswordField
          id="register-password"
          label="Password"
          value={password}
          disabled={submitting}
          autoComplete="new-password"
          placeholder="Create a secure password"
          error={errors.password}
          onChange={(value) => {
            setPassword(value)
            setServerError('')

            setErrors((current) => ({
              ...current,
              password: '',
            }))
          }}
        />

        <PasswordRequirements
          password={password}
        />

        <PasswordField
          id="register-confirmation"
          label="Confirm password"
          value={confirmation}
          disabled={submitting}
          autoComplete="new-password"
          placeholder="Enter the password again"
          error={errors.confirmation}
          onChange={(value) => {
            setConfirmation(value)
            setServerError('')

            setErrors((current) => ({
              ...current,
              confirmation: '',
            }))
          }}
        />

        <button
          type="submit"
          className="auth-primary-button"
          disabled={
            submitting ||
            teamLoadStatus !== 'ready'
          }
        >
          {submitting ? (
            <>
              <RefreshCw
                size={18}
                className="auth-team-spinner"
              />
              Creating account…
            </>
          ) : (
            <>
              Create account
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      <p className="auth-bottom-link">
        Already registered?{' '}
        <Link to="/auth/sign-in">
          Sign in
        </Link>
      </p>
    </section>
  )
}

export function VerifyEmailPage() {
  const location = useLocation()
  const navigate = useNavigate()

  const state = location.state as
    | {
        email?: string
        fullName?: string
        team?: string
        teamId?: string
      }
    | null

  const email = state?.email ?? ''

  const inputs = useRef<
    Array<HTMLInputElement | null>
  >([])

  const [digits, setDigits] = useState<
    string[]
  >(
    Array.from(
      { length: 6 },
      () => '',
    ),
  )

  const [countdown, setCountdown] =
    useState(45)
  const [error, setError] =
    useState('')
  const [serverError, setServerError] =
    useState('')
  const [statusMessage, setStatusMessage] =
    useState('')
  const [verified, setVerified] =
    useState(false)
  const [submitting, setSubmitting] =
    useState(false)
  const [resending, setResending] =
    useState(false)

  useEffect(() => {
    if (countdown === 0) {
      return
    }

    const timer = window.setInterval(
      () => {
        setCountdown((current) =>
          Math.max(0, current - 1),
        )
      },
      1000,
    )

    return () =>
      window.clearInterval(timer)
  }, [countdown])

  const updateDigit = (
    index: number,
    value: string,
  ) => {
    const digit = value
      .replace(/\D/g, '')
      .slice(-1)

    setDigits((current) =>
      current.map(
        (item, itemIndex) =>
          itemIndex === index
            ? digit
            : item,
      ),
    )

    setError('')
    setServerError('')
    setStatusMessage('')

    if (digit && index < 5) {
      inputs.current[
        index + 1
      ]?.focus()
    }
  }

  const handlePaste = (
    event: ClipboardEvent<HTMLDivElement>,
  ) => {
    const pastedDigits =
      event.clipboardData
        .getData('text')
        .replace(/\D/g, '')
        .slice(0, 6)
        .split('')

    if (
      pastedDigits.length === 0
    ) {
      return
    }

    event.preventDefault()

    setDigits(
      Array.from(
        { length: 6 },
        (_, index) =>
          pastedDigits[index] ?? '',
      ),
    )

    inputs.current[
      Math.min(
        pastedDigits.length,
        6,
      ) - 1
    ]?.focus()

    setError('')
    setServerError('')
  }

  const verifyCode = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()

    if (!email) {
      setServerError(
        'Registration details are missing. Return to registration and try again.',
      )
      return
    }

    if (
      digits.some(
        (digit) => !digit,
      )
    ) {
      setError(
        'Enter the complete six-digit verification code.',
      )
      return
    }

    setSubmitting(true)
    setServerError('')
    setStatusMessage('')

    try {
      await confirmUserRegistration({
        email,
        confirmationCode:
          digits.join(''),
      })

      setVerified(true)
    } catch (verificationError) {
      setServerError(
        getAuthErrorMessage(
          verificationError,
          'verify',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const resendCode = async () => {
    if (!email) {
      setServerError(
        'Registration details are missing. Return to registration and try again.',
      )
      return
    }

    setResending(true)
    setServerError('')
    setStatusMessage('')

    try {
      await resendRegistrationCode(
        email,
      )

      setCountdown(45)
      setStatusMessage(
        'A new verification code has been sent.',
      )
    } catch (resendError) {
      setServerError(
        getAuthErrorMessage(
          resendError,
          'resend',
        ),
      )
    } finally {
      setResending(false)
    }
  }

  if (verified) {
    return (
      <section className="auth-card auth-result-card">
        <span className="auth-result-icon">
          <CheckCircle2 size={34} />
        </span>

        <AuthHeading
          eyebrow="Email verified"
          title="Your account is ready"
          description="Your BuzzHub account has been verified and assigned to your selected team."
        />

        <dl className="registration-summary">
          <div>
            <dt>Name</dt>
            <dd>
              {state?.fullName ??
                'New user'}
            </dd>
          </div>

          <div>
            <dt>Team</dt>
            <dd>
              {state?.team ??
                'Selected team'}
            </dd>
          </div>

          <div>
            <dt>Default role</dt>
            <dd>
              Assistant Manager
            </dd>
          </div>
        </dl>

        <button
          type="button"
          className="auth-primary-button"
          onClick={() =>
            navigate(
              '/auth/sign-in',
              {
                replace: true,
                state: {
                  email,
                  notice:
                    'Email verified successfully. Sign in to continue.',
                },
              },
            )
          }
        >
          Continue to sign in
          <ArrowRight size={18} />
        </button>
      </section>
    )
  }

  return (
    <section className="auth-card">
      <div className="verification-icon">
        <Mail size={27} />
      </div>

      <AuthHeading
        eyebrow="Step 2 of 2"
        title="Verify your email"
        description={
          `Enter the six-digit code sent to ` +
          `${maskEmail(email)}.`
        }
      />

      {!email && (
        <AuthMessage>
          Registration details are missing.
          Return to registration and try again.
        </AuthMessage>
      )}

      {serverError && (
        <AuthMessage>
          {serverError}
        </AuthMessage>
      )}

      {statusMessage && (
        <AuthMessage tone="success">
          {statusMessage}
        </AuthMessage>
      )}

      <form
        className="auth-form"
        onSubmit={verifyCode}
      >
        <div
          className="verification-code"
          onPaste={handlePaste}
          aria-label="Six-digit verification code"
        >
          {digits.map(
            (digit, index) => (
              <input
                key={index}
                ref={(element) => {
                  inputs.current[
                    index
                  ] = element
                }}
                type="text"
                value={digit}
                disabled={
                  submitting ||
                  !email
                }
                inputMode="numeric"
                autoComplete={
                  index === 0
                    ? 'one-time-code'
                    : 'off'
                }
                maxLength={1}
                aria-label={
                  `Verification digit ` +
                  `${index + 1}`
                }
                onChange={(event) =>
                  updateDigit(
                    index,
                    event.target.value,
                  )
                }
                onKeyDown={(event) => {
                  if (
                    event.key ===
                      'Backspace' &&
                    !digit &&
                    index > 0
                  ) {
                    inputs.current[
                      index - 1
                    ]?.focus()
                  }
                }}
              />
            ),
          )}
        </div>

        {error && (
          <span className="auth-field-error auth-centered-error">
            {error}
          </span>
        )}

        <button
          type="submit"
          className="auth-primary-button"
          disabled={
            submitting ||
            !email
          }
        >
          {submitting ? (
            <>
              <RefreshCw
                size={18}
                className="auth-team-spinner"
              />
              Verifying…
            </>
          ) : (
            <>
              Verify email
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      <div className="resend-code">
        {countdown > 0 ? (
          <span>
            Resend available in 0:
            {String(
              countdown,
            ).padStart(2, '0')}
          </span>
        ) : (
          <button
            type="button"
            disabled={
              resending ||
              !email
            }
            onClick={() =>
              void resendCode()
            }
          >
            <RefreshCw
              size={15}
              className={
                resending
                  ? 'auth-team-spinner'
                  : ''
              }
            />
            {resending
              ? 'Sending…'
              : 'Resend verification code'}
          </button>
        )}
      </div>

      <Link
        to="/auth/register"
        className="auth-back-link"
      >
        <ArrowLeft size={16} />
        Back to registration
      </Link>
    </section>
  )
}

export function ForgotPasswordPage() {
  const location = useLocation()
  const navigate = useNavigate()

  const routeState = location.state as
    | {
        email?: string
      }
    | null

  const [email, setEmail] = useState(
    routeState?.email ?? '',
  )
  const [error, setError] =
    useState('')
  const [serverError, setServerError] =
    useState('')
  const [submitting, setSubmitting] =
    useState(false)

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()

    const normalizedEmail =
      email.trim().toLowerCase()

    if (
      !allowedEmailPattern.test(
        normalizedEmail,
      )
    ) {
      setError(
        'Enter a valid @forbesadvisor.com email address.',
      )
      return
    }

    setSubmitting(true)
    setError('')
    setServerError('')

    try {
      const result =
        await startPasswordReset(
          normalizedEmail,
        )

      const nextStep =
        result.nextStep
          .resetPasswordStep as string

      if (
        nextStep ===
        'CONFIRM_RESET_PASSWORD_WITH_CODE'
      ) {
        navigate(
          '/auth/reset-password',
          {
            state: {
              email: normalizedEmail,
            },
          },
        )

        return
      }

      if (nextStep === 'DONE') {
        navigate(
          '/auth/sign-in',
          {
            replace: true,
            state: {
              email: normalizedEmail,
              notice:
                'Your password reset is complete.',
            },
          },
        )

        return
      }

      setServerError(
        'BuzzHub could not start password recovery. Please try again.',
      )
    } catch (resetError) {
      setServerError(
        getAuthErrorMessage(
          resetError,
          'forgotPassword',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="auth-card">
      <div className="verification-icon">
        <KeyRound size={27} />
      </div>

      <AuthHeading
        eyebrow="Account recovery"
        title="Forgot your password?"
        description="Enter your verified work email to receive a password-reset code."
      />

      {serverError && (
        <AuthMessage>
          {serverError}
        </AuthMessage>
      )}

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="auth-field">
          <label htmlFor="recovery-email">
            Work email
          </label>

          <div
            className={`auth-input-with-icon ${
              error
                ? 'has-error'
                : ''
            }`}
          >
            <Mail
              size={18}
              aria-hidden="true"
            />

            <input
              id="recovery-email"
              type="email"
              value={email}
              disabled={submitting}
              autoComplete="email"
              placeholder="you@forbesadvisor.com"
              aria-invalid={Boolean(
                error,
              )}
              onChange={(event) => {
                setEmail(
                  event.target.value,
                )
                setError('')
                setServerError('')
              }}
            />
          </div>

          {error && (
            <span className="auth-field-error">
              {error}
            </span>
          )}
        </div>

        <button
          type="submit"
          className="auth-primary-button"
          disabled={submitting}
        >
          {submitting ? (
            <>
              <RefreshCw
                size={18}
                className="auth-team-spinner"
              />
              Sending…
            </>
          ) : (
            <>
              Send reset code
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      <Link
        to="/auth/sign-in"
        className="auth-back-link"
      >
        <ArrowLeft size={16} />
        Back to sign in
      </Link>
    </section>
  )
}

export function ResetPasswordPage() {
  const location = useLocation()
  const navigate = useNavigate()

  const state = location.state as
    | {
        email?: string
      }
    | null

  const email = state?.email ?? ''

  const [code, setCode] =
    useState('')
  const [password, setPassword] =
    useState('')
  const [
    confirmation,
    setConfirmation,
  ] = useState('')

  const [errors, setErrors] = useState<
    Record<string, string>
  >({})

  const [serverError, setServerError] =
    useState('')
  const [completed, setCompleted] =
    useState(false)
  const [submitting, setSubmitting] =
    useState(false)

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()

    const nextErrors:
      Record<string, string> = {}

    if (!/^\d{6}$/.test(code)) {
      nextErrors.code =
        'Enter the six-digit reset code.'
    }

    if (!isPasswordValid(password)) {
      nextErrors.password =
        'Your password does not meet all requirements.'
    }

    if (
      password !== confirmation
    ) {
      nextErrors.confirmation =
        'Passwords do not match.'
    }

    if (!email) {
      nextErrors.email =
        'Password-reset details are missing.'
    }

    setErrors(nextErrors)
    setServerError('')

    if (
      Object.keys(
        nextErrors,
      ).length > 0
    ) {
      return
    }

    setSubmitting(true)

    try {
      await finishPasswordReset({
        email,
        confirmationCode: code,
        newPassword: password,
      })

      setCompleted(true)
    } catch (resetError) {
      setServerError(
        getAuthErrorMessage(
          resetError,
          'resetPassword',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (completed) {
    return (
      <section className="auth-card auth-result-card">
        <span className="auth-result-icon">
          <CheckCircle2 size={34} />
        </span>

        <AuthHeading
          eyebrow="Password updated"
          title="Your password has been reset"
          description="You can now return to the sign-in screen."
        />

        <button
          type="button"
          className="auth-primary-button"
          onClick={() =>
            navigate(
              '/auth/sign-in',
              {
                replace: true,
                state: {
                  email,
                  notice:
                    'Password reset successfully. Sign in with your new password.',
                },
              },
            )
          }
        >
          Return to sign in
          <ArrowRight size={18} />
        </button>
      </section>
    )
  }

  return (
    <section className="auth-card auth-card-wide">
      <AuthHeading
        eyebrow="Account recovery"
        title="Create a new password"
        description={
          `Enter the code sent to ` +
          `${maskEmail(email)}.`
        }
      />

      {!email && (
        <AuthMessage>
          Password-reset details are
          missing. Start the recovery
          process again.
        </AuthMessage>
      )}

      {serverError && (
        <AuthMessage>
          {serverError}
        </AuthMessage>
      )}

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="auth-field">
          <label htmlFor="reset-code">
            Six-digit reset code
          </label>

          <input
            id="reset-code"
            type="text"
            value={code}
            disabled={
              submitting ||
              !email
            }
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            className={
              errors.code
                ? 'has-error'
                : ''
            }
            placeholder="000000"
            onChange={(event) => {
              setCode(
                event.target.value
                  .replace(/\D/g, '')
                  .slice(0, 6),
              )

              setServerError('')

              setErrors((current) => ({
                ...current,
                code: '',
              }))
            }}
          />

          {errors.code && (
            <span className="auth-field-error">
              {errors.code}
            </span>
          )}
        </div>

        <PasswordField
          id="new-password"
          label="New password"
          value={password}
          disabled={submitting}
          autoComplete="new-password"
          placeholder="Create a secure password"
          error={errors.password}
          onChange={(value) => {
            setPassword(value)
            setServerError('')

            setErrors((current) => ({
              ...current,
              password: '',
            }))
          }}
        />

        <PasswordRequirements
          password={password}
        />

        <PasswordField
          id="confirm-new-password"
          label="Confirm new password"
          value={confirmation}
          disabled={submitting}
          autoComplete="new-password"
          placeholder="Enter the password again"
          error={errors.confirmation}
          onChange={(value) => {
            setConfirmation(value)
            setServerError('')

            setErrors((current) => ({
              ...current,
              confirmation: '',
            }))
          }}
        />

        <button
          type="submit"
          className="auth-primary-button"
          disabled={
            submitting ||
            !email
          }
        >
          {submitting ? (
            <>
              <RefreshCw
                size={18}
                className="auth-team-spinner"
              />
              Resetting password…
            </>
          ) : (
            <>
              Reset password
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      {!email && (
        <Link
          to="/auth/forgot-password"
          className="auth-back-link"
        >
          <ArrowLeft size={16} />
          Restart account recovery
        </Link>
      )}
    </section>
  )
}

export function MfaSetupPage() {
  const navigate = useNavigate()
  const { user, refreshSession } = useAuth()
  const [completionError, setCompletionError] = useState('')
  if (!user) return null
  if (user.mfaRecoveryState === 'RESET_PENDING') return <section className="auth-card"><header className="auth-heading"><span>Authenticator recovery</span><h2>Authenticator state needs reconciliation</h2><p>Your account remains restricted because BuzzHub could not confirm the final authenticator state. Do not retry enrollment or assume the previous authenticator still works. Contact an Administrator; if this is the only Administrator account, use the documented AWS-owner recovery procedure.</p></header></section>
  if (user.mfaRecoveryState === 'FRESH_SIGN_IN_REQUIRED') return <section className="auth-card"><header className="auth-heading"><span>Authenticator replacement</span><h2>Confirm your fresh sign-in</h2><p>BuzzHub will read back the verified authenticator before restoring normal access.</p></header>{completionError&&<p role="alert" className="auth-form-message is-error">{completionError}</p>}<button className="auth-primary-button" type="button" onClick={() => { setCompletionError('');void import('../../services/mfaAdminApi').then(async ({ completeMfaRecovery }) => { try { await completeMfaRecovery();await refreshSession();navigate('/settings') } catch { setCompletionError('BuzzHub could not confirm replacement completion. Your account remains restricted; retry or contact an Administrator.') } }) }}>Complete replacement</button></section>
  return (
    <AuthenticatorEnrollment
      key={user.userId}
      accountName={user.email}
      onEnabled={user.mfaReplacementRequired ? async () => {
        const { completeMfaRecovery } = await import('../../services/mfaAdminApi')
        await completeMfaRecovery()
        await refreshSession()
      } : undefined}
      onReturn={() => navigate('/settings')}
    />
  )
}
