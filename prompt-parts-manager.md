# پرامپت ساخت اپلیکیشن مدیریت قطعات الکترونیکی (Flask)

> **فهرست نسخه‌ها:** این پرامپت حاصل سه فاز توسعه است:
> - **فاز ۱:** قطعات با تاریخچه خرید + سازمان‌ها + فاکتورها + تقویم شمسی
> - **فاز ۲:** پروژه‌های چندسازمانی + برگشت قطعه با حفظ تاریخچه
> - **فاز ۳:** پشتیبان‌گیری/بازیابی با حالت جایگزینی و بکاپ خودکار

---

## خلاصه

یک وب‌اپلیکیشن Flask برای مدیریت انبار قطعات الکترونیکی شخصی، با قابلیت‌های:
مدیریت قطعات با تاریخچه خرید چندتایی، سازمان‌های مختلف برای تفکیک موجودی، فاکتورهای خرید، پروژه‌ها با قابلیت مصرف/برگشت قطعه، ایده‌ها، برچسب‌گذاری، جستجو، پشتیبان‌گیری ZIP و بازیابی. تمام رابط کاربری به فارسی، RTL، با CSS خالص و تم sepia. از فریم‌ورک JS استفاده نمی‌شود (فقط Vanilla JS).

---

## ۱. ساختار پروژه

```
parts_manager/
├── app.py                    # اپلیکیشن اصلی Flask (~1560 خط)
├── models.py                 # مدل‌های SQLAlchemy (~240 خط)
├── parts.db                  # پایگاه داده SQLite
├── static/
│   ├── css/
│   │   └── style.css         # تم sepia، RTL، واکنش‌گرا (~660 خط)
│   └── js/
│       ├── jalaali.js        # کتابخانه تبدیل تاریخ جلالی↔میلادی (CDN jalaali-js)
│       ├── jalali-picker.js  # Placeholder (فایل ۱۷ بایتی)
│       └── marked.min.js     # رندر Markdown (کتابخانه لوکال)
├── templates/
│   ├── base.html             # قالب پایه با نویگیشن
│   ├── backup.html           # صفحه پشتیبان‌گیری و بازیابی
│   ├── ideas/
│   │   └── form.html         # فرم ایده (جدید/ویرایش)
│   ├── parts/
│   │   ├── detail.html       # جزئیات قطعه + تاریخچه خرید + موجودی سازمان‌ها + استفاده در پروژه‌ها
│   │   └── form.html         # فرم قطعه (جدید/ویرایش) + اولین خرید اختیاری
│   └── projects/
│       ├── complete.html     # صفحه اتمام پروژه با برگشت قطعات
│       ├── detail.html       # جزئیات پروژه + افزودن/برگشت/حذف قطعه + گالری تصاویر
│       └── form.html         # فرم پروژه با ویرایشگر Markdown و پیش‌نمایش زنده
└── backups/                  # پوشه پشتیبان‌های ذخیره‌شده
```

---

## ۲. وابستگی‌ها (Python)

```
flask
flask-sqlalchemy
beautifulsoup4
pillow
requests
```

فونت: **Vazirmatn** از Google Fonts (لینک CDN در base.html)

---

## ۳. معماری و نکات کلیدی

### الف) مسیر ذخیره‌سازی فایل‌ها
- دایرکتوری اصلی: `os.path.join(os.path.dirname(__file__), 'static/uploads/')`
- دایرکتوری پشتیبان: `os.path.join(os.path.dirname(__file__), 'backups/')`
- دایرکتوری موقت برای import: (یک پوشه موقت مجزا)
- تصاویر قطعات: `static/uploads/{uuid}.{ext}`
- تصاویر پروژه: `static/uploads/{uuid}.{ext}`
- تصاویر فاکتور: `static/uploads/{uuid}.{ext}`

### ب) نمایش تاریخ‌ها
- تمام تاریخ‌ها در فرم‌ها و نمایش به فرمت **شمسی (جلالی)** و با ارقام فارسی هستند
- تقویم شمسی سه‌نما: روز → ماه → سال
- فیلدهای تاریخ در Jinja2 با فیلترهای سفارشی `|jalali_date` و `|jalali_dt` نمایش داده می‌شوند
- توابع تبدیل در پایتون: از کتابخانه `jalaali-js` (جاوااسکریپت) برای فرانت استفاده می‌شود؛ در پایتون خودمان تابع تبدیل داریم

### ج) قیمت‌ها
- تمام قیمت‌ها با فیلتر سفارشی `|money` نمایش داده می‌شوند که عدد را با کاما جدا می‌کند
- فیلد `total_price` به‌صورت خودکار از `quantity × unit_price` محاسبه می‌شود ولی کاربر می‌تواند دستی تغییر دهد (برای تخفیف و…)

### د) دوجهتی (Bidi)
- توضیحات قطعات، پروژه‌ها و فاکتورها با ویژگی `dir="auto"` در HTML نمایش داده می‌شوند
- متن فارسی `dir="rtl"` و انگلیسی `dir="ltr"` به‌صورت خودکار تنظیم می‌شود

### ه) مدیریت خطا
- خطاها با `abort(404)` برای آیتم‌های نامعتبر
- پیام‌ها با `flash(message, 'success'|'error')`
- Toast-like در بالای صفحه با کلاس‌های `.flash-success` و `.flash-error`
- انیمیشن محو خودکار فلش پیام‌ها بعد از ۵ ثانیه

### و) امنیت
- نام فایل‌های آپلودی با uuid تصادفی ذخیره می‌شوند
- مسیر فایل‌های قابل دانلود با `os.path.basename` ایمن شده
- تأییدیه (`confirm`) در سمت کاربر برای حذف‌ها

---

## ۴. مدل‌های دیتابیس (models.py)

### ۴.۱. Part (قطعه الکترونیکی)
```python
class Part(db.Model):
    id                # Integer, PK
    name              # String(200), not null
    description       # Text, nullable
    image_path        # String(500), nullable
    created_at        # DateTime, default=utcnow
    # Relationships:
    tags              # Many-to-Many with Tag via part_tag table
    purchases         # One-to-Many → Purchase
    # Properties (محاسبه‌شده از Purchases):
    - quantity_total      # sum of purchase.quantity
    - quantity_in_use     # sum of active ProjectPart.quantity_active
    - quantity_free       # quantity_total - quantity_in_use
    - total_cost          # sum of purchase.total_price (تمام خریدها)
    - avg_price           # total_cost / quantity_total (اگر quantity_total > 0)
```

### ۴.۲. Purchase (خرید یک قطعه)
```python
class Purchase(db.Model):
    id                # Integer, PK
    part_id           # FK → Part
    organization_id   # FK → Organization (nullable — برای قطعات شخصی null می‌شود)
    quantity          # Integer
    unit_price        # Float
    total_price       # Float (quantity × unit_price — قابل ویرایش دستی)
    vendor            # String(200), nullable — فروشنده/منبع خرید
    link              # String(500), nullable — لینک خرید
    purchase_date     # String(20), nullable — تاریخ شمسی
    notes             # Text, nullable — توضیحات خرید
    created_at        # DateTime
```

**نکته بسیار مهم:** در نسخه فعلی، تمام موجودی قطعات از روی Purchaseها محاسبه می‌شود. Part دیگر فیلد quantity/price ندارد.

### ۴.۳. Tag (برچسب)
```python
class Tag(db.Model):
    id                # Integer, PK
    name              # String(50), unique
    color             # String(20), default '#8b5e3c' — کد رنگ برای نمایش
```
رابطه Many-to-Many با Part از طریق `part_tag` (جدول میانی).

### ۴.۴. Organization (سازمان)
```python
class Organization(db.Model):
    id                # Integer, PK
    name              # String(100), unique
    is_self           # Boolean, default=False — آیا سازمان «خودم» است؟
    is_supplier       # Boolean, default=False — برای نسخه‌های آینده
```
- یک سازمان پیش‌فرض با `is_self=True` به نام «قطعات شخصی من» هنگام شروع ایجاد می‌شود
- هر Purchase می‌تواند به یک سازمان تعلق داشته باشد (اگر organization_id نال باشد، خرید شخصی محسوب می‌شود)
- خریدها (Purchase) معمولاً به سازمان «خودم» تعلق دارند
- فاکتورها به سازمان‌های دیگر (غیر شخصی) تعلق دارند

### ۴.۵. Invoice (فاکتور خرید)
```python
class Invoice(db.Model):
    id                # Integer, PK
    organization_id   # FK → Organization
    invoice_date      # String(20), nullable — تاریخ فاکتور
    cost_date         # String(20), nullable — تاریخ هزینه
    receipt_date      # String(20), nullable — تاریخ دریافت
    received          # Boolean, default=False — آیا کالا دریافت شده؟
    notes             # Text, nullable
    invoice_image_path # String(500), nullable — تصویر فاکتور
    receipt_image_path # String(500), nullable — تصویر رسید
    created_at        # DateTime
    # Relationship:
    items             # One-to-Many → InvoiceItem
```

### ۴.۶. InvoiceItem (آیتم فاکتور)
```python
class InvoiceItem(db.Model):
    id
    invoice_id        # FK → Invoice
    part_id           # FK → Part
    quantity          # Integer
    unit_price        # Float
    total_price       # Float
    notes             # Text, nullable
```

### ۴.۷. Project (پروژه)
```python
class Project(db.Model):
    id                # Integer, PK
    name              # String(200)
    description       # Text, nullable — **فرمت Markdown** (با پیش‌نمایش زنده)
    status            # String(20), default='active' — ['active','paused','completed']
    started_at        # String(20), nullable — تاریخ شروع شمسی
    completed_at      # String(20), nullable — تاریخ اتمام شمسی
    image_path        # String(500), nullable — تصویر داکیومنت (اکنون در ProjectImage استفاده می‌شود)
    created_at        # DateTime
    # Relationships:
    parts             # One-to-Many → ProjectPart
    images            # One-to-Many → ProjectImage (گالری تصاویر)
```

### ۴.۸. ProjectPart (قطعه مصرفی در پروژه)
```python
class ProjectPart(db.Model):
    id
    project_id        # FK → Project
    part_id           # FK → Part
    organization_id   # FK → Organization — مشخص می‌کند قطعه از کدام سازمان برداشته شده
    quantity_used     # Integer — تعداد مصرفی
    quantity_returned # Integer, default=0 — تعداد برگشت‌داده‌شده
    date_assigned     # String(20), nullable
    notes             # Text, nullable
    # Property:
    - quantity_active # quantity_used - quantity_returned (تعداد still در پروژه)
```

**منطق برگشت قطعه:** وقتی کاربر برگشت می‌دهد، `quantity_returned` زیاد می‌شود، `quantity_active` کاهش می‌یابد، ولی رکورد ProjectPart **حذف نمی‌شود** — تاریخچه باقی می‌ماند.

### ۴.۹. ProjectImage (تصاویر داکیومنت پروژه)
```python
class ProjectImage(db.Model):
    id
    project_id        # FK → Project
    image_path        # String(500)
    caption           # String(300), nullable
```

### ۴.۱۰. Idea (ایده)
```python
class Idea(db.Model):
    id
    title             # String(200)
    description       # Text, nullable
    links             # Text, nullable
    tags              # String(500), nullable — رشته ساده، نه رابطه
    status            # String(20), default='pending' — ['pending','active','done','cancelled']
    converted_to_project_id # Integer, nullable — FK به Project که این ایده به آن تبدیل شد
    created_at        # DateTime
```

### ۴.۱۱. IdeaPart (قطعات موردنیاز ایده) — تعریف شده ولی ممکن است در UI فعلی استفاده نشود
```python
class IdeaPart(db.Model):
    id
    idea_id           # FK → Idea
    part_id           # FK → Part (nullable)
    part_name_manual  # String(200), nullable — نام دستی اگر قطعه در سیستم نباشد
    quantity          # Integer
    notes             # Text, nullable
```

### ۴.۱۲. BackupLog (تاریخچه پشتیبان‌گیری)
```python
class BackupLog(db.Model):
    id
    action            # String(20) — 'export' یا 'import'
    filename          # String(300)
    detail            # Text
    created_at        # DateTime
```

---

## ۵. مسیرها و منطق (Routes در app.py)

### ۵.۱. Seed اولیه
```python
def seed_db():
    # ایجاد سازمان «قطعات شخصی من» با is_self=True اگر不存在
    # ایجاد ۷ تگ پیش‌فرض با رنگ‌های مشخص:
    #   میکروکنترلر (#5b6af5), سنسور (#2e7d32), ماژول ارتباطی (#7b1fa2),
    #   قطعه جانبی (#e65100), مقاومت/خازن (#546e7a), نمایشگر (#00838f),
    #   برق/منبع تغذیه (#f57f17)
```

### ۵.۲. صفحه اصلی — داشبورد
**`GET /`** → `dashboard()`
- آمار نمایش داده شود:
  - انواع قطعات (Part.query.count())
  - کل آیتم‌ها (sum quantity از Purchase)
  - پروژه‌های فعال
  - ایده‌ها
  - ارزش موجودی (sum total_price خریدها)
- ۷ پروژه و ایده آخر
- ۵ خرید آخر

### ۵.۳. قطعات (Parts)

#### لیست قطعات
**`GET /parts`** → `parts_list()`
- جستجو با پارامتر `q` در name و description (متن‌باز با LIKE)
- فیلتر بر اساس تگ (`tag_id`)
- فیلتر بر اساس سازمان (`organization_id`) — موجودی آن سازمان

#### قطعه جدید
**`GET /parts/new`** → `part_new_form()` — فرم خالی
**`POST /parts/new`** → `part_new()`
- اعتبارسنجی نام (الزامی)
- پردازش تگ‌های انتخاب‌شده (ID تگ‌ها)
- آپلود عکس → ذخیره در `static/uploads/uuid.ext`
- اگر فیلدهای خرید اول پر شده بود، یک Purchase ایجاد کند
- **نکته:** اولین خرید در فرم قطعه جدید نشان داده می‌شود، در فرم ویرایش نه

#### جزئیات قطعه
**`GET /parts/<id>`** → `part_detail(id)`
- نمایش: نام، توضیحات، تگ‌ها، عکس، دکمه استخراج تصویر از لینک
- **موجودی به تفکیک سازمان** (org_stock از تابع `calc_org_stock_part`)
- **تاریخچه خریدها** (همه Purchaseهای این قطعه)
- **استفاده در پروژه‌ها** (همه ProjectPartهای این قطعه)

#### ویرایش قطعه
**`GET /parts/<id>/edit`** → `part_edit_form(id)`
**`POST /parts/<id>/edit`** → `part_edit(id)`

#### حذف قطعه
**`POST /parts/<id>/delete`**
- Cascade: تمام Purchaseها، ProjectPartها، InvoiceItemها حذف می‌شوند
- عکس از روی دیسک حذف شود

#### افزودن خرید به قطعه
**`POST /parts/<id>/add-purchase`** → `part_add_purchase(id)`
- organization_id = همان organization_id که از فرم می‌آید (حالا یا null برای شخصی)
- total_price = quantity × unit_price (محاسبه پیش‌فرض)

#### حذف خرید
**`POST /parts/<id>/delete-purchase/<pid>`**

#### استخراج عکس از لینک
**`POST /parts/<id>/extract-image`** → `part_extract_image(id)`
- با requests و BeautifulSoup تصویر را از لینک دانلود کند
- اگر لینک خالی بود، `link` آخرین Purchase را استفاده کند
- عکس را به `static/uploads/` ذخیره و `image_path` قطعه را به‌روز کند

### ۵.۴. تگ‌ها (Tags)

**`GET /tags`** — لیست همه تگ‌ها
**`POST /tags/create`** — ایجاد تگ جدید (فرم با name + color, استفاده از color picker)
**`POST /tags/<id>/delete`** — حذف تگ

### ۵.۵. سازمان‌ها (Organizations)

**`GET /organizations`** — لیست سازمان‌ها با موجودی هر سازمان (مجموع Purchase.quantity به‌ازای organization_id)
**`POST /organizations/new`** — ایجاد سازمان جدید (تکرار نام ممنوع)
**`POST /organizations/<id>/edit`** — ویرایش نام سازمان
**`POST /organizations/<id>/delete`** — حذف سازمان (سازمان شخصی قابل حذف نیست؛ اگر فاکتور دارد هم قابل حذف نیست؛ قبل از حذف، Purchaseهای آن null و ProjectPartهای آن null شود)

### ۵.۶. فاکتورها (Invoices)

**`GET /invoices`** — لیست فاکتورها
**`GET /invoices/new`** — فرم فاکتور جدید (با انتخاب سازمان)
**`POST /invoices/new`** — ایجاد فاکتور با آیتم‌های متعدد
**`GET /invoices/<id>`** — جزئیات فاکتور
**`GET /invoices/<id>/edit`** — فرم ویرایش
**`POST /invoices/<id>/edit`** — ذخیره ویرایش (با قابلیت اضافه/حذف آیتم)
**`POST /invoices/<id>/delete`** — حذف فاکتور (با عکس‌ها)

**نکته پیاده‌سازی آیتم‌های فاکتور در فرم:**
- در فرم فاکتور، آیتم‌ها داینامیک با JS اضافه/حذف می‌شوند
- هر آیتم: قطعه (select), تعداد, قیمت تک, قیمت کل (خودکار با JS), یادداشت
- ساختار name در POST: `part_id_0`, `quantity_0`, … و `part_id_1` …
- در سمت سرور، شمارنده را تا وقتی ادامه دهید که `request.form.get(f'part_id_{i}')` وجود دارد

### ۵.۷. پروژه‌ها (Projects)

#### لیست پروژه‌ها
**`GET /projects`** — لیست با فیلتر وضعیت

#### پروژه جدید
**`GET /projects/new`** → فرم با **ویرایشگر Markdown + پیش‌نمایش زنده**
**`POST /projects/new`** → ایجاد

#### جزئیات پروژه
**`GET /projects/<id>`** → `project_detail(id)`
- نمایش توضیحات پروژه با رندر Markdown
- آمار: تعداد اقلام، هزینه تخمینی
- فرم افزودن قطعه: انتخاب قطعه + انتخاب سازمان مبدأ + تعداد + تاریخ + یادداشت
- جدول قطعات پروژه: [قطعه | سازمان | استفاده | برگشته | فعال | تاریخ | یادداشت | برگشت به انبار | حذف]
- گالری تصاویر داکیومنت (grid با caption)

#### ویرایش پروژه
**`GET /projects/<id>/edit`**
**`POST /projects/<id>/edit`**

#### حذف پروژه
**`POST /projects/<id>/delete`**
- Cascade: ProjectPart و ProjectImage حذف
- `converted_to_project_id` در Ideaها null شود

#### افزودن قطعه به پروژه
**`POST /projects/<id>/add-part`**
- دریافت: part_id, organization_id, quantity_used, date_assigned, notes
- بررسی اینکه در سازمان انتخاب‌شده موجودی کافی هست (`Part.free_for_org(org_id) >= quantity_used`)

#### برگشت قطعه از پروژه به انبار
**`POST /projects/<id>/return-part/<pp_id>`**
- دریافت: quantity_return
- `pp.quantity_returned += quantity_return`
- `pp.quantity_active` (property) خودکار کاهش می‌یابد
- **رکورد حذف نمی‌شود** — تاریخچه باقی می‌ماند

#### حذف کامل قطعه از پروژه
**`POST /projects/<id>/remove-part/<pp_id>`**
- برای اصلاح اشتباه — رکورد به‌کلی حذف می‌شود

#### اتمام پروژه
**`GET /projects/<id>/complete`** → فرم با جدول قطعات و فیلدهای برگشت
**`POST /projects/<id>/complete`**
- status = 'completed', completed_at = تاریخ داده‌شده
- برای هر قطعه که `return_<pp_id>` > 0 دارد، برگشت انجام شود
- قطعات با برگشت صفر در پروژه می‌مانند (به‌عنوان مصرف‌شده)

#### افزودن تصویر به پروژه
**`POST /projects/<id>/add-image`** (enctype=multipart/form-data)
- آپلود تصویر با caption اختیاری

#### حذف تصویر پروژه
**`POST /projects/<id>/remove-image/<img_id>`**

### ۵.۸. ایده‌ها (Ideas)

**`GET /ideas`** — لیست
**`GET /ideas/new`** — فرم ساده (title + description)
**`POST /ideas/new`** — ایجاد
**`GET /ideas/<id>`** — جزئیات (با دکمه تبدیل به پروژه)
**`GET /ideas/<id>/edit`** — ویرایش
**`POST /ideas/<id>/edit`** — ذخیره
**`POST /ideas/<id>/delete`** — حذف
**`POST /ideas/<id>/convert`** → `idea_convert(id)`
- یک Project جدید با نام ایده بسازد، description = idea.description
- `idea.converted_to_project_id = project.id`
- ریدایرکت به پروژه جدید

### ۵.۹. پشتیبان (Backup)

#### صفحه پشتیبان
**`GET /backup`** → `backup_page()`
- دو کارت: خروجی (Export) و ورود (Import)
- تاریخچه پشتیبان‌ها (لیست BackupLog)

#### خروجی (Export)
**`POST /backup/export`**
- دریافت چک‌باکس‌های انتخاب‌شده: parts, projects, ideas, images
- ساخت یک ZIP حاوی `data.json` و پوشه `images/`
- ساختار JSON:
```json
{
  "version": 1,
  "exported_at": "1405/05/01 22:46:03",
  "parts": [ { "name": "...", "description": "...", "tags": [...],
               "purchases": [ { "quantity": 2, "unit_price": ... } ] } ],
  "projects": [ { "name": "...", "status": "active", "description": "...",
                  "parts": [...], "images": [...] } ],
  "ideas": [ { "title": "...", "description": "..." } ],
  "invoices": [ { "organization_name": "...", "items": [...] } ]
}
```
- تصاویر انتخابی با نام فایل اصلی (بدون مسیر) داخل پوشه `images/` ZIP شوند
- نام فایل: `parts-backup-{jalali_date}-{jalali_time}.zip`
- ثبت در BackupLog با action='export'
- Return as `send_file` (download)

#### ورود (Import) — حالت جایگزینی کامل
**`POST /backup/import`** (enctype=multipart/form-data)
1. ZIP آپلودی را در یک فایل موقت ذخیره کند
2. JSON داخل ZIP را بخواند
3. **بکاپ خودکار** از داده‌های فعلی بگیرد (با `_auto_backup()`)
4. همه داده‌های فعلی را پاک کند (`_wipe_selected`)
5. تصاویر ZIP را استخراج کند (`_extract_images_from_zip`)
6. داده‌ها را بازسازی کند (`perform_import`)
7. ثبت در BackupLog با action='import'
8. بکاپ خودکار در تاریخچه نمایش داده شود و قابل دانلود باشد

#### دانلود فایل پشتیبان از تاریخچه
**`GET /backup/download/<filename>`** → `backup_download(filename)`

---

## ۶. توابع کمکی (Helper Functions)

### ۶.۱. `gregorian_to_jalali(gy, gm, gd)` → `(jy, jm, jd)`
پیاده‌سازی دستی الگوریتم تبدیل تاریخ میلادی به شمسی (بدون کتابخانه خارجی). از فرمول‌های استاندارد استفاده شده.

### ۶.۲. `jalali_to_gregorian(jy, jm, jd)` → `(gy, gm, gd)`
تبدیل برعکس. برای ذخیره در دیتابیس همه تاریخ‌ها به فرمت شمسی (string) هستند.

### ۶.۳. فیلترهای Jinja2
```python
@app.template_filter('jalali_date')
def jalali_date_filter(dt):  # datetime → "۱۴۰۵/۰۴/۳۱"
    # سال/ماه/روز شمسی + ارقام فارسی (translate digits)

@app.template_filter('jalali_dt')
def jalali_dt_filter(dt):  # datetime → "۱۴۰۵/۰۴/۳۱ ۲۲:۴۶"

@app.template_filter('money')
def money_filter(n):  # float/int → "۱۲۵,۰۰۰"

@app.template_filter('full_image')
def full_image_filter(path):  # "uploads/uuid.jpg" → "/static/uploads/uuid.jpg"

@app.template_filter('thumbnail')
def thumbnail_filter(path):  # تصویر را با Pillow به ۲۰۰px thumbnail کند (یا full_image برگرداند)
```

### ۶.۴. `_auto_backup()` → filename
بکاپ کامل خودکار (با تصاویر) از کل داده‌ها، ذخیره در `backups/auto-backup-{date}-{time}.zip`. در import قبل از جایگزینی فراخوانی می‌شود.

### ۶.۵. `_wipe_selected(selected)` — پاک کردن داده‌ها
ترتیب حذف: ProjectImage, ProjectPart, Project, IdeaPart, Idea, InvoiceItem, Invoice, Purchase, Part, Tag, BackupLog

### ۶.۶. `_stats_summary(stats)` → string
خلاصه‌ای از تعداد قطعات، پروژه‌ها، ایده‌ها و فاکتورهای import شده.

### ۶.۷. `calc_org_stock_part(part_id)` → List[(Organization, quantity)]
موجودی یک قطعه را به تفکیک سازمان (از Purchaseها) محاسبه می‌کند.

---

## ۷. قالب‌ها (Templates) — جزئیات

### ۷.۱. `base.html` (تم اصلی)
```html
<!DOCTYPE html>
<html lang="fa" dir="rtl">
```
- **Navbar** با لینک‌های: داشبورد, قطعات, سازمان‌ها, فاکتورها, تگ‌ها, پروژه‌ها, ایده‌ها, پشتیبان
- هایلایت خودکار لینک فعال با `request.endpoint.startswith()`
- فلش پیغام‌ها (با انیمیشن محو بعد از ۵ ثانیه — JS)
- Footer در پایین
- اسکریپت‌های عمومی:
  - `autoTotal(qtyId, unitId, totalId)`: محاسبه خودکار قیمت کل
  - `previewImage(input, previewId)`: پیش‌نمایش عکس قبل از آپلود
- لینک به: style.css, jalaali.js, jalali-picker.js

### ۷.۲. `parts/detail.html` (جزئیات قطعه)
- تصویر قطعه + دکمه استخراج تصویر از لینک
- **Summary box** با ۵ آیتم: تعداد کل, آزاد, در استفاده, ارزش کل, قیمت میانگین
- **جدول موجودی به تفکیک سازمان** (حلقه روی org_stock)
- **فرم افزودن خرید** با ۴ ردیف دوتایی شامل: تاریخ (class=jdate), تعداد, قیمت تک, قیمت کل (autoTotal), فروشنده, لینک, توضیحات
- **جدول تاریخچه خرید** با دکمه حذف هر خرید
- **جدول استفاده در پروژه‌ها** با وضعیت فعال

### ۷.۳. `parts/form.html` (فرم قطعه)
- فیلدهای: نام, توضیحات, تگ‌ها (checkbox-grid), آپلود عکس (با preview)
- در حالت ایجاد (not part): **فیلدهای اولین خرید** داخل یک fieldset با legend «اولین خرید (اختیاری)»
  - ردیف‌های دوتایی: تاریخ + تعداد, قیمت تک + قیمت کل (autoTotal), فروشنده + لینک, توضیحات
  - autoTotal در onChange هر دو فیلد quantity و unit_price

### ۷.۴. `projects/detail.html` (جزئیات پروژه)
- وضعیت (active/completed/paused) با badge رنگی
- توضیحات پروژه با **رندر Markdown** (marked.parse در JS)
- **فرم افزودن قطعه:** انتخاب قطعه + سازمان + تعداد + تاریخ (jdate) + یادداشت
- **جدول قطعات پروژه** با ستون‌های عملیات: برگشت (با input تعداد, دکمه برگشت) و حذف
- **گالری تصاویر** (grid auto-fill, caption, thumbnail, لینک به تصویر بزرگ)

### ۷.۵. `projects/form.html` (فرم پروژه)
- فیلدهای: نام, توضیحات (با **ویرایشگر Markdown دوپانِه**), وضعیت (select), تاریخ شروع و اتمام (jdate)
- ویرایشگر Markdown:
  - دو پنل کنار هم: چپ ویرایشگر `<textarea>`, راست `<div id="md-preview">`
  - `oninput="renderMdPreview()"` برای پیش‌نمایش زنده
  - from marked library (marked.min.js)

### ۷.۶. `projects/complete.html` (اتمام پروژه)
- توضیح: «پروژه را تمام‌شده علامت بزنید. برای هر قطعه مشخص کنید چه تعدادی به انبار برگردد.»
- تاریخ اتمام (jdate با data-today)
- جدول قطعات با input تعداد برگشت (max = quantity_active)
- دکمه تأیید با confirm

### ۷.۷. `backup.html` (پشتیبان)
- دو کارت:
  - **خروجی:** چک‌باکس‌های قطعات, پروژه‌ها, ایده‌ها, تصاویر + دکمه دانلود
  - **ورود:** file input (.zip) + دکمه با confirm (هشدار جایگزینی کامل + بکاپ خودکار)
- **تاریخچه:** جدول BackupLog با type badge (خروجی/ورودی), filename, detail, تاریخ شمسی, دکمه دانلود برای exportها

### ۷.۸. `ideas/form.html` (فرم ایده)
- ساده: title + description + دکمه ذخیره

---

## ۸. استایل (CSS) — جزئیات

### ۸.۱. متغیرهای تم Sepia
```css
:root {
  --bg: #f5f0e8;           /* بژ روشن — پس‌زمینه */
  --card-bg: #faf7f2;      /* کرم — کارت‌ها */
  --border: #c8b89a;       /* قهوه‌ای روشن — حاشیه */
  --text: #3d2b1f;         /* قهوه‌ای تیره — متن */
  --text-muted: #7a6050;   /* قهوه‌ای ملایم */
  --accent: #8b5e3c;       /* قهوه‌ای متوسط — رنگ اصلی */
  --accent-hover: #6b4a2e; /* تیره‌تر برای hover */
  --accent-soft: #d4a96a;  /* طلایی */
  --danger: #c0392b;
  --success: #2e7d32;
  --warning: #e65100;
  --th-bg: #ede5d4;        /* هدر جدول */
}
```

### ۸.۲. کلاس‌های اصلی
- `.container` — max-width 1100px, margin auto
- `.page-head` — flex with space-between برای عنوان + دکمه‌ها
- `.stat-grid` — grid auto-fill minmax(160px, 1fr) برای داشبورد
- `.stat-card` — کارت آمار با `.num` (۱.۸rem) و `.label`
- `.two-col` — 2-column grid (1-column در موبایل)
- `.btn` / `.btn-danger` / `.btn-success` / `.btn-outline` / `.btn-small`
- `.card` — border, border-radius, padding, margin
- `table` — full-width, striped rows
- `.form-group` / `.form-row` (2-col grid در فرم‌ها)
- `.checkbox-grid` — auto-fill grid برای تگ‌ها
- `.badge` — برچسب‌های کوچک رنگی (برای تگ‌ها)
- `.empty` — متن «هنوز چیزی وجود ندارد» در جای خالی
- `.summary-box` — grid با ۵ آیتم برای خلاصه قطعه
- `.detail-grid` — 2-column با تصویر و اطلاعات
- `.flash-success` / `.flash-error` — پیام‌های فلش با padding و border-radius
- `.md-editor` — دو پنل کنار هم برای ویرایشگر Markdown
- `.inline-form` — flexbox برای فرم درون جدول

### ۸.۳. Jalali picker استایل اختصاصی
- `.jpicker-modal` با z-index بالا
- `.jpicker-header` با دکمه‌های قبلی/بعدی و عنوان
- `.jpicker-day` با hover, today, selected, outside state
- `.jpicker-month-grid`, `.jpicker-year-grid` — 3-column grids
- ابعاد: عرض ۳۲۰px, ارتفاع روز ۳۶px

### ۸.۴. واکنش‌گرایی
- `.two-col`, `.form-row`, `.checkbox-grid` → یک ستون در max-width 600-720px
- `.table-wrap` با overflow-x auto
- تصاویر max-width:100% با height:auto

### ۸.۵. انیمیشن‌ها
- Flash messages: بعد از ۵ ثانیه opacity→0 و display:none (با JS و setTimeout)
- Hover transitions روی buttons و rows

---

## ۹. جاوااسکریپت (Vanilla JS)

### ۹.۱. توابع عمومی (در base.html)
```javascript
function autoTotal(qtyId, unitId, totalId) {
    // qty × unit_price → total (قابل ویرایش دستی)
    var q = parseFloat(document.getElementById(qtyId).value) || 0;
    var u = parseFloat(document.getElementById(unitId).value) || 0;
    document.getElementById(totalId).value = q * u > 0 ? Math.round(q * u) : '';
}

function previewImage(input, previewId) {
    // FileReader → داده-url → نمایش img
    var preview = document.getElementById(previewId);
    if (input.files && input.files[0]) {
        var reader = new FileReader();
        reader.onload = function(e) {
            preview.src = e.target.result;
            preview.style.display = 'block';
        };
        reader.readAsDataURL(input.files[0]);
    }
}
```

### ۹.۲. Markdown Preview (در projects/form.html)
```javascript
function renderMdPreview() {
    var src = document.getElementById('description').value;
    var prev = document.getElementById('md-preview');
    if (window.marked && marked.parse) {
        prev.innerHTML = src.trim()
            ? marked.parse(src)
            : '<span class="muted">هم‌زمان با تایپ، پیش‌نمایش اینجا نمایش داده می‌شود…</span>';
    }
}
```
و `oninput="renderMdPreview()"` روی textarea.

### ۹.۳. Markdown Viewer (در projects/detail.html)
```javascript
// در DOMContentLoaded یا بلافاصله بعد از لود marked:
(function() {
    var el = document.getElementById('project-desc');
    if (el && window.marked && marked.parse) {
        el.innerHTML = marked.parse(el.textContent);
    }
})();
```

### ۹.۴. Auto-hide Flash Messages
```javascript
// بعد از ۵ ثانیه، فلش پیغام‌ها محو شوند
setTimeout(function() {
    document.querySelectorAll('.flash-success, .flash-error').forEach(function(el) {
        el.style.transition = 'opacity .5s';
        el.style.opacity = '0';
        setTimeout(function() { el.style.display = 'none'; }, 500);
    });
}, 5000);
```

### ۹.۵. Jalali Date Picker
یک کامپوننت مستقل جاوااسکریپتی که:
- روی `<input class="jdate">` فعال شود
- با کلیک روی input، یک modal با سه نمای Day/Month/Year باز کند
- دکمه‌های قبلی/بعدی در هدر
- نمایش اعداد به فارسی (با تابع `toPersianDigits`)
- مقدار انتخاب‌شده را با فرمت `۱۴۰۵/۰۴/۳۱` در input بنویسد
- اسکرول بین ماه‌ها و سال‌ها با دکمه‌های < و >
- هایلایت روز جاری
- فونت و استایل هماهنگ با تم sepia

**فایل `jalaali.js`:** کتابخانه کامل jalaali-js از npm که توابع toJalaali, toGregorian, jalaaliMonthLength, j2d, d2j, g2d, d2g و… را экспорт می‌کند (براوسری/CommonJS).

**فایل `jalali-picker.js`:** در حال حاضر placeholder است (یک خط `/* placeholder */`) — باید با پیاده‌سازی کامل date picker جایگزین شود.

---

## ۱۰. نکات پیاده‌سازی دقیق

### ۱۰.۱. موجودی به تفکیک سازمان
تابع `calc_org_stock_part(part_id)`:
```python
def calc_org_stock_part(part_id):
    # برای هر سازمان، مجموع quantity از Purchaseهایی که:
    # part_id = part_id AND (organization_id = org.id OR organization_id IS NULL)
    # منهای quantity در ProjectPartهای فعال آن سازمان
    orgs = Organization.query.all()
    result = []
    for org in orgs:
        total = db.session.query(func.coalesce(func.sum(Purchase.quantity), 0))\
            .filter(Purchase.part_id == part_id,
                    Purchase.organization_id == org.id).scalar()
        used = db.session.query(func.coalesce(func.sum(ProjectPart.quantity_active), 0))\
            .filter(ProjectPart.part_id == part_id,
                    ProjectPart.organization_id == org.id).scalar()
        result.append((org, total - used))
    return result
```

### ۱۰.۲. بررسی موجودی کافی قبل از افزودن به پروژه
متد `Part.free_for_org(org_id)`:
- مجموع Purchase.quantity برای این part و org
- منهای مجموع ProjectPart.quantity_active برای این part و org

### ۱۰.۳. تصاویر
- همه تصاویر در `static/uploads/` با نام uuid ذخیره می‌شوند
- تگ `<img>` از `url_for('static', filename=...)` استفاده کند
- فیلتر `full_image`: مسیر کوتاه `uploads/uuid.jpg` را به `/static/uploads/uuid.jpg` تبدیل کند
- فیلتر `thumbnail`: با Pillow یک thumbnail ۲۰۰px بسازد و در `static/uploads/thumbs/` ذخیره کند

### ۱۰.۴. پشتیبان — ساختار ZIP
```
مثال: parts-backup-1405-05-01-22-46-03.zip
├── data.json
└── images/
    ├── abc123.jpg
    ├── def456.png
    └── ...
```

**data.json:**
```json
{
  "version": 1,
  "exported_at": "1405/05/01 22:46:03",
  "parts": [ /* هر بخش فقط فیلدهای ضروری */ ],
  "projects": [],
  "ideas": [],
  "invoices": [],
  "organizations": []
}
```

### ۱۰.۵. پشتیبان — import
1. ZIP را باز کن
2. `data.json` را بار کن
3. بکاپ خودکار از وضعیت فعلی
4. تمام دیتابیس را خالی کن (با رعایت ترتیب FKها)
5. تصاویر ZIP را به `static/uploads/` استخراج کن
6. Organizations → Parts → Purchases → Tags → Projects → ProjectParts → Ideas → Invoices → InvoiceItems بساز
7. BackupLog ثبت کن

### ۱۰.۶. تگ‌های پیش‌فرض
```python
DEFAULT_TAGS = [
    ('میکروکنترلر', '#5b6af5'),
    ('سنسور', '#2e7d32'),
    ('ماژول ارتباطی', '#7b1fa2'),
    ('قطعه جانبی', '#e65100'),
    ('مقاومت/خازن', '#546e7a'),
    ('نمایشگر', '#00838f'),
    ('برق/منبع تغذیه', '#f57f17'),
]
```

### ۱۰.۷. عدد نویسی فارسی
```python
PERSIAN_DIGITS = str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹')

def to_persian_digits(s):
    return str(s).translate(PERSIAN_DIGITS)
```

---

## ۱۱. خطاهای رایج و راه‌حل‌ها

1. **`os.environ['DATABASE_URL']` در تست:** متغیر محیطی را قبل از import app تنظیم کن
2. **بازنشانی دیتابیس:** `parts.db` را حذف کن تا جدول‌ها با ساختار جدید ساخته شوند
3. **عدم تطابق نسخه فایل‌ها:** هنگام آپدیت، ممکن است نیاز به drop all tables باشد
4. **تصاویر پس از import نمایش داده نمی‌شوند:** مطمئن شو فیلتر `full_image` مسیر درست را تولید می‌کند
5. **موجودی منفی:** اگر کاربر بیشتر از موجودی به پروژه اضافه کند، خطا نمایش بده

---

## ۱۲. دستور اجرا

```bash
pip install flask flask-sqlalchemy beautifulsoup4 pillow requests
cd parts_manager
python app.py
# → http://localhost:5000
```

اگر `parts.db` قدیمی موجود است، آن را حذف کنید تا دیتابیس با ساختار جدید ساخته شود.

---

## جمع‌بندی

این پروژه یک اپلیکیشن کامل انبارداری قطعات الکترونیکی است با سه فاز اصلی:
1. **فاز ۱ (هسته):** قطعات با تاریخچه خرید چندتایی، سازمان‌ها، فاکتورها، تگ‌ها، تقویم شمسی
2. **فاز ۲ (پروژه‌ها):** پروژه‌های چندسازمانی با قابلیت مصرف/برگشت قطعه و گالری تصاویر
3. **فاز ۳ (پشتیبان):** خروجی ZIP انتخابی با JSON+تصاویر، ورود جایگزینی کامل با بکاپ خودکار و تاریخچه

تکنولوژی: Flask + SQLAlchemy + SQLite + HTML/CSS خالص (تم sepia) + Vanilla JS + Markdown
زبان interface: صددرصد فارسی با پشتیبانی RTL و اعداد فارسی
