from collections.abc import Callable
from decimal import Decimal
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.findings.cvss import (
    InvalidCVSSVectorError,
    calculate_cvss_v31_base_score,
    severity_for_cvss_score,
)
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
            "email": f"researcher{counter}@example.com",
            "full_name": f"Researcher {counter}",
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
        org_name: str = "Acme Sec",
        project_name: str = "Web App Audit",
    ) -> tuple[Organization, Project]:
        org = Organization.objects.create(name=org_name)
        Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
        project = Project.objects.create(
            organization=org,
            name=project_name,
            client_name="Acme Corp",
            created_by=owner,
        )
        return org, project

    return _make


# --- Server-side CVSS v3.1 calculator -------------------------------------------


@pytest.mark.parametrize(
    ("vector", "expected_score", "expected_severity"),
    [
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", Decimal("9.8"), "critical"),
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", Decimal("10.0"), "critical"),
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", Decimal("6.1"), "medium"),
        ("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", Decimal("6.5"), "medium"),
        ("CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N", Decimal("1.8"), "low"),
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", Decimal("0.0"), "info"),
    ],
)
def test_cvss_v31_official_vectors(
    vector: str,
    expected_score: Decimal,
    expected_severity: str,
) -> None:
    score = calculate_cvss_v31_base_score(vector)
    assert score == expected_score
    assert severity_for_cvss_score(score) == expected_severity


@pytest.mark.parametrize(
    "bad_vector",
    [
        "CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        "CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        "not-a-vector",
    ],
)
def test_cvss_rejects_malformed_vectors(bad_vector: str) -> None:
    with pytest.raises(InvalidCVSSVectorError):
        calculate_cvss_v31_base_score(bad_vector)


def test_cvss_score_is_computed_server_side_and_cannot_be_forged(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    org, project = make_org_and_project(owner)
    client = auth_client(owner)

    url = reverse("finding-list", kwargs={"org_id": org.id, "project_id": project.id})
    resp = client.post(
        url,
        {
            "title": "SQL Injection in /api/orders",
            "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
            "cvss_score": 0.1,  # Attempt to forge score — must be ignored
            "category": Finding.Category.A03_INJECTION,
            "affected_component": "/api/orders?sort=",
        },
        format="json",
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["cvss_score"] == 9.8
    # Severity auto-derived from CVSS when omitted on create
    assert data["severity"] == Finding.Severity.CRITICAL
    assert data["source"] == Finding.Source.MANUAL

    # Clearing vector clears score
    detail_url = reverse(
        "finding-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": data["id"]},
    )
    cleared = client.patch(detail_url, {"cvss_vector": ""}, format="json")
    assert cleared.status_code == 200
    assert cleared.json()["cvss_score"] is None

    # Invalid vector rejected with 400
    invalid = client.patch(detail_url, {"cvss_vector": "CVSS:3.1/BAD"}, format="json")
    assert invalid.status_code == 400
    assert "cvss_vector" in invalid.json()


# --- Validated state transitions ------------------------------------------------


def test_finding_status_transitions_are_strictly_validated(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    org, project = make_org_and_project(owner)
    client = auth_client(owner)

    list_url = reverse("finding-list", kwargs={"org_id": org.id, "project_id": project.id})

    # Cannot create a finding directly as closed or verified
    bad_create = client.post(
        list_url,
        {"title": "Pre-closed", "status": Finding.Status.CLOSED},
        format="json",
    )
    assert bad_create.status_code == 400
    assert "status" in bad_create.json()

    created = client.post(list_url, {"title": "Reflected XSS"}, format="json")
    assert created.status_code == 201
    finding_id = created.json()["id"]
    detail_url = reverse(
        "finding-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": finding_id},
    )

    # Disallowed jump: open -> verified and open -> closed
    assert (
        client.patch(detail_url, {"status": Finding.Status.VERIFIED}, format="json").status_code
        == 400
    )
    assert (
        client.patch(detail_url, {"status": Finding.Status.CLOSED}, format="json").status_code
        == 400
    )

    # Valid lifecycle: open -> in_progress -> fixed -> verified -> closed -> open
    for next_status in (
        Finding.Status.IN_PROGRESS,
        Finding.Status.FIXED,
        Finding.Status.VERIFIED,
        Finding.Status.CLOSED,
        Finding.Status.OPEN,
    ):
        resp = client.patch(detail_url, {"status": next_status}, format="json")
        assert resp.status_code == 200
        assert resp.json()["status"] == next_status

    # Disallowed jump: fixed -> closed without verification
    client.patch(detail_url, {"status": Finding.Status.FIXED}, format="json")
    skip_verify = client.patch(detail_url, {"status": Finding.Status.CLOSED}, format="json")
    assert skip_verify.status_code == 400
    assert "status" in skip_verify.json()


# --- Assignee scoping, filters, ordering, cursor pagination & project counts ----


def test_assignee_must_belong_to_organization(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    auditor = make_user()
    outsider = make_user()
    org, project = make_org_and_project(owner)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)

    client = auth_client(owner)
    url = reverse("finding-list", kwargs={"org_id": org.id, "project_id": project.id})

    bad = client.post(url, {"title": "IDOR", "assignee_id": outsider.id}, format="json")
    assert bad.status_code == 400
    assert "assignee_id" in bad.json()

    ok = client.post(url, {"title": "IDOR", "assignee_id": auditor.id}, format="json")
    assert ok.status_code == 201
    assert ok.json()["assignee_id"] == auditor.id
    assert ok.json()["assignee_email"] == auditor.email


def test_filters_ordering_cursor_pagination_and_project_counts(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    org, project = make_org_and_project(owner)
    f_low = Finding.objects.create(
        project=project,
        title="Verbose Server Header",
        severity=Finding.Severity.LOW,
        category=Finding.Category.A05_SECURITY_MISCONFIGURATION,
        cvss_vector="CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N",
        source=Finding.Source.NUCLEI,
    )
    f_crit = Finding.objects.create(
        project=project,
        title="Auth Bypass on Admin",
        severity=Finding.Severity.CRITICAL,
        category=Finding.Category.A01_BROKEN_ACCESS_CONTROL,
        cvss_vector="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        assignee=owner,
        source=Finding.Source.MANUAL,
    )
    f_med = Finding.objects.create(
        project=project,
        title="Stored XSS in Profile",
        severity=Finding.Severity.MEDIUM,
        category=Finding.Category.A03_INJECTION,
        status=Finding.Status.FIXED,
        source=Finding.Source.SEMGREP,
    )

    client = auth_client(owner)
    url = reverse("finding-list", kwargs={"org_id": org.id, "project_id": project.id})

    # Ordering by -severity puts critical -> medium -> low
    ordered = client.get(url, {"ordering": "-severity"})
    assert ordered.status_code == 200
    assert [item["id"] for item in ordered.json()["results"]] == [f_crit.id, f_med.id, f_low.id]

    # Filters: severity, status, category, source, assignee, unassigned, search
    assert [item["id"] for item in client.get(url, {"severity": "critical"}).json()["results"]] == [
        f_crit.id
    ]
    assert [item["id"] for item in client.get(url, {"status": "fixed"}).json()["results"]] == [
        f_med.id
    ]
    assert [
        item["id"] for item in client.get(url, {"source": Finding.Source.NUCLEI}).json()["results"]
    ] == [f_low.id]
    assert [
        item["id"] for item in client.get(url, {"assignee": str(owner.id)}).json()["results"]
    ] == [f_crit.id]
    assert len(client.get(url, {"assignee": "unassigned"}).json()["results"]) == 2
    assert [item["id"] for item in client.get(url, {"search": "bypass"}).json()["results"]] == [
        f_crit.id
    ]

    # Cursor pagination across pages
    page1 = client.get(url, {"ordering": "-severity", "page_size": "2"}).json()
    assert [item["id"] for item in page1["results"]] == [f_crit.id, f_med.id]
    assert page1["next"] is not None
    cursor = parse_qs(urlparse(page1["next"]).query)["cursor"][0]
    page2 = client.get(url, {"ordering": "-severity", "page_size": "2", "cursor": cursor}).json()
    assert [item["id"] for item in page2["results"]] == [f_low.id]
    assert page2["next"] is None

    # Project serializer reports accurate severity counts
    project_resp = client.get(
        reverse("project-detail", kwargs={"org_id": org.id, "pk": project.id})
    )
    assert project_resp.status_code == 200
    assert project_resp.json()["finding_counts"] == {
        "critical": 1,
        "high": 0,
        "medium": 1,
        "low": 1,
        "info": 0,
        "total": 3,
    }


# --- Role permissions & cross-tenant / cross-project isolation ------------------


def test_auditor_can_edit_but_only_owner_can_delete_finding(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    auditor = make_user()
    org, project = make_org_and_project(owner)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    finding = Finding.objects.create(project=project, title="Weak Cookie Flags")

    detail_url = reverse(
        "finding-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": finding.id},
    )

    auditor_client = auth_client(auditor)
    assert (
        auditor_client.patch(
            detail_url, {"status": Finding.Status.IN_PROGRESS}, format="json"
        ).status_code
        == 200
    )
    assert auditor_client.delete(detail_url).status_code == 403

    owner_client = auth_client(owner)
    assert owner_client.delete(detail_url).status_code == 204
    assert not Finding.objects.filter(pk=finding.id).exists()


def test_cross_org_and_cross_project_isolation_returns_404(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner_a = make_user()
    owner_b = make_user()
    org_a, project_a1 = make_org_and_project(owner_a, org_name="Tenant A", project_name="Proj A1")
    project_a2 = Project.objects.create(
        organization=org_a,
        name="Proj A2",
        client_name="Client A2",
        created_by=owner_a,
    )
    org_b, project_b = make_org_and_project(owner_b, org_name="Tenant B", project_name="Proj B")

    finding_a1 = Finding.objects.create(project=project_a1, title="Secret Tenant A Finding")

    # Tenant B trying to hit Tenant A's finding endpoints -> 404
    client_b = auth_client(owner_b)
    assert (
        client_b.get(
            reverse("finding-list", kwargs={"org_id": org_a.id, "project_id": project_a1.id})
        ).status_code
        == 404
    )
    assert (
        client_b.post(
            reverse("finding-list", kwargs={"org_id": org_a.id, "project_id": project_a1.id}),
            {"title": "Injected"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client_b.get(
            reverse(
                "finding-detail",
                kwargs={"org_id": org_a.id, "project_id": project_a1.id, "pk": finding_a1.id},
            )
        ).status_code
        == 404
    )
    assert (
        client_b.patch(
            reverse(
                "finding-detail",
                kwargs={"org_id": org_a.id, "project_id": project_a1.id, "pk": finding_a1.id},
            ),
            {"title": "Tampered"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client_b.delete(
            reverse(
                "finding-detail",
                kwargs={"org_id": org_a.id, "project_id": project_a1.id, "pk": finding_a1.id},
            )
        ).status_code
        == 404
    )

    # Cross-org IDOR: Tenant B using Tenant B's org & project URL with Tenant A's finding ID -> 404
    assert (
        client_b.get(
            reverse(
                "finding-detail",
                kwargs={"org_id": org_b.id, "project_id": project_b.id, "pk": finding_a1.id},
            )
        ).status_code
        == 404
    )

    # Cross-org project ID under own org URL -> 404
    assert (
        client_b.get(
            reverse("finding-list", kwargs={"org_id": org_b.id, "project_id": project_a1.id})
        ).status_code
        == 404
    )

    # Cross-project isolation within the same org: accessing A1's finding under A2's URL -> 404
    client_a = auth_client(owner_a)
    assert (
        client_a.get(
            reverse(
                "finding-detail",
                kwargs={"org_id": org_a.id, "project_id": project_a2.id, "pk": finding_a1.id},
            )
        ).status_code
        == 404
    )


def test_anonymous_requests_to_findings_are_rejected(
    make_user: Callable[..., User],
    make_org_and_project: Callable[..., tuple[Organization, Project]],
) -> None:
    owner = make_user()
    org, project = make_org_and_project(owner)
    client = APIClient()

    assert (
        client.get(
            reverse("finding-list", kwargs={"org_id": org.id, "project_id": project.id})
        ).status_code
        == 403
    )
