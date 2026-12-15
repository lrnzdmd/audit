from collections.abc import Callable
from typing import Any

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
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
            "email": f"auditor{counter}@example.com",
            "full_name": f"Auditor {counter}",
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
def make_org() -> Callable[..., Organization]:
    def _make_org(owner: User, name: str = "Acme Security") -> Organization:
        org = Organization.objects.create(name=name)
        Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
        return org

    return _make_org


def _project_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "name": "Payments API Q4",
        "client_name": "Acme Payments",
        "description": "External API and checkout flow pentest.",
        "target_urls": ["https://api.acme.test", "https://checkout.acme.test"],
        "start_date": "2026-10-01",
        "end_date": "2026-10-21",
        "status": Project.Status.ACTIVE,
    }
    payload.update(overrides)
    return payload


# --- Projects CRUD & roles ------------------------------------------------------


def test_auditor_can_create_list_retrieve_and_update_projects_but_cannot_delete(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    auditor = make_user(email="grace@example.com", full_name="Grace Hopper")
    org = make_org(owner)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    client = auth_client(auditor)

    create_resp = client.post(
        reverse("project-list", kwargs={"org_id": org.id}),
        _project_payload(),
        format="json",
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["organization_id"] == org.id
    assert created["created_by_email"] == "grace@example.com"
    assert created["created_by_name"] == "Grace Hopper"

    project_id = created["id"]

    list_resp = client.get(reverse("project-list", kwargs={"org_id": org.id}))
    assert list_resp.status_code == 200
    assert [p["id"] for p in list_resp.json()] == [project_id]

    detail_resp = client.get(reverse("project-detail", kwargs={"org_id": org.id, "pk": project_id}))
    assert detail_resp.status_code == 200
    assert detail_resp.json()["name"] == "Payments API Q4"

    patch_resp = client.patch(
        reverse("project-detail", kwargs={"org_id": org.id, "pk": project_id}),
        {"status": Project.Status.COMPLETED},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == Project.Status.COMPLETED

    # Only owners can delete projects
    delete_resp = client.delete(
        reverse("project-detail", kwargs={"org_id": org.id, "pk": project_id})
    )
    assert delete_resp.status_code == 403
    assert Project.objects.filter(pk=project_id).exists()


def test_owner_can_delete_project(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    org = make_org(owner)
    project = Project.objects.create(organization=org, name="Portal", client_name="Beta")

    client = auth_client(owner)
    resp = client.delete(reverse("project-detail", kwargs={"org_id": org.id, "pk": project.id}))
    assert resp.status_code == 204
    assert not Project.objects.filter(pk=project.id).exists()


def test_list_projects_supports_status_and_search_filters(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    org = make_org(owner)
    p1 = Project.objects.create(
        organization=org,
        name="Checkout Web",
        client_name="Acme",
        status=Project.Status.ACTIVE,
    )
    p2 = Project.objects.create(
        organization=org,
        name="Internal SSO",
        client_name="Globex",
        status=Project.Status.COMPLETED,
    )
    client = auth_client(owner)

    by_status = client.get(
        reverse("project-list", kwargs={"org_id": org.id}),
        {"status": Project.Status.COMPLETED},
    )
    assert by_status.status_code == 200
    assert [p["id"] for p in by_status.json()] == [p2.id]

    by_search = client.get(
        reverse("project-list", kwargs={"org_id": org.id}),
        {"search": "acme"},
    )
    assert by_search.status_code == 200
    assert [p["id"] for p in by_search.json()] == [p1.id]


# --- Validation -----------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_url",
    ["javascript:alert(1)", "ftp://files.acme.test", "not-a-url", "data:text/html,hi"],
)
def test_project_rejects_unsafe_or_invalid_target_urls(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
    bad_url: str,
) -> None:
    owner = make_user()
    org = make_org(owner)
    client = auth_client(owner)

    resp = client.post(
        reverse("project-list", kwargs={"org_id": org.id}),
        _project_payload(target_urls=[bad_url]),
        format="json",
    )
    assert resp.status_code == 400
    assert "target_urls" in resp.json()


def test_project_deduplicates_target_urls_and_validates_date_order(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    org = make_org(owner)
    client = auth_client(owner)

    bad_dates = client.post(
        reverse("project-list", kwargs={"org_id": org.id}),
        _project_payload(start_date="2026-10-20", end_date="2026-10-10"),
        format="json",
    )
    assert bad_dates.status_code == 400
    assert "end_date" in bad_dates.json()

    created = client.post(
        reverse("project-list", kwargs={"org_id": org.id}),
        _project_payload(
            target_urls=["https://app.acme.test", "https://app.acme.test", "https://api.acme.test"]
        ),
        format="json",
    )
    assert created.status_code == 201
    assert created.json()["target_urls"] == ["https://app.acme.test", "https://api.acme.test"]

    # Partial PATCH moving end_date before existing start_date must also fail
    bad_patch = client.patch(
        reverse("project-detail", kwargs={"org_id": org.id, "pk": created.json()["id"]}),
        {"end_date": "2026-09-01"},
        format="json",
    )
    assert bad_patch.status_code == 400
    assert "end_date" in bad_patch.json()


# --- Cross-organization isolation (must return 404, never 403) ------------------


def test_outsider_gets_404_on_all_project_endpoints_and_cross_tenant_ids(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner_a = make_user()
    owner_b = make_user()
    org_a = make_org(owner_a, name="Tenant A")
    org_b = make_org(owner_b, name="Tenant B")
    project_a = Project.objects.create(
        organization=org_a,
        name="Confidential App",
        client_name="Client A",
        created_by=owner_a,
    )

    client_b = auth_client(owner_b)

    # Accessing Tenant A project endpoints directly -> 404
    assert client_b.get(reverse("project-list", kwargs={"org_id": org_a.id})).status_code == 404
    assert (
        client_b.post(
            reverse("project-list", kwargs={"org_id": org_a.id}),
            _project_payload(),
            format="json",
        ).status_code
        == 404
    )
    assert (
        client_b.get(
            reverse("project-detail", kwargs={"org_id": org_a.id, "pk": project_a.id})
        ).status_code
        == 404
    )
    assert (
        client_b.patch(
            reverse("project-detail", kwargs={"org_id": org_a.id, "pk": project_a.id}),
            {"name": "Tampered"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client_b.delete(
            reverse("project-detail", kwargs={"org_id": org_a.id, "pk": project_a.id})
        ).status_code
        == 404
    )

    # Cross-tenant IDOR: accessing Tenant A's project ID under Tenant B's URL -> 404
    assert (
        client_b.get(
            reverse("project-detail", kwargs={"org_id": org_b.id, "pk": project_a.id})
        ).status_code
        == 404
    )
    assert (
        client_b.patch(
            reverse("project-detail", kwargs={"org_id": org_b.id, "pk": project_a.id}),
            {"name": "Tampered"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client_b.delete(
            reverse("project-detail", kwargs={"org_id": org_b.id, "pk": project_a.id})
        ).status_code
        == 404
    )

    # Tenant B's own project list never leaks Tenant A's project
    own_list = client_b.get(reverse("project-list", kwargs={"org_id": org_b.id}))
    assert own_list.status_code == 200
    assert own_list.json() == []


def test_anonymous_requests_to_projects_are_rejected(
    make_user: Callable[..., User],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    org = make_org(owner)
    project = Project.objects.create(organization=org, name="Portal", client_name="Client")
    client = APIClient()

    assert client.get(reverse("project-list", kwargs={"org_id": org.id})).status_code == 403
    assert (
        client.get(
            reverse("project-detail", kwargs={"org_id": org.id, "pk": project.id})
        ).status_code
        == 403
    )
