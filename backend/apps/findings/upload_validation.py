"""Strict validation and magic-byte inspection for uploaded audit evidence.

Client-supplied `Content-Type` headers and file extensions are never trusted:
1. File size is bounded strictly (`max_bytes`).
2. Real file type is determined from magic bytes / UTF-8 structural checks.
3. Active web formats (`text/html`, `image/svg+xml`, scripts, executables) are
   rejected outright so uploaded evidence can never become a stored-XSS vector.
4. Original filenames are sanitized for display/download metadata only; storage
   filenames are server-generated UUIDs.
"""

import json
import re
from dataclasses import dataclass
from pathlib import PurePath
from typing import IO

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f\"'\\/;]")
_ACTIVE_MARKUP_RE = re.compile(
    r"^\s*(?:<!doctype\s+html|<html[\s>]|<svg[\s>]|<script[\s>]|<\?xml[\s\S]{0,512}<(?:svg|html)[\s>])",
    re.IGNORECASE,
)


class EvidenceValidationError(ValueError):
    """Raised when an uploaded evidence file fails size or content inspection."""


@dataclass(frozen=True)
class VerifiedUpload:
    content_type: str
    extension: str
    size_bytes: int
    safe_original_filename: str


def sanitize_original_filename(raw_name: str | None, fallback_ext: str = "") -> str:
    """Strip path components and control characters from a user-supplied filename."""
    cleaned = raw_name or ""
    # Normalize Windows and POSIX separators before extracting the basename.
    basename = PurePath(cleaned.replace("\\", "/")).name
    basename = _CONTROL_CHARS_RE.sub("_", basename).strip(" .")
    if not basename:
        return f"evidence{fallback_ext}"
    return basename[:200]


def _detect_binary_magic(header: bytes, total_size: int) -> tuple[str, str] | None:
    if total_size >= 24 and header.startswith(b"\x89PNG\r\n\x1a\n") and header[12:16] == b"IHDR":
        return ("image/png", ".png")
    if total_size >= 4 and header.startswith(b"\xff\xd8\xff"):
        return ("image/jpeg", ".jpg")
    if total_size >= 6 and (header.startswith(b"GIF87a") or header.startswith(b"GIF89a")):
        return ("image/gif", ".gif")
    if total_size >= 12 and header.startswith(b"RIFF") and header[8:12] == b"WEBP":
        return ("image/webp", ".webp")
    # Require %PDF- at offset 0 so HTML+PDF polyglots are rejected.
    if total_size >= 8 and header.startswith(b"%PDF-"):
        return ("application/pdf", ".pdf")
    return None


def inspect_evidence_upload(
    file_obj: IO[bytes],
    *,
    original_name: str | None,
    declared_size: int | None,
    max_bytes: int,
) -> VerifiedUpload:
    """Read and verify an uploaded file, rewinding `file_obj` before returning."""
    if declared_size is not None and declared_size <= 0:
        raise EvidenceValidationError("Uploaded file is empty.")
    if declared_size is not None and declared_size > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise EvidenceValidationError(f"File exceeds the maximum allowed size ({limit_mb} MB).")

    file_obj.seek(0)
    data = file_obj.read(max_bytes + 1)
    file_obj.seek(0)

    size_bytes = len(data)
    if size_bytes == 0:
        raise EvidenceValidationError("Uploaded file is empty.")
    if size_bytes > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise EvidenceValidationError(f"File exceeds the maximum allowed size ({limit_mb} MB).")

    magic = _detect_binary_magic(data[:64], size_bytes)
    if magic is not None:
        content_type, extension = magic
        return VerifiedUpload(
            content_type=content_type,
            extension=extension,
            size_bytes=size_bytes,
            safe_original_filename=sanitize_original_filename(original_name, extension),
        )

    # Not one of the allowed binary formats: verify strict UTF-8 text or JSON
    # without NUL bytes or active HTML/SVG/script markup.
    if b"\x00" in data:
        raise EvidenceValidationError(
            "Unsupported or unsafe file type. Allowed formats: PNG, JPEG, GIF, WebP, "
            "PDF, JSON, and UTF-8 plain text."
        )

    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise EvidenceValidationError(
            "Unsupported or unsafe file type. Allowed formats: PNG, JPEG, GIF, WebP, "
            "PDF, JSON, and UTF-8 plain text."
        ) from error

    if _ACTIVE_MARKUP_RE.search(text[:2048]):
        raise EvidenceValidationError(
            "HTML and SVG files are not allowed as evidence uploads. "
            "Attach a screenshot or paste the markup as a text snippet instead."
        )

    stripped = text.strip()
    if stripped.startswith(("{", "[")):
        try:
            json.loads(stripped)
            return VerifiedUpload(
                content_type="application/json",
                extension=".json",
                size_bytes=size_bytes,
                safe_original_filename=sanitize_original_filename(original_name, ".json"),
            )
        except json.JSONDecodeError:
            pass

    return VerifiedUpload(
        content_type="text/plain",
        extension=".txt",
        size_bytes=size_bytes,
        safe_original_filename=sanitize_original_filename(original_name, ".txt"),
    )
