# Audit

A platform for managing web application security audits: record findings, import scanner results,
track fixes through to verification, and generate the report for the client.

> **Status: Phase 2 in progress.** Phase 1 MVP is complete (organizations, roles, projects,
> findings, server-side CVSS v3.1, comments, and verified evidence attachments). Scanner ingestion,
> the organization activity log, the security analytics dashboard, and PDF project reports are now
> in place; production deployment remains.

## Stack

| Layer | Technologies |
|-------|--------------|
| Backend | Python 3.14, Django, Django REST Framework, PostgreSQL, drf-spectacular (OpenAPI) |
| Frontend | React, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui |
| Quality | pytest, ruff, mypy (strict) · Vitest, Testing Library, oxlint |
| Infra | Docker Compose, GitHub Actions, pre-commit, gitleaks |

## Getting started

Requirements: Docker with Docker Compose.

```sh
cp .env.example .env        # then replace the placeholder values
docker compose up --build
```

- App: <http://localhost:5173>
- API: <http://localhost:8000/api/> — health check at `/api/health/`
- API docs (debug only): <http://localhost:8000/api/docs/>

To populate repeatable demo organizations, projects, findings, comments, and evidence:

```sh
docker compose exec backend python manage.py seed_demo --superuser
```

### Running checks locally

```sh
# Backend (needs PostgreSQL running, e.g. `docker compose up db`)
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
ruff check . && ruff format --check . && mypy . && pytest

# Frontend
cd frontend
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

Git hooks (lint, formatting, secret scanning) are managed with pre-commit:

```sh
pre-commit install
```

## Design decisions

- **Session cookies, not tokens in `localStorage`.** The SPA and the API are served from the same origin;
  the session cookie is `HttpOnly`, so an XSS cannot read it. Unsafe requests carry Django's CSRF token.
- **Deny by default.** Every API endpoint requires authentication unless it explicitly opts out.
- **Strict tenant isolation (`404`, not `403`).** Every resource is scoped through the user's organization membership; cross-tenant requests receive `404 Not Found` so IDs cannot be enumerated.
- **Authoritative server-side CVSS v3.1.** Clients submit the base vector; the server computes `cvss_score` per the FIRST v3.1 specification so scores cannot be forged.
- **Verified, non-executable uploads & XSS-safe Markdown.** Evidence uploads are magic-byte inspected (HTML/SVG/executables rejected), stored under UUID filenames outside static routes, and served exclusively via authenticated endpoints with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and a sandbox `Content-Security-Policy`. Markdown is rendered to React nodes without raw HTML passthrough and restricts links to `http`/`https`/`mailto`.
- **Configuration from the environment only.** No secrets in the code; the app refuses to start without them.
- **Self-contained PDF reports.** Reports are rendered server-side with ReportLab behind the same
  tenant-scoped endpoint as every other resource, so a report can never include another
  organization's findings. All user-supplied text is escaped before it reaches the PDF.
- **Nothing exposed that doesn't need to be.** In development only the frontend and API are published,
  and only on `127.0.0.1`; the database lives on the internal Docker network.

## Roadmap

- [x] **Phase 0 — Foundations**: project structure, Docker Compose, CI, pre-commit
- [x] **Phase 1 — MVP**: authentication, organizations and roles with tested isolation, projects,
      findings with filters, Markdown, comments and evidence attachments
- [ ] **Phase 2 — V1**:
  - [x] scanner imports (pip-audit, npm audit, Bandit, Semgrep, nuclei) with deduplication and
        background jobs
  - [x] activity log with signal-driven audit trail
  - [x] organization analytics dashboard
  - [x] PDF reports
  - [ ] production deployment with a public demo
- [ ] **Phase 3 — Extras**: real-time updates, TOTP 2FA, client portal, self-audit in `SECURITY.md`
