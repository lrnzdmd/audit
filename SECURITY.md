# Security policy

Audit stores client engagement data, vulnerability findings, and uploaded evidence. This document
describes how to report a problem, the security model the code is built against, and the results of
the project's self-audit.

## Reporting a vulnerability

Please do not open a public issue for security problems.

- Use GitHub's **private vulnerability reporting** ("Security" → "Report a vulnerability") on the
  repository. Include the affected endpoint or screen, reproduction steps, and impact.
- If private reporting is unavailable, contact the maintainers through the address published on the
  project page and ask for an encrypted channel.
- Expect an acknowledgement within five working days. Please give us a reasonable window to ship a
  fix before public disclosure.

Include as much of the following as possible: version or commit, request/response or browser
console output, whether the issue crosses organization boundaries, and whether it needs an
authenticated account or a specific role.

## Supported versions

The project is pre-1.0. Security fixes land on `main` and are released as new tags; only the latest
release and `main` are supported.

## Security model

### Authentication and sessions

- Session-cookie authentication. The session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure`
  outside development; the SPA and API share an origin.
- Every unsafe request requires Django's CSRF token, including anonymous login and registration.
  DRF's `SessionAuthentication` only enforces CSRF for authenticated users, so those views enforce
  it explicitly.
- Passwords are hashed with Django's default hasher and validated with a 12-character minimum,
  similarity, common-password, and numeric-only checks.
- Login, registration, and TOTP endpoints are rate-limited per client IP through DRF's scoped
  throttle. `NUM_PROXIES` must match the number of trusted reverse proxies so the client IP cannot
  be spoofed with `X-Forwarded-For`.

### Two-factor authentication

- TOTP with 30-second steps and one step of clock skew. The shared secret is encrypted at rest with
  a Fernet key derived from `SECRET_KEY`; recovery codes are stored only as salted HMACs and are
  consumed on use.
- When 2FA is enabled the password step returns a five-minute signed challenge instead of a session,
  so a stolen password alone cannot open a session. Used counters are persisted, so a captured code
  cannot be replayed.
- Disabling 2FA requires the account password plus a valid authenticator or unused recovery code.

### Authorization and tenant isolation

- Deny by default: every API endpoint requires authentication unless it opts out explicitly.
- Every object is reached through the caller's organization membership. Cross-tenant requests
  return `404` rather than `403`, so object IDs cannot be enumerated.
- Organization roles (`owner`, `auditor`) gate writes; the client enforces the same rules for
  display only, and the server is authoritative.

### Data handling

- Uploaded evidence is limited by size, inspected by magic bytes (HTML, SVG, and executables are
  rejected), stored under UUID filenames outside any static route, and served only through
  authenticated endpoints as `Content-Disposition: attachment` with `nosniff` and a sandboxed
  `Content-Security-Policy`.
- Scanner imports are size-, depth-, and finding-count-limited; parsers never execute uploaded
  content.
- CVSS v3.1 scores are computed from the submitted vector on the server, so stored scores cannot be
  forged.
- Markdown is rendered to React nodes without raw HTML passthrough; links are restricted to
  `http`, `https`, and `mailto`. PDF reports escape every user-supplied string.
- Activity entries are written through a single service and are immutable to API clients.

### Configuration and deployment

- No secrets in code: the app refuses to start without `DJANGO_SECRET_KEY`, and production settings
  come from the environment (`deploy/production.env.example`).
- Outside development: HTTPS redirect, HSTS (preload opt-in), secure cookies, `nosniff`,
  `same-origin` referrer policy, and `X-Frame-Options: DENY`.
- The production Compose stack runs the app as a non-root user, publishes only nginx on
  `127.0.0.1`, keeps PostgreSQL and Redis internal, and has no source bind mounts.
- CI runs linting, type checks, the full test suite, `manage.py check --deploy`, and a secret scan
  (gitleaks) via pre-commit.

## Self-audit

The table records the current state honestly: `done`, `partial`, or `gap`.

| Area | Control | Status | Reference |
|------|---------|--------|-----------|
| Auth | Session fixation prevented by session-key rotation on login | done | `apps/accounts/tests/test_auth.py` |
| Auth | CSRF enforced on anonymous login/registration | done | `CsrfEnforcedView` |
| Auth | Password policy and throttled login/registration | done | `config/settings.py` |
| Auth | TOTP 2FA with encrypted secrets, hashed recovery codes, replay protection | done | `apps/accounts/totp.py` |
| Auth | Email verification | gap | — |
| Auth | Self-service password reset | gap | — |
| Authz | Deny-by-default permissions, tenant-scoped querysets, `404` on cross-tenant | done | `apps/organizations/tests` |
| Authz | Role checks for every mutating endpoint | done | `apps/*/tests` |
| Input | Evidence magic-byte validation and size limits | done | `apps/findings/upload_validation.py` |
| Input | Scanner import size/depth/count limits | done | `apps/imports/parsers` |
| Output | No raw HTML in Markdown, link scheme allowlist | done | `frontend/src/components/ui/safe-markdown.tsx` |
| Output | Server-rendered PDFs escape user text | done | `apps/reports/services.py` |
| Session | Secure/HttpOnly/SameSite cookies, HSTS, referrer policy, frame denial | done | `config/settings.py` |
| Transport | TLS terminated by the reverse proxy; HTTP redirect outside dev | partial | `docker-compose.prod.yml` |
| Abuse | Scoped throttling for login, registration, TOTP | done | `config/settings.py` |
| Abuse | General API rate limiting | gap | — |
| Secrets | Environment-only configuration, gitleaks in hooks/CI | done | `.pre-commit-config.yaml` |
| Secrets | Key rotation tooling for the TOTP encryption key | gap | — |
| Audit | Signal-driven, immutable activity log | done | `apps/activity` |
| Audit | Activity entries for 2FA enable/disable | gap | — |
| Audit | Immutable append-only storage for activity entries | partial | database grants not enforced |
| Dependency | Pinned dependencies; updates reviewed manually | done | `requirements*.txt`, `package.json` |
| Dependency | Automated dependency scanning in CI | partial | `npm audit` only; no Python scanner |
| Ops | Non-root containers, internal database/Redis, no bind mounts | done | `docker-compose.prod.yml` |
| Ops | Database and media backups documented | done | `README.md` |
| Ops | Centralized log retention and alerting | gap | — |

### Known limitations

- There is no email delivery yet, so account verification and password reset are absent; an
  administrator must reset passwords through Django admin.
- Rotating `SECRET_KEY` invalidates TOTP secrets encrypted with the old key. Rotate them with a
  planned migration or ask users to re-enroll.
- Throttling uses the Django cache. With the default local-memory cache each gunicorn worker keeps
  its own counters; configure a shared cache backend for strict global limits.
- The activity log is append-only at the API level, not at the database level.

## Self-hosting checklist

1. Generate a fresh `DJANGO_SECRET_KEY` and a strong `POSTGRES_PASSWORD`; never reuse development
   values.
2. Set `DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS` to the public HTTPS origin only.
3. Keep `DJANGO_DEBUG=false` and `DJANGO_SECURE_SSL_REDIRECT=true`; terminate TLS in front of nginx
   and set `NUM_PROXIES` to the number of proxies that append to `X-Forwarded-For`.
4. Back up PostgreSQL and the `media-data` volume, and test restoring both.
5. Run `python manage.py check --deploy` after changing settings, and keep dependencies patched.
