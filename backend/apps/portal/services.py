"""Token generation, hashing, lookup and access accounting for client links."""

import hashlib
import secrets

from django.db.models import F, Q
from django.utils import timezone

from .models import ClientShare

MAX_TOKEN_LENGTH = 128
TOKEN_ENTROPY_BYTES = 32


def generate_token() -> str:
    return secrets.token_urlsafe(TOKEN_ENTROPY_BYTES)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def resolve_share(token: str) -> ClientShare | None:
    """Return the active share for a plaintext token, or `None`.

    Invalid, expired and deleted links are indistinguishable to callers.
    """
    if not token or len(token) > MAX_TOKEN_LENGTH:
        return None
    return (
        ClientShare.objects.select_related("project__organization")
        .filter(token_hash=hash_token(token))
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))
        .first()
    )


def record_access(share: ClientShare) -> None:
    ClientShare.objects.filter(pk=share.pk).update(
        access_count=F("access_count") + 1,
        last_accessed_at=timezone.now(),
    )
