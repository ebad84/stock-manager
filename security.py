"""Security helpers: outbound URL validation, path confinement, and upload sanitization."""

from __future__ import annotations

import ipaddress
import os
import re
import socket
from pathlib import Path
from typing import Optional, Tuple
from urllib.parse import urlparse

ALLOWED_IMAGE_EXTS = {"jpg", "jpeg", "png", "webp", "gif"}

ALLOWED_ATTACHMENT_EXTS = {
    "jpg",
    "jpeg",
    "png",
    "webp",
    "gif",
    "pdf",
    "txt",
    "md",
    "csv",
    "zip",
    "rar",
    "7z",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "svg",
    "sch",
    "pcb",
    "kicad_pcb",
    "kicad_sch",
    "step",
    "stl",
    "hex",
    "bin",
}

INLINE_SAFE_EXTS = {"jpg", "jpeg", "png", "webp", "gif", "pdf"}

MAX_IMAGE_BYTES = 8 * 1024 * 1024  # 8 MB
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024  # 15 MB

_BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata",
    "ip6-localhost",
    "ip6-loopback",
}


def _is_disallowed_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_external_url(raw_url: str, resolve_dns: bool = True) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Validate an external HTTP/HTTPS URL before server-side fetching.
    Returns (is_valid, normalized_url, error_message).
    """
    if not raw_url or not isinstance(raw_url, str):
        return False, None, "آدرس اینترنتی وارد نشده است."

    cleaned = raw_url.strip()
    if len(cleaned) > 2048:
        return False, None, "طول آدرس اینترنتی بیش از حد مجاز است."

    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        return False, None, "فقط آدرس‌های http و https مجاز هستند."

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        return False, None, "نام دامنه در آدرس معتبر نیست."

    if hostname in _BLOCKED_HOSTNAMES or hostname.endswith(".local") or hostname.endswith(".internal"):
        return False, None, "دسترسی به آدرس‌های داخلی یا محلی مجاز نیست."

    # Direct IP literal check
    try:
        ipaddress.ip_address(hostname)
        if _is_disallowed_ip(hostname):
            return False, None, "دسترسی به آدرس‌های شبکه محلی یا خصوصی مجاز نیست."
    except ValueError:
        # Hostname — optionally resolve DNS and ensure every resolved address is public
        if resolve_dns:
            try:
                infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
                for info in infos:
                    ip_addr = info[4][0]
                    if _is_disallowed_ip(ip_addr):
                        return False, None, "دسترسی به آدرس‌های شبکه محلی یا خصوصی مجاز نیست."
            except socket.gaierror:
                # Let the HTTP fetch report unreachable hosts cleanly if DNS fails in offline tests
                pass

    return True, cleaned, None


def sanitize_archive_filename(raw_name: str) -> Optional[str]:
    """
    Sanitize a filename from user input or ZIP archives to prevent directory traversal.
    Returns safe base filename or None if invalid.
    """
    if not raw_name or not isinstance(raw_name, str):
        return None
    normalized = raw_name.replace("\\", "/").strip()
    if "\x00" in normalized or ".." in normalized.split("/"):
        return None
    base = os.path.basename(normalized).strip()
    if not base or base in (".", "..") or "/" in base or "\\" in base:
        return None
    if not re.match(r"^[A-Za-z0-9._\-\u0600-\u06FF ]+$", base):
        # Strip unsafe characters while preserving extension
        stem, ext = os.path.splitext(base)
        stem = re.sub(r"[^A-Za-z0-9._\-]", "_", stem).strip("._") or "file"
        ext = re.sub(r"[^A-Za-z0-9.]", "", ext).lower()
        base = f"{stem}{ext}"
    if len(base) > 180:
        stem, ext = os.path.splitext(base)
        base = f"{stem[:150]}{ext}"
    return base


def safe_resolve_under(base_dir: Path, filename: str) -> Optional[Path]:
    """Resolve filename strictly inside base_dir, returning None on traversal attempts."""
    safe_name = sanitize_archive_filename(filename)
    if not safe_name:
        return None
    resolved_base = base_dir.resolve()
    target = (resolved_base / safe_name).resolve()
    try:
        target.relative_to(resolved_base)
    except ValueError:
        return None
    return target


def classify_attachment_kind(ext: str) -> str:
    low = ext.lower().lstrip(".")
    if low in ALLOWED_IMAGE_EXTS:
        return "image"
    if low == "pdf":
        return "pdf"
    return "document"
