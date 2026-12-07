import { Amplify } from 'aws-amplify'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'
import { sharedInMemoryStorage } from 'aws-amplify/utils'

// Do not persist JWTs or refresh tokens in browser storage. A full reload
// requires sign-in again. SDK challenge-session storage is a separate limitation
// documented in docs/mfa-security-review.md; this setting does not fix it.
cognitoUserPoolsTokenProvider.setKeyValueStorage(sharedInMemoryStorage)

function requireEnvironmentValue(
  name: string,
  value: string | undefined,
) {
  const normalizedValue = value?.trim()

  if (!normalizedValue) {
    throw new Error(
      `Missing required BuzzHub configuration: ${name}`,
    )
  }

  return normalizedValue
}

const userPoolId = requireEnvironmentValue(
  'VITE_COGNITO_USER_POOL_ID',
  import.meta.env.VITE_COGNITO_USER_POOL_ID,
)

const userPoolClientId = requireEnvironmentValue(
  'VITE_COGNITO_USER_POOL_CLIENT_ID',
  import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID,
)

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId,
      userPoolClientId,
      loginWith: {
        email: true,
      },
      signUpVerificationMethod: 'code',
    },
  },
})
