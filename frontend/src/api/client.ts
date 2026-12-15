/**
 * Typed API client generated from the backend's OpenAPI schema.
 *
 * The SPA and the API share one origin (Vite proxy in development, the same
 * reverse proxy in production), so the HttpOnly session cookie travels by
 * itself. Unsafe requests carry Django's CSRF token from the `csrftoken` cookie;
 * if the cookie isn't there yet, it is fetched once first.
 */
import createClient, { type Middleware } from 'openapi-fetch'
import type { components, paths } from './schema'

export type Schemas = components['schemas']

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE'])
const CSRF_COOKIE = 'csrftoken'

export function readCookie(name: string): string | undefined {
  const row = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`))
  return row ? decodeURIComponent(row.slice(name.length + 1)) : undefined
}

let pendingCsrf: Promise<void> | null = null

async function ensureCsrfCookie(): Promise<void> {
  if (readCookie(CSRF_COOKIE)) return
  pendingCsrf ??= fetch(`${origin()}/api/auth/csrf/`, { credentials: 'same-origin' })
    .then(() => undefined)
    .finally(() => {
      pendingCsrf = null
    })
  await pendingCsrf
}

const csrfMiddleware: Middleware = {
  async onRequest({ request }) {
    if (SAFE_METHODS.has(request.method)) return request
    await ensureCsrfCookie()
    const token = readCookie(CSRF_COOKIE)
    if (token) request.headers.set('X-CSRFToken', token)
    return request
  },
}

function origin(): string {
  return globalThis.location.origin
}

export const api = createClient<paths>({
  baseUrl: origin(),
  credentials: 'same-origin',
  headers: { Accept: 'application/json' },
  // Delegate per-call so test mocks (vi.stubGlobal('fetch', ...)) work cleanly.
  fetch: (request) => globalThis.fetch(request),
})
api.use(csrfMiddleware)

// --- Errors ---------------------------------------------------------------------

/** DRF error bodies: `{ field: [messages] }`, `{ detail }` or `{ non_field_errors }`. */
type DrfErrorBody = Record<string, unknown>

export class ApiError extends Error {
  readonly status: number
  readonly body: DrfErrorBody

  constructor(status: number, body: unknown) {
    super(`API request failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = typeof body === 'object' && body !== null ? (body as DrfErrorBody) : {}
  }

  /** First message per field, for showing next to form inputs. */
  get fieldErrors(): Record<string, string> {
    const errors: Record<string, string> = {}
    for (const [field, value] of Object.entries(this.body)) {
      if (field === 'detail' || field === 'non_field_errors') continue
      const message = Array.isArray(value) ? value[0] : value
      if (typeof message === 'string') errors[field] = message
    }
    return errors
  }

  /** A message that isn't tied to a field. */
  get formError(): string | undefined {
    const { detail, non_field_errors: nonField } = this.body
    if (typeof detail === 'string') return detail
    if (Array.isArray(nonField) && typeof nonField[0] === 'string') return nonField[0]
    if (this.status === 429) return 'Too many attempts. Please wait a moment and try again.'
    if (this.status >= 500) return 'Something went wrong on our side. Please try again.'
    return undefined
  }
}

/** Turn an openapi-fetch result into data, or throw an ApiError. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (!result.response.ok) throw new ApiError(result.response.status, result.error)
  return result.data as T
}

/**
 * Send a multipart/form-data POST request with CSRF protection and ApiError
 * handling. Do not set Content-Type manually so fetch attaches the boundary.
 */
export async function postMultipart<T>(path: string, formData: FormData): Promise<T> {
  await ensureCsrfCookie()
  const headers = new Headers({ Accept: 'application/json' })
  const token = readCookie(CSRF_COOKIE)
  if (token) headers.set('X-CSRFToken', token)

  const response = await globalThis.fetch(`${origin()}${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: formData,
  })
  const payload: unknown = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, payload)
  return payload as T
}
