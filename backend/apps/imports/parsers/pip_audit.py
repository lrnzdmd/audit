"""Parser for `pip-audit --format json` output."""

import re
from typing import Any

from apps.findings.models import Finding

from .base import ParsedFinding, ScanParseError, compute_fingerprint

_PEP503_NORMALIZE_RE = re.compile(r"[-_.]+")
_HIGH_IMPACT_KEYWORDS = (
    "remote code execution",
    "arbitrary code",
    "command injection",
    "sql injection",
    "deserialization",
    "authentication bypass",
)


def _normalize_pypi_name(name: str) -> str:
    return _PEP503_NORMALIZE_RE.sub("-", name.strip()).lower()


def _pick_canonical_rule_id(vuln_id: str, aliases: list[str]) -> str:
    candidates = [vuln_id.strip(), *(alias.strip() for alias in aliases if alias.strip())]
    cves = sorted(item for item in candidates if item.upper().startswith("CVE-"))
    if cves:
        return cves[0].upper()
    return vuln_id.strip()


def _infer_severity(raw_severity: Any, description: str) -> str:
    if isinstance(raw_severity, str):
        mapped = {
            "critical": Finding.Severity.CRITICAL,
            "high": Finding.Severity.HIGH,
            "moderate": Finding.Severity.MEDIUM,
            "medium": Finding.Severity.MEDIUM,
            "low": Finding.Severity.LOW,
            "info": Finding.Severity.INFO,
        }.get(raw_severity.strip().lower())
        if mapped:
            return mapped
    lowered = description.lower()
    if any(keyword in lowered for keyword in _HIGH_IMPACT_KEYWORDS):
        return Finding.Severity.HIGH
    return Finding.Severity.MEDIUM


def parse_pip_audit(payload: Any, *, max_findings: int = 5000) -> list[ParsedFinding]:
    """Parse modern (`{"dependencies": [...]}`) or flat-list `[...]` pip-audit JSON."""
    if isinstance(payload, dict):
        if "dependencies" not in payload or not isinstance(payload["dependencies"], list):
            raise ScanParseError(
                "Invalid pip-audit report: expected a 'dependencies' list or top-level array."
            )
        dependencies: list[Any] = payload["dependencies"]
    elif isinstance(payload, list):
        dependencies = payload
    else:
        raise ScanParseError(
            "Invalid pip-audit report: root JSON value must be an object or array."
        )

    results: list[ParsedFinding] = []

    for entry in dependencies:
        if not isinstance(entry, dict):
            raise ScanParseError("Invalid pip-audit dependency entry.")
        pkg_name = entry.get("name")
        if not isinstance(pkg_name, str) or not pkg_name.strip():
            raise ScanParseError("pip-audit dependency entry is missing 'name'.")

        # Skipped entries (e.g. local editable packages) omit 'vulns' and include 'skip_reason'.
        if "vulns" not in entry and "skip_reason" in entry:
            continue

        vulns = entry.get("vulns")
        if not isinstance(vulns, list):
            raise ScanParseError(f"pip-audit entry '{pkg_name}' is missing a 'vulns' list.")

        version = str(entry.get("version") or "unknown").strip()
        normalized_pkg = _normalize_pypi_name(pkg_name)
        component_display = f"{pkg_name.strip()}=={version}"

        for vuln in vulns:
            if not isinstance(vuln, dict):
                raise ScanParseError(f"Invalid vulnerability object for '{pkg_name}'.")
            vuln_id = str(vuln.get("id") or "").strip()
            if not vuln_id:
                raise ScanParseError(f"Vulnerability in '{pkg_name}' is missing 'id'.")

            raw_aliases = vuln.get("aliases")
            aliases = (
                [str(a).strip() for a in raw_aliases if str(a).strip()]
                if isinstance(raw_aliases, list)
                else []
            )
            raw_fixes = vuln.get("fix_versions")
            fix_versions = (
                [str(v).strip() for v in raw_fixes if str(v).strip()]
                if isinstance(raw_fixes, list)
                else []
            )
            raw_desc = str(vuln.get("description") or "").strip()

            canonical_rule = _pick_canonical_rule_id(vuln_id, aliases)
            fingerprint = compute_fingerprint(
                tool=Finding.Source.PIP_AUDIT,
                rule_id=canonical_rule,
                component=f"pypi:{normalized_pkg}",
                location=normalized_pkg,
            )

            all_ids = [vuln_id, *(a for a in aliases if a != vuln_id)]
            title = f"{pkg_name.strip()} ({version}): {canonical_rule}"[:200]

            desc_lines = [
                f"**Package:** `{component_display}`",
                f"**Advisories:** {', '.join(f'`{aid}`' for aid in all_ids)}",
            ]
            if raw_desc:
                desc_lines.extend(["", raw_desc])

            if fix_versions:
                fixes_fmt = ", ".join(f"`{v}`" for v in fix_versions)
                recommendation = (
                    f"Upgrade `{pkg_name.strip()}` to a patched release ({fixes_fmt}) and "
                    "regenerate pinned requirements."
                )
            else:
                recommendation = (
                    f"No patched release is currently listed for `{pkg_name.strip()}` under "
                    f"`{vuln_id}`. Evaluate compensating controls or alternative libraries."
                )

            results.append(
                ParsedFinding(
                    title=title,
                    severity=_infer_severity(vuln.get("severity"), raw_desc),
                    category=Finding.Category.A06_VULNERABLE_COMPONENTS,
                    affected_component=component_display[:255],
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
