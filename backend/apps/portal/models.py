from django.conf import settings
from django.db import models

from apps.projects.models import Project


class ClientShare(models.Model):
    """A revocable, expiring read-only link to one project's client view.

    Only a SHA-256 hash of the token is stored: the plaintext token is shown
    once when the link is created.
    """

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name="client_shares",
    )
    label = models.CharField(max_length=120, blank=True, default="")
    token_hash = models.CharField(max_length=64, unique=True, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_client_shares",
    )
    expires_at = models.DateTimeField(null=True, blank=True)
    last_accessed_at = models.DateTimeField(null=True, blank=True)
    access_count = models.PositiveBigIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["project", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"Client share for {self.project_id}"
