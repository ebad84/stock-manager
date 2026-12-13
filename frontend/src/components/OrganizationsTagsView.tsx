import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { formatMoney, toPersianDigits } from '../lib/jalali';
import type { OrganizationSummary, TagSummary } from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';

// ---------------------------------------------------------------------------
// Organizations View
// ---------------------------------------------------------------------------
interface OrganizationsViewProps {
  orgs: OrganizationSummary[];
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function OrganizationsView({ orgs, onRefresh, onToast }: OrganizationsViewProps) {
  const [newName, setNewName] = useState('');
  const [draftNames, setDraftNames] = useState<Record<number, string>>({});
  const [deleting, setDeleting] = useState<OrganizationSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await api.createOrganization(newName.trim());
      setNewName('');
      await onRefresh();
      onToast('success', 'سازمان جدید اضافه شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ثبت سازمان');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (org: OrganizationSummary) => {
    const next = (draftNames[org.id] ?? org.name).trim();
    if (!next || next === org.name) return;
    setBusy(true);
    try {
      await api.updateOrganization(org.id, next);
      await onRefresh();
      onToast('success', 'نام سازمان به‌روزرسانی شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ویرایش سازمان');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteOrganization(deleting.id);
      setDeleting(null);
      await onRefresh();
      onToast('success', 'سازمان حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف سازمان');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-5 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
      >
        <div className="flex-1">
          <label
            htmlFor="new-org-name"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            افزودن سازمان یا تأمین‌کننده جدید
          </label>
          <input
            id="new-org-name"
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مثلاً آزمایشگاه دانشگاه، شرکت X، فروشگاه Y…"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-60"
        >
          <Plus size={15} />
          <span>افزودن سازمان</span>
        </button>
      </form>

      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                <th className="text-right py-3 px-5 font-medium">نام سازمان</th>
                <th className="text-left py-3 px-4 font-medium">تعداد خرید</th>
                <th className="text-left py-3 px-4 font-medium">آزاد / کل قطعات</th>
                <th className="text-left py-3 px-4 font-medium">فاکتورها</th>
                <th className="text-left py-3 px-4 font-medium">ارزش خریدها</th>
                <th className="text-left py-3 px-5 font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {orgs.map((org) => {
                const draft = draftNames[org.id] ?? org.name;
                const dirty = draft.trim() !== org.name;
                return (
                  <tr key={org.id}>
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-2 max-w-xs">
                        <input
                          type="text"
                          aria-label={`نام سازمان ${org.name}`}
                          value={draft}
                          onChange={(e) =>
                            setDraftNames((prev) => ({ ...prev, [org.id]: e.target.value }))
                          }
                          className="w-full rounded-lg border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 bg-transparent focus:bg-sepia-ivory dark:focus:bg-slate-950 px-2 py-1 text-sm font-medium focus:outline-none"
                        />
                        {org.isSelf && (
                          <span className="text-xs text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0">
                            (شخصی)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      {toPersianDigits(org.purchaseCount)}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {toPersianDigits(org.freeQuantity)}
                      </span>
                      <span className="text-slate-400"> / {toPersianDigits(org.totalQuantity)}</span>
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums">
                      {toPersianDigits(org.invoiceCount)}
                    </td>
                    <td className="py-3 px-4 text-left font-mono text-xs tabular-nums">
                      {formatMoney(org.totalValue)} ت
                    </td>
                    <td className="py-3 px-5 text-left">
                      <div className="inline-flex items-center gap-1.5">
                        {dirty && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleUpdate(org)}
                            aria-label={`ذخیره نام جدید ${org.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800"
                          >
                            <Check size={13} />
                            <span>ذخیره</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={org.isSelf || busy}
                          onClick={() => setDeleting(org)}
                          aria-label={`حذف سازمان ${org.name}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:cursor-not-allowed"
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
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title="حذف سازمان"
        message={deleting ? `آیا از حذف سازمان «${deleting.name}» اطمینان دارید؟` : ''}
        confirmLabel="حذف سازمان"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tags View
// ---------------------------------------------------------------------------
interface TagsViewProps {
  tags: TagSummary[];
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function TagsView({ tags, onRefresh, onToast }: TagsViewProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#2563eb');
  const [drafts, setDrafts] = useState<Record<number, { name: string; color: string }>>({});
  const [deleting, setDeleting] = useState<TagSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await api.createTag(newName.trim(), newColor);
      setNewName('');
      await onRefresh();
      onToast('success', 'تگ جدید اضافه شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ایجاد تگ');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (tag: TagSummary) => {
    const d = drafts[tag.id] ?? { name: tag.name, color: tag.color };
    if (!d.name.trim()) return;
    setBusy(true);
    try {
      await api.updateTag(tag.id, d.name.trim(), d.color);
      await onRefresh();
      onToast('success', 'تگ به‌روزرسانی شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ویرایش تگ');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteTag(deleting.id);
      setDeleting(null);
      await onRefresh();
      onToast('success', 'تگ حذف شد.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف تگ');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-5 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
      >
        <div className="flex-1">
          <label
            htmlFor="new-tag-name"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            نام تگ جدید
          </label>
          <input
            id="new-tag-name"
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="مثلاً درایور موتور، باتری، کانکتور…"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="new-tag-color"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            رنگ
          </label>
          <input
            id="new-tag-color"
            type="color"
            value={newColor}
            onChange={(e) => setNewColor(e.target.value)}
            className="h-9 w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 p-1 cursor-pointer"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-60"
        >
          <Plus size={15} />
          <span>افزودن تگ</span>
        </button>
      </form>

      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                <th className="text-right py-3 px-5 font-medium">نام و رنگ تگ</th>
                <th className="text-left py-3 px-4 font-medium">تعداد قطعات</th>
                <th className="text-left py-3 px-5 font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {tags.map((tag) => {
                const d = drafts[tag.id] ?? { name: tag.name, color: tag.color };
                const dirty = d.name.trim() !== tag.name || d.color !== tag.color;
                return (
                  <tr key={tag.id}>
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3 max-w-md">
                        <input
                          type="color"
                          aria-label={`رنگ تگ ${tag.name}`}
                          value={d.color}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [tag.id]: { ...d, color: e.target.value },
                            }))
                          }
                          className="h-7 w-9 rounded border border-slate-200 dark:border-slate-700 p-0.5 cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          aria-label={`نام تگ ${tag.name}`}
                          value={d.name}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [tag.id]: { ...d, name: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 bg-transparent focus:bg-sepia-ivory dark:focus:bg-slate-950 px-2 py-1 text-sm font-medium focus:outline-none"
                        />
                      </div>
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums text-slate-600 dark:text-slate-300">
                      {toPersianDigits(tag.partCount)}
                    </td>
                    <td className="py-3 px-5 text-left">
                      <div className="inline-flex items-center gap-1.5">
                        {dirty && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSave(tag)}
                            aria-label={`ذخیره تگ ${tag.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800"
                          >
                            <Check size={13} />
                            <span>ذخیره</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleting(tag)}
                          aria-label={`حذف تگ ${tag.name}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600"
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
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title="حذف تگ"
        message={deleting ? `آیا از حذف تگ «${deleting.name}» اطمینان دارید؟` : ''}
        confirmLabel="حذف تگ"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
