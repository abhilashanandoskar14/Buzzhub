import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { beforeEach, mock, test } from 'node:test'

// Synthetic values exist only in test-process memory. No Cognito requests.
const calls = []
let preference
let failure
let signInResult
const testSecret = randomBytes(20).toString('hex').toUpperCase()
const testCode = String(randomBytes(4).readUInt32BE() % 1000000).padStart(6, '0')

function api(name, output) {
  return async (...args) => {
    calls.push({ name, args })
    if (failure?.operation === name) throw { name: failure.name }
    return typeof output === 'function' ? output() : output
  }
}

mock.module('aws-amplify/auth', {
  exports: {
    fetchMFAPreference: api('fetch', () => preference),
    setUpTOTP: api('setup', () => ({ sharedSecret: testSecret })),
    verifyTOTPSetup: api('verify'),
    updateMFAPreference: api('update'),
    confirmSignIn: api('confirm', () => signInResult),
  },
})

const mfa = await import('../src/auth/mfaService.ts')

beforeEach(() => {
  calls.length = 0
  preference = {}
  failure = undefined
  signInResult = { isSignedIn: true, nextStep: { signInStep: 'DONE' } }
})

test('unenrolled users are not reported as enabled', async () => {
  assert.equal(await mfa.isAuthenticatorEnabled(), false)
  preference = { enabled: ['TOTP'], preferred: undefined }
  assert.equal(await mfa.isAuthenticatorEnabled(), true)
})

test('status read failure is not misreported as MFA disabled', async () => {
  failure = { operation: 'fetch', name: 'NetworkError' }
  await assert.rejects(mfa.isAuthenticatorEnabled(), { name: 'NetworkError' })
})

test('setup checks existing MFA before requesting a secret', async () => {
  preference = { enabled: ['TOTP'] }
  await assert.rejects(mfa.beginAuthenticatorSetup('synthetic@example.invalid'), { name: 'AuthenticatorAlreadyEnabled' })
  assert.deepEqual(calls.map(call => call.name), ['fetch'])
  assert.match(mfa.getMfaErrorMessage({ name: 'AuthenticatorAlreadyEnabled' }), /Contact an Administrator/)
})

test('setup URI and manual key agree and encode reserved label characters', async () => {
  const account = 'synthetic+research&team@example.invalid'
  const details = await mfa.beginAuthenticatorSetup(account)
  const uri = new URL(details.setupUri)
  assert.equal(uri.protocol, 'otpauth:')
  assert.equal(uri.hostname, 'totp')
  assert.equal(decodeURIComponent(uri.pathname), `/BuzzHub:${account}`)
  assert.ok(uri.searchParams.get('secret') === testSecret)
  assert.ok(details.sharedSecret === testSecret)
  assert.equal(uri.searchParams.get('issuer'), 'BuzzHub')
  assert.equal(uri.searchParams.get('digits'), '6')
  assert.equal(uri.searchParams.get('period'), '30')
  assert.deepEqual(calls.map(call => call.name), ['fetch', 'setup'])
})

test('setup API failure does not return fabricated setup material', async () => {
  failure = { operation: 'setup', name: 'NetworkError' }
  await assert.rejects(mfa.beginAuthenticatorSetup('synthetic@example.invalid'), { name: 'NetworkError' })
})

test('malformed setup and challenge codes never reach Cognito', async () => {
  for (const code of ['', '1', '12345', '1234567', 'ABCDEF', ' 123456', '１２３４５６']) {
    assert.equal(mfa.isAuthenticatorCode(code), false)
    await assert.rejects(mfa.verifyAuthenticatorSetup(code))
    await assert.rejects(mfa.confirmAuthenticatorSignIn(code))
  }
  assert.equal(calls.length, 0)
})

test('verification failure cannot update the preference', async () => {
  failure = { operation: 'verify', name: 'CodeMismatchException' }
  await assert.rejects(mfa.verifyAuthenticatorSetup(testCode), { name: 'CodeMismatchException' })
  assert.deepEqual(calls.map(call => call.name), ['verify'])
})

test('enrollment never prefers TOTP before successful verification', async () => {
  failure = { operation: 'verify', name: 'CodeMismatchException' }
  let verified = false
  await assert.rejects(mfa.verifyAndEnableAuthenticator(testCode, () => { verified = true; return true }))
  assert.equal(verified, false)
  assert.deepEqual(calls.map(call => call.name), ['verify'])
})

test('successful enrollment verifies then clears setup material then enables', async () => {
  preference = { enabled: ['TOTP'] }
  const enabled = await mfa.verifyAndEnableAuthenticator(testCode, () => {
    calls.push({ name: 'clear-setup' })
    return true
  })
  assert.equal(enabled, true)
  assert.deepEqual(calls.map(call => call.name), ['verify', 'clear-setup', 'update', 'fetch'])
})

test('leaving setup after verification prevents a further preference write', async () => {
  assert.equal(await mfa.verifyAndEnableAuthenticator(testCode, () => false), false)
  assert.deepEqual(calls.map(call => call.name), ['verify'])
})

test('verification sends the supplied code only to verifyTOTPSetup', async () => {
  await mfa.verifyAuthenticatorSetup(testCode)
  assert.deepEqual(calls.map(call => call.name), ['verify'])
  assert.ok(calls[0].args[0].code === testCode)
})

test('enable sets TOTP preferred and confirms server status', async () => {
  preference = { enabled: ['TOTP'], preferred: 'TOTP' }
  await mfa.enableAuthenticator()
  assert.deepEqual(calls.map(call => call.name), ['update', 'fetch'])
  assert.deepEqual(calls[0].args, [{ totp: 'PREFERRED' }])
})

test('a failed preference update can retry without generating a new secret', async () => {
  failure = { operation: 'update', name: 'NetworkError' }
  await assert.rejects(mfa.enableAuthenticator(), { name: 'NetworkError' })
  failure = undefined
  preference = { enabled: ['TOTP'] }
  await mfa.enableAuthenticator()
  assert.deepEqual(calls.map(call => call.name), ['update', 'update', 'fetch'])
})

test('enable fails if Cognito does not report TOTP enabled', async () => {
  await assert.rejects(mfa.enableAuthenticator())
})

test('challenge returns Cognito completion and preserves incomplete results', async () => {
  const complete = await mfa.confirmAuthenticatorSignIn(testCode)
  assert.equal(complete.isSignedIn, true)
  assert.ok(calls[0].args[0].challengeResponse === testCode)
  signInResult = { isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_TOTP_CODE' } }
  const incomplete = await mfa.confirmAuthenticatorSignIn(testCode)
  assert.equal(incomplete.isSignedIn, false)
})

test('challenge errors remain failures', async () => {
  for (const name of ['CodeMismatchException', 'ExpiredCodeException', 'NotAuthorizedException', 'TooManyRequestsException']) {
    failure = { operation: 'confirm', name }
    await assert.rejects(mfa.confirmAuthenticatorSignIn(testCode), { name })
  }
})

test('errors never expose SDK payloads and distinguish session expiry', () => {
  for (const name of ['CodeMismatchException', 'ExpiredCodeException', 'NotAuthorizedException', 'NetworkError', 'UnknownError']) {
    const message = mfa.getMfaErrorMessage({ name, message: testSecret })
    assert.ok(!message.includes(testSecret))
    assert.ok(message.length > 0)
  }
  assert.equal(mfa.isMfaSessionExpired({ name: 'NotAuthorizedException' }), true)
  assert.equal(mfa.isMfaSessionExpired({ name: 'SignInException' }), true)
  assert.equal(mfa.isMfaSessionExpired({ name: 'CodeMismatchException' }), false)
  assert.equal(mfa.isMfaSessionExpired(null), false)
})
