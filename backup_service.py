"""Full ZIP backup export & restore service (data.json + images/ + attachments/) with Zip Slip guard."""

from __future__ import annotations

import io
import json
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from jalali_utils import jalali_now_str, jalali_today_str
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
)
from security import safe_resolve_under, sanitize_archive_filename


def build_export_payload(options: Dict[str, bool]) -> Dict[str, Any]:
    include_parts = bool(options.get("parts", True))
    include_projects = bool(options.get("projects", True))
    include_ideas = bool(options.get("ideas", True))
    include_invoices = bool(options.get("invoices", True))

    orgs = Organization.query.order_by(Organization.id.asc()).all()
    tags = Tag.query.order_by(Tag.id.asc()).all()

    parts_data = []
    if include_parts:
        for p in Part.query.order_by(Part.id.asc()).all():
            parts_data.append(
                {
                    "ref_id": p.id,
                    "name": p.name,
                    "description": p.description,
                    "source_url": p.source_url,
                    "image_path": p.image_path,
                    "tags": [t.name for t in p.tags],
                    "attachments": [
                        {
                            "title": a.title,
                            "original_name": a.original_name,
                            "file_path": a.file_path,
                            "mime_type": a.mime_type,
                            "file_size": a.file_size,
                            "kind": a.kind,
                        }
                        for a in p.attachments
                    ],
                    "purchases": [
                        {
                            "organization_name": pu.organization.name if pu.organization else None,
                            "invoice_ref": pu.invoice_id,
                            "quantity": pu.quantity,
                            "unit_price": pu.unit_price,
                            "total_price": pu.total_price,
                            "vendor": pu.vendor,
                            "link": pu.link,
                            "purchase_date": pu.purchase_date,
                            "notes": pu.notes,
                        }
                        for pu in p.purchases
                    ],
                }
            )

    projects_data = []
    if include_projects:
        for pr in Project.query.order_by(Project.id.asc()).all():
            projects_data.append(
                {
                    "ref_id": pr.id,
                    "name": pr.name,
                    "description": pr.description,
                    "status": pr.status,
                    "started_at": pr.started_at,
                    "completed_at": pr.completed_at,
                    "parts": [
                        {
                            "part_ref": pp.part_id,
                            "part_name": pp.part.name if pp.part else "",
                            "organization_name": pp.organization.name if pp.organization else None,
                            "invoice_ref": pp.invoice_id,
                            "quantity_used": pp.quantity_used,
                            "quantity_returned": pp.quantity_returned,
                            "date_assigned": pp.date_assigned,
                            "notes": pp.notes,
                        }
                        for pp in pr.parts
                    ],
                    "images": [{"image_path": im.image_path, "caption": im.caption} for im in pr.images],
                    "invoice_refs": [inv.id for inv in pr.invoices],
                }
            )

    ideas_data = []
    if include_ideas:
        for idea in Idea.query.order_by(Idea.id.asc()).all():
            ideas_data.append(
                {
                    "title": idea.title,
                    "description": idea.description,
                    "links": idea.links,
                    "status": idea.status,
                    "converted_project_ref": idea.converted_to_project_id,
                    "parts": [
                        {
                            "part_ref": ip.part_id,
                            "part_name": ip.part.name if ip.part else None,
                            "part_name_manual": ip.part_name_manual,
                            "quantity_needed": ip.quantity_needed,
                            "estimated_price": ip.estimated_price,
                            "notes": ip.notes,
                        }
                        for ip in idea.parts
                    ],
                }
            )

    invoices_data = []
    if include_invoices:
        for inv in Invoice.query.order_by(Invoice.id.asc()).all():
            invoices_data.append(
                {
                    "ref_id": inv.id,
                    "organization_name": inv.organization.name if inv.organization else "قطعات شخصی من",
                    "invoice_date": inv.invoice_date,
                    "cost_date": inv.cost_date,
                    "receipt_date": inv.receipt_date,
                    "received": bool(inv.received),
                    "notes": inv.notes,
                    "invoice_image_path": inv.invoice_image_path,
                    "receipt_image_path": inv.receipt_image_path,
                    "items": [
                        {
                            "part_ref": it.part_id,
                            "part_name": it.part.name if it.part else None,
                            "quantity": it.quantity,
                            "unit_price": it.unit_price,
                            "total_price": it.total_price,
                            "notes": it.notes,
                        }
                        for it in inv.items
                    ],
                }
            )

    return {
        "version": 2,
        "exported_at": jalali_now_str(),
        "organizations": [{"name": o.name, "is_self": bool(o.is_self)} for o in orgs],
        "tags": [{"name": t.name, "color": t.color} for t in tags],
        "parts": parts_data,
        "projects": projects_data,
        "ideas": ideas_data,
        "invoices": invoices_data,
    }


def create_backup_zip(
    options: Dict[str, bool],
    uploads_dir: Path,
    backups_dir: Path,
    filename_prefix: str = "parts-backup",
    log_action: bool = True,
) -> Tuple[bytes, str]:
    backups_dir.mkdir(parents=True, exist_ok=True)
    payload = build_export_payload(options)
    include_images = bool(options.get("images", True))

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("data.json", json.dumps(payload, ensure_ascii=False, indent=2))
        if include_images:
            if uploads_dir.exists():
                for entry in uploads_dir.iterdir():
                    if entry.is_file():
                        zf.write(entry, arcname=f"images/{entry.name}")
            attachments_dir = uploads_dir / "attachments"
            if attachments_dir.exists():
                for entry in attachments_dir.iterdir():
                    if entry.is_file():
                        zf.write(entry, arcname=f"attachments/{entry.name}")

    zip_bytes = buf.getvalue()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    filename = f"{filename_prefix}-{stamp}.zip"
    target = safe_resolve_under(backups_dir, filename)
    if target:
        target.write_bytes(zip_bytes)

    if log_action:
        sections = [k for k in ("parts", "projects", "ideas", "invoices", "images") if options.get(k, True)]
        log = BackupLog(
            action="export",
            filename=filename,
            detail=f"بخش‌ها: {', '.join(sections)} ({len(payload['parts'])} قطعه، {len(payload['projects'])} پروژه)",
            created_at=jalali_now_str(),
        )
        db.session.add(log)
        db.session.commit()

    return zip_bytes, filename


def restore_backup_payload(
    data: Dict[str, Any],
    source_filename: str,
    uploads_dir: Path,
    backups_dir: Path,
    zip_bytes: Optional[bytes] = None,
) -> Tuple[str, BackupLog]:
    # 1. Always create an automatic safety backup before overwriting current data
    _, auto_filename = create_backup_zip(
        {"parts": True, "projects": True, "ideas": True, "invoices": True, "images": True},
        uploads_dir=uploads_dir,
        backups_dir=backups_dir,
        filename_prefix="auto-before-restore",
        log_action=False,
    )

    # 2. Extract safe images/ and attachments/ from ZIP if provided (Zip Slip protected)
    if zip_bytes:
        uploads_dir.mkdir(parents=True, exist_ok=True)
        attachments_dir = uploads_dir / "attachments"
        attachments_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            for member in zf.infolist():
                if member.is_dir():
                    continue
                name = member.filename.replace("\\", "/")
                if name.startswith("images/"):
                    rel = name[len("images/") :]
                    if "/" in rel or ".." in rel:
                        continue
                    safe_target = safe_resolve_under(uploads_dir, rel)
                    if safe_target:
                        safe_target.write_bytes(zf.read(member))
                elif name.startswith("attachments/"):
                    rel = name[len("attachments/") :]
                    if "/" in rel or ".." in rel:
                        continue
                    safe_target = safe_resolve_under(attachments_dir, rel)
                    if safe_target:
                        safe_target.write_bytes(zf.read(member))

    # 3. Clear existing operational tables cleanly (keep BackupLog history)
    IdeaPart.query.delete()
    Idea.query.delete()
    ProjectImage.query.delete()
    ProjectPart.query.delete()
    db.session.execute(db.text("DELETE FROM project_invoices"))
    Project.query.delete()
    Purchase.query.delete()
    InvoiceItem.query.delete()
    Invoice.query.delete()
    PartAttachment.query.delete()
    db.session.execute(db.text("DELETE FROM part_tags"))
    Part.query.delete()
    Tag.query.delete()
    Organization.query.delete()
    db.session.flush()

    # 4. Recreate organizations & tags
    org_by_name: Dict[str, Organization] = {}
    for o in data.get("organizations") or []:
        name = str(o.get("name") or "").strip()
        if not name or name in org_by_name:
            continue
        org = Organization(name=name, is_self=bool(o.get("is_self")))
        db.session.add(org)
        org_by_name[name] = org
    if not any(o.is_self for o in org_by_name.values()):
        default_org = Organization(name="قطعات شخصی من", is_self=True)
        db.session.add(default_org)
        org_by_name[default_org.name] = default_org
    db.session.flush()

    tag_by_name: Dict[str, Tag] = {}
    for t in data.get("tags") or []:
        name = str(t.get("name") or "").strip()
        if not name or name in tag_by_name:
            continue
        tag = Tag(name=name, color=str(t.get("color") or "#8b5e3c"))
        db.session.add(tag)
        tag_by_name[name] = tag
    db.session.flush()

    # 5. Parts + Attachments
    part_by_ref: Dict[int, Part] = {}
    part_by_name: Dict[str, Part] = {}
    pending_purchases: List[Tuple[Part, Dict[str, Any]]] = []

    for p_data in data.get("parts") or []:
        name = str(p_data.get("name") or "").strip()
        if not name:
            continue
        part = Part(
            name=name,
            description=str(p_data.get("description") or ""),
            source_url=str(p_data.get("source_url") or ""),
            image_path=p_data.get("image_path"),
            created_at=jalali_today_str(),
        )
        for tname in p_data.get("tags") or []:
            if tname in tag_by_name:
                part.tags.append(tag_by_name[tname])
        db.session.add(part)
        db.session.flush()

        ref_id = p_data.get("ref_id")
        if isinstance(ref_id, int):
            part_by_ref[ref_id] = part
        part_by_name[name] = part

        for a in p_data.get("attachments") or []:
            att = PartAttachment(
                part_id=part.id,
                title=str(a.get("title") or a.get("original_name") or "پیوست"),
                original_name=str(a.get("original_name") or "file"),
                file_path=str(a.get("file_path") or ""),
                mime_type=str(a.get("mime_type") or "application/octet-stream"),
                file_size=int(a.get("file_size") or 0),
                kind=str(a.get("kind") or "document"),
                created_at=jalali_today_str(),
            )
            db.session.add(att)

        for pu_data in p_data.get("purchases") or []:
            pending_purchases.append((part, pu_data))

    # 6. Invoices
    inv_by_ref: Dict[int, Invoice] = {}
    fallback_org = next(iter(org_by_name.values()))
    for inv_data in data.get("invoices") or []:
        org = org_by_name.get(str(inv_data.get("organization_name") or ""), fallback_org)
        inv = Invoice(
            organization_id=org.id,
            invoice_date=str(inv_data.get("invoice_date") or ""),
            cost_date=str(inv_data.get("cost_date") or ""),
            receipt_date=str(inv_data.get("receipt_date") or ""),
            received=bool(inv_data.get("received")),
            notes=str(inv_data.get("notes") or ""),
            invoice_image_path=inv_data.get("invoice_image_path"),
            receipt_image_path=inv_data.get("receipt_image_path"),
            created_at=jalali_today_str(),
        )
        db.session.add(inv)
        db.session.flush()
        if isinstance(inv_data.get("ref_id"), int):
            inv_by_ref[inv_data["ref_id"]] = inv

        for it in inv_data.get("items") or []:
            p_obj = part_by_ref.get(it.get("part_ref")) or part_by_name.get(str(it.get("part_name") or ""))
            db.session.add(
                InvoiceItem(
                    invoice_id=inv.id,
                    part_id=p_obj.id if p_obj else None,
                    quantity=int(it.get("quantity") or 1),
                    unit_price=float(it.get("unit_price") or 0),
                    total_price=float(it.get("total_price") or 0),
                    notes=str(it.get("notes") or ""),
                )
            )

    # 7. Purchases (now that invoices exist)
    for part, pu_data in pending_purchases:
        org = org_by_name.get(str(pu_data.get("organization_name") or ""))
        inv = inv_by_ref.get(pu_data.get("invoice_ref"))
        db.session.add(
            Purchase(
                part_id=part.id,
                organization_id=org.id if org else None,
                invoice_id=inv.id if inv else None,
                quantity=int(pu_data.get("quantity") or 1),
                unit_price=float(pu_data.get("unit_price") or 0),
                total_price=float(pu_data.get("total_price") or 0),
                vendor=str(pu_data.get("vendor") or ""),
                link=str(pu_data.get("link") or ""),
                purchase_date=str(pu_data.get("purchase_date") or ""),
                notes=str(pu_data.get("notes") or ""),
                created_at=jalali_today_str(),
            )
        )

    # 8. Projects
    proj_by_ref: Dict[int, Project] = {}
    for pr_data in data.get("projects") or []:
        name = str(pr_data.get("name") or "").strip()
        if not name:
            continue
        proj = Project(
            name=name,
            description=str(pr_data.get("description") or ""),
            status=str(pr_data.get("status") or "active"),
            started_at=str(pr_data.get("started_at") or ""),
            completed_at=str(pr_data.get("completed_at") or ""),
            created_at=jalali_today_str(),
        )
        db.session.add(proj)
        db.session.flush()
        if isinstance(pr_data.get("ref_id"), int):
            proj_by_ref[pr_data["ref_id"]] = proj

        for pp_data in pr_data.get("parts") or []:
            p_obj = part_by_ref.get(pp_data.get("part_ref")) or part_by_name.get(str(pp_data.get("part_name") or ""))
            if not p_obj:
                continue
            org = org_by_name.get(str(pp_data.get("organization_name") or ""))
            inv_obj = inv_by_ref.get(pp_data.get("invoice_ref"))
            db.session.add(
                ProjectPart(
                    project_id=proj.id,
                    part_id=p_obj.id,
                    organization_id=org.id if org else None,
                    invoice_id=inv_obj.id if inv_obj else None,
                    quantity_used=int(pp_data.get("quantity_used") or 1),
                    quantity_returned=int(pp_data.get("quantity_returned") or 0),
                    date_assigned=str(pp_data.get("date_assigned") or ""),
                    notes=str(pp_data.get("notes") or ""),
                )
            )
        for im in pr_data.get("images") or []:
            if im.get("image_path"):
                db.session.add(
                    ProjectImage(
                        project_id=proj.id,
                        image_path=str(im["image_path"]),
                        caption=str(im.get("caption") or ""),
                        created_at=jalali_today_str(),
                    )
                )
        for iref in pr_data.get("invoice_refs") or []:
            inv_obj = inv_by_ref.get(iref)
            if inv_obj and inv_obj not in proj.invoices:
                proj.invoices.append(inv_obj)

    # 9. Ideas
    for id_data in data.get("ideas") or []:
        title = str(id_data.get("title") or "").strip()
        if not title:
            continue
        conv_proj = proj_by_ref.get(id_data.get("converted_project_ref"))
        idea = Idea(
            title=title,
            description=str(id_data.get("description") or ""),
            links=str(id_data.get("links") or ""),
            status=str(id_data.get("status") or "pending"),
            converted_to_project_id=conv_proj.id if conv_proj else None,
            created_at=jalali_today_str(),
        )
        db.session.add(idea)
        db.session.flush()

        for ip_data in id_data.get("parts") or []:
            p_obj = part_by_ref.get(ip_data.get("part_ref")) or part_by_name.get(str(ip_data.get("part_name") or ""))
            db.session.add(
                IdeaPart(
                    idea_id=idea.id,
                    part_id=p_obj.id if p_obj else None,
                    part_name_manual=str(ip_data.get("part_name_manual") or ""),
                    quantity_needed=int(ip_data.get("quantity_needed") or 1),
                    estimated_price=float(ip_data.get("estimated_price") or 0),
                    notes=str(ip_data.get("notes") or ""),
                )
            )

    safe_src = sanitize_archive_filename(source_filename) or "backup.zip"
    log = BackupLog(
        action="import",
        filename=safe_src,
        detail=f"بازیابی موفق ({len(part_by_name)} قطعه، {len(proj_by_ref)} پروژه) — پشتیبان خودکار: {auto_filename}",
        created_at=jalali_now_str(),
    )
    db.session.add(log)
    db.session.commit()
    return auto_filename, log
