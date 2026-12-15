from collections.abc import Callable
from typing import Any

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.organizations.models import Membership, Organization

PASSWORD = "correct-horse-battery-staple"

pytestmark = pytest.mark.django_db


@pytest.fixture
def make_user() -> Callable[..., User]:
    counter = 0

    def _make_user(**overrides: Any) -> User:
        nonlocal counter
        counter += 1
        fields: dict[str, Any] = {
            "email": f"user{counter}@example.com",
            "full_name": f"User {counter}",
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
    def _make_org(owner: User, name: str = "Acme Security", slug: str = "") -> Organization:
        org = Organization.objects.create(name=name, slug=slug)
        Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
        return org

    return _make_org


# --- Organizations CRUD & me memberships ----------------------------------------


def test_create_organization_assigns_creator_as_owner_and_generates_unique_slug(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
) -> None:
    alice = make_user(email="alice@example.com", full_name="Alice")
    client = auth_client(alice)

    first = client.post(reverse("org-list"), {"name": "Northstar Sec"}, format="json")
    second = client.post(reverse("org-list"), {"name": "Northstar Sec"}, format="json")

    assert first.status_code == 201
    assert first.json()["slug"] == "northstar-sec"
    assert first.json()["role"] == Membership.Role.OWNER
    assert first.json()["member_count"] == 1
    assert first.json()["project_count"] == 0

    assert second.status_code == 201
    assert second.json()["slug"] == "northstar-sec-2"


def test_list_organizations_returns_only_memberships_and_me_includes_them(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    alice = make_user(email="alice@example.com")
    bob = make_user(email="bob@example.com")
    org_a = make_org(alice, name="Alpha Corp")
    org_b = make_org(bob, name="Beta Corp")
    Membership.objects.create(organization=org_b, user=alice, role=Membership.Role.AUDITOR)
    make_org(bob, name="Secret Corp")

    client = auth_client(alice)
    list_response = client.get(reverse("org-list"))
    assert list_response.status_code == 200
    items = list_response.json()
    assert [(item["id"], item["role"]) for item in items] == [
        (org_a.id, Membership.Role.OWNER),
        (org_b.id, Membership.Role.AUDITOR),
    ]

    me_response = client.get(reverse("auth-me"))
    assert me_response.status_code == 200
    assert len(me_response.json()["memberships"]) == 2


def test_owner_can_update_and_delete_organization(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    org = make_org(owner, name="Original")
    client = auth_client(owner)

    patch_resp = client.patch(
        reverse("org-detail", kwargs={"org_id": org.id}),
        {"name": "Renamed Org", "slug": "renamed-org"},
        format="json",
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["name"] == "Renamed Org"
    assert patch_resp.json()["slug"] == "renamed-org"

    delete_resp = client.delete(reverse("org-detail", kwargs={"org_id": org.id}))
    assert delete_resp.status_code == 204
    assert not Organization.objects.filter(pk=org.id).exists()


def test_auditor_can_read_but_cannot_modify_or_delete_organization(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    auditor = make_user()
    org = make_org(owner)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    client = auth_client(auditor)

    assert client.get(reverse("org-detail", kwargs={"org_id": org.id})).status_code == 200
    assert (
        client.patch(
            reverse("org-detail", kwargs={"org_id": org.id}),
            {"name": "Hijacked"},
            format="json",
        ).status_code
        == 403
    )
    assert client.delete(reverse("org-detail", kwargs={"org_id": org.id})).status_code == 403


# --- Membership management & last-owner invariant -------------------------------


def test_owner_can_add_update_and_remove_members(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user(email="owner@example.com")
    make_user(email="auditor@example.com", full_name="Grace Hopper")
    org = make_org(owner)
    client = auth_client(owner)

    add_resp = client.post(
        reverse("org-member-list", kwargs={"org_id": org.id}),
        {"email": "AUDITOR@example.com", "role": Membership.Role.AUDITOR},
        format="json",
    )
    assert add_resp.status_code == 201
    member_id = add_resp.json()["id"]
    assert add_resp.json()["email"] == "auditor@example.com"
    assert add_resp.json()["role"] == Membership.Role.AUDITOR

    # Duplicate membership rejected
    dup_resp = client.post(
        reverse("org-member-list", kwargs={"org_id": org.id}),
        {"email": "auditor@example.com", "role": Membership.Role.OWNER},
        format="json",
    )
    assert dup_resp.status_code == 400
    assert "email" in dup_resp.json()

    # Promote to owner
    promote_resp = client.patch(
        reverse("org-member-detail", kwargs={"org_id": org.id, "pk": member_id}),
        {"role": Membership.Role.OWNER},
        format="json",
    )
    assert promote_resp.status_code == 200
    assert promote_resp.json()["role"] == Membership.Role.OWNER

    # Remove member
    remove_resp = client.delete(
        reverse("org-member-detail", kwargs={"org_id": org.id, "pk": member_id})
    )
    assert remove_resp.status_code == 204
    assert not Membership.objects.filter(pk=member_id).exists()


def test_add_member_rejects_unknown_or_inactive_user(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    inactive = make_user(email="inactive@example.com", is_active=False)
    org = make_org(owner)
    client = auth_client(owner)

    missing_resp = client.post(
        reverse("org-member-list", kwargs={"org_id": org.id}),
        {"email": "nobody@example.com", "role": Membership.Role.AUDITOR},
        format="json",
    )
    inactive_resp = client.post(
        reverse("org-member-list", kwargs={"org_id": org.id}),
        {"email": inactive.email, "role": Membership.Role.AUDITOR},
        format="json",
    )
    assert missing_resp.status_code == 400
    assert inactive_resp.status_code == 400


def test_auditor_can_list_members_but_cannot_manage_them(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    auditor = make_user()
    third_user = make_user(email="third@example.com")
    org = make_org(owner)
    auditor_membership = Membership.objects.create(
        organization=org, user=auditor, role=Membership.Role.AUDITOR
    )
    client = auth_client(auditor)

    assert client.get(reverse("org-member-list", kwargs={"org_id": org.id})).status_code == 200
    assert (
        client.post(
            reverse("org-member-list", kwargs={"org_id": org.id}),
            {"email": third_user.email, "role": Membership.Role.AUDITOR},
            format="json",
        ).status_code
        == 403
    )
    assert (
        client.patch(
            reverse("org-member-detail", kwargs={"org_id": org.id, "pk": auditor_membership.id}),
            {"role": Membership.Role.OWNER},
            format="json",
        ).status_code
        == 403
    )
    assert (
        client.delete(
            reverse("org-member-detail", kwargs={"org_id": org.id, "pk": auditor_membership.id})
        ).status_code
        == 403
    )


def test_cannot_demote_or_remove_last_owner(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner = make_user()
    second_owner = make_user()
    org = make_org(owner)
    owner_membership = Membership.objects.get(organization=org, user=owner)
    client = auth_client(owner)

    demote_resp = client.patch(
        reverse("org-member-detail", kwargs={"org_id": org.id, "pk": owner_membership.id}),
        {"role": Membership.Role.AUDITOR},
        format="json",
    )
    assert demote_resp.status_code == 400
    assert "role" in demote_resp.json()

    delete_resp = client.delete(
        reverse("org-member-detail", kwargs={"org_id": org.id, "pk": owner_membership.id})
    )
    assert delete_resp.status_code == 400

    # Once a second owner exists, the first owner can be demoted.
    Membership.objects.create(organization=org, user=second_owner, role=Membership.Role.OWNER)
    ok_resp = client.patch(
        reverse("org-member-detail", kwargs={"org_id": org.id, "pk": owner_membership.id}),
        {"role": Membership.Role.AUDITOR},
        format="json",
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["role"] == Membership.Role.AUDITOR


# --- Cross-organization isolation (must return 404, never 403) ------------------


def test_outsider_gets_404_on_all_org_and_member_endpoints(
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    make_org: Callable[..., Organization],
) -> None:
    owner_a = make_user(email="owner-a@example.com")
    outsider = make_user(email="outsider@example.com")
    extra_user = make_user(email="extra@example.com")

    org_a = make_org(owner_a, name="Tenant A")
    org_b = make_org(outsider, name="Tenant B")
    member_a = Membership.objects.get(organization=org_a, user=owner_a)

    client = auth_client(outsider)

    # Direct access to Tenant A org and member endpoints -> 404
    assert client.get(reverse("org-detail", kwargs={"org_id": org_a.id})).status_code == 404
    assert (
        client.patch(
            reverse("org-detail", kwargs={"org_id": org_a.id}),
            {"name": "Pwned"},
            format="json",
        ).status_code
        == 404
    )
    assert client.delete(reverse("org-detail", kwargs={"org_id": org_a.id})).status_code == 404
    assert client.get(reverse("org-member-list", kwargs={"org_id": org_a.id})).status_code == 404
    assert (
        client.post(
            reverse("org-member-list", kwargs={"org_id": org_a.id}),
            {"email": extra_user.email, "role": Membership.Role.OWNER},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client.get(
            reverse("org-member-detail", kwargs={"org_id": org_a.id, "pk": member_a.id})
        ).status_code
        == 404
    )
    assert (
        client.patch(
            reverse("org-member-detail", kwargs={"org_id": org_a.id, "pk": member_a.id}),
            {"role": Membership.Role.AUDITOR},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client.delete(
            reverse("org-member-detail", kwargs={"org_id": org_a.id, "pk": member_a.id})
        ).status_code
        == 404
    )

    # Cross-tenant IDOR: accessing Tenant A's membership ID under Tenant B's URL -> 404
    assert (
        client.get(
            reverse("org-member-detail", kwargs={"org_id": org_b.id, "pk": member_a.id})
        ).status_code
        == 404
    )
    assert (
        client.patch(
            reverse("org-member-detail", kwargs={"org_id": org_b.id, "pk": member_a.id}),
            {"role": Membership.Role.AUDITOR},
            format="json",
        ).status_code
        == 404
    )
    assert (
        client.delete(
            reverse("org-member-detail", kwargs={"org_id": org_b.id, "pk": member_a.id})
        ).status_code
        == 404
    )


def test_anonymous_requests_are_rejected(
    make_user: Callable[..., User], make_org: Callable[..., Organization]
) -> None:
    owner = make_user()
    org = make_org(owner)
    client = APIClient()

    assert client.get(reverse("org-list")).status_code == 403
    assert client.post(reverse("org-list"), {"name": "Anon"}, format="json").status_code == 403
    assert client.get(reverse("org-detail", kwargs={"org_id": org.id})).status_code == 403
    assert client.get(reverse("org-member-list", kwargs={"org_id": org.id})).status_code == 403
