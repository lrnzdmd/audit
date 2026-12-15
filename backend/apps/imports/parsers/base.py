"""Bounded JSON loader, fingerprinting, and shared types for scanner parsers."""

import hashlib
import json
from dataclasses import dataclass
from typing import Any


class ScanParseError(ValueError):
    """Raised when an uploaded scanner output is malformed or violates safety bounds."""


@dataclass(frozen=True)
class ParsedFinding:
    title: str
    severity: str
    category: str
    affected_component: str
    cvss_vector: str
    description: str
    recommendation: str
    fingerprint: str


def compute_fingerprint(
    *,
    tool: str,
    rule_id: str,
    component: str,
    location: str,
) -> str:
    """Compute a deterministic SHA-256 fingerprint for cross-import deduplication."""
    parts = (
        tool.strip().lower(),
        rule_id.strip().lower(),
        component.strip().lower(),
        location.strip().lower(),
    )
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def _check_json_nesting_depth(text: str, max_depth: int) -> None:
    """Verify JSON bracket/brace nesting depth iteratively in O(N) before `json.loads`.

    Checking depth prior to `json.loads` prevents deeply nested payloads from
    triggering Python `RecursionError` inside the worker process.
    """
    depth = 0
    in_string = False
    escaped = False

    for ch in text:
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
        elif ch in "{[":
            depth += 1
            if depth > max_depth:
                raise ScanParseError(f"JSON nesting depth exceeds the safety limit ({max_depth}).")
        elif ch in "}]" and depth > 0:
            depth -= 1


def load_bounded_json(
    raw_bytes: bytes,
    *,
    max_bytes: int,
    max_depth: int,
) -> Any:
    """Safely parse a UTF-8 JSON document enforcing size and depth limits."""
    if not raw_bytes:
        raise ScanParseError("Uploaded scan file is empty.")
    if len(raw_bytes) > max_bytes:
        limit_mb = max(1, max_bytes // (1024 * 1024))
        raise ScanParseError(f"Scan file exceeds the maximum allowed size ({limit_mb} MB).")
    if b"\x00" in raw_bytes:
        raise ScanParseError("Scan file must be valid UTF-8 JSON without binary NUL bytes.")

    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as error:
        raise ScanParseError("Scan file must be UTF-8 encoded JSON.") from error

    if not text.strip():
        raise ScanParseError("Uploaded scan file is empty.")

    _check_json_nesting_depth(text, max_depth)

    try:
        return json.loads(text)
    except (json.JSONDecodeError, RecursionError) as error:
        raise ScanParseError("Uploaded file is not valid JSON.") from error
