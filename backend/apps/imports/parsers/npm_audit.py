"""Parser for `npm audit --json` output (npm v7+ auditReportVersion 2 and npm v6)."""

import re
from typing import Any

from apps.findings.cvss import InvalidCVSSVectorError, calculate_cvss_v31_base_score
from apps.findings.models import Finding

from .base import ParsedFinding, ScanParseError, compute_fingerprint

_GHSA_RE = re.compile(r"(GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4})", re.IGNORECASE)

_NPM_SEVERITY_MAP: dict[str, str] = {
    "critical": Finding.Severity.CRITICAL,
    "high": Finding.Severity.HIGH,
    "moderate": Finding.Severity.MEDIUM,
    "medium": Finding.Severity.MEDIUM,
    "low": Finding.Severity.LOW,
    "info": Finding.Severity.INFO,
}


def _map_npm_severity(raw: Any) -> str:
    if isinstance(raw, str):
        return _NPM_SEVERITY_MAP.get(raw.strip().lower(), Finding.Severity.MEDIUM)
    return Finding.Severity.MEDIUM


def _validated_cvss_v31(raw_vector: Any) -> str:
    if not isinstance(raw_vector, str) or not raw_vector.strip():
        return ""
    candidate = raw_vector.strip()
    try:
        calculate_cvss_v31_base_score(candidate)
    except InvalidCVSSVectorError:
        return ""
    return candidate


def _extract_rule_id(advisory: dict[str, Any]) -> str:
    url = str(advisory.get("url") or "")
    ghsa_match = _GHSA_RE.search(url)
    if ghsa_match:
        return ghsa_match.group(1).upper()
    cves = advisory.get("cves")
    if isinstance(cves, list):
        cve_list = sorted(str(c).strip().upper() for c in cves if str(c).strip())
        if cve_list:
            return cve_list[0]
    source = advisory.get("source") or advisory.get("id")
    if source is not None and str(source).strip():
        return f"NPM-{str(source).strip()}"
    return str(advisory.get("title") or "npm-advisory").strip()


def _format_fix_recommendation(pkg_name: str, fix_available: Any) -> str:
    if isinstance(fix_available, dict):
        fix_pkg = str(fix_available.get("name") or pkg_name)
        fix_ver = str(fix_available.get("version") or "").strip()
        major_note = (
            " (includes a breaking semver-major update)"
            if fix_available.get("isSemVerMajor")
            else ""
        )
        target = f"`{fix_pkg}@{fix_ver}`" if fix_ver else f"`{fix_pkg}`"
        return f"Update {target}{major_note} and lock `package-lock.json`."
    if fix_available is True:
        return f"Run `npm audit fix` to upgrade `{pkg_name}` to a non-vulnerable version."
    return (
        f"No automated fix is currently available for `{pkg_name}`. "
        "Review upstream advisory mitigations or replace the dependency."
    )


def _parse_v7_vulnerabilities(
    vulnerabilities: dict[str, Any],
    *,
    max_findings: int,
) -> list[ParsedFinding]:
    results: list[ParsedFinding] = []

    for key, entry in vulnerabilities.items():
        if not isinstance(entry, dict):
            raise ScanParseError(f"Invalid npm audit vulnerability entry for '{key}'.")
        pkg_name = str(entry.get("name") or key).strip()
        if not pkg_name:
            continue

        via = entry.get("via")
        if not isinstance(via, list):
            raise ScanParseError(f"npm audit entry '{pkg_name}' is missing a 'via' array.")

        # Direct advisories are dict entries inside `via`; string items are
        # transitive pointers to another package already present in `vulnerabilities`.
        direct_advisories = [item for item in via if isinstance(item, dict)]
        if not direct_advisories:
            continue

        vuln_range = str(entry.get("range") or "").strip()
        component_display = f"{pkg_name}@{vuln_range}" if vuln_range else pkg_name
        fix_recommendation = _format_fix_recommendation(pkg_name, entry.get("fixAvailable"))

        for advisory in direct_advisories:
            rule_id = _extract_rule_id(advisory)
            adv_title = str(advisory.get("title") or rule_id).strip()
            severity = _map_npm_severity(advisory.get("severity") or entry.get("severity"))

            cvss_obj = advisory.get("cvss")
            cvss_vector = (
                _validated_cvss_v31(cvss_obj.get("vectorString"))
                if isinstance(cvss_obj, dict)
                else ""
            )

            url = str(advisory.get("url") or "").strip()
            raw_cwes = advisory.get("cwe")
            cwes = (
                [str(c).strip() for c in raw_cwes if str(c).strip()]
                if isinstance(raw_cwes, list)
                else []
            )

            desc_lines = [
                f"**Package:** `{component_display}`",
                f"**Advisory:** `{rule_id}` — {adv_title}",
            ]
            if cwes:
                desc_lines.append(f"**CWE:** {', '.join(f'`{c}`' for c in cwes)}")
            if url.startswith(("https://", "http://")):
                desc_lines.append(f"**Reference:** [{url}]({url})")

            fingerprint = compute_fingerprint(
                tool=Finding.Source.NPM_AUDIT,
                rule_id=rule_id,
                component=f"npm:{pkg_name.lower()}",
                location=pkg_name.lower(),
            )

            results.append(
                ParsedFinding(
                    title=f"{pkg_name}: {adv_title} ({rule_id})"[:200],
                    severity=severity,
                    category=Finding.Category.A06_VULNERABLE_COMPONENTS,
                    affected_component=component_display[:255],
                    cvss_vector=cvss_vector,
                    description="\n".join(desc_lines),
                    recommendation=fix_recommendation,
                    fingerprint=fingerprint,
                )
            )
            if len(results) > max_findings:
                raise ScanParseError(
                    f"Scan report exceeds the maximum supported finding count ({max_findings})."
                )

    return results


def _parse_v6_advisories(
    advisories: dict[str, Any],
    *,
    max_findings: int,
) -> list[ParsedFinding]:
    results: list[ParsedFinding] = []

    for adv_key, advisory in advisories.items():
        if not isinstance(advisory, dict):
            raise ScanParseError(f"Invalid npm v6 advisory '{adv_key}'.")
        pkg_name = str(advisory.get("module_name") or "").strip()
        if not pkg_name:
            raise ScanParseError(f"npm v6 advisory '{adv_key}' is missing 'module_name'.")

        rule_id = _extract_rule_id({**advisory, "id": advisory.get("id") or adv_key})
        adv_title = str(advisory.get("title") or rule_id).strip()
        vuln_range = str(advisory.get("vulnerable_versions") or "").strip()
        patched = str(advisory.get("patched_versions") or "").strip()
        overview = str(advisory.get("overview") or "").strip()
        url = str(advisory.get("url") or "").strip()

        component_display = f"{pkg_name}@{vuln_range}" if vuln_range else pkg_name
        desc_lines = [
            f"**Package:** `{component_display}`",
            f"**Advisory:** `{rule_id}` — {adv_title}",
        ]
        if url.startswith(("https://", "http://")):
            desc_lines.append(f"**Reference:** [{url}]({url})")
        if overview:
            desc_lines.extend(["", overview])

        recommendation = (
            f"Upgrade `{pkg_name}` to match `{patched}`."
            if patched and patched != "<0.0.0"
            else str(advisory.get("recommendation") or f"Review mitigations for `{pkg_name}`.")
        )

        fingerprint = compute_fingerprint(
            tool=Finding.Source.NPM_AUDIT,
            rule_id=rule_id,
            component=f"npm:{pkg_name.lower()}",
            location=pkg_name.lower(),
        )

        results.append(
            ParsedFinding(
                title=f"{pkg_name}: {adv_title} ({rule_id})"[:200],
                severity=_map_npm_severity(advisory.get("severity")),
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


def parse_npm_audit(payload: Any, *, max_findings: int = 5000) -> list[ParsedFinding]:
    """Parse npm v7+ (`vulnerabilities`) or legacy npm v6 (`advisories`) JSON reports."""
    if not isinstance(payload, dict):
        raise ScanParseError("Invalid npm audit report: root JSON value must be an object.")

    if isinstance(payload.get("vulnerabilities"), dict):
        return _parse_v7_vulnerabilities(payload["vulnerabilities"], max_findings=max_findings)
    if isinstance(payload.get("advisories"), dict):
        return _parse_v6_advisories(payload["advisories"], max_findings=max_findings)

    raise ScanParseError(
        "Invalid npm audit report: expected a 'vulnerabilities' or 'advisories' object."
    )
