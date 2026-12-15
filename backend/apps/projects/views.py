from typing import Any, cast

from django.db.models import Count, Q, QuerySet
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

from .models import Project
from .serializers import ProjectSerializer


def _annotated_projects_for(organization_id: int) -> QuerySet[Project]:
    return (
        Project.objects.filter(organization_id=organization_id)
        .select_related("created_by")
        .annotate(
            finding_critical_count=Count("findings", filter=Q(findings__severity="critical")),
            finding_high_count=Count("findings", filter=Q(findings__severity="high")),
            finding_medium_count=Count("findings", filter=Q(findings__severity="medium")),
            finding_low_count=Count("findings", filter=Q(findings__severity="low")),
            finding_info_count=Count("findings", filter=Q(findings__severity="info")),
            finding_total_count=Count("findings"),
        )
    )


class ProjectListCreateView(
    OrganizationScopedMixin,
    generics.ListCreateAPIView[Project],
):
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated, IsOrganizationAuditorOrOwner]

    def get_queryset(self) -> QuerySet[Project]:
        if getattr(self, "swagger_fake_view", False):
            return Project.objects.none()
        queryset = _annotated_projects_for(self.organization.id)
        status_param = self.request.query_params.get("status", "").strip()
        if status_param in Project.Status.values:
            queryset = queryset.filter(status=status_param)
        search = self.request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(client_name__icontains=search)
                | Q(description__icontains=search)
            )
        return queryset

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="status",
                type=OpenApiTypes.STR,
                enum=list(Project.Status.values),
                required=False,
                description="Filter projects by lifecycle status.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                required=False,
                description="Case-insensitive search across project name, client, and description.",
            ),
        ]
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        return super().get(request, *args, **kwargs)

    def perform_create(self, serializer: serializers.BaseSerializer[Project]) -> None:
        serializer.save(
            organization=self.organization,
            created_by=cast(User, self.request.user),
        )


class ProjectDetailView(
    OrganizationScopedMixin,
    generics.RetrieveUpdateDestroyAPIView[Project],
):
    serializer_class = ProjectSerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_permissions(self) -> list[BasePermission]:
        if self.request.method == "DELETE":
            return [IsAuthenticated(), IsOrganizationOwner()]
        return [IsAuthenticated(), IsOrganizationAuditorOrOwner()]

    def get_queryset(self) -> QuerySet[Project]:
        if getattr(self, "swagger_fake_view", False):
            return Project.objects.none()
        return _annotated_projects_for(self.organization.id)
