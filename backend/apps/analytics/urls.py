from django.urls import path

from .views import OrganizationAnalyticsView

urlpatterns = [
    path("", OrganizationAnalyticsView.as_view(), name="org-analytics"),
]
