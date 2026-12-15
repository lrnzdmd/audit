/**
 * Minimal fetch wrapper. All requests go to the same origin (proxied in dev,
 * served behind the same reverse proxy in production), so the session cookie
 * is sent automatically. Unsafe methods carry the CSRF token Django sets in
 * the `csrftoken` cookie.
 */

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(`API request failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function readCookie(name: string): string | undefined {
  return document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`))
    ?.split('=')[1]
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')

  if (!SAFE_METHODS.has(method)) {
    const csrfToken = readCookie('csrftoken')
    if (csrfToken) headers.set('X-CSRFToken', decodeURIComponent(csrfToken))
  }

  const response = await fetch(`/api${path}`, {
    ...init,
    method,
    headers,
    credentials: 'same-origin',
  })

  const contentType = response.headers.get('Content-Type') ?? ''
  const body: unknown = contentType.includes('application/json') ? await response.json() : null

  if (!response.ok) throw new ApiError(response.status, body)
  return body as T
}
