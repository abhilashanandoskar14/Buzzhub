import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { beforeEach, mock, test } from 'node:test'

let session
let currentUser
let calls = []
let result
let failure
const privateValue = randomBytes(32).toString('hex')
mock.module('aws-amplify/auth', { exports: {
  fetchAuthSession: async () => session,
  getCurrentUser: async () => { if (!currentUser) throw new Error(); return currentUser },
  confirmResetPassword() {}, confirmSignUp() {}, resendSignUpCode() {}, resetPassword() {}, signIn() {}, signOut() {}, signUp() {},
} })
mock.module('../src/services/apiConfig.ts', { exports: { authenticatedApiBaseUrl: () => 'https://api.example.invalid' } })
const api = await import('../src/services/appApi.ts')
const auth = await import('../src/auth/authService.ts')
const profile = { userId: 'synthetic', fullName: 'Synthetic', email: 'synthetic@forbesadvisor.com', teamId: 'finserv',
  role: 'AssistantManager', mfaReplacementRequired: false, mfaRecoveryState: null, permissions: { projectScope: 'team', canReadAudit: false } }

test('replacement-required denial is safe and does not discard the recovery session', async () => {
  let denied = false
  const unsubscribe = api.onAccessDenied(() => { denied = true })
  result = { ok: false, status: 403, json: async () => ({ code: 'MFA_REPLACEMENT_REQUIRED' }) }
  await assert.rejects(api.appRequest('/app/researcher-tags'), error => error.code === 'MFA_REPLACEMENT_REQUIRED')
  assert.equal(denied, false)
  unsubscribe()
})

beforeEach(() => {
  session = { tokens: { accessToken: { toString: () => privateValue }, idToken: { payload: { 'cognito:groups': ['Administrators'] } } } }
  currentUser = { userId: 'browser-not-authoritative', username: 'browser-not-authoritative' }
  calls = []; result = { ok: true, status: 200, json: async () => structuredClone(profile) }; failure = false
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    if (failure) throw new Error(privateValue)
    return result
  }
})

test('session profile comes only from /app/me, never cached token roles', async () => {
  const user = await auth.loadAuthenticatedUser()
  assert.deepEqual(user, profile)
  assert.equal(calls[0].url, 'https://api.example.invalid/app/me')
  const options = calls[0].options
  assert.ok(options.headers.Authorization === `Bearer ${privateValue}`)
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
})

test('signed-out users never call protected API', async () => {
  currentUser = null
  await assert.rejects(auth.loadAuthenticatedUser())
  assert.equal(calls.length, 0)
})

test('missing access token fails closed without fetching', async () => {
  session = {}
  await assert.rejects(api.loadSessionProfile(), error => error instanceof api.AppApiError && error.status === 401)
  assert.equal(calls.length, 0)
})

for (const status of [401, 403, 429, 500, 503]) {
  test(`HTTP ${status} never falls back or exposes server errors`, async () => {
    result = { ok: false, status, json: async () => ({ message: privateValue }) }
    await assert.rejects(auth.loadAuthenticatedUser(), error => error instanceof api.AppApiError && !error.message.includes(privateValue))
  })
}

test('inactive account gives a specific safe error and invalidates prior access', async () => {
  let denied
  const unsubscribe = api.onAccessDenied(error => { denied = error })
  result = { ok: false, status: 403, json: async () => ({ code: 'PROFILE_INACTIVE', message: privateValue }) }
  await assert.rejects(api.loadSessionProfile(), /inactive/)
  assert.equal(denied.status, 403)
  unsubscribe()
})

test('network errors are sanitized', async () => {
  failure = true
  await assert.rejects(api.loadSessionProfile(), error => error.status === 503 && !error.message.includes(privateValue))
})

test('invalid or inconsistent server profile cannot grant administrator access', async () => {
  for (const value of [null, {}, { ...profile, permissions: { projectScope: 'all', canReadAudit: true } },
    { ...profile, role: 'Unknown' }, { ...profile, token: privateValue }, { ...profile, fullName: '' }]) {
    result.json = async () => value
    await assert.rejects(api.loadSessionProfile(), error => error.status === 503)
  }
})

test('valid server administrator permissions are retained', async () => {
  const admin = { ...profile, role: 'Administrator', permissions: { projectScope: 'all', canReadAudit: true } }
  result.json = async () => admin
  assert.deepEqual(await auth.loadAuthenticatedUser(), admin)
})

test('navigation telemetry is non-blocking, exact-route-only and privacy safe', async () => {
  assert.equal(api.reportPageView('/projects'), undefined)
  api.reportPageView('/projects?search=private')
  api.reportPageView('/projects#private')
  api.reportPageView('/projects/private-id')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, 1)
  assert.deepEqual(JSON.parse(calls[0].options.body), { eventType: 'PAGE_VIEW', route: '/projects', metadata: {} })
})

test('telemetry network failure does not reject navigation', async () => {
  failure = true
  assert.equal(api.reportPageView('/settings'), undefined)
  await new Promise(resolve => setImmediate(resolve))
})
