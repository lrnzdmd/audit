"""Idempotent demo data seeder (`python manage.py seed_demo`)."""

import os
import secrets
from typing import Any

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction

from apps.accounts.models import User
from apps.findings.models import Comment, Evidence, Finding
from apps.organizations.models import Membership, Organization
from apps.projects.models import Project

# Minimal valid 1x1 transparent PNG (67 bytes) for demo attachment evidence.
_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


class Command(BaseCommand):
    help = "Create or refresh repeatable demo organizations, projects, findings, and evidence."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--password",
            default="",
            help="Password for demo users (defaults to DEMO_PASSWORD env var or a random token).",
        )
        parser.add_argument(
            "--superuser",
            action="store_true",
            help="Grant Django staff/superuser access to the primary demo owner account.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        supplied_secret: str = options["password"] or os.environ.get("DEMO_PASSWORD", "")
        secret = supplied_secret or f"Demo-{secrets.token_urlsafe(14)}!9"
        make_superuser = bool(options["superuser"])

        candidate = User(email="ada@demo.audit.local", full_name="Ada Lovelace")
        try:
            validate_password(secret, user=candidate)
        except ValidationError as error:
            raise CommandError("; ".join(error.messages)) from error

        with transaction.atomic():
            ada = self._upsert_user(
                email="ada@demo.audit.local",
                full_name="Ada Lovelace",
                secret=secret,
                is_superuser=make_superuser,
            )
            grace = self._upsert_user(
                email="grace@demo.audit.local",
                full_name="Grace Hopper",
                secret=secret,
                is_superuser=False,
            )

            northstar, _ = Organization.objects.update_or_create(
                slug="northstar-security",
                defaults={"name": "Northstar Security"},
            )
            Membership.objects.update_or_create(
                organization=northstar,
                user=ada,
                defaults={"role": Membership.Role.OWNER},
            )
            Membership.objects.update_or_create(
                organization=northstar,
                user=grace,
                defaults={"role": Membership.Role.AUDITOR},
            )

            cobalt, _ = Organization.objects.update_or_create(
                slug="cobalt-advisory",
                defaults={"name": "Cobalt Advisory"},
            )
            Membership.objects.update_or_create(
                organization=cobalt,
                user=ada,
                defaults={"role": Membership.Role.OWNER},
            )

            payments, _ = Project.objects.update_or_create(
                organization=northstar,
                name="Acme Payments API - Q4 Pentest",
                defaults={
                    "client_name": "Acme Payments Inc.",
                    "description": (
                        "Grey-box assessment of the merchant settlement REST API, webhook "
                        "ingestion pipeline, and hosted checkout flow."
                    ),
                    "target_urls": [
                        "https://api.acmepay.example",
                        "https://checkout.acmepay.example",
                    ],
                    "start_date": "2026-11-01",
                    "end_date": "2026-11-28",
                    "status": Project.Status.ACTIVE,
                    "created_by": ada,
                },
            )

            Project.objects.update_or_create(
                organization=northstar,
                name="Customer Portal & OIDC SSO Review",
                defaults={
                    "client_name": "Globex Retail",
                    "description": (
                        "OIDC authorization-code flow, session binding, and RBAC review."
                    ),
                    "target_urls": ["https://portal.globex.example"],
                    "start_date": "2026-12-10",
                    "end_date": "2026-12-22",
                    "status": Project.Status.PLANNED,
                    "created_by": grace,
                },
            )

            Project.objects.update_or_create(
                organization=cobalt,
                name="Internal Treasury Dashboard Audit",
                defaults={
                    "client_name": "Cobalt Holdings",
                    "description": "Isolated tenant engagement visible only to Cobalt members.",
                    "target_urls": ["https://treasury.cobalt.example"],
                    "status": Project.Status.ACTIVE,
                    "created_by": ada,
                },
            )

            self._seed_findings(project=payments, ada=ada, grace=grace)

        self.stdout.write(self.style.SUCCESS("Demo workspace seeded successfully."))
        self.stdout.write(
            f"  Owner   : ada@demo.audit.local{' (superuser)' if make_superuser else ''}"
        )
        self.stdout.write("  Auditor : grace@demo.audit.local")
        self.stdout.write(f"  Password: {secret}")

    def _upsert_user(
        self,
        *,
        email: str,
        full_name: str,
        secret: str,
        is_superuser: bool,
    ) -> User:
        user, _ = User.objects.get_or_create(
            email=email,
            defaults={
                "full_name": full_name,
                "is_staff": is_superuser,
                "is_superuser": is_superuser,
            },
        )
        user.full_name = full_name
        if is_superuser:
            user.is_staff = True
            user.is_superuser = True
        user.set_password(secret)
        user.save()
        return user

    def _seed_findings(self, *, project: Project, ada: User, grace: User) -> None:
        sqli, _ = Finding.objects.update_or_create(
            project=project,
            title="SQL Injection in /api/v2/settlements sort parameter",
            defaults={
                "severity": Finding.Severity.CRITICAL,
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
                "status": Finding.Status.OPEN,
                "category": Finding.Category.A03_INJECTION,
                "affected_component": "GET /api/v2/settlements?sort=",
                "assignee": grace,
                "created_by": ada,
                "description": (
                    "## Summary\n\n"
                    "The `sort` query parameter in `GET /api/v2/settlements` is concatenated "
                    "directly into an `ORDER BY` clause without allowlist validation.\n\n"
                    "### Impact\n"
                    "- Full read access to settlement rows, API keys, and payout bank tokens.\n"
                    "- Time-based and boolean-based extraction confirmed on staging.\n\n"
                    "```http\n"
                    "GET /api/v2/settlements?sort="
                    "(CASE+WHEN+(1=1)+THEN+created_at+ELSE+amount+END) HTTP/1.1\n"
                    "Host: api.acmepay.example\n"
                    "```"
                ),
                "recommendation": (
                    "1. Map `sort` values against an explicit server-side allowlist "
                    "(`{'created_at', '-created_at', 'amount', '-amount'}`).\n"
                    "2. Reject unknown sort keys with `400 Bad Request`.\n"
                    "3. Add a regression test with SQL meta-characters."
                ),
            },
        )

        idor, _ = Finding.objects.update_or_create(
            project=project,
            title="Broken Object-Level Authorization (IDOR) on merchant payout CSV export",
            defaults={
                "severity": Finding.Severity.HIGH,
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N",
                "status": Finding.Status.IN_PROGRESS,
                "category": Finding.Category.A01_BROKEN_ACCESS_CONTROL,
                "affected_component": "GET /api/v2/payouts/{payout_id}/export",
                "assignee": grace,
                "created_by": grace,
                "description": (
                    "Authenticated merchants can download payout exports belonging to other "
                    "tenants by incrementing the numeric `payout_id` path segment.\n\n"
                    "The view checks `IsAuthenticated` but queries "
                    "`Payout.objects.get(pk=payout_id)` without scoping to "
                    "`request.user.merchant_id`."
                ),
                "recommendation": (
                    "Scope all payout lookups through "
                    "`Payout.objects.filter(merchant=request.merchant)` "
                    "and return `404 Not Found` on cross-tenant IDs."
                ),
            },
        )

        Finding.objects.update_or_create(
            project=project,
            title="Reflected XSS in legacy checkout error banner",
            defaults={
                "severity": Finding.Severity.MEDIUM,
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N",
                "status": Finding.Status.FIXED,
                "category": Finding.Category.A03_INJECTION,
                "affected_component": "GET /checkout/error?reason=",
                "assignee": ada,
                "created_by": ada,
                "description": (
                    "The `reason` query parameter is rendered via template `|safe` inside the "
                    "checkout fallback page, allowing script execution in the buyer's origin."
                ),
                "recommendation": (
                    "Remove `|safe`, map error codes to server-defined messages, and deploy a "
                    "strict `Content-Security-Policy` without `'unsafe-inline'`."
                ),
            },
        )

        Finding.objects.update_or_create(
            project=project,
            title="Missing rate limiting on password-reset OTP verification",
            defaults={
                "severity": Finding.Severity.MEDIUM,
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N",
                "status": Finding.Status.OPEN,
                "category": Finding.Category.A07_AUTH_FAILURES,
                "affected_component": "POST /api/v2/auth/verify-otp",
                "created_by": grace,
                "description": (
                    "6-digit recovery codes can be brute-forced without per-account lockout."
                ),
                "recommendation": (
                    "Invalidate the OTP after 5 failed attempts and enforce per-IP throttling."
                ),
            },
        )

        Finding.objects.update_or_create(
            project=project,
            title="Verbose Envoy upstream version header on 502 responses",
            defaults={
                "severity": Finding.Severity.INFO,
                "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N",
                "status": Finding.Status.VERIFIED,
                "category": Finding.Category.A05_SECURITY_MISCONFIGURATION,
                "affected_component": "Edge reverse proxy",
                "created_by": ada,
                "description": (
                    "Gateway error responses expose exact upstream Envoy build metadata."
                ),
                "recommendation": (
                    "Set `server_header_transformation: PASS_THROUGH` and strip `server` headers."
                ),
            },
        )

        # Idempotent comments & evidence on top findings
        Comment.objects.get_or_create(
            finding=sqli,
            author=grace,
            body=(
                "Confirmed on `staging-api.acmepay.example` with boolean differential responses "
                "(`200 OK` sorted ascending vs descending). No production data extracted."
            ),
        )
        Comment.objects.get_or_create(
            finding=sqli,
            author=ada,
            body=(
                "Shared hotfix guidance with the client engineering lead. Once their PR lands on "
                "staging we can move this to **Fixed** and re-test."
            ),
        )
        Comment.objects.get_or_create(
            finding=idor,
            author=grace,
            body=(
                "Client opened PR #418 adding tenant queryset filtering; verifying edge cases now."
            ),
        )

        Evidence.objects.get_or_create(
            finding=sqli,
            kind=Evidence.Kind.SNIPPET,
            title="HTTP boolean-sort differential proof",
            defaults={
                "uploaded_by": grace,
                "snippet": (
                    "GET /api/v2/settlements?sort="
                    "(CASE%20WHEN%20(1=1)%20THEN%20created_at%20ELSE%20amount%20END) HTTP/1.1\n"
                    "Host: api.acmepay.example\n"
                    "Cookie: sessionid=[REDACTED]\n\n"
                    "HTTP/1.1 200 OK\n"
                    "Content-Type: application/json\n\n"
                    '{"results": [{"id": "stl_9042", "amount_cents": 145000}]}'
                ),
            },
        )

        if not Evidence.objects.filter(finding=sqli, kind=Evidence.Kind.FILE).exists():
            Evidence.objects.create(
                finding=sqli,
                uploaded_by=ada,
                kind=Evidence.Kind.FILE,
                title="Staging reproduction screenshot",
                file=ContentFile(_TINY_PNG, name="evidence.png"),
                original_filename="sqli-staging-proof.png",
                content_type="image/png",
                file_size=len(_TINY_PNG),
            )
