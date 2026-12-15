"""Generate a client-facing PDF report for a single audit project."""

import html
from collections import Counter
from datetime import datetime
from decimal import Decimal
from io import BytesIO
from typing import Any

from django.db.models import Case, Count, F, IntegerField, QuerySet, Value, When
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import (
    HRFlowable,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from apps.findings.models import Finding
from apps.projects.models import Project

_SEVERITY_RANK = Case(
    When(severity=Finding.Severity.CRITICAL, then=Value(5)),
    When(severity=Finding.Severity.HIGH, then=Value(4)),
    When(severity=Finding.Severity.MEDIUM, then=Value(3)),
    When(severity=Finding.Severity.LOW, then=Value(2)),
    When(severity=Finding.Severity.INFO, then=Value(1)),
    default=Value(0),
    output_field=IntegerField(),
)


def findings_for_report(project: Project) -> QuerySet[Finding]:
    """Findings ordered for a report, regardless of whether it is PDF or JSON."""
    return (
        Finding.objects.filter(project=project)
        .select_related("assignee", "created_by")
        .annotate(
            severity_rank=_SEVERITY_RANK,
            comment_count=Count("comments", distinct=True),
            evidence_count=Count("evidence_items", distinct=True),
        )
        .order_by("-severity_rank", F("cvss_score").desc(nulls_last=True), "created_at", "id")
    )


PAGE_WIDTH, PAGE_HEIGHT = A4
MARGIN = 18 * mm
CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN

_INK = HexColor("#0f172a")
_MUTED = HexColor("#64748b")
_LINE = HexColor("#e2e8f0")
_ACCENT = HexColor("#0d9488")
_PANEL = HexColor("#f8fafc")

_SEVERITY_ORDER = (
    Finding.Severity.CRITICAL,
    Finding.Severity.HIGH,
    Finding.Severity.MEDIUM,
    Finding.Severity.LOW,
    Finding.Severity.INFO,
)

_SEVERITY_COLORS: dict[str, HexColor] = {
    Finding.Severity.CRITICAL: HexColor("#b91c1c"),
    Finding.Severity.HIGH: HexColor("#c2410c"),
    Finding.Severity.MEDIUM: HexColor("#a16207"),
    Finding.Severity.LOW: HexColor("#1d4ed8"),
    Finding.Severity.INFO: HexColor("#475569"),
}

_OPEN_STATUSES = (Finding.Status.OPEN, Finding.Status.IN_PROGRESS)
_RESOLVED_STATUSES = (
    Finding.Status.FIXED,
    Finding.Status.VERIFIED,
    Finding.Status.CLOSED,
)


def _clean(value: object) -> str:
    """Normalize report text to characters supported by the built-in PDF fonts."""
    text = "" if value is None else str(value)
    return text.encode("cp1252", "replace").decode("cp1252")


def _rich(value: object) -> str:
    """Escape user-controlled text for ReportLab's mini-markup."""
    escaped = html.escape(_clean(value), quote=False)
    return escaped.replace("\r\n", "\n").replace("\n", "<br/>")


def _styles() -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    return {
        "eyebrow": ParagraphStyle(
            "ReportEyebrow",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=10,
            textColor=_ACCENT,
            spaceAfter=6,
        ),
        "title": ParagraphStyle(
            "ReportTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=24,
            leading=28,
            textColor=_INK,
            alignment=0,
            spaceAfter=4,
        ),
        "subtitle": ParagraphStyle(
            "ReportSubtitle",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=12,
            leading=16,
            textColor=_MUTED,
        ),
        "section": ParagraphStyle(
            "ReportSection",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=_INK,
            spaceBefore=16,
            spaceAfter=8,
        ),
        "body": ParagraphStyle(
            "ReportBody",
            parent=base["BodyText"],
            fontName="Helvetica",
            fontSize=9.5,
            leading=14,
            textColor=_INK,
            spaceAfter=6,
        ),
        "small": ParagraphStyle(
            "ReportSmall",
            parent=base["BodyText"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12,
            textColor=_MUTED,
            spaceAfter=4,
        ),
        "label": ParagraphStyle(
            "ReportLabel",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=11,
            textColor=_MUTED,
        ),
        "value": ParagraphStyle(
            "ReportValue",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=10,
            leading=13,
            textColor=_INK,
        ),
        "table_header": ParagraphStyle(
            "ReportTableHeader",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.5,
            leading=9,
            textColor=HexColor("#ffffff"),
        ),
        "table_cell": ParagraphStyle(
            "ReportTableCell",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.5,
            leading=10,
            textColor=_INK,
        ),
        "finding_title": ParagraphStyle(
            "ReportFindingTitle",
            parent=base["Heading3"],
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=14,
            textColor=_INK,
            spaceBefore=10,
            spaceAfter=4,
        ),
        "finding_meta": ParagraphStyle(
            "ReportFindingMeta",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8,
            leading=11,
            textColor=_MUTED,
            spaceAfter=6,
        ),
        "finding_body": ParagraphStyle(
            "ReportFindingBody",
            parent=base["BodyText"],
            fontName="Helvetica",
            fontSize=9,
            leading=13,
            textColor=_INK,
            spaceAfter=4,
        ),
    }


def _paragraphs(text: str, style: ParagraphStyle, *, fallback: str) -> list[Paragraph]:
    chunks = [chunk.strip() for chunk in text.replace("\r\n", "\n").split("\n\n") if chunk.strip()]
    if not chunks:
        chunks = [fallback]
    return [Paragraph(_rich(chunk), style) for chunk in chunks]


def _cell(value: object, style: ParagraphStyle) -> Paragraph:
    return Paragraph(_rich(value), style)


def _period(project: Project) -> str:
    start = project.start_date.strftime("%b %d, %Y") if project.start_date else "Not scheduled"
    end = project.end_date.strftime("%b %d, %Y") if project.end_date else "Ongoing"
    return f"{start} - {end}"


def _average_cvss(findings: list[Finding]) -> Decimal | None:
    scores = [finding.cvss_score for finding in findings if finding.cvss_score is not None]
    if not scores:
        return None
    return sum(scores, Decimal("0")) / Decimal(len(scores))


def _metadata_table(project: Project, styles: dict[str, ParagraphStyle]) -> Table:
    organization = project.organization
    rows = [
        [
            _cell("Prepared for", styles["label"]),
            _cell(project.client_name, styles["value"]),
            _cell("Organization", styles["label"]),
            _cell(organization.name, styles["value"]),
        ],
        [
            _cell("Engagement status", styles["label"]),
            _cell(project.get_status_display(), styles["value"]),
            _cell("Assessment period", styles["label"]),
            _cell(_period(project), styles["value"]),
        ],
        [
            _cell("Targets", styles["label"]),
            _cell(
                "\n".join(str(item) for item in project.target_urls) or "Not specified",
                styles["value"],
            ),
            _cell("Report date", styles["label"]),
            _cell(timezone.localtime().strftime("%b %d, %Y"), styles["value"]),
        ],
    ]
    table = Table(rows, colWidths=[27 * mm, 56 * mm, 30 * mm, 57 * mm])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), _PANEL),
                ("BOX", (0, 0), (-1, -1), 0.5, _LINE),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, _LINE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    return table


def _severity_table(
    counts: Counter[str],
    total: int,
    styles: dict[str, ParagraphStyle],
) -> Table:
    rows: list[list[Any]] = [
        [
            Paragraph("Severity", styles["table_header"]),
            Paragraph("Findings", styles["table_header"]),
            Paragraph("Share", styles["table_header"]),
        ]
    ]
    for severity in _SEVERITY_ORDER:
        count = counts.get(severity, 0)
        share = "—" if total == 0 else f"{round(count / total * 100)}%"
        rows.append(
            [
                _cell(Finding.Severity(severity).label, styles["table_cell"]),
                _cell(str(count), styles["table_cell"]),
                _cell(share, styles["table_cell"]),
            ]
        )
    rows.append(
        [
            _cell("Total", styles["table_cell"]),
            _cell(str(total), styles["table_cell"]),
            _cell("100%" if total else "—", styles["table_cell"]),
        ]
    )

    table = Table(rows, colWidths=[45 * mm, 25 * mm, 25 * mm], hAlign="LEFT")
    style_commands: list[tuple[Any, ...]] = [
        ("BACKGROUND", (0, 0), (-1, 0), _INK),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("BACKGROUND", (0, -1), (-1, -1), _PANEL),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, _LINE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    for index, severity in enumerate(_SEVERITY_ORDER, start=1):
        style_commands.append(("TEXTCOLOR", (0, index), (0, index), _SEVERITY_COLORS[severity]))
    table.setStyle(TableStyle(style_commands))
    return table


def _status_table(counts: Counter[str], styles: dict[str, ParagraphStyle]) -> Table:
    open_total = sum(counts.get(status, 0) for status in _OPEN_STATUSES)
    resolved_total = sum(counts.get(status, 0) for status in _RESOLVED_STATUSES)
    known = set(_OPEN_STATUSES) | set(_RESOLVED_STATUSES)
    other_total = sum(count for status, count in counts.items() if status not in known)

    rows: list[list[Any]] = [
        [Paragraph("State", styles["table_header"]), Paragraph("Findings", styles["table_header"])],
        [
            _cell("Open / in progress", styles["table_cell"]),
            _cell(str(open_total), styles["table_cell"]),
        ],
        [
            _cell("Fixed / verified / closed", styles["table_cell"]),
            _cell(str(resolved_total), styles["table_cell"]),
        ],
    ]
    if other_total:
        rows.append(
            [
                _cell("Accepted risk / false positive", styles["table_cell"]),
                _cell(str(other_total), styles["table_cell"]),
            ]
        )
    table = Table(rows, colWidths=[50 * mm, 25 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), _INK),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, _LINE),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return table


def _category_table(
    findings: list[Finding],
    total: int,
    styles: dict[str, ParagraphStyle],
) -> Table:
    counts = Counter(finding.category for finding in findings)
    rows: list[list[Any]] = [
        [
            Paragraph("OWASP category", styles["table_header"]),
            Paragraph("Findings", styles["table_header"]),
            Paragraph("Share", styles["table_header"]),
        ]
    ]
    for value, label in Finding.Category.choices:
        count = counts.get(value, 0)
        if count == 0:
            continue
        share = "—" if total == 0 else f"{round(count / total * 100)}%"
        rows.append(
            [
                _cell(label, styles["table_cell"]),
                _cell(str(count), styles["table_cell"]),
                _cell(share, styles["table_cell"]),
            ]
        )
    if len(rows) == 1:
        rows.append(
            [
                _cell("No categorized findings", styles["table_cell"]),
                _cell("0", styles["table_cell"]),
                _cell("—", styles["table_cell"]),
            ]
        )
    table = Table(rows, colWidths=[80 * mm, 22 * mm, 22 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), _INK),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, _LINE),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return table


def _findings_table(findings: list[Finding], styles: dict[str, ParagraphStyle]) -> Table:
    header = [
        Paragraph("#", styles["table_header"]),
        Paragraph("Severity", styles["table_header"]),
        Paragraph("CVSS", styles["table_header"]),
        Paragraph("Status", styles["table_header"]),
        Paragraph("Category", styles["table_header"]),
        Paragraph("Title", styles["table_header"]),
        Paragraph("Source", styles["table_header"]),
    ]
    rows: list[list[Any]] = [header]
    for index, finding in enumerate(findings, start=1):
        rows.append(
            [
                _cell(str(index), styles["table_cell"]),
                _cell(finding.get_severity_display(), styles["table_cell"]),
                _cell(
                    "—" if finding.cvss_score is None else f"{finding.cvss_score:.1f}",
                    styles["table_cell"],
                ),
                _cell(finding.get_status_display(), styles["table_cell"]),
                _cell(finding.get_category_display(), styles["table_cell"]),
                _cell(finding.title, styles["table_cell"]),
                _cell(finding.get_source_display(), styles["table_cell"]),
            ]
        )
    table = Table(
        rows,
        colWidths=[8 * mm, 19 * mm, 11 * mm, 22 * mm, 31 * mm, 60 * mm, 19 * mm],
        repeatRows=1,
    )
    style_commands: list[tuple[Any, ...]] = [
        ("BACKGROUND", (0, 0), (-1, 0), _INK),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, _LINE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]
    for index, finding in enumerate(findings, start=1):
        style_commands.append(
            ("TEXTCOLOR", (1, index), (1, index), _SEVERITY_COLORS[finding.severity])
        )
    table.setStyle(TableStyle(style_commands))
    return table


def _finding_block(
    index: int,
    finding: Finding,
    styles: dict[str, ParagraphStyle],
) -> list[Any]:
    heading = Paragraph(f"{index:02d} · {_rich(finding.title)}", styles["finding_title"])
    meta_parts = [
        f"<b>Severity</b> {_rich(finding.get_severity_display())}",
        f"<b>CVSS</b> {'—' if finding.cvss_score is None else f'{finding.cvss_score:.1f}'}",
        f"<b>Status</b> {_rich(finding.get_status_display())}",
        f"<b>Source</b> {_rich(finding.get_source_display())}",
        f"<b>Category</b> {_rich(finding.get_category_display())}",
    ]
    meta = Paragraph(" · ".join(meta_parts), styles["finding_meta"])

    details: list[Any] = [heading, meta]
    if finding.affected_component:
        details.append(
            Paragraph(
                f"<b>Affected component:</b> {_rich(finding.affected_component)}",
                styles["finding_body"],
            )
        )

    details.append(Paragraph("Description", styles["label"]))
    details.extend(
        _paragraphs(
            finding.description, styles["finding_body"], fallback="No description provided."
        )
    )
    details.append(Paragraph("Recommendation", styles["label"]))
    details.extend(
        _paragraphs(
            finding.recommendation, styles["finding_body"], fallback="No recommendation recorded."
        )
    )

    comment_count = int(getattr(finding, "comment_count", 0))
    evidence_count = int(getattr(finding, "evidence_count", 0))
    details.append(
        Paragraph(
            f"{comment_count} comment(s) · {evidence_count} evidence attachment(s) "
            "retained in the platform.",
            styles["small"],
        )
    )
    details.append(Spacer(1, 4 * mm))
    return details


def _draw_footer(canvas: Canvas, doc: SimpleDocTemplate) -> None:
    canvas.saveState()
    canvas.setStrokeColor(_LINE)
    canvas.setLineWidth(0.5)
    canvas.line(MARGIN, 16 * mm, PAGE_WIDTH - MARGIN, 16 * mm)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(_MUTED)
    canvas.drawString(MARGIN, 11 * mm, _clean("Audit · Confidential security assessment"))
    canvas.drawRightString(PAGE_WIDTH - MARGIN, 11 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build_project_report(
    project: Project,
    findings: list[Finding],
    *,
    generated_at: datetime | None = None,
) -> bytes:
    """Render the complete project report and return the PDF bytes."""
    generated_at = generated_at or timezone.localtime()
    styles = _styles()
    total = len(findings)
    severity_counts = Counter(finding.severity for finding in findings)
    status_counts = Counter(finding.status for finding in findings)
    average_cvss = _average_cvss(findings)
    critical_and_high = severity_counts.get(Finding.Severity.CRITICAL, 0) + severity_counts.get(
        Finding.Severity.HIGH, 0
    )

    story: list[Any] = [
        Spacer(1, 8 * mm),
        Paragraph("SECURITY ASSESSMENT REPORT", styles["eyebrow"]),
        Paragraph(_rich(project.name), styles["title"]),
        Paragraph(_rich(f"Prepared for {project.client_name}"), styles["subtitle"]),
        Spacer(1, 6 * mm),
        _metadata_table(project, styles),
        Spacer(1, 4 * mm),
        Paragraph(
            f"Generated on {generated_at.strftime('%B %d, %Y at %H:%M')} from the live findings "
            f"register of {_clean(project.organization.name)}.",
            styles["small"],
        ),
        HRFlowable(width="100%", thickness=0.6, color=_LINE, spaceBefore=8, spaceAfter=4),
    ]

    if project.description.strip():
        story.append(Paragraph("Engagement overview", styles["section"]))
        story.extend(
            _paragraphs(
                project.description,
                styles["body"],
                fallback="No engagement overview recorded.",
            )
        )

    story.append(Paragraph("Executive summary", styles["section"]))
    summary = (
        f"This assessment currently tracks <b>{total}</b> finding(s) for "
        f"{_rich(project.name)}. {critical_and_high} are rated critical or high severity, and "
        f"{sum(status_counts.get(status, 0) for status in _RESOLVED_STATUSES)} have reached a "
        f"resolved state (fixed, verified, or closed)."
    )
    if average_cvss is not None:
        summary += (
            f" The average CVSS v3.1 base score across scored findings is {average_cvss:.1f}."
        )
    story.append(Paragraph(summary, styles["body"]))
    story.append(Paragraph("Findings by severity", styles["label"]))
    story.append(_severity_table(severity_counts, total, styles))
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph("Findings by workflow state", styles["label"]))
    story.append(_status_table(status_counts, styles))

    story.append(Paragraph("OWASP Top 10 coverage", styles["section"]))
    story.append(_category_table(findings, total, styles))

    story.append(Paragraph("Findings register", styles["section"]))
    if findings:
        story.append(_findings_table(findings, styles))
    else:
        story.append(
            Paragraph(
                "No findings have been recorded for this engagement yet.",
                styles["body"],
            )
        )

    story.append(Paragraph("Detailed findings", styles["section"]))
    if findings:
        for index, finding in enumerate(findings, start=1):
            block = _finding_block(index, finding, styles)
            story.append(KeepTogether(block[:2]))
            story.extend(block[2:])
    else:
        story.append(
            Paragraph(
                "There are no detailed findings to report at this time.",
                styles["body"],
            )
        )

    story.append(Paragraph("Scope and methodology", styles["section"]))
    sources = sorted({finding.get_source_display() for finding in findings})
    source_text = ", ".join(sources) if sources else "manual reporting"
    story.extend(
        _paragraphs(
            "Findings were consolidated from " + source_text + " into a single register. Severity, "
            "CVSS v3.1 base scores, workflow state, and OWASP Top 10 category are tracked per "
            "finding. Scores are computed server-side from the submitted CVSS vector, and the "
            "workflow enforces validated status transitions from discovery through verification. "
            "Comments and evidence attachments referenced above remain available in the platform.",
            styles["body"],
            fallback="",
        )
    )

    buffer = BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=MARGIN,
        rightMargin=MARGIN,
        topMargin=MARGIN,
        bottomMargin=22 * mm,
        title=_clean(f"{project.name} — Security Assessment Report"),
        author=_clean(project.organization.name),
        subject=_clean(f"Security assessment for {project.client_name}"),
    )
    document.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buffer.getvalue()
