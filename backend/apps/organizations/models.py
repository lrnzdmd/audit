from typing import Any

from django.conf import settings
from django.db import models
from django.utils.text import slugify


def generate_unique_slug(name: str, *, exclude_pk: int | None = None) -> str:
    """Derive a unique, lowercase URL slug from an organization name."""
    base = slugify(name)[:70] or "org"
    queryset = Organization.objects.all()
    if exclude_pk is not None:
        queryset = queryset.exclude(pk=exclude_pk)

    candidate = base
    suffix = 2
    while queryset.filter(slug=candidate).exists():
        suffix_str = f"-{suffix}"
        candidate = f"{base[: 80 - len(suffix_str)]}{suffix_str}"
        suffix += 1
    return candidate


class Organization(models.Model):
    """Tenant boundary for audit projects, findings, imports, and reports."""

    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return self.name

    def save(self, *args: Any, **kwargs: Any) -> None:
        self.name = self.name.strip()
        if not self.slug:
            self.slug = generate_unique_slug(self.name, exclude_pk=self.pk)
        else:
            self.slug = self.slug.strip().lower()
        super().save(*args, **kwargs)


class Membership(models.Model):
    """Links a user to an organization with a specific role."""

    class Role(models.TextChoices):
        OWNER = "owner", "Owner"
        AUDITOR = "auditor", "Auditor"

    organization = models.ForeignKey(
        Organization,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="memberships",
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.AUDITOR)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=("organization", "user"),
                name="unique_org_membership",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} in {self.organization_id} ({self.role})"
