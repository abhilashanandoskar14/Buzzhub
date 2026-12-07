import {
  confirmSignIn,
  fetchMFAPreference,
  setUpTOTP,
  updateMFAPreference,
  verifyTOTPSetup,
} from 'aws-amplify/auth'

export type AuthenticatorSetup = {
  sharedSecret: string
  setupUri: string
}

export function isAuthenticatorCode(code: string) {
  return /^\d{6}$/.test(code)
}

function requireAuthenticatorCode(code: string) {
  if (!isAuthenticatorCode(code)) {
    throw new Error('Enter the six-digit code from your authenticator app.')
  }
}

export async function isAuthenticatorEnabled() {
  const preference = await fetchMFAPreference()
  return preference.enabled?.includes('TOTP') ?? false
}

// Call only after an explicit enrollment action. Never log or persist the result.
export async function beginAuthenticatorSetup(accountName: string): Promise<AuthenticatorSetup> {
  if (await isAuthenticatorEnabled()) {
    const error = new Error('An authenticator is already enabled.')
    error.name = 'AuthenticatorAlreadyEnabled'
    throw error
  }

  const details = await setUpTOTP()
  // Encode the account label: an email may contain reserved URI characters.
  const setupUri = new URL(`otpauth://totp/${encodeURIComponent(`BuzzHub:${accountName}`)}`)
  setupUri.searchParams.set('secret', details.sharedSecret)
  setupUri.searchParams.set('issuer', 'BuzzHub')
  setupUri.searchParams.set('algorithm', 'SHA1')
  setupUri.searchParams.set('digits', '6')
  setupUri.searchParams.set('period', '30')

  return { sharedSecret: details.sharedSecret, setupUri: setupUri.toString() }
}

export async function verifyAuthenticatorSetup(code: string) {
  requireAuthenticatorCode(code)
  await verifyTOTPSetup({ code })
}

// Separate from verification so a failed preference update can be retried
// without associating another secret or reusing an already accepted code.
export async function enableAuthenticator() {
  await updateMFAPreference({ totp: 'PREFERRED' })
  if (!await isAuthenticatorEnabled()) {
    throw new Error('Authenticator status could not be confirmed. Try saving again.')
  }
}

export async function verifyAndEnableAuthenticator(code: string, onVerified: () => boolean) {
  await verifyAuthenticatorSetup(code)
  // The view clears setup material after verification. If it has unmounted,
  // do not initiate another account mutation in the background.
  if (!onVerified()) return false
  await enableAuthenticator()
  return true
}

export async function confirmAuthenticatorSignIn(code: string) {
  requireAuthenticatorCode(code)
  return confirmSignIn({ challengeResponse: code })
}

export function getMfaErrorMessage(error: unknown): string {
  const name = typeof error === 'object' && error !== null && 'name' in error
    ? error.name
    : ''

  switch (name) {
    case 'AuthenticatorAlreadyEnabled':
      return 'An authenticator is already enabled. Contact an Administrator for recovery or device replacement.'
    case 'CodeMismatchException':
    case 'VerifySoftwareTokenException':
      return 'That code could not be verified. Check your device clock and try the latest code from your authenticator app.'
    case 'ExpiredCodeException':
      return 'That code has expired. Enter the latest code from your authenticator app.'
    case 'LimitExceededException':
    case 'TooManyRequestsException':
      return 'Too many attempts. Wait a few minutes before trying again.'
    case 'NotAuthorizedException':
    case 'UserUnAuthenticatedException':
    case 'SignInException':
      return 'Your verification session has expired. Sign in again to continue.'
    case 'NetworkError':
      return 'Unable to connect. Check your connection and try again.'
    default:
      // Never expose SDK messages, which may contain sensitive request details.
      return 'Authenticator verification could not be completed. Please try again.'
  }
}

export function isMfaSessionExpired(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false
  return ['NotAuthorizedException', 'UserUnAuthenticatedException', 'SignInException']
    .includes(String(error.name))
}
