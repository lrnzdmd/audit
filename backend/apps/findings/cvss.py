"""Server-side CVSS v3.1 Base Score calculator.

Implements the official FIRST CVSS v3.1 specification (including Appendix A
integer-scaled Roundup) so numeric scores are always authoritative and can
never be forged by a client.
"""

import re
from decimal import Decimal

_VECTOR_RE = re.compile(
    r"^CVSS:3\.1/"
    r"AV:(?P<AV>[NALP])/"
    r"AC:(?P<AC>[LH])/"
    r"PR:(?P<PR>[NLH])/"
    r"UI:(?P<UI>[NR])/"
    r"S:(?P<S>[UC])/"
    r"C:(?P<C>[NLH])/"
    r"I:(?P<I>[NLH])/"
    r"A:(?P<A>[NLH])$"
)

_AV_WEIGHTS: dict[str, float] = {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.20}
_AC_WEIGHTS: dict[str, float] = {"L": 0.77, "H": 0.44}
_PR_UNCHANGED: dict[str, float] = {"N": 0.85, "L": 0.62, "H": 0.27}
_PR_CHANGED: dict[str, float] = {"N": 0.85, "L": 0.68, "H": 0.50}
_UI_WEIGHTS: dict[str, float] = {"N": 0.85, "R": 0.62}
_CIA_WEIGHTS: dict[str, float] = {"N": 0.00, "L": 0.22, "H": 0.56}


class InvalidCVSSVectorError(ValueError):
    """Raised when a CVSS v3.1 base vector string is malformed."""


def _roundup(value: float) -> Decimal:
    """Official FIRST CVSS v3.1 Roundup function (Appendix A)."""
    int_input = round(value * 100000)
    if int_input % 10000 == 0:
        return Decimal(int_input // 10000) / Decimal(10)
    return Decimal((int_input // 10000) + 1) / Decimal(10)


def calculate_cvss_v31_base_score(vector: str) -> Decimal:
    """Parse a CVSS v3.1 base vector string and return its Base Score (0.0-10.0)."""
    match = _VECTOR_RE.match(vector.strip())
    if not match:
        raise InvalidCVSSVectorError(
            "Invalid CVSS v3.1 vector. Expected format: "
            "CVSS:3.1/AV:<N|A|L|P>/AC:<L|H>/PR:<N|L|H>/UI:<N|R>/S:<U|C>/C:<N|L|H>/I:<N|L|H>/A:<N|L|H>"
        )

    scope = match.group("S")
    av = _AV_WEIGHTS[match.group("AV")]
    ac = _AC_WEIGHTS[match.group("AC")]
    pr = (_PR_CHANGED if scope == "C" else _PR_UNCHANGED)[match.group("PR")]
    ui = _UI_WEIGHTS[match.group("UI")]
    c = _CIA_WEIGHTS[match.group("C")]
    i = _CIA_WEIGHTS[match.group("I")]
    a = _CIA_WEIGHTS[match.group("A")]

    iss = 1.0 - ((1.0 - c) * (1.0 - i) * (1.0 - a))
    impact = 6.42 * iss if scope == "U" else 7.52 * (iss - 0.029) - 3.25 * ((iss - 0.02) ** 15)

    if impact <= 0:
        return Decimal("0.0")

    exploitability = 8.22 * av * ac * pr * ui
    if scope == "U":
        raw_score = min(impact + exploitability, 10.0)
    else:
        raw_score = min(1.08 * (impact + exploitability), 10.0)

    return _roundup(raw_score)


def severity_for_cvss_score(score: Decimal) -> str:
    """Map a CVSS v3.1 base score to its qualitative severity rating."""
    if score >= Decimal("9.0"):
        return "critical"
    if score >= Decimal("7.0"):
        return "high"
    if score >= Decimal("4.0"):
        return "medium"
    if score >= Decimal("0.1"):
        return "low"
    return "info"
