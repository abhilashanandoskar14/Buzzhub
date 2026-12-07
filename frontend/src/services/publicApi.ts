export type ActiveTeam = {
  teamId: string
  name: string
}

type ActiveTeamsResponse = {
  teams: ActiveTeam[]
  requestId: string
}

const REQUEST_TIMEOUT_MS = 5000

function getApiBaseUrl() {
  const configuredUrl =
    import.meta.env.VITE_PUBLIC_API_URL?.trim()

  if (!configuredUrl) {
    throw new Error(
      'BuzzHub public API URL is not configured.',
    )
  }

  let parsedUrl: URL

  try {
    parsedUrl = new URL(configuredUrl)
  } catch {
    throw new Error(
      'BuzzHub public API URL is invalid.',
    )
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new Error(
      'BuzzHub public API must use HTTPS.',
    )
  }

  return configuredUrl.replace(/\/+$/, '')
}

function isActiveTeam(value: unknown): value is ActiveTeam {
  if (
    typeof value !== 'object' ||
    value === null
  ) {
    return false
  }

  const team = value as Record<string, unknown>

  return (
    typeof team.teamId === 'string' &&
    team.teamId.trim().length > 0 &&
    typeof team.name === 'string' &&
    team.name.trim().length > 0
  )
}

function isActiveTeamsResponse(
  value: unknown,
): value is ActiveTeamsResponse {
  if (
    typeof value !== 'object' ||
    value === null
  ) {
    return false
  }

  const response = value as Record<string, unknown>

  return (
    Array.isArray(response.teams) &&
    response.teams.every(isActiveTeam) &&
    typeof response.requestId === 'string'
  )
}

export async function listActiveTeams(): Promise<
  ActiveTeam[]
> {
  const apiBaseUrl = getApiBaseUrl()
  const controller = new AbortController()

  const timeoutId = window.setTimeout(() => {
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(
      `${apiBaseUrl}/public/teams`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      },
    )

    if (!response.ok) {
      throw new Error(
        `Team service returned ${response.status}.`,
      )
    }

    const payload: unknown = await response.json()

    if (!isActiveTeamsResponse(payload)) {
      throw new Error(
        'Team service returned an invalid response.',
      )
    }

    const uniqueTeams = new Map<string, ActiveTeam>()

    for (const team of payload.teams) {
      uniqueTeams.set(team.teamId, {
        teamId: team.teamId.trim(),
        name: team.name.trim(),
      })
    }

    const teams = Array.from(uniqueTeams.values())

    if (teams.length === 0) {
      throw new Error(
        'No active teams are currently available.',
      )
    }

    return teams
  } catch (error) {
    if (
      error instanceof DOMException &&
      error.name === 'AbortError'
    ) {
      throw new Error(
        'The team service took too long to respond.',
      )
    }

    if (error instanceof Error) {
      throw error
    }

    throw new Error(
      'The team service is currently unavailable.',
    )
  } finally {
    window.clearTimeout(timeoutId)
  }
}