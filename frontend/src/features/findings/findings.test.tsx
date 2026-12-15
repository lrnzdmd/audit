import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { User } from '@/features/auth/api'
import type { Membership, Organization } from '@/features/organizations/api'
import type { Project } from '@/features/projects/api'
import type { Finding } from './api'
import { previewCvssScore, severityFromScore } from './cvss'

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
  name: 'Northstar Sec',
  slug: 'northstar-sec',
  role: 'owner',
  member_count: 1,
  project_count: 1,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

const PROJECT: Project = {
  id: 101,
  organization_id: 10,
  name: 'Payments API',
  client_name: 'Acme Payments',
  description: '',
  target_urls: ['https://api.acme.test'],
  start_date: null,
  end_date: null,
  status: 'active',
  finding_counts: { critical: 1, high: 0, medium: 0, low: 0, info: 0, total: 1 },
  created_by_name: ADA.full_name,
  created_by_email: ADA.email,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

const MEMBERS: Membership[] = [
  {
    id: 1,
    user_id: 1,
    email: ADA.email,
    full_name: ADA.full_name,
    role: 'owner',
    created_at: '2026-12-15T00:00:00Z',
  },
]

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
    if (key === 'GET /api/health/') {
      return jsonResponse({ status: 'ok', database: 'ok' })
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

beforeEach(() => clearCookies())
afterEach(() => clearCookies())

describe('CVSS v3.1 preview calculator', () => {
  it('matches official FIRST CVSS v3.1 base scores', () => {
    expect(previewCvssScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H')).toBe(9.8)
    expect(previewCvssScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H')).toBe(10.0)
    expect(previewCvssScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N')).toBe(6.1)
    expect(previewCvssScore('CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N')).toBe(6.5)
    expect(previewCvssScore('CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N')).toBe(1.8)
    expect(previewCvssScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N')).toBe(0.0)
    expect(severityFromScore(9.8)).toBe('critical')
    expect(severityFromScore(6.1)).toBe('medium')
    expect(previewCvssScore('invalid')).toBeNull()
  })
})

describe('Findings table and CVSS workflow', () => {
  it('records a finding with CVSS vector, syncs filters to URL, and handles optimistic rollback', async () => {
    const user = userEvent.setup()
    const findings: Finding[] = []
    let rejectNextStatus = false

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([ORG]),
      'GET /api/orgs/10/': () => jsonResponse(ORG),
      'GET /api/orgs/10/members/': () => jsonResponse(MEMBERS),
      'GET /api/orgs/10/projects/101/': () => jsonResponse(PROJECT),
      'GET /api/orgs/10/projects/101/findings/': (_req, url) => {
        const sev = url.searchParams.get('severity')
        const results = sev ? findings.filter((f) => f.severity === sev) : findings
        return jsonResponse({ next: null, previous: null, results })
      },
      'POST /api/orgs/10/projects/101/findings/': async (request) => {
        const body = (await request.json()) as {
          title: string
          severity?: Finding['severity']
          cvss_vector?: string
          affected_component?: string
          category?: Finding['category']
        }
        const created: Finding = {
          id: 501,
          project_id: 101,
          title: body.title,
          description: '',
          severity: body.severity ?? 'critical',
          cvss_vector: body.cvss_vector ?? '',
          cvss_score: 9.8,
          status: 'open',
          allowed_transitions: ['in_progress', 'fixed', 'accepted_risk', 'false_positive'],
          category: body.category ?? 'a03_injection',
          affected_component: body.affected_component ?? '',
          recommendation: '',
          fingerprint: '',
          source: 'manual',
          assignee_id: null,
          assignee_name: null,
          assignee_email: null,
          created_by_name: ADA.full_name,
          created_by_email: ADA.email,
          comment_count: 0,
          evidence_count: 0,
          first_seen: '2026-12-15T00:00:00Z',
          last_seen: '2026-12-15T00:00:00Z',
          created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }
        findings.push(created)
        return jsonResponse(created, 201)
      },
      'PATCH /api/orgs/10/projects/101/findings/501/': async (request) => {
        if (rejectNextStatus) {
          return jsonResponse({ status: ['Cannot transition directly to closed.'] }, 400)
        }
        const body = (await request.json()) as Partial<Finding>
        findings[0] = {
          ...findings[0]!,
          ...body,
          allowed_transitions: ['open', 'fixed', 'accepted_risk', 'false_positive'],
        }
        return jsonResponse(findings[0])
      },
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/10/projects/101/findings'] })
    render(<App history={history} />)

    expect(
      await screen.findByRole('heading', { name: 'No findings recorded yet' }),
    ).toBeInTheDocument()

    const reportLink = screen.getByRole('link', { name: 'Export PDF' })
    expect(reportLink).toHaveAttribute('href', '/api/orgs/10/projects/101/report/')
    expect(reportLink).toHaveAttribute('download')

    // Open create finding modal and fill with CVSS vector
    await user.click(screen.getByRole('button', { name: 'Record first finding' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Title'), 'SQL Injection on /api/orders')
    await user.type(within(dialog).getByLabelText('Affected component'), 'GET /api/orders')
    await user.type(
      within(dialog).getByLabelText('CVSS v3.1 vector'),
      'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    )
    expect(within(dialog).getByText('9.8')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Create finding' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    const table = await screen.findByRole('table')
    expect(within(table).getByText('SQL Injection on /api/orders')).toBeInTheDocument()
    expect(within(table).getByText('9.8')).toBeInTheDocument()

    // Status transition fails -> optimistic update rolls back and shows alert
    rejectNextStatus = true
    const statusSelect = screen.getByLabelText('Status for SQL Injection on /api/orders')
    await user.selectOptions(statusSelect, 'in_progress')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot transition directly to closed.',
    )
    expect(statusSelect).toHaveValue('open')

    // URL-synced severity filter
    await user.click(screen.getByRole('button', { name: /Low/i }))
    await waitFor(() => {
      expect(history.location.search).toContain('severity=low')
    })
    expect(
      await screen.findByRole('heading', { name: 'No findings match these filters' }),
    ).toBeInTheDocument()
  })

  it('renders Page not found when project returns 404 (tenant isolation)', async () => {
    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([ORG]),
      'GET /api/orgs/10/': () => jsonResponse(ORG),
      'GET /api/orgs/10/projects/999/': () => jsonResponse({ detail: 'Not found.' }, 404),
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/10/projects/999/findings'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
