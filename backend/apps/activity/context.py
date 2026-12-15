"""Request/task context variables for centralized ActivityLog attribution."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from django.http import HttpRequest, HttpResponse

from apps.accounts.models import User

_current_actor: ContextVar[User | None] = ContextVar("activity_current_actor", default=None)
_suppressed: ContextVar[bool] = ContextVar("activity_suppressed", default=False)
_deleting_orgs: ContextVar[frozenset[int]] = ContextVar(
    "activity_deleting_orgs",
    default=frozenset(),
)
_deleting_projects: ContextVar[frozenset[int]] = ContextVar(
    "activity_deleting_projects",
    default=frozenset(),
)
_deleting_findings: ContextVar[frozenset[int]] = ContextVar(
    "activity_deleting_findings",
    default=frozenset(),
)


def get_current_actor() -> User | None:
    return _current_actor.get()


def set_current_actor(user: User | None) -> None:
    _current_actor.set(user)


def is_activity_suppressed() -> bool:
    return _suppressed.get()


@contextmanager
def activity_actor(user: User | None) -> Iterator[None]:
    token = _current_actor.set(user)
    try:
        yield
    finally:
        _current_actor.reset(token)


@contextmanager
def suppress_model_activity() -> Iterator[None]:
    """Temporarily mute per-row model signals during bulk or batch operations."""
    token = _suppressed.set(True)
    try:
        yield
    finally:
        _suppressed.reset(token)


def mark_deleting_org(org_id: int, *, active: bool) -> None:
    current = _deleting_orgs.get()
    _deleting_orgs.set((current | {org_id}) if active else (current - {org_id}))


def is_org_deleting(org_id: int) -> bool:
    return org_id in _deleting_orgs.get()


def mark_deleting_project(project_id: int, *, active: bool) -> None:
    current = _deleting_projects.get()
    _deleting_projects.set((current | {project_id}) if active else (current - {project_id}))


def is_project_deleting(project_id: int) -> bool:
    return project_id in _deleting_projects.get()


def mark_deleting_finding(finding_id: int, *, active: bool) -> None:
    current = _deleting_findings.get()
    _deleting_findings.set((current | {finding_id}) if active else (current - {finding_id}))


def is_finding_deleting(finding_id: int) -> bool:
    return finding_id in _deleting_findings.get()


class ActivityActorMiddleware:
    """Capture the authenticated request user once per HTTP request."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        request_user = getattr(request, "user", None)
        actor = (
            request_user
            if isinstance(request_user, User) and request_user.is_authenticated
            else None
        )
        token = _current_actor.set(actor)
        try:
            return self.get_response(request)
        finally:
            _current_actor.reset(token)
