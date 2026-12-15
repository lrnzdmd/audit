from collections.abc import Callable
from typing import Any

from .base import ParsedFinding, ScanParseError, compute_fingerprint, load_bounded_json
from .npm_audit import parse_npm_audit
from .pip_audit import parse_pip_audit

ParserFn = Callable[[Any], list[ParsedFinding]]


def parse_tool_payload(tool: str, payload: Any, *, max_findings: int) -> list[ParsedFinding]:
    if tool == "pip_audit":
        return parse_pip_audit(payload, max_findings=max_findings)
    if tool == "npm_audit":
        return parse_npm_audit(payload, max_findings=max_findings)
    raise ScanParseError(f"Unsupported scanner tool: {tool}")


__all__ = [
    "ParsedFinding",
    "ScanParseError",
    "compute_fingerprint",
    "load_bounded_json",
    "parse_npm_audit",
    "parse_pip_audit",
    "parse_tool_payload",
]
