"""Bounded JSON / JSONL loader, fingerprinting, CWE mapping, and shared parser types."""

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any

from apps.findings.models import Finding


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


_CWE_NUMBER_RE = re.compile(r"CWE-(\d+)", re.IGNORECASE)
_OWASP_CODE_RE = re.compile(r"\bA(0[1-9]|10)\b", re.IGNORECASE)

_OWASP_CODE_MAP: dict[str, str] = {
    "01": Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    "02": Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    "03": Finding.Category.A03_INJECTION,
    "04": Finding.Category.A04_INSECURE_DESIGN,
    "05": Finding.Category.A05_SECURITY_MISCONFIGURATION,
    "06": Finding.Category.A06_VULNERABLE_COMPONENTS,
    "07": Finding.Category.A07_AUTH_FAILURES,
    "08": Finding.Category.A08_INTEGRITY_FAILURES,
    "09": Finding.Category.A09_LOGGING_FAILURES,
    "10": Finding.Category.A10_SSRF,
}

_CWE_TO_CATEGORY: dict[int, str] = {
    # A01 Broken Access Control
    22: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    23: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    284: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    285: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    352: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    601: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    639: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    862: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    863: Finding.Category.A01_BROKEN_ACCESS_CONTROL,
    # A02 Cryptographic Failures
    295: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    319: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    326: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    327: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    328: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    330: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    338: Finding.Category.A02_CRYPTOGRAPHIC_FAILURES,
    # A03 Injection
    77: Finding.Category.A03_INJECTION,
    78: Finding.Category.A03_INJECTION,
    79: Finding.Category.A03_INJECTION,
    80: Finding.Category.A03_INJECTION,
    89: Finding.Category.A03_INJECTION,
    90: Finding.Category.A03_INJECTION,
    94: Finding.Category.A03_INJECTION,
    95: Finding.Category.A03_INJECTION,
    611: Finding.Category.A03_INJECTION,
    917: Finding.Category.A03_INJECTION,
    1336: Finding.Category.A03_INJECTION,
    # A05 Security Misconfiguration
    16: Finding.Category.A05_SECURITY_MISCONFIGURATION,
    209: Finding.Category.A05_SECURITY_MISCONFIGURATION,
    489: Finding.Category.A05_SECURITY_MISCONFIGURATION,
    732: Finding.Category.A05_SECURITY_MISCONFIGURATION,
    1004: Finding.Category.A05_SECURITY_MISCONFIGURATION,
    # A07 Auth Failures
    259: Finding.Category.A07_AUTH_FAILURES,
    287: Finding.Category.A07_AUTH_FAILURES,
    307: Finding.Category.A07_AUTH_FAILURES,
    384: Finding.Category.A07_AUTH_FAILURES,
    798: Finding.Category.A07_AUTH_FAILURES,
    # A08 Software & Data Integrity Failures
    494: Finding.Category.A08_INTEGRITY_FAILURES,
    502: Finding.Category.A08_INTEGRITY_FAILURES,
    # A09 Logging Failures
    117: Finding.Category.A09_LOGGING_FAILURES,
    532: Finding.Category.A09_LOGGING_FAILURES,
    778: Finding.Category.A09_LOGGING_FAILURES,
    # A10 SSRF
    918: Finding.Category.A10_SSRF,
}


def category_from_cwe_or_owasp(
    *,
    owasp_tags: list[str] | None = None,
    cwe_ids: list[str | int] | None = None,
    fallback: str = Finding.Category.OTHER,
) -> str:
    """Resolve an OWASP Top 10 category from explicit OWASP tags or CWE identifiers."""
    for tag in owasp_tags or []:
        match = _OWASP_CODE_RE.search(str(tag))
        if match:
            code = match.group(1)
            if code in _OWASP_CODE_MAP:
                return _OWASP_CODE_MAP[code]

    for raw_cwe in cwe_ids or []:
        if isinstance(raw_cwe, int):
            if raw_cwe in _CWE_TO_CATEGORY:
                return _CWE_TO_CATEGORY[raw_cwe]
            continue
        cwe_match = _CWE_NUMBER_RE.search(str(raw_cwe))
        if cwe_match:
            cwe_num = int(cwe_match.group(1))
            if cwe_num in _CWE_TO_CATEGORY:
                return _CWE_TO_CATEGORY[cwe_num]

    return fallback


def normalize_repo_path(raw_path: str) -> str:
    """Normalize relative repository paths so `./a/b.py` and `a\\b.py` hash identically."""
    cleaned = raw_path.strip().replace("\\", "/")
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    return cleaned.lstrip("/") or "unknown"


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
    """Verify JSON bracket/brace nesting depth iteratively in O(N) before `json.loads`."""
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


def _decode_bounded_utf8(raw_bytes: bytes, *, max_bytes: int) -> str:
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
    return text


def load_bounded_json(
    raw_bytes: bytes,
    *,
    max_bytes: int,
    max_depth: int,
) -> Any:
    """Safely parse a UTF-8 JSON document enforcing size and depth limits."""
    text = _decode_bounded_utf8(raw_bytes, max_bytes=max_bytes)
    _check_json_nesting_depth(text, max_depth)

    try:
        return json.loads(text)
    except (json.JSONDecodeError, RecursionError) as error:
        raise ScanParseError("Uploaded file is not valid JSON.") from error


def load_bounded_json_or_jsonl(
    raw_bytes: bytes,
    *,
    max_bytes: int,
    max_depth: int,
) -> list[Any]:
    """Safely parse either a JSON array (`[...]`) or JSON Lines (`{...}\\n{...}`)."""
    text = _decode_bounded_utf8(raw_bytes, max_bytes=max_bytes)
    stripped = text.lstrip()

    if stripped.startswith("["):
        _check_json_nesting_depth(stripped, max_depth)
        try:
            parsed = json.loads(stripped)
        except (json.JSONDecodeError, RecursionError) as error:
            raise ScanParseError("Uploaded file is not valid JSON.") from error
        if not isinstance(parsed, list):
            raise ScanParseError("Expected a JSON array or JSON Lines document.")
        return parsed

    entries: list[Any] = []
    for line_no, raw_line in enumerate(text.splitlines(), start=1):
        line = raw_line.strip()
        if not line:
            continue
        _check_json_nesting_depth(line, max_depth)
        try:
            entries.append(json.loads(line))
        except (json.JSONDecodeError, RecursionError) as error:
            raise ScanParseError(f"Invalid JSON Lines entry on line {line_no}.") from error
    return entries
