# Audit

A platform for managing web application security audits: record findings, import scanner results,
track fixes through to verification, and generate the report for the client.

> **Status: early development (phase 0 — foundations).** The roadmap is below.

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
- **Configuration from the environment only.** No secrets in the code; the app refuses to start without them.
- **Nothing exposed that doesn't need to be.** In development only the frontend and API are published,
  and only on `127.0.0.1`; the database lives on the internal Docker network.

## Roadmap

- [ ] **Phase 0 — Foundations**: project structure, Docker Compose, CI, pre-commit
- [ ] **Phase 1 — MVP**: authentication, organizations and roles with tested isolation, projects,
      findings with filters, Markdown, comments and evidence attachments
- [ ] **Phase 2 — V1**: scanner imports (pip-audit, npm audit, Bandit, Semgrep, nuclei) with deduplication,
      background jobs, dashboard, PDF reports, activity log, production deployment with a public demo
- [ ] **Phase 3 — Extras**: real-time updates, TOTP 2FA, client portal, self-audit in `SECURITY.md`
