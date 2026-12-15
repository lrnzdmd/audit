"""Organization-level analytics aggregated directly in the database."""

from typing import Any

from django.db.models import Avg, Count, Q, QuerySet
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.findings.models import Finding
from apps.organizations.permissions import (
    IsOrganizationAuditorOrOwner,
    OrganizationScopedMixin,
)
from apps.projects.models import Project

from .serializers import AnalyticsOverviewSerializer

_OPEN_STATUSES = (Finding.Status.OPEN, Finding.Status.IN_PROGRESS)
_RESOLVED_STATUSES = (
    Finding.Status.FIXED,
    Finding.Status.VERIFIED,
    Finding.Status.CLOSED,
)


def _breakdown(
    queryset: QuerySet[Finding],
    *,
    field: str,
    choices: list[tuple[str, str]],
) -> list[dict[str, Any]]:
    """Return every choice in canonical order, including zero-count buckets."""
    counts = dict(
        queryset.values_list(field).annotate(total=Count("id")).values_list(field, "total")
    )
    return [
        {"key": value, "title": label, "count": int(counts.get(value, 0))}
        for value, label in choices
    ]


def _projects_with_counts(organization_id: int) -> QuerySet[Project]:
    return (
        Project.objects.filter(organization_id=organization_id)
        .annotate(
            total_findings=Count("findings"),
            open_findings=Count("findings", filter=Q(findings__status__in=_OPEN_STATUSES)),
            critical_findings=Count(
                "findings", filter=Q(findings__severity=Finding.Severity.CRITICAL)
            ),
            high_findings=Count("findings", filter=Q(findings__severity=Finding.Severity.HIGH)),
        )
        .order_by("-updated_at", "-id")
    )


class OrganizationAnalyticsView(OrganizationScopedMixin, APIView):
    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]

    @extend_schema(responses={200: AnalyticsOverviewSerializer})
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        findings = Finding.objects.filter(project__organization_id=self.organization.id)
        projects = _projects_with_counts(self.organization.id)

        severity_counts = _breakdown(
            findings,
            field="severity",
            choices=list(Finding.Severity.choices),
        )
        status_counts = _breakdown(
            findings,
            field="status",
            choices=list(Finding.Status.choices),
        )
        category_counts = _breakdown(
            findings,
            field="category",
            choices=list(Finding.Category.choices),
        )
        source_counts = _breakdown(
            findings,
            field="source",
            choices=list(Finding.Source.choices),
        )

        severity_by_key = {item["key"]: item["count"] for item in severity_counts}
        status_by_key = {item["key"]: item["count"] for item in status_counts}
        average_cvss = findings.aggregate(value=Avg("cvss_score"))["value"]

        payload: dict[str, Any] = {
            "project_count": projects.count(),
            "active_project_count": projects.filter(status=Project.Status.ACTIVE).count(),
            "finding_count": findings.count(),
            "open_finding_count": sum(status_by_key.get(status, 0) for status in _OPEN_STATUSES),
            "resolved_finding_count": sum(
                status_by_key.get(status, 0) for status in _RESOLVED_STATUSES
            ),
            "critical_finding_count": severity_by_key.get(Finding.Severity.CRITICAL, 0),
            "high_finding_count": severity_by_key.get(Finding.Severity.HIGH, 0),
            "average_cvss": round(float(average_cvss), 2) if average_cvss is not None else None,
            "severity_counts": severity_counts,
            "status_counts": status_counts,
            "category_counts": category_counts,
            "source_counts": source_counts,
            "projects": [
                {
                    "id": project.id,
                    "name": project.name,
                    "client_name": project.client_name,
                    "status": project.status,
                    "total_findings": int(getattr(project, "total_findings", 0)),
                    "open_findings": int(getattr(project, "open_findings", 0)),
                    "critical_findings": int(getattr(project, "critical_findings", 0)),
                    "high_findings": int(getattr(project, "high_findings", 0)),
                }
                for project in projects
            ],
        }
        return Response(AnalyticsOverviewSerializer(payload).data)
