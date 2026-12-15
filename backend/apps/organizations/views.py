from typing import Any, cast

from django.db import transaction
from django.db.models import Count, OuterRef, QuerySet, Subquery
from drf_spectacular.utils import extend_schema
from rest_framework import generics, serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.accounts.models import User

from .models import Membership, Organization
from .permissions import IsOrganizationOwnerOrReadOnly, OrganizationScopedMixin
from .serializers import (
    AddMemberSerializer,
    MembershipSerializer,
    OrganizationSerializer,
    UpdateMemberSerializer,
)


def _annotated_organizations_for(user: User) -> QuerySet[Organization]:
    role_subquery = Membership.objects.filter(
        organization_id=OuterRef("pk"),
        user=user,
    ).values("role")[:1]
    return (
        Organization.objects.filter(memberships__user=user)
        .annotate(
            current_user_role=Subquery(role_subquery),
            member_count=Count("memberships", distinct=True),
            project_count=Count("projects", distinct=True),
        )
        .distinct()
    )


class OrganizationListCreateView(generics.ListCreateAPIView[Organization]):
    serializer_class = OrganizationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet[Organization]:
        if getattr(self, "swagger_fake_view", False):
            return Organization.objects.none()
        return _annotated_organizations_for(cast(User, self.request.user))

    def perform_create(self, serializer: serializers.BaseSerializer[Organization]) -> None:
        user = cast(User, self.request.user)
        with transaction.atomic():
            organization = serializer.save()
            Membership.objects.create(
                organization=organization,
                user=user,
                role=Membership.Role.OWNER,
            )


class OrganizationDetailView(
    OrganizationScopedMixin,
    generics.RetrieveUpdateDestroyAPIView[Organization],
):
    serializer_class = OrganizationSerializer
    permission_classes = [IsAuthenticated, IsOrganizationOwnerOrReadOnly]
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self) -> QuerySet[Organization]:
        if getattr(self, "swagger_fake_view", False):
            return Organization.objects.none()
        return _annotated_organizations_for(cast(User, self.request.user))

    def get_object(self) -> Organization:
        return self.get_queryset().get(pk=self.organization.pk)

    def get_serializer_context(self) -> dict[str, Any]:
        context = dict(super().get_serializer_context())
        if hasattr(self, "membership"):
            context["membership"] = self.membership
        return context


class MemberListCreateView(
    OrganizationScopedMixin,
    generics.ListCreateAPIView[Membership],
):
    serializer_class = MembershipSerializer
    permission_classes = [IsAuthenticated, IsOrganizationOwnerOrReadOnly]

    def get_queryset(self) -> QuerySet[Membership]:
        if getattr(self, "swagger_fake_view", False):
            return Membership.objects.none()
        return Membership.objects.filter(organization=self.organization).select_related("user")

    @extend_schema(request=AddMemberSerializer, responses={201: MembershipSerializer})
    def post(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        serializer = AddMemberSerializer(
            data=request.data,
            context={"organization": self.organization, "request": request},
        )
        serializer.is_valid(raise_exception=True)
        membership = serializer.save()
        return Response(MembershipSerializer(membership).data, status=status.HTTP_201_CREATED)


class MemberDetailView(
    OrganizationScopedMixin,
    generics.RetrieveUpdateDestroyAPIView[Membership],
):
    serializer_class = MembershipSerializer
    permission_classes = [IsAuthenticated, IsOrganizationOwnerOrReadOnly]
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self) -> QuerySet[Membership]:
        if getattr(self, "swagger_fake_view", False):
            return Membership.objects.none()
        return Membership.objects.filter(organization=self.organization).select_related("user")

    @extend_schema(request=UpdateMemberSerializer, responses={200: MembershipSerializer})
    def patch(self, request: Request, *args: Any, **kwargs: Any) -> Response:
        membership = self.get_object()
        serializer = UpdateMemberSerializer(
            instance=membership,
            data=request.data,
            context={"organization": self.organization, "request": request},
        )
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(MembershipSerializer(updated).data)

    def perform_destroy(self, instance: Membership) -> None:
        with transaction.atomic():
            owner_pks = list(
                Membership.objects.select_for_update()
                .filter(organization_id=instance.organization_id, role=Membership.Role.OWNER)
                .values_list("pk", flat=True)
            )
            if instance.role == Membership.Role.OWNER and owner_pks == [instance.pk]:
                raise serializers.ValidationError(
                    {"detail": "An organization must have at least one owner."}
                )
            instance.delete()
