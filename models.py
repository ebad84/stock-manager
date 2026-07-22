# -*- coding: utf-8 -*-
"""مدل‌های دیتابیس برای اپلیکیشن مدیریت قطعات الکترونیکی."""
from datetime import datetime

from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func

db = SQLAlchemy()

# جدول رابطهٔ چند-به-چند بین Part و Tag (شامل part_id و tag_id)
part_tag = db.Table(
    'part_tag',
    db.Column('part_id', db.Integer, db.ForeignKey('part.id'), primary_key=True),
    db.Column('tag_id', db.Integer, db.ForeignKey('tag.id'), primary_key=True),
)


class Part(db.Model):
    """یک قطعهٔ الکترونیکی در انبار."""
    __tablename__ = 'part'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
    purchase_date = db.Column(db.String(50), default='')   # آزاد - کاربر هر فرمتی بنویسد
    price = db.Column(db.Float, default=0.0)
    quantity_total = db.Column(db.Integer, nullable=False, default=0)
    link = db.Column(db.String(500), default='')
    vendor = db.Column(db.String(200), default='')
    image_path = db.Column(db.String(500), nullable=True)  # None → SVG پیش‌فرض
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    tags = db.relationship(
        'Tag', secondary=part_tag,
        backref=db.backref('parts', lazy='dynamic'),
    )

    def __repr__(self):
        return f'<Part {self.name}>'

    @property
    def quantity_in_use(self):
        """مجموع تعداد استفاده‌شده از این قطعه در همهٔ پروژه‌ها."""
        used = db.session.query(func.sum(ProjectPart.quantity_used)) \
            .filter(ProjectPart.part_id == self.id).scalar() or 0
        return used

    @property
    def quantity_free(self):
        """تعداد آزاد = کل - در استفاده."""
        return self.quantity_total - self.quantity_in_use


class Tag(db.Model):
    """تگ/دسته‌بندی برای قطعات."""
    __tablename__ = 'tag'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False, unique=True)
    color = db.Column(db.String(20), default='#8b5e3c')

    def __repr__(self):
        return f'<Tag {self.name}>'


class Project(db.Model):
    """یک پروژه که از قطعات انبار استفاده می‌کند."""
    __tablename__ = 'project'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
    status = db.Column(db.String(20), default='active')  # active / completed / paused
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    started_at = db.Column(db.String(50), default='')
    completed_at = db.Column(db.String(50), default='')

    parts = db.relationship(
        'ProjectPart', backref='project', lazy='dynamic',
        cascade='all, delete-orphan',
    )

    def __repr__(self):
        return f'<Project {self.name}>'


class ProjectPart(db.Model):
    """یک قطعهٔ اختصاص‌یافته به یک پروژه با تعداد مشخص."""
    __tablename__ = 'project_part'

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(db.Integer, db.ForeignKey('project.id'), nullable=False)
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=False)
    quantity_used = db.Column(db.Integer, nullable=False, default=1)
    date_assigned = db.Column(db.String(50), default='')
    notes = db.Column(db.Text, default='')

    part = db.relationship('Part', backref=db.backref('project_parts', lazy='dynamic'))

    def __repr__(self):
        return f'<ProjectPart project={self.project_id} part={self.part_id}>'


class Idea(db.Model):
    """یک ایده که می‌تواند بعداً به پروژه تبدیل شود."""
    __tablename__ = 'idea'

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, default='')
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
    part_id = db.Column(db.Integer, db.ForeignKey('part.id'), nullable=True)  # None اگر موجود نیست
    part_name_manual = db.Column(db.String(200), default='')  # نام دستی اگر در انبار نیست
    quantity_needed = db.Column(db.Integer, nullable=False, default=1)
    estimated_price = db.Column(db.Float, default=0.0)
    notes = db.Column(db.Text, default='')

    part = db.relationship('Part', backref=db.backref('idea_parts', lazy='dynamic'))

    @property
    def display_name(self):
        """نام قطعهٔ موجود یا نام دستی."""
        if self.part:
            return self.part.name
        return self.part_name_manual or '—'

    def __repr__(self):
        return f'<IdeaPart idea={self.idea_id}>'
