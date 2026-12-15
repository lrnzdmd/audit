from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("apps.core.urls")),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/orgs/", include("apps.organizations.urls")),
    path("api/orgs/<int:org_id>/projects/", include("apps.projects.urls")),
    path(
        "api/orgs/<int:org_id>/projects/<int:project_id>/findings/",
        include("apps.findings.urls"),
    ),
    path(
        "api/orgs/<int:org_id>/projects/<int:project_id>/imports/",
        include("apps.imports.urls"),
    ),
    path(
        "api/orgs/<int:org_id>/projects/<int:project_id>/report/",
        include("apps.reports.urls"),
    ),
    path(
        "api/orgs/<int:org_id>/projects/<int:project_id>/shares/",
        include("apps.portal.urls"),
    ),
    path("api/portal/", include("apps.portal.portal_urls")),
    path(
        "api/orgs/<int:org_id>/activity/",
        include("apps.activity.urls"),
    ),
    path(
        "api/orgs/<int:org_id>/analytics/",
        include("apps.analytics.urls"),
    ),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
]

if settings.DEBUG:
    urlpatterns += [
        path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    ]
