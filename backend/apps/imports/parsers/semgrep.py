"""Parser for `semgrep --json` output."""

from typing import Any

from apps.findings.models import Finding

from .base import (
    ParsedFinding,
    ScanParseError,
    category_from_cwe_or_owasp,
    compute_fingerprint,
    normalize_repo_path,
)

_SEMGREP_SEVERITY_MAP: dict[str, str] = {
    "critical": Finding.Severity.CRITICAL,
    "error": Finding.Severity.HIGH,
    "high": Finding.Severity.HIGH,
    "warning": Finding.Severity.MEDIUM,
    "medium": Finding.Severity.MEDIUM,
    "info": Finding.Severity.LOW,
    "low": Finding.Severity.LOW,
    "inventory": Finding.Severity.INFO,
}


def _as_str_list(raw: Any) -> list[str]:
    if isinstance(raw, str) and raw.strip():
        return [raw.strip()]
    if isinstance(raw, list):
        return [str(item).strip() for item in raw if str(item).strip()]
    return []


def parse_semgrep(payload: Any, *, max_findings: int = 5000) -> list[ParsedFinding]:
    """Parse Semgrep JSON reports (`{"results": [{"check_id", "path", "start", "extra"}]}`)."""
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
        raise ScanParseError(
            "Invalid Semgrep report: expected an object containing a 'results' list."
        )

    raw_results: list[Any] = payload["results"]
    results: list[ParsedFinding] = []

    for item in raw_results:
        if not isinstance(item, dict):
            raise ScanParseError("Invalid Semgrep result entry.")
        if "check_id" not in item or "path" not in item:
            raise ScanParseError(
                "Invalid Semgrep result entry: expected 'check_id' and 'path' fields."
            )

        check_id = str(item.get("check_id") or "").strip()
        norm_path = normalize_repo_path(str(item.get("path") or ""))
        start_obj = item.get("start")
        start_line = int(start_obj.get("line") or 1) if isinstance(start_obj, dict) else 1

        extra = item.get("extra")
        if not isinstance(extra, dict):
            extra = {}

        message = str(extra.get("message") or check_id).strip()
        raw_sev = str(extra.get("severity") or "warning").strip().lower()
        severity = _SEMGREP_SEVERITY_MAP.get(raw_sev, Finding.Severity.MEDIUM)

        metadata = extra.get("metadata")
        if not isinstance(metadata, dict):
            metadata = {}

        owasp_tags = _as_str_list(metadata.get("owasp"))
        cwe_tags = _as_str_list(metadata.get("cwe"))
        references = [
            ref
            for ref in _as_str_list(metadata.get("references"))
            if ref.startswith(("https://", "http://"))
        ]

        category = category_from_cwe_or_owasp(
            owasp_tags=owasp_tags,
            cwe_ids=list(cwe_tags),
            fallback=Finding.Category.OTHER,
        )

        location = f"{norm_path}:{start_line}"
        fingerprint = compute_fingerprint(
            tool=Finding.Source.SEMGREP,
            rule_id=check_id,
            component=norm_path,
            location=location,
        )

        short_rule = check_id.rsplit(".", 1)[-1]
        matched_lines = str(extra.get("lines") or "").rstrip()
        fix_suggestion = str(extra.get("fix") or "").strip()

        desc_lines = [
            f"**Rule:** `{check_id}`",
            f"**Location:** `{location}`",
        ]
        if cwe_tags:
            desc_lines.append(f"**CWE:** {', '.join(f'`{c}`' for c in cwe_tags)}")
        desc_lines.extend(["", message])
        if matched_lines and matched_lines != "requires login":
            desc_lines.extend(["", "```", matched_lines, "```"])
        if references:
            desc_lines.append("")
            desc_lines.extend(f"- [{ref}]({ref})" for ref in references[:5])

        recommendation = (
            f"Apply suggested fix at `{location}`:\n\n```\n{fix_suggestion}\n```"
            if fix_suggestion
            else f"Remediate `{short_rule}` at `{location}` and verify with `semgrep`."
        )

        results.append(
            ParsedFinding(
                title=f"{short_rule} in {location}"[:200],
                severity=severity,
                category=category,
                affected_component=location[:255],
                cvss_vector="",
                description="\n".join(desc_lines),
                recommendation=recommendation,
                fingerprint=fingerprint,
            )
        )
        if len(results) > max_findings:
            raise ScanParseError(
                f"Scan report exceeds the maximum supported finding count ({max_findings})."
            )

    return results
