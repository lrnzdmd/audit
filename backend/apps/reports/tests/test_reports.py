from collections.abc import Callable
from io import BytesIO
from typing import Any

import pytest
from django.urls import reverse
from pypdf import PdfReader
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.findings.models import Finding
from apps.organizations.models import Membership, Organization
from apps.projects.models import Project

PASSWORD = "correct-horse-battery-staple"

pytestmark = pytest.mark.django_db


@pytest.fixture
def make_user() -> Callable[..., User]:
    counter = 0

    def _make_user(**overrides: Any) -> User:
        nonlocal counter
        counter += 1
        fields: dict[str, Any] = {
            "email": f"reporter{counter}@example.com",
            "full_name": f"Reporter {counter}",
        }
        fields.update(overrides)
        return User.objects.create_user(password=PASSWORD, **fields)

    return _make_user


@pytest.fixture
def auth_client() -> Callable[[User], APIClient]:
    def _auth_client(user: User) -> APIClient:
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    return _auth_client


@pytest.fixture
def make_org_and_project() -> Callable[..., tuple[Organization, Project]]:
    def _make(
        owner: User,
        org_name: str = "Northstar Security",
        project_name: str = "Payments API Audit",
    ) -> tuple[Organization, Project]:
        organization = Organization.objects.create(name=org_name)
        Membership.objects.create(
            organization=organization,
            user=owner,
            role=Membership.Role.OWNER,
        )
        project = Project.objects.create(
            organization=organization,
            name=project_name,
            client_name="Acme Corp",
            start_date="2026-11-02",
            end_date="2026-12-15",
            target_urls=["https://api.acme.test", "https://admin.acme.test"],
            created_by=owner,
        )
        return organization, project

    return _make


def _report_url(organization: Organization, project: Project) -> str:
    return reverse(
        "project-report",
        kwargs={"org_id": organization.id, "project_id": project.id},
    )


def _extract_text(content: bytes) -> str:
    reader = PdfReader(BytesIO(content))
    text = " ".join(page.extract_text() or "" for page in reader.pages)
    return " ".join(text.split())


def test_project_report_contains_metadata_and_findings(
    make_user: Callable[..., User],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner = make_user()
    organization, project = make_org_and_project(owner)
    Finding.objects.create(
        project=project,
        title="SQL injection in settlement export",
        severity=Finding.Severity.CRITICAL,
        status=Finding.Status.OPEN,
        category=Finding.Category.A03_INJECTION,
        description="User-controlled account IDs are concatenated into the export query.",
        recommendation="Use parameterized queries and validate the account identifier.",
        affected_component="reports/export.py",
        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        source=Finding.Source.SEMGREP,
    )
    Finding.objects.create(
        project=project,
        title="Outdated lodash dependency",
        severity=Finding.Severity.MEDIUM,
        status=Finding.Status.FIXED,
        category=Finding.Category.A06_VULNERABLE_COMPONENTS,
        source=Finding.Source.NPM_AUDIT,
    )

    response = auth_client(owner).get(_report_url(organization, project))

    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response["Content-Disposition"].startswith("attachment;")
    assert response["Content-Disposition"].endswith('.pdf"')
    assert response["X-Content-Type-Options"] == "nosniff"
    content = response.content
    assert content.startswith(b"%PDF-")

    text = _extract_text(content)
    assert "Payments API Audit" in text
    assert "Acme Corp" in text
    assert "Northstar Security" in text
    assert "SQL injection in settlement export" in text
    assert "Outdated lodash dependency" in text
    assert "9.8" in text
    assert "A03: Injection" in text
    assert "Use parameterized queries" in text


def test_empty_project_report_is_still_generated(
    make_user: Callable[..., User],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner = make_user()
    organization, project = make_org_and_project(owner, project_name="Empty Engagement")

    response = auth_client(owner).get(_report_url(organization, project))

    assert response.status_code == 200
    assert response.content.startswith(b"%PDF-")
    text = _extract_text(response.content)
    assert "Empty Engagement" in text
    assert "No findings have been recorded" in text


def test_project_report_escapes_untrusted_text(
    make_user: Callable[..., User],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner = make_user()
    organization, project = make_org_and_project(owner)
    Finding.objects.create(
        project=project,
        title="<script>alert('xss')</script> reflected input",
        description="Payload <b>should not become markup</b> in the PDF.",
    )

    response = auth_client(owner).get(_report_url(organization, project))

    assert response.status_code == 200
    text = _extract_text(response.content)
    assert "<script>alert('xss')</script> reflected input" in text
    assert "<b>should not become markup</b>" in text


def test_project_report_requires_membership_and_hides_cross_tenant_projects(
    make_user: Callable[..., User],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner = make_user()
    organization, project = make_org_and_project(owner)

    outsider = make_user()
    other_organization, other_project = make_org_and_project(
        outsider,
        org_name="Other Org",
        project_name="Other Project",
    )

    assert APIClient().get(_report_url(organization, project)).status_code == 403

    outsider_client = auth_client(outsider)
    assert outsider_client.get(_report_url(organization, project)).status_code == 404
    assert outsider_client.get(_report_url(other_organization, project)).status_code == 404
    assert auth_client(owner).get(_report_url(other_organization, other_project)).status_code == 404
