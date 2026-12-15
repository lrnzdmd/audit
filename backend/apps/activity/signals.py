"""Centralized model signals feeding `record_activity` without polluting views."""

from typing import Any

from django.db.models.signals import post_delete, post_save, pre_delete, pre_save
from django.dispatch import receiver

from apps.findings.models import Comment, Evidence, Finding
from apps.imports.models import ScanImport
from apps.organizations.models import Membership, Organization
from apps.projects.models import Project

from .context import (
    get_current_actor,
    is_activity_suppressed,
    is_finding_deleting,
    is_org_deleting,
    is_project_deleting,
    mark_deleting_finding,
    mark_deleting_org,
    mark_deleting_project,
)
from .services import compute_field_diff, record_activity

# --- Cascade-delete guards ------------------------------------------------------


@receiver(pre_delete, sender=Organization)
def _before_org_delete(sender: type[Organization], instance: Organization, **_: Any) -> None:
    if instance.pk:
        mark_deleting_org(instance.pk, active=True)


@receiver(post_delete, sender=Organization)
def _after_org_delete(sender: type[Organization], instance: Organization, **_: Any) -> None:
    if instance.pk:
        mark_deleting_org(instance.pk, active=False)


@receiver(pre_delete, sender=Project)
def _before_project_delete(sender: type[Project], instance: Project, **_: Any) -> None:
    if instance.pk:
        mark_deleting_project(instance.pk, active=True)


@receiver(post_delete, sender=Project)
def _after_project_delete(sender: type[Project], instance: Project, **_: Any) -> None:
    if instance.pk:
        mark_deleting_project(instance.pk, active=False)
        if not is_activity_suppressed() and not is_org_deleting(instance.organization_id):
            record_activity(
                organization=instance.organization_id,
                verb="project.deleted",
                target_type="project",
                target_label=instance.name,
            )


@receiver(pre_delete, sender=Finding)
def _before_finding_delete(sender: type[Finding], instance: Finding, **_: Any) -> None:
    if instance.pk:
        mark_deleting_finding(instance.pk, active=True)


@receiver(post_delete, sender=Finding)
def _after_finding_delete(sender: type[Finding], instance: Finding, **_: Any) -> None:
    if instance.pk:
        mark_deleting_finding(instance.pk, active=False)
        if (
            not is_activity_suppressed()
            and not is_project_deleting(instance.project_id)
            and not is_org_deleting(instance.project.organization_id)
        ):
            record_activity(
                organization=instance.project.organization_id,
                project=instance.project_id,
                verb="finding.deleted",
                target_type="finding",
                target_label=instance.title,
                changes={"severity": instance.severity, "status": instance.status},
            )


# --- Membership signals ---------------------------------------------------------


@receiver(pre_save, sender=Membership)
def _capture_membership_before(sender: type[Membership], instance: Membership, **_: Any) -> None:
    if is_activity_suppressed() or not instance.pk:
        return
    prev = Membership.objects.filter(pk=instance.pk).values("role").first()
    if prev is not None:
        instance._pre_activity_snapshot = prev  # type: ignore[attr-defined]


@receiver(post_save, sender=Membership)
def _log_membership_save(
    sender: type[Membership],
    instance: Membership,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed():
        return
    if created:
        record_activity(
            organization=instance.organization_id,
            verb="member.added",
            target=instance,
            target_type="membership",
            target_label=instance.user.email,
            changes={"role": instance.role},
        )
        return
    before: dict[str, Any] | None = getattr(instance, "_pre_activity_snapshot", None)
    if before:
        diff = compute_field_diff(before, {"role": instance.role})
        if diff:
            record_activity(
                organization=instance.organization_id,
                verb="member.role_changed",
                target=instance,
                target_type="membership",
                target_label=instance.user.email,
                changes=diff,
            )


@receiver(post_delete, sender=Membership)
def _log_membership_delete(sender: type[Membership], instance: Membership, **_: Any) -> None:
    if is_activity_suppressed() or is_org_deleting(instance.organization_id):
        return
    record_activity(
        organization=instance.organization_id,
        verb="member.removed",
        target_type="membership",
        target_label=instance.user.email,
        changes={"role": instance.role},
    )


# --- Project signals ------------------------------------------------------------


def _project_snapshot(proj: Project) -> dict[str, Any]:
    return {
        "name": proj.name,
        "client_name": proj.client_name,
        "status": proj.status,
    }


@receiver(pre_save, sender=Project)
def _capture_project_before(sender: type[Project], instance: Project, **_: Any) -> None:
    if is_activity_suppressed() or not instance.pk:
        return
    prev = Project.objects.filter(pk=instance.pk).first()
    if prev is not None:
        instance._pre_activity_snapshot = _project_snapshot(prev)  # type: ignore[attr-defined]


@receiver(post_save, sender=Project)
def _log_project_save(
    sender: type[Project],
    instance: Project,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed():
        return
    actor = get_current_actor() or instance.created_by
    if created:
        record_activity(
            organization=instance.organization_id,
            project=instance,
            actor=actor,
            verb="project.created",
            target=instance,
            target_type="project",
            target_label=instance.name,
            changes={"status": instance.status, "client_name": instance.client_name},
        )
        return
    before: dict[str, Any] | None = getattr(instance, "_pre_activity_snapshot", None)
    if before:
        diff = compute_field_diff(before, _project_snapshot(instance))
        if diff:
            record_activity(
                organization=instance.organization_id,
                project=instance,
                actor=actor,
                verb="project.updated",
                target=instance,
                target_type="project",
                target_label=instance.name,
                changes=diff,
            )


# --- Finding, Comment & Evidence signals ----------------------------------------


def _finding_snapshot(finding: Finding) -> dict[str, Any]:
    return {
        "title": finding.title,
        "severity": finding.severity,
        "status": finding.status,
        "assignee_id": finding.assignee_id,
        "cvss_score": float(finding.cvss_score) if finding.cvss_score is not None else None,
    }


@receiver(pre_save, sender=Finding)
def _capture_finding_before(sender: type[Finding], instance: Finding, **_: Any) -> None:
    if is_activity_suppressed() or not instance.pk:
        return
    prev = Finding.objects.filter(pk=instance.pk).first()
    if prev is not None:
        instance._pre_activity_snapshot = _finding_snapshot(prev)  # type: ignore[attr-defined]


@receiver(post_save, sender=Finding)
def _log_finding_save(
    sender: type[Finding],
    instance: Finding,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed():
        return
    actor = get_current_actor() or instance.created_by
    org_id = instance.project.organization_id
    if created:
        record_activity(
            organization=org_id,
            project=instance.project_id,
            actor=actor,
            verb="finding.created",
            target=instance,
            target_type="finding",
            target_label=instance.title,
            changes={"severity": instance.severity, "status": instance.status},
        )
        return
    before: dict[str, Any] | None = getattr(instance, "_pre_activity_snapshot", None)
    if before:
        diff = compute_field_diff(before, _finding_snapshot(instance))
        if diff:
            only_status_changed = "status" in diff and len(diff) == 1
            verb = "finding.status_changed" if only_status_changed else "finding.updated"
            record_activity(
                organization=org_id,
                project=instance.project_id,
                actor=actor,
                verb=verb,
                target=instance,
                target_type="finding",
                target_label=instance.title,
                changes=diff,
            )


@receiver(post_save, sender=Comment)
def _log_comment_created(
    sender: type[Comment],
    instance: Comment,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed() or not created:
        return
    finding = instance.finding
    record_activity(
        organization=finding.project.organization_id,
        project=finding.project_id,
        actor=get_current_actor() or instance.author,
        verb="comment.created",
        target=finding,
        target_type="finding",
        target_label=finding.title,
    )


@receiver(post_save, sender=Evidence)
def _log_evidence_added(
    sender: type[Evidence],
    instance: Evidence,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed() or not created:
        return
    finding = instance.finding
    record_activity(
        organization=finding.project.organization_id,
        project=finding.project_id,
        actor=get_current_actor() or instance.uploaded_by,
        verb="evidence.added",
        target=finding,
        target_type="evidence",
        target_label=instance.title,
        changes={"kind": instance.kind, "finding_title": finding.title},
    )


# --- Scanner import signals -----------------------------------------------------


@receiver(pre_save, sender=ScanImport)
def _capture_scan_import_before(
    sender: type[ScanImport],
    instance: ScanImport,
    **_: Any,
) -> None:
    if is_activity_suppressed() or not instance.pk:
        return
    prev = ScanImport.objects.filter(pk=instance.pk).values("status").first()
    if prev is not None:
        instance._pre_activity_snapshot = prev  # type: ignore[attr-defined]


@receiver(post_save, sender=ScanImport)
def _log_scan_import_result(
    sender: type[ScanImport],
    instance: ScanImport,
    created: bool,
    **_: Any,
) -> None:
    if is_activity_suppressed() or created:
        return
    before: dict[str, Any] | None = getattr(instance, "_pre_activity_snapshot", None)
    previous_status = before.get("status") if before else None
    if previous_status == instance.status:
        return
    verb_map: dict[str, str] = {
        ScanImport.Status.DONE: "import.completed",
        ScanImport.Status.FAILED: "import.failed",
    }
    verb = verb_map.get(instance.status)
    if verb is None:
        return
    record_activity(
        organization=instance.project.organization_id,
        project=instance.project_id,
        actor=get_current_actor() or instance.uploaded_by,
        verb=verb,
        target=instance,
        target_type="import",
        target_label=instance.original_filename,
        changes={
            "tool": instance.tool,
            "status": instance.status,
            "created_count": instance.created_count,
            "updated_count": instance.updated_count,
            "missing_count": instance.missing_count,
            "error_message": instance.error_message,
        },
    )


@receiver(post_delete, sender=Evidence)
def _log_evidence_deleted(sender: type[Evidence], instance: Evidence, **_: Any) -> None:
    if is_activity_suppressed() or is_finding_deleting(instance.finding_id):
        return
    finding = instance.finding
    if is_project_deleting(finding.project_id) or is_org_deleting(finding.project.organization_id):
        return
    record_activity(
        organization=finding.project.organization_id,
        project=finding.project_id,
        verb="evidence.deleted",
        target=finding,
        target_type="evidence",
        target_label=instance.title,
    )
