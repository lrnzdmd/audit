import pytest
from pytest_django.fixtures import Settings


@pytest.fixture(autouse=True)
def _plain_http_in_tests(settings: Settings) -> None:
    """Tests talk plain HTTP to the test client; production redirects to HTTPS.

    The redirect itself is covered by a dedicated test.
    """
    settings.SECURE_SSL_REDIRECT = False
