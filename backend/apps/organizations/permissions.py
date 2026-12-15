from typing import Any

from django.http import Http404
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.request import Request
from rest_framework.views import APIView

from .models import Membership, Organization


class OrganizationScopedMixin(APIView):
    """Resolve and enforce organization membership before any handler runs.

    Every tenant-scoped view inherits this mixin. Authenticated users who do not
    belong to the requested organization receive 404 Not Found rather than 403, so
    organization IDs and nested resources cannot be enumerated across tenants.
    """

    org_url_kwarg: str = "org_id"
    organization: Organization
    membership: Membership

    def check_permissions(self, request: Request) -> None:
        if not request.user or not request.user.is_authenticated:
            super().check_permissions(request)
            return

        org_id = self.kwargs.get(self.org_url_kwarg)
        membership = (
            Membership.objects.select_related("organization")
            .filter(organization_id=org_id, user=request.user)
            .first()
        )
        if membership is None:
            raise Http404

        self.membership = membership
        self.organization = membership.organization
        super().check_permissions(request)


def _get_membership(view: APIView) -> Membership | None:
    membership: Any = getattr(view, "membership", None)
    return membership if isinstance(membership, Membership) else None


class IsOrganizationMember(BasePermission):
    """Allow any authenticated member of the scoped organization."""

    def has_permission(self, request: Request, view: APIView) -> bool:
        return _get_membership(view) is not None


class IsOrganizationOwner(BasePermission):
    """Allow only owners of the scoped organization."""

    message = "Only organization owners can perform this action."

    def has_permission(self, request: Request, view: APIView) -> bool:
        membership = _get_membership(view)
        return membership is not None and membership.role == Membership.Role.OWNER


class IsOrganizationOwnerOrReadOnly(BasePermission):
    """Allow any organization member to read; restrict writes to owners."""

    message = "Only organization owners can perform this action."

    def has_permission(self, request: Request, view: APIView) -> bool:
        membership = _get_membership(view)
        if membership is None:
            return False
        if request.method in SAFE_METHODS:
            return True
        return membership.role == Membership.Role.OWNER


class IsOrganizationAuditorOrOwner(BasePermission):
    """Allow owners and auditors (ready for read-only client roles in phase 3)."""

    message = "You do not have permission to perform this action in this organization."

    def has_permission(self, request: Request, view: APIView) -> bool:
        membership = _get_membership(view)
        if membership is None:
            return False
        return membership.role in {Membership.Role.OWNER, Membership.Role.AUDITOR}
