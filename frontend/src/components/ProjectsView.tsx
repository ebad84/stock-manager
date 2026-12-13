import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import { renderSafeMarkdown } from '../lib/security';
import type { ProjectStatus, ProjectSummary } from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { JalaliDateInput } from './JalaliDateInput';

const STATUS_LABELS: Record<ProjectStatus, { text: string; cls: string }> = {
  active: { text: 'فعال', cls: 'text-emerald-700 dark:text-emerald-400 font-semibold' },
  paused: { text: 'متوقف', cls: 'text-amber-700 dark:text-amber-400 font-semibold' },
  completed: { text: 'تمام‌شده', cls: 'text-slate-500 dark:text-slate-400 font-medium' },
};

interface ProjectsViewProps {
  projects: ProjectSummary[];
  loading: boolean;
  statusFilter: ProjectStatus | '';
  onChangeStatusFilter: (next: ProjectStatus | '') => void;
  onOpenProject: (id: number) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}

export function ProjectsView({
  projects,
  loading,
  statusFilter,
  onChangeStatusFilter,
  onOpenProject,
  onRefresh,
  onToast,
  createModalOpen,
  onCloseCreateModal,
}: ProjectsViewProps) {
  const [editing, setEditing] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const tabs: Array<{ value: ProjectStatus | ''; label: string }> = [
    { value: '', label: 'همه' },
    { value: 'active', label: 'فعال' },
    { value: 'paused', label: 'متوقف' },
    { value: 'completed', label: 'تمام‌شده' },
  ];

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteProject(deleting.id);
      setDeleting(null);
      await onRefresh();
      onToast('success', 'پروژه حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف پروژه');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Status Filter Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="فیلتر وضعیت پروژه"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
        >
          {tabs.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeStatusFilter(tab.value)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sepia-card dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {toPersianDigits(projects.length)} پروژه
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">در حال بارگذاری…</div>
        ) : projects.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            پروژه‌ای با این وضعیت ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">نام پروژه</th>
                  <th className="text-right py-3 px-4 font-medium">وضعیت</th>
                  <th className="text-left py-3 px-4 font-medium">قطعات فعال</th>
                  <th className="text-left py-3 px-4 font-medium">هزینه قطعات</th>
                  <th className="text-right py-3 px-4 font-medium">تاریخ شروع</th>
                  <th className="text-left py-3 px-5 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {projects.map((proj) => {
                  const st = STATUS_LABELS[proj.status];
                  return (
                    <tr
                      key={proj.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj.id)}
                          className="font-semibold text-slate-900 dark:text-white hover:text-blue-700 dark:hover:text-blue-400 text-right"
                        >
                          {proj.name}
                        </button>
                        {proj.invoiceCount > 0 && (
                          <div className="mt-0.5 text-[11px] text-[#7a5436] dark:text-[#d9a773] tabular-nums">
                            {toPersianDigits(proj.invoiceCount)} فاکتور متصل ·{' '}
                            {formatMoney(proj.invoicesTotalCost)} ت
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <span className={st.cls}>{st.text}</span>
                      </td>
                      <td className="py-3.5 px-4 text-left tabular-nums text-slate-700 dark:text-slate-300">
                        {toPersianDigits(proj.activePartUnits)} عدد ({toPersianDigits(proj.partCount)}{' '}
                        ردیف)
                      </td>
                      <td className="py-3.5 px-4 text-left font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {formatMoney(proj.totalCost)} ت
                      </td>
                      <td className="py-3.5 px-4 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {proj.startedAt || '—'}
                      </td>
                      <td className="py-3.5 px-5 text-left">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(proj)}
                            aria-label={`ویرایش پروژه ${proj.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(proj)}
                            aria-label={`حذف پروژه ${proj.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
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
        <ProjectFormModal
          project={editing}
          onClose={() => {
            setEditing(null);
            onCloseCreateModal();
          }}
          onSaved={async (saved) => {
            const wasEdit = editing !== null;
            setEditing(null);
            onCloseCreateModal();
            await onRefresh();
            onToast('success', wasEdit ? 'پروژه به‌روزرسانی شد.' : 'پروژه جدید ساخته شد.');
            if (!wasEdit) onOpenProject(saved.id);
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="حذف پروژه"
        message={
          deleting
            ? `آیا از حذف پروژه «${deleting.name}» مطمئن هستید؟ قطعات اختصاص‌یافته به این پروژه دوباره آزاد می‌شوند.`
            : ''
        }
        confirmLabel="حذف پروژه"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

interface ProjectFormModalProps {
  project: ProjectSummary | null;
  onClose: () => void;
  onSaved: (proj: ProjectSummary) => Promise<void>;
  onError: (msg: string) => void;
}

export function ProjectFormModal({ project, onClose, onSaved, onError }: ProjectFormModalProps) {
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'active');
  const [startedAt, setStartedAt] = useState(project?.startedAt ?? jalaliTodayStr());
  const [completedAt, setCompletedAt] = useState(project?.completedAt ?? '');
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
    if (!name.trim()) {
      onError('نام پروژه الزامی است.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name: name.trim(), description, status, startedAt, completedAt };
      const saved = project
        ? await api.updateProject(project.id, payload)
        : await api.createProject(payload);
      await onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خطا در ذخیره پروژه');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]">
          <h2
            id="project-modal-title"
            className="text-base font-bold text-slate-900 dark:text-white"
          >
            {project ? 'ویرایش پروژه' : 'ساخت پروژه جدید'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن فرم پروژه"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="proj-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                نام پروژه *
              </label>
              <input
                id="proj-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="proj-status"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                وضعیت
              </label>
              <select
                id="proj-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="active">فعال</option>
                <option value="paused">متوقف</option>
                <option value="completed">تمام‌شده</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <JalaliDateInput
              id="proj-start"
              label="تاریخ شروع"
              value={startedAt}
              onChange={setStartedAt}
            />
            <JalaliDateInput
              id="proj-end"
              label="تاریخ اتمام"
              value={completedAt}
              onChange={setCompletedAt}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proj-desc"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                توضیحات و مستندات (Markdown)
              </label>
              <textarea
                id="proj-desc"
                rows={7}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="## هدف پروژه&#10;- لیست امکانات&#10;توضیحات فنی…"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm leading-relaxed"
              />
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                پیش‌نمایش ایمن Markdown
              </span>
              <div
                className="h-[178px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 text-sm md-content"
                dangerouslySetInnerHTML={{
                  __html:
                    renderSafeMarkdown(description) ||
                    '<p class="text-slate-400">هم‌زمان با تایپ، پیش‌نمایش اینجا نمایش داده می‌شود…</p>',
                }}
              />
            </div>
          </div>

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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
            >
              <Plus size={16} />
              <span>{saving ? 'در حال ذخیره…' : project ? 'ذخیره تغییرات' : 'ساخت پروژه'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
