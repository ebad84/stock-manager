import { useEffect, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FileText,
  Globe,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, fileToDataUrl } from '../api';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import type {
  ExtractedProductDTO,
  OrganizationSummary,
  PartSummary,
  TagSummary,
} from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { JalaliDateInput } from './JalaliDateInput';
import { PartImage } from './PartImage';

interface PartsViewProps {
  parts: PartSummary[];
  tags: TagSummary[];
  orgs: OrganizationSummary[];
  loading: boolean;
  filters: { q: string; tagId: string; organizationId: string };
  onChangeFilters: (next: { q: string; tagId: string; organizationId: string }) => void;
  onOpenPart: (id: number) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}

export function PartsView({
  parts,
  tags,
  orgs,
  loading,
  filters,
  onChangeFilters,
  onOpenPart,
  onRefresh,
  onToast,
  createModalOpen,
  onCloseCreateModal,
}: PartsViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editingPart, setEditingPart] = useState<PartSummary | null>(null);
  const [prefillData, setPrefillData] = useState<ExtractedProductDTO | null>(null);
  const [deletingPart, setDeletingPart] = useState<PartSummary | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  // Quick URL extraction bar at the top of PartsView
  const [quickUrl, setQuickUrl] = useState('');
  const [quickExtracting, setQuickExtracting] = useState(false);

  const modalOpen = createModalOpen || editingPart !== null || prefillData !== null;

  const handleQuickExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      onToast('error', 'لطفاً لینک صفحه محصول را وارد کنید.');
      return;
    }
    setQuickExtracting(true);
    try {
      const extracted = await api.extractProduct(trimmed);
      setQuickUrl('');
      setPrefillData(extracted);
      if (extracted.warning) {
        onToast('error', extracted.warning);
      } else {
        onToast(
          'success',
          `اطلاعات «${extracted.name || 'محصول'}» استخراج شد. جزئیات را بررسی و ثبت کنید.`,
        );
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'استخراج اطلاعات محصول ناموفق بود.');
    } finally {
      setQuickExtracting(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingPart) return;
    setBusyDelete(true);
    try {
      await api.deletePart(deletingPart.id);
      onToast('success', `قطعه «${deletingPart.name}» حذف شد.`);
      setDeletingPart(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف قطعه');
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Extract From Store URL Bar */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#dfd3be] dark:border-[#3c2b1f] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 size={15} className="text-[#8b5e3c] dark:text-[#d4a96a]" />
            <h2 className="text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da]">
              استخراج سریع قطعه از لینک فروشگاه
            </h2>
          </div>
          <span className="text-[11px] text-[#7a6050] dark:text-[#b79d86]">
            پشتیبانی از لیون الکترونیک، کافه‌ربات، فروشگاه ECA و سایر فروشگاه‌ها (نام، مشخصات، قیمت،
            تصویر و دیتاشیت)
          </span>
        </div>
        <form
          onSubmit={handleQuickExtract}
          className="p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <div className="relative flex-1 min-w-0">
            <Globe
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7a6050] pointer-events-none"
            />
            <input
              type="url"
              dir="ltr"
              aria-label="لینک صفحه محصول برای استخراج خودکار"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="https://lionelectronic.ir/products/... یا https://eshop.eca.ir/... یا https://thecaferobot.com/..."
              className="w-full h-10 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] pr-9 pl-3 text-xs text-[#3d2b1f] dark:text-[#f2e8da] placeholder:text-[#7a6050]/70 focus:border-[#8b5e3c] focus:outline-none focus:ring-2 focus:ring-[#8b5e3c]/20"
            />
          </div>
          <button
            type="submit"
            disabled={quickExtracting}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#6b4a2e] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {quickExtracting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>{quickExtracting ? 'در حال استخراج…' : 'استخراج و افزودن قطعه'}</span>
          </button>
        </form>
      </section>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            size={16}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="search"
            aria-label="جستجو در قطعات"
            value={filters.q}
            onChange={(e) => onChangeFilters({ ...filters, q: e.target.value })}
            placeholder="جستجو بر اساس نام، توضیحات یا فروشنده…"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 pr-9 pl-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <select
          aria-label="فیلتر بر اساس تگ"
          value={filters.tagId}
          onChange={(e) => onChangeFilters({ ...filters, tagId: e.target.value })}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-800 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
        >
          <option value="">همه تگ‌ها</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <select
          aria-label="فیلتر بر اساس سازمان"
          value={filters.organizationId}
          onChange={(e) => onChangeFilters({ ...filters, organizationId: e.target.value })}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-800 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
        >
          <option value="">همه سازمان‌ها</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>

        {(filters.q || filters.tagId || filters.organizationId) && (
          <button
            type="button"
            onClick={() => onChangeFilters({ q: '', tagId: '', organizationId: '' })}
            className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
          >
            پاک کردن فیلتر
          </button>
        )}

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-end md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="نمای شبکه‌ای"
            aria-pressed={viewMode === 'grid'}
            className={`p-1.5 rounded-md transition-colors ${
              viewMode === 'grid'
                ? 'bg-sepia-card dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            aria-label="نمای جدولی"
            aria-pressed={viewMode === 'table'}
            className={`p-1.5 rounded-md transition-colors ${
              viewMode === 'table'
                ? 'bg-sepia-card dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      {/* Results Count */}
      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        نمایش {toPersianDigits(parts.length)} قطعه
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-64 rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]"
            />
          ))}
        </div>
      ) : parts.length === 0 ? (
        <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-12 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            قطعه‌ای با این مشخصات یافت نشد.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {parts.map((part) => (
            <article
              key={part.id}
              className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <button
                type="button"
                onClick={() => onOpenPart(part.id)}
                className="block w-full aspect-[16/10] overflow-hidden border-b border-slate-100 dark:border-slate-800 text-right focus:outline-none"
              >
                <PartImage
                  src={part.imagePath}
                  alt={part.name}
                  size="lg"
                  className="w-full h-full hover:scale-[1.02] transition-transform duration-200"
                />
              </button>

              <div className="p-4 flex-1 flex flex-col">
                <button
                  type="button"
                  onClick={() => onOpenPart(part.id)}
                  className="text-right text-sm font-bold text-slate-900 dark:text-white hover:text-blue-700 dark:hover:text-blue-400 transition-colors line-clamp-1"
                >
                  {part.name}
                </button>

                {(part.tags.length > 0 || part.attachmentCount > 0) && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {part.tags.map((t, idx) => (
                      <span key={t.id} className="inline-flex items-center gap-1">
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                          aria-hidden="true"
                        />
                        <span>{t.name}</span>
                      </span>
                    ))}
                    {part.attachmentCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#8b5e3c] dark:text-[#d4a96a] tabular-nums">
                        {part.tags.length > 0 && <span aria-hidden="true">·</span>}
                        <Paperclip size={11} />
                        <span>{toPersianDigits(part.attachmentCount)} پیوست</span>
                      </span>
                    )}
                  </div>
                )}

                {part.description && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-2">
                    {part.description}
                  </p>
                )}

                <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                  <div className="tabular-nums">
                    <span
                      className={`font-bold ${
                        part.quantityFree === 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : part.quantityFree <= 2
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {toPersianDigits(part.quantityFree)} آزاد
                    </span>
                    <span className="text-slate-400 dark:text-slate-500">
                      {' '}
                      · کل {toPersianDigits(part.quantityTotal)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="font-mono text-slate-600 dark:text-slate-300 ml-2 tabular-nums">
                      {part.avgPrice > 0 ? `${formatMoney(part.avgPrice)} ت` : '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingPart(part)}
                      aria-label={`ویرایش قطعه ${part.name}`}
                      className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingPart(part)}
                      aria-label={`حذف قطعه ${part.name}`}
                      className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">قطعه</th>
                  <th className="text-right py-3 px-4 font-medium">تگ‌ها</th>
                  <th className="text-right py-3 px-4 font-medium">فروشنده اخیر</th>
                  <th className="text-left py-3 px-4 font-medium">آزاد / کل</th>
                  <th className="text-left py-3 px-4 font-medium">میانگین قیمت</th>
                  <th className="text-left py-3 px-5 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {parts.map((part) => (
                  <tr
                    key={part.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenPart(part.id)}
                        className="flex items-center gap-3 text-right group"
                      >
                        <PartImage
                          src={part.imagePath}
                          alt={part.name}
                          size="sm"
                          className="h-9 w-11 rounded-md shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-400">
                            {part.name}
                          </div>
                          {part.attachmentCount > 0 && (
                            <div className="text-[11px] text-[#8b5e3c] dark:text-[#d4a96a] inline-flex items-center gap-1 tabular-nums">
                              <Paperclip size={10} />
                              <span>{toPersianDigits(part.attachmentCount)} پیوست</span>
                            </div>
                          )}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                      {part.tags.length > 0 ? part.tags.map((t) => t.name).join(' · ') : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {part.lastVendor || '—'}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      <span
                        className={`font-semibold ${
                          part.quantityFree === 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {toPersianDigits(part.quantityFree)}
                      </span>
                      <span className="text-slate-400"> / {toPersianDigits(part.quantityTotal)}</span>
                    </td>
                    <td className="py-3 px-4 text-left font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {part.avgPrice > 0 ? `${formatMoney(part.avgPrice)} ت` : '—'}
                    </td>
                    <td className="py-3 px-5 text-left">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingPart(part)}
                          aria-label={`ویرایش قطعه ${part.name}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingPart(part)}
                          aria-label={`حذف قطعه ${part.name}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <PartFormModal
          part={editingPart}
          prefill={editingPart ? null : prefillData}
          tags={tags}
          orgs={orgs}
          onClose={() => {
            setEditingPart(null);
            setPrefillData(null);
            onCloseCreateModal();
          }}
          onSaved={async (saved) => {
            const wasEdit = editingPart !== null;
            setEditingPart(null);
            setPrefillData(null);
            onCloseCreateModal();
            await onRefresh();
            onToast('success', wasEdit ? 'قطعه به‌روزرسانی شد.' : `قطعه «${saved.name}» ثبت شد.`);
            if (!wasEdit) {
              onOpenPart(saved.id);
            }
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deletingPart !== null}
        title="حذف قطعه"
        message={
          deletingPart
            ? `آیا از حذف قطعه «${deletingPart.name}» و تاریخچه خرید آن مطمئن هستید؟`
            : ''
        }
        confirmLabel="حذف قطعه"
        busy={busyDelete}
        onConfirm={handleDelete}
        onCancel={() => setDeletingPart(null)}
      />
    </div>
  );
}

interface PartFormModalProps {
  part: PartSummary | null;
  prefill?: ExtractedProductDTO | null;
  tags: TagSummary[];
  orgs: OrganizationSummary[];
  onClose: () => void;
  onSaved: (part: PartSummary) => Promise<void>;
  onError: (msg: string) => void;
}

export function PartFormModal({
  part,
  prefill,
  tags,
  orgs,
  onClose,
  onSaved,
  onError,
}: PartFormModalProps) {
  const selfOrg = orgs.find((o) => o.isSelf) ?? orgs[0];
  const [name, setName] = useState(part?.name ?? prefill?.name ?? '');
  const [description, setDescription] = useState(part?.description ?? prefill?.description ?? '');
  const [sourceUrl, setSourceUrl] = useState(part?.sourceUrl ?? prefill?.sourceUrl ?? '');
  const [selectedTags, setSelectedTags] = useState<number[]>(part?.tagIds ?? []);
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [extractedImagePath, setExtractedImagePath] = useState<string | null>(
    prefill?.imagePath ?? null,
  );
  const [imagePreview, setImagePreview] = useState<string | null>(
    part?.imagePath ?? prefill?.imagePath ?? null,
  );

  // URL auto-extractor inside modal
  const [extractUrlInput, setExtractUrlInput] = useState(
    prefill?.sourceUrl ?? part?.sourceUrl ?? '',
  );
  const [extracting, setExtracting] = useState(false);
  const [extractMeta, setExtractMeta] = useState<{
    currencyNote: string;
    warning?: string;
    datasheets: Array<{ title: string; url: string }>;
  } | null>(
    prefill
      ? {
          currencyNote: prefill.currencyNote,
          warning: prefill.warning,
          datasheets: prefill.datasheets,
        }
      : null,
  );
  const [selectedDatasheets, setSelectedDatasheets] = useState<string[]>(
    prefill ? prefill.datasheets.map((d) => d.url) : [],
  );

  // Optional initial purchase (only for create)
  const [orgId, setOrgId] = useState<string>(selfOrg ? String(selfOrg.id) : '');
  const [purchaseDate, setPurchaseDate] = useState(jalaliTodayStr());
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState(
    prefill?.unitPrice ? String(Math.round(prefill.unitPrice)) : '',
  );
  const [totalPrice, setTotalPrice] = useState('');
  const [vendor, setVendor] = useState(prefill?.vendor ?? '');
  const [link, setLink] = useState(prefill?.sourceUrl ?? '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const recalcTotal = (qVal: string, uVal: string) => {
    const q = Number(qVal) || 0;
    const u = Number(uVal) || 0;
    setTotalPrice(q > 0 && u > 0 ? String(Math.round(q * u)) : '');
  };

  const toggleTag = (tid: number) => {
    setSelectedTags((prev) =>
      prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid],
    );
  };

  const toggleDatasheet = (dsUrl: string) => {
    setSelectedDatasheets((prev) =>
      prev.includes(dsUrl) ? prev.filter((x) => x !== dsUrl) : [...prev, dsUrl],
    );
  };

  const handleExtractInsideModal = async () => {
    const target = extractUrlInput.trim();
    if (!target) {
      onError('لطفاً لینک محصول را وارد کنید.');
      return;
    }
    setExtracting(true);
    try {
      const data = await api.extractProduct(target);
      setSourceUrl(data.sourceUrl);
      if (data.name) setName(data.name);
      if (data.description) setDescription(data.description);
      if (data.imagePath) {
        setExtractedImagePath(data.imagePath);
        setImageDataUrl('');
        setImagePreview(data.imagePath);
      }
      if (!part) {
        if (data.vendor) setVendor(data.vendor);
        if (data.sourceUrl) setLink(data.sourceUrl);
        if (data.unitPrice && data.unitPrice > 0) {
          const priceStr = String(Math.round(data.unitPrice));
          setUnitPrice(priceStr);
          recalcTotal(quantity, priceStr);
        }
      }
      setExtractMeta({
        currencyNote: data.currencyNote,
        warning: data.warning,
        datasheets: data.datasheets,
      });
      setSelectedDatasheets(data.datasheets.map((d) => d.url));
      if (data.warning) {
        onError(data.warning);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'استخراج اطلاعات از لینک ناموفق بود.');
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      setImageDataUrl(dataUrl);
      setExtractedImagePath(null);
      setImagePreview(dataUrl);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خواندن تصویر ناموفق بود.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onError('نام قطعه الزامی است.');
      return;
    }
    setSaving(true);
    try {
      let saved: PartSummary;
      if (part) {
        saved = await api.updatePart(part.id, {
          name: name.trim(),
          description,
          sourceUrl: sourceUrl.trim(),
          tagIds: selectedTags,
          ...(imageDataUrl
            ? { imageDataUrl }
            : extractedImagePath
              ? { imagePath: extractedImagePath }
              : {}),
        });
      } else {
        const qtyNum = Number(quantity) || 0;
        saved = await api.createPart({
          name: name.trim(),
          description,
          sourceUrl: sourceUrl.trim(),
          tagIds: selectedTags,
          ...(imageDataUrl
            ? { imageDataUrl }
            : extractedImagePath
              ? { imagePath: extractedImagePath }
              : {}),
          initialPurchase:
            qtyNum > 0
              ? {
                  organizationId: orgId ? Number(orgId) : null,
                  purchaseDate,
                  quantity: qtyNum,
                  unitPrice: Number(unitPrice) || 0,
                  totalPrice: totalPrice.trim() ? Number(totalPrice) : null,
                  vendor,
                  link: link.trim() || sourceUrl.trim(),
                  notes,
                }
              : null,
        });
      }

      // Auto-attach selected extracted PDF datasheets if any
      if (extractMeta && selectedDatasheets.length > 0) {
        const toAttach = extractMeta.datasheets.filter((d) => selectedDatasheets.includes(d.url));
        for (const ds of toAttach) {
          try {
            await api.addPartAttachment(saved.id, { title: ds.title, url: ds.url });
          } catch {
            // Non-fatal: part was saved; user can retry attaching from Part Detail
          }
        }
      }

      await onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خطا در ذخیره قطعه');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="part-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]">
          <h2 id="part-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
            {part ? 'ویرایش قطعه' : 'افزودن قطعه جدید'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم قطعه"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Auto-extract from Store URL */}
          <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/55 dark:bg-[#2e2219]/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#3d2b1f] dark:text-[#f2e8da]">
                <Link2 size={14} className="text-[#8b5e3c] dark:text-[#d4a96a]" />
                <span>استخراج خودکار اطلاعات قطعه از لینک فروشگاه</span>
              </div>
              <span className="text-[11px] text-[#7a6050] dark:text-[#b79d86]">
                لیون الکترونیک · کافه‌ربات · ECA
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="url"
                dir="ltr"
                aria-label="لینک محصول برای استخراج"
                value={extractUrlInput}
                onChange={(e) => setExtractUrlInput(e.target.value)}
                placeholder="https://lionelectronic.ir/products/..."
                className="flex-1 min-w-0 h-9 rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#fffdf9] dark:bg-[#1b130d] px-3 text-xs text-[#3d2b1f] dark:text-[#f2e8da] focus:border-[#8b5e3c] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleExtractInsideModal}
                disabled={extracting}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#6b4a2e] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {extracting ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>{extracting ? 'در حال استخراج…' : 'استخراج خودکار'}</span>
              </button>
            </div>

            {extractMeta?.currencyNote && (
              <div className="text-[11px] text-[#2e7d32] dark:text-[#86efac]">
                {extractMeta.currencyNote}
              </div>
            )}

            {extractMeta?.warning && (
              <div className="text-[11px] text-[#e65100] dark:text-[#fdba74] leading-relaxed">
                {extractMeta.warning}
              </div>
            )}

            {extractMeta && extractMeta.datasheets.length > 0 && (
              <div className="pt-2 border-t border-[#c8b89a]/70 dark:border-[#4d3729] space-y-1.5">
                <div className="text-[11px] font-semibold text-[#3d2b1f] dark:text-[#f2e8da]">
                  دیتاشیت‌های PDF یافت‌شده (پیوست خودکار پس از ذخیره):
                </div>
                <div className="space-y-1">
                  {extractMeta.datasheets.map((ds) => {
                    const checked = selectedDatasheets.includes(ds.url);
                    return (
                      <div
                        key={ds.url}
                        className="flex items-center justify-between gap-2 text-xs text-[#3d2b1f] dark:text-[#e7dccb]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleDatasheet(ds.url)}
                          className="inline-flex items-center gap-1.5 text-right min-w-0 hover:text-[#8b5e3c] dark:hover:text-[#d4a96a]"
                        >
                          {checked ? (
                            <CheckSquare
                              size={14}
                              className="text-[#8b5e3c] dark:text-[#d4a96a] shrink-0"
                            />
                          ) : (
                            <Square size={14} className="text-[#7a6050] shrink-0" />
                          )}
                          <FileText size={13} className="shrink-0 text-[#8b5e3c]" />
                          <span className="truncate">{ds.title}</span>
                        </button>
                        <a
                          href={ds.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#7a6050] hover:text-[#8b5e3c] shrink-0"
                          aria-label={`باز کردن ${ds.title}`}
                        >
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="part-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              نام قطعه <span className="text-rose-600">*</span>
            </label>
            <input
              id="part-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثلاً ESP32-S3 DevKitC"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="part-desc"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              توضیحات فنی و مشخصات
            </label>
            <textarea
              id="part-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ولتاژ کاری، پین‌اوت، مشخصات فنی یا یادداشت‌های مهم…"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="part-source-url"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              لینک مرجع محصول
            </label>
            <input
              id="part-source-url"
              type="url"
              dir="ltr"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {/* Tags */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              تگ‌ها و دسته‌بندی
            </span>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const active = selectedTags.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden="true"
                    />
                    <span>{tag.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Image Upload */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              تصویر قطعه
            </span>
            <div className="flex items-center gap-4">
              <PartImage
                src={imagePreview}
                alt={name || 'پیش‌نمایش قطعه'}
                size="md"
                className="h-16 w-20 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors">
                <Upload size={15} />
                <span>انتخاب تصویر از دستگاه</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {/* Initial Purchase (create only) */}
          {!part && (
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  ثبت اولین خرید (اختیاری)
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  اگر تعداد وارد نشود، قطعه بدون خرید اولیه ثبت می‌شود
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <JalaliDateInput
                  id="init-p-date"
                  label="تاریخ خرید"
                  value={purchaseDate}
                  onChange={setPurchaseDate}
                />
                <div>
                  <label
                    htmlFor="init-p-org"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    سازمان
                  </label>
                  <select
                    id="init-p-org"
                    value={orgId}
                    onChange={(e) => setOrgId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="init-p-qty"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    تعداد
                  </label>
                  <input
                    id="init-p-qty"
                    type="number"
                    min="0"
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      recalcTotal(e.target.value, unitPrice);
                    }}
                    placeholder="۰"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="init-p-unit"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    قیمت واحد (تومان)
                  </label>
                  <input
                    id="init-p-unit"
                    type="number"
                    min="0"
                    value={unitPrice}
                    onChange={(e) => {
                      setUnitPrice(e.target.value);
                      recalcTotal(quantity, e.target.value);
                    }}
                    placeholder="۰"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="init-p-total"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    قیمت کل (قابل تخفیف)
                  </label>
                  <input
                    id="init-p-total"
                    type="number"
                    min="0"
                    value={totalPrice}
                    onChange={(e) => setTotalPrice(e.target.value)}
                    placeholder="محاسبه خودکار"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="init-p-vendor"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    فروشنده
                  </label>
                  <input
                    id="init-p-vendor"
                    type="text"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="مثلاً لیون الکترونیک"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="init-p-link"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    لینک خرید
                  </label>
                  <input
                    id="init-p-link"
                    type="url"
                    dir="ltr"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="init-p-notes"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  یادداشت خرید
                </label>
                <input
                  id="init-p-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-60"
            >
              <Plus size={16} />
              <span>{saving ? 'در حال ذخیره…' : part ? 'ذخیره تغییرات' : 'ثبت قطعه'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
