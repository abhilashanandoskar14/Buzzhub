import {
  confirmResetPassword,
  confirmSignUp,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth'

import { loadSessionProfile, type SessionProfile } from '../services/appApi.ts'

export type BuzzHubRole =
  | 'Administrator'
  | 'AssistantManager'

export type AuthenticatedUser = SessionProfile

export type RegisterUserInput = {
  fullName: string
  email: string
  teamId: string
  password: string
}

export type SignInUserInput = {
  email: string
  password: string
}

export type ConfirmRegistrationInput = {
  email: string
  confirmationCode: string
}

export type ConfirmPasswordResetInput = {
  email: string
  confirmationCode: string
  newPassword: string
}

export async function registerUser({
  fullName,
  email,
  teamId,
  password,
}: RegisterUserInput) {
  const normalizedEmail =
    email.trim().toLowerCase()

  return signUp({
    username: normalizedEmail,
    password,
    options: {
      userAttributes: {
        email: normalizedEmail,
        name: fullName.trim(),
        'custom:team_id': teamId,
      },
      autoSignIn: false,
    },
  })
}

export async function confirmUserRegistration({
  email,
  confirmationCode,
}: ConfirmRegistrationInput) {
  return confirmSignUp({
    username: email.trim().toLowerCase(),
    confirmationCode: confirmationCode.trim(),
  })
}

export async function resendRegistrationCode(
  email: string,
) {
  return resendSignUpCode({
    username: email.trim().toLowerCase(),
  })
}

export async function authenticateUser({
  email,
  password,
}: SignInUserInput) {
  return signIn({
    username: email.trim().toLowerCase(),
    password,
    options: {
      authFlowType: 'USER_SRP_AUTH',
    },
  })
}

export async function startPasswordReset(
  email: string,
) {
  return resetPassword({
    username: email.trim().toLowerCase(),
  })
}

export async function finishPasswordReset({
  email,
  confirmationCode,
  newPassword,
}: ConfirmPasswordResetInput) {
  return confirmResetPassword({
    username: email.trim().toLowerCase(),
    confirmationCode: confirmationCode.trim(),
    newPassword,
  })
}

export async function logoutUser() {
  await signOut()
}

export async function loadAuthenticatedUser():
Promise<AuthenticatedUser> {
  await getCurrentUser()
  return loadSessionProfile()
}
