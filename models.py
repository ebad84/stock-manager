# -*- coding: utf-8 -*-
"""مدل‌های دیتابیس برای اپلیکیشن مدیریت قطعات الکترونیکی.

تغییر کلیدی: هر قطعه (Part) اکنون یک «تاریخچهٔ خرید» دارد (مدل Purchase).
تعداد کل، قیمت و اطلاعات فروشنده دیگر ستون‌های Part نیستند، بلکه از روی
خریدهای ثبت‌شده محاسبه می‌شوند.

فاز ۲: سازمان‌ها (Organization)، فاکتورها (Invoice/InvoiceItem)،
       پشتیبان‌گیری (BackupLog).
"""
from datetime import datetime

from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func

db = SQLAlchemy()

# جدول رابطهٔ چند-به-چند بین Part و Tag
part_tag = db.Table(
    'part_tag',
    db.Column('part_id', db.Integer, db.ForeignKey('part.id'), primary_key=True),
    db.Column('tag_id', db.Integer, db.ForeignKey('tag.id'), primary_key=True),
)


class Part(db.Model):
    """یک قطعهٔ الکترونیکی در انبار (مثلاً LED 5V RED)."""
    __tablename__ = 'part'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
    image_path = db.Column(db.String(500), nullable=True)  # None → SVG پیش‌فرض
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    tags = db.relationship(
        'Tag', secondary=part_tag,
        backref=db.backref('parts', lazy='dynamic'),
    )
    purchases = db.relationship(
        'Purchase', backref='part', lazy='dynamic',
        cascade='all, delete-orphan',
    )

    def __repr__(self):
        return f'<Part {self.name}>'

    # --- propertyهای محاسبه‌شده از روی تاریخچهٔ خرید ---
    @property
    def quantity_total(self):
        """مجموع تعداد همهٔ خریدهای ثبت‌شده."""
        return db.session.query(func.sum(Purchase.quantity)) \
            .filter(Purchase.part_id == self.id).scalar() or 0

    @property
    def total_cost(self):
        """مجموع قیمت کل همهٔ خریدها (ارزش موجودی این قطعه)."""
        return db.session.query(func.sum(Purchase.total_price)) \
            .filter(Purchase.part_id == self.id).scalar() or 0.0

    @property
    def avg_price(self):
        """قیمت میانگین هر عدد = ارزش کل / تعداد کل."""
        q = self.quantity_total
        return (self.total_cost / q) if q else 0.0

    @property
    def last_purchase(self):
        """آخرین خرید ثبت‌شده (برای نمایش فروشنده/لینک اخیر)."""
        return self.purchases.order_by(Purchase.id.desc()).first()

    @property
    def quantity_in_use(self):
        """مجموع تعداد استفاده‌شده و هنوز آزادنشده در همهٔ پروژه‌ها."""
        return db.session.query(
            func.sum(ProjectPart.quantity_used - ProjectPart.quantity_returned)
        ).filter(ProjectPart.part_id == self.id).scalar() or 0

    @property
    def quantity_free(self):
        """تعداد آزاد = کل - در استفاده."""
        return self.quantity_total - self.quantity_in_use

    def free_for_org(self, org_id):
        """موجودی آزاد این قطعه در یک سازمان خاص."""
        purchased = db.session.query(func.sum(Purchase.quantity)) \
            .filter(Purchase.part_id == self.id,
                    Purchase.organization_id == org_id).scalar() or 0
        used = db.session.query(
            func.sum(ProjectPart.quantity_used - ProjectPart.quantity_returned)
        ).filter(ProjectPart.part_id == self.id,
                 ProjectPart.organization_id == org_id).scalar() or 0
        return purchased - used


class Purchase(db.Model):
    """یک رکورد خرید برای یک قطعه (تاریخچهٔ خرید).

    یک قطعه می‌تواند چندین خرید از فروشگاه‌های مختلف، در تاریخ‌ها و
    قیمت‌های مختلف داشته باشد.
    """
    __tablename__ = 'purchase'

    id = db.Column(db.Integer, primary_key=True)
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=False)
    organization_id = db.Column(db.Integer, db.ForeignKey('organization.id'),
                                nullable=True)
    invoice_id = db.Column(db.Integer, db.ForeignKey('invoice.id'), nullable=True)
    purchase_date = db.Column(db.String(20), default='')   # از date picker (ISO)
    quantity = db.Column(db.Integer, nullable=False, default=0)
    unit_price = db.Column(db.Float, default=0.0)          # قیمت تک
    total_price = db.Column(db.Float, default=0.0)         # قیمت کل (قابل ویرایش/تخفیف)
    vendor = db.Column(db.String(200), default='')         # فروشنده/منبع خرید
    link = db.Column(db.String(500), default='')           # لینک/آدرس خرید
    notes = db.Column(db.Text, default='')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    organization = db.relationship('Organization', backref='purchases')
    invoice = db.relationship('Invoice', backref='purchases')

    def __repr__(self):
        return f'<Purchase part={self.part_id} qty={self.quantity}>'


class Tag(db.Model):
    """تگ/دسته‌بندی برای قطعات."""
    __tablename__ = 'tag'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False, unique=True)
    color = db.Column(db.String(20), default='#8b5e3c')

    def __repr__(self):
        return f'<Tag {self.name}>'


class Organization(db.Model):
    """سازمان برای تفکیک موجودی (شخصی / شرکتی / تأمین‌کننده)."""
    __tablename__ = 'organization'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), unique=True, nullable=False)
    is_self = db.Column(db.Boolean, default=False)
    is_supplier = db.Column(db.Boolean, default=False)

    invoices = db.relationship('Invoice', backref='organization', lazy='dynamic')

    def __repr__(self):
        return f'<Organization {self.name}>'


class Invoice(db.Model):
    """فاکتور خرید از یک سازمان/تأمین‌کننده."""
    __tablename__ = 'invoice'

    id = db.Column(db.Integer, primary_key=True)
    organization_id = db.Column(db.Integer, db.ForeignKey('organization.id'),
                                nullable=False)
    invoice_date = db.Column(db.String(20), default='')
    cost_date = db.Column(db.String(20), default='')
    receipt_date = db.Column(db.String(20), default='')
    received = db.Column(db.Boolean, default=False)
    notes = db.Column(db.Text, default='')
    invoice_image_path = db.Column(db.String(500), nullable=True)
    receipt_image_path = db.Column(db.String(500), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    items = db.relationship('InvoiceItem', backref='invoice', lazy='dynamic',
                            cascade='all, delete-orphan')

    @property
    def total_amount(self):
        return db.session.query(func.sum(InvoiceItem.total_price)) \
            .filter(InvoiceItem.invoice_id == self.id).scalar() or 0.0

    def __repr__(self):
        return f'<Invoice {self.id}>'


class InvoiceItem(db.Model):
    """یک آیتم در فاکتور."""
    __tablename__ = 'invoice_item'

    id = db.Column(db.Integer, primary_key=True)
    invoice_id = db.Column(db.Integer, db.ForeignKey('invoice.id'), nullable=False)
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=True)
    quantity = db.Column(db.Integer, default=1)
    unit_price = db.Column(db.Float, default=0.0)
    total_price = db.Column(db.Float, default=0.0)
    notes = db.Column(db.Text, default='')

    part = db.relationship('Part', backref='invoice_items')

    def __repr__(self):
        return f'<InvoiceItem {self.id}>'


class Project(db.Model):
    """یک پروژه که از قطعات انبار استفاده می‌کند."""
    __tablename__ = 'project'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
    status = db.Column(db.String(20), default='active')  # active / completed / paused
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    started_at = db.Column(db.String(20), default='')
    completed_at = db.Column(db.String(20), default='')

    parts = db.relationship(
        'ProjectPart', backref='project', lazy='dynamic',
        cascade='all, delete-orphan',
    )
    images = db.relationship(
        'ProjectImage', backref='project', lazy='dynamic',
        cascade='all, delete-orphan',
    )

    def __repr__(self):
        return f'<Project {self.name}>'


class ProjectPart(db.Model):
    """یک قطعهٔ اختصاص‌یافته به یک پروژه.

    quantity_used: تعداد اختصاص‌یافته.
    quantity_returned: تعداد برگشت‌داده‌شده به انبار (آزادشده) — بدون حذف رکورد،
    تا تاریخچهٔ استفاده حفظ شود.
    """
    __tablename__ = 'project_part'

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('project.id'), nullable=False)
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=False)
    organization_id = db.Column(db.Integer, db.ForeignKey('organization.id'),
                                nullable=True)
    quantity_used = db.Column(db.Integer, nullable=False, default=1)
    quantity_returned = db.Column(db.Integer, nullable=False, default=0)
    date_assigned = db.Column(db.String(20), default='')
    notes = db.Column(db.Text, default='')

    part = db.relationship('Part', backref=db.backref('project_parts', lazy='dynamic'))
    organization = db.relationship('Organization', backref='project_parts')

    @property
    def quantity_active(self):
        """تعداد هنوز در استفاده = استفاده‌شده - برگشت‌داده‌شده."""
        return self.quantity_used - self.quantity_returned

    def __repr__(self):
        return f'<ProjectPart project={self.project_id} part={self.part_id}>'


class ProjectImage(db.Model):
    """تصویر داکیومنت برای یک پروژه."""
    __tablename__ = 'project_image'

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('project.id'), nullable=False)
    image_path = db.Column(db.String(500), nullable=False)
    caption = db.Column(db.String(300), default='')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def __repr__(self):
        return f'<ProjectImage project={self.project_id}>'


class Idea(db.Model):
    """یک ایده که می‌تواند بعداً به پروژه تبدیل شود."""
    __tablename__ = 'idea'

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
    links = db.Column(db.Text, default='')
    status = db.Column(db.String(20), default='pending')  # pending/active/done/cancelled
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    converted_to_project_id = db.Column(
        db.Integer, db.ForeignKey('project.id'), nullable=True,
    )

    parts = db.relationship(
        'IdeaPart', backref='idea', lazy='dynamic',
        cascade='all, delete-orphan',
    )
    converted_project = db.relationship('Project', backref='from_ideas')

    def __repr__(self):
        return f'<Idea {self.title}>'


class IdeaPart(db.Model):
    """یک قطعهٔ موردنیاز برای یک ایده (موجود در انبار یا دستی)."""
    __tablename__ = 'idea_part'

    id = db.Column(db.Integer, primary_key=True)
    idea_id = db.Column(db.Integer, db.ForeignKey('idea.id'), nullable=False)
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=True)
    part_name_manual = db.Column(db.String(200), default='')
    quantity_needed = db.Column(db.Integer, nullable=False, default=1)
    estimated_price = db.Column(db.Float, default=0.0)
    notes = db.Column(db.Text, default='')

    part = db.relationship('Part', backref=db.backref('idea_parts', lazy='dynamic'))

    @property
    def display_name(self):
        if self.part:
            return self.part.name
        return self.part_name_manual or '—'

    def __repr__(self):
        return f'<IdeaPart idea={self.idea_id}>'


class BackupLog(db.Model):
    """لاگ عملیات پشتیبان‌گیری/بازیابی."""
    __tablename__ = 'backup_log'

    id = db.Column(db.Integer, primary_key=True)
    action = db.Column(db.String(20), nullable=False)  # export / import
    filename = db.Column(db.String(300), default='')
    detail = db.Column(db.Text, default='')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    def __repr__(self):
        return f'<BackupLog {self.action} {self.filename}>'
