"""Parser for `bandit -f json` static analysis output."""

from typing import Any

from apps.findings.models import Finding

from .base import (
    ParsedFinding,
    ScanParseError,
    category_from_cwe_or_owasp,
    compute_fingerprint,
    normalize_repo_path,
)

_BANDIT_SEVERITY_MAP: dict[str, str] = {
    "high": Finding.Severity.HIGH,
    "medium": Finding.Severity.MEDIUM,
    "low": Finding.Severity.LOW,
    "undefined": Finding.Severity.INFO,
}


def parse_bandit(payload: Any, *, max_findings: int = 5000) -> list[ParsedFinding]:
    """Parse Bandit JSON reports (`{"results": [...], "metrics": ...}`)."""
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
        raise ScanParseError(
            "Invalid Bandit report: expected an object containing a 'results' list."
        )

    # Distinguish Bandit from Semgrep (`results` items in Bandit carry `test_id` & `issue_text`).
    raw_results: list[Any] = payload["results"]
    results: list[ParsedFinding] = []

    for item in raw_results:
        if not isinstance(item, dict):
            raise ScanParseError("Invalid Bandit result entry.")
        if "test_id" not in item or "filename" not in item:
            raise ScanParseError(
                "Invalid Bandit result entry: expected 'test_id' and 'filename' fields."
            )

        test_id = str(item.get("test_id") or "").strip()
        test_name = str(item.get("test_name") or test_id).strip()
        issue_text = str(item.get("issue_text") or test_name).strip()
        norm_path = normalize_repo_path(str(item.get("filename") or ""))
        line_number = int(item.get("line_number") or 1)
        confidence = str(item.get("issue_confidence") or "UNDEFINED").strip().upper()
        raw_sev = str(item.get("issue_severity") or "medium").strip().lower()
        severity = _BANDIT_SEVERITY_MAP.get(raw_sev, Finding.Severity.MEDIUM)

        cwe_obj = item.get("issue_cwe")
        cwe_ids: list[str | int] = []
        cwe_link = ""
        if isinstance(cwe_obj, dict) and cwe_obj.get("id"):
            cwe_ids.append(int(cwe_obj["id"]))
            cwe_link = str(cwe_obj.get("link") or "").strip()

        category = category_from_cwe_or_owasp(
            cwe_ids=cwe_ids,
            fallback=Finding.Category.A05_SECURITY_MISCONFIGURATION,
        )

        location = f"{norm_path}:{line_number}"
        fingerprint = compute_fingerprint(
            tool=Finding.Source.BANDIT,
            rule_id=test_id,
            component=norm_path,
            location=location,
        )

        code_snippet = str(item.get("code") or "").rstrip()
        more_info = str(item.get("more_info") or "").strip()

        desc_lines = [
            f"**Rule:** `{test_id}` (`{test_name}`) · **Confidence:** `{confidence}`",
            f"**Location:** `{location}`",
        ]
        if cwe_ids:
            desc_lines.append(f"**CWE:** `CWE-{cwe_ids[0]}`")
        desc_lines.extend(["", issue_text])
        if code_snippet:
            desc_lines.extend(["", "```python", code_snippet, "```"])
        if more_info.startswith(("https://", "http://")):
            desc_lines.extend(["", f"**Reference:** [{more_info}]({more_info})"])
        elif cwe_link.startswith(("https://", "http://")):
            desc_lines.extend(["", f"**Reference:** [{cwe_link}]({cwe_link})"])

        recommendation = (
            f"Review `{location}` for Bandit rule `{test_id}` (`{test_name}`) and refactor the "
            "unsafe construct using parameterized APIs or validated inputs."
        )

        results.append(
            ParsedFinding(
                title=f"[{test_id}] {issue_text} ({norm_path}:{line_number})"[:200],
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
