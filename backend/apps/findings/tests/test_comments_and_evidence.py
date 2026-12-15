from collections.abc import Callable
from io import StringIO
from pathlib import Path
from typing import Any

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.urls import reverse
from pytest_django.fixtures import Settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.findings.models import Comment, Evidence, Finding
from apps.organizations.models import Membership, Organization
from apps.projects.models import Project

PASSWORD = "correct-horse-battery-staple"

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def make_user() -> Callable[..., User]:
    counter = 0

    def _make_user(**overrides: Any) -> User:
        nonlocal counter
        counter += 1
        fields: dict[str, Any] = {
            "email": f"tester{counter}@example.com",
            "full_name": f"Tester {counter}",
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
def setup_finding(
    make_user: Callable[..., User],
) -> tuple[User, User, User, Organization, Project, Finding]:
    owner = make_user(email="owner@example.com", full_name="Owner")
    auditor = make_user(email="auditor@example.com", full_name="Auditor")
    auditor2 = make_user(email="auditor2@example.com", full_name="Auditor Two")

    org = Organization.objects.create(name="Northstar")
    Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    Membership.objects.create(organization=org, user=auditor2, role=Membership.Role.AUDITOR)

    project = Project.objects.create(
        organization=org,
        name="Payments API",
        client_name="Acme",
        created_by=owner,
    )
    finding = Finding.objects.create(
        project=project,
        title="Broken Access Control",
        created_by=owner,
    )
    return owner, auditor, auditor2, org, project, finding


# --- Comments & permissions -----------------------------------------------------


def test_comment_lifecycle_and_author_vs_owner_permissions(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner, auditor, auditor2, org, project, finding = setup_finding
    list_url = reverse(
        "finding-comment-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
    )

    auditor_client = auth_client(auditor)
    created = auditor_client.post(
        list_url,
        {"body": "Reproduced with `curl -i` against **staging**."},
        format="json",
    )
    assert created.status_code == 201
    comment_id = created.json()["id"]
    assert created.json()["author_email"] == auditor.email

    # Finding detail reports comment_count = 1
    finding_detail = auditor_client.get(
        reverse(
            "finding-detail", kwargs={"org_id": org.id, "project_id": project.id, "pk": finding.id}
        )
    )
    assert finding_detail.json()["comment_count"] == 1

    detail_url = reverse(
        "finding-comment-detail",
        kwargs={
            "org_id": org.id,
            "project_id": project.id,
            "finding_id": finding.id,
            "pk": comment_id,
        },
    )

    # Author can edit their own comment
    edited = auditor_client.patch(detail_url, {"body": "Updated notes."}, format="json")
    assert edited.status_code == 200
    assert edited.json()["body"] == "Updated notes."

    # Another member (even owner) cannot edit someone else's comment
    owner_client = auth_client(owner)
    assert owner_client.patch(detail_url, {"body": "Forged"}, format="json").status_code == 403

    # A different auditor cannot delete someone else's comment
    auditor2_client = auth_client(auditor2)
    assert auditor2_client.delete(detail_url).status_code == 403

    # Organization owner CAN delete any comment for moderation
    assert owner_client.delete(detail_url).status_code == 204
    assert not Comment.objects.filter(pk=comment_id).exists()


# --- Evidence uploads, magic-byte inspection & download security ----------------


def test_valid_file_evidence_regenerates_filename_and_serves_safe_attachment(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    auth_client: Callable[[User], APIClient],
) -> None:
    _owner, auditor, _auditor2, org, project, finding = setup_finding
    client = auth_client(auditor)

    list_url = reverse(
        "finding-evidence-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
    )
    # Attempt path traversal + bogus content-type: server must sanitize display
    # name, verify real PNG magic bytes, and store under a random UUID filename.
    upload = SimpleUploadedFile(
        "../../etc/passwd.png",
        VALID_PNG,
        content_type="text/html",
    )
    resp = client.post(list_url, {"file": upload, "title": "Admin screenshot"}, format="multipart")
    assert resp.status_code == 201
    data = resp.json()
    assert data["kind"] == Evidence.Kind.FILE
    assert data["content_type"] == "image/png"
    assert data["original_filename"] == "passwd.png"
    assert data["file_size"] == len(VALID_PNG)
    assert data["download_url"] is not None

    evidence = Evidence.objects.get(pk=data["id"])
    assert evidence.file.name is not None
    assert "passwd" not in evidence.file.name
    assert evidence.file.name.startswith("evidence/")
    assert evidence.file.name.endswith(".png")
    stored_path = Path(evidence.file.path)
    assert stored_path.is_file()

    # Authenticated download enforces attachment + nosniff + sandbox CSP
    dl_resp = client.get(data["download_url"])
    assert dl_resp.status_code == 200
    assert b"".join(dl_resp.streaming_content) == VALID_PNG  # type: ignore[attr-defined]
    assert "attachment" in dl_resp["Content-Disposition"]
    assert "passwd.png" in dl_resp["Content-Disposition"]
    assert dl_resp["X-Content-Type-Options"] == "nosniff"
    assert "sandbox" in dl_resp["Content-Security-Policy"]
    assert dl_resp["Cache-Control"] == "private, no-store"

    # Deleting evidence removes the file from disk
    detail_url = reverse(
        "finding-evidence-detail",
        kwargs={
            "org_id": org.id,
            "project_id": project.id,
            "finding_id": finding.id,
            "pk": evidence.id,
        },
    )
    assert client.delete(detail_url).status_code == 204
    assert not stored_path.exists()


def test_snippet_evidence_and_mutual_exclusion_validation(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    auth_client: Callable[[User], APIClient],
) -> None:
    _owner, auditor, _auditor2, org, project, finding = setup_finding
    client = auth_client(auditor)
    list_url = reverse(
        "finding-evidence-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
    )

    # Empty submission rejected
    assert client.post(list_url, {}, format="json").status_code == 400
    # Snippet without title rejected
    assert client.post(list_url, {"snippet": "GET / HTTP/1.1"}, format="json").status_code == 400

    created = client.post(
        list_url,
        {"title": "HTTP request dump", "snippet": "GET /api/secret HTTP/1.1\nHost: acme.test"},
        format="json",
    )
    assert created.status_code == 201
    assert created.json()["kind"] == Evidence.Kind.SNIPPET
    assert created.json()["download_url"] is None


@pytest.mark.parametrize(
    ("filename", "payload", "declared_mime"),
    [
        (
            "xss.svg",
            b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
            "image/svg+xml",
        ),
        ("disguised.png", b"<!DOCTYPE html><script>alert(1)</script>", "image/png"),
        ("polyglot.pdf", b"<html><body>%PDF-1.4 fake</body></html>", "application/pdf"),
        ("xml-svg.txt", b'<?xml version="1.0"?><svg onload="alert(1)"></svg>', "text/plain"),
        ("binary.png", b"\x7fELF\x02\x01\x01\x00binary-executable", "image/png"),
        ("empty.txt", b"", "text/plain"),
    ],
    ids=["svg-xss", "html-as-png", "html-pdf-polyglot", "xml-svg", "elf-binary", "empty-file"],
)
def test_evidence_upload_rejects_dangerous_or_spoofed_files(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    auth_client: Callable[[User], APIClient],
    filename: str,
    payload: bytes,
    declared_mime: str,
) -> None:
    _owner, auditor, _auditor2, org, project, finding = setup_finding
    client = auth_client(auditor)
    list_url = reverse(
        "finding-evidence-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
    )

    bad_file = SimpleUploadedFile(filename, payload, content_type=declared_mime)
    resp = client.post(list_url, {"file": bad_file}, format="multipart")
    assert resp.status_code == 400
    assert "file" in resp.json()
    assert not Evidence.objects.exists()


def test_evidence_upload_enforces_max_size(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    auth_client: Callable[[User], APIClient],
    settings: Settings,
) -> None:
    settings.EVIDENCE_MAX_UPLOAD_BYTES = 1024
    _owner, auditor, _auditor2, org, project, finding = setup_finding
    client = auth_client(auditor)
    list_url = reverse(
        "finding-evidence-list",
        kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
    )

    oversized = SimpleUploadedFile("big.txt", b"A" * 2048, content_type="text/plain")
    resp = client.post(list_url, {"file": oversized}, format="multipart")
    assert resp.status_code == 400
    assert "file" in resp.json()


# --- Cross-tenant and cross-finding isolation (must return 404) -----------------


def test_outsider_and_cross_finding_access_receive_404_on_comments_and_evidence(
    setup_finding: tuple[User, User, User, Organization, Project, Finding],
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
) -> None:
    owner, auditor, _auditor2, org, project, finding = setup_finding
    other_finding = Finding.objects.create(project=project, title="Other Finding", created_by=owner)

    comment = Comment.objects.create(finding=finding, author=auditor, body="Private note")
    evidence = Evidence.objects.create(
        finding=finding,
        uploaded_by=auditor,
        kind=Evidence.Kind.FILE,
        title="Proof",
        file=SimpleUploadedFile("proof.png", VALID_PNG, content_type="image/png"),
        original_filename="proof.png",
        content_type="image/png",
        file_size=len(VALID_PNG),
    )

    outsider = make_user(email="outsider@other.example")
    other_org = Organization.objects.create(name="Other Tenant")
    Membership.objects.create(organization=other_org, user=outsider, role=Membership.Role.OWNER)
    outsider_client = auth_client(outsider)

    for url in (
        reverse(
            "finding-comment-list",
            kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
        ),
        reverse(
            "finding-comment-detail",
            kwargs={
                "org_id": org.id,
                "project_id": project.id,
                "finding_id": finding.id,
                "pk": comment.id,
            },
        ),
        reverse(
            "finding-evidence-list",
            kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
        ),
        reverse(
            "finding-evidence-detail",
            kwargs={
                "org_id": org.id,
                "project_id": project.id,
                "finding_id": finding.id,
                "pk": evidence.id,
            },
        ),
        reverse(
            "finding-evidence-download",
            kwargs={
                "org_id": org.id,
                "project_id": project.id,
                "finding_id": finding.id,
                "pk": evidence.id,
            },
        ),
    ):
        assert outsider_client.get(url).status_code in {404, 405}
        assert outsider_client.delete(url).status_code in {404, 405}
    # Specifically verify GET on list and download return 404 (not 405/403)
    assert (
        outsider_client.get(
            reverse(
                "finding-comment-list",
                kwargs={"org_id": org.id, "project_id": project.id, "finding_id": finding.id},
            )
        ).status_code
        == 404
    )
    assert (
        outsider_client.get(
            reverse(
                "finding-evidence-download",
                kwargs={
                    "org_id": org.id,
                    "project_id": project.id,
                    "finding_id": finding.id,
                    "pk": evidence.id,
                },
            )
        ).status_code
        == 404
    )

    # Cross-finding IDOR within same project -> 404
    member_client = auth_client(auditor)
    assert (
        member_client.patch(
            reverse(
                "finding-comment-detail",
                kwargs={
                    "org_id": org.id,
                    "project_id": project.id,
                    "finding_id": other_finding.id,
                    "pk": comment.id,
                },
            ),
            {"body": "Cross-finding"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        member_client.get(
            reverse(
                "finding-evidence-download",
                kwargs={
                    "org_id": org.id,
                    "project_id": project.id,
                    "finding_id": other_finding.id,
                    "pk": evidence.id,
                },
            )
        ).status_code
        == 404
    )


# --- Repeatable seed_demo command -----------------------------------------------


def test_seed_demo_is_idempotent() -> None:
    out1 = StringIO()
    call_command("seed_demo", "--superuser", stdout=out1)

    counts_after_first = (
        Organization.objects.count(),
        Project.objects.count(),
        Finding.objects.count(),
        Comment.objects.count(),
        Evidence.objects.count(),
    )
    assert counts_after_first == (2, 3, 5, 3, 2)
    assert User.objects.get(email="ada@demo.audit.local").is_superuser

    out2 = StringIO()
    call_command("seed_demo", "--superuser", stdout=out2)
    counts_after_second = (
        Organization.objects.count(),
        Project.objects.count(),
        Finding.objects.count(),
        Comment.objects.count(),
        Evidence.objects.count(),
    )
    assert counts_after_second == counts_after_first
