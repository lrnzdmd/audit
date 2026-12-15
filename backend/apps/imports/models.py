import uuid
from typing import Any

from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver

from apps.projects.models import Project


def scan_import_upload_path(instance: ScanImport, filename: str) -> str:
    """Store uploaded scanner JSON under an unguessable UUID path."""
    del instance, filename
    return f"imports/{uuid.uuid4().hex}.json"


class ScanImport(models.Model):
    """Background import job for an automated security scanner report."""

    class Tool(models.TextChoices):
        PIP_AUDIT = "pip_audit", "pip-audit"
        NPM_AUDIT = "npm_audit", "npm audit"
        BANDIT = "bandit", "Bandit"
        SEMGREP = "semgrep", "Semgrep"
        NUCLEI = "nuclei", "nuclei"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        DONE = "done", "Completed"
        FAILED = "failed", "Failed"

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name="scan_imports",
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="scan_imports",
    )
    tool = models.CharField(max_length=20, choices=Tool.choices)
    file = models.FileField(upload_to=scan_import_upload_path)
    original_filename = models.CharField(max_length=200)
    file_size = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    progress = models.PositiveSmallIntegerField(default=0)
    created_count = models.PositiveIntegerField(default=0)
    updated_count = models.PositiveIntegerField(default=0)
    unchanged_count = models.PositiveIntegerField(default=0)
    missing_count = models.PositiveIntegerField(default=0)
    missing_finding_ids = models.JSONField(default=list, blank=True)
    error_message = models.CharField(max_length=500, blank=True, default="")
    celery_task_id = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.tool} import #{self.pk} ({self.status})"


@receiver(post_delete, sender=ScanImport)
def _delete_scan_file_on_row_delete(
    sender: type[ScanImport],
    instance: ScanImport,
    **_: Any,
) -> None:
    if instance.file and instance.file.name:
        instance.file.storage.delete(instance.file.name)
