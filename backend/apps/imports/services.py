"""Reconciliation and deduplication engine for background scanner imports."""

import logging

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.findings.models import Finding

from .models import ScanImport
from .parsers import ParsedFinding, ScanParseError, load_bounded_json, parse_tool_payload

logger = logging.getLogger(__name__)

_REGRESSION_STATUSES = {
    Finding.Status.FIXED,
    Finding.Status.VERIFIED,
    Finding.Status.CLOSED,
}
_PRESERVED_TRIAGE_STATUSES = {
    Finding.Status.FALSE_POSITIVE,
    Finding.Status.ACCEPTED_RISK,
}
_ACTIVE_STATUSES = {
    Finding.Status.OPEN,
    Finding.Status.IN_PROGRESS,
}


def _deduplicate_parsed(items: list[ParsedFinding]) -> list[ParsedFinding]:
    seen: set[str] = set()
    unique: list[ParsedFinding] = []
    for item in items:
        if item.fingerprint not in seen:
            seen.add(item.fingerprint)
            unique.append(item)
    return unique


def execute_scan_import(scan_import_id: int) -> None:
    """Parse an uploaded scan file and reconcile findings by fingerprint.

    Errors are caught and recorded on the `ScanImport` row so malformed inputs
    never crash the Celery worker.
    """
    scan_import = (
        ScanImport.objects.select_related("project", "uploaded_by")
        .filter(pk=scan_import_id)
        .first()
    )
    if scan_import is None:
        logger.warning("ScanImport %s no longer exists; skipping.", scan_import_id)
        return

    now = timezone.now()
    scan_import.status = ScanImport.Status.RUNNING
    scan_import.progress = 10
    scan_import.started_at = now
    scan_import.error_message = ""
    scan_import.save(update_fields=["status", "progress", "started_at", "error_message"])

    try:
        if not scan_import.file or not scan_import.file.name:
            raise ScanParseError("Uploaded scan file is missing.")
        with scan_import.file.open("rb") as handle:
            raw_bytes = handle.read(settings.SCAN_IMPORT_MAX_BYTES + 1)

        payload = load_bounded_json(
            raw_bytes,
            max_bytes=settings.SCAN_IMPORT_MAX_BYTES,
            max_depth=settings.SCAN_IMPORT_MAX_JSON_DEPTH,
        )
        parsed = _deduplicate_parsed(
            parse_tool_payload(
                scan_import.tool,
                payload,
                max_findings=settings.SCAN_IMPORT_MAX_FINDINGS,
            )
        )

        scan_import.progress = 35
        scan_import.save(update_fields=["progress"])

        created_count, updated_count, unchanged_count, missing_ids = _reconcile_findings(
            scan_import=scan_import,
            parsed_findings=parsed,
        )

        scan_import.status = ScanImport.Status.DONE
        scan_import.progress = 100
        scan_import.created_count = created_count
        scan_import.updated_count = updated_count
        scan_import.unchanged_count = unchanged_count
        scan_import.missing_count = len(missing_ids)
        scan_import.missing_finding_ids = missing_ids
        scan_import.finished_at = timezone.now()
        scan_import.save(
            update_fields=[
                "status",
                "progress",
                "created_count",
                "updated_count",
                "unchanged_count",
                "missing_count",
                "missing_finding_ids",
                "finished_at",
            ]
        )
    except ScanParseError as error:
        scan_import.status = ScanImport.Status.FAILED
        scan_import.error_message = str(error)[:500]
        scan_import.finished_at = timezone.now()
        scan_import.save(update_fields=["status", "error_message", "finished_at"])
    except Exception:
        logger.exception("Unexpected error while processing ScanImport %s", scan_import_id)
        scan_import.status = ScanImport.Status.FAILED
        scan_import.error_message = "Unexpected error while processing scan file."
        scan_import.finished_at = timezone.now()
        scan_import.save(update_fields=["status", "error_message", "finished_at"])


def _reconcile_findings(
    *,
    scan_import: ScanImport,
    parsed_findings: list[ParsedFinding],
) -> tuple[int, int, int, list[int]]:
    project = scan_import.project
    tool = scan_import.tool
    seen_at = timezone.now()

    with transaction.atomic():
        existing_qs = Finding.objects.select_for_update().filter(
            project=project,
            source=tool,
        )
        existing_by_fp: dict[str, Finding] = {
            finding.fingerprint: finding for finding in existing_qs if finding.fingerprint
        }

        created_count = 0
        updated_count = 0
        unchanged_count = 0
        seen_fingerprints: set[str] = set()
        total = max(1, len(parsed_findings))

        for index, item in enumerate(parsed_findings, start=1):
            seen_fingerprints.add(item.fingerprint)
            existing = existing_by_fp.get(item.fingerprint)

            if existing is None:
                Finding.objects.create(
                    project=project,
                    title=item.title,
                    description=item.description,
                    severity=item.severity,
                    cvss_vector=item.cvss_vector,
                    status=Finding.Status.OPEN,
                    category=item.category,
                    affected_component=item.affected_component,
                    recommendation=item.recommendation,
                    fingerprint=item.fingerprint,
                    source=tool,
                    created_by=scan_import.uploaded_by,
                    first_seen=seen_at,
                    last_seen=seen_at,
                )
                created_count += 1
            elif existing.status in _PRESERVED_TRIAGE_STATUSES:
                # Never overwrite false_positive / accepted_risk triage decisions.
                existing.last_seen = seen_at
                existing.save(update_fields=["last_seen", "updated_at"])
                unchanged_count += 1
            else:
                regressed = existing.status in _REGRESSION_STATUSES
                metadata_changed = (
                    existing.affected_component != item.affected_component
                    or existing.title != item.title
                    or existing.cvss_vector != item.cvss_vector
                )
                existing.last_seen = seen_at
                if regressed or metadata_changed:
                    if regressed:
                        existing.status = Finding.Status.OPEN
                    existing.title = item.title
                    existing.affected_component = item.affected_component
                    existing.cvss_vector = item.cvss_vector
                    existing.description = item.description
                    existing.recommendation = item.recommendation
                    existing.save()
                    updated_count += 1
                else:
                    existing.save(update_fields=["last_seen", "updated_at"])
                    unchanged_count += 1

            if index % 25 == 0:
                progress = min(90, 35 + int((index / total) * 55))
                ScanImport.objects.filter(pk=scan_import.pk).update(progress=progress)

        missing_ids = sorted(
            finding.id
            for fp, finding in existing_by_fp.items()
            if fp not in seen_fingerprints and finding.status in _ACTIVE_STATUSES
        )

    return created_count, updated_count, unchanged_count, missing_ids
