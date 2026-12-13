import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Pencil,
  Plus,
  Rocket,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { formatMoney, toPersianDigits } from '../lib/jalali';
import type { IdeaDetailDTO, IdeaStatus, IdeaSummary, PartSummary } from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { PriceInput } from './PriceInput';

const IDEA_STATUS: Record<IdeaStatus, { label: string; cls: string }> = {
  pending: { label: 'در انتظار', cls: 'text-amber-700 dark:text-amber-400 font-semibold' },
  active: { label: 'در حال بررسی', cls: 'text-blue-700 dark:text-blue-400 font-semibold' },
  done: { label: 'تبدیل‌شده / انجام‌شده', cls: 'text-emerald-700 dark:text-emerald-400 font-semibold' },
  cancelled: { label: 'لغوشده', cls: 'text-slate-500 dark:text-slate-400' },
};

interface IdeasViewProps {
  ideas: IdeaSummary[];
  loading: boolean;
  onOpenIdea: (id: number) => void;
  onOpenProject: (id: number) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}

export function IdeasView({
  ideas,
  loading,
  onOpenIdea,
  onOpenProject,
  onRefresh,
  onToast,
  createModalOpen,
  onCloseCreateModal,
}: IdeasViewProps) {
  const [editing, setEditing] = useState<IdeaSummary | null>(null);
  const [deleting, setDeleting] = useState<IdeaSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteIdea(deleting.id);
      setDeleting(null);
      await onRefresh();
      onToast('success', 'ایده حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف ایده');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">در حال بارگذاری…</div>
        ) : ideas.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز ایده‌ای ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">عنوان ایده</th>
                  <th className="text-right py-3 px-4 font-medium">وضعیت</th>
                  <th className="text-left py-3 px-4 font-medium">قطعات (موجود / خریدنی)</th>
                  <th className="text-left py-3 px-4 font-medium">برآورد خرید جدید</th>
                  <th className="text-left py-3 px-4 font-medium">برآورد کل</th>
                  <th className="text-left py-3 px-5 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {ideas.map((idea) => {
                  const st = IDEA_STATUS[idea.status];
                  return (
                    <tr
                      key={idea.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() => onOpenIdea(idea.id)}
                          className="font-semibold text-slate-900 dark:text-white hover:text-blue-700 dark:hover:text-blue-400 text-right"
                        >
                          {idea.title}
                        </button>
                        {idea.convertedToProjectId && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            تبدیل‌شده به{' '}
                            <button
                              type="button"
                              onClick={() => onOpenProject(idea.convertedToProjectId!)}
                              className="text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              {idea.convertedProjectName || 'پروژه'}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={st.cls}>{st.label}</span>
                      </td>
                      <td className="py-3.5 px-4 text-left tabular-nums text-xs">
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                          {toPersianDigits(idea.haveCount)} موجود
                        </span>
                        <span className="text-slate-400"> · </span>
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          {toPersianDigits(idea.needBuyCount)} نیاز به خرید
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-left font-mono text-xs tabular-nums">
                        {formatMoney(idea.buyCost)} ت
                      </td>
                      <td className="py-3.5 px-4 text-left font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {formatMoney(idea.totalEstimatedCost)} ت
                      </td>
                      <td className="py-3.5 px-5 text-left">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(idea)}
                            aria-label={`ویرایش ایده ${idea.title}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(idea)}
                            aria-label={`حذف ایده ${idea.title}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-600"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(createModalOpen || editing !== null) && (
        <IdeaFormModal
          idea={editing}
          onClose={() => {
            setEditing(null);
            onCloseCreateModal();
          }}
          onSaved={async (saved) => {
            const wasEdit = editing !== null;
            setEditing(null);
            onCloseCreateModal();
            await onRefresh();
            onToast('success', wasEdit ? 'ایده به‌روزرسانی شد.' : 'ایده جدید ثبت شد.');
            if (!wasEdit) onOpenIdea(saved.id);
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="حذف ایده"
        message={deleting ? `آیا از حذف ایده «${deleting.title}» مطمئن هستید؟` : ''}
        confirmLabel="حذف ایده"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

interface IdeaDetailViewProps {
  detail: IdeaDetailDTO;
  allParts: PartSummary[];
  onBack: () => void;
  onOpenPart: (id: number) => void;
  onOpenProject: (id: number) => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function IdeaDetailView({
  detail,
  allParts,
  onBack,
  onOpenPart,
  onOpenProject,
  onRefresh,
  onDeleted,
  onToast,
}: IdeaDetailViewProps) {
  const { idea, have, needBuy } = detail;
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add part form
  const [mode, setMode] = useState<'existing' | 'manual'>('existing');
  const [partId, setPartId] = useState('');
  const [manualName, setManualName] = useState('');
  const [qty, setQty] = useState('1');
  const [estPrice, setEstPrice] = useState('');
  const [notes, setNotes] = useState('');

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addIdeaPart(idea.id, {
        mode,
        partId: mode === 'existing' ? Number(partId) || null : null,
        partNameManual: mode === 'manual' ? manualName : undefined,
        quantityNeeded: Number(qty) || 1,
        estimatedPrice: mode === 'manual' ? Number(estPrice) || 0 : undefined,
        notes,
      });
      setPartId('');
      setManualName('');
      setQty('1');
      setEstPrice('');
      setNotes('');
      await onRefresh();
      onToast('success', 'قطعه موردنیاز به ایده اضافه شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در افزودن قطعه');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePart = async (ipId: number) => {
    setBusy(true);
    try {
      await api.removeIdeaPart(idea.id, ipId);
      await onRefresh();
      onToast('success', 'قطعه از فهرست ایده حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف');
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async () => {
    setBusy(true);
    try {
      const res = await api.convertIdeaToProject(idea.id);
      setConvertOpen(false);
      const skippedMsg =
        res.skippedParts.length > 0
          ? ` (${toPersianDigits(res.skippedParts.length)} مورد به دلیل نبود موجودی یا خریدنی بودن رد شد)`
          : '';
      onToast(
        'success',
        `ایده به پروژه تبدیل شد — ${toPersianDigits(res.addedCount)} قطعه اختصاص یافت${skippedMsg}.`,
      );
      onOpenProject(res.project.id);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در تبدیل به پروژه');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await api.deleteIdea(idea.id);
      setDeleteOpen(false);
      onToast('success', 'ایده حذف شد.');
      await onDeleted();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف ایده');
    } finally {
      setBusy(false);
    }
  };

  const parsedLinks = idea.links
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowRight size={16} />
          <span>بازگشت به فهرست ایده‌ها</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {idea.convertedToProjectId ? (
            <button
              type="button"
              onClick={() => onOpenProject(idea.convertedToProjectId!)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
            >
              <span>مشاهده پروژه ساخته‌شده</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConvertOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <Rocket size={14} />
              <span>تبدیل به پروژه</span>
            </button>
          )}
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
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 whitespace-nowrap"
          >
            <Trash2 size={14} />
            <span>حذف</span>
          </button>
        </div>
      </div>

      {/* Header Summary */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{idea.title}</h2>
            <div className="mt-1 text-xs">
              <span className={IDEA_STATUS[idea.status].cls}>
                وضعیت: {IDEA_STATUS[idea.status].label}
              </span>
            </div>
            {idea.description && (
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
                {idea.description}
              </p>
            )}
            {parsedLinks.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-3">
                {parsedLinks.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <ExternalLink size={12} />
                    <span className="truncate max-w-xs" dir="ltr">
                      {url}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-6 text-left shrink-0">
            <div>
              <div className="text-xs text-slate-500">بودجه خرید قطعات جدید</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                {formatMoney(idea.buyCost)} ت
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">برآورد کل پروژه</div>
              <div className="mt-0.5 text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                {formatMoney(idea.totalEstimatedCost)} ت
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Add Needed Part */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            افزودن قطعه موردنیاز به ایده
          </h3>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('existing')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                mode === 'existing'
                  ? 'bg-sepia-card dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              از انبار موجود
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                mode === 'manual'
                  ? 'bg-sepia-card dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              قطعه جدید (نیاز به خرید)
            </button>
          </div>
        </div>

        <form onSubmit={handleAddPart} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          {mode === 'existing' ? (
            <div className="lg:col-span-2">
              <label htmlFor="ip-part" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                قطعه انبار
              </label>
              <select
                id="ip-part"
                value={partId}
                onChange={(e) => setPartId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">— انتخاب کنید —</option>
                {allParts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (آزاد: {toPersianDigits(p.quantityFree)})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="ip-manual" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  نام قطعه خریدنی
                </label>
                <input
                  id="ip-manual"
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="مثلاً سنسور RFID RC522"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="ip-price" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  قیمت تخمینی واحد (تومان)
                </label>
                <PriceInput
                  id="ip-price"
                  value={estPrice}
                  onChange={setEstPrice}
                  placeholder="۰"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor="ip-qty" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              تعداد موردنیاز
            </label>
            <input
              id="ip-qty"
              type="number"
              min="1"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="ip-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              یادداشت
            </label>
            <input
              id="ip-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-60"
          >
            <Plus size={15} />
            <span>افزودن</span>
          </button>
        </form>
      </section>

      {/* Split Lists: In Stock vs Need to Buy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              قطعات موجود در انبار ({toPersianDigits(have.length)})
            </h3>
          </div>
          {have.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">قطعه‌ای از انبار انتخاب نشده است.</div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {have.map((ip) => {
                const enough = (ip.inStockFree ?? 0) >= ip.quantityNeeded;
                return (
                  <li key={ip.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => ip.partId && onOpenPart(ip.partId)}
                        className="text-sm font-medium text-blue-700 dark:text-blue-400 hover:underline text-right"
                      >
                        {ip.displayName}
                      </button>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        نیاز: {toPersianDigits(ip.quantityNeeded)} · آزاد در انبار:{' '}
                        <span className={enough ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                          {toPersianDigits(ip.inStockFree ?? 0)}
                        </span>
                        {ip.notes && ` · ${ip.notes}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemovePart(ip.id)}
                      aria-label={`حذف ${ip.displayName}`}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              فهرست خرید جدید ({toPersianDigits(needBuy.length)})
            </h3>
            <span className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
              جمع: {formatMoney(idea.buyCost)} ت
            </span>
          </div>
          {needBuy.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">قطعه جدیدی برای خرید ثبت نشده است.</div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {needBuy.map((ip) => (
                <li key={ip.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {ip.displayName}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {toPersianDigits(ip.quantityNeeded)} عدد × {formatMoney(ip.estimatedPrice)} ت ={' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {formatMoney(ip.lineEstimatedCost)} ت
                      </strong>
                      {ip.notes && ` · ${ip.notes}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemovePart(ip.id)}
                    aria-label={`حذف ${ip.displayName}`}
                    className="p-1.5 rounded text-slate-400 hover:text-rose-600 shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editOpen && (
        <IdeaFormModal
          idea={idea}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await onRefresh();
            onToast('success', 'ایده به‌روزرسانی شد.');
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={convertOpen}
        title="تبدیل ایده به پروژه فعال"
        message={`پروژه «${idea.title}» ایجاد می‌شود و تمام قطعات موجود با موجودی آزاد کافی به‌صورت خودکار به آن اختصاص داده می‌شوند.`}
        confirmLabel="تبدیل به پروژه"
        danger={false}
        busy={busy}
        onConfirm={handleConvert}
        onCancel={() => setConvertOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="حذف ایده"
        message={`آیا از حذف ایده «${idea.title}» اطمینان دارید؟`}
        confirmLabel="حذف ایده"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}

function IdeaFormModal({
  idea,
  onClose,
  onSaved,
  onError,
}: {
  idea: IdeaSummary | null;
  onClose: () => void;
  onSaved: (idea: IdeaSummary) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [title, setTitle] = useState(idea?.title ?? '');
  const [description, setDescription] = useState(idea?.description ?? '');
  const [links, setLinks] = useState(idea?.links ?? '');
  const [status, setStatus] = useState<IdeaStatus>(idea?.status ?? 'pending');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onError('عنوان ایده الزامی است.');
      return;
    }
    setSaving(true);
    try {
      const payload = { title: title.trim(), description, links, status };
      const saved = idea ? await api.updateIdea(idea.id, payload) : await api.createIdea(payload);
      await onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خطا در ذخیره ایده');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="idea-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="idea-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
            {idea ? 'ویرایش ایده' : 'ثبت ایده جدید'}
          </h2>
          <button type="button" onClick={onClose} aria-label="بستن فرم ایده" className="p-1.5 text-slate-400">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label htmlFor="idea-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              عنوان ایده *
            </label>
            <input
              id="idea-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="idea-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              وضعیت
            </label>
            <select
              id="idea-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as IdeaStatus)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="pending">در انتظار</option>
              <option value="active">در حال بررسی</option>
              <option value="done">انجام‌شده</option>
              <option value="cancelled">لغوشده</option>
            </select>
          </div>
          <div>
            <label htmlFor="idea-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              توضیحات
            </label>
            <textarea
              id="idea-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="idea-links" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              لینک‌های مرجع (هر لینک در یک خط)
            </label>
            <textarea
              id="idea-links"
              rows={2}
              dir="ltr"
              value={links}
              onChange={(e) => setLinks(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700">
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره…' : idea ? 'ذخیره تغییرات' : 'ثبت ایده'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
