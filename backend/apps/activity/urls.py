from django.urls import path

from .views import OrganizationActivityListView

urlpatterns = [
    path("", OrganizationActivityListView.as_view(), name="org-activity-list"),
]
