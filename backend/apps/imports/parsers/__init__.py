from typing import Any

from .bandit import parse_bandit
from .base import (
    ParsedFinding,
    ScanParseError,
    compute_fingerprint,
    load_bounded_json,
    load_bounded_json_or_jsonl,
)
from .npm_audit import parse_npm_audit
from .nuclei import parse_nuclei
from .pip_audit import parse_pip_audit
from .semgrep import parse_semgrep


def load_and_parse_scan(
    *,
    tool: str,
    raw_bytes: bytes,
    max_bytes: int,
    max_depth: int,
    max_findings: int,
) -> list[ParsedFinding]:
    """Load bounded JSON / JSONL and dispatch to the dedicated scanner parser."""
    if tool == "nuclei":
        entries = load_bounded_json_or_jsonl(
            raw_bytes,
            max_bytes=max_bytes,
            max_depth=max_depth,
        )
        return parse_nuclei(entries, max_findings=max_findings)

    payload: Any = load_bounded_json(raw_bytes, max_bytes=max_bytes, max_depth=max_depth)
    if tool == "pip_audit":
        return parse_pip_audit(payload, max_findings=max_findings)
    if tool == "npm_audit":
        return parse_npm_audit(payload, max_findings=max_findings)
    if tool == "bandit":
        return parse_bandit(payload, max_findings=max_findings)
    if tool == "semgrep":
        return parse_semgrep(payload, max_findings=max_findings)
    raise ScanParseError(f"Unsupported scanner tool: {tool}")


__all__ = [
    "ParsedFinding",
    "ScanParseError",
    "compute_fingerprint",
    "load_and_parse_scan",
    "load_bounded_json",
    "load_bounded_json_or_jsonl",
    "parse_bandit",
    "parse_npm_audit",
    "parse_nuclei",
    "parse_pip_audit",
    "parse_semgrep",
]
