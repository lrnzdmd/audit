import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { User } from '@/features/auth/api'
import type { Organization } from '@/features/organizations/api'
import type { Project } from '@/features/projects/api'
import type { ScanImport } from './api'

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
  member_count: 1,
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
  finding_counts: { critical: 0, high: 2, medium: 1, low: 0, info: 0, total: 3 },
  created_by_name: ADA.full_name,
  created_by_email: ADA.email,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

type RouteHandler = (
  request: Request,
  url: URL,
  rawBody?: BodyInit | null,
) => Response | Promise<Response>

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubApi(handlers: Record<string, RouteHandler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const isFormData = init?.body instanceof FormData
    const request =
      input instanceof Request
        ? input
        : new Request(input, isFormData ? { ...init, body: undefined } : init)
    const url = new URL(request.url)
    const key = `${request.method.toUpperCase()} ${url.pathname}`
    const handler = handlers[key]
    if (handler) return handler(request, url, init?.body)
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

describe('Scanner imports UI and live polling', () => {
  it('uploads an npm audit report, polls progress until completion, and shows dedup counts', async () => {
    const user = userEvent.setup()
    const jobs: ScanImport[] = []
    let pollCount = 0

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([ORG]),
      'GET /api/orgs/10/': () => jsonResponse(ORG),
      'GET /api/orgs/10/projects/101/': () => jsonResponse(PROJECT),
      'GET /api/orgs/10/projects/101/imports/': () => {
        if (jobs[0] && jobs[0].status !== 'done') {
          pollCount += 1
          if (pollCount >= 2) {
            jobs[0] = {
              ...jobs[0],
              status: 'done',
              progress: 100,
              created_count: 2,
              updated_count: 1,
              unchanged_count: 4,
              missing_count: 1,
              missing_finding_ids: [88],
              finished_at: '2026-12-15T00:00:05Z',
            }
          }
        }
        return jsonResponse(jobs)
      },
      'POST /api/orgs/10/projects/101/imports/': (_req, _url, rawBody) => {
        const formData = rawBody as FormData
        const tool = formData.get('tool') as ScanImport['tool']
        const file = formData.get('file') as File
        const job: ScanImport = {
          id: 42,
          project_id: 101,
          tool,
          original_filename: file.name,
          file_size: file.size,
          status: 'running',
          progress: 35,
          created_count: 0,
          updated_count: 0,
          unchanged_count: 0,
          missing_count: 0,
          missing_finding_ids: [],
          error_message: '',
          uploaded_by_name: ADA.full_name,
          uploaded_by_email: ADA.email,
          created_at: '2026-12-15T00:00:00Z',
          started_at: '2026-12-15T00:00:01Z',
          finished_at: null,
        }
        jobs.push(job)
        return jsonResponse(job, 202)
      },
    })

    const history = createMemoryHistory({
      initialEntries: ['/orgs/10/projects/101/imports'],
    })
    render(<App history={history} />)

    expect(await screen.findByText('No scanner reports imported yet')).toBeInTheDocument()

    // Select npm audit radio option and upload file
    await user.click(screen.getByRole('radio', { name: /npm audit/i }))
    await user.upload(
      screen.getByLabelText('Upload scanner JSON or JSONL report'),
      new File(['{"vulnerabilities":{}}'], 'npm-audit.json', { type: 'application/json' }),
    )

    // Initially shows Running + progress bar, then polls within ~1s to Completed
    expect(await screen.findByText('npm-audit.json')).toBeInTheDocument()
    expect(await screen.findByText('+2 new', {}, { timeout: 3500 })).toBeInTheDocument()
    expect(screen.getByText('~1 updated')).toBeInTheDocument()
    expect(screen.getByText('=4 unchanged')).toBeInTheDocument()
    expect(screen.getByText('?1 disappeared')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View npm audit findings/i })).toBeInTheDocument()
  })
})
