import { fetchAuthSession } from 'aws-amplify/auth'
import { authenticatedApiBaseUrl } from './apiConfig.ts'

export type SessionProfile = {
  userId: string
  fullName: string
  email: string
  teamId: string
  role: 'Administrator' | 'AssistantManager'
  mfaReplacementRequired: boolean
  mfaRecoveryState: 'RESET_PENDING' | 'REENROLLMENT_REQUIRED' | 'FRESH_SIGN_IN_REQUIRED' | null
  permissions: { projectScope: 'all' | 'team'; canReadAudit: boolean }
}

export class AppApiError extends Error {
  status: number
  code: string
  constructor(status: number, code = '') {
    super(code === 'PROFILE_INACTIVE' ? 'Your BuzzHub account is inactive. Contact an Administrator.'
      : code === 'MFA_REPLACEMENT_REQUIRED' ? 'You must enroll a new authenticator before using BuzzHub.'
      : status === 401 ? 'Your session could not be verified. Sign out and sign in again.'
        : status === 403 ? 'Your BuzzHub access could not be verified. Contact an Administrator.'
          : 'BuzzHub could not verify your access because the service is unavailable. Please retry.')
    this.name = 'AppApiError'
    this.status = status
    this.code = code
  }
}

const denialListeners = new Set<(error: AppApiError) => void>()
export function onAccessDenied(listener: (error: AppApiError) => void) {
  denialListeners.add(listener)
  return () => { denialListeners.delete(listener) }
}

export async function appRequest(path: string, body?: unknown, method?: 'GET' | 'POST' | 'PUT'): Promise<unknown> {
  if (!path.startsWith('/app/') || path.includes('://')) throw new AppApiError(503)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const base = authenticatedApiBaseUrl()
    const session = await fetchAuthSession()
    const token = session.tokens?.accessToken
    if (!token) throw new AppApiError(401)
    const result = await fetch(`${base}${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Authorization: `Bearer ${token.toString()}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
    })
    if (!result.ok) {
      // Only compare an allowlisted code. Never forward raw server/SDK errors.
      const data = await result.json().catch(() => null)
      throw new AppApiError(result.status, typeof data?.code === 'string' ? data.code : '')
    }
    return await result.json()
  } catch (error) {
    const safe = error instanceof AppApiError ? error : new AppApiError(503)
    if ((safe.status === 401 || safe.status === 403) && safe.code !== 'MFA_REPLACEMENT_REQUIRED') denialListeners.forEach(listener => listener(safe))
    throw safe
  } finally {
    clearTimeout(timeout)
  }
}

export function validateSessionProfile(value: unknown): SessionProfile {
  if (!value || typeof value !== 'object') throw new AppApiError(503)
  const profile = value as Record<string, unknown>
  const expected = ['userId', 'fullName', 'email', 'teamId', 'role', 'mfaReplacementRequired', 'mfaRecoveryState', 'permissions']
  const permissions = profile.permissions as Record<string, unknown> | null
  if (Object.keys(profile).sort().join() !== expected.sort().join()
      || !['userId', 'fullName', 'email', 'teamId'].every(key => typeof profile[key] === 'string' && (profile[key] as string).trim().length > 0)
      || !['Administrator', 'AssistantManager'].includes(String(profile.role))
      || typeof profile.mfaReplacementRequired !== 'boolean'
      || ![null, 'RESET_PENDING', 'REENROLLMENT_REQUIRED', 'FRESH_SIGN_IN_REQUIRED'].includes(profile.mfaRecoveryState as null | string)
      || (profile.mfaReplacementRequired !== (profile.mfaRecoveryState !== null))
      || !permissions || typeof permissions !== 'object'
      || Object.keys(permissions).sort().join() !== 'canReadAudit,projectScope'
      || permissions.projectScope !== (profile.role === 'Administrator' ? 'all' : 'team')
      || permissions.canReadAudit !== (profile.role === 'Administrator')) throw new AppApiError(503)
  return value as SessionProfile
}

export async function loadSessionProfile(): Promise<SessionProfile> {
  return validateSessionProfile(await appRequest('/app/me'))
}

export const telemetryRoutes = new Set([
  '/', '/new-analysis', '/projects', '/analytics', '/ai-output-converter', '/confidence-review',
  '/master-data', '/user-administration', '/settings', '/help', '/auth/mfa-setup',
])

export function reportPageView(pathname: string): void {
  // Exact paths only: query strings, fragments, search text and dynamic IDs never leave the UI.
  if (!telemetryRoutes.has(pathname)) return
  void appRequest('/app/audit/events', { eventType: 'PAGE_VIEW', route: pathname, metadata: {} }).catch(() => {
    // Best effort only. No persistent queue, raw error logging or blocking navigation.
  })
}
