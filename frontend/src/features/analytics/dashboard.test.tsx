import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { ActivityPage } from '@/features/activity/api'
import type { AnalyticsOverview } from '@/features/analytics/api'
import type { User } from '@/features/auth/api'
import type { Organization } from '@/features/organizations/api'
import type { Project } from '@/features/projects/api'

const ADA: User = {
  id: 1,
  email: 'ada@example.com',
  full_name: 'Ada Lovelace',
  date_joined: '2026-12-15T00:00:00Z',
  totp_enabled: false,
  memberships: [],
}

const ORG: Organization = {
  id: 10,
  name: 'Northstar Security',
  slug: 'northstar-security',
  role: 'owner',
  member_count: 2,
  project_count: 1,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

const PROJECT: Project = {
  id: 101,
  organization_id: 10,
  name: 'Acme Payments API',
  client_name: 'Acme',
  description: '',
  target_urls: [],
  start_date: null,
  end_date: null,
  status: 'active',
  finding_counts: { critical: 1, high: 2, medium: 0, low: 0, info: 0, total: 3 },
  created_by_name: ADA.full_name,
  created_by_email: ADA.email,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

const ANALYTICS: AnalyticsOverview = {
  project_count: 1,
  active_project_count: 1,
  finding_count: 3,
  open_finding_count: 2,
  resolved_finding_count: 1,
  critical_finding_count: 1,
  high_finding_count: 2,
  average_cvss: 8.2,
  severity_counts: [
    { key: 'critical', title: 'Critical', count: 1 },
    { key: 'high', title: 'High', count: 2 },
    { key: 'medium', title: 'Medium', count: 0 },
    { key: 'low', title: 'Low', count: 0 },
    { key: 'info', title: 'Info', count: 0 },
  ],
  status_counts: [
    { key: 'open', title: 'Open', count: 1 },
    { key: 'in_progress', title: 'In progress', count: 1 },
    { key: 'fixed', title: 'Fixed', count: 1 },
    { key: 'verified', title: 'Verified', count: 0 },
    { key: 'closed', title: 'Closed', count: 0 },
    { key: 'accepted_risk', title: 'Accepted risk', count: 0 },
    { key: 'false_positive', title: 'False positive', count: 0 },
  ],
  category_counts: [
    { key: 'a03_injection', title: 'A03: Injection', count: 2 },
    { key: 'a01_broken_access_control', title: 'A01: Broken Access Control', count: 1 },
  ],
  source_counts: [
    { key: 'manual', title: 'Manual', count: 1 },
    { key: 'semgrep', title: 'Semgrep', count: 2 },
  ],
  projects: [
    {
      id: 101,
      name: 'Acme Payments API',
      client_name: 'Acme',
      status: 'active',
      total_findings: 3,
      open_findings: 2,
      critical_findings: 1,
      high_findings: 2,
    },
  ],
}

const ACTIVITY: ActivityPage = {
  next: null,
  previous: null,
  results: [
    {
      id: 9,
      organization_id: 10,
      project_id: 101,
      project_name: 'Acme Payments API',
      actor_id: 1,
      actor_name: 'Ada Lovelace',
      actor_email: 'ada@example.com',
      verb: 'finding.created',
      target_type: 'finding',
      target_id: 77,
      target_label: 'SQL Injection in settlements',
      changes: { severity: { from: null, to: 'critical' } },
      created_at: '2026-12-15T10:30:00Z',
    },
    {
      id: 8,
      organization_id: 10,
      project_id: 101,
      project_name: 'Acme Payments API',
      actor_id: 1,
      actor_name: 'Ada Lovelace',
      actor_email: 'ada@example.com',
      verb: 'finding.status_changed',
      target_type: 'finding',
      target_id: 77,
      target_label: 'SQL Injection in settlements',
      changes: { status: { from: 'open', to: 'in_progress' } },
      created_at: '2026-12-15T10:31:00Z',
    },
  ],
}

type RouteHandler = (request: Request, url: URL) => Response | Promise<Response>

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubApi(handlers: Record<string, RouteHandler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const url = new URL(request.url)
    const key = `${request.method.toUpperCase()} ${url.pathname}`
    const handler = handlers[key]
    if (handler) return handler(request, url)
    if (key === 'GET /api/health/') return jsonResponse({ status: 'ok', database: 'ok' })
    if (key === 'GET /api/auth/csrf/') {
      document.cookie = 'csrftoken=test-csrf-token; path=/'
      return new Response(null, { status: 204 })
    }
    return jsonResponse({ detail: `Unhandled ${key}` }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=')[0]?.trim()
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  }
})

afterEach(() => {
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=')[0]?.trim()
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  }
})

describe('Organization analytics and activity', () => {
  it('renders the dashboard and navigates to the filterable activity log', async () => {
    const user = userEvent.setup()
    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([ORG]),
      'GET /api/orgs/10/': () => jsonResponse(ORG),
      'GET /api/orgs/10/analytics/': () => jsonResponse(ANALYTICS),
      'GET /api/orgs/10/activity/': () => jsonResponse(ACTIVITY),
      'GET /api/orgs/10/projects/': () => jsonResponse([PROJECT]),
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/10/overview'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Northstar Security' })).toBeInTheDocument()
    expect(screen.getByText('Average CVSS')).toBeInTheDocument()
    expect(screen.getByText('8.2')).toBeInTheDocument()
    expect(screen.getAllByText('Acme Payments API').length).toBeGreaterThan(0)
    expect((await screen.findAllByText('SQL Injection in settlements')).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('link', { name: 'Activity' }))

    await waitFor(() => {
      expect(history.location.pathname).toBe('/orgs/10/activity')
    })
    expect(await screen.findByText(/Append-only audit trail/)).toBeInTheDocument()
    expect(await screen.findByText(/finding status changed/i)).toBeInTheDocument()

    const filter = screen.getByRole('combobox', { name: 'Filter activity by event type' })
    await user.selectOptions(filter, 'finding.created')
    expect(filter).toHaveValue('finding.created')
  })
})
