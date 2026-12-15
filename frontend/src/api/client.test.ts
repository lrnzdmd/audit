import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, readCookie } from './client'

function clearCookies() {
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=')[0]?.trim()
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
    }
  }
}

beforeEach(() => {
  clearCookies()
})

afterEach(() => {
  clearCookies()
})

describe('readCookie', () => {
  it('returns the decoded value of a named cookie', () => {
    document.cookie = 'csrftoken=abc%2B123; path=/'
    document.cookie = 'other=value; path=/'

    expect(readCookie('csrftoken')).toBe('abc+123')
    expect(readCookie('missing')).toBeUndefined()
  })
})

describe('csrfMiddleware', () => {
  it('does not fetch CSRF token for safe GET requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', database: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await api.GET('/api/health/')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const request = fetchMock.mock.calls[0]?.[0] as Request
    expect(request.headers.get('X-CSRFToken')).toBeNull()
  })

  it('fetches the CSRF cookie once and attaches X-CSRFToken on unsafe requests', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/api/auth/csrf/')) {
        document.cookie = 'csrftoken=fresh-token; path=/'
        return new Response(null, { status: 204 })
      }
      return new Response(null, { status: 204 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await api.POST('/api/auth/logout/')

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const postRequest = fetchMock.mock.calls[1]?.[0] as Request
    expect(postRequest.headers.get('X-CSRFToken')).toBe('fresh-token')
  })

  it('reuses an existing CSRF cookie without calling /api/auth/csrf/', async () => {
    document.cookie = 'csrftoken=existing-token; path=/'
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await api.POST('/api/auth/logout/')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const postRequest = fetchMock.mock.calls[0]?.[0] as Request
    expect(postRequest.headers.get('X-CSRFToken')).toBe('existing-token')
  })
})

describe('ApiError', () => {
  it('extracts per-field errors and ignores form-level keys', () => {
    const error = new ApiError(400, {
      email: ['An account with this email already exists.'],
      password: ['Too short.', 'Too common.'],
      non_field_errors: ['Invalid email or password.'],
      detail: 'Ignored here',
    })

    expect(error.fieldErrors).toEqual({
      email: 'An account with this email already exists.',
      password: 'Too short.',
    })
  })

  it('derives formError from detail, non_field_errors, 429, and 5xx statuses', () => {
    expect(new ApiError(400, { non_field_errors: ['Invalid email or password.'] }).formError).toBe(
      'Invalid email or password.',
    )
    expect(new ApiError(403, { detail: 'CSRF Failed.' }).formError).toBe('CSRF Failed.')
    expect(new ApiError(429, {}).formError).toContain('Too many attempts')
    expect(new ApiError(500, {}).formError).toContain('Something went wrong')
    expect(new ApiError(400, { email: ['Bad email'] }).formError).toBeUndefined()
  })
})
