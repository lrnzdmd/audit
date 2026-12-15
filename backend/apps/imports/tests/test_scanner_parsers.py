import json
from typing import Any

import pytest

from apps.findings.models import Finding
from apps.imports.parsers import (
    ScanParseError,
    load_and_parse_scan,
    load_bounded_json_or_jsonl,
    parse_bandit,
    parse_nuclei,
    parse_semgrep,
)

BANDIT_REPORT: dict[str, Any] = {
    "results": [
        {
            "test_id": "B608",
            "test_name": "hardcoded_sql_expressions",
            "issue_text": "Possible SQL injection vector through string-based query construction.",
            "filename": "./app/db/users.py",
            "line_number": 42,
            "issue_severity": "high",
            "issue_confidence": "MEDIUM",
            "code": "query = 'SELECT * FROM users WHERE id = ' + user_id",
            "issue_cwe": {
                "id": 89,
                "link": "https://cwe.mitre.org/data/definitions/89.html",
            },
            "more_info": "https://bandit.readthedocs.io/en/latest/plugins/b608_hardcoded_sql_expressions.html",
        }
    ]
}

SEMGREP_REPORT: dict[str, Any] = {
    "results": [
        {
            "check_id": "python.django.security.injection.raw-html-format",
            "path": "app/views.py",
            "start": {"line": 17},
            "extra": {
                "message": "Detected user input flowing into a raw HTML response.",
                "severity": "ERROR",
                "lines": "return HttpResponse(f'<h1>{name}</h1>')",
                "fix": "return render(request, 'home.html', {'name': name})",
                "metadata": {
                    "cwe": ["CWE-79: Improper Neutralization of Input"],
                    "owasp": ["A03:2021 - Injection"],
                    "references": ["https://owasp.org/Top10/A03_2021-Injection/"],
                },
            },
        }
    ]
}

NUCLEI_MATCH: dict[str, Any] = {
    "template-id": "CVE-2021-44228",
    "info": {
        "name": "Apache Log4j2 Remote Code Injection",
        "severity": "critical",
        "description": "JNDI lookup in log messages allows remote code execution.",
        "remediation": "Upgrade Log4j to 2.17.1 or later.",
        "classification": {
            "cwe-id": ["CWE-502"],
            "cvss-metrics": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H",
        },
        "reference": ["https://logging.apache.org/log4j/2.x/security.html"],
    },
    "matched-at": "https://app.example.test:8443/login?next=/admin",
    "host": "https://app.example.test:8443",
    "matcher-name": "word",
}


def test_bandit_maps_severity_cwe_and_normalizes_paths() -> None:
    findings = parse_bandit(BANDIT_REPORT)
    assert len(findings) == 1
    finding = findings[0]
    assert finding.severity == Finding.Severity.HIGH
    assert finding.category == Finding.Category.A03_INJECTION
    assert finding.affected_component == "app/db/users.py:42"
    assert "B608" in finding.title
    assert "CWE-89" in finding.description
    assert finding.cvss_vector == ""

    windows_path = json.loads(json.dumps(BANDIT_REPORT))
    windows_path["results"][0]["filename"] = "app\\db\\users.py"
    assert parse_bandit(windows_path)[0].fingerprint == finding.fingerprint


def test_semgrep_maps_owasp_tag_and_includes_fix() -> None:
    finding = parse_semgrep(SEMGREP_REPORT)[0]
    assert finding.severity == Finding.Severity.HIGH
    assert finding.category == Finding.Category.A03_INJECTION
    assert finding.affected_component == "app/views.py:17"
    assert "suggested fix" in finding.recommendation
    assert "<h1>" not in finding.recommendation


def test_nuclei_accepts_json_array_and_jsonl_and_strips_volatile_query() -> None:
    array_findings = parse_nuclei([NUCLEI_MATCH])
    assert len(array_findings) == 1
    finding = array_findings[0]
    assert finding.severity == Finding.Severity.CRITICAL
    assert finding.category == Finding.Category.A08_INTEGRITY_FAILURES
    assert finding.cvss_vector == NUCLEI_MATCH["info"]["classification"]["cvss-metrics"]
    assert finding.affected_component == "https://app.example.test:8443/login?next=/admin"
    assert "https://app.example.test:8443/login" in finding.description

    jsonl = json.dumps(NUCLEI_MATCH).encode("utf-8")
    entries = load_bounded_json_or_jsonl(jsonl, max_bytes=10_000, max_depth=10)
    assert entries == [NUCLEI_MATCH]
    assert parse_nuclei(entries)[0].fingerprint == finding.fingerprint


def test_invalid_cvss_is_dropped_instead_of_failing_the_import() -> None:
    payload = json.loads(json.dumps(NUCLEI_MATCH))
    payload["info"]["classification"]["cvss-metrics"] = "CVSS:3.1/not-a-vector"
    assert parse_nuclei([payload])[0].cvss_vector == ""


def test_finding_limit_and_malformed_reports_are_rejected() -> None:
    with pytest.raises(ScanParseError, match="maximum supported finding count"):
        parse_bandit(BANDIT_REPORT, max_findings=0)
    with pytest.raises(ScanParseError, match="Invalid Semgrep report"):
        parse_semgrep({"results": "nope"})
    with pytest.raises(ScanParseError, match="Invalid Bandit result entry"):
        parse_bandit({"results": [{"filename": "app.py"}]})
    with pytest.raises(ScanParseError, match="Invalid JSON Lines entry"):
        load_bounded_json_or_jsonl(b'{"a": 1}\nnot-json', max_bytes=100, max_depth=5)


def test_dispatch_loads_json_and_jsonl_for_the_requested_tool() -> None:
    bandit = load_and_parse_scan(
        tool="bandit",
        raw_bytes=json.dumps(BANDIT_REPORT).encode("utf-8"),
        max_bytes=100_000,
        max_depth=10,
        max_findings=100,
    )
    assert bandit[0].severity == Finding.Severity.HIGH

    nuclei = load_and_parse_scan(
        tool="nuclei",
        raw_bytes=json.dumps(NUCLEI_MATCH).encode("utf-8") + b"\n",
        max_bytes=100_000,
        max_depth=10,
        max_findings=100,
    )
    assert nuclei[0].category == Finding.Category.A08_INTEGRITY_FAILURES
