# -*- coding: utf-8 -*-
"""اپلیکیشن Flask مدیریت قطعات الکترونیکی.

اجرا:  python app.py  →  http://localhost:5000

تغییرات این نسخه:
- هر قطعه تاریخچهٔ خرید دارد (Purchase): تعداد، قیمت تک، قیمت کل، فروشنده، لینک، تاریخ، توضیحات.
- قیمت کل به‌صورت خودکار (تعداد × قیمت تک) محاسبه ولی قابل ویرایش است (تخفیف و…).
- تاریخ‌ها با date picker انتخاب می‌شوند.
- پروژه: برگشت قطعه به انبار بدون حذف تاریخچه، اتمام پروژه با برگشت گروهی،
  و تصاویر داکیومنت.
"""
import io
import json
import os
import uuid
import zipfile
from datetime import datetime
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from flask import (Flask, abort, flash, redirect, render_template, request, send_file, session, url_for)
from PIL import Image
from sqlalchemy import func

from models import (BackupLog, Idea, IdeaPart, Invoice, InvoiceItem,
                    Organization, Part, Project, ProjectImage, ProjectPart,
                    Purchase, Tag, db, part_tag)

# ---------------------------------------------------------------------------
# پیکربندی
# ---------------------------------------------------------------------------
BASEDIR = os.path.abspath(os.path.dirname(__file__))
UPLOAD_FOLDER = os.path.join(BASEDIR, 'static', 'uploads')
ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp', 'gif'}
IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')

app = Flask(__name__)
app.config['SECRET_KEY'] = 'parts-manager-sepia-secret'
app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get(
    'DATABASE_URL', 'sqlite:///' + os.path.join(BASEDIR, 'parts.db')
)
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16MB

db.init_app(app)
os.makedirs(UPLOAD_FOLDER, exist_ok=True)


# --- تبدیل تاریخ میلادی به جلالی (پورت الگوریتم jalaali-js) ---
def _div(a, b):
    return int(a / b)


def _mod(a, b):
    return a - int(a / b) * b


_JAL_BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
               1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178]


def _jal_cal(jy):
    gy = jy + 621
    leap_j = -14
    jp = _JAL_BREAKS[0]
    jump = 0
    for i in range(1, len(_JAL_BREAKS)):
        jm = _JAL_BREAKS[i]
        jump = jm - jp
        if jy < jm:
            break
        leap_j = leap_j + _div(jump, 33) * 8 + _div(_mod(jump, 33), 4)
        jp = jm
    n = jy - jp
    leap_j = leap_j + _div(n, 33) * 8 + _div(_mod(n, 33) + 3, 4)
    if _mod(jump, 33) == 4 and jump - n == 4:
        leap_j += 1
    leap_g = _div(gy, 4) - _div((_div(gy, 100) + 1) * 3, 4) - 150
    march = 20 + leap_j - leap_g
    if jump - n < 6:
        n = n - jump + _div(jump + 4, 33) * 33
    leap = _mod(_mod(n + 1, 33) - 1, 4)
    if leap == -1:
        leap = 4
    return leap, gy, march


def _g2d(gy, gm, gd):
    d = (_div((gy + _div(gm - 8, 6) + 100100) * 1461, 4)
         + _div(153 * _mod(gm + 9, 12) + 2, 5) + gd - 34840408)
    d = d - _div(_div(gy + 100100 + _div(gm - 8, 6), 100) * 3, 4) + 752
    return d


def _d2g(jdn):
    j = 4 * jdn + 139361631
    j = j + _div(_div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
    i = _div(_mod(j, 1461), 4) * 5 + 308
    gd = _div(_mod(i, 153), 5) + 1
    gm = _mod(_div(i, 153), 12) + 1
    gy = _div(j, 1461) - 100100 + _div(8 - gm, 6)
    return gy, gm, gd


def _d2j(jdn):
    gy = _d2g(jdn)[0]
    jy = gy - 621
    leap, _, march = _jal_cal(jy)
    jdn1f = _g2d(gy, 3, march)
    k = jdn - jdn1f
    if k >= 0:
        if k <= 185:
            return jy, 1 + _div(k, 31), _mod(k, 31) + 1
        k -= 186
    else:
        jy -= 1
        k += 179
        if leap == 1:
            k += 1
    return jy, 7 + _div(k, 30), _mod(k, 30) + 1


def gregorian_to_jalali(gy, gm, gd):
    return _d2j(_g2d(gy, gm, gd))


_FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'


def _to_fa_digits(s):
    return ''.join(_FA_DIGITS[int(c)] if c.isdigit() else c for c in str(s))


def jalali_today_str():
    """تاریخ امروزِ جلالی به‌صورت رشته (با ارقام فارسی)، مثل ۱۴۰۵/۰۴/۳۱."""
    now = datetime.utcnow()
    jy, jm, jd = gregorian_to_jalali(now.year, now.month, now.day)
    return _to_fa_digits(f'{jy}/{jm:02d}/{jd:02d}')


# ---------------------------------------------------------------------------
# فیلترهای template
# ---------------------------------------------------------------------------
@app.template_filter('full_image')
def full_image_filter(image_path):
    return image_path or url_for('static', filename='img/no-image.svg')


@app.template_filter('thumbnail')
def thumbnail_filter(image_path):
    if not image_path:
        return url_for('static', filename='img/no-image.svg')
    if image_path.endswith('.jpg'):
        return image_path[:-4] + '_thumb.jpg'
    return image_path


@app.template_filter('money')
def money_filter(value):
    try:
        return f'{float(value):,.0f}'
    except (TypeError, ValueError):
        return '۰'


# ---------------------------------------------------------------------------
# کمکی‌های تصویر
# ---------------------------------------------------------------------------
def allowed_file(filename):
    return '.' in filename and \
        filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def save_image_from_pil(img):
    uid = uuid.uuid4().hex[:12]
    fname = f'{uid}.jpg'
    main_path = os.path.join(UPLOAD_FOLDER, fname)
    thumb_path = os.path.join(UPLOAD_FOLDER, f'{uid}_thumb.jpg')

    if img.mode != 'RGB':
        img = img.convert('RGB')

    img.thumbnail((800, 800))
    img.save(main_path, 'JPEG', quality=85)

    thumb = img.copy()
    thumb.thumbnail((150, 150))
    thumb.save(thumb_path, 'JPEG', quality=80)

    return '/static/uploads/' + fname


def save_upload(file_storage):
    if not file_storage or not file_storage.filename or \
            not allowed_file(file_storage.filename):
        return None
    try:
        img = Image.open(file_storage.stream)
        return save_image_from_pil(img)
    except Exception:
        return None


def extract_image_from_url(url):
    if not url:
        return None
    headers = {
        'User-Agent': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                       'AppleWebKit/537.36 (KHTML, like Gecko) '
                       'Chrome/120.0 Safari/537.36')
    }
    try:
        clean = url.lower().split('?')[0].split('#')[0]
        if clean.endswith(IMAGE_EXTS):
            r = requests.get(url, headers=headers, timeout=15)
            r.raise_for_status()
            return save_image_from_pil(Image.open(io.BytesIO(r.content)))

        r = requests.get(url, headers=headers, timeout=15)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, 'html.parser')

        img_url = None
        og = soup.find('meta', property='og:image')
        if og and og.get('content'):
            img_url = og['content']
        if not img_url:
            tw = soup.find('meta', attrs={'name': 'twitter:image'}) or \
                soup.find('meta', property='twitter:image')
            if tw and tw.get('content'):
                img_url = tw['content']
        if not img_url:
            first = soup.find('img', src=True)
            if first:
                img_url = first['src']
        if not img_url:
            return None

        img_url = urljoin(url, img_url)
        ri = requests.get(img_url, headers=headers, timeout=15)
        ri.raise_for_status()
        return save_image_from_pil(Image.open(io.BytesIO(ri.content)))
    except Exception:
        return None


def get_self_org():
    """سازمان پیش‌فرض «خودم» را برمی‌گرداند (در صورت نبودن می‌سازد)."""
    org = Organization.query.filter_by(is_self=True).first()
    if not org:
        org = Organization(name='قطعات شخصی من', is_self=True)
        db.session.add(org)
        db.session.commit()
    return org


def purchase_from_form(part_id, form):
    """ساخت یک Purchase از فرم؛ اگر تعداد > 0 نباشد None برمی‌گرداند.

    قیمت کل: اگر فیلد خالی باشد، خودکار تعداد × قیمت تک محاسبه می‌شود؛
    وگرنه مقدار واردشده (مثلاً با تخفیف) نگه داشته می‌شود.
    """
    qty = form.get('quantity', type=int) or 0
    if qty <= 0:
        return None
    unit = form.get('unit_price', type=float) or 0.0
    total_str = (form.get('total_price') or '').strip()
    try:
        total = float(total_str) if total_str else qty * unit
    except ValueError:
        total = qty * unit
    return Purchase(
        part_id=part_id,
        organization_id=get_self_org().id,
        purchase_date=form.get('purchase_date', ''),
        quantity=qty,
        unit_price=unit,
        total_price=total,
        vendor=form.get('vendor', ''),
        link=form.get('link', ''),
        notes=form.get('notes', ''),
    )


# ---------------------------------------------------------------------------
# Seed
# ---------------------------------------------------------------------------
def seed_db():
    # سازمان پیش‌فرض «خودم»
    if not Organization.query.filter_by(is_self=True).first():
        db.session.add(Organization(name='قطعات شخصی من', is_self=True))
        db.session.commit()
    if Tag.query.count() == 0:
        defaults = [
            ('میکروکنترلر', '#5b6af5'),
            ('سنسور', '#2e7d32'),
            ('ماژول ارتباطی', '#7b1fa2'),
            ('قطعه جانبی', '#e65100'),
            ('مقاومت/خازن', '#546e7a'),
            ('نمایشگر', '#00838f'),
            ('برق/منبع تغذیه', '#f57f17'),
        ]
        for name, color in defaults:
            db.session.add(Tag(name=name, color=color))
        db.session.commit()


# ---------------------------------------------------------------------------
# داشبورد
# ---------------------------------------------------------------------------
@app.route('/')
def dashboard():
    stats = {
        'part_types': Part.query.count(),
        'total_items': db.session.query(func.sum(Purchase.quantity)).scalar() or 0,
        'active_projects': Project.query.filter_by(status='active').count(),
        'ideas': Idea.query.count(),
        'inventory_value': db.session.query(
            func.sum(Purchase.total_price)).scalar() or 0.0,
    }
    latest_parts = Part.query.order_by(Part.created_at.desc()).limit(5).all()
    active_projects = Project.query.filter_by(status='active') \
        .order_by(Project.created_at.desc()).all()
    return render_template('dashboard.html', stats=stats,
                           latest_parts=latest_parts,
                           active_projects=active_projects)


# ---------------------------------------------------------------------------
# قطعات
# ---------------------------------------------------------------------------
@app.route('/parts')
def parts_list():
    q = request.args.get('q', '').strip()
    tag_id = request.args.get('tag_id', type=int)
    org_id = request.args.get('org_id', type=int)
    query = Part.query
    if q:
        like = f'%{q}%'
        query = query.filter(
            db.or_(Part.name.ilike(like), Part.description.ilike(like)))
    if tag_id:
        query = query.filter(Part.tags.any(Tag.id == tag_id))
    if org_id:
        purch_ids = db.session.query(Purchase.part_id).filter(
            Purchase.organization_id == org_id)
        inv_ids = db.session.query(InvoiceItem.part_id).join(Invoice).filter(
            Invoice.organization_id == org_id)
        query = query.filter(db.or_(Part.id.in_(purch_ids), Part.id.in_(inv_ids)))
    parts = query.order_by(Part.created_at.desc()).all()
    tags = Tag.query.order_by(Tag.name).all()
    orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.name).all()
    selected_org = db.session.get(Organization, org_id) if org_id else None
    return render_template('parts/list.html', parts=parts, tags=tags,
                           q=q, tag_id=tag_id, orgs=orgs, org_id=org_id,
                           selected_org=selected_org)


@app.route('/parts/new', methods=['GET', 'POST'])
def part_new():
    if request.method == 'POST':
        name = request.form.get('name', '').strip()
        if not name:
            flash('نام قطعه الزامی است.', 'error')
            return redirect(url_for('part_new'))
        part = Part(name=name, description=request.form.get('description', ''))
        path = save_upload(request.files.get('image'))
        if path:
            part.image_path = path
        db.session.add(part)
        db.session.commit()
        for tid in request.form.getlist('tags'):
            tag = db.session.get(Tag, int(tid))
            if tag:
                part.tags.append(tag)
        # اولین خرید (اختیاری)
        first = purchase_from_form(part.id, request.form)
        if first:
            db.session.add(first)
        db.session.commit()
        flash('قطعه اضافه شد.', 'success')
        return redirect(url_for('part_detail', id=part.id))
    tags = Tag.query.order_by(Tag.name).all()
    return render_template('parts/form.html', part=None, tags=tags)


@app.route('/parts/<int:id>')
def part_detail(id):
    part = Part.query.get_or_404(id)
    purchases = part.purchases.order_by(Purchase.id.desc()).all()
    usages = ProjectPart.query.filter_by(part_id=id).all()
    org_stock = part.orgs_with_stock()
    return render_template('parts/detail.html', part=part,
                           purchases=purchases, usages=usages, org_stock=org_stock)


@app.route('/parts/<int:id>/edit', methods=['GET', 'POST'])
def part_edit(id):
    part = Part.query.get_or_404(id)
    if request.method == 'POST':
        name = request.form.get('name', '').strip()
        if not name:
            flash('نام قطعه الزامی است.', 'error')
            return redirect(url_for('part_edit', id=id))
        part.name = name
        part.description = request.form.get('description', '')
        path = save_upload(request.files.get('image'))
        if path:
            part.image_path = path
        part.tags = []
        for tid in request.form.getlist('tags'):
            tag = db.session.get(Tag, int(tid))
            if tag:
                part.tags.append(tag)
        db.session.commit()
        flash('قطعه به‌روزرسانی شد.', 'success')
        return redirect(url_for('part_detail', id=id))
    tags = Tag.query.order_by(Tag.name).all()
    return render_template('parts/form.html', part=part, tags=tags)


@app.route('/parts/<int:id>/delete', methods=['POST'])
def part_delete(id):
    part = Part.query.get_or_404(id)
    if part.quantity_in_use > 0:
        flash('این قطعه در پروژه‌ها استفاده شده و قابل حذف نیست.', 'error')
        return redirect(url_for('part_detail', id=id))
    Purchase.query.filter_by(part_id=id).delete()
    IdeaPart.query.filter_by(part_id=id).delete()
    db.session.delete(part)
    db.session.commit()
    flash('قطعه حذف شد.', 'success')
    return redirect(url_for('parts_list'))


@app.route('/parts/<int:id>/extract-image', methods=['POST'])
def part_extract_image(id):
    part = Part.query.get_or_404(id)
    url = request.form.get('url', '').strip()
    if not url:
        last = part.last_purchase
        url = last.link if last else ''
    path = extract_image_from_url(url)
    if path:
        part.image_path = path
        db.session.commit()
        flash('تصویر با موفقیت استخراج و ذخیره شد.', 'success')
    else:
        flash('تصویر یافت نشد.', 'error')
    return redirect(url_for('part_detail', id=id))


# --- تاریخچهٔ خرید ---
@app.route('/parts/<int:id>/add-purchase', methods=['POST'])
def part_add_purchase(id):
    part = Part.query.get_or_404(id)
    purchase = purchase_from_form(part.id, request.form)
    if not purchase:
        flash('تعداد خرید باید بزرگ‌تر از صفر باشد.', 'error')
    else:
        db.session.add(purchase)
        db.session.commit()
        flash('خرید ثبت شد.', 'success')
    return redirect(url_for('part_detail', id=id))


@app.route('/parts/<int:id>/delete-purchase/<int:pid>', methods=['POST'])
def part_delete_purchase(id, pid):
    purchase = Purchase.query.get_or_404(pid)
    if purchase.part_id == id:
        db.session.delete(purchase)
        db.session.commit()
        flash('خرید حذف شد.', 'success')
    return redirect(url_for('part_detail', id=id))


# ---------------------------------------------------------------------------
# تگ‌ها
# ---------------------------------------------------------------------------
@app.route('/tags', methods=['GET', 'POST'])
def tags_list():
    if request.method == 'POST':
        name = request.form.get('name', '').strip()
        color = request.form.get('color', '#8b5e3c')
        if not name:
            flash('نام تگ الزامی است.', 'error')
        elif Tag.query.filter_by(name=name).first():
            flash('تگی با این نام وجود دارد.', 'error')
        else:
            db.session.add(Tag(name=name, color=color))
            db.session.commit()
            flash('تگ اضافه شد.', 'success')
        return redirect(url_for('tags_list'))
    tags = Tag.query.order_by(Tag.name).all()
    tag_data = [(t, t.parts.count()) for t in tags]
    return render_template('tags/list.html', tag_data=tag_data)


@app.route('/tags/<int:id>/edit', methods=['POST'])
def tag_edit(id):
    tag = Tag.query.get_or_404(id)
    name = request.form.get('name', '').strip()
    color = request.form.get('color', tag.color)
    if not name:
        flash('نام تگ الزامی است.', 'error')
    elif Tag.query.filter(Tag.name == name, Tag.id != id).first():
        flash('تگی با این نام وجود دارد.', 'error')
    else:
        tag.name = name
        tag.color = color
        db.session.commit()
        flash('تگ به‌روزرسانی شد.', 'success')
    return redirect(url_for('tags_list'))


@app.route('/tags/<int:id>/delete', methods=['POST'])
def tag_delete(id):
    tag = Tag.query.get_or_404(id)
    if tag.parts.count() > 0:
        flash('این تگ به قطعاتی اختصاص دارد و قابل حذف نیست.', 'error')
    else:
        db.session.delete(tag)
        db.session.commit()
        flash('تگ حذف شد.', 'success')
    return redirect(url_for('tags_list'))


# ---------------------------------------------------------------------------
# پروژه‌ها
# ---------------------------------------------------------------------------
@app.route('/projects')
def projects_list():
    projects = Project.query.order_by(Project.created_at.desc()).all()
    return render_template('projects/list.html', projects=projects)


@app.route('/projects/new', methods=['GET', 'POST'])
def project_new():
    if request.method == 'POST':
        name = request.form.get('name', '').strip()
        if not name:
            flash('نام پروژه الزامی است.', 'error')
            return redirect(url_for('project_new'))
        project = Project(
            name=name,
            description=request.form.get('description', ''),
            status=request.form.get('status', 'active'),
            started_at=request.form.get('started_at', ''),
            completed_at=request.form.get('completed_at', ''),
        )
        db.session.add(project)
        db.session.commit()
        flash('پروژه ساخته شد.', 'success')
        return redirect(url_for('project_detail', id=project.id))
    return render_template('projects/form.html', project=None)


@app.route('/projects/<int:id>')
def project_detail(id):
    project = Project.query.get_or_404(id)
    project_parts = ProjectPart.query.filter_by(project_id=id).all()
    total_cost = sum((pp.part.avg_price or 0) * pp.quantity_active
                     for pp in project_parts if pp.part)
    all_parts = Part.query.order_by(Part.name).all()
    images = ProjectImage.query.filter_by(project_id=id) \
        .order_by(ProjectImage.created_at.desc()).all()
    return render_template('projects/detail.html', project=project,
                           project_parts=project_parts, total_cost=total_cost,
                           all_parts=all_parts, images=images)


@app.route('/projects/<int:id>/edit', methods=['GET', 'POST'])
def project_edit(id):
    project = Project.query.get_or_404(id)
    if request.method == 'POST':
        name = request.form.get('name', '').strip()
        if not name:
            flash('نام پروژه الزامی است.', 'error')
            return redirect(url_for('project_edit', id=id))
        project.name = name
        project.description = request.form.get('description', '')
        project.status = request.form.get('status', 'active')
        project.started_at = request.form.get('started_at', '')
        project.completed_at = request.form.get('completed_at', '')
        db.session.commit()
        flash('پروژه به‌روزرسانی شد.', 'success')
        return redirect(url_for('project_detail', id=id))
    return render_template('projects/form.html', project=project)


@app.route('/projects/<int:id>/delete', methods=['POST'])
def project_delete(id):
    project = Project.query.get_or_404(id)
    Idea.query.filter_by(converted_to_project_id=id) \
        .update({'converted_to_project_id': None})
    db.session.delete(project)
    db.session.commit()
    flash('پروژه حذف شد.', 'success')
    return redirect(url_for('projects_list'))


@app.route('/projects/<int:id>/add-part', methods=['POST'])
def project_add_part(id):
    project = Project.query.get_or_404(id)
    part_id = request.form.get('part_id', type=int)
    qty = request.form.get('quantity_used', type=int) or 0
    part = db.session.get(Part, part_id) if part_id else None
    if not part:
        flash('قطعه را انتخاب کنید.', 'error')
    elif qty <= 0:
        flash('تعداد باید بزرگ‌تر از صفر باشد.', 'error')
    elif qty > part.quantity_free:
        flash(f'موجودی آزاد «{part.name}» فقط {part.quantity_free} عدد است.',
              'error')
    else:
        pp = ProjectPart(
            project_id=project.id, part_id=part.id, quantity_used=qty,
            date_assigned=request.form.get('date_assigned', ''),
            notes=request.form.get('notes', ''),
        )
        db.session.add(pp)
        db.session.commit()
        flash('قطعه به پروژه اضافه شد.', 'success')
    return redirect(url_for('project_detail', id=id))


@app.route('/projects/<int:id>/remove-part/<int:pp_id>', methods=['POST'])
def project_remove_part(id, pp_id):
    """حذف کامل یک قطعه از پروژه (برای وقتی اشتباهی اضافه شده)."""
    pp = ProjectPart.query.get_or_404(pp_id)
    if pp.project_id == id:
        db.session.delete(pp)
        db.session.commit()
        flash('قطعه به‌طور کامل از پروژه حذف شد.', 'success')
    return redirect(url_for('project_detail', id=id))


@app.route('/projects/<int:id>/return-part/<int:pp_id>', methods=['POST'])
def project_return_part(id, pp_id):
    """برگشت تعدادی از یک قطعه به انبار (آزادسازی بدون حذف تاریخچه)."""
    pp = ProjectPart.query.get_or_404(pp_id)
    if pp.project_id != id:
        return redirect(url_for('project_detail', id=id))
    qty = request.form.get('quantity_return', type=int) or 0
    remaining = pp.quantity_active
    if qty <= 0:
        flash('تعداد برگشت را وارد کنید.', 'error')
    elif qty > remaining:
        flash(f'حداکثر {remaining} عدد از این قطعه قابل برگشت است.', 'error')
    else:
        pp.quantity_returned += qty
        db.session.commit()
        flash(f'{qty} عدد «{pp.part.name}» به انبار برگشت و آزاد شد.', 'success')
    return redirect(url_for('project_detail', id=id))


@app.route('/projects/<int:id>/complete', methods=['GET', 'POST'])
def project_complete(id):
    """اتمام پروژه: پرسش دربارهٔ قطعاتی که باید به انبار برگردند."""
    project = Project.query.get_or_404(id)
    project_parts = ProjectPart.query.filter_by(project_id=id).all()
    if request.method == 'POST':
        returned_total = 0
        for pp in project_parts:
            qty = request.form.get(f'return_{pp.id}', type=int) or 0
            if qty > 0:
                take = min(qty, pp.quantity_active)
                pp.quantity_returned += take
                returned_total += take
        project.status = 'completed'
        project.completed_at = request.form.get('completed_at', '') or jalali_today_str()
        db.session.commit()
        flash(f'پروژه به اتمام رسید. {returned_total} قطعه به انبار برگشت.',
              'success')
        return redirect(url_for('project_detail', id=id))
    return render_template('projects/complete.html', project=project,
                           project_parts=project_parts)


# --- تصاویر داکیومنت پروژه ---
@app.route('/projects/<int:id>/add-image', methods=['POST'])
def project_add_image(id):
    project = Project.query.get_or_404(id)
    path = save_upload(request.files.get('image'))
    if path:
        img = ProjectImage(project_id=project.id, image_path=path,
                           caption=request.form.get('caption', ''))
        db.session.add(img)
        db.session.commit()
        flash('تصویر داکیومنت اضافه شد.', 'success')
    else:
        flash('لطفاً یک تصویر معتبر انتخاب کنید.', 'error')
    return redirect(url_for('project_detail', id=id))


@app.route('/projects/<int:id>/remove-image/<int:img_id>', methods=['POST'])
def project_remove_image(id, img_id):
    img = ProjectImage.query.get_or_404(img_id)
    if img.project_id == id:
        db.session.delete(img)
        db.session.commit()
        flash('تصویر حذف شد.', 'success')
    return redirect(url_for('project_detail', id=id))


# ---------------------------------------------------------------------------
# ایده‌ها
# ---------------------------------------------------------------------------
@app.route('/ideas')
def ideas_list():
    ideas = Idea.query.order_by(Idea.created_at.desc()).all()
    idea_costs = {}
    for idea in ideas:
        cost = 0.0
        for ip in idea.parts:
            if ip.part:
                cost += (ip.part.avg_price or 0) * ip.quantity_needed
            else:
                cost += (ip.estimated_price or 0) * ip.quantity_needed
        idea_costs[idea.id] = cost
    return render_template('ideas/list.html', ideas=ideas, idea_costs=idea_costs)


@app.route('/ideas/new', methods=['GET', 'POST'])
def idea_new():
    if request.method == 'POST':
        title = request.form.get('title', '').strip()
        if not title:
            flash('عنوان ایده الزامی است.', 'error')
            return redirect(url_for('idea_new'))
        idea = Idea(title=title, description=request.form.get('description', ''))
        db.session.add(idea)
        db.session.commit()
        flash('ایده ساخته شد.', 'success')
        return redirect(url_for('idea_detail', id=idea.id))
    return render_template('ideas/form.html', idea=None)


@app.route('/ideas/<int:id>')
def idea_detail(id):
    idea = Idea.query.get_or_404(id)
    idea_parts = IdeaPart.query.filter_by(idea_id=id).all()
    all_parts = Part.query.order_by(Part.name).all()
    have = [ip for ip in idea_parts if ip.part]
    need_buy = [ip for ip in idea_parts if not ip.part]
    buy_cost = sum((ip.estimated_price or 0) * ip.quantity_needed
                   for ip in need_buy)
    return render_template('ideas/detail.html', idea=idea,
                           idea_parts=idea_parts, all_parts=all_parts,
                           have=have, need_buy=need_buy, buy_cost=buy_cost)


@app.route('/ideas/<int:id>/edit', methods=['GET', 'POST'])
def idea_edit(id):
    idea = Idea.query.get_or_404(id)
    if request.method == 'POST':
        title = request.form.get('title', '').strip()
        if not title:
            flash('عنوان ایده الزامی است.', 'error')
            return redirect(url_for('idea_edit', id=id))
        idea.title = title
        idea.description = request.form.get('description', '')
        db.session.commit()
        flash('ایده به‌روزرسانی شد.', 'success')
        return redirect(url_for('idea_detail', id=id))
    return render_template('ideas/form.html', idea=idea)


@app.route('/ideas/<int:id>/delete', methods=['POST'])
def idea_delete(id):
    idea = Idea.query.get_or_404(id)
    db.session.delete(idea)
    db.session.commit()
    flash('ایده حذف شد.', 'success')
    return redirect(url_for('ideas_list'))


@app.route('/ideas/<int:id>/add-part', methods=['POST'])
def idea_add_part(id):
    idea = Idea.query.get_or_404(id)
    mode = request.form.get('mode', 'existing')
    qty = request.form.get('quantity_needed', type=int) or 1
    notes = request.form.get('notes', '')
    if mode == 'manual':
        name = request.form.get('part_name_manual', '').strip()
        if not name:
            flash('نام قطعه را وارد کنید.', 'error')
            return redirect(url_for('idea_detail', id=id))
        ip = IdeaPart(
            idea_id=idea.id, part_id=None, part_name_manual=name,
            quantity_needed=qty,
            estimated_price=request.form.get('estimated_price', type=float) or 0.0,
            notes=notes,
        )
    else:
        part_id = request.form.get('part_id', type=int)
        part = db.session.get(Part, part_id) if part_id else None
        if not part:
            flash('قطعه را انتخاب کنید.', 'error')
            return redirect(url_for('idea_detail', id=id))
        ip = IdeaPart(
            idea_id=idea.id, part_id=part.id, quantity_needed=qty,
            estimated_price=part.avg_price or 0.0, notes=notes,
        )
    db.session.add(ip)
    db.session.commit()
    flash('قطعهٔ موردنیاز اضافه شد.', 'success')
    return redirect(url_for('idea_detail', id=id))


@app.route('/ideas/<int:id>/remove-part/<int:ip_id>', methods=['POST'])
def idea_remove_part(id, ip_id):
    ip = IdeaPart.query.get_or_404(ip_id)
    if ip.idea_id == id:
        db.session.delete(ip)
        db.session.commit()
        flash('حذف شد.', 'success')
    return redirect(url_for('idea_detail', id=id))


@app.route('/ideas/<int:id>/convert', methods=['POST'])
def idea_convert(id):
    idea = Idea.query.get_or_404(id)
    if idea.converted_to_project_id:
        flash('این ایده قبلاً به پروژه تبدیل شده است.', 'error')
        return redirect(url_for('idea_detail', id=id))
    project = Project(name=idea.title, description=idea.description,
                      status='active', started_at=jalali_today_str())
    db.session.add(project)
    db.session.flush()
    added = 0
    for ip in idea.parts.all():
        if ip.part and ip.quantity_needed <= ip.part.quantity_free:
            db.session.add(ProjectPart(
                project_id=project.id, part_id=ip.part.id,
                quantity_used=ip.quantity_needed,
                date_assigned=jalali_today_str(), notes=ip.notes,
            ))
            added += 1
    idea.converted_to_project_id = project.id
    db.session.commit()
    flash(f'ایده به پروژه تبدیل شد ({added} قطعه اضافه شد).', 'success')
    return redirect(url_for('project_detail', id=project.id))


# ---------------------------------------------------------------------------
# سازمان‌ها (Organizations)
# ---------------------------------------------------------------------------
@app.route('/organizations')
def organizations_list():
    orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.name).all()
    org_data = []
    all_parts = Part.query.all()
    for org in orgs:
        invoice_count = org.invoices.count()
        part_count = sum(1 for p in all_parts if p.stock_for_org(org.id) > 0)
        org_data.append((org, invoice_count, part_count))
    return render_template('organizations/list.html', org_data=org_data)


@app.route('/organizations/add', methods=['POST'])
def organization_add():
    name = request.form.get('name', '').strip()
    if not name:
        flash('نام سازمان الزامی است.', 'error')
    elif Organization.query.filter_by(name=name).first():
        flash('سازمانی با این نام وجود دارد.', 'error')
    else:
        db.session.add(Organization(name=name))
        db.session.commit()
        flash('سازمان اضافه شد.', 'success')
    return redirect(url_for('organizations_list'))


@app.route('/organizations/<int:id>/edit', methods=['POST'])
def organization_edit(id):
    org = Organization.query.get_or_404(id)
    name = request.form.get('name', '').strip()
    if not name:
        flash('نام سازمان الزامی است.', 'error')
    elif Organization.query.filter(Organization.name == name, Organization.id != id).first():
        flash('سازمانی با این نام وجود دارد.', 'error')
    else:
        org.name = name
        db.session.commit()
        flash('سازمان به‌روزرسانی شد.', 'success')
    return redirect(url_for('organizations_list'))


@app.route('/organizations/<int:id>/delete', methods=['POST'])
def organization_delete(id):
    org = Organization.query.get_or_404(id)
    if org.is_self:
        flash('سازمان شخصی قابل حذف نیست.', 'error')
    elif org.invoices.count() > 0:
        flash('این سازمان فاکتور دارد و قابل حذف نیست.', 'error')
    else:
        Purchase.query.filter_by(organization_id=id).update({'organization_id': None})
        ProjectPart.query.filter_by(organization_id=id).update({'organization_id': None})
        db.session.delete(org)
        db.session.commit()
        flash('سازمان حذف شد.', 'success')
    return redirect(url_for('organizations_list'))


# ---------------------------------------------------------------------------
# فاکتورها (Invoices)
# ---------------------------------------------------------------------------
@app.route('/invoices')
def invoices_list():
    org_id = request.args.get('org_id', type=int)
    query = Invoice.query
    if org_id:
        query = query.filter(Invoice.organization_id == org_id)
    invoices = query.order_by(Invoice.created_at.desc()).all()
    orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.name).all()
    return render_template('invoices/list.html', invoices=invoices, orgs=orgs, org_id=org_id)


@app.route('/invoices/new', methods=['GET', 'POST'])
def invoice_new():
    if request.method == 'POST':
        org_id = request.form.get('organization_id', type=int)
        org = db.session.get(Organization, org_id) if org_id else None
        if not org:
            flash('سازمان را انتخاب کنید.', 'error')
            return redirect(url_for('invoice_new'))
        invoice = Invoice(
            organization_id=org.id,
            invoice_date=request.form.get('invoice_date', ''),
            cost_date=request.form.get('cost_date', ''),
            receipt_date=request.form.get('receipt_date', ''),
            received='received' in request.form,
            notes=request.form.get('notes', ''),
        )
        inv_img = save_upload(request.files.get('invoice_image'))
        if inv_img:
            invoice.invoice_image_path = inv_img
        rec_img = save_upload(request.files.get('receipt_image'))
        if rec_img:
            invoice.receipt_image_path = rec_img
        db.session.add(invoice)
        db.session.commit()
        flash('فاکتور ساخته شد؛ حالا قطعات آن را اضافه کنید.', 'success')
        return redirect(url_for('invoice_detail', id=invoice.id))
    orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.name).all()
    return render_template('invoices/form.html', invoice=None, orgs=orgs)


@app.route('/invoices/<int:id>')
def invoice_detail(id):
    invoice = Invoice.query.get_or_404(id)
    items = invoice.items.all()
    parts = Part.query.order_by(Part.name).all()
    return render_template('invoices/detail.html', invoice=invoice, items=items, parts=parts)


@app.route('/invoices/<int:id>/edit', methods=['GET', 'POST'])
def invoice_edit(id):
    invoice = Invoice.query.get_or_404(id)
    if request.method == 'POST':
        org_id = request.form.get('organization_id', type=int)
        org = db.session.get(Organization, org_id) if org_id else None
        if not org:
            flash('سازمان را انتخاب کنید.', 'error')
            return redirect(url_for('invoice_edit', id=id))
        invoice.organization_id = org.id
        invoice.invoice_date = request.form.get('invoice_date', '')
        invoice.cost_date = request.form.get('cost_date', '')
        invoice.receipt_date = request.form.get('receipt_date', '')
        invoice.received = 'received' in request.form
        invoice.notes = request.form.get('notes', '')
        inv_img = save_upload(request.files.get('invoice_image'))
        if inv_img:
            invoice.invoice_image_path = inv_img
        rec_img = save_upload(request.files.get('receipt_image'))
        if rec_img:
            invoice.receipt_image_path = rec_img
        db.session.commit()
        flash('فاکتور به‌روزرسانی شد.', 'success')
        return redirect(url_for('invoice_detail', id=id))
    orgs = Organization.query.order_by(Organization.is_self.desc(), Organization.name).all()
    return render_template('invoices/form.html', invoice=invoice, orgs=orgs)


@app.route('/invoices/<int:id>/delete', methods=['POST'])
def invoice_delete(id):
    invoice = Invoice.query.get_or_404(id)
    db.session.delete(invoice)
    db.session.commit()
    flash('فاکتور حذف شد.', 'success')
    return redirect(url_for('invoices_list'))


@app.route('/invoices/<int:id>/add-item', methods=['POST'])
def invoice_add_item(id):
    invoice = Invoice.query.get_or_404(id)
    part_id = request.form.get('part_id', type=int)
    part = db.session.get(Part, part_id) if part_id else None
    qty = request.form.get('quantity', type=int) or 0
    if not part:
        flash('قطعه را انتخاب کنید.', 'error')
    elif qty <= 0:
        flash('تعداد باید بزرگ‌تر از صفر باشد.', 'error')
    else:
        unit = request.form.get('unit_price', type=float) or 0.0
        total_str = (request.form.get('total_price') or '').strip()
        try:
            total = float(total_str) if total_str else qty * unit
        except ValueError:
            total = qty * unit
        item = InvoiceItem(
            invoice_id=invoice.id, part_id=part.id, quantity=qty,
            unit_price=unit, total_price=total,
            notes=request.form.get('notes', ''),
        )
        db.session.add(item)
        db.session.commit()
        flash('قلم به فاکتور اضافه شد.', 'success')
    return redirect(url_for('invoice_detail', id=id))


@app.route('/invoices/<int:id>/delete-item/<int:item_id>', methods=['POST'])
def invoice_delete_item(id, item_id):
    item = InvoiceItem.query.get_or_404(item_id)
    if item.invoice_id == id:
        db.session.delete(item)
        db.session.commit()
        flash('قلم حذف شد.', 'success')
    return redirect(url_for('invoice_detail', id=id))


@app.route('/invoices/<int:id>/toggle-received', methods=['POST'])
def invoice_toggle_received(id):
    invoice = Invoice.query.get_or_404(id)
    invoice.received = not invoice.received
    db.session.commit()
    flash('وضعیت دریافت به‌روزرسانی شد.', 'success')
    return redirect(url_for('invoices_list'))



# ---------------------------------------------------------------------------
# پشتیبان‌گیری و بازیابی (Import / Export)
# ---------------------------------------------------------------------------
BACKUP_DIR = os.path.join(BASEDIR, 'backups')
IMPORT_TMP_DIR = os.path.join(BACKUP_DIR, 'import_tmp')
os.makedirs(IMPORT_TMP_DIR, exist_ok=True)


def jalali_timestamp_filename(prefix='backup'):
    """نام فایل پشتیبان با تاریخ جلالی و ساعت (برای یکتایی در بکاپ‌های متعددِ روزانه)."""
    now = datetime.now()
    jy, jm, jd = gregorian_to_jalali(now.year, now.month, now.day)
    return (f'{prefix}-{jy:04d}-{jm:02d}-{jd:02d}_'
            f'{now.hour:02d}-{now.minute:02d}-{now.second:02d}.zip')


@app.template_filter('jalali_dt')
def jalali_dt_filter(dt):
    if not dt:
        return '—'
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    return f'{jy:04d}/{jm:02d}/{jd:02d} - {dt.hour:02d}:{dt.minute:02d}'


def _image_fs_path(url_path):
    """تبدیل مسیر URL تصویر (مثل /static/uploads/x.jpg) به مسیر فایل."""
    return os.path.join(BASEDIR, url_path.lstrip('/'))


def _collect_image(url_path, image_files):
    """افزودن تصویر و thumbnail آن به دیکشنری فایل‌های قابل‌ذخیره در ZIP."""
    if not url_path:
        return
    fs = _image_fs_path(url_path)
    base = os.path.basename(url_path)
    if os.path.exists(fs):
        image_files['images/' + base] = fs
    if base.endswith('.jpg'):
        thumb_base = base[:-4] + '_thumb.jpg'
        thumb_fs = os.path.join(os.path.dirname(fs), thumb_base)
        if os.path.exists(thumb_fs):
            image_files['images/' + thumb_base] = thumb_fs


def build_export_zip(include_parts, include_ideas, include_projects, include_images):
    """ساخت فایل ZIP پشتیبان شامل داده‌ها و تصاویر انتخاب‌شده."""
    data = {
        'format_version': 1,
        'exported_at': jalali_timestamp_filename('export').replace('.zip', ''),
        'tags': [], 'parts': [], 'projects': [], 'ideas': [],
    }
    image_files = {}

    if include_parts:
        for tag in Tag.query.order_by(Tag.name).all():
            data['tags'].append({'name': tag.name, 'color': tag.color})
        for part in Part.query.order_by(Part.id).all():
            pdata = {
                'name': part.name,
                'description': part.description or '',
                'image': None,
                'tags': [t.name for t in part.tags],
                'purchases': [],
            }
            if include_images and part.image_path:
                pdata['image'] = os.path.basename(part.image_path)
                _collect_image(part.image_path, image_files)
            for p in part.purchases.order_by(Purchase.id).all():
                pdata['purchases'].append({
                    'purchase_date': p.purchase_date or '',
                    'quantity': p.quantity,
                    'unit_price': p.unit_price,
                    'total_price': p.total_price,
                    'vendor': p.vendor or '',
                    'link': p.link or '',
                    'notes': p.notes or '',
                })
            data['parts'].append(pdata)

    if include_projects:
        for project in Project.query.order_by(Project.id).all():
            prj = {
                'name': project.name,
                'description': project.description or '',
                'status': project.status or 'active',
                'started_at': project.started_at or '',
                'completed_at': project.completed_at or '',
                'images': [],
                'parts': [],
            }
            for img in project.images.all():
                prj['images'].append({
                    'image': os.path.basename(img.image_path) if include_images else None,
                    'caption': img.caption or '',
                })
                if include_images:
                    _collect_image(img.image_path, image_files)
            for pp in project.parts.all():
                prj['parts'].append({
                    'part_name': pp.part.name if pp.part else '',
                    'quantity_used': pp.quantity_used,
                    'quantity_returned': pp.quantity_returned,
                    'date_assigned': pp.date_assigned or '',
                    'notes': pp.notes or '',
                })
            data['projects'].append(prj)

    if include_ideas:
        for idea in Idea.query.order_by(Idea.id).all():
            idata = {'title': idea.title, 'description': idea.description or '', 'parts': []}
            for ip in idea.parts.all():
                idata['parts'].append({
                    'part_name': ip.part.name if ip.part else None,
                    'part_name_manual': ip.part_name_manual if not ip.part else None,
                    'quantity_needed': ip.quantity_needed,
                    'estimated_price': ip.estimated_price,
                    'notes': ip.notes or '',
                })
            data['ideas'].append(idata)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.writestr('data.json', json.dumps(data, ensure_ascii=False, indent=2))
        for arcname, fspath in image_files.items():
            zf.write(fspath, arcname)
    buf.seek(0)
    counts = {'parts': len(data['parts']), 'projects': len(data['projects']),
              'ideas': len(data['ideas'])}
    return buf, len(image_files), counts


def _read_data_json(zip_path):
    with zipfile.ZipFile(zip_path, 'r') as zf:
        if 'data.json' not in zf.namelist():
            raise ValueError('فایل data.json در پشتیبان یافت نشد')
        return json.loads(zf.read('data.json').decode('utf-8'))


def _extract_images_from_zip(zip_path):
    """استخراج تصاویر پشتیبان به پوشهٔ uploads (بدون رونویسی روی فایل موجود)."""
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)
    count = 0
    with zipfile.ZipFile(zip_path, 'r') as zf:
        for name in zf.namelist():
            if name.startswith('images/') and not name.endswith('/'):
                base = os.path.basename(name)
                if not base:
                    continue
                target = os.path.join(UPLOAD_FOLDER, base)
                if not os.path.exists(target):
                    with zf.open(name) as src, open(target, 'wb') as dst:
                        dst.write(src.read())
                    count += 1
    return count


def _purchase_is_duplicate(part_id, purch):
    return Purchase.query.filter_by(
        part_id=part_id,
        purchase_date=purch.get('purchase_date', ''),
        quantity=purch.get('quantity', 0),
        unit_price=purch.get('unit_price', 0),
        total_price=purch.get('total_price', 0),
        vendor=purch.get('vendor', ''),
    ).first() is not None


def _add_purchases(part_id, purchases):
    """افزودن خریدهای غیرتکراری به یک قطعه؛ تعداد اضافه‌شده را برمی‌گرداند."""
    added = 0
    for purch in purchases:
        if not _purchase_is_duplicate(part_id, purch):
            db.session.add(Purchase(
                part_id=part_id,
                purchase_date=purch.get('purchase_date', ''),
                quantity=purch.get('quantity', 0),
                unit_price=purch.get('unit_price', 0),
                total_price=purch.get('total_price', 0),
                vendor=purch.get('vendor', ''),
                link=purch.get('link', ''),
                notes=purch.get('notes', ''),
            ))
            added += 1
    return added


def _create_part(pdata):
    part = Part(name=pdata['name'], description=pdata.get('description', ''))
    if pdata.get('image'):
        part.image_path = '/static/uploads/' + pdata['image']
    db.session.add(part)
    db.session.commit()
    for tag_name in pdata.get('tags', []):
        tag = Tag.query.filter_by(name=tag_name).first()
        if tag:
            part.tags.append(tag)
    _add_purchases(part.id, pdata.get('purchases', []))
    db.session.commit()
    return part


def _project_signature(prj):
    parts_sig = tuple(sorted(
        (p.get('part_name', ''), p.get('quantity_used', 0), p.get('quantity_returned', 0))
        for p in prj.get('parts', [])))
    return (prj.get('description', ''), prj.get('status', ''),
            prj.get('started_at', ''), prj.get('completed_at', ''), parts_sig)


def _existing_project_signature(project):
    parts_sig = tuple(sorted(
        (pp.part.name if pp.part else '', pp.quantity_used, pp.quantity_returned)
        for pp in project.parts.all()))
    return (project.description or '', project.status or '',
            project.started_at or '', project.completed_at or '', parts_sig)


def _idea_signature(idea_data):
    parts_sig = tuple(sorted(
        ((p.get('part_name') or p.get('part_name_manual') or ''),
         p.get('quantity_needed', 0), p.get('estimated_price', 0))
        for p in idea_data.get('parts', [])))
    return (idea_data.get('description', ''), parts_sig)


def _existing_idea_signature(idea):
    parts_sig = tuple(sorted(
        (ip.display_name, ip.quantity_needed, ip.estimated_price)
        for ip in idea.parts.all()))
    return (idea.description or '', parts_sig)


def _create_project(prj, name_suffix=''):
    project = Project(
        name=prj['name'] + name_suffix,
        description=prj.get('description', ''),
        status=prj.get('status', 'active'),
        started_at=prj.get('started_at', ''),
        completed_at=prj.get('completed_at', ''),
    )
    db.session.add(project)
    db.session.flush()
    for img in prj.get('images', []):
        if img.get('image'):
            db.session.add(ProjectImage(
                project_id=project.id,
                image_path='/static/uploads/' + img['image'],
                caption=img.get('caption', ''),
            ))
    for pp in prj.get('parts', []):
        part = Part.query.filter_by(name=pp.get('part_name', '')).first()
        if part:
            db.session.add(ProjectPart(
                project_id=project.id, part_id=part.id,
                quantity_used=pp.get('quantity_used', 0),
                quantity_returned=pp.get('quantity_returned', 0),
                date_assigned=pp.get('date_assigned', ''),
                notes=pp.get('notes', ''),
            ))
    db.session.commit()
    return project


def _create_idea(idea_data, title_suffix=''):
    idea = Idea(title=idea_data['title'] + title_suffix,
                description=idea_data.get('description', ''))
    db.session.add(idea)
    db.session.flush()
    for ip in idea_data.get('parts', []):
        part = None
        manual_name = ip.get('part_name_manual') or ''
        if ip.get('part_name'):
            part = Part.query.filter_by(name=ip['part_name']).first()
            if not part:
                manual_name = ip['part_name']  # قطعه در مقصد نیست → نام به‌صورت دستی نگه داشته شود
        db.session.add(IdeaPart(
            idea_id=idea.id,
            part_id=part.id if part else None,
            part_name_manual=manual_name if not part else '',
            quantity_needed=ip.get('quantity_needed', 1),
            estimated_price=ip.get('estimated_price', 0),
            notes=ip.get('notes', ''),
        ))
    db.session.commit()
    return idea


def _detect_conflicts(data, options):
    """یافتن پروژه‌ها/ایده‌های هم‌نام با محتوای متفاوت (برای پرسش از کاربر)."""
    conflicts = []
    if options.get('projects'):
        for prj in data.get('projects', []):
            existing = Project.query.filter_by(name=prj['name']).first()
            if existing and _existing_project_signature(existing) != _project_signature(prj):
                conflicts.append({
                    'type': 'project', 'name': prj['name'],
                    'existing_summary': (existing.description or '')[:120],
                    'new_summary': (prj.get('description', '') or '')[:120],
                })
    if options.get('ideas'):
        for idea_data in data.get('ideas', []):
            existing = Idea.query.filter_by(title=idea_data['title']).first()
            if existing and _existing_idea_signature(existing) != _idea_signature(idea_data):
                conflicts.append({
                    'type': 'idea', 'name': idea_data['title'],
                    'existing_summary': (existing.description or '')[:120],
                    'new_summary': (idea_data.get('description', '') or '')[:120],
                })
    return conflicts


def _wipe_selected(options):
    """پاک‌کردن دسته‌های انتخاب‌شده (برای حالت جایگزینی)."""
    if options.get('parts') or options.get('projects'):
        ProjectPart.query.delete()
    if options.get('projects'):
        ProjectImage.query.delete()
        Idea.query.update({'converted_to_project_id': None}, synchronize_session=False)
    if options.get('parts') or options.get('ideas'):
        IdeaPart.query.delete()
    if options.get('parts'):
        Purchase.query.delete()
        db.session.execute(part_tag.delete())
    db.session.commit()
    if options.get('projects'):
        Project.query.delete()
    if options.get('ideas'):
        Idea.query.delete()
    if options.get('parts'):
        Part.query.delete()
    db.session.commit()


def perform_import(data, options, conflict_choices):
    """اجرای بازیابی داده‌ها. conflict_choices: {(type, name): 'keep'|'replace'}."""
    stats = {
        'tags_created': 0, 'parts_created': 0, 'parts_merged': 0, 'purchases_added': 0,
        'projects_created': 0, 'projects_replaced': 0, 'projects_kept': 0, 'projects_skipped': 0,
        'ideas_created': 0, 'ideas_replaced': 0, 'ideas_kept': 0, 'ideas_skipped': 0,
    }

    # تگ‌ها
    for tag_data in data.get('tags', []):
        if not Tag.query.filter_by(name=tag_data['name']).first():
            db.session.add(Tag(name=tag_data['name'], color=tag_data.get('color', '#8b5e3c')))
            stats['tags_created'] += 1
    db.session.commit()

    # قطعات (ادغام خریدهای غیرتکراری در قطعات هم‌نام)
    if options.get('parts'):
        for pdata in data.get('parts', []):
            existing = Part.query.filter_by(name=pdata['name']).first()
            if existing:
                stats['purchases_added'] += _add_purchases(existing.id, pdata.get('purchases', []))
                for tag_name in pdata.get('tags', []):
                    tag = Tag.query.filter_by(name=tag_name).first()
                    if tag and tag not in existing.tags:
                        existing.tags.append(tag)
                if not existing.image_path and pdata.get('image'):
                    existing.image_path = '/static/uploads/' + pdata['image']
                stats['parts_merged'] += 1
            else:
                _create_part(pdata)
                stats['parts_created'] += 1
        db.session.commit()

    # پروژه‌ها
    if options.get('projects'):
        for prj in data.get('projects', []):
            existing = Project.query.filter_by(name=prj['name']).first()
            if existing:
                if _existing_project_signature(existing) == _project_signature(prj):
                    stats['projects_skipped'] += 1
                    continue
                choice = conflict_choices.get(('project', prj['name']), 'keep')
                if choice == 'replace':
                    Idea.query.filter_by(converted_to_project_id=existing.id) \
                        .update({'converted_to_project_id': None})
                    db.session.delete(existing)
                    db.session.commit()
                    _create_project(prj)
                    stats['projects_replaced'] += 1
                else:
                    _create_project(prj, name_suffix=' (imported)')
                    stats['projects_kept'] += 1
            else:
                _create_project(prj)
                stats['projects_created'] += 1

    # ایده‌ها
    if options.get('ideas'):
        for idea_data in data.get('ideas', []):
            existing = Idea.query.filter_by(title=idea_data['title']).first()
            if existing:
                if _existing_idea_signature(existing) == _idea_signature(idea_data):
                    stats['ideas_skipped'] += 1
                    continue
                choice = conflict_choices.get(('idea', idea_data['title']), 'keep')
                if choice == 'replace':
                    db.session.delete(existing)
                    db.session.commit()
                    _create_idea(idea_data)
                    stats['ideas_replaced'] += 1
                else:
                    _create_idea(idea_data, title_suffix=' (imported)')
                    stats['ideas_kept'] += 1
            else:
                _create_idea(idea_data)
                stats['ideas_created'] += 1

    return stats


def _stats_summary(stats):
    parts = []
    if stats['parts_created']:
        parts.append(f"{stats['parts_created']} قطعهٔ جدید")
    if stats['parts_merged']:
        parts.append(f"{stats['parts_merged']} قطعه ادغام شد")
    if stats['purchases_added']:
        parts.append(f"{stats['purchases_added']} خرید اضافه شد")
    if stats['projects_created']:
        parts.append(f"{stats['projects_created']} پروژهٔ جدید")
    if stats['projects_kept']:
        parts.append(f"{stats['projects_kept']} پروژه با پسوند imported حفظ شد")
    if stats['projects_replaced']:
        parts.append(f"{stats['projects_replaced']} پروژه جایگزین شد")
    if stats['projects_skipped']:
        parts.append(f"{stats['projects_skipped']} پروژهٔ تکراری رد شد")
    if stats['ideas_created']:
        parts.append(f"{stats['ideas_created']} ایدهٔ جدید")
    if stats['ideas_kept']:
        parts.append(f"{stats['ideas_kept']} ایده با پسوند imported حفظ شد")
    if stats['ideas_replaced']:
        parts.append(f"{stats['ideas_replaced']} ایده جایگزین شد")
    if stats['ideas_skipped']:
        parts.append(f"{stats['ideas_skipped']} ایدهٔ تکراری رد شد")
    return '، '.join(parts) if parts else 'مورد جدیدی اضافه نشد'


def _log_import(filename, stats, mode):
    detail = f'[{mode}] ' + _stats_summary(stats)
    db.session.add(BackupLog(action='import', filename=filename or '',
                             detail=detail, created_at=datetime.now()))
    db.session.commit()


# --- routeهای پشتیبان‌گیری ---
@app.route('/backup')
def backup_page():
    logs = BackupLog.query.order_by(BackupLog.created_at.desc()).limit(100).all()
    return render_template('backup.html', logs=logs)


@app.route('/backup/export', methods=['POST'])
def backup_export():
    include_parts = 'parts' in request.form
    include_ideas = 'ideas' in request.form
    include_projects = 'projects' in request.form
    include_images = 'images' in request.form
    if not (include_parts or include_ideas or include_projects):
        flash('حداقل یک مورد را برای خروجی انتخاب کنید.', 'error')
        return redirect(url_for('backup_page'))

    buf, image_count, counts = build_export_zip(
        include_parts, include_ideas, include_projects, include_images)
    filename = jalali_timestamp_filename('backup')
    os.makedirs(BACKUP_DIR, exist_ok=True)
    with open(os.path.join(BACKUP_DIR, filename), 'wb') as f:
        f.write(buf.getvalue())

    detail = (f"قطعات: {counts['parts']}، پروژه‌ها: {counts['projects']}، "
              f"ایده‌ها: {counts['ideas']}، تصاویر: {image_count}")
    db.session.add(BackupLog(action='export', filename=filename,
                             detail=detail, created_at=datetime.now()))
    db.session.commit()

    flash(f'پشتیبان ساخته شد: {filename}', 'success')
    buf.seek(0)
    return send_file(buf, as_attachment=True, download_name=filename,
                     mimetype='application/zip')


@app.route('/backup/import', methods=['POST'])
def backup_import():
    file = request.files.get('backup_file')
    if not file or not file.filename:
        flash('لطفاً یک فایل پشتیبان انتخاب کنید.', 'error')
        return redirect(url_for('backup_page'))

    options = {
        'parts': 'parts' in request.form,
        'ideas': 'ideas' in request.form,
        'projects': 'projects' in request.form,
        'strategy': request.form.get('strategy', 'merge'),
    }
    if not (options['parts'] or options['ideas'] or options['projects']):
        flash('حداقل یک مورد را برای ورود انتخاب کنید.', 'error')
        return redirect(url_for('backup_page'))

    os.makedirs(IMPORT_TMP_DIR, exist_ok=True)
    tmp_name = uuid.uuid4().hex + '.zip'
    tmp_path = os.path.join(IMPORT_TMP_DIR, tmp_name)
    file.save(tmp_path)

    try:
        data = _read_data_json(tmp_path)
    except Exception as e:
        os.remove(tmp_path)
        flash(f'فایل پشتیبان نامعتبر است: {e}', 'error')
        return redirect(url_for('backup_page'))

    original_filename = file.filename

    if options['strategy'] == 'replace':
        _wipe_selected(options)
        stats = perform_import(data, options, {})
        img_count = _extract_images_from_zip(tmp_path)
        _log_import(original_filename, stats, f'جایگزینی (+{img_count} تصویر)')
        os.remove(tmp_path)
        flash('بازیابی (جایگزینی) انجام شد. ' + _stats_summary(stats), 'success')
        return redirect(url_for('backup_page'))

    # حالت ادغام: بررسی تعارض نام با محتوای متفاوت
    conflicts = _detect_conflicts(data, options)
    if not conflicts:
        stats = perform_import(data, options, {})
        img_count = _extract_images_from_zip(tmp_path)
        _log_import(original_filename, stats, f'ادغام (+{img_count} تصویر)')
        os.remove(tmp_path)
        flash('بازیابی (ادغام) انجام شد. ' + _stats_summary(stats), 'success')
        return redirect(url_for('backup_page'))

    # تعارض وجود دارد → صفحهٔ حل تعارض
    session['import_tmp_path'] = tmp_path
    session['import_options'] = options
    session['import_original_filename'] = original_filename
    session['import_conflicts'] = conflicts
    return render_template('import_conflicts.html', conflicts=conflicts)


@app.route('/backup/import/resolve', methods=['POST'])
def backup_import_resolve():
    tmp_path = session.get('import_tmp_path')
    options = session.get('import_options')
    original_filename = session.get('import_original_filename', 'import')
    conflicts = session.get('import_conflicts', [])
    if not tmp_path or not options or not os.path.exists(tmp_path):
        flash('نشست بازیابی منقضی شده است؛ لطفاً دوباره تلاش کنید.', 'error')
        return redirect(url_for('backup_page'))

    conflict_choices = {}
    for i, conflict in enumerate(conflicts):
        choice = request.form.get(f'conflict_{i}', 'keep')
        conflict_choices[(conflict['type'], conflict['name'])] = choice

    data = _read_data_json(tmp_path)
    stats = perform_import(data, options, conflict_choices)
    img_count = _extract_images_from_zip(tmp_path)
    _log_import(original_filename, stats, f'ادغام با حل تعارض (+{img_count} تصویر)')
    os.remove(tmp_path)
    for key in ('import_tmp_path', 'import_options',
                'import_original_filename', 'import_conflicts'):
        session.pop(key, None)
    flash('بازیابی انجام شد. ' + _stats_summary(stats), 'success')
    return redirect(url_for('backup_page'))


@app.route('/backup/download/<path:filename>')
def backup_download(filename):
    safe = os.path.basename(filename)  # جلوگیری از path traversal
    path = os.path.join(BACKUP_DIR, safe)
    if not os.path.exists(path):
        abort(404)
    return send_file(path, as_attachment=True, download_name=safe,
                     mimetype='application/zip')



# ---------------------------------------------------------------------------
# شروع
# ---------------------------------------------------------------------------
with app.app_context():
    db.create_all()
    seed_db()


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
