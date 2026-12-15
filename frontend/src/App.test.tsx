import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import App from './App'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockHealth(handler: () => Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init)
      const { pathname } = new URL(request.url)
      if (pathname === '/api/auth/me/') {
        return jsonResponse({ detail: 'Not authenticated' }, 403)
      }
      if (pathname === '/api/health/') {
        return handler()
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    }),
  )
}

describe('App', () => {
  it('shows all systems operational when the health check succeeds', async () => {
    mockHealth(async () => jsonResponse({ status: 'ok', database: 'ok' }, 200))
    render(<App history={createMemoryHistory({ initialEntries: ['/login'] })} />)

    expect(await screen.findAllByText('All systems operational')).not.toHaveLength(0)
  })

  it('reports a degraded status when the database is unreachable', async () => {
    mockHealth(async () => jsonResponse({ status: 'error', database: 'unreachable' }, 503))
    render(<App history={createMemoryHistory({ initialEntries: ['/login'] })} />)

    expect(await screen.findAllByText('Database unreachable')).not.toHaveLength(0)
  })

  it('reports an offline status when the API is unreachable', async () => {
    mockHealth(async () => {
      throw new TypeError('Failed to fetch')
    })
    render(<App history={createMemoryHistory({ initialEntries: ['/login'] })} />)

    expect(await screen.findAllByText('API unreachable')).not.toHaveLength(0)
  })

  it('renders a 404 view for unknown routes', async () => {
    mockHealth(async () => jsonResponse({ status: 'ok', database: 'ok' }, 200))
    render(<App history={createMemoryHistory({ initialEntries: ['/does-not-exist'] })} />)

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
