import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, fileToDataUrl } from '../api';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import type {
  ExtractedProductDTO,
  OrganizationSummary,
  PartAttachment,
  PartDetailDTO,
  TagSummary,
} from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { JalaliDateInput } from './JalaliDateInput';
import { PartImage } from './PartImage';
import { PartFormModal } from './PartsView';

interface PartDetailViewProps {
  detail: PartDetailDTO;
  tags: TagSummary[];
  orgs: OrganizationSummary[];
  onBack: () => void;
  onOpenProject: (id: number) => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function PartDetailView({
  detail,
  tags,
  orgs,
  onBack,
  onOpenProject,
  onRefresh,
  onDeleted,
  onToast,
}: PartDetailViewProps) {
  const { part, purchases, usages, orgStock, attachments } = detail;
  const selfOrg = orgs.find((o) => o.isSelf) ?? orgs[0];

  const [editOpen, setEditOpen] = useState(false);
  const [deletePartOpen, setDeletePartOpen] = useState(false);
  const [deletingPurchaseId, setDeletingPurchaseId] = useState<number | null>(null);
  const [deletingAttachment, setDeletingAttachment] = useState<PartAttachment | null>(null);
  const [lightboxImage, setLightboxImage] = useState<PartAttachment | null>(null);
  const [busy, setBusy] = useState(false);

  // Extract product metadata / image / datasheets from store URL
  const [extractUrl, setExtractUrl] = useState(part.sourceUrl || part.lastLink || '');
  const [extracting, setExtracting] = useState(false);
  const [extractedPreview, setExtractedPreview] = useState<ExtractedProductDTO | null>(null);
  const [applyImage, setApplyImage] = useState(true);
  const [applyDescription, setApplyDescription] = useState(true);
  const [applyDatasheets, setApplyDatasheets] = useState(true);
  const [applyingExtract, setApplyingExtract] = useState(false);

  // Add attachment state
  const [attachMode, setAttachMode] = useState<'file' | 'url'>('file');
  const [attachTitle, setAttachTitle] = useState('');
  const [attachUrl, setAttachUrl] = useState('');
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Add purchase form
  const [purchaseDate, setPurchaseDate] = useState(jalaliTodayStr());
  const [orgId, setOrgId] = useState(selfOrg ? String(selfOrg.id) : '');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalPrice, setTotalPrice] = useState('');
  const [vendor, setVendor] = useState(part.lastVendor || '');
  const [link, setLink] = useState(part.lastLink || part.sourceUrl || '');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

  const recalc = (q: string, u: string) => {
    const qn = Number(q) || 0;
    const un = Number(u) || 0;
    setTotalPrice(qn > 0 && un > 0 ? String(Math.round(qn * un)) : '');
  };

  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(quantity);
    if (!qtyNum || qtyNum <= 0) {
      onToast('error', 'تعداد خرید باید بزرگ‌تر از صفر باشد.');
      return;
    }
    setBusy(true);
    try {
      await api.addPurchase(part.id, {
        organizationId: orgId ? Number(orgId) : null,
        purchaseDate,
        quantity: qtyNum,
        unitPrice: Number(unitPrice) || 0,
        totalPrice: totalPrice.trim() ? Number(totalPrice) : null,
        vendor,
        link,
        notes,
      });
      setQuantity('1');
      setUnitPrice('');
      setTotalPrice('');
      setNotes('');
      await onRefresh();
      onToast('success', 'خرید جدید با موفقیت ثبت شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ثبت خرید');
    } finally {
      setBusy(false);
    }
  };

  const handleExtractFromLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = extractUrl.trim() || part.sourceUrl || part.lastLink;
    if (!target) {
      onToast('error', 'لطفاً لینک صفحه محصول را وارد کنید.');
      return;
    }
    setExtracting(true);
    try {
      const data = await api.extractProduct(target);
      setExtractedPreview(data);
      setApplyImage(Boolean(data.imagePath));
      setApplyDescription(Boolean(data.description));
      setApplyDatasheets(data.datasheets.length > 0);
      if (data.warning) {
        onToast('error', data.warning);
      } else {
        onToast('success', 'اطلاعات صفحه محصول استخراج شد؛ موارد دلخواه را اعمال کنید.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'استخراج اطلاعات از لینک ناموفق بود.');
    } finally {
      setExtracting(false);
    }
  };

  const handleApplyExtracted = async () => {
    if (!extractedPreview) return;
    setApplyingExtract(true);
    try {
      const nextDescription =
        applyDescription && extractedPreview.description
          ? extractedPreview.description
          : part.description;
      await api.updatePart(part.id, {
        name: part.name,
        description: nextDescription,
        sourceUrl: extractedPreview.sourceUrl || part.sourceUrl,
        tagIds: part.tagIds,
        ...(applyImage && extractedPreview.imagePath
          ? { imagePath: extractedPreview.imagePath }
          : {}),
      });

      let attachedCount = 0;
      if (applyDatasheets && extractedPreview.datasheets.length > 0) {
        for (const ds of extractedPreview.datasheets) {
          try {
            await api.addPartAttachment(part.id, { title: ds.title, url: ds.url });
            attachedCount += 1;
          } catch {
            // continue attaching remaining datasheets
          }
        }
      }

      if (extractedPreview.vendor && !vendor) {
        setVendor(extractedPreview.vendor);
      }
      if (extractedPreview.unitPrice && !unitPrice) {
        const pStr = String(Math.round(extractedPreview.unitPrice));
        setUnitPrice(pStr);
        recalc(quantity, pStr);
      }

      setExtractedPreview(null);
      await onRefresh();
      onToast(
        'success',
        attachedCount > 0
          ? `اطلاعات قطعه به‌روزرسانی و ${toPersianDigits(attachedCount)} دیتاشیت پیوست شد.`
          : 'اطلاعات قطعه از لینک فروشگاه به‌روزرسانی شد.',
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'اعمال اطلاعات ناموفق بود.');
    } finally {
      setApplyingExtract(false);
    }
  };

  const handleAddAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (attachMode === 'file') {
      if (!attachFile) {
        onToast('error', 'لطفاً یک فایل برای پیوست انتخاب کنید.');
        return;
      }
      if (attachFile.size > 15 * 1024 * 1024) {
        onToast('error', 'حجم فایل پیوست نباید بیشتر از ۱۵ مگابایت باشد.');
        return;
      }
      setUploadingAttachment(true);
      try {
        const dataUrl = await fileToDataUrl(attachFile);
        await api.addPartAttachment(part.id, {
          title: attachTitle.trim() || attachFile.name,
          filename: attachFile.name,
          dataUrl,
        });
        setAttachTitle('');
        setAttachFile(null);
        await onRefresh();
        onToast('success', 'پیوست جدید با موفقیت ذخیره شد.');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'ذخیره پیوست ناموفق بود.');
      } finally {
        setUploadingAttachment(false);
      }
    } else {
      const urlTrimmed = attachUrl.trim();
      if (!urlTrimmed) {
        onToast('error', 'لطفاً لینک فایل یا دیتاشیت را وارد کنید.');
        return;
      }
      setUploadingAttachment(true);
      try {
        await api.addPartAttachment(part.id, {
          title: attachTitle.trim(),
          url: urlTrimmed,
        });
        setAttachTitle('');
        setAttachUrl('');
        await onRefresh();
        onToast('success', 'فایل از لینک دریافت و پیوست شد.');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'دریافت پیوست از لینک ناموفق بود.');
      } finally {
        setUploadingAttachment(false);
      }
    }
  };

  const handleDeleteAttachment = async () => {
    if (!deletingAttachment) return;
    setBusy(true);
    try {
      await api.deletePartAttachment(part.id, deletingAttachment.id);
      setDeletingAttachment(null);
      await onRefresh();
      onToast('success', 'پیوست حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف پیوست');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePurchase = async () => {
    if (deletingPurchaseId === null) return;
    setBusy(true);
    try {
      await api.deletePurchase(part.id, deletingPurchaseId);
      setDeletingPurchaseId(null);
      await onRefresh();
      onToast('success', 'رکورد خرید حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف خرید');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePart = async () => {
    setBusy(true);
    try {
      await api.deletePart(part.id);
      setDeletePartOpen(false);
      onToast('success', 'قطعه حذف شد.');
      await onDeleted();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف قطعه');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowRight size={16} />
          <span>بازگشت به فهرست قطعات</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Pencil size={14} />
            <span>ویرایش</span>
          </button>
          <button
            type="button"
            onClick={() => setDeletePartOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 whitespace-nowrap"
          >
            <Trash2 size={14} />
            <span>حذف قطعه</span>
          </button>
        </div>
      </div>

      {/* Store URL Product Sync Bar */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#dfd3be] dark:border-[#3c2b1f] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da]">
            <Link2 size={14} className="text-[#8b5e3c] dark:text-[#d4a96a]" />
            <span>استخراج و به‌روزرسانی اطلاعات از لینک فروشگاه</span>
          </div>
          <span className="text-[11px] text-[#7a6050] dark:text-[#b79d86]">
            دریافت تصویر، توضیحات فنی و دیتاشیت PDF از لیون الکترونیک، ECA، کافه‌ربات و سایر سایت‌ها
          </span>
        </div>
        <div className="p-3.5 space-y-3">
          <form
            onSubmit={handleExtractFromLink}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
          >
            <div className="relative flex-1 min-w-0">
              <Globe
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7a6050] pointer-events-none"
              />
              <input
                type="url"
                dir="ltr"
                aria-label="لینک صفحه محصول برای استخراج اطلاعات"
                value={extractUrl}
                onChange={(e) => setExtractUrl(e.target.value)}
                placeholder="https://lionelectronic.ir/products/... یا eshop.eca.ir / thecaferobot.com"
                className="w-full h-9 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] pr-9 pl-3 text-xs text-[#3d2b1f] dark:text-[#f2e8da] focus:border-[#8b5e3c] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={extracting}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#6b4a2e] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {extracting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              <span>{extracting ? 'در حال دریافت…' : 'استخراج از لینک'}</span>
            </button>
          </form>

          {extractedPreview && (
            <div className="rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/50 dark:bg-[#2e2219]/60 p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da]">
                    پیش‌نمایش داده‌های استخراج‌شده: {extractedPreview.name || part.name}
                  </div>
                  <div className="text-[11px] text-[#7a6050] dark:text-[#b79d86]">
                    {extractedPreview.vendor && `فروشگاه: ${extractedPreview.vendor}`}
                    {extractedPreview.unitPrice
                      ? ` · قیمت: ${formatMoney(extractedPreview.unitPrice)} تومان`
                      : ''}
                    {extractedPreview.currencyNote ? ` (${extractedPreview.currencyNote})` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setExtractedPreview(null)}
                  aria-label="بستن پیش‌نمایش استخراج"
                  className="p-1 rounded text-[#7a6050] hover:text-[#3d2b1f] dark:hover:text-white"
                >
                  <X size={15} />
                </button>
              </div>

              {extractedPreview.description && (
                <p className="text-xs leading-relaxed text-[#3d2b1f] dark:text-[#e7dccb] whitespace-pre-line max-h-32 overflow-y-auto rounded bg-[#fffdf9]/80 dark:bg-[#1b130d]/60 p-2.5 border border-[#dfd3be] dark:border-[#4d3729]">
                  {extractedPreview.description}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#3d2b1f] dark:text-[#f2e8da]">
                {extractedPreview.imagePath && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyImage}
                      onChange={(e) => setApplyImage(e.target.checked)}
                      className="accent-[#8b5e3c]"
                    />
                    <span>به‌روزرسانی تصویر قطعه</span>
                  </label>
                )}
                {extractedPreview.description && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyDescription}
                      onChange={(e) => setApplyDescription(e.target.checked)}
                      className="accent-[#8b5e3c]"
                    />
                    <span>جایگزینی توضیحات فنی</span>
                  </label>
                )}
                {extractedPreview.datasheets.length > 0 && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyDatasheets}
                      onChange={(e) => setApplyDatasheets(e.target.checked)}
                      className="accent-[#8b5e3c]"
                    />
                    <span>
                      پیوست {toPersianDigits(extractedPreview.datasheets.length)} دیتاشیت PDF
                    </span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setExtractedPreview(null)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-[#c8b89a] dark:border-[#4d3729] text-[#3d2b1f] dark:text-[#e7dccb]"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  onClick={handleApplyExtracted}
                  disabled={applyingExtract}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#6b4a2e] text-white disabled:opacity-60"
                >
                  {applyingExtract ? <Loader2 size={13} className="animate-spin" /> : null}
                  <span>{applyingExtract ? 'در حال اعمال…' : 'اعمال تغییرات روی قطعه'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Hero Info Card */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-3">
          <PartImage
            src={part.imagePath}
            alt={part.name}
            size="lg"
            className="w-full aspect-[4/3] rounded-xl border border-slate-200 dark:border-slate-800"
          />
          {part.sourceUrl && isSafeHttpUrl(part.sourceUrl) && (
            <a
              href={part.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8b5e3c] dark:text-[#d4a96a] hover:underline"
            >
              <ExternalLink size={13} />
              <span>مشاهده صفحه مرجع محصول در فروشگاه</span>
            </a>
          )}
        </div>

        <div className="lg:col-span-8 flex flex-col justify-between space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{part.name}</h2>
            {part.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                {part.tags.map((t, i) => (
                  <span key={t.id} className="inline-flex items-center gap-1.5">
                    {i > 0 && <span className="text-slate-300 dark:text-slate-700">·</span>}
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: t.color }}
                      aria-hidden="true"
                    />
                    <span>{t.name}</span>
                  </span>
                ))}
              </div>
            )}
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {part.description || 'توضیحی برای این قطعه ثبت نشده است.'}
            </p>
          </div>

          {/* 5-Metric Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">تعداد کل</div>
              <div className="mt-1 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                {toPersianDigits(part.quantityTotal)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">آزاد</div>
              <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {toPersianDigits(part.quantityFree)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">در استفاده</div>
              <div className="mt-1 text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                {toPersianDigits(part.quantityInUse)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">ارزش کل</div>
              <div className="mt-1 text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                {formatMoney(part.totalCost)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">قیمت میانگین</div>
              <div className="mt-1 text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                {formatMoney(part.avgPrice)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Attachments & Datasheets Section */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Paperclip size={15} className="text-[#8b5e3c] dark:text-[#d4a96a]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              پیوست‌ها، دیتاشیت‌ها و تصاویر اضافی
            </h3>
            <span className="text-xs text-[#7a6050] dark:text-[#b79d86] tabular-nums">
              ({toPersianDigits(attachments.length)} فایل)
            </span>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#faf7f2] dark:bg-[#1b130d] border border-[#c8b89a] dark:border-[#4d3729]">
            <button
              type="button"
              onClick={() => setAttachMode('file')}
              aria-pressed={attachMode === 'file'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                attachMode === 'file'
                  ? 'bg-[#8b5e3c] text-white'
                  : 'text-[#7a6050] dark:text-[#b79d86] hover:text-[#3d2b1f] dark:hover:text-white'
              }`}
            >
              آپلود فایل
            </button>
            <button
              type="button"
              onClick={() => setAttachMode('url')}
              aria-pressed={attachMode === 'url'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                attachMode === 'url'
                  ? 'bg-[#8b5e3c] text-white'
                  : 'text-[#7a6050] dark:text-[#b79d86] hover:text-[#3d2b1f] dark:hover:text-white'
              }`}
            >
              پیوست از لینک
            </button>
          </div>
        </div>

        {/* Add Attachment Form */}
        <form
          onSubmit={handleAddAttachment}
          className="p-4 bg-[#f3ecdf]/50 dark:bg-[#1b130d]/40 border-b border-[#dfd3be] dark:border-[#3c2b1f] flex flex-col md:flex-row items-stretch md:items-end gap-3"
        >
          <div className="md:w-56 shrink-0">
            <label
              htmlFor="attach-title"
              className="block text-xs font-medium text-[#3d2b1f] dark:text-[#d8c8b4] mb-1"
            >
              عنوان پیوست (اختیاری)
            </label>
            <input
              id="attach-title"
              type="text"
              value={attachTitle}
              onChange={(e) => setAttachTitle(e.target.value)}
              placeholder="مثلاً دیتاشیت رسمی یا پین‌اوت"
              className="w-full h-9 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] px-3 text-xs text-[#3d2b1f] dark:text-[#f2e8da]"
            />
          </div>

          {attachMode === 'file' ? (
            <div className="flex-1 min-w-0">
              <span className="block text-xs font-medium text-[#3d2b1f] dark:text-[#d8c8b4] mb-1">
                انتخاب فایل (تصویر، PDF، شماتیک، ZIP، فایل CAD تا ۱۵ مگابایت)
              </span>
              <label className="flex items-center justify-between gap-2 h-9 px-3 rounded-lg border border-dashed border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] text-xs text-[#7a6050] dark:text-[#b79d86] hover:border-[#8b5e3c] cursor-pointer">
                <span className="truncate">
                  {attachFile
                    ? `${attachFile.name} (${formatFileSize(attachFile.size)})`
                    : 'برای انتخاب فایل کلیک کنید…'}
                </span>
                <Upload size={14} className="shrink-0 text-[#8b5e3c] dark:text-[#d4a96a]" />
                <input
                  type="file"
                  aria-label="فایل پیوست قطعه"
                  accept="image/*,.pdf,.txt,.md,.csv,.zip,.rar,.7z,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.svg,.sch,.pcb,.kicad_pcb,.kicad_sch,.step,.stl,.hex,.bin"
                  className="sr-only"
                  onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          ) : (
            <div className="flex-1 min-w-0">
              <label
                htmlFor="attach-url"
                className="block text-xs font-medium text-[#3d2b1f] dark:text-[#d8c8b4] mb-1"
              >
                لینک مستقیم فایل یا دیتاشیت PDF
              </label>
              <input
                id="attach-url"
                type="url"
                dir="ltr"
                value={attachUrl}
                onChange={(e) => setAttachUrl(e.target.value)}
                placeholder="https://example.com/datasheet.pdf"
                className="w-full h-9 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] px-3 text-xs text-[#3d2b1f] dark:text-[#f2e8da]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={uploadingAttachment}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#6b4a2e] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {uploadingAttachment ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Plus size={14} />
            )}
            <span>
              {uploadingAttachment
                ? 'در حال ذخیره…'
                : attachMode === 'file'
                  ? 'افزودن پیوست'
                  : 'دانلود و پیوست'}
            </span>
          </button>
        </form>

        {/* Attachments Grid */}
        {attachments.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#7a6050] dark:text-[#b79d86]">
            هنوز پیوستی برای این قطعه ثبت نشده است. می‌توانید دیتاشیت PDF، تصویر اضافی یا فایل‌های
            فنی اضافه کنید.
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="rounded-lg border border-[#dfd3be] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] overflow-hidden flex flex-col"
              >
                {att.kind === 'image' ? (
                  <button
                    type="button"
                    onClick={() => setLightboxImage(att)}
                    className="relative group block w-full aspect-[16/10] overflow-hidden border-b border-[#dfd3be] dark:border-[#3c2b1f] bg-[#f3ecdf] dark:bg-[#241a13]"
                  >
                    <img
                      src={att.filePath}
                      alt={att.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                    <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                      <Eye
                        size={20}
                        className="text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      />
                    </span>
                  </button>
                ) : (
                  <div className="px-3.5 pt-3.5 flex items-center gap-2.5">
                    <div className="h-10 w-10 rounded-lg border border-[#dfd3be] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-center shrink-0">
                      {att.kind === 'pdf' ? (
                        <FileText size={18} className="text-[#c0392b] dark:text-[#fca5a5]" />
                      ) : (
                        <Paperclip size={18} className="text-[#8b5e3c] dark:text-[#d4a96a]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da] truncate">
                        {att.title}
                      </div>
                      <div
                        dir="ltr"
                        className="text-[11px] text-[#7a6050] dark:text-[#b79d86] truncate text-right"
                      >
                        {att.originalName}
                      </div>
                    </div>
                  </div>
                )}

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                  {att.kind === 'image' && (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ImageIcon size={13} className="text-[#8b5e3c] shrink-0" />
                      <span className="text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da] truncate">
                        {att.title}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#dfd3be]/80 dark:border-[#3c2b1f] text-[11px] text-[#7a6050] dark:text-[#b79d86]">
                    <span className="tabular-nums">
                      {formatFileSize(att.fileSize)}
                      {att.createdAt ? ` · ${att.createdAt}` : ''}
                    </span>

                    <div className="flex items-center gap-1">
                      {att.kind === 'image' && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage(att)}
                          aria-label={`پیش‌نمایش ${att.title}`}
                          className="p-1.5 rounded-md text-[#7a6050] hover:text-[#3d2b1f] dark:hover:text-white hover:bg-[#ede5d4]/60 dark:hover:bg-[#2e2219]"
                        >
                          <Eye size={13} />
                        </button>
                      )}
                      <a
                        href={att.filePath}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`باز کردن یا دانلود ${att.title}`}
                        className="p-1.5 rounded-md text-[#8b5e3c] dark:text-[#d4a96a] hover:bg-[#ede5d4]/60 dark:hover:bg-[#2e2219]"
                      >
                        <Download size={13} />
                      </a>
                      <button
                        type="button"
                        onClick={() => setDeletingAttachment(att)}
                        aria-label={`حذف پیوست ${att.title}`}
                        className="p-1.5 rounded-md text-[#7a6050] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Per-Org Stock Breakdown */}
      {orgStock.length > 0 && (
        <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              موجودی به تفکیک سازمان
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">سازمان</th>
                  <th className="text-left py-3 px-4 font-medium">خریداری‌شده</th>
                  <th className="text-left py-3 px-4 font-medium">مصرف‌شده</th>
                  <th className="text-left py-3 px-5 font-medium">آزاد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {orgStock.map((row) => (
                  <tr key={String(row.organizationId)}>
                    <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100">
                      {row.organizationName}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      {toPersianDigits(row.purchased)}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      {toPersianDigits(row.used)}
                    </td>
                    <td className="py-3 px-5 text-left font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {toPersianDigits(row.free)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Purchases History + Add Purchase */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">تاریخچه خریدها</h3>
        </div>

        {/* Add Purchase Form */}
        <form
          onSubmit={handleAddPurchase}
          className="p-5 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            ثبت خرید جدید برای این قطعه
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <JalaliDateInput
              id="add-p-date"
              label="تاریخ خرید"
              value={purchaseDate}
              onChange={setPurchaseDate}
            />
            <div>
              <label
                htmlFor="add-p-org"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                سازمان
              </label>
              <select
                id="add-p-org"
                value={orgId}
                onChange={(e) => setOrgId(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="add-p-qty"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                تعداد *
              </label>
              <input
                id="add-p-qty"
                type="number"
                min="1"
                required
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  recalc(e.target.value, unitPrice);
                }}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="add-p-unit"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                قیمت واحد (تومان)
              </label>
              <input
                id="add-p-unit"
                type="number"
                min="0"
                value={unitPrice}
                onChange={(e) => {
                  setUnitPrice(e.target.value);
                  recalc(quantity, e.target.value);
                }}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label
                htmlFor="add-p-total"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                قیمت کل (تومان)
              </label>
              <input
                id="add-p-total"
                type="number"
                min="0"
                value={totalPrice}
                onChange={(e) => setTotalPrice(e.target.value)}
                placeholder="محاسبه خودکار"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="add-p-vendor"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                فروشنده
              </label>
              <input
                id="add-p-vendor"
                type="text"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="add-p-link"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                لینک
              </label>
              <input
                id="add-p-link"
                type="url"
                dir="ltr"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://..."
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                aria-label="یادداشت خرید"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="یادداشت…"
                className="flex-1 min-w-0 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Plus size={15} />
                <span>ثبت خرید</span>
              </button>
            </div>
          </div>
        </form>

        {/* Purchases Table */}
        {purchases.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز خریدی برای این قطعه ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">تاریخ</th>
                  <th className="text-right py-3 px-4 font-medium">سازمان</th>
                  <th className="text-right py-3 px-4 font-medium">فروشنده</th>
                  <th className="text-left py-3 px-4 font-medium">تعداد</th>
                  <th className="text-left py-3 px-4 font-medium">قیمت واحد</th>
                  <th className="text-left py-3 px-4 font-medium">قیمت کل</th>
                  <th className="text-right py-3 px-4 font-medium">یادداشت</th>
                  <th className="text-left py-3 px-5 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {purchases.map((pu) => (
                  <tr key={pu.id}>
                    <td className="py-3 px-5 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {pu.purchaseDate || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      {pu.organizationName || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div className="flex items-center gap-1.5">
                        <span>{pu.vendor || '—'}</span>
                        {pu.link && isSafeHttpUrl(pu.link) && (
                          <a
                            href={pu.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="باز کردن لینک خرید"
                            className="text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-left font-medium tabular-nums">
                      {toPersianDigits(pu.quantity)}
                    </td>
                    <td className="py-3 px-4 text-left font-mono text-xs tabular-nums">
                      {formatMoney(pu.unitPrice)}
                    </td>
                    <td className="py-3 px-4 text-left font-mono text-xs font-semibold tabular-nums">
                      {formatMoney(pu.totalPrice)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                      {pu.notes || '—'}
                    </td>
                    <td className="py-3 px-5 text-left">
                      <button
                        type="button"
                        onClick={() => setDeletingPurchaseId(pu.id)}
                        disabled={pu.invoiceId !== null}
                        title={
                          pu.invoiceId !== null
                            ? 'متصل به فاکتور — از صفحه فاکتور ویرایش کنید'
                            : 'حذف خرید'
                        }
                        aria-label={`حذف خرید شماره ${pu.id}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Project Usages */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            استفاده در پروژه‌ها
          </h3>
        </div>
        {usages.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            این قطعه هنوز به هیچ پروژه‌ای اختصاص داده نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">پروژه</th>
                  <th className="text-right py-3 px-4 font-medium">سازمان</th>
                  <th className="text-left py-3 px-4 font-medium">اختصاص‌یافته</th>
                  <th className="text-left py-3 px-4 font-medium">برگشت‌داده‌شده</th>
                  <th className="text-left py-3 px-5 font-medium">در استفاده فعلی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {usages.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenProject(u.projectId)}
                        className="font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {u.projectName}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {u.organizationName || '—'}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      {toPersianDigits(u.quantityUsed)}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums text-slate-500">
                      {toPersianDigits(u.quantityReturned)}
                    </td>
                    <td className="py-3 px-5 text-left font-bold tabular-nums">
                      {toPersianDigits(u.quantityActive)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title}
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-4xl w-full rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
              <div className="text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da] truncate">
                {lightboxImage.title}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImage.filePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-[#c8b89a] dark:border-[#4d3729] text-[#3d2b1f] dark:text-[#f2e8da] hover:bg-[#faf7f2] dark:hover:bg-[#1b130d]"
                >
                  <Download size={12} />
                  <span>دانلود</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="بستن پیش‌نمایش تصویر"
                  className="p-1 rounded-md text-[#7a6050] hover:text-[#3d2b1f] dark:hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center bg-[#f3ecdf]/60 dark:bg-[#1b130d]">
              <img
                src={lightboxImage.filePath}
                alt={lightboxImage.title}
                className="max-h-[75vh] max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {editOpen && (
        <PartFormModal
          part={part}
          tags={tags}
          orgs={orgs}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await onRefresh();
            onToast('success', 'اطلاعات قطعه به‌روزرسانی شد.');
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deletePartOpen}
        title="حذف قطعه"
        message={`آیا از حذف قطعه «${part.name}» اطمینان دارید؟`}
        confirmLabel="حذف قطعه"
        busy={busy}
        onConfirm={handleDeletePart}
        onCancel={() => setDeletePartOpen(false)}
      />

      <ConfirmDialog
        open={deletingPurchaseId !== null}
        title="حذف رکورد خرید"
        message="آیا از حذف این رکورد خرید مطمئن هستید؟ موجودی کل و میانگین قیمت دوباره محاسبه می‌شود."
        confirmLabel="حذف خرید"
        busy={busy}
        onConfirm={handleDeletePurchase}
        onCancel={() => setDeletingPurchaseId(null)}
      />

      <ConfirmDialog
        open={deletingAttachment !== null}
        title="حذف پیوست"
        message={
          deletingAttachment ? `آیا از حذف پیوست «${deletingAttachment.title}» مطمئن هستید؟` : ''
        }
        confirmLabel="حذف پیوست"
        busy={busy}
        onConfirm={handleDeleteAttachment}
        onCancel={() => setDeletingAttachment(null)}
      />
    </div>
  );
}
