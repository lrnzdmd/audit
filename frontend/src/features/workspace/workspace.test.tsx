import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { User } from '@/features/auth/api'
import type { Membership, Organization } from '@/features/organizations/api'
import type { Project } from '@/features/projects/api'

const ADA: User = {
  id: 1,
  email: 'ada@example.com',
  full_name: 'Ada Lovelace',
  date_joined: '2026-12-15T00:00:00Z',
  totp_enabled: false,
  memberships: [],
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

beforeEach(() => {
  clearCookies()
})

afterEach(() => {
  clearCookies()
})

describe('Organizations & projects workspace', () => {
  it('lets a new user create an organization and manage projects end-to-end', async () => {
    const user = userEvent.setup()
    const orgs: Organization[] = []
    const projects: Project[] = []

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse(orgs),
      'POST /api/orgs/': async (request) => {
        const body = (await request.json()) as { name: string; slug?: string }
        const created: Organization = {
          id: 10,
          name: body.name,
          slug: body.slug || 'northstar-sec',
          role: 'owner',
          member_count: 1,
          project_count: 0,
          created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }
        orgs.push(created)
        return jsonResponse(created, 201)
      },
      'GET /api/orgs/10/': () => jsonResponse(orgs[0]),
      'GET /api/orgs/10/projects/': (_req, url) => {
        const statusFilter = url.searchParams.get('status')
        const filtered = statusFilter
          ? projects.filter((p) => p.status === statusFilter)
          : projects
        return jsonResponse(filtered)
      },
      'POST /api/orgs/10/projects/': async (request) => {
        const body = (await request.json()) as {
          name: string
          client_name: string
          description?: string
          target_urls?: string[]
          status?: Project['status']
        }
        const created: Project = {
          id: 101,
          organization_id: 10,
          name: body.name,
          client_name: body.client_name,
          description: body.description ?? '',
          target_urls: body.target_urls ?? [],
          start_date: null,
          end_date: null,
          status: body.status ?? 'active',
          finding_counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0, total: 0 },
          created_by_name: ADA.full_name,
          created_by_email: ADA.email,
          created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }
        projects.push(created)
        return jsonResponse(created, 201)
      },
      'PATCH /api/orgs/10/projects/101/': async (request) => {
        const body = (await request.json()) as Partial<Project>
        projects[0] = { ...projects[0]!, ...body }
        return jsonResponse(projects[0])
      },
      'DELETE /api/orgs/10/projects/101/': () => {
        projects.length = 0
        return new Response(null, { status: 204 })
      },
    })

    const history = createMemoryHistory({ initialEntries: ['/'] })
    render(<App history={history} />)

    // Onboarding empty state
    expect(
      await screen.findByRole('heading', { name: 'Create your first organization' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create organization' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Organization name'), 'Northstar Sec')
    await user.click(within(dialog).getByRole('button', { name: 'Create organization' }))

    await waitFor(() => {
      expect(history.location.pathname).toBe('/orgs/10/projects')
    })

    // Empty projects -> create first project
    expect(await screen.findByRole('heading', { name: 'No audit projects yet' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create first project' }))

    await user.type(await screen.findByLabelText('Project name'), 'Payments API')
    await user.type(screen.getByLabelText('Client name'), 'Acme Corp')
    await user.type(screen.getByLabelText('Target URLs'), 'https://api.acme.test')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByRole('heading', { name: 'Payments API' })).toBeInTheDocument()
    expect(screen.getByText('api.acme.test')).toBeInTheDocument()

    // Edit project status
    await user.click(screen.getByRole('button', { name: 'Edit Payments API' }))
    await user.selectOptions(await screen.findByLabelText('Status'), 'completed')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Completed', { selector: 'span' })).toBeInTheDocument()

    // Delete project (owner)
    await user.click(screen.getByRole('button', { name: 'Delete Payments API' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByRole('heading', { name: 'No audit projects yet' })).toBeInTheDocument()
  })

  it('enforces auditor read-only UI on settings and hides delete on projects', async () => {
    const user = userEvent.setup()
    const org: Organization = {
      id: 20,
      name: 'Client Audit Org',
      slug: 'client-audit-org',
      role: 'auditor',
      member_count: 2,
      project_count: 1,
      created_at: '2026-12-15T00:00:00Z',
      updated_at: '2026-12-15T00:00:00Z',
    }
    const project: Project = {
      id: 201,
      organization_id: 20,
      name: 'Customer Portal',
      client_name: 'Globex',
      description: '',
      target_urls: [],
      start_date: null,
      end_date: null,
      status: 'active',
      finding_counts: { critical: 1, high: 0, medium: 0, low: 0, info: 0, total: 1 },
      created_by_name: 'Owner',
      created_by_email: 'owner@example.com',
      created_at: '2026-12-15T00:00:00Z',
      updated_at: '2026-12-15T00:00:00Z',
    }
    const members: Membership[] = [
      {
        id: 1,
        user_id: 2,
        email: 'owner@example.com',
        full_name: 'Org Owner',
        role: 'owner',
        created_at: '2026-12-15T00:00:00Z',
      },
      {
        id: 2,
        user_id: 1,
        email: ADA.email,
        full_name: ADA.full_name,
        role: 'auditor',
        created_at: '2026-12-15T00:00:00Z',
      },
    ]

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([org]),
      'GET /api/orgs/20/': () => jsonResponse(org),
      'GET /api/orgs/20/projects/': () => jsonResponse([project]),
      'GET /api/orgs/20/members/': () => jsonResponse(members),
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/20/projects'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Customer Portal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Customer Portal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Customer Portal' })).not.toBeInTheDocument()

    // Navigate to Members & settings -> read-only for auditor
    await user.click(screen.getByRole('link', { name: /Members & settings/i }))
    expect(await screen.findByText('Read-only · Auditor role')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add member' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete organization' })).not.toBeInTheDocument()
  })

  it('allows an owner to manage members and surfaces server validation errors', async () => {
    const user = userEvent.setup()
    const org: Organization = {
      id: 30,
      name: 'Red Team Lab',
      slug: 'red-team-lab',
      role: 'owner',
      member_count: 1,
      project_count: 0,
      created_at: '2026-12-15T00:00:00Z',
      updated_at: '2026-12-15T00:00:00Z',
    }
    const members: Membership[] = [
      {
        id: 1,
        user_id: 1,
        email: ADA.email,
        full_name: ADA.full_name,
        role: 'owner',
        created_at: '2026-12-15T00:00:00Z',
      },
    ]

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([org]),
      'GET /api/orgs/30/': () => jsonResponse(org),
      'GET /api/orgs/30/members/': () => jsonResponse(members),
      'POST /api/orgs/30/members/': async (request) => {
        const body = (await request.json()) as { email: string; role: 'owner' | 'auditor' }
        const added: Membership = {
          id: 2,
          user_id: 2,
          email: body.email,
          full_name: 'Grace Hopper',
          role: body.role,
          created_at: '2026-12-15T00:00:00Z',
        }
        members.push(added)
        return jsonResponse(added, 201)
      },
      'PATCH /api/orgs/30/members/1/': () =>
        jsonResponse({ role: ['An organization must have at least one owner.'] }, 400),
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/30/settings'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Red Team Lab' })).toBeInTheDocument()

    // Last-owner demotion error is shown clearly
    await user.selectOptions(
      await screen.findByLabelText(`Role for ${ADA.email}`),
      'auditor',
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An organization must have at least one owner.',
    )

    // Add a new member
    await user.type(screen.getByLabelText('Member email'), 'grace@example.com')
    await user.click(screen.getByRole('button', { name: 'Add member' }))

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument()
  })

  it('shows Page not found when accessing an organization the user does not belong to (404)', async () => {
    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/999/': () => jsonResponse({ detail: 'Not found.' }, 404),
    })

    const history = createMemoryHistory({ initialEntries: ['/orgs/999/projects'] })
    render(<App history={history} />)

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
