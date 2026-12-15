import uuid
from pathlib import PurePosixPath
from typing import Any

from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver
from django.utils import timezone

from apps.projects.models import Project

from .cvss import calculate_cvss_v31_base_score


class Finding(models.Model):
    """A security issue discovered during an audit project."""

    class Severity(models.TextChoices):
        CRITICAL = "critical", "Critical"
        HIGH = "high", "High"
        MEDIUM = "medium", "Medium"
        LOW = "low", "Low"
        INFO = "info", "Info"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_PROGRESS = "in_progress", "In progress"
        FIXED = "fixed", "Fixed"
        VERIFIED = "verified", "Verified"
        CLOSED = "closed", "Closed"
        ACCEPTED_RISK = "accepted_risk", "Accepted risk"
        FALSE_POSITIVE = "false_positive", "False positive"

    class Category(models.TextChoices):
        A01_BROKEN_ACCESS_CONTROL = "a01_broken_access_control", "A01: Broken Access Control"
        A02_CRYPTOGRAPHIC_FAILURES = "a02_cryptographic_failures", "A02: Cryptographic Failures"
        A03_INJECTION = "a03_injection", "A03: Injection"
        A04_INSECURE_DESIGN = "a04_insecure_design", "A04: Insecure Design"
        A05_SECURITY_MISCONFIGURATION = (
            "a05_security_misconfiguration",
            "A05: Security Misconfiguration",
        )
        A06_VULNERABLE_COMPONENTS = (
            "a06_vulnerable_components",
            "A06: Vulnerable & Outdated Components",
        )
        A07_AUTH_FAILURES = "a07_auth_failures", "A07: Identification & Authentication Failures"
        A08_INTEGRITY_FAILURES = (
            "a08_integrity_failures",
            "A08: Software & Data Integrity Failures",
        )
        A09_LOGGING_FAILURES = (
            "a09_logging_failures",
            "A09: Security Logging & Monitoring Failures",
        )
        A10_SSRF = "a10_ssrf", "A10: Server-Side Request Forgery (SSRF)"
        OTHER = "other", "Other"

    class Source(models.TextChoices):
        MANUAL = "manual", "Manual"
        PIP_AUDIT = "pip_audit", "pip-audit"
        NPM_AUDIT = "npm_audit", "npm audit"
        BANDIT = "bandit", "Bandit"
        SEMGREP = "semgrep", "Semgrep"
        NUCLEI = "nuclei", "nuclei"

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name="findings",
    )
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    severity = models.CharField(
        max_length=16,
        choices=Severity.choices,
        default=Severity.MEDIUM,
    )
    cvss_vector = models.CharField(max_length=128, blank=True, default="")
    cvss_score = models.DecimalField(
        max_digits=3,
        decimal_places=1,
        null=True,
        blank=True,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.OPEN,
    )
    category = models.CharField(
        max_length=40,
        choices=Category.choices,
        default=Category.OTHER,
    )
    affected_component = models.CharField(max_length=255, blank=True, default="")
    recommendation = models.TextField(blank=True, default="")
    fingerprint = models.CharField(max_length=64, blank=True, default="", db_index=True)
    source = models.CharField(
        max_length=20,
        choices=Source.choices,
        default=Source.MANUAL,
    )
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_findings",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_findings",
    )
    first_seen = models.DateTimeField(default=timezone.now)
    last_seen = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["project", "status"]),
            models.Index(fields=["project", "severity"]),
            models.Index(fields=["project", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"[{self.severity.upper()}] {self.title}"

    def save(self, *args: Any, **kwargs: Any) -> None:
        self.title = self.title.strip()
        self.cvss_vector = self.cvss_vector.strip()
        self.affected_component = self.affected_component.strip()
        # Authoritative server-side CVSS computation on every save.
        if self.cvss_vector:
            self.cvss_score = calculate_cvss_v31_base_score(self.cvss_vector)
        else:
            self.cvss_score = None
        super().save(*args, **kwargs)


ALLOWED_TRANSITIONS: dict[str, tuple[str, ...]] = {
    Finding.Status.OPEN: (
        Finding.Status.IN_PROGRESS,
        Finding.Status.FIXED,
        Finding.Status.ACCEPTED_RISK,
        Finding.Status.FALSE_POSITIVE,
    ),
    Finding.Status.IN_PROGRESS: (
        Finding.Status.OPEN,
        Finding.Status.FIXED,
        Finding.Status.ACCEPTED_RISK,
        Finding.Status.FALSE_POSITIVE,
    ),
    Finding.Status.FIXED: (
        Finding.Status.VERIFIED,
        Finding.Status.IN_PROGRESS,
        Finding.Status.OPEN,
    ),
    Finding.Status.VERIFIED: (
        Finding.Status.CLOSED,
        Finding.Status.IN_PROGRESS,
        Finding.Status.OPEN,
    ),
    Finding.Status.CLOSED: (Finding.Status.OPEN,),
    Finding.Status.ACCEPTED_RISK: (
        Finding.Status.OPEN,
        Finding.Status.IN_PROGRESS,
    ),
    Finding.Status.FALSE_POSITIVE: (Finding.Status.OPEN,),
}


def allowed_transitions_for(current_status: str) -> list[str]:
    """Return the ordered list of statuses a finding can transition to."""
    return list(ALLOWED_TRANSITIONS.get(current_status, ()))


class Comment(models.Model):
    """Markdown discussion comment attached to a finding."""

    finding = models.ForeignKey(
        Finding,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="finding_comments",
    )
    body = models.TextField(max_length=10000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"Comment #{self.pk} on finding #{self.finding_id}"


def evidence_upload_path(instance: Evidence, filename: str) -> str:
    """Generate an unguessable storage path; never trust the client filename."""
    suffix = PurePosixPath(filename).suffix.lower()
    allowed_exts = {".png", ".jpg", ".gif", ".webp", ".pdf", ".json", ".txt"}
    safe_ext = suffix if suffix in allowed_exts else ".bin"
    return f"evidence/{uuid.uuid4().hex}{safe_ext}"


class Evidence(models.Model):
    """Proof attached to a finding: either a verified file or a text/HTTP snippet."""

    class Kind(models.TextChoices):
        FILE = "file", "File attachment"
        SNIPPET = "snippet", "Code / HTTP snippet"

    finding = models.ForeignKey(
        Finding,
        on_delete=models.CASCADE,
        related_name="evidence_items",
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="uploaded_evidence",
    )
    kind = models.CharField(max_length=16, choices=Kind.choices)
    title = models.CharField(max_length=150)
    file = models.FileField(upload_to=evidence_upload_path, blank=True, default="")
    original_filename = models.CharField(max_length=200, blank=True, default="")
    content_type = models.CharField(max_length=100, blank=True, default="")
    file_size = models.PositiveIntegerField(default=0)
    snippet = models.TextField(blank=True, default="", max_length=50000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.title} ({self.kind})"


@receiver(post_delete, sender=Evidence)
def _delete_evidence_file_on_row_delete(
    sender: type[Evidence], instance: Evidence, **_: Any
) -> None:
    if instance.file and instance.file.name:
        instance.file.storage.delete(instance.file.name)
