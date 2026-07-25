# -*- coding: utf-8 -*-
"""اپلیکیشن Flask مدیریت قطعات الکترونیکی.

اجرا:  python app.py  →  http://localhost:5000

تغییرات این نسخه:
- هر قطعه تاریخچهٔ خرید دارد (Purchase): تعداد، قیمت تک، قیمت کل، فروشنده، لینک، تاریخ، توضیحات.
- قیمت کل به‌صورت خودکار (تعداد × قیمت تک) محاسبه ولی قابل ویرایش است (تخفیف و…).
- تاریخ‌ها با date picker انتخاب می‌شوند.
- پروژه: برگشت قطعه به انبار بدون حذف تاریخچه، اتمام پروژه با برگشت گروهی،
  و تصاویر داکیومنت.
- فاز ۲: سازمان‌ها، فاکتورها، پشتیبان‌گیری ZIP.
"""
import io
import json
import os
import shutil
import uuid
import zipfile
from datetime import datetime
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from flask import (Flask, flash, redirect, render_template, request,
                   send_file, url_for)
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
BACKUP_FOLDER = os.path.join(BASEDIR, 'backups')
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
os.makedirs(BACKUP_FOLDER, exist_ok=True)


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


def jalali_now_str():
    """تاریخ و زمان جلالی الان."""
    now = datetime.utcnow()
    jy, jm, jd = gregorian_to_jalali(now.year, now.month, now.day)
    return _to_fa_digits(f'{jy}/{jm:02d}/{jd:02d} {now.hour:02d}:{now.minute:02d}:{now.second:02d}')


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
        return _to_fa_digits(f'{float(value):,.0f}')
    except (TypeError, ValueError):
        return '۰'


@app.template_filter('jalali_date')
def jalali_date_filter(dt):
    """datetime → '۱۴۰۵/۰۴/۳۱'"""
    if not dt:
        return ''
    if isinstance(dt, str):
        return _to_fa_digits(dt)
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    return _to_fa_digits(f'{jy}/{jm:02d}/{jd:02d}')


@app.template_filter('jalali_dt')
def jalali_dt_filter(dt):
    """datetime → '۱۴۰۵/۰۴/۳۱ ۲۲:۴۶'"""
    if not dt:
        return ''
    if isinstance(dt, str):
        return _to_fa_digits(dt)
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    return _to_fa_digits(f'{jy}/{jm:02d}/{jd:02d} {dt.hour:02d}:{dt.minute:02d}')


@app.template_filter('persian')
def persian_filter(val):
    return _to_fa_digits(val)


# ---------------------------------------------------------------------------
# Context processor
# ---------------------------------------------------------------------------
@app.context_processor
def inject_globals():
    return {'today_jalali': jalali_today_str(), 'to_fa': _to_fa_digits}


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


def purchase_from_form(part_id, form):
    """ساخت یک Purchase از فرم؛ اگر تعداد > 0 نباشد None برمی‌گرداند."""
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
        organization_id=form.get('organization_id', type=int),
        purchase_date=form.get('purchase_date', ''),
        quantity=qty,
        unit_price=unit,
        total_price=total,
        vendor=form.get('vendor', ''),
        link=form.get('link', ''),
        notes=form.get('notes', ''),
    )


def calc_org_stock(part):
    """لیست (Organization, purchased, used, free) برای یک قطعه."""
    result = []
    for org in Organization.query.all():
        purchased = db.session.query(func.sum(Purchase.quantity)) \
            .filter(Purchase.part_id == part.id,
                    Purchase.organization_id == org.id).scalar() or 0
        used = db.session.query(
            func.sum(ProjectPart.quantity_used - ProjectPart.quantity_returned)
        ).filter(ProjectPart.part_id == part.id,
                 ProjectPart.organization_id == org.id).scalar() or 0
        free = purchased - used
        if purchased > 0 or used > 0:
            result.append((org, purchased, used, free))
    return result


# ---------------------------------------------------------------------------
# Seed
# ---------------------------------------------------------------------------
def seed_db():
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
    if not Organization.query.filter_by(is_self=True).first():
        db.session.add(Organization(name='قطعات شخصی من', is_self=True))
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
    latest_purchases = Purchase.query.order_by(Purchase.created_at.desc()) \
        .limit(5).all()
    return render_template('dashboard.html', stats=stats,
                           latest_parts=latest_parts,
                           active_projects=active_projects,
                           latest_purchases=latest_purchases)


# ---------------------------------------------------------------------------
# قطعات
# ---------------------------------------------------------------------------
@app.route('/parts')
def parts_list():
    q = request.args.get('q', '').strip()
    tag_id = request.args.get('tag_id', type=int)
    org_id = request.args.get('organization_id', type=int)
    query = Part.query
    if q:
        like = f'%{q}%'
        query = query.filter(
            db.or_(Part.name.ilike(like), Part.description.ilike(like)))
    if tag_id:
        query = query.filter(Part.tags.any(Tag.id == tag_id))
    parts = query.order_by(Part.created_at.desc()).all()
    if org_id:
        parts = [p for p in parts
                 if p.free_for_org(org_id) > 0
                 or any(pu.organization_id == org_id for pu in p.purchases)]
    tags = Tag.query.order_by(Tag.name).all()
    orgs = Organization.query.order_by(Organization.name).all()
    return render_template('parts/list.html', parts=parts, tags=tags,
                           orgs=orgs, q=q, tag_id=tag_id, org_id=org_id)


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
    orgs = Organization.query.order_by(Organization.name).all()
    return render_template('parts/form.html', part=None, tags=tags, orgs=orgs)


@app.route('/parts/<int:id>')
def part_detail(id):
    part = Part.query.get_or_404(id)
    purchases = part.purchases.order_by(Purchase.id.desc()).all()
    usages = ProjectPart.query.filter_by(part_id=id).all()
    org_stock = calc_org_stock(part)
    orgs = Organization.query.order_by(Organization.name).all()
    return render_template('parts/detail.html', part=part,
                           purchases=purchases, usages=usages,
                           org_stock=org_stock, orgs=orgs)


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
    orgs = Organization.query.order_by(Organization.name).all()
    return render_template('parts/form.html', part=part, tags=tags, orgs=orgs)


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
# سازمان‌ها
# ---------------------------------------------------------------------------
@app.route('/organizations')
def orgs_list():
    orgs = Organization.query.order_by(Organization.name).all()
    org_data = []
    for org in orgs:
        pcount = Purchase.query.filter_by(organization_id=org.id).count()
        tqty = db.session.query(func.sum(Purchase.quantity)) \
            .filter_by(organization_id=org.id).scalar() or 0
        tval = db.session.query(func.sum(Purchase.total_price)) \
            .filter_by(organization_id=org.id).scalar() or 0.0
        icount = Invoice.query.filter_by(organization_id=org.id).count()
        org_data.append((org, pcount, tqty, tval, icount))
    return render_template('organizations/list.html', org_data=org_data)


@app.route('/organizations/create', methods=['POST'])
def org_create():
    name = request.form.get('name', '').strip()
    if not name:
        flash('نام سازمان الزامی است.', 'error')
        return redirect(url_for('orgs_list'))
    if Organization.query.filter_by(name=name).first():
        flash('سازمانی با این نام وجود دارد.', 'error')
        return redirect(url_for('orgs_list'))
    db.session.add(Organization(
        name=name,
        is_supplier=request.form.get('is_supplier') == 'on',
    ))
    db.session.commit()
    flash(f'سازمان «{name}» اضافه شد.', 'success')
    return redirect(url_for('orgs_list'))


@app.route('/organizations/<int:id>/edit', methods=['POST'])
def org_edit(id):
    org = Organization.query.get_or_404(id)
    name = request.form.get('name', '').strip()
    if name:
        org.name = name
    org.is_supplier = request.form.get('is_supplier') == 'on'
    db.session.commit()
    flash('سازمان به‌روزرسانی شد.', 'success')
    return redirect(url_for('orgs_list'))


@app.route('/organizations/<int:id>/delete', methods=['POST'])
def org_delete(id):
    org = Organization.query.get_or_404(id)
    if org.is_self:
        flash('سازمان شخصی قابل حذف نیست.', 'error')
        return redirect(url_for('orgs_list'))
    if org.invoices.count() > 0:
        flash('این سازمان فاکتور دارد و قابل حذف نیست.', 'error')
        return redirect(url_for('orgs_list'))
    Purchase.query.filter_by(organization_id=id).update(
        {'organization_id': None})
    ProjectPart.query.filter_by(organization_id=id).update(
        {'organization_id': None})
    db.session.delete(org)
    db.session.commit()
    flash('سازمان حذف شد.', 'success')
    return redirect(url_for('orgs_list'))


# ---------------------------------------------------------------------------
# فاکتورها
# ---------------------------------------------------------------------------
@app.route('/invoices')
def invoices_list():
    invoices = Invoice.query.order_by(Invoice.created_at.desc()).all()
    return render_template('invoices/list.html', invoices=invoices)


@app.route('/invoices/new', methods=['GET', 'POST'])
def invoice_new():
    orgs = Organization.query.order_by(Organization.name).all()
    parts = Part.query.order_by(Part.name).all()
    if request.method == 'POST':
        org_id = request.form.get('organization_id', type=int)
        if not org_id:
            flash('انتخاب سازمان الزامی است.', 'error')
            return render_template('invoices/form.html', orgs=orgs,
                                   parts=parts, invoice=None)
        inv = Invoice(
            organization_id=org_id,
            invoice_date=request.form.get('invoice_date', ''),
            cost_date=request.form.get('cost_date', ''),
            receipt_date=request.form.get('receipt_date', ''),
            received=request.form.get('received') == 'on',
            notes=request.form.get('notes', ''),
        )
        img = save_upload(request.files.get('invoice_image'))
        if img:
            inv.invoice_image_path = img
        img2 = save_upload(request.files.get('receipt_image'))
        if img2:
            inv.receipt_image_path = img2
        db.session.add(inv)
        db.session.flush()
        i = 0
        while request.form.get(f'part_id_{i}'):
            pid = request.form.get(f'part_id_{i}', type=int)
            qty = request.form.get(f'quantity_{i}', type=int) or 1
            up = request.form.get(f'unit_price_{i}', type=float) or 0.0
            tp_str = (request.form.get(f'total_price_{i}') or '').strip()
            try:
                tp = float(tp_str) if tp_str else qty * up
            except ValueError:
                tp = qty * up
            db.session.add(InvoiceItem(
                invoice_id=inv.id, part_id=pid, quantity=qty,
                unit_price=up, total_price=tp,
                notes=request.form.get(f'notes_{i}', ''),
            ))
            # ایجاد Purchase برای افزایش موجودی قطعه
            if pid:
                org = db.session.get(Organization, org_id)
                db.session.add(Purchase(
                    part_id=pid, organization_id=org_id,
                    invoice_id=inv.id,
                    purchase_date=request.form.get('invoice_date', ''),
                    quantity=qty, unit_price=up, total_price=tp,
                    vendor=org.name if org else '',
                    notes=f'از فاکتور #{inv.id}',
                ))
            i += 1
        db.session.commit()
        flash('فاکتور ایجاد شد.', 'success')
        return redirect(url_for('invoice_detail', id=inv.id))
    return render_template('invoices/form.html', orgs=orgs, parts=parts,
                           invoice=None)


@app.route('/invoices/<int:id>')
def invoice_detail(id):
    inv = Invoice.query.get_or_404(id)
    items = inv.items.all()
    return render_template('invoices/detail.html', invoice=inv, items=items)


@app.route('/invoices/<int:id>/edit', methods=['GET', 'POST'])
def invoice_edit(id):
    inv = Invoice.query.get_or_404(id)
    orgs = Organization.query.order_by(Organization.name).all()
    parts = Part.query.order_by(Part.name).all()
    if request.method == 'POST':
        inv.organization_id = request.form.get('organization_id', type=int) \
            or inv.organization_id
        inv.invoice_date = request.form.get('invoice_date', '')
        inv.cost_date = request.form.get('cost_date', '')
        inv.receipt_date = request.form.get('receipt_date', '')
        inv.received = request.form.get('received') == 'on'
        inv.notes = request.form.get('notes', '')
        img = save_upload(request.files.get('invoice_image'))
        if img:
            inv.invoice_image_path = img
        img2 = save_upload(request.files.get('receipt_image'))
        if img2:
            inv.receipt_image_path = img2
        InvoiceItem.query.filter_by(invoice_id=id).delete()
        # حذف Purchaseهای قبلی این فاکتور
        Purchase.query.filter_by(invoice_id=id).delete()
        i = 0
        while request.form.get(f'part_id_{i}'):
            pid = request.form.get(f'part_id_{i}', type=int)
            qty = request.form.get(f'quantity_{i}', type=int) or 1
            up = request.form.get(f'unit_price_{i}', type=float) or 0.0
            tp_str = (request.form.get(f'total_price_{i}') or '').strip()
            try:
                tp = float(tp_str) if tp_str else qty * up
            except ValueError:
                tp = qty * up
            db.session.add(InvoiceItem(
                invoice_id=id, part_id=pid, quantity=qty,
                unit_price=up, total_price=tp,
                notes=request.form.get(f'notes_{i}', ''),
            ))
            # ایجاد Purchase جدید برای افزایش موجودی
            if pid:
                org = db.session.get(Organization, inv.organization_id)
                db.session.add(Purchase(
                    part_id=pid, organization_id=inv.organization_id,
                    invoice_id=id,
                    purchase_date=request.form.get('invoice_date', ''),
                    quantity=qty, unit_price=up, total_price=tp,
                    vendor=org.name if org else '',
                    notes=f'از فاکتور #{id}',
                ))
            i += 1
        db.session.commit()
        flash('فاکتور به‌روزرسانی شد.', 'success')
        return redirect(url_for('invoice_detail', id=id))
    return render_template('invoices/form.html', orgs=orgs, parts=parts,
                           invoice=inv)


@app.route('/invoices/<int:id>/delete', methods=['POST'])
def invoice_delete(id):
    inv = Invoice.query.get_or_404(id)
    # حذف Purchaseهای مرتبط با این فاکتور
    Purchase.query.filter_by(invoice_id=id).delete()
    db.session.delete(inv)
    db.session.commit()
    flash('فاکتور حذف شد.', 'success')
    return redirect(url_for('invoices_list'))


# ---------------------------------------------------------------------------
# پروژه‌ها
# ---------------------------------------------------------------------------
@app.route('/projects')
def projects_list():
    status = request.args.get('status', '')
    query = Project.query
    if status:
        query = query.filter_by(status=status)
    projects = query.order_by(Project.created_at.desc()).all()
    return render_template('projects/list.html', projects=projects,
                           status=status)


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
    orgs = Organization.query.order_by(Organization.name).all()
    images = ProjectImage.query.filter_by(project_id=id) \
        .order_by(ProjectImage.created_at.desc()).all()
    return render_template('projects/detail.html', project=project,
                           project_parts=project_parts, total_cost=total_cost,
                           all_parts=all_parts, orgs=orgs, images=images)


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
    org_id = request.form.get('organization_id', type=int)
    qty = request.form.get('quantity_used', type=int) or 0
    part = db.session.get(Part, part_id) if part_id else None
    if not part:
        flash('قطعه را انتخاب کنید.', 'error')
    elif qty <= 0:
        flash('تعداد باید بزرگ‌تر از صفر باشد.', 'error')
    else:
        free = part.free_for_org(org_id) if org_id else part.quantity_free
        if qty > free:
            flash(f'موجودی آزاد «{part.name}» فقط {free} عدد است.', 'error')
        else:
            pp = ProjectPart(
                project_id=project.id, part_id=part.id,
                organization_id=org_id, quantity_used=qty,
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
        flash(f'{qty} عدد «{pp.part.name}» به انبار برگشت و آزاد شد.',
              'success')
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
        project.completed_at = request.form.get('completed_at', '') \
            or jalali_today_str()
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
    return render_template('ideas/list.html', ideas=ideas,
                           idea_costs=idea_costs)


@app.route('/ideas/new', methods=['GET', 'POST'])
def idea_new():
    if request.method == 'POST':
        title = request.form.get('title', '').strip()
        if not title:
            flash('عنوان ایده الزامی است.', 'error')
            return redirect(url_for('idea_new'))
        idea = Idea(
            title=title,
            description=request.form.get('description', ''),
            links=request.form.get('links', ''),
            status=request.form.get('status', 'pending'),
        )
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
        idea.links = request.form.get('links', '')
        idea.status = request.form.get('status', idea.status)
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
            estimated_price=request.form.get('estimated_price', type=float)
            or 0.0,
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
        flash('این ایده قبلاً به پروژه تبدیل شده.', 'error')
        return redirect(url_for('idea_detail', id=id))
    project = Project(
        name=idea.title, description=idea.description, status='active',
        started_at=jalali_today_str(),
    )
    db.session.add(project)
    db.session.flush()
    added = 0
    for ip in idea.parts:
        if ip.part and ip.part.quantity_free >= ip.quantity_needed:
            db.session.add(ProjectPart(
                project_id=project.id, part_id=ip.part.id,
                quantity_used=ip.quantity_needed,
                date_assigned=jalali_today_str(), notes=ip.notes,
            ))
            added += 1
    idea.converted_to_project_id = project.id
    idea.status = 'done'
    db.session.commit()
    flash(f'ایده به پروژه تبدیل شد ({added} قطعه اضافه شد).', 'success')
    return redirect(url_for('project_detail', id=project.id))


# ---------------------------------------------------------------------------
# پشتیبان‌گیری
# ---------------------------------------------------------------------------
def _build_export_data():
    """ساخت دیکشنری export از تمام داده‌ها."""
    data = {
        'version': 1,
        'exported_at': jalali_now_str(),
        'organizations': [],
        'tags': [],
        'parts': [],
        'projects': [],
        'ideas': [],
        'invoices': [],
    }
    for org in Organization.query.all():
        data['organizations'].append({
            'name': org.name, 'is_self': org.is_self,
            'is_supplier': org.is_supplier,
        })
    for tag in Tag.query.all():
        data['tags'].append({'name': tag.name, 'color': tag.color})
    for part in Part.query.all():
        p = {
            'name': part.name, 'description': part.description,
            'image_path': part.image_path,
            'tags': [t.name for t in part.tags],
            'purchases': [],
        }
        for pu in part.purchases:
            p['purchases'].append({
                'organization_name': pu.organization.name
                if pu.organization else None,
                'quantity': pu.quantity, 'unit_price': pu.unit_price,
                'total_price': pu.total_price, 'vendor': pu.vendor,
                'link': pu.link, 'purchase_date': pu.purchase_date,
                'notes': pu.notes,
            })
        data['parts'].append(p)
    for proj in Project.query.all():
        pr = {
            'name': proj.name, 'description': proj.description,
            'status': proj.status, 'started_at': proj.started_at,
            'completed_at': proj.completed_at,
            'parts': [], 'images': [],
        }
        for pp in proj.parts:
            pr['parts'].append({
                'part_name': pp.part.name if pp.part else '',
                'organization_name': pp.organization.name
                if pp.organization else None,
                'quantity_used': pp.quantity_used,
                'quantity_returned': pp.quantity_returned,
                'date_assigned': pp.date_assigned, 'notes': pp.notes,
            })
        for img in proj.images:
            pr['images'].append({
                'image_path': img.image_path, 'caption': img.caption,
            })
        data['projects'].append(pr)
    for idea in Idea.query.all():
        id_data = {
            'title': idea.title, 'description': idea.description,
            'links': idea.links, 'status': idea.status, 'parts': [],
        }
        for ip in idea.parts:
            id_data['parts'].append({
                'part_name': ip.part.name if ip.part else None,
                'part_name_manual': ip.part_name_manual,
                'quantity_needed': ip.quantity_needed,
                'estimated_price': ip.estimated_price,
                'notes': ip.notes,
            })
        data['ideas'].append(id_data)
    for inv in Invoice.query.all():
        inv_data = {
            'organization_name': inv.organization.name
            if inv.organization else '',
            'invoice_date': inv.invoice_date,
            'cost_date': inv.cost_date,
            'receipt_date': inv.receipt_date,
            'received': inv.received, 'notes': inv.notes, 'items': [],
        }
        for item in inv.items:
            inv_data['items'].append({
                'part_name': item.part.name if item.part else '',
                'quantity': item.quantity,
                'unit_price': item.unit_price,
                'total_price': item.total_price,
                'notes': item.notes,
            })
        data['invoices'].append(inv_data)
    return data


def _auto_backup():
    """بکاپ خودکار از وضعیت فعلی. نام فایل برمی‌گرداند."""
    data = _build_export_data()
    ts = jalali_now_str().replace('/', '-').replace(' ', '_') \
        .replace(':', '-')
    fname = f'auto-backup-{ts}.zip'
    fpath = os.path.join(BACKUP_FOLDER, fname)
    with zipfile.ZipFile(fpath, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.writestr('data.json',
                    json.dumps(data, ensure_ascii=False, indent=2))
    return fname


@app.route('/backup')
def backup_page():
    logs = BackupLog.query.order_by(BackupLog.created_at.desc()).all()
    return render_template('backup.html', logs=logs)


@app.route('/backup/export', methods=['POST'])
def backup_export():
    include_parts = request.form.get('parts') == 'on'
    include_projects = request.form.get('projects') == 'on'
    include_ideas = request.form.get('ideas') == 'on'
    include_images = request.form.get('images') == 'on'

    data = _build_export_data()
    if not include_parts:
        data['parts'] = []
    if not include_projects:
        data['projects'] = []
    if not include_ideas:
        data['ideas'] = []

    ts = jalali_now_str().replace('/', '-').replace(' ', '_') \
        .replace(':', '-')
    fname = f'parts-backup-{ts}.zip'
    fpath = os.path.join(BACKUP_FOLDER, fname)

    with zipfile.ZipFile(fpath, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.writestr('data.json',
                    json.dumps(data, ensure_ascii=False, indent=2))
        if include_images:
            img_paths = set()
            for p in data['parts']:
                if p.get('image_path'):
                    img_paths.add(p['image_path'])
            for pr in data['projects']:
                for img in pr.get('images', []):
                    if img.get('image_path'):
                        img_paths.add(img['image_path'])
            for ip in img_paths:
                # image_path is like /static/uploads/xxx.jpg
                rel = ip.lstrip('/')
                full = os.path.join(BASEDIR, rel)
                if os.path.exists(full):
                    zf.write(full, f'images/{os.path.basename(ip)}')

    log = BackupLog(
        action='export', filename=fname,
        detail=f'parts={include_parts}, projects={include_projects}, '
               f'ideas={include_ideas}, images={include_images}',
    )
    db.session.add(log)
    db.session.commit()
    flash('فایل پشتیبان ایجاد شد.', 'success')
    return send_file(fpath, as_attachment=True, download_name=fname)


@app.route('/backup/import', methods=['POST'])
def backup_import():
    if 'backup_file' not in request.files:
        flash('فایلی انتخاب نشده.', 'error')
        return redirect(url_for('backup_page'))
    f = request.files['backup_file']
    if not f.filename.endswith('.zip'):
        flash('فقط فایل ZIP قابل قبول است.', 'error')
        return redirect(url_for('backup_page'))
    try:
        auto_fname = _auto_backup()
        zf = zipfile.ZipFile(io.BytesIO(f.read()))
        data = json.loads(zf.read('data.json'))

        # پاک‌سازی (ترتیب FK)
        ProjectImage.query.delete()
        ProjectPart.query.delete()
        Project.query.delete()
        IdeaPart.query.delete()
        Idea.query.delete()
        InvoiceItem.query.delete()
        Invoice.query.delete()
        Purchase.query.delete()
        db.session.execute(part_tag.delete())
        Part.query.delete()
        Tag.query.delete()
        Organization.query.delete()
        db.session.commit()

        # استخراج تصاویر
        for name in zf.namelist():
            if name.startswith('images/'):
                zf.extract(name, os.path.join(BASEDIR, 'static'))
                src = os.path.join(BASEDIR, 'static', name)
                dst = os.path.join(UPLOAD_FOLDER, os.path.basename(name))
                if os.path.exists(src):
                    shutil.move(src, dst)

        # بازسازی: Organizations
        org_map = {}
        for o in data.get('organizations', []):
            org = Organization(name=o['name'],
                               is_self=o.get('is_self', False),
                               is_supplier=o.get('is_supplier', False))
            db.session.add(org)
            db.session.flush()
            org_map[o['name']] = org.id

        # Tags
        tag_map = {}
        for t in data.get('tags', []):
            tag = Tag(name=t['name'], color=t.get('color', '#8b5e3c'))
            db.session.add(tag)
            db.session.flush()
            tag_map[t['name']] = tag

        # Parts + Purchases
        part_map = {}
        for p in data.get('parts', []):
            part = Part(name=p['name'],
                        description=p.get('description', ''),
                        image_path=p.get('image_path'))
            for tname in p.get('tags', []):
                if tname in tag_map:
                    part.tags.append(tag_map[tname])
            db.session.add(part)
            db.session.flush()
            part_map[p['name']] = part.id
            for pu in p.get('purchases', []):
                oid = org_map.get(pu.get('organization_name'))
                db.session.add(Purchase(
                    part_id=part.id, organization_id=oid,
                    quantity=pu.get('quantity', 1),
                    unit_price=pu.get('unit_price', 0),
                    total_price=pu.get('total_price', 0),
                    vendor=pu.get('vendor', ''),
                    link=pu.get('link', ''),
                    purchase_date=pu.get('purchase_date', ''),
                    notes=pu.get('notes', ''),
                ))

        # Projects
        for pr in data.get('projects', []):
            proj = Project(name=pr['name'],
                           description=pr.get('description', ''),
                           status=pr.get('status', 'active'),
                           started_at=pr.get('started_at', ''),
                           completed_at=pr.get('completed_at', ''))
            db.session.add(proj)
            db.session.flush()
            for pp in pr.get('parts', []):
                pid = part_map.get(pp.get('part_name'))
                oid = org_map.get(pp.get('organization_name'))
                if pid:
                    db.session.add(ProjectPart(
                        project_id=proj.id, part_id=pid,
                        organization_id=oid,
                        quantity_used=pp.get('quantity_used', 1),
                        quantity_returned=pp.get('quantity_returned', 0),
                        date_assigned=pp.get('date_assigned', ''),
                        notes=pp.get('notes', ''),
                    ))
            for img in pr.get('images', []):
                ip = img.get('image_path', '')
                if ip:
                    new_path = '/static/uploads/' + os.path.basename(ip)
                    db.session.add(ProjectImage(
                        project_id=proj.id, image_path=new_path,
                        caption=img.get('caption', ''),
                    ))

        # Ideas
        for id_data in data.get('ideas', []):
            idea = Idea(title=id_data['title'],
                        description=id_data.get('description', ''),
                        links=id_data.get('links', ''),
                        status=id_data.get('status', 'pending'))
            db.session.add(idea)
            db.session.flush()
            for ip in id_data.get('parts', []):
                pid = part_map.get(ip.get('part_name')) \
                    if ip.get('part_name') else None
                db.session.add(IdeaPart(
                    idea_id=idea.id, part_id=pid,
                    part_name_manual=ip.get('part_name_manual', ''),
                    quantity_needed=ip.get('quantity_needed', 1),
                    estimated_price=ip.get('estimated_price', 0),
                    notes=ip.get('notes', ''),
                ))

        # Invoices
        for inv_data in data.get('invoices', []):
            oid = org_map.get(inv_data.get('organization_name'))
            if not oid:
                continue
            inv = Invoice(
                organization_id=oid,
                invoice_date=inv_data.get('invoice_date', ''),
                cost_date=inv_data.get('cost_date', ''),
                receipt_date=inv_data.get('receipt_date', ''),
                received=inv_data.get('received', False),
                notes=inv_data.get('notes', ''),
            )
            db.session.add(inv)
            db.session.flush()
            for item in inv_data.get('items', []):
                pid = part_map.get(item.get('part_name'))
                db.session.add(InvoiceItem(
                    invoice_id=inv.id, part_id=pid,
                    quantity=item.get('quantity', 1),
                    unit_price=item.get('unit_price', 0),
                    total_price=item.get('total_price', 0),
                    notes=item.get('notes', ''),
                ))

        db.session.commit()
        log = BackupLog(action='import', filename=f.filename,
                        detail=f'auto-backup: {auto_fname}')
        db.session.add(log)
        db.session.commit()
        flash('بازیابی با موفقیت انجام شد. بکاپ خودکار قبل از بازیابی '
              'ذخیره شد.', 'success')
    except Exception as e:
        db.session.rollback()
        flash(f'خطا در بازیابی: {e}', 'error')
    return redirect(url_for('backup_page'))


@app.route('/backup/download/<filename>')
def backup_download(filename):
    fname = os.path.basename(filename)
    fpath = os.path.join(BACKUP_FOLDER, fname)
    if not os.path.exists(fpath):
        flash('فایل یافت نشد.', 'error')
        return redirect(url_for('backup_page'))
    return send_file(fpath, as_attachment=True, download_name=fname)


# ---------------------------------------------------------------------------
# شروع
# ---------------------------------------------------------------------------
with app.app_context():
    db.create_all()
    seed_db()


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
