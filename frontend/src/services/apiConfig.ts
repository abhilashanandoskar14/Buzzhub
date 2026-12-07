export function authenticatedApiBaseUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_API_URL?.trim()
  if (!configured) throw new Error('API unavailable')
  const url = new URL(configured)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('API unavailable')
  }
  return configured.replace(/\/+$/, '')
}
