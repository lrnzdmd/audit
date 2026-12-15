import { createMemoryHistory } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { SafeMarkdown, sanitizeHref } from '@/components/ui/safe-markdown'
import type { User } from '@/features/auth/api'
import type { Membership, Organization } from '@/features/organizations/api'
import type { Project } from '@/features/projects/api'
import type { Finding, FindingComment, FindingEvidence } from './api'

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
  name: 'Payments API',
  client_name: 'Acme',
  description: '',
  target_urls: [],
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

const FINDING: Finding = {
  id: 701,
  project_id: 101,
  title: 'SQL Injection on /api/v2/settlements',
  description:
    '## Reproduction\n\nConfirmed with `sort=` payload and [OWASP Guide](https://owasp.org).\n\n<script>alert(1)</script> [trap](javascript:alert(1))',
  severity: 'critical',
  cvss_vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
  cvss_score: 9.8,
  status: 'open',
  allowed_transitions: ['in_progress', 'fixed', 'accepted_risk', 'false_positive'],
  category: 'a03_injection',
  affected_component: 'GET /api/v2/settlements',
  recommendation: '1. Allowlist sort columns.\n2. Add regression tests.',
  fingerprint: '',
  source: 'manual',
  assignee_id: 1,
  assignee_name: ADA.full_name,
  assignee_email: ADA.email,
  created_by_name: ADA.full_name,
  created_by_email: ADA.email,
  comment_count: 0,
  evidence_count: 0,
  first_seen: '2026-12-15T00:00:00Z',
  last_seen: '2026-12-15T00:00:00Z',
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

describe('SafeMarkdown XSS neutralization', () => {
  it('blocks dangerous URL schemes and permits only http, https, and mailto', () => {
    expect(sanitizeHref('https://owasp.org/top10')).toBe('https://owasp.org/top10')
    expect(sanitizeHref('mailto:security@example.com')).toBe('mailto:security@example.com')
    expect(sanitizeHref('javascript:alert(1)')).toBeNull()
    expect(sanitizeHref('  java\n\tscript:alert(1) ')).toBeNull()
    expect(sanitizeHref('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(sanitizeHref('vbscript:msgbox(1)')).toBeNull()
    expect(sanitizeHref('/relative/csrf/logout')).toBeNull()
  })

  it('never injects raw HTML tags, event handlers, or external image beacons into the DOM', () => {
    const malicious = [
      '# Heading',
      '<script>window.__xss = 1</script>',
      '<img src=x onerror="alert(1)">',
      '<svg onload="alert(1)"></svg>',
      '<iframe src="https://evil.example"></iframe>',
      '[Safe](https://example.com) [XSS1](javascript:alert(1)) [XSS2](data:text/html,hi)',
      '![TrackingPixel](https://evil.example/pixel.png)',
    ].join('\n\n')

    const { container } = render(<SafeMarkdown content={malicious} />)

    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[onerror], [onload]')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">')

    const links = container.querySelectorAll('a')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', 'https://example.com/')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
  })
})

describe('Finding detail page: Markdown, evidence uploads, and comments', () => {
  it('manages file uploads, snippet evidence, and Markdown comments end-to-end', async () => {
    const user = userEvent.setup()
    const comments: FindingComment[] = []
    const evidence: FindingEvidence[] = []

    stubApi({
      'GET /api/auth/me/': () => jsonResponse(ADA),
      'GET /api/orgs/': () => jsonResponse([ORG]),
      'GET /api/orgs/10/': () => jsonResponse(ORG),
      'GET /api/orgs/10/members/': () => jsonResponse(MEMBERS),
      'GET /api/orgs/10/projects/101/': () => jsonResponse(PROJECT),
      'GET /api/orgs/10/projects/101/findings/701/': () => jsonResponse(FINDING),
      'GET /api/orgs/10/projects/101/findings/701/comments/': () => jsonResponse(comments),
      'GET /api/orgs/10/projects/101/findings/701/evidence/': () => jsonResponse(evidence),
      'POST /api/orgs/10/projects/101/findings/701/evidence/': async (request, _url, rawBody) => {
        if (!(rawBody instanceof FormData)) {
          const body = (await request.json()) as { title: string; snippet: string }
          const item: FindingEvidence = {
            id: 2,
            finding_id: 701,
            kind: 'snippet',
            title: body.title,
            original_filename: '',
            content_type: '',
            file_size: 0,
            snippet: body.snippet,
            download_url: null,
            uploaded_by_id: ADA.id,
            uploaded_by_name: ADA.full_name,
            uploaded_by_email: ADA.email,
            created_at: '2026-12-15T00:00:00Z',
          }
          evidence.push(item)
          return jsonResponse(item, 201)
        }

        const uploaded = rawBody.get('file') as File
        if (uploaded.name.endsWith('.svg')) {
          return jsonResponse({ file: ['HTML and SVG files are not allowed.'] }, 400)
        }
        const item: FindingEvidence = {
          id: 1,
          finding_id: 701,
          kind: 'file',
          title: uploaded.name,
          original_filename: uploaded.name,
          content_type: 'image/png',
          file_size: uploaded.size,
          snippet: '',
          download_url: '/api/orgs/10/projects/101/findings/701/evidence/1/download/',
          uploaded_by_id: ADA.id,
          uploaded_by_name: ADA.full_name,
          uploaded_by_email: ADA.email,
          created_at: '2026-12-15T00:00:00Z',
        }
        evidence.push(item)
        return jsonResponse(item, 201)
      },
      'POST /api/orgs/10/projects/101/findings/701/comments/': async (request) => {
        const body = (await request.json()) as { body: string }
        const created: FindingComment = {
          id: 11,
          finding_id: 701,
          author_id: ADA.id,
          author_name: ADA.full_name,
          author_email: ADA.email,
          body: body.body,
          created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }
        comments.push(created)
        return jsonResponse(created, 201)
      },
    })

    const history = createMemoryHistory({
      initialEntries: ['/orgs/10/projects/101/findings/701'],
    })
    const { container } = render(<App history={history} />)

    expect(
      await screen.findByRole('heading', { name: 'SQL Injection on /api/v2/settlements' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'OWASP Guide' })).toHaveAttribute(
      'href',
      'https://owasp.org/',
    )
    expect(container.querySelector('script')).toBeNull()

    // Rejected SVG upload surfaces server validation error
    const fileInput = screen.getByLabelText('Upload evidence file')
    await user.upload(fileInput, new File(['<svg/>'], 'exploit.svg', { type: 'image/svg+xml' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'HTML and SVG files are not allowed.',
    )

    // Valid PNG upload adds downloadable attachment
    await user.upload(fileInput, new File(['png-bytes'], 'proof.png', { type: 'image/png' }))
    expect(await screen.findByText('proof.png')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Download/i })).toHaveAttribute(
      'href',
      '/api/orgs/10/projects/101/findings/701/evidence/1/download/',
    )

    // Add snippet evidence
    await user.click(screen.getByRole('button', { name: 'Add text snippet' }))
    await user.type(screen.getByLabelText('Snippet title'), 'HTTP Dump')
    await user.type(screen.getByLabelText('Snippet content'), 'GET /api/v2/settlements HTTP/1.1')
    await user.click(screen.getByRole('button', { name: 'Save snippet' }))
    expect(await screen.findByText('HTTP Dump')).toBeInTheDocument()

    // Post Markdown comment with live Preview check
    await user.type(
      screen.getByLabelText('Add comment (Markdown)'),
      'Retested on **staging** — `<script>nope</script>`',
    )
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.getByText('staging')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Post comment' }))

    expect(await screen.findByText('Discussion (1)')).toBeInTheDocument()
  })
})
