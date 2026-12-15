import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { User } from './api'

const ADA: User = {
  id: 1,
  email: 'ada@example.com',
  full_name: 'Ada Lovelace',
  date_joined: '2026-12-15T00:00:00Z',
  totp_enabled: false,
  memberships: [],
}

type RouteHandler = (request: Request) => Response | Promise<Response>

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubApi(handlers: Record<string, RouteHandler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const { pathname } = new URL(request.url)
    const key = `${request.method.toUpperCase()} ${pathname}`
    const handler = handlers[key]
    if (handler) return handler(request)
    if (key === 'GET /api/health/') {
      return jsonResponse({ status: 'ok', database: 'ok' })
    }
    if (key === 'GET /api/orgs/') {
      return jsonResponse([])
    }
    if (key === 'GET /api/auth/csrf/') {
      document.cookie = 'csrftoken=test-csrf-token; path=/'
      return new Response(null, { status: 204 })
    }
    return jsonResponse({ detail: `Unhandled ${key}` }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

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

describe('Authentication flows', () => {
  it('redirects unauthenticated visitors from / to /login', async () => {
    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ detail: 'Authentication credentials were not provided.' }, 403),
    })

    const history = createMemoryHistory({ initialEntries: ['/'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(history.location.pathname).toBe('/login')
  })

  it('redirects authenticated visitors away from /login to /', async () => {
    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
    })

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    render(<App history={history} />)

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(history.location.pathname).toBe('/')
  })

  it('signs in with CSRF protection and signs out cleanly', async () => {
    const user = userEvent.setup()
    let authenticated = false
    let loginCsrfHeader: string | null = null

    stubApi({
      'GET /api/auth/me/': () =>
        authenticated ? jsonResponse(ADA) : jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/login/': async (request) => {
        loginCsrfHeader = request.headers.get('X-CSRFToken')
        authenticated = true
        return jsonResponse({ totp_required: false, user: ADA })
      },
      'POST /api/auth/logout/': () => {
        authenticated = false
        return new Response(null, { status: 204 })
      },
    })

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    render(<App history={history} />)

    await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(loginCsrfHeader).toBe('test-csrf-token')
    expect(history.location.pathname).toBe('/')

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(history.location.pathname).toBe('/login')
  })

  it('completes a two-factor challenge before opening a session', async () => {
    const user = userEvent.setup()
    let authenticated = false
    let verifyBody: unknown

    stubApi({
      'GET /api/auth/me/': () =>
        authenticated
          ? jsonResponse({ ...ADA, totp_enabled: true })
          : jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/login/': () =>
        jsonResponse({ totp_required: true, challenge: 'signed-challenge' }),
      'POST /api/auth/totp/verify/': async (request) => {
        verifyBody = await request.json()
        authenticated = true
        return jsonResponse({ totp_required: false, user: { ...ADA, totp_enabled: true } })
      },
    })

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    render(<App history={history} />)

    await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(
      await screen.findByRole('heading', { name: "Verify it's you" }),
    ).toBeInTheDocument()
    expect(history.location.pathname).toBe('/login')

    await user.type(screen.getByLabelText('Authentication code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))

    await waitFor(() => {
      expect(history.location.pathname).toBe('/')
    })
    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
    expect(verifyBody).toEqual({ challenge: 'signed-challenge', code: '123456' })
  })

  it('shows server error on invalid credentials and toggles password visibility', async () => {
    const user = userEvent.setup()

    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/login/': () =>
        jsonResponse({ non_field_errors: ['Invalid email or password.'] }, 400),
    })

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    render(<App history={history} />)

    const passwordInput = await screen.findByLabelText('Password')
    expect(passwordInput).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: 'Show password' }))
    expect(passwordInput).toHaveAttribute('type', 'text')

    await user.type(screen.getByLabelText('Email'), 'ada@example.com')
    await user.type(passwordInput, 'wrong-password-123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
  })

  it('shows a rate-limit alert when login returns 429', async () => {
    const user = userEvent.setup()

    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/login/': () => jsonResponse({}, 429),
    })

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    render(<App history={history} />)

    await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong-password-123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts')
  })

  it('validates registration client-side, maps server field errors, and creates an account', async () => {
    const user = userEvent.setup()
    let attempt = 0

    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/register/': () => {
        attempt += 1
        if (attempt === 1) {
          return jsonResponse({ email: ['An account with this email already exists.'] }, 400)
        }
        return jsonResponse(ADA, 201)
      },
    })

    const history = createMemoryHistory({ initialEntries: ['/register'] })
    render(<App history={history} />)

    await user.type(await screen.findByLabelText('Full name'), 'Ada Lovelace')
    await user.type(screen.getByLabelText('Email'), 'ada@example.com')
    await user.type(screen.getByLabelText('Password'), 'short')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Use at least 12 characters.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Password'))
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(
      await screen.findByText('An account with this email already exists.'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => {
      expect(history.location.pathname).toBe('/')
    })
    expect(await screen.findByText('ada@example.com')).toBeInTheDocument()
  })

  it('ignores unsafe external redirect targets on /login', async () => {
    const user = userEvent.setup()

    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ detail: 'Not authenticated' }, 403),
      'POST /api/auth/login/': () => jsonResponse({ totp_required: false, user: ADA }),
    })

    const history = createMemoryHistory({
      initialEntries: ['/login?redirect=https://evil.example/phish'],
    })
    render(<App history={history} />)

    await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => {
      expect(history.location.pathname).toBe('/')
    })
  })
})
