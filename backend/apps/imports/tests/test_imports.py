import json
from collections.abc import Callable
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from pytest_django.fixtures import DjangoCaptureOnCommitCallbacks, Settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.activity.models import ActivityLog
from apps.findings.models import Finding
from apps.imports.models import ScanImport
from apps.organizations.models import Membership, Organization
from apps.projects.models import Project

PASSWORD = "correct-horse-battery-staple"
FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"

pytestmark = pytest.mark.django_db


@pytest.fixture
def make_user() -> Callable[..., User]:
    counter = 0

    def _make_user(**overrides: Any) -> User:
        nonlocal counter
        counter += 1
        fields: dict[str, Any] = {
            "email": f"importer{counter}@example.com",
            "full_name": f"Importer {counter}",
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
def setup_project(
    make_user: Callable[..., User],
) -> tuple[User, User, Organization, Project]:
    owner = make_user(email="owner@example.com")
    auditor = make_user(email="auditor@example.com")
    org = Organization.objects.create(name="Northstar")
    Membership.objects.create(organization=org, user=owner, role=Membership.Role.OWNER)
    Membership.objects.create(organization=org, user=auditor, role=Membership.Role.AUDITOR)
    project = Project.objects.create(
        organization=org,
        name="Backend Audit",
        client_name="Acme",
        created_by=owner,
    )
    return owner, auditor, org, project


def _upload_scan(
    client: APIClient,
    capture: DjangoCaptureOnCommitCallbacks,
    *,
    org_id: int,
    project_id: int,
    tool: str,
    payload: bytes,
    filename: str = "report.json",
) -> Any:
    url = reverse("scan-import-list", kwargs={"org_id": org_id, "project_id": project_id})
    file_obj = SimpleUploadedFile(filename, payload, content_type="application/json")
    with capture(execute=True):
        response = client.post(url, {"tool": tool, "file": file_obj}, format="multipart")
    return response


# --- pip-audit import, fingerprint deduplication & missing-finding detection ----


def test_pip_audit_import_deduplicates_updates_and_detects_disappeared_findings(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    _owner, auditor, org, project = setup_project
    client = auth_client(auditor)

    run1_bytes = (FIXTURES_DIR / "pip_audit_run1.json").read_bytes()
    resp1 = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=run1_bytes,
        filename="pip-audit-1.json",
    )
    assert resp1.status_code == 202
    job1 = ScanImport.objects.get(pk=resp1.json()["id"])
    assert job1.status == ScanImport.Status.DONE
    assert job1.progress == 100
    assert (job1.created_count, job1.updated_count, job1.unchanged_count, job1.missing_count) == (
        2,
        0,
        0,
        0,
    )

    django_finding = Finding.objects.get(project=project, affected_component="Django==4.2.0")
    requests_finding = Finding.objects.get(project=project, affected_component="requests==2.25.0")
    initial_last_seen = requests_finding.last_seen

    # Re-importing the exact same file yields 0 created, 0 updated, 2 unchanged
    resp_same = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=run1_bytes,
    )
    job_same = ScanImport.objects.get(pk=resp_same.json()["id"])
    assert (
        job_same.created_count,
        job_same.updated_count,
        job_same.unchanged_count,
        job_same.missing_count,
    ) == (0, 0, 2, 0)

    # Run 2: Django fixed (disappears -> missing=1), requests bumped 2.25.0 -> 2.25.1
    # (same CVE even though primary ID switched PYSEC -> GHSA -> updated=1, no dup!),
    # urllib3 newly added (created=1).
    run2_bytes = (FIXTURES_DIR / "pip_audit_run2.json").read_bytes()
    resp2 = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=run2_bytes,
        filename="pip-audit-2.json",
    )
    assert resp2.status_code == 202
    job2 = ScanImport.objects.get(pk=resp2.json()["id"])
    assert job2.status == ScanImport.Status.DONE
    assert (job2.created_count, job2.updated_count, job2.unchanged_count, job2.missing_count) == (
        1,
        1,
        0,
        1,
    )
    assert job2.missing_finding_ids == [django_finding.id]
    assert Finding.objects.filter(project=project, source=Finding.Source.PIP_AUDIT).count() == 3

    requests_finding.refresh_from_db()
    assert requests_finding.affected_component == "requests==2.25.1"
    assert requests_finding.last_seen >= initial_last_seen


def test_reimport_preserves_false_positive_and_reopens_fixed_regressions(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)
    run1_bytes = (FIXTURES_DIR / "pip_audit_run1.json").read_bytes()

    _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=run1_bytes,
    )

    django_finding = Finding.objects.get(project=project, affected_component="Django==4.2.0")
    requests_finding = Finding.objects.get(project=project, affected_component="requests==2.25.0")

    # Triage one as false_positive (must stay false_positive) and one as fixed (must reopen!)
    django_finding.status = Finding.Status.FALSE_POSITIVE
    django_finding.save(update_fields=["status"])
    requests_finding.status = Finding.Status.FIXED
    requests_finding.save(update_fields=["status"])

    resp = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=run1_bytes,
    )
    job = ScanImport.objects.get(pk=resp.json()["id"])
    assert job.updated_count == 1
    assert job.unchanged_count == 1

    django_finding.refresh_from_db()
    requests_finding.refresh_from_db()
    assert django_finding.status == Finding.Status.FALSE_POSITIVE
    assert requests_finding.status == Finding.Status.OPEN


# --- npm audit v7+ and v6 formats -----------------------------------------------


def test_npm_audit_v7_skips_transitive_wrappers_and_computes_cvss_server_side(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)

    npm_bytes = (FIXTURES_DIR / "npm_audit_v7.json").read_bytes()
    resp = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.NPM_AUDIT,
        payload=npm_bytes,
        filename="npm-audit.json",
    )
    assert resp.status_code == 202
    job = ScanImport.objects.get(pk=resp.json()["id"])
    assert job.status == ScanImport.Status.DONE
    # @babel/core only had string `via: ["semver"]`, so only lodash and semver are created.
    assert job.created_count == 2

    lodash = Finding.objects.get(project=project, affected_component="lodash@<4.17.21")
    assert lodash.severity == Finding.Severity.HIGH
    assert lodash.cvss_score == Decimal("7.2")
    assert lodash.category == Finding.Category.A06_VULNERABLE_COMPONENTS


def test_npm_audit_v6_legacy_advisories_format(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)
    v6_payload = json.dumps(
        {
            "advisories": {
                "1065": {
                    "id": 1065,
                    "module_name": "minimist",
                    "title": "Prototype Pollution",
                    "severity": "low",
                    "vulnerable_versions": "<0.2.1",
                    "patched_versions": ">=0.2.1 <1.0.0 || >=1.2.3",
                    "cves": ["CVE-2020-7598"],
                    "url": "https://npmjs.com/advisories/1065",
                    "overview": "minimist prior to 0.2.1 allows prototype pollution.",
                }
            }
        }
    ).encode("utf-8")

    resp = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.NPM_AUDIT,
        payload=v6_payload,
    )
    job = ScanImport.objects.get(pk=resp.json()["id"])
    assert job.status == ScanImport.Status.DONE
    assert job.created_count == 1
    assert Finding.objects.filter(project=project, title__icontains="CVE-2020-7598").exists()


# --- Parser safety bounds (depth, size, malformed JSON) & worker resilience -----


@pytest.mark.parametrize(
    ("tool", "bad_payload", "expected_error_substring"),
    [
        (ScanImport.Tool.PIP_AUDIT, ("[" * 60 + "]" * 60).encode("utf-8"), "nesting depth"),
        (ScanImport.Tool.PIP_AUDIT, b"{not-valid-json", "not valid JSON"),
        (ScanImport.Tool.PIP_AUDIT, b"\x00\x01binary", "NUL"),
        (
            ScanImport.Tool.PIP_AUDIT,
            b'{"vulnerabilities": {}}',
            "Invalid pip-audit report",
        ),
        (
            ScanImport.Tool.NPM_AUDIT,
            b'{"dependencies": []}',
            "Invalid npm audit report",
        ),
    ],
    ids=["excessive-depth", "syntax-error", "nul-bytes", "wrong-tool-pip", "wrong-tool-npm"],
)
def test_malformed_or_deep_json_marks_import_failed_without_crashing_worker(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
    tool: str,
    bad_payload: bytes,
    expected_error_substring: str,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)

    resp = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=tool,
        payload=bad_payload,
    )
    assert resp.status_code == 202
    job = ScanImport.objects.get(pk=resp.json()["id"])
    assert job.status == ScanImport.Status.FAILED
    assert expected_error_substring in job.error_message
    assert not Finding.objects.filter(project=project).exists()
    assert ActivityLog.objects.filter(verb="import.failed").exists()


def test_oversized_scan_upload_is_rejected_upfront(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    settings: Settings,
) -> None:
    settings.SCAN_IMPORT_MAX_BYTES = 512
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)
    url = reverse("scan-import-list", kwargs={"org_id": org.id, "project_id": project.id})

    oversized = SimpleUploadedFile("huge.json", b" " * 1024, content_type="application/json")
    resp = client.post(
        url,
        {"tool": ScanImport.Tool.PIP_AUDIT, "file": oversized},
        format="multipart",
    )
    assert resp.status_code == 400
    assert "file" in resp.json()


# --- Cross-tenant / cross-project isolation & delete permissions ----------------


def test_cross_org_and_cross_project_isolation_on_imports(
    setup_project: tuple[User, User, Organization, Project],
    make_user: Callable[..., User],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, auditor, org, project = setup_project
    other_project = Project.objects.create(
        organization=org,
        name="Other Project",
        client_name="Acme",
        created_by=owner,
    )

    owner_client = auth_client(owner)
    resp = _upload_scan(
        owner_client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.PIP_AUDIT,
        payload=b'{"dependencies": []}',
    )
    job_id = resp.json()["id"]
    stored_path = Path(ScanImport.objects.get(pk=job_id).file.path)
    assert stored_path.is_file()

    # Outsider from another tenant gets 404 on list, create, detail, delete
    outsider = make_user(email="outsider@other.example")
    other_org = Organization.objects.create(name="Tenant B")
    Membership.objects.create(organization=other_org, user=outsider, role=Membership.Role.OWNER)
    outsider_client = auth_client(outsider)

    list_url = reverse("scan-import-list", kwargs={"org_id": org.id, "project_id": project.id})
    detail_url = reverse(
        "scan-import-detail",
        kwargs={"org_id": org.id, "project_id": project.id, "pk": job_id},
    )
    assert outsider_client.get(list_url).status_code == 404
    assert outsider_client.post(list_url, {}, format="multipart").status_code == 404
    assert outsider_client.get(detail_url).status_code == 404
    assert outsider_client.delete(detail_url).status_code == 404

    # Cross-project IDOR within same org gets 404
    cross_proj_url = reverse(
        "scan-import-detail",
        kwargs={"org_id": org.id, "project_id": other_project.id, "pk": job_id},
    )
    assert owner_client.get(cross_proj_url).status_code == 404

    # Auditor cannot delete import record; Owner can (and file is unlinked)
    auditor_client = auth_client(auditor)
    assert auditor_client.delete(detail_url).status_code == 403
    assert owner_client.delete(detail_url).status_code == 204
    assert not stored_path.exists()


# --- Bandit / Semgrep / nuclei imports ------------------------------------------


def test_bandit_semgrep_and_nuclei_imports_create_and_deduplicate_findings(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)

    bandit_payload = json.dumps(
        {
            "results": [
                {
                    "test_id": "B608",
                    "test_name": "hardcoded_sql_expressions",
                    "issue_text": "Possible SQL injection.",
                    "filename": "./src/db.py",
                    "line_number": 10,
                    "issue_severity": "high",
                    "issue_confidence": "HIGH",
                    "issue_cwe": {"id": 89},
                }
            ]
        }
    ).encode()
    semgrep_payload = json.dumps(
        {
            "results": [
                {
                    "check_id": "python.xss",
                    "path": "src/views.py",
                    "start": {"line": 3},
                    "extra": {
                        "message": "Reflected XSS.",
                        "severity": "warning",
                        "metadata": {"cwe": ["CWE-79"]},
                    },
                }
            ]
        }
    ).encode()
    nuclei_payload = json.dumps(
        {
            "template-id": "tech-detect",
            "info": {
                "name": "Technology detection",
                "severity": "info",
                "classification": {"cwe-id": ["CWE-200"]},
            },
            "matched-at": "https://app.example.test/login?next=/admin",
        }
    ).encode()

    cases = [
        (ScanImport.Tool.BANDIT, bandit_payload, Finding.Severity.HIGH),
        (ScanImport.Tool.SEMGREP, semgrep_payload, Finding.Severity.MEDIUM),
        (ScanImport.Tool.NUCLEI, nuclei_payload, Finding.Severity.INFO),
    ]
    for tool, payload, expected_severity in cases:
        response = _upload_scan(
            client,
            django_capture_on_commit_callbacks,
            org_id=org.id,
            project_id=project.id,
            tool=tool,
            payload=payload,
            filename=f"{tool}.json",
        )
        assert response.status_code == 202
        job = ScanImport.objects.get(pk=response.json()["id"])
        assert job.status == ScanImport.Status.DONE
        assert job.created_count == 1
        finding = Finding.objects.get(project=project, source=tool)
        assert finding.severity == expected_severity

    # Re-importing every report is idempotent and keeps fingerprints stable.
    for tool, payload, _severity in cases:
        response = _upload_scan(
            client,
            django_capture_on_commit_callbacks,
            org_id=org.id,
            project_id=project.id,
            tool=tool,
            payload=payload,
            filename=f"{tool}-again.json",
        )
        job = ScanImport.objects.get(pk=response.json()["id"])
        assert (job.created_count, job.updated_count, job.unchanged_count) == (0, 0, 1)

    assert Finding.objects.filter(project=project).count() == 3
    assert ActivityLog.objects.filter(verb="import.completed").count() == 6


def test_nuclei_jsonl_upload_is_supported(
    setup_project: tuple[User, User, Organization, Project],
    auth_client: Callable[[User], APIClient],
    django_capture_on_commit_callbacks: DjangoCaptureOnCommitCallbacks,
) -> None:
    owner, _auditor, org, project = setup_project
    client = auth_client(owner)
    jsonl_payload = (
        b'{"template-id":"exposed-panel","info":{"name":"Exposed panel",'
        b'"severity":"medium"},"matched-at":"https://app.example.test/admin"}\n'
    )
    response = _upload_scan(
        client,
        django_capture_on_commit_callbacks,
        org_id=org.id,
        project_id=project.id,
        tool=ScanImport.Tool.NUCLEI,
        payload=jsonl_payload,
        filename="nuclei.jsonl",
    )
    assert response.status_code == 202
    job = ScanImport.objects.get(pk=response.json()["id"])
    assert job.status == ScanImport.Status.DONE
    assert job.created_count == 1
