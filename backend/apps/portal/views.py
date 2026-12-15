from datetime import timedelta
from typing import Any

from django.http import HttpResponse
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.findings.views import ProjectScopedMixin
from apps.organizations.permissions import IsOrganizationOwner
from apps.reports.services import build_project_report, findings_for_report

from .models import ClientShare
from .serializers import (
    ClientShareCreatedSerializer,
    ClientShareSerializer,
    CreateClientShareSerializer,
    PortalProjectSerializer,
)
from .services import generate_token, hash_token, record_access, resolve_share


class ClientShareListCreateView(
    ProjectScopedMixin,
    generics.ListCreateAPIView[ClientShare],
):
    """Owners create and list read-only client links for one project."""

    serializer_class = ClientShareSerializer
    permission_classes = [IsAuthenticated, IsOrganizationOwner]

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return ClientShare.objects.none()
        return ClientShare.objects.filter(project=self.project)

    @extend_schema(
        request=CreateClientShareSerializer,
        responses={201: ClientShareCreatedSerializer},
        description=(
            "Create a read-only client link. The token is returned once and cannot be "
            "retrieved again."
        ),
    )
    def post(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = CreateClientShareSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        expires_in_days = serializer.validated_data.get("expires_in_days")
        token = generate_token()
        share = ClientShare.objects.create(
            project=self.project,
            label=serializer.validated_data.get("label", ""),
            token_hash=hash_token(token),
            created_by=request.user if request.user.is_authenticated else None,
            expires_at=(
                timezone.now() + timedelta(days=expires_in_days) if expires_in_days else None
            ),
        )
        payload = {
            "id": share.pk,
            "label": share.label,
            "token": token,
            "expires_at": share.expires_at,
            "created_at": share.created_at,
        }
        return Response(
            ClientShareCreatedSerializer(payload).data,
            status=status.HTTP_201_CREATED,
        )


class ClientShareDetailView(
    ProjectScopedMixin,
    generics.RetrieveDestroyAPIView[ClientShare],
):
    """Revoke a client link; the token stops resolving immediately."""

    serializer_class = ClientShareSerializer
    permission_classes = [IsAuthenticated, IsOrganizationOwner]
    lookup_url_kwarg = "share_id"

    def get_queryset(self) -> Any:
        if getattr(self, "swagger_fake_view", False):
            return ClientShare.objects.none()
        return ClientShare.objects.filter(project=self.project)


class PortalTokenMixin(APIView):
    """Resolve a public client token before the handler runs.

    Anonymous by design: the token is the only credential. Invalid, expired and
    deleted links all return the same 404.
    """

    permission_classes = [AllowAny]
    authentication_classes: list[type[BaseAuthentication]] = []
    throttle_scope = "portal"
    share: ClientShare

    def initial(self, request: Request, *args: Any, **kwargs: Any) -> None:
        super().initial(request, *args, **kwargs)
        share = resolve_share(str(self.kwargs.get("token", "")))
        if share is None:
            raise NotFound("This client link is invalid or has expired.")
        self.share = share
        record_access(share)

    def finalize_response(
        self,
        request: Request,
        response: Response,
        *args: Any,
        **kwargs: Any,
    ) -> Response:
        response["Cache-Control"] = "private, no-store"
        response["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        response["Referrer-Policy"] = "no-referrer"
        response["X-Content-Type-Options"] = "nosniff"
        return super().finalize_response(request, response, *args, **kwargs)


class PortalProjectView(PortalTokenMixin):
    """Read-only project summary for a client link."""

    @extend_schema(responses={200: PortalProjectSerializer})
    def get(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        project = self.share.project
        payload = {
            "id": project.pk,
            "name": project.name,
            "client_name": project.client_name,
            "description": project.description,
            "status": project.status,
            "start_date": project.start_date,
            "end_date": project.end_date,
            "organization_name": project.organization.name,
            "generated_at": timezone.now(),
            "findings": list(findings_for_report(project)),
        }
        return Response(PortalProjectSerializer(payload).data)


class PortalReportView(PortalTokenMixin):
    """Download the project PDF through a client link."""

    @extend_schema(
        responses={(200, "application/pdf"): OpenApiTypes.BINARY},
        description="Render the same PDF report available in the workspace.",
    )
    def get(self, request: Request, *args: Any, **kwargs: Any) -> HttpResponse:
        project = self.share.project
        pdf = build_project_report(project, list(findings_for_report(project)))
        filename = (
            f"{slugify(project.name) or 'project'}-security-report-"
            f"{timezone.localdate():%Y-%m-%d}.pdf"
        )
        response = HttpResponse(pdf, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response
