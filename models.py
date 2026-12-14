"""SQLAlchemy ORM models, computed stock/cost helpers, DTO serializers, and initial seed."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from flask_sqlalchemy import SQLAlchemy

from jalali_utils import jalali_now_str, jalali_today_str

db = SQLAlchemy()

part_tags = db.Table(
    "part_tags",
    db.Column("part_id", db.Integer, db.ForeignKey("parts.id", ondelete="CASCADE"), primary_key=True),
    db.Column("tag_id", db.Integer, db.ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
)

project_invoices = db.Table(
    "project_invoices",
    db.Column("project_id", db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
    db.Column("invoice_id", db.Integer, db.ForeignKey("invoices.id", ondelete="CASCADE"), primary_key=True),
)


class Organization(db.Model):
    __tablename__ = "organizations"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), unique=True, nullable=False)
    is_self = db.Column(db.Boolean, default=False, nullable=False)

    purchases = db.relationship("Purchase", backref="organization", lazy=True)
    invoices = db.relationship("Invoice", backref="organization", lazy=True)
    project_parts = db.relationship("ProjectPart", backref="organization", lazy=True)

    def to_basic(self) -> Dict[str, Any]:
        return {"id": self.id, "name": self.name, "isSelf": bool(self.is_self)}


class Tag(db.Model):
    __tablename__ = "tags"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), unique=True, nullable=False)
    color = db.Column(db.String(20), default="#8b5e3c", nullable=False)

    def to_basic(self) -> Dict[str, Any]:
        return {"id": self.id, "name": self.name, "color": self.color}


class Part(db.Model):
    __tablename__ = "parts"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default="", nullable=False)
    source_url = db.Column(db.String(1024), default="", nullable=False)
    image_path = db.Column(db.String(512), nullable=True)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    tags = db.relationship("Tag", secondary=part_tags, lazy="subquery", backref=db.backref("parts", lazy=True))
    purchases = db.relationship("Purchase", backref="part", cascade="all, delete-orphan", lazy=True)
    attachments = db.relationship("PartAttachment", backref="part", cascade="all, delete-orphan", lazy=True)
    project_parts = db.relationship("ProjectPart", backref="part", lazy=True)
    idea_parts = db.relationship("IdeaPart", backref="part", lazy=True)


class PartAttachment(db.Model):
    __tablename__ = "part_attachments"

    id = db.Column(db.Integer, primary_key=True)
    part_id = db.Column(db.Integer, db.ForeignKey("parts.id", ondelete="CASCADE"), nullable=False, index=True)
    title = db.Column(db.String(200), nullable=False)
    original_name = db.Column(db.String(260), nullable=False)
    file_path = db.Column(db.String(512), nullable=False)
    mime_type = db.Column(db.String(120), default="application/octet-stream", nullable=False)
    file_size = db.Column(db.Integer, default=0, nullable=False)
    kind = db.Column(db.String(20), default="document", nullable=False)  # image | pdf | document
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    def to_dto(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "partId": self.part_id,
            "title": self.title,
            "originalName": self.original_name,
            "filePath": self.file_path,
            "mimeType": self.mime_type,
            "fileSize": self.file_size,
            "kind": self.kind,
            "createdAt": self.created_at,
        }


class Invoice(db.Model):
    __tablename__ = "invoices"

    id = db.Column(db.Integer, primary_key=True)
    organization_id = db.Column(db.Integer, db.ForeignKey("organizations.id"), nullable=False)
    invoice_date = db.Column(db.String(40), default="", nullable=False)
    cost_date = db.Column(db.String(40), default="", nullable=False)
    receipt_date = db.Column(db.String(40), default="", nullable=False)
    received = db.Column(db.Boolean, default=False, nullable=False)
    notes = db.Column(db.Text, default="", nullable=False)
    invoice_image_path = db.Column(db.String(512), nullable=True)
    receipt_image_path = db.Column(db.String(512), nullable=True)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    items = db.relationship("InvoiceItem", backref="invoice", cascade="all, delete-orphan", lazy=True)
    purchases = db.relationship("Purchase", backref="invoice", lazy=True)


class InvoiceItem(db.Model):
    __tablename__ = "invoice_items"

    id = db.Column(db.Integer, primary_key=True)
    invoice_id = db.Column(db.Integer, db.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True)
    part_id = db.Column(db.Integer, db.ForeignKey("parts.id", ondelete="SET NULL"), nullable=True)
    quantity = db.Column(db.Integer, nullable=False, default=1)
    unit_price = db.Column(db.Float, nullable=False, default=0.0)
    total_price = db.Column(db.Float, nullable=False, default=0.0)
    notes = db.Column(db.Text, default="", nullable=False)

    part = db.relationship("Part", lazy=True)


class Purchase(db.Model):
    __tablename__ = "purchases"

    id = db.Column(db.Integer, primary_key=True)
    part_id = db.Column(db.Integer, db.ForeignKey("parts.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = db.Column(db.Integer, db.ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True)
    invoice_id = db.Column(db.Integer, db.ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True)
    purchase_date = db.Column(db.String(40), default="", nullable=False)
    quantity = db.Column(db.Integer, nullable=False, default=1)
    unit_price = db.Column(db.Float, nullable=False, default=0.0)
    total_price = db.Column(db.Float, nullable=False, default=0.0)
    vendor = db.Column(db.String(160), default="", nullable=False)
    link = db.Column(db.String(1024), default="", nullable=False)
    notes = db.Column(db.Text, default="", nullable=False)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)


class Project(db.Model):
    __tablename__ = "projects"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default="", nullable=False)
    status = db.Column(db.String(24), default="active", nullable=False)  # active | paused | completed
    started_at = db.Column(db.String(40), default="", nullable=False)
    completed_at = db.Column(db.String(40), default="", nullable=False)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    parts = db.relationship("ProjectPart", backref="project", cascade="all, delete-orphan", lazy=True)
    images = db.relationship("ProjectImage", backref="project", cascade="all, delete-orphan", lazy=True)
    invoices = db.relationship(
        "Invoice",
        secondary=project_invoices,
        lazy="subquery",
        backref=db.backref("projects", lazy="subquery"),
    )


class ProjectPart(db.Model):
    __tablename__ = "project_parts"

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    part_id = db.Column(db.Integer, db.ForeignKey("parts.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = db.Column(db.Integer, db.ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True)
    invoice_id = db.Column(db.Integer, db.ForeignKey("invoices.id", ondelete="SET NULL"), nullable=True)
    quantity_used = db.Column(db.Integer, nullable=False, default=1)
    quantity_returned = db.Column(db.Integer, nullable=False, default=0)
    date_assigned = db.Column(db.String(40), default="", nullable=False)
    notes = db.Column(db.Text, default="", nullable=False)


class ProjectImage(db.Model):
    __tablename__ = "project_images"

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    image_path = db.Column(db.String(512), nullable=False)
    caption = db.Column(db.String(300), default="", nullable=False)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    def to_dto(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "projectId": self.project_id,
            "imagePath": self.image_path,
            "caption": self.caption,
            "createdAt": self.created_at,
        }


class Idea(db.Model):
    __tablename__ = "ideas"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default="", nullable=False)
    links = db.Column(db.Text, default="", nullable=False)
    status = db.Column(db.String(24), default="pending", nullable=False)  # pending | active | done | cancelled
    converted_to_project_id = db.Column(db.Integer, db.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(db.String(40), default=jalali_today_str, nullable=False)

    parts = db.relationship("IdeaPart", backref="idea", cascade="all, delete-orphan", lazy=True)
    converted_project = db.relationship("Project", foreign_keys=[converted_to_project_id], lazy=True)


class IdeaPart(db.Model):
    __tablename__ = "idea_parts"

    id = db.Column(db.Integer, primary_key=True)
    idea_id = db.Column(db.Integer, db.ForeignKey("ideas.id", ondelete="CASCADE"), nullable=False, index=True)
    part_id = db.Column(db.Integer, db.ForeignKey("parts.id", ondelete="SET NULL"), nullable=True)
    part_name_manual = db.Column(db.String(200), default="", nullable=False)
    quantity_needed = db.Column(db.Integer, nullable=False, default=1)
    estimated_price = db.Column(db.Float, nullable=False, default=0.0)
    notes = db.Column(db.Text, default="", nullable=False)


class BackupLog(db.Model):
    __tablename__ = "backup_logs"

    id = db.Column(db.Integer, primary_key=True)
    action = db.Column(db.String(20), nullable=False)  # export | import
    filename = db.Column(db.String(260), nullable=False)
    detail = db.Column(db.Text, default="", nullable=False)
    created_at = db.Column(db.String(40), default=jalali_now_str, nullable=False)

    def to_dto(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "action": self.action,
            "filename": self.filename,
            "detail": self.detail,
            "createdAt": self.created_at,
        }


# ---------------------------------------------------------------------------
# Computed DTO builders matching frontend/src/lib/types.ts 1:1
# ---------------------------------------------------------------------------


def part_summary_dto(part: Part) -> Dict[str, Any]:
    purchases = sorted(part.purchases, key=lambda p: p.id, reverse=True)
    qty_total = sum(p.quantity for p in purchases)
    total_cost = sum(p.total_price for p in purchases)
    qty_in_use = sum(max(0, pp.quantity_used - pp.quantity_returned) for pp in part.project_parts)
    qty_free = max(0, qty_total - qty_in_use)
    avg_price = round(total_cost / qty_total) if qty_total > 0 else 0

    last_vendor = ""
    last_link = ""
    for pu in purchases:
        if not last_vendor and pu.vendor:
            last_vendor = pu.vendor
        if not last_link and pu.link:
            last_link = pu.link
        if last_vendor and last_link:
            break

    tags_list = sorted(part.tags, key=lambda t: t.name)
    return {
        "id": part.id,
        "name": part.name,
        "description": part.description or "",
        "sourceUrl": part.source_url or "",
        "imagePath": part.image_path,
        "tagIds": [t.id for t in tags_list],
        "createdAt": part.created_at,
        "tags": [t.to_basic() for t in tags_list],
        "quantityTotal": qty_total,
        "quantityInUse": qty_in_use,
        "quantityFree": qty_free,
        "totalCost": round(total_cost),
        "avgPrice": avg_price,
        "lastVendor": last_vendor,
        "lastLink": last_link,
        "purchaseCount": len(purchases),
        "attachmentCount": len(part.attachments),
    }


def purchase_view_dto(pu: Purchase) -> Dict[str, Any]:
    return {
        "id": pu.id,
        "partId": pu.part_id,
        "organizationId": pu.organization_id,
        "invoiceId": pu.invoice_id,
        "purchaseDate": pu.purchase_date,
        "quantity": pu.quantity,
        "unitPrice": round(pu.unit_price),
        "totalPrice": round(pu.total_price),
        "vendor": pu.vendor or "",
        "link": pu.link or "",
        "notes": pu.notes or "",
        "createdAt": pu.created_at,
        "organizationName": pu.organization.name if pu.organization else None,
        "partName": pu.part.name if pu.part else "",
    }


def part_org_stock(part: Part) -> List[Dict[str, Any]]:
    purchased_by_org: Dict[Optional[int], int] = {}
    used_by_org: Dict[Optional[int], int] = {}

    for pu in part.purchases:
        purchased_by_org[pu.organization_id] = purchased_by_org.get(pu.organization_id, 0) + pu.quantity
    for pp in part.project_parts:
        active = max(0, pp.quantity_used - pp.quantity_returned)
        if active > 0:
            used_by_org[pp.organization_id] = used_by_org.get(pp.organization_id, 0) + active

    org_ids = set(purchased_by_org.keys()) | set(used_by_org.keys())
    orgs_map = {o.id: o for o in Organization.query.all()}
    rows: List[Dict[str, Any]] = []
    for oid in org_ids:
        org = orgs_map.get(oid) if oid is not None else None
        p_qty = purchased_by_org.get(oid, 0)
        u_qty = used_by_org.get(oid, 0)
        rows.append(
            {
                "organizationId": oid,
                "organizationName": org.name if org else "بدون سازمان",
                "isSelf": bool(org.is_self) if org else False,
                "purchased": p_qty,
                "used": u_qty,
                "free": max(0, p_qty - u_qty),
            }
        )
    rows.sort(key=lambda r: (0 if r["isSelf"] else 1, r["organizationName"]))
    return rows


def project_part_view_dto(pp: ProjectPart) -> Dict[str, Any]:
    part_sum = part_summary_dto(pp.part) if pp.part else None
    avg_p = part_sum["avgPrice"] if part_sum else 0
    qty_active = max(0, pp.quantity_used - pp.quantity_returned)
    return {
        "id": pp.id,
        "projectId": pp.project_id,
        "partId": pp.part_id,
        "organizationId": pp.organization_id,
        "invoiceId": pp.invoice_id,
        "quantityUsed": pp.quantity_used,
        "quantityReturned": pp.quantity_returned,
        "dateAssigned": pp.date_assigned,
        "notes": pp.notes or "",
        "partName": pp.part.name if pp.part else "",
        "partImagePath": pp.part.image_path if pp.part else None,
        "partAvgPrice": avg_p,
        "organizationName": pp.organization.name if pp.organization else None,
        "quantityActive": qty_active,
        "activeCost": round(qty_active * avg_p),
    }


def part_detail_dto(part: Part) -> Dict[str, Any]:
    purchases = sorted(part.purchases, key=lambda p: p.id, reverse=True)
    usages = []
    for pp in sorted(part.project_parts, key=lambda x: x.id, reverse=True):
        row = project_part_view_dto(pp)
        row["projectName"] = pp.project.name if pp.project else ""
        row["projectStatus"] = pp.project.status if pp.project else "active"
        usages.append(row)
    attachments = sorted(part.attachments, key=lambda a: a.id, reverse=True)
    return {
        "part": part_summary_dto(part),
        "purchases": [purchase_view_dto(pu) for pu in purchases],
        "usages": usages,
        "orgStock": part_org_stock(part),
        "attachments": [a.to_dto() for a in attachments],
    }


def organization_summary_dto(org: Organization) -> Dict[str, Any]:
    total_qty = sum(pu.quantity for pu in org.purchases)
    total_val = sum(pu.total_price for pu in org.purchases)
    used_qty = sum(max(0, pp.quantity_used - pp.quantity_returned) for pp in org.project_parts)
    return {
        "id": org.id,
        "name": org.name,
        "isSelf": bool(org.is_self),
        "purchaseCount": len(org.purchases),
        "totalQuantity": total_qty,
        "freeQuantity": max(0, total_qty - used_qty),
        "totalValue": round(total_val),
        "invoiceCount": len(org.invoices),
    }


def tag_summary_dto(tag: Tag) -> Dict[str, Any]:
    return {"id": tag.id, "name": tag.name, "color": tag.color, "partCount": len(tag.parts)}


def invoice_summary_dto(inv: Invoice) -> Dict[str, Any]:
    total_amount = sum(item.total_price for item in inv.items)
    linked_projects = sorted(inv.projects, key=lambda p: p.id, reverse=True)
    return {
        "id": inv.id,
        "organizationId": inv.organization_id,
        "invoiceDate": inv.invoice_date,
        "costDate": inv.cost_date,
        "receiptDate": inv.receipt_date,
        "received": bool(inv.received),
        "notes": inv.notes or "",
        "invoiceImagePath": inv.invoice_image_path,
        "receiptImagePath": inv.receipt_image_path,
        "createdAt": inv.created_at,
        "organizationName": inv.organization.name if inv.organization else "—",
        "itemCount": len(inv.items),
        "totalAmount": round(total_amount),
        "projects": [{"id": pr.id, "name": pr.name, "status": pr.status} for pr in linked_projects],
    }


def invoice_detail_dto(inv: Invoice) -> Dict[str, Any]:
    items = [
        {
            "id": it.id,
            "invoiceId": it.invoice_id,
            "partId": it.part_id,
            "quantity": it.quantity,
            "unitPrice": round(it.unit_price),
            "totalPrice": round(it.total_price),
            "notes": it.notes or "",
            "partName": it.part.name if it.part else None,
            "partTags": [t.to_basic() for t in sorted(it.part.tags, key=lambda x: x.name)] if it.part else [],
        }
        for it in inv.items
    ]
    return {"invoice": invoice_summary_dto(inv), "items": items}


def project_summary_dto(proj: Project) -> Dict[str, Any]:
    views = [project_part_view_dto(pp) for pp in proj.parts]
    active_units = sum(v["quantityActive"] for v in views)
    total_cost = sum(v["activeCost"] for v in views)
    linked_invs = list(proj.invoices)
    invoices_total_cost = sum(sum(it.total_price for it in inv.items) for inv in linked_invs)
    return {
        "id": proj.id,
        "name": proj.name,
        "description": proj.description or "",
        "status": proj.status,
        "startedAt": proj.started_at,
        "completedAt": proj.completed_at,
        "createdAt": proj.created_at,
        "partCount": len(views),
        "activePartUnits": active_units,
        "totalCost": round(total_cost),
        "imageCount": len(proj.images),
        "invoiceCount": len(linked_invs),
        "invoicesTotalCost": round(invoices_total_cost),
    }


def project_invoice_parts_dto(proj: Project) -> List[Dict[str, Any]]:
    linked_invs = sorted(proj.invoices, key=lambda i: i.id, reverse=True)
    result: List[Dict[str, Any]] = []
    for inv in linked_invs:
        org_name = inv.organization.name if inv.organization else "—"
        qty_by_part: Dict[int, int] = {}
        part_objs: Dict[int, Part] = {}
        for it in inv.items:
            if it.part_id is not None and it.part is not None:
                qty_by_part[it.part_id] = qty_by_part.get(it.part_id, 0) + it.quantity
                part_objs[it.part_id] = it.part

        for pid, inv_qty in qty_by_part.items():
            part = part_objs[pid]
            allocated_qty = sum(
                max(0, pp.quantity_used - pp.quantity_returned)
                for pp in proj.parts
                if pp.invoice_id == inv.id and pp.part_id == pid
            )
            org_rows = part_org_stock(part)
            org_row = next((r for r in org_rows if r["organizationId"] == inv.organization_id), None)
            free_in_org = org_row["free"] if org_row else 0
            free_total = part_summary_dto(part)["quantityFree"]
            result.append(
                {
                    "invoiceId": inv.id,
                    "invoiceDate": inv.invoice_date or "",
                    "organizationId": inv.organization_id,
                    "organizationName": org_name,
                    "partId": part.id,
                    "partName": part.name,
                    "partImagePath": part.image_path,
                    "invoiceQuantity": inv_qty,
                    "allocatedQuantity": allocated_qty,
                    "remainingQuantity": max(0, inv_qty - allocated_qty),
                    "freeInOrg": max(0, free_in_org),
                    "freeTotal": max(0, free_total),
                }
            )
    return result


def project_detail_dto(proj: Project) -> Dict[str, Any]:
    linked_invs = sorted(proj.invoices, key=lambda i: i.id, reverse=True)
    return {
        "project": project_summary_dto(proj),
        "parts": [project_part_view_dto(pp) for pp in sorted(proj.parts, key=lambda x: x.id, reverse=True)],
        "images": [img.to_dto() for img in sorted(proj.images, key=lambda x: x.id, reverse=True)],
        "invoices": [invoice_summary_dto(inv) for inv in linked_invs],
        "invoiceParts": project_invoice_parts_dto(proj),
    }


def idea_part_view_dto(ip: IdeaPart) -> Dict[str, Any]:
    if ip.part is not None:
        ps = part_summary_dto(ip.part)
        in_stock_free = ps["quantityFree"]
        part_avg = ps["avgPrice"]
        unit_est = ip.estimated_price if ip.estimated_price > 0 else part_avg
        display = ip.part.name
    else:
        in_stock_free = None
        part_avg = None
        unit_est = ip.estimated_price
        display = ip.part_name_manual or "قطعه نامشخص"

    return {
        "id": ip.id,
        "ideaId": ip.idea_id,
        "partId": ip.part_id,
        "partNameManual": ip.part_name_manual or "",
        "quantityNeeded": ip.quantity_needed,
        "estimatedPrice": round(ip.estimated_price),
        "notes": ip.notes or "",
        "displayName": display,
        "inStockFree": in_stock_free,
        "partAvgPrice": part_avg,
        "lineEstimatedCost": round(unit_est * ip.quantity_needed),
    }


def idea_summary_dto(idea: Idea) -> Dict[str, Any]:
    parts = [idea_part_view_dto(ip) for ip in idea.parts]
    have = [p for p in parts if p["inStockFree"] is not None and p["inStockFree"] >= p["quantityNeeded"]]
    need_buy = [p for p in parts if p not in have]
    total_est = sum(p["lineEstimatedCost"] for p in parts)
    buy_cost = 0
    for p in need_buy:
        shortage = (
            max(0, p["quantityNeeded"] - p["inStockFree"])
            if p["inStockFree"] is not None
            else p["quantityNeeded"]
        )
        unit = p["estimatedPrice"] if p["estimatedPrice"] > 0 else (p["partAvgPrice"] or 0)
        buy_cost += round(shortage * unit)

    return {
        "id": idea.id,
        "title": idea.title,
        "description": idea.description or "",
        "links": idea.links or "",
        "status": idea.status,
        "convertedToProjectId": idea.converted_to_project_id,
        "createdAt": idea.created_at,
        "partCount": len(parts),
        "haveCount": len(have),
        "needBuyCount": len(need_buy),
        "totalEstimatedCost": round(total_est),
        "buyCost": round(buy_cost),
        "convertedProjectName": idea.converted_project.name if idea.converted_project else None,
    }


def idea_detail_dto(idea: Idea) -> Dict[str, Any]:
    parts = [idea_part_view_dto(ip) for ip in idea.parts]
    have = [p for p in parts if p["inStockFree"] is not None and p["inStockFree"] >= p["quantityNeeded"]]
    need_buy = [p for p in parts if p not in have]
    return {"idea": idea_summary_dto(idea), "parts": parts, "have": have, "needBuy": need_buy}


def seed_initial_data(seed_demo: bool = True) -> None:
    """Ensure default self-organization exists; optionally seed realistic demo data if DB is empty."""
    if Organization.query.count() > 0:
        return

    org_self = Organization(name="قطعات شخصی من", is_self=True)
    db.session.add(org_self)
    db.session.flush()

    if not seed_demo:
        db.session.commit()
        return

    org_lab = Organization(name="آزمایشگاه رباتیک", is_self=False)
    org_cafe = Organization(name="الکترونیک کافه", is_self=False)
    db.session.add_all([org_lab, org_cafe])

    tags_spec = [
        ("میکروکنترلر", "#1d4ed8"),
        ("سنسور", "#0f766e"),
        ("نمایشگر", "#0284c7"),
        ("برق/منبع تغذیه", "#d97706"),
        ("ماژول ارتباطی", "#7c3aed"),
        ("قطعه جانبی", "#ea580c"),
        ("مقاومت/خازن", "#475569"),
    ]
    tag_map: Dict[str, Tag] = {}
    for name, color in tags_spec:
        t = Tag(name=name, color=color)
        db.session.add(t)
        tag_map[name] = t
    db.session.flush()

    p_esp = Part(
        name="ESP32-WROOM-32 DevKit USB-C",
        description="برد توسعه دوهسته‌ای ESP32 با Wi-Fi و Bluetooth داخلی و درگاه USB-C، مناسب پروژه‌های اینترنت اشیا.",
        image_path="/src/assets/images/part_esp32_board_1797150991153.jpg",
        created_at="۱۴۰۵/۰۴/۱۲",
        tags=[tag_map["میکروکنترلر"], tag_map["ماژول ارتباطی"]],
    )
    p_oled = Part(
        name="نمایشگر OLED 0.96 اینچ I2C",
        description="نمایشگر گرافیکی ۱۲۸×۶۴ پیکسل تک‌رنگ سفید با رابط I2C و درایور SSD1306.",
        image_path="/src/assets/images/part_oled_display_1797150992081.jpg",
        created_at="۱۴۰۵/۰۴/۱۵",
        tags=[tag_map["نمایشگر"]],
    )
    p_dht = Part(
        name="سنسور دما و رطوبت DHT22 (AM2302)",
        description="سنسور دیجیتال دقیق برای اندازه‌گیری دمای محیط (۴۰- تا ۸۰+ درجه) و رطوبت نسبی با خروجی تک‌سیم.",
        image_path="/src/assets/images/part_dht22_sensor_1797151002839.jpg",
        created_at="۱۴۰۵/۰۴/۱۸",
        tags=[tag_map["سنسور"]],
    )
    p_relay = Part(
        name="ماژول رله ۴ کاناله ۵ ولت اپتوکوپلردار",
        description="رله ۴ کاناله ۱۰ آمپر با ایزولاسیون اپتوکوپلر، مناسب کنترل پمپ آب و روشنایی AC.",
        image_path="/src/assets/images/part_relay_module_1797150993910.jpg",
        created_at="۱۴۰۵/۰۴/۲۱",
        tags=[tag_map["برق/منبع تغذیه"], tag_map["قطعه جانبی"]],
    )
    p_buck = Part(
        name="مبدل باک کاهنده LM2596 با نمایشگر ولتاژ",
        description="رگولاتور سوییچینگ کاهنده ۳ آمپر ورودی ۴ تا ۴۰ ولت با پتانسیومتر دقیق.",
        image_path=None,
        created_at="۱۴۰۵/۰۴/۲۸",
        tags=[tag_map["برق/منبع تغذیه"]],
    )
    db.session.add_all([p_esp, p_oled, p_dht, p_relay, p_buck])
    db.session.flush()

    inv1 = Invoice(
        organization_id=org_cafe.id,
        invoice_date="۱۴۰۵/۰۵/۰۱",
        cost_date="۱۴۰۵/۰۵/۰۱",
        receipt_date="۱۴۰۵/۰۵/۰۳",
        received=True,
        notes="فاکتور تامین تجهیزات پروژه گلخانه",
        created_at="۱۴۰۵/۰۵/۰۱",
    )
    db.session.add(inv1)
    db.session.flush()

    db.session.add_all(
        [
            InvoiceItem(invoice_id=inv1.id, part_id=p_relay.id, quantity=5, unit_price=190000, total_price=950000),
            InvoiceItem(invoice_id=inv1.id, part_id=p_buck.id, quantity=4, unit_price=110000, total_price=440000),
        ]
    )

    db.session.add_all(
        [
            Purchase(
                part_id=p_esp.id,
                organization_id=org_self.id,
                purchase_date="۱۴۰۵/۰۴/۱۲",
                quantity=6,
                unit_price=345000,
                total_price=2070000,
                vendor="الکترونیک کافه",
                link="https://thecaferobot.com/esp32",
                notes="سری جدید با تراشه CP2102",
                created_at="۱۴۰۵/۰۴/۱۲",
            ),
            Purchase(
                part_id=p_esp.id,
                organization_id=org_lab.id,
                purchase_date="۱۴۰۵/۰۴/۲۵",
                quantity=4,
                unit_price=360000,
                total_price=1440000,
                vendor="دانشجوکیت",
                notes="سفارش تیم رباتیک",
                created_at="۱۴۰۵/۰۴/۲۵",
            ),
            Purchase(
                part_id=p_oled.id,
                organization_id=org_self.id,
                purchase_date="۱۴۰۵/۰۴/۱۵",
                quantity=5,
                unit_price=185000,
                total_price=925000,
                vendor="الکترونیک کافه",
                created_at="۱۴۰۵/۰۴/۱۵",
            ),
            Purchase(
                part_id=p_dht.id,
                organization_id=org_lab.id,
                purchase_date="۱۴۰۵/۰۴/۱۸",
                quantity=8,
                unit_price=210000,
                total_price=1680000,
                vendor="آفتاب رایانه",
                created_at="۱۴۰۵/۰۴/۱۸",
            ),
            Purchase(
                part_id=p_buck.id,
                organization_id=org_self.id,
                purchase_date="۱۴۰۵/۰۴/۲۸",
                quantity=3,
                unit_price=115000,
                total_price=345000,
                vendor="الکترونیک کافه",
                created_at="۱۴۰۵/۰۴/۲۸",
            ),
            Purchase(
                part_id=p_relay.id,
                organization_id=org_cafe.id,
                invoice_id=inv1.id,
                purchase_date="۱۴۰۵/۰۵/۰۱",
                quantity=5,
                unit_price=190000,
                total_price=950000,
                vendor="الکترونیک کافه",
                notes="خرید از طریق فاکتور #1",
                created_at="۱۴۰۵/۰۵/۰۱",
            ),
            Purchase(
                part_id=p_buck.id,
                organization_id=org_cafe.id,
                invoice_id=inv1.id,
                purchase_date="۱۴۰۵/۰۵/۰۱",
                quantity=4,
                unit_price=110000,
                total_price=440000,
                vendor="الکترونیک کافه",
                notes="خرید از طریق فاکتور #1",
                created_at="۱۴۰۵/۰۵/۰۱",
            ),
        ]
    )

    proj1 = Project(
        name="سیستم آبیاری هوشمند گلخانه",
        description="کنترل خودکار پمپ آبیاری و فن تهویه بر اساس سنسور رطوبت و نمایشگر محلی OLED.",
        status="active",
        started_at="۱۴۰۵/۰۴/۲۰",
        created_at="۱۴۰۵/۰۴/۲۰",
    )
    proj2 = Project(
        name="مانیتورینگ دمای رک سرور",
        description="ثبت لحظه‌ای دمای رک سرور با ارسال هشدار روی شبکه داخلی.",
        status="completed",
        started_at="۱۴۰۵/۰۳/۱۰",
        completed_at="۱۴۰۵/۰۴/۰۵",
        created_at="۱۴۰۵/۰۳/۱۰",
    )
    db.session.add_all([proj1, proj2])
    db.session.flush()

    db.session.add_all(
        [
            ProjectPart(
                project_id=proj1.id,
                part_id=p_esp.id,
                organization_id=org_self.id,
                quantity_used=2,
                quantity_returned=0,
                date_assigned="۱۴۰۵/۰۴/۲۰",
                notes="کنترلر اصلی و نود رزرو",
            ),
            ProjectPart(
                project_id=proj1.id,
                part_id=p_dht.id,
                organization_id=org_lab.id,
                quantity_used=3,
                quantity_returned=0,
                date_assigned="۱۴۰۵/۰۴/۲۰",
            ),
            ProjectPart(
                project_id=proj1.id,
                part_id=p_relay.id,
                organization_id=org_cafe.id,
                quantity_used=2,
                quantity_returned=0,
                date_assigned="۱۴۰۵/۰۵/۰۲",
            ),
            ProjectPart(
                project_id=proj1.id,
                part_id=p_oled.id,
                organization_id=org_self.id,
                quantity_used=1,
                quantity_returned=0,
                date_assigned="۱۴۰۵/۰۴/۲۱",
            ),
            ProjectPart(
                project_id=proj2.id,
                part_id=p_esp.id,
                organization_id=org_lab.id,
                quantity_used=2,
                quantity_returned=1,
                date_assigned="۱۴۰۵/۰۳/۱۰",
                notes="یک برد پس از اتمام کار برگشت داده شد",
            ),
        ]
    )

    idea1 = Idea(
        title="ساعت رومیزی هواشناسی با ESP32",
        description="## ایده طراحی\nساخت ساعت رومیزی با نمایش دما، رطوبت و وضعیت آب‌وهوا.\n- نمایش روی OLED\n- تغذیه با USB-C",
        links="https://randomnerdtutorials.com",
        status="pending",
        created_at="۱۴۰۵/۰۵/۰۲",
    )
    db.session.add(idea1)
    db.session.flush()

    db.session.add_all(
        [
            IdeaPart(idea_id=idea1.id, part_id=p_esp.id, quantity_needed=1, estimated_price=350000),
            IdeaPart(idea_id=idea1.id, part_id=p_oled.id, quantity_needed=1, estimated_price=185000),
            IdeaPart(
                idea_id=idea1.id,
                part_id=None,
                part_name_manual="باتری لیتیوم ۱۸۶۵۰ + شارژر TP4056",
                quantity_needed=2,
                estimated_price=140000,
                notes="نیاز به خرید",
            ),
        ]
    )

    db.session.commit()
