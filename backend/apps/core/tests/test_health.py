from unittest.mock import patch

import pytest
from django.db.utils import OperationalError
from django.urls import reverse
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_health_ok() -> None:
    response = APIClient().get(reverse("health"))

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


@pytest.mark.django_db
def test_health_reports_unreachable_database() -> None:
    with patch("apps.core.views.connection.cursor", side_effect=OperationalError):
        response = APIClient().get(reverse("health"))

    assert response.status_code == 503
    assert response.json()["database"] == "unreachable"


def test_api_requires_authentication_by_default() -> None:
    from django.conf import settings

    assert settings.REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"] == [
        "rest_framework.permissions.IsAuthenticated"
    ]


@pytest.mark.django_db
def test_schema_is_served() -> None:
    response = APIClient().get(reverse("schema"))

    assert response.status_code == 200
