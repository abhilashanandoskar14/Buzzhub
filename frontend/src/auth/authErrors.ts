export type AuthOperation =
  | 'register'
  | 'verify'
  | 'signIn'
  | 'resend'
  | 'forgotPassword'
  | 'resetPassword'

function getErrorName(error: unknown) {
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    typeof error.name === 'string'
  ) {
    return error.name
  }

  return ''
}

export function getAuthErrorMessage(
  error: unknown,
  operation: AuthOperation,
) {
  const errorName = getErrorName(error)

  switch (errorName) {
    case 'UsernameExistsException':
      return 'An account already exists for this email address.'

    case 'InvalidPasswordException':
      return 'The password does not meet the BuzzHub security requirements.'

    case 'CodeMismatchException':
      return 'The verification code is incorrect. Check the code and try again.'

    case 'ExpiredCodeException':
      return 'The verification code has expired. Request a new code.'

    case 'UserNotConfirmedException':
      return 'Your email address has not been verified yet.'

    case 'NotAuthorizedException':
      if (operation === 'signIn') {
        return 'The email address or password is incorrect.'
      }

      return 'This request could not be authorized.'

    case 'LimitExceededException':
    case 'TooManyRequestsException':
      return 'Too many attempts were made. Wait a few minutes and try again.'

    case 'CodeDeliveryFailureException':
      return 'The verification email could not be sent. Please try again.'

    case 'InvalidParameterException':
      return 'Some information is invalid. Review the form and try again.'

    case 'UserNotFoundException':
      if (operation === 'signIn') {
        return 'The email address or password is incorrect.'
      }

      return 'If an account exists for this email, reset instructions will be sent.'

    default:
      if (operation === 'forgotPassword') {
        return 'If an account exists for this email, reset instructions will be sent.'
      }

      return 'BuzzHub could not complete the request. Please try again.'
  }
}