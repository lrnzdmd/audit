import hashlib
from collections.abc import Callable
from datetime import timedelta
from io import BytesIO
from typing import Any

import pytest
from django.urls import reverse
from django.utils import timezone
from pypdf import PdfReader
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.findings.models import Comment, Finding
from apps.organizations.models import Membership, Organization
from apps.portal.models import ClientShare
from apps.portal.services import generate_token, hash_token
from apps.projects.models import Project

PASSWORD = "correct-horse-battery-staple"

pytestmark = pytest.mark.django_db


@pytest.fixture
def owner() -> User:
    return User.objects.create_user(
        email="owner@example.com",
        full_name="Olivia Owner",
        password=PASSWORD,
    )


@pytest.fixture
def org(owner: User) -> Organization:
    organization = Organization.objects.create(name="Acme Security", slug="acme-security")
    Membership.objects.create(
        organization=organization,
        user=owner,
        role=Membership.Role.OWNER,
    )
    return organization


@pytest.fixture
def project(org: Organization, owner: User) -> Project:
    return Project.objects.create(
        organization=org,
        name="Acme Web App",
        client_name="Acme Corp",
        description="External penetration test.",
        created_by=owner,
    )


@pytest.fixture
def finding(project: Project, owner: User) -> Finding:
    finding = Finding.objects.create(
        project=project,
        title="Reflected XSS in search",
        description="The `q` parameter is reflected without encoding.",
        severity=Finding.Severity.HIGH,
        status=Finding.Status.OPEN,
        category=Finding.Category.A03_INJECTION,
        affected_component="/search",
        recommendation="Encode reflected output.",
        assignee=owner,
    )
    Comment.objects.create(finding=finding, author=owner, body="Internal triage note.")
    return finding


@pytest.fixture
def auth_client() -> Callable[[User], APIClient]:
    def _auth_client(user: User) -> APIClient:
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    return _auth_client


def _share_urls(org: Organization, project: Project) -> dict[str, Any]:
    kwargs = {"org_id": org.pk, "project_id": project.pk}
    return {
        "list": reverse("client-share-list", kwargs=kwargs),
        "detail": lambda share_id: reverse(
            "client-share-detail",
            kwargs={**kwargs, "share_id": share_id},
        ),
    }


def _create_share(
    client: APIClient,
    org: Organization,
    project: Project,
    **body: Any,
) -> Any:
    return client.post(_share_urls(org, project)["list"], body, format="json")


def _active_share(project: Project, owner: User, **overrides: Any) -> tuple[ClientShare, str]:
    token = generate_token()
    fields: dict[str, Any] = {
        "project": project,
        "created_by": owner,
        "token_hash": hash_token(token),
    }
    fields.update(overrides)
    return ClientShare.objects.create(**fields), token


# --- Managing links -------------------------------------------------------------


def test_owner_creates_a_link_and_the_token_is_not_stored(
    auth_client: Callable[[User], APIClient],
    owner: User,
    org: Organization,
    project: Project,
) -> None:
    response = _create_share(
        auth_client(owner),
        org,
        project,
        label="Acme contact",
        expires_in_days=30,
    )

    assert response.status_code == 201
    body = response.json()
    assert body["label"] == "Acme contact"
    assert len(body["token"]) >= 40
    assert body["expires_at"] is not None

    share = ClientShare.objects.get(pk=body["id"])
    assert share.token_hash == hashlib.sha256(body["token"].encode()).hexdigest()
    assert body["token"] not in share.token_hash
    assert share.expires_at is not None and share.expires_at > timezone.now()


def test_link_without_expiry_never_expires(
    auth_client: Callable[[User], APIClient],
    owner: User,
    org: Organization,
    project: Project,
) -> None:
    response = _create_share(auth_client(owner), org, project)

    assert response.status_code == 201
    assert response.json()["expires_at"] is None
    assert ClientShare.objects.get(pk=response.json()["id"]).expires_at is None


def test_auditors_and_outsiders_cannot_manage_links(
    auth_client: Callable[[User], APIClient],
    owner: User,
    org: Organization,
    project: Project,
) -> None:
    auditor = User.objects.create_user(
        email="auditor@example.com",
        full_name="Avery Auditor",
        password=PASSWORD,
    )
    Membership.objects.create(
        organization=org,
        user=auditor,
        role=Membership.Role.AUDITOR,
    )
    outsider = User.objects.create_user(
        email="outsider@example.com",
        full_name="Oscar Outsider",
        password=PASSWORD,
    )

    assert _create_share(auth_client(auditor), org, project).status_code == 403
    assert _create_share(auth_client(outsider), org, project).status_code == 404


def test_revoking_a_link_deletes_it(
    auth_client: Callable[[User], APIClient],
    owner: User,
    org: Organization,
    project: Project,
) -> None:
    share, token = _active_share(project, owner)
    client = auth_client(owner)

    response = client.delete(_share_urls(org, project)["detail"](share.pk))

    assert response.status_code == 204
    assert not ClientShare.objects.filter(pk=share.pk).exists()
    assert APIClient().get(reverse("portal-project", kwargs={"token": token})).status_code == 404


# --- Public client view ---------------------------------------------------------


def test_public_view_exposes_only_client_facing_fields(
    project: Project,
    finding: Finding,
    owner: User,
) -> None:
    _share, token = _active_share(project, owner)

    response = APIClient().get(reverse("portal-project", kwargs={"token": token}))

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Acme Web App"
    assert body["client_name"] == "Acme Corp"
    assert body["organization_name"] == "Acme Security"
    assert len(body["findings"]) == 1

    client_finding = body["findings"][0]
    assert client_finding["title"] == "Reflected XSS in search"
    assert client_finding["severity"] == Finding.Severity.HIGH
    for internal_field in (
        "assignee",
        "assignee_email",
        "created_by_name",
        "fingerprint",
        "source",
        "comment_count",
        "evidence_count",
    ):
        assert internal_field not in client_finding
    assert "Internal triage note." not in response.content.decode()

    assert response["Cache-Control"] == "private, no-store"
    assert response["Referrer-Policy"] == "no-referrer"
    assert "noindex" in response["X-Robots-Tag"]


def test_unknown_and_expired_tokens_are_indistinguishable(
    project: Project,
    owner: User,
) -> None:
    _expired, expired_token = _active_share(
        project,
        owner,
        expires_at=timezone.now() - timedelta(minutes=1),
    )

    unknown = APIClient().get(reverse("portal-project", kwargs={"token": generate_token()}))
    expired = APIClient().get(reverse("portal-project", kwargs={"token": expired_token}))

    assert unknown.status_code == expired.status_code == 404
    assert unknown.json() == expired.json()


def test_public_access_is_counted(
    project: Project,
    owner: User,
) -> None:
    share, token = _active_share(project, owner)
    client = APIClient()

    client.get(reverse("portal-project", kwargs={"token": token}))
    client.get(reverse("portal-project", kwargs={"token": token}))

    share.refresh_from_db()
    assert share.access_count == 2
    assert share.last_accessed_at is not None


def test_public_report_downloads_the_pdf(
    project: Project,
    finding: Finding,
    owner: User,
) -> None:
    _share, token = _active_share(project, owner)

    response = APIClient().get(reverse("portal-report", kwargs={"token": token}))

    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")
    text = "\n".join(
        page.extract_text() or "" for page in PdfReader(BytesIO(response.content)).pages
    )
    assert finding.title in text


def test_public_endpoints_reject_writes(
    project: Project,
    owner: User,
) -> None:
    _share, token = _active_share(project, owner)

    response = APIClient().post(reverse("portal-project", kwargs={"token": token}), {})

    assert response.status_code == 405
