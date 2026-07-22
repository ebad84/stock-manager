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
import os
import uuid
from datetime import datetime
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from flask import (Flask, flash, redirect, render_template, request, url_for)
from PIL import Image
from sqlalchemy import func

from models import (Idea, IdeaPart, Part, Project, ProjectImage, ProjectPart,
                    Purchase, Tag, db)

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
    query = Part.query
    if q:
        like = f'%{q}%'
        query = query.filter(
            db.or_(Part.name.ilike(like), Part.description.ilike(like)))
    if tag_id:
        query = query.filter(Part.tags.any(Tag.id == tag_id))
    parts = query.order_by(Part.created_at.desc()).all()
    tags = Tag.query.order_by(Tag.name).all()
    return render_template('parts/list.html', parts=parts, tags=tags,
                           q=q, tag_id=tag_id)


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
    return render_template('parts/detail.html', part=part,
                           purchases=purchases, usages=usages)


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
# شروع
# ---------------------------------------------------------------------------
with app.app_context():
    db.create_all()
    seed_db()


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
