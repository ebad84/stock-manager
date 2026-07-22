# -*- coding: utf-8 -*-
"""اپلیکیشن Flask مدیریت قطعات الکترونیکی.

اجرا:  python app.py  →  http://localhost:5000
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

from models import (Idea, IdeaPart, Part, Project, ProjectPart, Tag, db)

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


# ---------------------------------------------------------------------------
# فیلترهای template
# ---------------------------------------------------------------------------
@app.template_filter('full_image')
def full_image_filter(image_path):
    """مسیر عکس اصلی یا SVG پیش‌فرض."""
    return image_path or url_for('static', filename='img/no-image.svg')


@app.template_filter('thumbnail')
def thumbnail_filter(image_path):
    """مسیر thumbnail یا SVG پیش‌فرض."""
    if not image_path:
        return url_for('static', filename='img/no-image.svg')
    if image_path.endswith('.jpg'):
        return image_path[:-4] + '_thumb.jpg'
    return image_path


# ---------------------------------------------------------------------------
# کمکی‌های تصویر
# ---------------------------------------------------------------------------
def allowed_file(filename):
    return '.' in filename and \
        filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def save_image_from_pil(img):
    """ذخیرهٔ تصویر (حداکثر 800px) + thumbnail جداگانه (150x150).

    خروجی همیشه JPEG است تا مسیر thumbnail قابل‌اشتقاق باشد.
    """
    uid = uuid.uuid4().hex[:12]
    fname = f'{uid}.jpg'
    main_path = os.path.join(UPLOAD_FOLDER, fname)
    thumb_path = os.path.join(UPLOAD_FOLDER, f'{uid}_thumb.jpg')

    if img.mode in ('RGBA', 'P', 'LA'):
        img = img.convert('RGB')
    elif img.mode != 'RGB':
        img = img.convert('RGB')

    img.thumbnail((800, 800))
    img.save(main_path, 'JPEG', quality=85)

    thumb = img.copy()
    thumb.thumbnail((150, 150))
    thumb.save(thumb_path, 'JPEG', quality=80)

    return '/static/uploads/' + fname


def save_upload(file_storage):
    """ذخیرهٔ فایل آپلودشده؛ در صورت خطا None برمی‌گرداند."""
    if not file_storage or not file_storage.filename or \
            not allowed_file(file_storage.filename):
        return None
    try:
        img = Image.open(file_storage.stream)
        return save_image_from_pil(img)
    except Exception:
        return None


def extract_image_from_url(url):
    """استخراج عکس از یک لینک.

    ترتیب: لینک مستقیم عکس ← og:image ← twitter:image ← اولین <img>.
    """
    if not url:
        return None
    headers = {
        'User-Agent': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                       'AppleWebKit/537.36 (KHTML, like Gecko) '
                       'Chrome/120.0 Safari/537.36')
    }
    try:
        clean = url.lower().split('?')[0].split('#')[0]
        # ۱) لینک مستقیم به عکس
        if clean.endswith(IMAGE_EXTS):
            r = requests.get(url, headers=headers, timeout=15)
            r.raise_for_status()
            return save_image_from_pil(Image.open(io.BytesIO(r.content)))

        # ۲) واکشی صفحه و جست‌وجوی متاتگ‌ها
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


# ---------------------------------------------------------------------------
# Seed
# ---------------------------------------------------------------------------
def seed_db():
    """اگر دیتابیس خالی بود، تگ‌های پیش‌فرض را می‌سازد."""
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
        'total_items': db.session.query(func.sum(Part.quantity_total)).scalar() or 0,
        'active_projects': Project.query.filter_by(status='active').count(),
        'ideas': Idea.query.count(),
        'inventory_value': db.session.query(
            func.sum(Part.price * Part.quantity_total)).scalar() or 0.0,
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
        part = Part(
            name=name,
            description=request.form.get('description', ''),
            purchase_date=request.form.get('purchase_date', ''),
            price=request.form.get('price', type=float) or 0.0,
            quantity_total=request.form.get('quantity_total', type=int) or 0,
            link=request.form.get('link', ''),
            vendor=request.form.get('vendor', ''),
        )
        path = save_upload(request.files.get('image'))
        if path:
            part.image_path = path
        db.session.add(part)
        db.session.commit()
        for tid in request.form.getlist('tags'):
            tag = db.session.get(Tag, int(tid))
            if tag:
                part.tags.append(tag)
        db.session.commit()
        flash('قطعه با موفقیت اضافه شد.', 'success')
        return redirect(url_for('part_detail', id=part.id))
    tags = Tag.query.order_by(Tag.name).all()
    return render_template('parts/form.html', part=None, tags=tags)


@app.route('/parts/<int:id>')
def part_detail(id):
    part = Part.query.get_or_404(id)
    usages = ProjectPart.query.filter_by(part_id=id).all()
    return render_template('parts/detail.html', part=part, usages=usages)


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
        part.purchase_date = request.form.get('purchase_date', '')
        part.price = request.form.get('price', type=float) or 0.0
        part.quantity_total = request.form.get('quantity_total', type=int) or 0
        part.link = request.form.get('link', '')
        part.vendor = request.form.get('vendor', '')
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
    IdeaPart.query.filter_by(part_id=id).delete()
    db.session.delete(part)
    db.session.commit()
    flash('قطعه حذف شد.', 'success')
    return redirect(url_for('parts_list'))


@app.route('/parts/<int:id>/extract-image', methods=['POST'])
def part_extract_image(id):
    part = Part.query.get_or_404(id)
    url = request.form.get('url', '').strip() or part.link
    path = extract_image_from_url(url)
    if path:
        part.image_path = path
        db.session.commit()
        flash('تصویر با موفقیت استخراج و ذخیره شد.', 'success')
    else:
        flash('تصویر یافت نشد.', 'error')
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
    total_cost = sum((pp.part.price or 0) * pp.quantity_used
                     for pp in project_parts if pp.part)
    all_parts = Part.query.order_by(Part.name).all()
    return render_template('projects/detail.html', project=project,
                           project_parts=project_parts, total_cost=total_cost,
                           all_parts=all_parts)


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
    pp = ProjectPart.query.get_or_404(pp_id)
    if pp.project_id == id:
        db.session.delete(pp)
        db.session.commit()
        flash('قطعه از پروژه حذف شد.', 'success')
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
                cost += (ip.part.price or 0) * ip.quantity_needed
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
            estimated_price=part.price or 0.0, notes=notes,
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
                      status='active',
                      started_at=datetime.utcnow().strftime('%Y-%m-%d'))
    db.session.add(project)
    db.session.flush()  # گرفتن project.id
    added = 0
    for ip in idea.parts.all():
        if ip.part and ip.quantity_needed <= ip.part.quantity_free:
            db.session.add(ProjectPart(
                project_id=project.id, part_id=ip.part.id,
                quantity_used=ip.quantity_needed,
                date_assigned=datetime.utcnow().strftime('%Y-%m-%d'),
                notes=ip.notes,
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
