# Audit

A platform for managing web application security audits: record findings, import scanner results,
track fixes through to verification, and generate the report for the client.

> **Status: Phase 2 complete, Phase 3 in progress.** Phase 1 MVP is complete (organizations, roles,
> projects, findings, server-side CVSS v3.1, comments, and verified evidence attachments). Scanner
> ingestion, the organization activity log, the security analytics dashboard, PDF project reports,
> and a production Compose stack are in place; the only Phase 2 item left is hosting the public
> demo. TOTP two-factor authentication from Phase 3 has shipped.

## Stack

| Layer | Technologies |
|-------|--------------|
| Backend | Python 3.14, Django, Django REST Framework, PostgreSQL, drf-spectacular (OpenAPI) |
| Frontend | React, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui |
| Quality | pytest, ruff, mypy (strict) · Vitest, Testing Library, oxlint |
| Infra | Docker Compose, nginx, gunicorn, Celery, GitHub Actions, pre-commit, gitleaks |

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

## Production deployment

The repository ships a production Compose stack (`docker-compose.prod.yml`): PostgreSQL, Redis,
gunicorn (running migrations and `collectstatic` on boot), a Celery worker, and an nginx image that
serves the built SPA and proxies `/api` to the backend. There are no source bind mounts and neither
the database nor Redis is published.

1. Create the production environment file and replace every placeholder:

   ```sh
   cp deploy/production.env.example .env
   ```

   At minimum set `DJANGO_SECRET_KEY`, `POSTGRES_PASSWORD`, `DJANGO_ALLOWED_HOSTS`, and
   `DJANGO_CSRF_TRUSTED_ORIGINS` (the public `https://` origin).

2. Build and start the stack:

   ```sh
   docker compose -f docker-compose.prod.yml up --build -d
   ```

3. Terminate TLS in front of nginx. The stack binds to `127.0.0.1:8080` by default; point Caddy,
   nginx, or Traefik at that address and keep `DJANGO_SECURE_SSL_REDIRECT=true`. For example, a
   Caddy site block:

   ```
   audit.example.com {
       reverse_proxy 127.0.0.1:8080
   }
   ```

   Only set `DJANGO_SECURE_SSL_REDIRECT=false` for a plain-HTTP smoke test on localhost.

4. Seed the public demo (optional):

   ```sh
   docker compose -f docker-compose.prod.yml exec backend python manage.py seed_demo --superuser
   ```

Operational notes:

- `docker compose -f docker-compose.prod.yml ps` and `logs -f` show service and health status.
- Upgrades: `git pull && docker compose -f docker-compose.prod.yml up --build -d`; migrations run
  automatically before gunicorn starts.
- Back up PostgreSQL (`pg_dump` through the `db` service) and the `media-data` volume; uploaded
  evidence is not reconstructible from the database.
- Scale workers with `GUNICORN_WORKERS` and `CELERY_CONCURRENCY` in `.env`.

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
- **Two-factor authentication without a second credential store.** TOTP secrets are encrypted at
  rest with a key derived from `SECRET_KEY`; recovery codes are kept only as salted HMACs. The
  password step returns a five-minute signed challenge instead of a session, so a stolen password
  alone never authenticates, and used TOTP counters are persisted so a captured code cannot be
  replayed.
- **Strict tenant isolation (`404`, not `403`).** Every resource is scoped through the user's organization membership; cross-tenant requests receive `404 Not Found` so IDs cannot be enumerated.
- **Authoritative server-side CVSS v3.1.** Clients submit the base vector; the server computes `cvss_score` per the FIRST v3.1 specification so scores cannot be forged.
- **Verified, non-executable uploads & XSS-safe Markdown.** Evidence uploads are magic-byte inspected (HTML/SVG/executables rejected), stored under UUID filenames outside static routes, and served exclusively via authenticated endpoints with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and a sandbox `Content-Security-Policy`. Markdown is rendered to React nodes without raw HTML passthrough and restricts links to `http`/`https`/`mailto`.
- **Configuration from the environment only.** No secrets in the code; the app refuses to start without them.
- **Self-contained PDF reports.** Reports are rendered server-side with ReportLab behind the same
  tenant-scoped endpoint as every other resource, so a report can never include another
  organization's findings. All user-supplied text is escaped before it reaches the PDF.
- **Nothing exposed that doesn't need to be.** In development only the frontend and API are published,
  and only on `127.0.0.1`; the database lives on the internal Docker network.

## Security

The security model, reporting process, self-audit results, and a self-hosting checklist live in
[`SECURITY.md`](SECURITY.md). Report vulnerabilities privately rather than in a public issue.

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
    - [x] production Compose stack with gunicorn, nginx, Celery, healthchecks and deployment docs
    - [ ] deploy the public demo
- [ ] **Phase 3 — Extras**:
  - [x] TOTP two-factor authentication with recovery codes
  - [x] self-audit and vulnerability policy in `SECURITY.md`
  - [ ] real-time updates
  - [ ] client portal
