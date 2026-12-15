import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from './api'
import { AccountSecurityCard } from './account-security-card'

const ADA: User = {
  id: 1,
  email: 'ada@example.com',
  full_name: 'Ada Lovelace',
  date_joined: '2026-12-15T00:00:00Z',
  totp_enabled: false,
  memberships: [],
}

const SETUP = {
  secret: 'JBSWY3DPEHPK3PXP',
  otpauth_uri: 'otpauth://totp/Audit:ada%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Audit',
  issuer: 'Audit',
  account: 'ada@example.com',
}

const RECOVERY_CODES = ['AAAAA-BBBBB', 'CCCCC-DDDDD', 'EEEEE-FFFFF']

type RouteHandler = (request: Request) => Response | Promise<Response>

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubApi(handlers: Record<string, RouteHandler>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init)
      const { pathname } = new URL(request.url)
      const key = `${request.method.toUpperCase()} ${pathname}`
      const handler = handlers[key]
      if (handler) return handler(request)
      if (key === 'GET /api/auth/csrf/') return new Response(null, { status: 204 })
      return jsonResponse({ detail: `Unhandled ${key}` }, 404)
    }),
  )
}

beforeEach(() => {
  document.cookie = 'csrftoken=test-csrf-token; path=/'
})

afterEach(() => {
  document.cookie = 'csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <AccountSecurityCard />
    </QueryClientProvider>,
  )
}

describe('Account security', () => {
  it('enables TOTP setup and reveals one-time recovery codes', async () => {
    const user = userEvent.setup()
    let confirmBody: unknown

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'POST /api/auth/totp/setup/': () => jsonResponse(SETUP),
      'POST /api/auth/totp/confirm/': async (request) => {
        confirmBody = await request.json()
        return jsonResponse({ recovery_codes: RECOVERY_CODES })
      },
    })

    renderCard()

    expect(await screen.findByText('2FA not enabled')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enable two-factor authentication' }))

    expect(await screen.findByText(SETUP.secret)).toBeInTheDocument()
    expect(screen.getByTitle('Two-factor setup QR code')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Authentication code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Enable 2FA' }))

    expect(await screen.findByText('Save your recovery codes')).toBeInTheDocument()
    for (const code of RECOVERY_CODES) {
      expect(screen.getByText(code)).toBeInTheDocument()
    }
    expect(confirmBody).toEqual({ code: '123456' })
  })

  it('asks for password and a code before disabling two-factor authentication', async () => {
    const user = userEvent.setup()
    let disableBody: unknown

    stubApi({
      'GET /api/auth/me/': () => jsonResponse({ ...ADA, totp_enabled: true }),
      'POST /api/auth/totp/disable/': async (request) => {
        disableBody = await request.json()
        return new Response(null, { status: 204 })
      },
    })

    renderCard()

    expect(await screen.findByText('2FA enabled')).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Disable two-factor authentication' }),
    )
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery-staple')
    await user.type(
      screen.getByLabelText('Authenticator or recovery code'),
      'AAAAA-BBBBB',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm disable' }))

    expect(disableBody).toEqual({
      password: 'correct-horse-battery-staple',
      code: 'AAAAA-BBBBB',
    })
  })
})
