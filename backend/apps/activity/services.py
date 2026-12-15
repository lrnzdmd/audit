"""Single centralized writer for `ActivityLog` entries."""

from typing import Any

from django.contrib.contenttypes.models import ContentType
from django.db.models import Model

from apps.accounts.models import User
from apps.organizations.models import Organization
from apps.projects.models import Project

from .context import get_current_actor, is_org_deleting
from .models import ActivityLog


def compute_field_diff(
    before: dict[str, Any],
    after: dict[str, Any],
) -> dict[str, dict[str, Any]]:
    """Build `{field: {'from': old, 'to': new}}` for fields that actually changed."""
    diff: dict[str, dict[str, Any]] = {}
    for field, new_val in after.items():
        old_val = before.get(field)
        if old_val != new_val:
            diff[field] = {"from": old_val, "to": new_val}
    return diff


def record_activity(
    *,
    organization: Organization | int,
    verb: str,
    target_type: str,
    target_label: str,
    actor: User | None = None,
    project: Project | int | None = None,
    target: Model | None = None,
    changes: dict[str, Any] | None = None,
) -> ActivityLog | None:
    """Persist an `ActivityLog` entry. All audit logging flows through this function."""
    org_id = organization.pk if isinstance(organization, Organization) else organization
    if is_org_deleting(org_id):
        return None

    resolved_actor = actor if actor is not None else get_current_actor()
    project_id = project.pk if isinstance(project, Project) else project

    content_type: ContentType | None = None
    target_pk: int | None = None
    if target is not None and target.pk is not None:
        content_type = ContentType.objects.get_for_model(target.__class__)
        target_pk = int(target.pk)

    return ActivityLog.objects.create(
        organization_id=org_id,
        project_id=project_id,
        actor=resolved_actor,
        verb=verb,
        content_type=content_type,
        target_id=target_pk,
        target_type=target_type[:40],
        target_label=target_label[:200],
        changes=changes or {},
    )
