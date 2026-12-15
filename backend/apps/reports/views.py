from typing import Any

from django.db.models import Case, Count, F, IntegerField, QuerySet, Value, When
from django.http import HttpResponse
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.findings.models import Finding
from apps.findings.views import ProjectScopedMixin
from apps.organizations.permissions import IsOrganizationAuditorOrOwner
from apps.projects.models import Project

from .services import build_project_report

_SEVERITY_RANK = Case(
    When(severity=Finding.Severity.CRITICAL, then=Value(5)),
    When(severity=Finding.Severity.HIGH, then=Value(4)),
    When(severity=Finding.Severity.MEDIUM, then=Value(3)),
    When(severity=Finding.Severity.LOW, then=Value(2)),
    When(severity=Finding.Severity.INFO, then=Value(1)),
    default=Value(0),
    output_field=IntegerField(),
)


def _report_findings(project: Project) -> QuerySet[Finding]:
    return (
        Finding.objects.filter(project=project)
        .select_related("assignee", "created_by")
        .annotate(
            severity_rank=_SEVERITY_RANK,
            comment_count=Count("comments", distinct=True),
            evidence_count=Count("evidence_items", distinct=True),
        )
        .order_by("-severity_rank", F("cvss_score").desc(nulls_last=True), "created_at", "id")
    )


class ProjectReportView(ProjectScopedMixin, APIView):
    """Download a self-contained PDF report for one project."""

    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]

    @extend_schema(
        responses={(200, "application/pdf"): OpenApiTypes.BINARY},
        description=(
            "Render the project's findings register, severity and workflow breakdowns, and "
            "detailed findings as a downloadable PDF report."
        ),
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> HttpResponse:
        findings = list(_report_findings(self.project))
        pdf = build_project_report(self.project, findings)
        filename = (
            f"{slugify(self.project.name) or 'project'}-security-report-"
            f"{timezone.localdate():%Y-%m-%d}.pdf"
        )
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response
