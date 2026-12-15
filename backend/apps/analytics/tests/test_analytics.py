from collections.abc import Callable

import pytest
from django.urls import reverse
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

    def _make_user(**overrides: str) -> User:
        nonlocal counter
        counter += 1
        fields: dict[str, str] = {
            "email": f"analyst{counter}@example.com",
            "full_name": f"Analyst {counter}",
        }
        fields.update(overrides)
        return User.objects.create_user(password=PASSWORD, **fields)

    return _make_user


def _login(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def test_analytics_aggregates_projects_findings_and_breakdowns(
    make_user: Callable[..., User],
) -> None:
    owner = make_user()
    auditor = make_user()
    org = Organization.objects.create(name="Northstar")
    Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    active = Project.objects.create(
        organization=org,
        name="Active Audit",
        client_name="Acme",
        status=Project.Status.ACTIVE,
    )
    completed = Project.objects.create(
        organization=org,
        name="Completed Audit",
        client_name="Globex",
        status=Project.Status.COMPLETED,
    )
    Finding.objects.create(
        project=active,
        title="Critical SQLi",
        severity=Finding.Severity.CRITICAL,
        status=Finding.Status.OPEN,
        category=Finding.Category.A03_INJECTION,
        source=Finding.Source.SEMGREP,
        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    )
    Finding.objects.create(
        project=active,
        title="High XSS",
        severity=Finding.Severity.HIGH,
        status=Finding.Status.FIXED,
        category=Finding.Category.A03_INJECTION,
        source=Finding.Source.BANDIT,
    )
    Finding.objects.create(
        project=completed,
        title="Info banner",
        severity=Finding.Severity.INFO,
        status=Finding.Status.ACCEPTED_RISK,
        category=Finding.Category.OTHER,
    )

    url = reverse("org-analytics", kwargs={"org_id": org.id})
    response = _login(auditor).get(url)
    assert response.status_code == 200
    data = response.json()
    assert data["project_count"] == 2
    assert data["active_project_count"] == 1
    assert data["finding_count"] == 3
    assert data["open_finding_count"] == 1
    assert data["resolved_finding_count"] == 1
    assert data["critical_finding_count"] == 1
    assert data["high_finding_count"] == 1
    assert data["average_cvss"] == 9.8

    severity = {item["key"]: item["count"] for item in data["severity_counts"]}
    assert severity["critical"] == 1
    assert severity["medium"] == 0
    statuses = {item["key"]: item["count"] for item in data["status_counts"]}
    assert statuses["accepted_risk"] == 1
    categories = {item["key"]: item["count"] for item in data["category_counts"]}
    assert categories[Finding.Category.A03_INJECTION] == 2
    sources = {item["key"]: item["count"] for item in data["source_counts"]}
    assert sources[Finding.Source.BANDIT] == 1

    projects = {item["id"]: item for item in data["projects"]}
    assert projects[active.id]["total_findings"] == 2
    assert projects[active.id]["open_findings"] == 1
    assert projects[active.id]["critical_findings"] == 1
    assert projects[completed.id]["high_findings"] == 0


def test_analytics_is_empty_for_a_new_organization_and_tenant_isolated(
    make_user: Callable[..., User],
) -> None:
    owner = make_user()
    outsider = make_user(email="outsider@example.com")
    org = Organization.objects.create(name="Empty Org")
    Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)

    url = reverse("org-analytics", kwargs={"org_id": org.id})
    data = _login(owner).get(url).json()
    assert data["project_count"] == 0
    assert data["finding_count"] == 0
    assert data["average_cvss"] is None
    assert all(item["count"] == 0 for item in data["severity_counts"])

    assert _login(outsider).get(url).status_code == 404
    assert APIClient().get(url).status_code in {401, 403}
