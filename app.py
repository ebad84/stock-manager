"""
Flask web application for «دفترچه مدیریت انبار قطعات الکترونیکی».

Serves the compiled «دفترچه مهندسی» React SPA (frontend/dist) and implements
the complete REST API backed by SQLAlchemy (SQLite by default, PostgreSQL-compatible).
"""

from __future__ import annotations

import base64
import io
import json
import mimetypes
import os
import re
import secrets
import uuid
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

import requests
from flask import Flask, Response, jsonify, request, send_from_directory

from backup_service import create_backup_zip, restore_backup_payload
from jalali_utils import jalali_today_str, normalize_jalali_date
from models import (
    BackupLog,
    Idea,
    IdeaPart,
    Invoice,
    InvoiceItem,
    Organization,
    Part,
    PartAttachment,
    Project,
    ProjectImage,
    ProjectPart,
    Purchase,
    Tag,
    db,
    idea_detail_dto,
    idea_part_view_dto,
    idea_summary_dto,
    invoice_detail_dto,
    invoice_summary_dto,
    organization_summary_dto,
    part_detail_dto,
    part_org_stock,
    part_summary_dto,
    project_detail_dto,
    project_invoice_parts_dto,
    project_part_view_dto,
    project_summary_dto,
    purchase_view_dto,
    seed_initial_data,
    tag_summary_dto,
)
from invoice_parser import parse_invoice_html
from scraper import fetch_product_html, parse_product_html
from security import (
    ALLOWED_ATTACHMENT_EXTS,
    ALLOWED_IMAGE_EXTS,
    INLINE_SAFE_EXTS,
    MAX_ATTACHMENT_BYTES,
    MAX_IMAGE_BYTES,
    classify_attachment_kind,
    safe_resolve_under,
    sanitize_archive_filename,
    validate_external_url,
)

BASE_DIR = Path(__file__).resolve().parent


class ApiError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _parse_int(value: Any, field_name: str = "مقدار عددی", min_val: Optional[int] = None) -> int:
    try:
        num = int(value)
    except (TypeError, ValueError):
        raise ApiError(f"{field_name} نامعتبر است.", 400)
    if min_val is not None and num < min_val:
        raise ApiError(f"{field_name} باید حداقل {min_val} باشد.", 400)
    return num


def _parse_float(value: Any, default: float = 0.0) -> float:
    if value is None or value == "":
        return default
    try:
        num = float(value)
        return num if num >= 0 else 0.0
    except (TypeError, ValueError):
        return default


def _save_base64_image(data_url: str, uploads_dir: Path) -> str:
    m = re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$", data_url.strip(), re.I | re.S)
    if not m:
        raise ApiError("فرمت تصویر معتبر نیست (فقط PNG، JPG، WebP یا GIF مجاز است).", 400)
    ext = "jpg" if m.group(1).lower() == "jpeg" else m.group(1).lower()
    raw = base64.b64decode(m.group(2))
    if len(raw) > MAX_IMAGE_BYTES:
        raise ApiError("حجم تصویر نباید بیشتر از ۸ مگابایت باشد.", 400)
    uploads_dir.mkdir(parents=True, exist_ok=True)
    filename = f"img_{uuid.uuid4().hex[:14]}.{ext}"
    (uploads_dir / filename).write_bytes(raw)
    return f"/uploads/{filename}"


def _download_external_image(url: str, uploads_dir: Path) -> str:
    ok, normalized, err = validate_external_url(url)
    if not ok or not normalized:
        raise ApiError(err or "آدرس تصویر معتبر نیست.", 400)

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    }
    resp = requests.get(normalized, headers=headers, timeout=12, stream=True, allow_redirects=True)
    resp.raise_for_status()

    # Check final redirect destination too
    final_ok, _, final_err = validate_external_url(resp.url)
    if not final_ok:
        raise ApiError(final_err or "مقصد لینک تصویر مجاز نیست.", 400)

    content_type = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
    if "text/html" in content_type:
        # Page URL supplied to extract-image -> parse page to find og:image
        html = resp.text[:1_500_000]
        parsed = parse_product_html(html, normalized)
        if not parsed.get("imageUrl"):
            raise ApiError("تصویری در صفحه محصول یافت نشد.", 400)
        return _download_external_image(parsed["imageUrl"], uploads_dir)

    chunks = []
    total = 0
    for chunk in resp.iter_content(chunk_size=65536):
        total += len(chunk)
        if total > MAX_IMAGE_BYTES:
            raise ApiError("حجم تصویر بیش از ۸ مگابایت است.", 400)
        chunks.append(chunk)
    raw = b"".join(chunks)

    ext_map = {
        "image/jpeg": "jpg",
        "image/jpg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
    }
    ext = ext_map.get(content_type)
    if not ext:
        url_ext = Path(urlparse(resp.url).path).suffix.lower().lstrip(".")
        ext = "jpg" if url_ext == "jpeg" else url_ext
    if ext not in ALLOWED_IMAGE_EXTS:
        raise ApiError("فایل دریافتی تصویر معتبر نیست.", 400)

    uploads_dir.mkdir(parents=True, exist_ok=True)
    filename = f"img_{uuid.uuid4().hex[:14]}.{ext}"
    (uploads_dir / filename).write_bytes(raw)
    return f"/uploads/{filename}"


def _save_base64_attachment(data_url: str, original_name: str, attachments_dir: Path) -> Dict[str, Any]:
    m = re.match(r"^data:([^;]+);base64,(.+)$", data_url.strip(), re.S)
    if not m:
        raise ApiError("فرمت فایل پیوست نامعتبر است.", 400)
    mime_type = m.group(1).strip().lower()
    raw = base64.b64decode(m.group(2))
    if len(raw) > MAX_ATTACHMENT_BYTES:
        raise ApiError("حجم فایل پیوست نباید بیشتر از ۱۵ مگابایت باشد.", 400)

    safe_orig = sanitize_archive_filename(original_name) or "attachment"
    ext = Path(safe_orig).suffix.lower().lstrip(".")
    if not ext:
        guessed = mimetypes.guess_extension(mime_type) or ""
        ext = guessed.lstrip(".").lower()
    if ext == "jpe":
        ext = "jpg"
    if ext not in ALLOWED_ATTACHMENT_EXTS:
        raise ApiError(f"پسوند فایل «.{ext or 'نامشخص'}» مجاز نیست.", 400)

    attachments_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"att_{uuid.uuid4().hex[:14]}.{ext}"
    (attachments_dir / stored_name).write_bytes(raw)
    return {
        "filePath": f"/uploads/attachments/{stored_name}",
        "mimeType": mime_type or mimetypes.guess_type(stored_name)[0] or "application/octet-stream",
        "fileSize": len(raw),
        "kind": classify_attachment_kind(ext),
        "originalName": safe_orig,
    }


def _download_external_attachment(url: str, attachments_dir: Path) -> Dict[str, Any]:
    ok, normalized, err = validate_external_url(url)
    if not ok or not normalized:
        raise ApiError(err or "آدرس پیوست معتبر نیست.", 400)

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        )
    }
    resp = requests.get(normalized, headers=headers, timeout=16, stream=True, allow_redirects=True)
    resp.raise_for_status()

    final_ok, _, final_err = validate_external_url(resp.url)
    if not final_ok:
        raise ApiError(final_err or "مقصد لینک پیوست مجاز نیست.", 400)

    chunks = []
    total = 0
    for chunk in resp.iter_content(chunk_size=65536):
        total += len(chunk)
        if total > MAX_ATTACHMENT_BYTES:
            raise ApiError("حجم فایل پیوست بیشتر از ۱۵ مگابایت است.", 400)
        chunks.append(chunk)
    raw = b"".join(chunks)

    mime_type = (resp.headers.get("Content-Type") or "application/octet-stream").split(";")[0].strip().lower()
    url_filename = unquote(Path(urlparse(resp.url).path).name or "attachment")
    safe_orig = sanitize_archive_filename(url_filename) or "attachment"
    ext = Path(safe_orig).suffix.lower().lstrip(".")
    if not ext:
        guessed = mimetypes.guess_extension(mime_type) or ""
        ext = guessed.lstrip(".").lower()
    if ext == "jpe":
        ext = "jpg"
    if ext not in ALLOWED_ATTACHMENT_EXTS:
        raise ApiError(f"نوع فایل «.{ext or 'نامشخص'}» برای پیوست مجاز نیست.", 400)

    attachments_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"att_{uuid.uuid4().hex[:14]}.{ext}"
    (attachments_dir / stored_name).write_bytes(raw)
    return {
        "filePath": f"/uploads/attachments/{stored_name}",
        "mimeType": mime_type,
        "fileSize": len(raw),
        "kind": classify_attachment_kind(ext),
        "originalName": safe_orig,
    }


def _sync_invoice_purchases(inv: Invoice) -> None:
    """Atomically sync Purchase records tied to an Invoice."""
    Purchase.query.filter_by(invoice_id=inv.id).delete()
    org = db.session.get(Organization, inv.organization_id) if inv.organization_id else None
    org_name = org.name if org else (inv.organization.name if inv.organization else "")
    for item in inv.items:
        if item.part_id is not None:
            db.session.add(
                Purchase(
                    part_id=item.part_id,
                    organization_id=inv.organization_id,
                    invoice_id=inv.id,
                    purchase_date=inv.invoice_date or jalali_today_str(),
                    quantity=item.quantity,
                    unit_price=item.unit_price,
                    total_price=item.total_price,
                    vendor=org_name,
                    link="",
                    notes=item.notes or f"خرید از طریق فاکتور #{inv.id}",
                    created_at=jalali_today_str(),
                )
            )


def _apply_invoice_item_tags(raw_items: List[Dict[str, Any]]) -> None:
    """Update part tags when tagIds is explicitly provided on an invoice item."""
    for row in raw_items:
        pid = row.get("partId")
        raw_tags = row.get("tagIds")
        if pid and isinstance(raw_tags, list):
            part = db.session.get(Part, int(pid))
            if not part:
                continue
            tag_ids = [int(t) for t in raw_tags if str(t).isdigit()]
            part.tags = Tag.query.filter(Tag.id.in_(tag_ids)).all() if tag_ids else []


def _sync_invoice_projects(inv: Invoice, raw_project_ids: Any) -> None:
    """Replace the projects linked to an invoice when projectIds is provided."""
    if not isinstance(raw_project_ids, list):
        return
    ids = [int(pid) for pid in raw_project_ids if str(pid).isdigit()]
    inv.projects = Project.query.filter(Project.id.in_(ids)).all() if ids else []


def create_app(test_config: Optional[Dict[str, Any]] = None) -> Flask:
    data_dir = Path(os.environ.get("DATA_DIR", str(BASE_DIR / "data"))).resolve()
    uploads_dir = data_dir / "uploads"
    attachments_dir = uploads_dir / "attachments"
    backups_dir = data_dir / "backups"
    frontend_dist = Path(os.environ.get("FRONTEND_DIST", str(BASE_DIR / "frontend" / "dist"))).resolve()

    data_dir.mkdir(parents=True, exist_ok=True)
    uploads_dir.mkdir(parents=True, exist_ok=True)
    attachments_dir.mkdir(parents=True, exist_ok=True)
    backups_dir.mkdir(parents=True, exist_ok=True)

    app = Flask(__name__, static_folder=None)
    app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
    app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get(
        "DATABASE_URL", f"sqlite:///{data_dir / 'stock_manager.db'}"
    )
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024  # 32 MB
    app.config["UPLOADS_DIR"] = uploads_dir
    app.config["ATTACHMENTS_DIR"] = attachments_dir
    app.config["BACKUPS_DIR"] = backups_dir
    app.config["FRONTEND_DIST"] = frontend_dist

    if test_config:
        app.config.update(test_config)
        uploads_dir = Path(app.config["UPLOADS_DIR"])
        attachments_dir = Path(app.config["ATTACHMENTS_DIR"])
        backups_dir = Path(app.config["BACKUPS_DIR"])
        uploads_dir.mkdir(parents=True, exist_ok=True)
        attachments_dir.mkdir(parents=True, exist_ok=True)
        backups_dir.mkdir(parents=True, exist_ok=True)

    db.init_app(app)

    with app.app_context():
        db.create_all()
        # Safe idempotent migration for existing SQLite databases upgrading without downtime
        insp = db.inspect(db.engine)
        if "project_parts" in insp.get_table_names():
            pp_cols = {c["name"] for c in insp.get_columns("project_parts")}
            if "invoice_id" not in pp_cols:
                db.session.execute(
                    db.text(
                        "ALTER TABLE project_parts ADD COLUMN invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL"
                    )
                )
                db.session.commit()
        seed_flag = os.environ.get("SEED_DEMO_DATA", "1").lower() in ("1", "true", "yes")
        if test_config and "SEED_DEMO_DATA" in test_config:
            seed_flag = bool(test_config["SEED_DEMO_DATA"])
        seed_initial_data(seed_demo=seed_flag)

    # -----------------------------------------------------------------------
    # Error handlers
    # -----------------------------------------------------------------------
    @app.errorhandler(ApiError)
    def handle_api_error(err: ApiError):
        return jsonify({"error": err.message}), err.status_code

    @app.errorhandler(404)
    def handle_404(_err):
        if request.path.startswith("/api/"):
            return jsonify({"error": "مسیر درخواستی یافت نشد."}), 404
        return jsonify({"error": "یافت نشد."}), 404

    # -----------------------------------------------------------------------
    # Secure file serving (/uploads/attachments/* and /uploads/*)
    # -----------------------------------------------------------------------
    @app.route("/uploads/attachments/<path:filename>")
    def serve_attachment(filename: str):
        target = safe_resolve_under(Path(app.config["ATTACHMENTS_DIR"]), filename)
        if not target or not target.exists():
            return jsonify({"error": "فایل پیوست یافت نشد."}), 404
        ext = target.suffix.lower().lstrip(".")
        resp = send_from_directory(target.parent, target.name)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        disposition = "inline" if ext in INLINE_SAFE_EXTS else "attachment"
        resp.headers["Content-Disposition"] = f'{disposition}; filename="{target.name}"'
        return resp

    @app.route("/uploads/<path:filename>")
    def serve_upload(filename: str):
        target = safe_resolve_under(Path(app.config["UPLOADS_DIR"]), filename)
        if not target or not target.exists():
            return jsonify({"error": "تصویر یافت نشد."}), 404
        resp = send_from_directory(target.parent, target.name)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp

    # -----------------------------------------------------------------------
    # Health & Dashboard
    # -----------------------------------------------------------------------
    @app.get("/api/health")
    def api_health():
        return jsonify({"ok": True})

    @app.get("/api/dashboard")
    def api_dashboard():
        all_parts = [part_summary_dto(p) for p in Part.query.order_by(Part.id.desc()).all()]
        all_projects = [project_summary_dto(pr) for pr in Project.query.order_by(Project.id.desc()).all()]
        active_projects = [pr for pr in all_projects if pr["status"] == "active"]
        latest_purchases = [
            purchase_view_dto(pu) for pu in Purchase.query.order_by(Purchase.id.desc()).limit(8).all()
        ]
        org_summaries = [
            organization_summary_dto(o)
            for o in Organization.query.order_by(Organization.is_self.desc(), Organization.id.asc()).all()
        ]
        pending_invoices = Invoice.query.filter_by(received=False).count()
        ideas_count = Idea.query.count()

        low_stock = [p for p in all_parts if p["quantityFree"] <= 2][:6]

        return jsonify(
            {
                "stats": {
                    "partTypes": len(all_parts),
                    "totalItems": sum(p["quantityTotal"] for p in all_parts),
                    "freeItems": sum(p["quantityFree"] for p in all_parts),
                    "inUseItems": sum(p["quantityInUse"] for p in all_parts),
                    "activeProjects": len(active_projects),
                    "ideasCount": ideas_count,
                    "pendingInvoices": pending_invoices,
                    "inventoryValue": sum(p["totalCost"] for p in all_parts),
                },
                "latestParts": all_parts[:6],
                "lowStockParts": low_stock,
                "activeProjects": active_projects[:5],
                "latestPurchases": latest_purchases,
                "orgSummaries": org_summaries,
            }
        )

    # -----------------------------------------------------------------------
    # Product Link Auto-Extractor
    # -----------------------------------------------------------------------
    @app.post("/api/extract-product")
    def api_extract_product():
        body = request.get_json(silent=True) or {}
        raw_url = str(body.get("url") or "").strip()
        ok, normalized, err = validate_external_url(raw_url)
        if not ok or not normalized:
            raise ApiError(err or "آدرس اینترنتی معتبر نیست.", 400)

        try:
            html = fetch_product_html(normalized)
        except requests.RequestException as exc:
            raise ApiError(f"دریافت صفحه فروشگاه ناموفق بود: {exc}", 502)

        parsed = parse_product_html(html, normalized)
        saved_image_path: Optional[str] = None
        if parsed.get("imageUrl") and not parsed.get("blockedByChallenge"):
            try:
                saved_image_path = _download_external_image(
                    parsed["imageUrl"], Path(app.config["UPLOADS_DIR"])
                )
            except Exception:
                saved_image_path = None

        return jsonify(
            {
                "sourceUrl": parsed["sourceUrl"],
                "name": parsed["name"],
                "description": parsed["description"],
                "vendor": parsed["vendor"],
                "unitPrice": parsed["unitPrice"],
                "currencyNote": parsed["currencyNote"],
                "imageUrl": parsed["imageUrl"],
                "imagePath": saved_image_path,
                "datasheets": parsed["datasheets"],
                "specs": parsed["specs"],
                "warning": parsed.get("warning"),
            }
        )

    @app.post("/api/upload-image")
    def api_upload_image():
        body = request.get_json(silent=True) or {}
        data_url = body.get("dataUrl")
        if not isinstance(data_url, str) or not data_url.strip():
            raise ApiError("دادهٔ تصویر ارسال نشده است.", 400)
        image_path = _save_base64_image(data_url, Path(app.config["UPLOADS_DIR"]))
        return jsonify({"imagePath": image_path}), 201

    # -----------------------------------------------------------------------
    # Parts CRUD, Purchases & Attachments
    # -----------------------------------------------------------------------
    @app.get("/api/parts")
    def api_list_parts():
        q = (request.args.get("q") or "").strip().lower()
        tag_id = request.args.get("tagId", type=int)
        org_id = request.args.get("organizationId", type=int)

        parts = Part.query.order_by(Part.id.desc()).all()
        summaries = [part_summary_dto(p) for p in parts]

        if q:
            summaries = [
                p
                for p in summaries
                if q in p["name"].lower()
                or q in p["description"].lower()
                or q in p["lastVendor"].lower()
            ]
        if tag_id:
            summaries = [p for p in summaries if tag_id in p["tagIds"]]
        if org_id:
            matching_part_ids = {
                pu.part_id for pu in Purchase.query.filter_by(organization_id=org_id).all()
            }
            summaries = [p for p in summaries if p["id"] in matching_part_ids]

        return jsonify(summaries)

    @app.post("/api/parts")
    def api_create_part():
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام قطعه الزامی است.", 400)

        image_path = body.get("imagePath")
        if isinstance(body.get("imageDataUrl"), str) and body["imageDataUrl"].strip():
            image_path = _save_base64_image(body["imageDataUrl"], Path(app.config["UPLOADS_DIR"]))

        tag_ids = [int(t) for t in (body.get("tagIds") or []) if str(t).isdigit()]
        tags = Tag.query.filter(Tag.id.in_(tag_ids)).all() if tag_ids else []

        part = Part(
            name=name,
            description=str(body.get("description") or "").strip(),
            source_url=str(body.get("sourceUrl") or "").strip(),
            image_path=image_path,
            created_at=jalali_today_str(),
            tags=tags,
        )
        db.session.add(part)
        db.session.flush()

        init_p = body.get("initialPurchase")
        if isinstance(init_p, dict) and _parse_int(init_p.get("quantity") or 0, "تعداد", 0) > 0:
            qty = _parse_int(init_p.get("quantity"), "تعداد", 1)
            unit_p = _parse_float(init_p.get("unitPrice"), 0.0)
            total_p = (
                _parse_float(init_p.get("totalPrice"))
                if init_p.get("totalPrice") is not None and str(init_p.get("totalPrice")).strip() != ""
                else round(qty * unit_p)
            )
            org_id = init_p.get("organizationId")
            db.session.add(
                Purchase(
                    part_id=part.id,
                    organization_id=int(org_id) if org_id else None,
                    purchase_date=normalize_jalali_date(init_p.get("purchaseDate")) or jalali_today_str(),
                    quantity=qty,
                    unit_price=unit_p,
                    total_price=total_p,
                    vendor=str(init_p.get("vendor") or "").strip(),
                    link=str(init_p.get("link") or "").strip(),
                    notes=str(init_p.get("notes") or "").strip(),
                    created_at=jalali_today_str(),
                )
            )

        db.session.commit()
        return jsonify(part_summary_dto(part)), 201

    @app.get("/api/parts/<int:part_id>")
    def api_get_part(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)
        return jsonify(part_detail_dto(part))

    @app.put("/api/parts/<int:part_id>")
    def api_update_part(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)

        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام قطعه الزامی است.", 400)

        part.name = name
        if "description" in body:
            part.description = str(body.get("description") or "").strip()
        if "sourceUrl" in body:
            part.source_url = str(body.get("sourceUrl") or "").strip()

        if isinstance(body.get("imageDataUrl"), str) and body["imageDataUrl"].strip():
            part.image_path = _save_base64_image(body["imageDataUrl"], Path(app.config["UPLOADS_DIR"]))
        elif "imagePath" in body and body["imagePath"] is not None:
            part.image_path = body["imagePath"]

        if isinstance(body.get("tagIds"), list):
            tag_ids = [int(t) for t in body["tagIds"] if str(t).isdigit()]
            part.tags = Tag.query.filter(Tag.id.in_(tag_ids)).all() if tag_ids else []

        db.session.commit()
        return jsonify(part_summary_dto(part))

    @app.delete("/api/parts/<int:part_id>")
    def api_delete_part(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)

        active_used = sum(max(0, pp.quantity_used - pp.quantity_returned) for pp in part.project_parts)
        if active_used > 0:
            raise ApiError("این قطعه در حال استفاده در پروژه‌های فعال است و قابل حذف نیست.", 400)

        # Clean up stored attachment files
        att_dir = Path(app.config["ATTACHMENTS_DIR"])
        for att in part.attachments:
            fname = att.file_path.split("/")[-1]
            target = safe_resolve_under(att_dir, fname)
            if target and target.exists():
                target.unlink(missing_ok=True)

        db.session.delete(part)
        db.session.commit()
        return jsonify({"ok": True})

    @app.post("/api/parts/<int:part_id>/extract-image")
    def api_extract_part_image(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        summary = part_summary_dto(part)
        target_url = str(body.get("url") or "").strip() or part.source_url or summary["lastLink"]
        if not target_url:
            raise ApiError("لطفاً یک آدرس اینترنتی وارد کنید یا لینک خرید ثبت نمایید.", 400)
        part.image_path = _download_external_image(target_url, Path(app.config["UPLOADS_DIR"]))
        db.session.commit()
        return jsonify(part_summary_dto(part))

    @app.post("/api/parts/<int:part_id>/purchases")
    def api_add_purchase(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        qty = _parse_int(body.get("quantity"), "تعداد", 1)
        unit_p = _parse_float(body.get("unitPrice"), 0.0)
        total_p = (
            _parse_float(body.get("totalPrice"))
            if body.get("totalPrice") is not None and str(body.get("totalPrice")).strip() != ""
            else round(qty * unit_p)
        )
        org_id = body.get("organizationId")
        pu = Purchase(
            part_id=part.id,
            organization_id=int(org_id) if org_id else None,
            purchase_date=normalize_jalali_date(body.get("purchaseDate")) or jalali_today_str(),
            quantity=qty,
            unit_price=unit_p,
            total_price=total_p,
            vendor=str(body.get("vendor") or "").strip(),
            link=str(body.get("link") or "").strip(),
            notes=str(body.get("notes") or "").strip(),
            created_at=jalali_today_str(),
        )
        db.session.add(pu)
        db.session.commit()
        return jsonify(purchase_view_dto(pu)), 201

    @app.delete("/api/parts/<int:part_id>/purchases/<int:purchase_id>")
    def api_delete_purchase(part_id: int, purchase_id: int):
        pu = Purchase.query.filter_by(id=purchase_id, part_id=part_id).first()
        if not pu:
            raise ApiError("رکورد خرید یافت نشد.", 404)
        if pu.invoice_id is not None:
            raise ApiError("این خرید متصل به فاکتور است و باید از صفحه فاکتور ویرایش شود.", 400)

        part = db.session.get(Part, part_id)
        summary = part_summary_dto(part)
        if summary["quantityTotal"] - pu.quantity < summary["quantityInUse"]:
            raise ApiError("با حذف این خرید، موجودی کل کمتر از تعداد در حال استفاده می‌شود.", 400)

        db.session.delete(pu)
        db.session.commit()
        return jsonify({"ok": True})

    @app.post("/api/parts/<int:part_id>/attachments")
    def api_add_attachment(part_id: int):
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        title = str(body.get("title") or "").strip()
        att_dir = Path(app.config["ATTACHMENTS_DIR"])

        if isinstance(body.get("dataUrl"), str) and body["dataUrl"].strip():
            saved = _save_base64_attachment(body["dataUrl"], str(body.get("filename") or ""), att_dir)
        elif isinstance(body.get("url"), str) and body["url"].strip():
            try:
                saved = _download_external_attachment(body["url"], att_dir)
            except requests.RequestException as exc:
                raise ApiError(f"دانلود پیوست از لینک ناموفق بود: {exc}", 502)
        else:
            raise ApiError("لطفاً یک فایل انتخاب کنید یا لینک مستقیم پیوست وارد نمایید.", 400)

        att = PartAttachment(
            part_id=part.id,
            title=title or saved["originalName"],
            original_name=saved["originalName"],
            file_path=saved["filePath"],
            mime_type=saved["mimeType"],
            file_size=saved["fileSize"],
            kind=saved["kind"],
            created_at=jalali_today_str(),
        )
        db.session.add(att)
        db.session.commit()
        return jsonify(att.to_dto()), 201

    @app.delete("/api/parts/<int:part_id>/attachments/<int:attachment_id>")
    def api_delete_attachment(part_id: int, attachment_id: int):
        att = PartAttachment.query.filter_by(id=attachment_id, part_id=part_id).first()
        if not att:
            raise ApiError("پیوست مورد نظر یافت نشد.", 404)
        fname = att.file_path.split("/")[-1]
        target = safe_resolve_under(Path(app.config["ATTACHMENTS_DIR"]), fname)
        if target and target.exists():
            target.unlink(missing_ok=True)
        db.session.delete(att)
        db.session.commit()
        return jsonify({"ok": True})

    # -----------------------------------------------------------------------
    # Tags
    # -----------------------------------------------------------------------
    @app.get("/api/tags")
    def api_list_tags():
        return jsonify([tag_summary_dto(t) for t in Tag.query.order_by(Tag.name.asc()).all()])

    @app.post("/api/tags")
    def api_create_tag():
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        color = str(body.get("color") or "#8b5e3c").strip()
        if not name:
            raise ApiError("نام تگ الزامی است.", 400)
        if Tag.query.filter_by(name=name).first():
            raise ApiError("تگی با این نام قبلاً ثبت شده است.", 400)
        tag = Tag(name=name, color=color)
        db.session.add(tag)
        db.session.commit()
        return jsonify(tag.to_basic()), 201

    @app.put("/api/tags/<int:tag_id>")
    def api_update_tag(tag_id: int):
        tag = db.session.get(Tag, tag_id)
        if not tag:
            raise ApiError("تگ یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام تگ الزامی است.", 400)
        dup = Tag.query.filter(Tag.name == name, Tag.id != tag_id).first()
        if dup:
            raise ApiError("تگی با این نام قبلاً ثبت شده است.", 400)
        tag.name = name
        if body.get("color"):
            tag.color = str(body["color"]).strip()
        db.session.commit()
        return jsonify(tag.to_basic())

    @app.delete("/api/tags/<int:tag_id>")
    def api_delete_tag(tag_id: int):
        tag = db.session.get(Tag, tag_id)
        if not tag:
            raise ApiError("تگ یافت نشد.", 404)
        if len(tag.parts) > 0:
            raise ApiError("این تگ به قطعات متصل است و قابل حذف نیست.", 400)
        db.session.delete(tag)
        db.session.commit()
        return jsonify({"ok": True})

    # -----------------------------------------------------------------------
    # Organizations
    # -----------------------------------------------------------------------
    @app.get("/api/organizations")
    def api_list_orgs():
        orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.id.asc()).all()
        return jsonify([organization_summary_dto(o) for o in orgs])

    @app.post("/api/organizations")
    def api_create_org():
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام سازمان الزامی است.", 400)
        if Organization.query.filter_by(name=name).first():
            raise ApiError("سازمانی با این نام قبلاً ثبت شده است.", 400)
        org = Organization(name=name, is_self=False)
        db.session.add(org)
        db.session.commit()
        return jsonify(org.to_basic()), 201

    @app.put("/api/organizations/<int:org_id>")
    def api_update_org(org_id: int):
        org = db.session.get(Organization, org_id)
        if not org:
            raise ApiError("سازمان یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام سازمان الزامی است.", 400)
        if Organization.query.filter(Organization.name == name, Organization.id != org_id).first():
            raise ApiError("سازمانی با این نام قبلاً ثبت شده است.", 400)
        org.name = name
        db.session.commit()
        return jsonify(org.to_basic())

    @app.delete("/api/organizations/<int:org_id>")
    def api_delete_org(org_id: int):
        org = db.session.get(Organization, org_id)
        if not org:
            raise ApiError("سازمان یافت نشد.", 404)
        if org.is_self:
            raise ApiError("سازمان شخصی پیش‌فرض قابل حذف نیست.", 400)
        if len(org.purchases) > 0 or len(org.invoices) > 0:
            raise ApiError("این سازمان دارای خرید یا فاکتور ثبت‌شده است و قابل حذف نیست.", 400)
        db.session.delete(org)
        db.session.commit()
        return jsonify({"ok": True})

    # -----------------------------------------------------------------------
    # Invoices
    # -----------------------------------------------------------------------
    @app.post("/api/invoices/extract")
    def api_extract_invoice():
        html_text = ""
        if "file" in request.files:
            uploaded = request.files["file"]
            raw_bytes = uploaded.read(5 * 1024 * 1024 + 1)
            if len(raw_bytes) > 5 * 1024 * 1024:
                raise ApiError("حجم فایل HTML نباید بیشتر از ۵ مگابایت باشد.", 413)
            html_text = raw_bytes.decode("utf-8", errors="ignore")
        else:
            body = request.get_json(silent=True) or {}
            html_text = str(body.get("html") or "")
            if len(html_text.encode("utf-8", errors="ignore")) > 5 * 1024 * 1024:
                raise ApiError("حجم فایل HTML نباید بیشتر از ۵ مگابایت باشد.", 413)

        if not html_text.strip():
            raise ApiError("محتوای فایل HTML ارسال نشده است.", 400)
        return jsonify(parse_invoice_html(html_text))

    @app.get("/api/invoices")
    def api_list_invoices():
        invs = Invoice.query.order_by(Invoice.id.desc()).all()
        return jsonify([invoice_summary_dto(i) for i in invs])

    @app.post("/api/invoices")
    def api_create_invoice():
        body = request.get_json(silent=True) or {}
        org_id = _parse_int(body.get("organizationId"), "سازمان", 1)
        org = db.session.get(Organization, org_id)
        if not org:
            raise ApiError("سازمان انتخاب‌شده یافت نشد.", 404)
        raw_items = body.get("items") or []
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            raise ApiError("فاکتور باید حداقل یک ردیف داشته باشد.", 400)

        inv_img = body.get("invoiceImagePath")
        rec_img = body.get("receiptImagePath")
        if isinstance(body.get("invoiceImageDataUrl"), str) and body["invoiceImageDataUrl"].strip():
            inv_img = _save_base64_image(body["invoiceImageDataUrl"], Path(app.config["UPLOADS_DIR"]))
        if isinstance(body.get("receiptImageDataUrl"), str) and body["receiptImageDataUrl"].strip():
            rec_img = _save_base64_image(body["receiptImageDataUrl"], Path(app.config["UPLOADS_DIR"]))

        inv = Invoice(
            organization_id=org.id,
            organization=org,
            invoice_date=normalize_jalali_date(body.get("invoiceDate")) or jalali_today_str(),
            cost_date=normalize_jalali_date(body.get("costDate")),
            receipt_date=normalize_jalali_date(body.get("receiptDate")),
            received=bool(body.get("received", False)),
            notes=str(body.get("notes") or "").strip(),
            invoice_image_path=inv_img,
            receipt_image_path=rec_img,
            created_at=jalali_today_str(),
        )
        db.session.add(inv)
        db.session.flush()

        for row in raw_items:
            qty = _parse_int(row.get("quantity"), "تعداد", 1)
            unit_p = _parse_float(row.get("unitPrice"), 0.0)
            total_p = (
                _parse_float(row.get("totalPrice"))
                if row.get("totalPrice") is not None and str(row.get("totalPrice")).strip() != ""
                else round(qty * unit_p)
            )
            pid = row.get("partId")
            db.session.add(
                InvoiceItem(
                    invoice_id=inv.id,
                    part_id=int(pid) if pid else None,
                    quantity=qty,
                    unit_price=unit_p,
                    total_price=total_p,
                    notes=str(row.get("notes") or "").strip(),
                )
            )

        db.session.flush()
        db.session.expire(inv, ["items"])
        _apply_invoice_item_tags(raw_items)
        if "projectIds" in body:
            _sync_invoice_projects(inv, body.get("projectIds"))
        _sync_invoice_purchases(inv)
        db.session.commit()
        return jsonify(invoice_detail_dto(inv)), 201

    @app.get("/api/invoices/<int:invoice_id>")
    def api_get_invoice(invoice_id: int):
        inv = db.session.get(Invoice, invoice_id)
        if not inv:
            raise ApiError("فاکتور یافت نشد.", 404)
        return jsonify(invoice_detail_dto(inv))

    @app.put("/api/invoices/<int:invoice_id>")
    def api_update_invoice(invoice_id: int):
        inv = db.session.get(Invoice, invoice_id)
        if not inv:
            raise ApiError("فاکتور یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        org_id = _parse_int(body.get("organizationId"), "سازمان", 1)
        org = db.session.get(Organization, org_id)
        if not org:
            raise ApiError("سازمان انتخاب‌شده یافت نشد.", 404)
        raw_items = body.get("items") or []
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            raise ApiError("فاکتور باید حداقل یک ردیف داشته باشد.", 400)

        parsed_rows: List[Dict[str, Any]] = []
        for row in raw_items:
            qty = _parse_int(row.get("quantity"), "تعداد", 1)
            unit_p = _parse_float(row.get("unitPrice"), 0.0)
            total_p = (
                _parse_float(row.get("totalPrice"))
                if row.get("totalPrice") is not None and str(row.get("totalPrice")).strip() != ""
                else round(qty * unit_p)
            )
            pid = row.get("partId")
            parsed_rows.append(
                {
                    "part_id": int(pid) if pid else None,
                    "quantity": qty,
                    "unit_price": unit_p,
                    "total_price": total_p,
                    "notes": str(row.get("notes") or "").strip(),
                }
            )

        # Negative-stock guard before overwriting items
        old_qty_by_part: Dict[int, int] = {}
        for it in inv.items:
            if it.part_id is not None:
                old_qty_by_part[it.part_id] = old_qty_by_part.get(it.part_id, 0) + it.quantity
        new_qty_by_part: Dict[int, int] = {}
        for pr in parsed_rows:
            if pr["part_id"] is not None:
                new_qty_by_part[pr["part_id"]] = new_qty_by_part.get(pr["part_id"], 0) + pr["quantity"]
        for pid, old_q in old_qty_by_part.items():
            new_q = new_qty_by_part.get(pid, 0)
            if new_q < old_q:
                part = db.session.get(Part, pid)
                if part:
                    ps = part_summary_dto(part)
                    if ps["quantityTotal"] - old_q + new_q < ps["quantityInUse"]:
                        raise ApiError(
                            f"با ویرایش این فاکتور، موجودی قطعه «{part.name}» کمتر از تعداد در حال استفاده می‌شود.",
                            409,
                        )

        inv.organization_id = org.id
        inv.organization = org
        inv.invoice_date = normalize_jalali_date(body.get("invoiceDate")) or inv.invoice_date
        inv.cost_date = normalize_jalali_date(body.get("costDate"))
        inv.receipt_date = normalize_jalali_date(body.get("receiptDate"))
        inv.received = bool(body.get("received", False))
        inv.notes = str(body.get("notes") or "").strip()

        if body.get("removeInvoiceImage"):
            inv.invoice_image_path = None
        if body.get("removeReceiptImage"):
            inv.receipt_image_path = None

        if isinstance(body.get("invoiceImageDataUrl"), str) and body["invoiceImageDataUrl"].strip():
            inv.invoice_image_path = _save_base64_image(
                body["invoiceImageDataUrl"], Path(app.config["UPLOADS_DIR"])
            )
        if isinstance(body.get("receiptImageDataUrl"), str) and body["receiptImageDataUrl"].strip():
            inv.receipt_image_path = _save_base64_image(
                body["receiptImageDataUrl"], Path(app.config["UPLOADS_DIR"])
            )

        InvoiceItem.query.filter_by(invoice_id=inv.id).delete()
        for pr in parsed_rows:
            db.session.add(
                InvoiceItem(
                    invoice_id=inv.id,
                    part_id=pr["part_id"],
                    quantity=pr["quantity"],
                    unit_price=pr["unit_price"],
                    total_price=pr["total_price"],
                    notes=pr["notes"],
                )
            )

        db.session.flush()
        db.session.expire(inv, ["items"])
        _apply_invoice_item_tags(raw_items)
        if "projectIds" in body:
            _sync_invoice_projects(inv, body.get("projectIds"))
        _sync_invoice_purchases(inv)
        db.session.commit()
        return jsonify(invoice_detail_dto(inv))

    @app.delete("/api/invoices/<int:invoice_id>")
    def api_delete_invoice(invoice_id: int):
        inv = db.session.get(Invoice, invoice_id)
        if not inv:
            raise ApiError("فاکتور یافت نشد.", 404)
        old_qty_by_part: Dict[int, int] = {}
        for it in inv.items:
            if it.part_id is not None:
                old_qty_by_part[it.part_id] = old_qty_by_part.get(it.part_id, 0) + it.quantity
        for pid, old_q in old_qty_by_part.items():
            part = db.session.get(Part, pid)
            if part:
                ps = part_summary_dto(part)
                if ps["quantityTotal"] - old_q < ps["quantityInUse"]:
                    raise ApiError(
                        f"با حذف این فاکتور، موجودی قطعه «{part.name}» کمتر از تعداد در حال استفاده می‌شود.",
                        409,
                    )
        inv.projects = []
        ProjectPart.query.filter_by(invoice_id=inv.id).update({"invoice_id": None})
        Purchase.query.filter_by(invoice_id=inv.id).delete()
        db.session.delete(inv)
        db.session.commit()
        return jsonify({"ok": True})

    # -----------------------------------------------------------------------
    # Projects
    # -----------------------------------------------------------------------
    @app.get("/api/projects")
    def api_list_projects():
        status = (request.args.get("status") or "").strip()
        query = Project.query.order_by(Project.id.desc())
        if status in ("active", "paused", "completed"):
            query = query.filter_by(status=status)
        return jsonify([project_summary_dto(p) for p in query.all()])

    @app.post("/api/projects")
    def api_create_project():
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام پروژه الزامی است.", 400)
        status = str(body.get("status") or "active")
        if status not in ("active", "paused", "completed"):
            status = "active"
        proj = Project(
            name=name,
            description=str(body.get("description") or "").strip(),
            status=status,
            started_at=normalize_jalali_date(body.get("startedAt")) or jalali_today_str(),
            completed_at=normalize_jalali_date(body.get("completedAt")),
            created_at=jalali_today_str(),
        )
        db.session.add(proj)
        db.session.commit()
        return jsonify(project_summary_dto(proj)), 201

    @app.get("/api/projects/<int:project_id>")
    def api_get_project(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        return jsonify(project_detail_dto(proj))

    @app.put("/api/projects/<int:project_id>")
    def api_update_project(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiError("نام پروژه الزامی است.", 400)
        proj.name = name
        proj.description = str(body.get("description") or "").strip()
        if body.get("status") in ("active", "paused", "completed"):
            proj.status = body["status"]
        if "startedAt" in body:
            proj.started_at = normalize_jalali_date(body.get("startedAt"))
        if "completedAt" in body:
            proj.completed_at = normalize_jalali_date(body.get("completedAt"))
        db.session.commit()
        return jsonify(project_summary_dto(proj))

    @app.delete("/api/projects/<int:project_id>")
    def api_delete_project(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        proj.invoices = []
        db.session.delete(proj)
        db.session.commit()
        return jsonify({"ok": True})

    def _allocate_project_invoice_parts_helper(
        proj: Project,
        invoice_ids: Optional[List[int]] = None,
        date_assigned: Optional[str] = None,
    ) -> Dict[str, Any]:
        filter_set = set(invoice_ids) if invoice_ids else None
        assigned_date = normalize_jalali_date(date_assigned) or jalali_today_str()
        inv_parts = [
            ip
            for ip in project_invoice_parts_dto(proj)
            if filter_set is None or ip["invoiceId"] in filter_set
        ]

        allocated_lines = 0
        allocated_units = 0
        skipped_parts: List[Dict[str, Any]] = []

        for ip in inv_parts:
            remaining = ip["remainingQuantity"]
            if remaining <= 0:
                continue
            part = db.session.get(Part, ip["partId"])
            if not part:
                continue

            needed = remaining
            taken_for_entry = 0

            # 1. Prefer stock from invoice organization
            org_rows = part_org_stock(part)
            org_row = next((r for r in org_rows if r["organizationId"] == ip["organizationId"]), None)
            free_org = max(0, org_row["free"] if org_row else 0)
            take_org = min(needed, free_org)
            if take_org > 0:
                db.session.add(
                    ProjectPart(
                        project_id=proj.id,
                        part_id=part.id,
                        organization_id=ip["organizationId"],
                        invoice_id=ip["invoiceId"],
                        quantity_used=take_org,
                        quantity_returned=0,
                        date_assigned=assigned_date,
                        notes="",
                    )
                )
                db.session.flush()
                db.session.expire(part, ["project_parts"])
                needed -= take_org
                taken_for_entry += take_org
                allocated_lines += 1
                allocated_units += take_org

            # 2. Fallback to general free stock
            if needed > 0:
                free_total = max(0, part_summary_dto(part)["quantityFree"])
                take_general = min(needed, free_total)
                if take_general > 0:
                    db.session.add(
                        ProjectPart(
                            project_id=proj.id,
                            part_id=part.id,
                            organization_id=None,
                            invoice_id=ip["invoiceId"],
                            quantity_used=take_general,
                            quantity_returned=0,
                            date_assigned=assigned_date,
                            notes="",
                        )
                    )
                    db.session.flush()
                    db.session.expire(part, ["project_parts"])
                    needed -= take_general
                    taken_for_entry += take_general
                    allocated_lines += 1
                    allocated_units += take_general

            if needed > 0:
                skipped_parts.append(
                    {
                        "invoiceId": ip["invoiceId"],
                        "partId": ip["partId"],
                        "partName": ip["partName"],
                        "needed": remaining,
                        "allocated": taken_for_entry,
                        "reason": "موجودی آزاد در انبار کافی نیست",
                    }
                )

        db.session.flush()
        db.session.expire(proj, ["parts"])
        return {
            "allocatedLines": allocated_lines,
            "allocatedUnits": allocated_units,
            "skippedParts": skipped_parts,
        }

    @app.put("/api/projects/<int:project_id>/invoices")
    def api_set_project_invoices(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        raw_ids = body.get("invoiceIds")
        if not isinstance(raw_ids, list):
            raise ApiError("فهرست شناسه فاکتورها نامعتبر است.", 400)
        ids = [int(x) for x in raw_ids if str(x).isdigit()]
        proj.invoices = Invoice.query.filter(Invoice.id.in_(ids)).all() if ids else []
        db.session.flush()

        alloc_summary = None
        if body.get("autoAllocateParts") and ids:
            alloc_summary = _allocate_project_invoice_parts_helper(
                proj, invoice_ids=ids, date_assigned=body.get("dateAssigned")
            )

        db.session.commit()
        dto = project_detail_dto(proj)
        if alloc_summary is not None:
            dto["allocationSummary"] = alloc_summary
        return jsonify(dto)

    @app.post("/api/projects/<int:project_id>/invoices")
    def api_add_project_invoices(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        raw_ids = body.get("invoiceIds")
        if raw_ids is None and body.get("invoiceId") is not None:
            raw_ids = [body.get("invoiceId")]
        if not isinstance(raw_ids, list) or len(raw_ids) == 0:
            raise ApiError("حداقل یک فاکتور برای اختصاص انتخاب کنید.", 400)
        ids = [int(x) for x in raw_ids if str(x).isdigit()]
        invs = Invoice.query.filter(Invoice.id.in_(ids)).all() if ids else []
        existing_ids = {inv.id for inv in proj.invoices}
        for inv in invs:
            if inv.id not in existing_ids:
                proj.invoices.append(inv)
                existing_ids.add(inv.id)
        db.session.flush()

        alloc_summary = None
        if body.get("autoAllocateParts") and ids:
            alloc_summary = _allocate_project_invoice_parts_helper(
                proj, invoice_ids=ids, date_assigned=body.get("dateAssigned")
            )

        db.session.commit()
        dto = project_detail_dto(proj)
        if alloc_summary is not None:
            dto["allocationSummary"] = alloc_summary
        return jsonify(dto)

    @app.post("/api/projects/<int:project_id>/allocate-invoice-parts")
    def api_allocate_project_invoice_parts(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        raw_ids = body.get("invoiceIds")
        ids = [int(x) for x in raw_ids if str(x).isdigit()] if isinstance(raw_ids, list) else None
        summary = _allocate_project_invoice_parts_helper(
            proj, invoice_ids=ids, date_assigned=body.get("dateAssigned")
        )
        db.session.commit()
        return jsonify({"detail": project_detail_dto(proj), **summary})

    @app.delete("/api/projects/<int:project_id>/invoices/<int:invoice_id>")
    def api_remove_project_invoice(project_id: int, invoice_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        proj.invoices = [inv for inv in proj.invoices if inv.id != invoice_id]
        db.session.commit()
        return jsonify(project_detail_dto(proj))

    @app.post("/api/projects/<int:project_id>/parts")
    def api_add_project_part(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        part_id = _parse_int(body.get("partId"), "قطعه", 1)
        part = db.session.get(Part, part_id)
        if not part:
            raise ApiError("قطعه یافت نشد.", 404)

        qty_used = _parse_int(body.get("quantityUsed"), "تعداد", 1)
        org_id = body.get("organizationId")
        org_id_int = int(org_id) if org_id not in (None, "") else None
        raw_inv_id = body.get("invoiceId")
        inv_id_int = None
        if raw_inv_id not in (None, ""):
            inv_obj = db.session.get(Invoice, _parse_int(raw_inv_id, "فاکتور", 1))
            if not inv_obj:
                raise ApiError("فاکتور انتخاب‌شده یافت نشد.", 404)
            inv_id_int = inv_obj.id
            if org_id_int is None:
                org_id_int = inv_obj.organization_id

        if org_id_int is not None:
            stock_rows = part_org_stock(part)
            row = next((r for r in stock_rows if r["organizationId"] == org_id_int), None)
            avail = row["free"] if row else 0
            if qty_used > avail:
                raise ApiError(f"موجودی آزاد در این سازمان کافی نیست (موجود: {avail}).", 409)
        else:
            avail = part_summary_dto(part)["quantityFree"]
            if qty_used > avail:
                raise ApiError(f"موجودی آزاد کافی نیست (موجود: {avail}).", 409)

        pp = ProjectPart(
            project_id=proj.id,
            part_id=part.id,
            organization_id=org_id_int,
            invoice_id=inv_id_int,
            quantity_used=qty_used,
            quantity_returned=0,
            date_assigned=normalize_jalali_date(body.get("dateAssigned")) or jalali_today_str(),
            notes=str(body.get("notes") or "").strip(),
        )
        db.session.add(pp)
        db.session.commit()
        return jsonify(project_part_view_dto(pp)), 201

    @app.delete("/api/projects/<int:project_id>/parts/<int:pp_id>")
    def api_remove_project_part(project_id: int, pp_id: int):
        pp = ProjectPart.query.filter_by(id=pp_id, project_id=project_id).first()
        if not pp:
            raise ApiError("رکورد قطعه پروژه یافت نشد.", 404)
        db.session.delete(pp)
        db.session.commit()
        return jsonify({"ok": True})

    @app.post("/api/projects/<int:project_id>/parts/<int:pp_id>/return")
    def api_return_project_part(project_id: int, pp_id: int):
        pp = ProjectPart.query.filter_by(id=pp_id, project_id=project_id).first()
        if not pp:
            raise ApiError("رکورد قطعه پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        qty_ret = _parse_int(body.get("quantityReturn"), "تعداد برگشتی", 1)
        active = max(0, pp.quantity_used - pp.quantity_returned)
        if qty_ret > active:
            raise ApiError(f"تعداد برگشتی بیشتر از تعداد فعال ({active}) است.", 400)
        pp.quantity_returned += qty_ret
        db.session.commit()
        return jsonify(project_part_view_dto(pp))

    @app.post("/api/projects/<int:project_id>/complete")
    def api_complete_project(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        completed_at = normalize_jalali_date(body.get("completedAt")) or jalali_today_str()

        alloc_summary = {"allocatedLines": 0, "allocatedUnits": 0, "skippedParts": []}
        if body.get("deductRemainingInvoiceParts"):
            alloc_summary = _allocate_project_invoice_parts_helper(proj, date_assigned=completed_at)

        returned_total = 0
        for item in body.get("returns") or []:
            pp_id = item.get("projectPartId")
            qty_ret = int(item.get("quantityReturn") or 0)
            if not pp_id or qty_ret <= 0:
                continue
            pp = ProjectPart.query.filter_by(id=int(pp_id), project_id=proj.id).first()
            if not pp:
                continue
            active = max(0, pp.quantity_used - pp.quantity_returned)
            actual = min(qty_ret, active)
            pp.quantity_returned += actual
            returned_total += actual

        proj.status = "completed"
        proj.completed_at = completed_at
        db.session.commit()
        return jsonify(
            {
                "project": project_summary_dto(proj),
                "returnedTotal": returned_total,
                **alloc_summary,
            }
        )

    @app.post("/api/projects/<int:project_id>/images")
    def api_add_project_image(project_id: int):
        proj = db.session.get(Project, project_id)
        if not proj:
            raise ApiError("پروژه یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        data_url = body.get("imageDataUrl")
        if not isinstance(data_url, str) or not data_url.strip():
            raise ApiError("تصویر ارسال نشده است.", 400)
        img_path = _save_base64_image(data_url, Path(app.config["UPLOADS_DIR"]))
        pi = ProjectImage(
            project_id=proj.id,
            image_path=img_path,
            caption=str(body.get("caption") or "").strip(),
            created_at=jalali_today_str(),
        )
        db.session.add(pi)
        db.session.commit()
        return jsonify(pi.to_dto()), 201

    @app.delete("/api/projects/<int:project_id>/images/<int:image_id>")
    def api_remove_project_image(project_id: int, image_id: int):
        pi = ProjectImage.query.filter_by(id=image_id, project_id=project_id).first()
        if not pi:
            raise ApiError("تصویر پروژه یافت نشد.", 404)
        db.session.delete(pi)
        db.session.commit()
        return jsonify({"ok": True})

    # -----------------------------------------------------------------------
    # Ideas
    # -----------------------------------------------------------------------
    @app.get("/api/ideas")
    def api_list_ideas():
        return jsonify([idea_summary_dto(i) for i in Idea.query.order_by(Idea.id.desc()).all()])

    @app.post("/api/ideas")
    def api_create_idea():
        body = request.get_json(silent=True) or {}
        title = str(body.get("title") or "").strip()
        if not title:
            raise ApiError("عنوان ایده الزامی است.", 400)
        status = str(body.get("status") or "pending")
        if status not in ("pending", "active", "done", "cancelled"):
            status = "pending"
        idea = Idea(
            title=title,
            description=str(body.get("description") or "").strip(),
            links=str(body.get("links") or "").strip(),
            status=status,
            created_at=jalali_today_str(),
        )
        db.session.add(idea)
        db.session.commit()
        return jsonify(idea_summary_dto(idea)), 201

    @app.get("/api/ideas/<int:idea_id>")
    def api_get_idea(idea_id: int):
        idea = db.session.get(Idea, idea_id)
        if not idea:
            raise ApiError("ایده یافت نشد.", 404)
        return jsonify(idea_detail_dto(idea))

    @app.put("/api/ideas/<int:idea_id>")
    def api_update_idea(idea_id: int):
        idea = db.session.get(Idea, idea_id)
        if not idea:
            raise ApiError("ایده یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        title = str(body.get("title") or "").strip()
        if not title:
            raise ApiError("عنوان ایده الزامی است.", 400)
        idea.title = title
        idea.description = str(body.get("description") or "").strip()
        idea.links = str(body.get("links") or "").strip()
        if body.get("status") in ("pending", "active", "done", "cancelled"):
            idea.status = body["status"]
        db.session.commit()
        return jsonify(idea_summary_dto(idea))

    @app.delete("/api/ideas/<int:idea_id>")
    def api_delete_idea(idea_id: int):
        idea = db.session.get(Idea, idea_id)
        if not idea:
            raise ApiError("ایده یافت نشد.", 404)
        db.session.delete(idea)
        db.session.commit()
        return jsonify({"ok": True})

    @app.post("/api/ideas/<int:idea_id>/parts")
    def api_add_idea_part(idea_id: int):
        idea = db.session.get(Idea, idea_id)
        if not idea:
            raise ApiError("ایده یافت نشد.", 404)
        body = request.get_json(silent=True) or {}
        mode = body.get("mode", "existing")
        qty = _parse_int(body.get("quantityNeeded"), "تعداد مورد نیاز", 1)
        est = _parse_float(body.get("estimatedPrice"), 0.0)

        part_id = None
        manual_name = ""
        if mode == "existing":
            part_id = _parse_int(body.get("partId"), "قطعه", 1)
            part = db.session.get(Part, part_id)
            if not part:
                raise ApiError("قطعه انتخاب‌شده یافت نشد.", 404)
            if est == 0:
                est = part_summary_dto(part)["avgPrice"]
        else:
            manual_name = str(body.get("partNameManual") or "").strip()
            if not manual_name:
                raise ApiError("نام قطعه دستی الزامی است.", 400)

        ip = IdeaPart(
            idea_id=idea.id,
            part_id=part_id,
            part_name_manual=manual_name,
            quantity_needed=qty,
            estimated_price=est,
            notes=str(body.get("notes") or "").strip(),
        )
        db.session.add(ip)
        db.session.commit()
        return jsonify(idea_part_view_dto(ip)), 201

    @app.delete("/api/ideas/<int:idea_id>/parts/<int:ip_id>")
    def api_remove_idea_part(idea_id: int, ip_id: int):
        ip = IdeaPart.query.filter_by(id=ip_id, idea_id=idea_id).first()
        if not ip:
            raise ApiError("قطعه ایده یافت نشد.", 404)
        db.session.delete(ip)
        db.session.commit()
        return jsonify({"ok": True})

    @app.post("/api/ideas/<int:idea_id>/convert")
    def api_convert_idea(idea_id: int):
        idea = db.session.get(Idea, idea_id)
        if not idea:
            raise ApiError("ایده یافت نشد.", 404)
        if idea.converted_to_project_id:
            raise ApiError("این ایده قبلاً به پروژه تبدیل شده است.", 400)

        proj = Project(
            name=idea.title,
            description=idea.description,
            status="active",
            started_at=jalali_today_str(),
            created_at=jalali_today_str(),
        )
        db.session.add(proj)
        db.session.flush()

        added_count = 0
        skipped: List[Dict[str, Any]] = []
        for ip in idea.parts:
            if not ip.part_id or not ip.part:
                skipped.append(
                    {
                        "name": ip.part_name_manual or "قطعه دستی",
                        "needed": ip.quantity_needed,
                        "available": 0,
                        "reason": "در انبار ثبت نشده است",
                    }
                )
                continue

            stock_rows = part_org_stock(ip.part)
            total_free = sum(r["free"] for r in stock_rows)
            if total_free < ip.quantity_needed:
                skipped.append(
                    {
                        "name": ip.part.name,
                        "needed": ip.quantity_needed,
                        "available": total_free,
                        "reason": "موجودی آزاد کافی نیست",
                    }
                )
                continue

            remaining = ip.quantity_needed
            for row in stock_rows:
                if remaining <= 0:
                    break
                if row["free"] <= 0:
                    continue
                take = min(remaining, row["free"])
                db.session.add(
                    ProjectPart(
                        project_id=proj.id,
                        part_id=ip.part_id,
                        organization_id=row["organizationId"],
                        quantity_used=take,
                        quantity_returned=0,
                        date_assigned=jalali_today_str(),
                        notes=ip.notes or "تبدیل‌شده از ایده",
                    )
                )
                remaining -= take
            added_count += 1

        idea.converted_to_project_id = proj.id
        idea.status = "done"
        db.session.commit()
        return (
            jsonify(
                {
                    "project": project_summary_dto(proj),
                    "addedCount": added_count,
                    "skippedParts": skipped,
                }
            ),
            201,
        )

    # -----------------------------------------------------------------------
    # Backup & Restore
    # -----------------------------------------------------------------------
    @app.get("/api/backup/logs")
    def api_backup_logs():
        logs = BackupLog.query.order_by(BackupLog.id.desc()).limit(30).all()
        return jsonify([l.to_dto() for l in logs])

    @app.post("/api/backup/export")
    def api_backup_export():
        body = request.get_json(silent=True) or {}
        options = {
            "parts": bool(body.get("parts", True)),
            "projects": bool(body.get("projects", True)),
            "ideas": bool(body.get("ideas", True)),
            "invoices": bool(body.get("invoices", True)),
            "images": bool(body.get("images", True)),
        }
        zip_bytes, filename = create_backup_zip(
            options=options,
            uploads_dir=Path(app.config["UPLOADS_DIR"]),
            backups_dir=Path(app.config["BACKUPS_DIR"]),
        )
        return Response(
            zip_bytes,
            mimetype="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "X-Backup-Filename": filename,
            },
        )

    @app.get("/api/backup/download/<path:filename>")
    def api_backup_download(filename: str):
        target = safe_resolve_under(Path(app.config["BACKUPS_DIR"]), filename)
        if not target or not target.exists():
            raise ApiError("فایل پشتیبان یافت نشد.", 404)
        resp = send_from_directory(target.parent, target.name, as_attachment=True)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp

    @app.post("/api/backup/import")
    def api_backup_import():
        body = request.get_json(silent=True) or {}
        filename = str(body.get("filename") or "backup.zip")
        zip_bytes: Optional[bytes] = None
        payload: Optional[Dict[str, Any]] = None

        if isinstance(body.get("zipBase64"), str) and body["zipBase64"].strip():
            try:
                zip_bytes = base64.b64decode(body["zipBase64"])
                with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
                    if "data.json" not in zf.namelist():
                        raise ApiError("فایل data.json داخل آرشیو پشتیبان یافت نشد.", 400)
                    payload = json.loads(zf.read("data.json").decode("utf-8"))
            except ApiError:
                raise
            except Exception:
                raise ApiError("فایل ZIP پشتیبان معتبر نیست یا خراب است.", 400)
        elif isinstance(body.get("jsonPayload"), dict):
            payload = body["jsonPayload"]
        else:
            raise ApiError("فایل پشتیبان ارسال نشده است.", 400)

        auto_name, log = restore_backup_payload(
            data=payload,
            source_filename=filename,
            uploads_dir=Path(app.config["UPLOADS_DIR"]),
            backups_dir=Path(app.config["BACKUPS_DIR"]),
            zip_bytes=zip_bytes,
        )
        return jsonify({"autoBackupFilename": auto_name, "log": log.to_dto()})

    # -----------------------------------------------------------------------
    # Serve compiled React SPA («دفترچه مهندسی») from frontend/dist
    # -----------------------------------------------------------------------
    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_spa(path: str):
        if path.startswith("api/"):
            return jsonify({"error": "مسیر API یافت نشد."}), 404
        dist_dir = Path(app.config["FRONTEND_DIST"])
        if not dist_dir.exists():
            return (
                "Frontend build not found. Run `cd frontend && npm install && npm run build` "
                "or start with `docker compose up --build`.",
                503,
            )
        if path:
            candidate = (dist_dir / path).resolve()
            try:
                candidate.relative_to(dist_dir.resolve())
                if candidate.is_file():
                    return send_from_directory(dist_dir, path)
            except ValueError:
                return jsonify({"error": "مسیر نامعتبر است."}), 400
        return send_from_directory(dist_dir, "index.html")

    return app


app = create_app()

if __name__ == "__main__":
    host = os.environ.get("FLASK_HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0").lower() in ("1", "true", "yes")
    app.run(host=host, port=port, debug=debug)
