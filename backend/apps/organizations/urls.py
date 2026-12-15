from django.urls import path

from .views import (
    MemberDetailView,
    MemberListCreateView,
    OrganizationDetailView,
    OrganizationListCreateView,
)

urlpatterns = [
    path("", OrganizationListCreateView.as_view(), name="org-list"),
    path("<int:org_id>/", OrganizationDetailView.as_view(), name="org-detail"),
    path("<int:org_id>/members/", MemberListCreateView.as_view(), name="org-member-list"),
    path("<int:org_id>/members/<int:pk>/", MemberDetailView.as_view(), name="org-member-detail"),
]
