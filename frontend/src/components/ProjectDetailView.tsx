import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, fileToDataUrl } from '../api';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import { renderSafeMarkdown } from '../lib/security';
import type { OrganizationSummary, PartSummary, ProjectDetailDTO } from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { JalaliDateInput } from './JalaliDateInput';
import { PartImage } from './PartImage';
import { ProjectFormModal } from './ProjectsView';

interface ProjectDetailViewProps {
  detail: ProjectDetailDTO;
  allParts: PartSummary[];
  orgs: OrganizationSummary[];
  onBack: () => void;
  onOpenPart: (id: number) => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function ProjectDetailView({
  detail,
  allParts,
  orgs,
  onBack,
  onOpenPart,
  onRefresh,
  onDeleted,
  onToast,
}: ProjectDetailViewProps) {
  const { project, parts, images } = detail;

  const [editOpen, setEditOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add part form
  const [partId, setPartId] = useState('');
  const [orgId, setOrgId] = useState('');
  const [qtyUsed, setQtyUsed] = useState('1');
  const [dateAssigned, setDateAssigned] = useState(jalaliTodayStr());
  const [partNotes, setPartNotes] = useState('');

  // Return inline state per projectPartId
  const [returnInputs, setReturnInputs] = useState<Record<number, string>>({});

  // Project image upload
  const [imgCaption, setImgCaption] = useState('');
  const [imgDataUrl, setImgDataUrl] = useState('');

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partId) {
      onToast('error', 'قطعه را انتخاب کنید.');
      return;
    }
    setBusy(true);
    try {
      await api.addProjectPart(project.id, {
        partId: Number(partId),
        organizationId: orgId ? Number(orgId) : null,
        quantityUsed: Number(qtyUsed) || 1,
        dateAssigned,
        notes: partNotes,
      });
      setPartId('');
      setQtyUsed('1');
      setPartNotes('');
      await onRefresh();
      onToast('success', 'قطعه به پروژه اختصاص داده شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در افزودن قطعه');
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async (ppId: number, maxActive: number) => {
    const qty = Number(returnInputs[ppId] || maxActive);
    setBusy(true);
    try {
      await api.returnProjectPart(project.id, ppId, qty);
      setReturnInputs((prev) => ({ ...prev, [ppId]: '' }));
      await onRefresh();
      onToast('success', `${toPersianDigits(qty)} عدد به انبار برگشت داده شد.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در برگشت قطعه');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePart = async (ppId: number) => {
    setBusy(true);
    try {
      await api.removeProjectPart(project.id, ppId);
      await onRefresh();
      onToast('success', 'قطعه از پروژه حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف قطعه از پروژه');
    } finally {
      setBusy(false);
    }
  };

  const handleAddImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imgDataUrl) {
      onToast('error', 'لطفاً یک تصویر انتخاب کنید.');
      return;
    }
    setBusy(true);
    try {
      await api.addProjectImage(project.id, { imageDataUrl: imgDataUrl, caption: imgCaption });
      setImgDataUrl('');
      setImgCaption('');
      await onRefresh();
      onToast('success', 'تصویر داکیومنت اضافه شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در آپلود تصویر');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveImage = async (imgId: number) => {
    setBusy(true);
    try {
      await api.removeProjectImage(project.id, imgId);
      await onRefresh();
      onToast('success', 'تصویر حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف تصویر');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProject = async () => {
    setBusy(true);
    try {
      await api.deleteProject(project.id);
      setDeleteOpen(false);
      onToast('success', 'پروژه حذف شد.');
      await onDeleted();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف پروژه');
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    project.status === 'active'
      ? 'فعال'
      : project.status === 'paused'
        ? 'متوقف'
        : 'تمام‌شده';

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowRight size={16} />
          <span>بازگشت به فهرست پروژه‌ها</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {project.status !== 'completed' && (
            <button
              type="button"
              onClick={() => setCompleteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
            >
              <CheckCircle2 size={15} />
              <span>اتمام پروژه و برگشت قطعات</span>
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

      {/* Overview & Markdown Docs */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{project.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span
                className={
                  project.status === 'active'
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : project.status === 'paused'
                      ? 'text-amber-700 dark:text-amber-400 font-semibold'
                      : 'text-slate-500'
                }
              >
                وضعیت: {statusText}
              </span>
              <span>·</span>
              <span>شروع: {project.startedAt || '—'}</span>
              {project.completedAt && (
                <>
                  <span>·</span>
                  <span>اتمام: {project.completedAt}</span>
                </>
              )}
            </div>
          </div>

          <div className="text-left">
            <div className="text-xs text-slate-500 dark:text-slate-400">هزینه قطعات در استفاده</div>
            <div className="mt-0.5 text-xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {formatMoney(project.totalCost)} تومان
            </div>
          </div>
        </div>

        {project.description && (
          <div
            className="pt-4 border-t border-slate-100 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300 md-content"
            dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(project.description) }}
          />
        )}
      </section>

      {/* Allocated Parts */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            قطعات اختصاص‌یافته به پروژه
          </h3>
        </div>

        {/* Add Part Form */}
        <form
          onSubmit={handleAddPart}
          className="p-5 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div className="lg:col-span-2">
            <label
              htmlFor="pp-part"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              انتخاب قطعه
            </label>
            <select
              id="pp-part"
              value={partId}
              onChange={(e) => setPartId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="">— انتخاب قطعه —</option>
              {allParts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (آزاد: {toPersianDigits(p.quantityFree)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="pp-org"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              سازمان مبدأ
            </label>
            <select
              id="pp-org"
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="">همه سازمان‌ها</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="pp-qty"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              تعداد
            </label>
            <input
              id="pp-qty"
              type="number"
              min="1"
              value={qtyUsed}
              onChange={(e) => setQtyUsed(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
          <JalaliDateInput
            id="pp-date"
            label="تاریخ اختصاص"
            value={dateAssigned}
            onChange={setDateAssigned}
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-60"
          >
            <Plus size={15} />
            <span>افزودن قطعه</span>
          </button>
        </form>

        {/* Parts List */}
        {parts.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز قطعه‌ای به این پروژه اختصاص داده نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">قطعه</th>
                  <th className="text-right py-3 px-4 font-medium">سازمان</th>
                  <th className="text-left py-3 px-4 font-medium">استفاده / برگشت / فعال</th>
                  <th className="text-left py-3 px-4 font-medium">هزینه فعال</th>
                  <th className="text-left py-3 px-5 font-medium">برگشت به انبار / حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {parts.map((pp) => (
                  <tr key={pp.id}>
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenPart(pp.partId)}
                        className="font-medium text-blue-700 dark:text-blue-400 hover:underline text-right"
                      >
                        {pp.partName}
                      </button>
                      {pp.notes && (
                        <div className="text-xs text-slate-500 dark:text-slate-400">{pp.notes}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {pp.organizationName || '—'}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      <span>{toPersianDigits(pp.quantityUsed)}</span>
                      <span className="text-slate-400"> / {toPersianDigits(pp.quantityReturned)} / </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {toPersianDigits(pp.quantityActive)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-left font-mono text-xs tabular-nums">
                      {formatMoney(pp.activeCost)} ت
                    </td>
                    <td className="py-3 px-5 text-left">
                      <div className="inline-flex items-center gap-1.5">
                        {pp.quantityActive > 0 && (
                          <>
                            <input
                              type="number"
                              min="1"
                              max={pp.quantityActive}
                              aria-label={`تعداد برگشت ${pp.partName}`}
                              value={returnInputs[pp.id] ?? String(pp.quantityActive)}
                              onChange={(e) =>
                                setReturnInputs((prev) => ({ ...prev, [pp.id]: e.target.value }))
                              }
                              className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReturn(pp.id, pp.quantityActive)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <RotateCcw size={13} />
                              <span>برگشت</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemovePart(pp.id)}
                          aria-label={`حذف ${pp.partName} از پروژه`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Project Documentation Gallery */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            تصاویر مستندات و شماتیک پروژه
          </h3>
        </div>

        <form
          onSubmit={handleAddImage}
          className="p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 flex flex-wrap items-center gap-3"
        >
          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload size={15} />
            <span>{imgDataUrl ? 'تصویر انتخاب شد' : 'انتخاب تصویر'}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setImgDataUrl(await fileToDataUrl(file));
              }}
            />
          </label>
          <input
            type="text"
            aria-label="توضیح تصویر"
            value={imgCaption}
            onChange={(e) => setImgCaption(e.target.value)}
            placeholder="توضیح کوتاه تصویر (مثلاً شماتیک مدار)…"
            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !imgDataUrl}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
          >
            آپلود تصویر
          </button>
        </form>

        {images.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز تصویری برای این پروژه ثبت نشده است.
          </div>
        ) : (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {images.map((img) => (
              <figure
                key={img.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden"
              >
                <PartImage
                  src={img.imagePath}
                  alt={img.caption || project.name}
                  size="lg"
                  className="w-full aspect-[4/3]"
                />
                <figcaption className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="truncate">{img.caption || 'بدون توضیح'}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(img.id)}
                    aria-label="حذف تصویر پروژه"
                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 size={14} />
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </section>

      {/* Modals */}
      {editOpen && (
        <ProjectFormModal
          project={project}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await onRefresh();
            onToast('success', 'اطلاعات پروژه به‌روزرسانی شد.');
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      {completeOpen && (
        <CompleteProjectModal
          projectId={project.id}
          projectName={project.name}
          parts={parts}
          onClose={() => setCompleteOpen(false)}
          onCompleted={async (returnedTotal) => {
            setCompleteOpen(false);
            await onRefresh();
            onToast(
              'success',
              `پروژه به اتمام رسید و ${toPersianDigits(returnedTotal)} قطعه به انبار برگشت.`,
            );
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="حذف پروژه"
        message={`آیا از حذف پروژه «${project.name}» اطمینان دارید؟`}
        confirmLabel="حذف پروژه"
        busy={busy}
        onConfirm={handleDeleteProject}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}

function CompleteProjectModal({
  projectId,
  projectName,
  parts,
  onClose,
  onCompleted,
  onError,
}: {
  projectId: number;
  projectName: string;
  parts: ProjectDetailDTO['parts'];
  onClose: () => void;
  onCompleted: (returnedTotal: number) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const activeParts = parts.filter((p) => p.quantityActive > 0);
  const [completedAt, setCompletedAt] = useState(jalaliTodayStr());
  const [returnsMap, setReturnsMap] = useState<Record<number, number>>(() =>
    Object.fromEntries(activeParts.map((p) => [p.id, 0])),
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.completeProject(projectId, {
        completedAt,
        returns: activeParts.map((p) => ({
          projectPartId: p.id,
          quantityReturn: returnsMap[p.id] ?? 0,
        })),
      });
      await onCompleted(res.returnedTotal);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خطا در اتمام پروژه');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-proj-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="complete-proj-title" className="text-base font-bold text-slate-900 dark:text-white">
            اتمام پروژه «{projectName}»
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره اتمام پروژه"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <JalaliDateInput
            id="comp-date"
            label="تاریخ اتمام پروژه"
            value={completedAt}
            onChange={setCompletedAt}
          />

          {activeParts.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  کدام قطعات به انبار برگردند؟
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setReturnsMap(Object.fromEntries(activeParts.map((p) => [p.id, p.quantityActive])))
                  }
                  className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
                >
                  برگشت همه قطعات
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {activeParts.map((p) => (
                  <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {p.partName}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        در استفاده فعلی: {toPersianDigits(p.quantityActive)} عدد
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={p.quantityActive}
                      aria-label={`تعداد برگشتی ${p.partName}`}
                      value={returnsMap[p.id] ?? 0}
                      onChange={(e) =>
                        setReturnsMap((prev) => ({
                          ...prev,
                          [p.id]: Math.max(0, Math.min(p.quantityActive, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">قطعه فعالی در این پروژه باقی نمانده است.</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-60"
            >
              {saving ? 'در حال ثبت…' : 'تأیید اتمام پروژه'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
