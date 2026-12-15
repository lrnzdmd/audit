"""Parser for `nuclei -je` (JSON array) and `nuclei -jsonl` (JSON Lines) output."""

from typing import Any
from urllib.parse import urlsplit

from apps.findings.cvss import InvalidCVSSVectorError, calculate_cvss_v31_base_score
from apps.findings.models import Finding

from .base import (
    ParsedFinding,
    ScanParseError,
    category_from_cwe_or_owasp,
    compute_fingerprint,
)

_NUCLEI_SEVERITY_MAP: dict[str, str] = {
    "critical": Finding.Severity.CRITICAL,
    "high": Finding.Severity.HIGH,
    "medium": Finding.Severity.MEDIUM,
    "low": Finding.Severity.LOW,
    "info": Finding.Severity.INFO,
    "unknown": Finding.Severity.INFO,
}


def _normalize_target_location(raw_target: str) -> tuple[str, str]:
    """Return `(host_or_target, normalized_origin_and_path)` stripping volatile query noise."""
    cleaned = raw_target.strip()
    if not cleaned:
        return ("unknown", "unknown")
    try:
        parts = urlsplit(cleaned)
    except ValueError:
        return (cleaned, cleaned)
    if parts.scheme and parts.netloc:
        host = parts.netloc.lower()
        path = parts.path or "/"
        return (host, f"{parts.scheme.lower()}://{host}{path}")
    return (cleaned, cleaned)


def _validated_cvss_v31(raw: Any) -> str:
    if not isinstance(raw, str) or not raw.strip():
        return ""
    candidate = raw.strip()
    try:
        calculate_cvss_v31_base_score(candidate)
    except InvalidCVSSVectorError:
        return ""
    return candidate


def parse_nuclei(payload: Any, *, max_findings: int = 5000) -> list[ParsedFinding]:
    """Parse a list of nuclei match objects (loaded from JSON array or JSON Lines)."""
    if not isinstance(payload, list):
        raise ScanParseError(
            "Invalid nuclei report: expected a JSON array (`nuclei -je`) or JSON Lines (`-jsonl`)."
        )

    results: list[ParsedFinding] = []

    for item in payload:
        if not isinstance(item, dict):
            raise ScanParseError("Invalid nuclei match entry: expected JSON object.")

        template_id = str(item.get("template-id") or item.get("templateID") or "").strip()
        info = item.get("info")
        if not template_id or not isinstance(info, dict):
            raise ScanParseError(
                "Invalid nuclei match entry: expected 'template-id' and 'info' fields."
            )

        name = str(info.get("name") or template_id).strip()
        raw_sev = str(info.get("severity") or "info").strip().lower()
        severity = _NUCLEI_SEVERITY_MAP.get(raw_sev, Finding.Severity.INFO)

        matched_at = str(
            item.get("matched-at") or item.get("matched") or item.get("host") or ""
        ).strip()
        host_field = str(item.get("host") or matched_at).strip()
        host, norm_location = _normalize_target_location(matched_at or host_field)

        matcher_name = str(item.get("matcher-name") or "").strip()
        rule_key = f"{template_id}:{matcher_name}" if matcher_name else template_id

        classification = info.get("classification")
        if not isinstance(classification, dict):
            classification = {}

        cvss_vector = _validated_cvss_v31(classification.get("cvss-metrics"))
        raw_cwes = classification.get("cwe-id")
        cwe_list: list[str | int] = (
            [str(c).strip() for c in raw_cwes if str(c).strip()]
            if isinstance(raw_cwes, list)
            else ([str(raw_cwes).strip()] if raw_cwes else [])
        )
        category = category_from_cwe_or_owasp(
            cwe_ids=cwe_list,
            fallback=Finding.Category.A05_SECURITY_MISCONFIGURATION,
        )

        fingerprint = compute_fingerprint(
            tool=Finding.Source.NUCLEI,
            rule_id=rule_key,
            component=host,
            location=norm_location,
        )

        description_text = str(info.get("description") or "").strip()
        remediation_text = str(info.get("remediation") or "").strip()
        raw_refs = info.get("reference")
        references = (
            [str(r).strip() for r in raw_refs if str(r).strip().startswith(("https://", "http://"))]
            if isinstance(raw_refs, list)
            else []
        )

        desc_lines = [
            f"**Template:** `{template_id}`" + (f" (`{matcher_name}`)" if matcher_name else ""),
            f"**Matched target:** `{matched_at or host}`",
        ]
        if cwe_list:
            desc_lines.append(f"**CWE:** {', '.join(f'`{c}`' for c in cwe_list)}")
        if description_text:
            desc_lines.extend(["", description_text])
        if references:
            desc_lines.append("")
            desc_lines.extend(f"- [{ref}]({ref})" for ref in references[:5])

        recommendation = (
            remediation_text
            if remediation_text
            else f"Investigate and remediate `{template_id}` on `{matched_at or host}`."
        )

        results.append(
            ParsedFinding(
                title=f"{name} ({host})"[:200],
                severity=severity,
                category=category,
                affected_component=(matched_at or host)[:255],
                cvss_vector=cvss_vector,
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
