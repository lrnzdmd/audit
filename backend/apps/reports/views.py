from typing import Any

from django.http import HttpResponse
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.views import APIView

from apps.findings.views import ProjectScopedMixin
from apps.organizations.permissions import IsOrganizationAuditorOrOwner

from .services import build_project_report, findings_for_report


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
        findings = list(findings_for_report(self.project))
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
