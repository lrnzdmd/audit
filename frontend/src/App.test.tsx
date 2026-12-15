import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import App from './App'

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
}

describe('App', () => {
  it('shows the system as up when the health check succeeds', async () => {
    mockFetch(200, { status: 'ok', database: 'ok' })
    render(<App />)
    expect(await screen.findByText('API and database are up')).toBeInTheDocument()
  })

  it('reports an unreachable database', async () => {
    mockFetch(503, { status: 'error', database: 'unreachable' })
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('database is unreachable')
  })

  it('reports an unreachable API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('API is unreachable')
  })
})
