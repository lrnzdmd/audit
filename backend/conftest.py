from pathlib import Path

import pytest
from pytest_django.fixtures import Settings


@pytest.fixture(autouse=True)
def _plain_http_in_tests(settings: Settings, tmp_path: Path) -> None:
    """Tests talk plain HTTP to the test client; production redirects to HTTPS.

    Also isolate MEDIA_ROOT per test so uploaded evidence files never touch the
    working tree.
    """
    settings.SECURE_SSL_REDIRECT = False
    settings.MEDIA_ROOT = tmp_path / "media"
    settings.CELERY_TASK_ALWAYS_EAGER = True
    settings.CELERY_TASK_EAGER_PROPAGATES = True
