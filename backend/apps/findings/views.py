from decimal import Decimal
from typing import Any, cast

from django.db.models import Case, DecimalField, IntegerField, Q, QuerySet, Value, When
from django.db.models.functions import Coalesce
from django.http import Http404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import generics, serializers
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import User
from apps.organizations.permissions import (
    IsOrganizationAuditorOrOwner,
    IsOrganizationOwner,
    OrganizationScopedMixin,
)
from apps.projects.models import Project

from .models import Finding
from .pagination import VALID_ORDERINGS, FindingCursorPagination
from .serializers import FindingSerializer


class ProjectScopedMixin(OrganizationScopedMixin):
    """Resolve both organization membership and project ownership inside that organization.

    Missing or cross-tenant projects always raise 404 Not Found.
    """

    project_url_kwarg: str = "project_id"
    project: Project

    def check_permissions(self, request: Request) -> None:
        super().check_permissions(request)
        if not request.user or not request.user.is_authenticated:
            return
        project_id = self.kwargs.get(self.project_url_kwarg)
        project = Project.objects.filter(pk=project_id, organization=self.organization).first()
        if project is None:
            raise Http404
        self.project = project


def _annotated_findings_for(project: Project) -> QuerySet[Finding]:
    severity_rank = Case(
        When(severity=Finding.Severity.CRITICAL, then=Value(5)),
        When(severity=Finding.Severity.HIGH, then=Value(4)),
        When(severity=Finding.Severity.MEDIUM, then=Value(3)),
        When(severity=Finding.Severity.LOW, then=Value(2)),
        When(severity=Finding.Severity.INFO, then=Value(1)),
        default=Value(0),
        output_field=IntegerField(),
    )
    return (
        Finding.objects.filter(project=project)
        .select_related("assignee", "created_by")
        .annotate(
            severity_rank=severity_rank,
            cvss_score_sort=Coalesce(
                "cvss_score",
                Value(Decimal("-1.0")),
                output_field=DecimalField(max_digits=3, decimal_places=1),
            ),
        )
    )


class FindingListCreateView(
    ProjectScopedMixin,
    generics.ListCreateAPIView[Finding],
):
    serializer_class = FindingSerializer
    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]
    pagination_class = FindingCursorPagination

    def get_serializer_context(self) -> dict[str, Any]:
        context = dict(super().get_serializer_context())
        if hasattr(self, "organization"):
            context["organization"] = self.organization
        if hasattr(self, "project"):
            context["project"] = self.project
        return context

    def get_queryset(self) -> QuerySet[Finding]:
        if getattr(self, "swagger_fake_view", False):
            return Finding.objects.none()
        queryset = _annotated_findings_for(self.project)
        params = self.request.query_params

        severity = params.get("severity", "").strip()
        if severity in Finding.Severity.values:
            queryset = queryset.filter(severity=severity)

        status_param = params.get("status", "").strip()
        if status_param in Finding.Status.values:
            queryset = queryset.filter(status=status_param)

        category = params.get("category", "").strip()
        if category in Finding.Category.values:
            queryset = queryset.filter(category=category)

        source = params.get("source", "").strip()
        if source in Finding.Source.values:
            queryset = queryset.filter(source=source)

        assignee = params.get("assignee", "").strip()
        if assignee == "unassigned":
            queryset = queryset.filter(assignee__isnull=True)
        elif assignee.isdigit():
            queryset = queryset.filter(assignee_id=int(assignee))

        search = params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(description__icontains=search)
                | Q(affected_component__icontains=search)
                | Q(recommendation__icontains=search)
            )

        return queryset

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="severity",
                type=OpenApiTypes.STR,
                enum=list(Finding.Severity.values),
                required=False,
            ),
            OpenApiParameter(
                name="status",
                type=OpenApiTypes.STR,
                enum=list(Finding.Status.values),
                required=False,
            ),
            OpenApiParameter(
                name="category",
                type=OpenApiTypes.STR,
                enum=list(Finding.Category.values),
                required=False,
            ),
            OpenApiParameter(
                name="source",
                type=OpenApiTypes.STR,
                enum=list(Finding.Source.values),
                required=False,
            ),
            OpenApiParameter(
                name="assignee",
                type=OpenApiTypes.STR,
                required=False,
                description="Filter by assignee user ID or 'unassigned'.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                required=False,
                description=(
                    "Case-insensitive search across title, component, "
                    "description, and recommendation."
                ),
            ),
            OpenApiParameter(
                name="ordering",
                type=OpenApiTypes.STR,
                enum=VALID_ORDERINGS,
                required=False,
                description="Sort order (cursor-paginated).",
            ),
        ]
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        return super().get(request, *args, **kwargs)

    def perform_create(self, serializer: serializers.BaseSerializer[Finding]) -> None:
        serializer.save(
            project=self.project,
            created_by=cast(User, self.request.user),
        )


class FindingDetailView(
    ProjectScopedMixin,
    generics.RetrieveUpdateDestroyAPIView[Finding],
):
    serializer_class = FindingSerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_permissions(self) -> list[BasePermission]:
        if self.request.method == "DELETE":
            return [IsAuthenticated(), IsOrganizationOwner()]
        return [IsAuthenticated(), IsOrganizationAuditorOrOwner()]

    def get_serializer_context(self) -> dict[str, Any]:
        context = dict(super().get_serializer_context())
        if hasattr(self, "organization"):
            context["organization"] = self.organization
        if hasattr(self, "project"):
            context["project"] = self.project
        return context

    def get_queryset(self) -> QuerySet[Finding]:
        if getattr(self, "swagger_fake_view", False):
            return Finding.objects.none()
        return Finding.objects.filter(project=self.project).select_related("assignee", "created_by")
