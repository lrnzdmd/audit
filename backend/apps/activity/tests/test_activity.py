from collections.abc import Callable
from typing import Any

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.activity.models import ActivityLog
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
            "email": f"activity{counter}@example.com",
            "full_name": f"Activity User {counter}",
        }
        fields.update(overrides)
        return User.objects.create_user(password=PASSWORD, **fields)

    return _make_user


@pytest.fixture
def setup_workspace(
    make_user: Callable[..., User],
) -> tuple[User, User, User, Organization, Project]:
    owner = make_user(email="owner@example.com", full_name="Owner One")
    auditor = make_user(email="auditor@example.com", full_name="Auditor Two")
    outsider = make_user(email="outsider@example.com")
    org = Organization.objects.create(name="Northstar")
    Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    project = Project.objects.create(
        organization=org,
        name="Payments API",
        client_name="Acme",
        created_by=owner,
    )
    return owner, auditor, outsider, org, project


def _login(user: User) -> APIClient:
    client = APIClient()
    client.force_login(user)
    return client


def _project_url(org: Organization, project: Project) -> str:
    return reverse(
        "finding-list",
        kwargs={"org_id": org.id, "project_id": project.id},
    )


def test_project_finding_comment_and_membership_changes_are_audited(
    setup_workspace: tuple[User, User, User, Organization, Project],
) -> None:
    owner, auditor, _outsider, org, project = setup_workspace
    client = _login(auditor)

    # Project update (auditor can edit projects, delete is owner-only).
    project_detail = reverse("project-detail", kwargs={"org_id": org.id, "pk": project.id})
    response = client.patch(project_detail, {"name": "Payments API v2"}, format="json")
    assert response.status_code == 200
    update_log = ActivityLog.objects.get(verb="project.updated")
    assert update_log.actor == auditor
    assert update_log.target_label == "Payments API v2"
    assert update_log.changes == {"name": {"from": "Payments API", "to": "Payments API v2"}}

    # Finding creation, status transition, and comment.
    response = client.post(
        _project_url(org, project),
        {
            "title": "SQL Injection",
            "severity": Finding.Severity.HIGH,
            "description": "Unsanitized sort parameter.",
        },
        format="json",
    )
    assert response.status_code == 201
    finding_id = response.json()["id"]

    finding_detail = reverse(
        "finding-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": finding_id},
    )
    response = client.patch(finding_detail, {"status": Finding.Status.IN_PROGRESS}, format="json")
    assert response.status_code == 200

    comments_url = reverse(
        "finding-comment-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding_id},
    )
    response = client.post(comments_url, {"body": "Confirmed on staging."}, format="json")
    assert response.status_code == 201

    created_log = ActivityLog.objects.get(verb="finding.created")
    assert created_log.actor == auditor
    assert created_log.project == project
    status_log = ActivityLog.objects.get(verb="finding.status_changed")
    assert status_log.changes["status"] == {
        "from": Finding.Status.OPEN,
        "to": Finding.Status.IN_PROGRESS,
    }
    comment_log = ActivityLog.objects.get(verb="comment.created")
    assert comment_log.target_id == finding_id
    assert comment_log.target_label == "SQL Injection"

    # Membership add, role change, and removal by the owner.
    second_auditor = User.objects.create_user(
        email="new@example.com",
        full_name="New Auditor",
        password=PASSWORD,
    )
    members_url = reverse("org-member-list", kwargs={"org_id": org.id})
    response = _login(owner).post(
        members_url,
        {"email": second_auditor.email, "role": Membership.Role.AUDITOR},
        format="json",
    )
    assert response.status_code == 201
    membership_id = response.json()["id"]
    member_detail = reverse(
        "org-member-detail",
        kwargs={"org_id": org.id, "pk": membership_id},
    )
    assert (
        _login(owner)
        .patch(member_detail, {"role": Membership.Role.OWNER}, format="json")
        .status_code
        == 200
    )
    assert _login(owner).delete(member_detail).status_code == 204

    added = ActivityLog.objects.get(verb="member.added", target_id=membership_id)
    assert added.target_label == second_auditor.email
    role_changed = ActivityLog.objects.get(verb="member.role_changed", target_id=membership_id)
    assert role_changed.changes["role"] == {"from": "auditor", "to": "owner"}
    removed = ActivityLog.objects.get(verb="member.removed", target_label=second_auditor.email)
    assert removed.changes == {"role": "owner"}


def test_finding_deletion_is_logged(
    setup_workspace: tuple[User, User, User, Organization, Project],
) -> None:
    owner, _auditor, _outsider, org, project = setup_workspace
    finding = Finding.objects.create(
        project=project,
        title="Reflected XSS",
        severity=Finding.Severity.MEDIUM,
        created_by=owner,
    )
    client = _login(owner)
    url = reverse(
        "finding-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": finding.id},
    )
    assert client.delete(url).status_code == 204

    log = ActivityLog.objects.get(verb="finding.deleted")
    assert log.target_label == "Reflected XSS"
    assert log.changes == {"severity": Finding.Severity.MEDIUM, "status": Finding.Status.OPEN}


def test_activity_feed_is_paginated_filterable_and_tenant_isolated(
    setup_workspace: tuple[User, User, User, Organization, Project],
) -> None:
    owner, auditor, outsider, org, project = setup_workspace
    other_project = Project.objects.create(
        organization=org,
        name="Other Project",
        client_name="Acme",
        created_by=owner,
    )
    first = Finding.objects.create(project=project, title="First", created_by=owner)
    second = Finding.objects.create(project=other_project, title="Second", created_by=owner)

    url = reverse("org-activity-list", kwargs={"org_id": org.id})
    client = _login(auditor)
    payload = client.get(url, {"verb": "finding.created"}).json()
    assert len(payload["results"]) == 2
    assert payload["results"][0]["target_id"] == second.id

    filtered = client.get(
        url,
        {"project_id": str(project.id), "verb": "finding.created"},
    ).json()
    assert [item["target_id"] for item in filtered["results"]] == [first.id]

    assert _login(outsider).get(url).status_code == 404
    assert APIClient().get(url).status_code in {401, 403}
