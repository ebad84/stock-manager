import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { api, fileToDataUrl } from '../api';
import { formatJalaliDateTime } from '../lib/jalali';
import type { BackupLog } from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';

interface BackupViewProps {
  logs: BackupLog[];
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function BackupView({ logs, onRefresh, onToast }: BackupViewProps) {
  const [optParts, setOptParts] = useState(true);
  const [optProjects, setOptProjects] = useState(true);
  const [optIdeas, setOptIdeas] = useState(true);
  const [optInvoices, setOptInvoices] = useState(true);
  const [optImages, setOptImages] = useState(true);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { blob, filename } = await api.exportBackup({
        parts: optParts,
        projects: optProjects,
        ideas: optIdeas,
        invoices: optInvoices,
        images: optImages,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await onRefresh();
      onToast('success', `فایل پشتیبان (${filename}) ساخته و دانلود شد.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در تهیه پشتیبان');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedFile) return;
    setBusy(true);
    try {
      if (selectedFile.name.toLowerCase().endsWith('.json')) {
        const text = await selectedFile.text();
        const parsed = JSON.parse(text);
        const res = await api.importBackup({
          filename: selectedFile.name,
          jsonPayload: parsed,
        });
        onToast(
          'success',
          `بازیابی با موفقیت انجام شد. بکاپ خودکار (${res.autoBackupFilename}) ذخیره شد.`,
        );
      } else {
        const dataUrl = await fileToDataUrl(selectedFile);
        const res = await api.importBackup({
          filename: selectedFile.name,
          zipBase64: dataUrl,
        });
        onToast(
          'success',
          `بازیابی با موفقیت انجام شد. بکاپ خودکار (${res.autoBackupFilename}) ذخیره شد.`,
        );
      }
      setSelectedFile(null);
      setConfirmOpen(false);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در بازیابی فایل پشتیبان');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Export */}
        <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              تهیه فایل پشتیبان (Export ZIP)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              خروجی شامل فایل data.json سازگار با نسخه اصلی و تصاویر انتخابی در قالب ZIP خواهد بود.
            </p>

            <form id="backup-export-form" onSubmit={handleExport} className="mt-5 space-y-3">
              {[
                { label: 'قطعات و تاریخچه خریدها', checked: optParts, set: setOptParts },
                { label: 'پروژه‌ها و تخصیص قطعات', checked: optProjects, set: setOptProjects },
                { label: 'ایده‌ها و فهرست خرید', checked: optIdeas, set: setOptIdeas },
                { label: 'فاکتورها و اقلام خرید', checked: optInvoices, set: setOptInvoices },
                { label: 'تصاویر قطعات و پروژه‌ها', checked: optImages, set: setOptImages },
              ].map((item) => (
                <label
                  key={item.label}
                  className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.set(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="submit"
              form="backup-export-form"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
            >
              <Download size={16} />
              <span>{busy ? 'در حال ساخت فایل…' : 'دانلود فایل پشتیبان ZIP'}</span>
            </button>
          </div>
        </section>

        {/* Import */}
        <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              بازیابی از پشتیبان (Import)
            </h2>
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
              هشدار: بازیابی، کل داده‌های فعلی را جایگزین می‌کند. پیش از انجام بازیابی، سیستم به‌طور
              خودکار یک نسخه پشتیبان از وضعیت فعلی ذخیره می‌کند.
            </p>

            <div className="mt-5">
              <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6 text-center cursor-pointer hover:border-blue-500 transition-colors">
                <Upload size={22} className="text-slate-400 mb-2" />
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {selectedFile ? selectedFile.name : 'انتخاب فایل پشتیبان (ZIP یا data.json)'}
                </span>
                <span className="mt-1 text-xs text-slate-400">
                  سازگار با فایل‌های بکاپ نسخه ۱ (Python) و نسخه ۲
                </span>
                <input
                  type="file"
                  accept=".zip,.json"
                  className="sr-only"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={!selectedFile || busy}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40"
            >
              <Upload size={16} />
              <span>شروع بازیابی داده‌ها</span>
            </button>
          </div>
        </section>
      </div>

      {/* History Logs */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">تاریخچه پشتیبان‌گیری</h3>
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز عملیات پشتیبان‌گیری یا بازیابی ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">عملیات</th>
                  <th className="text-right py-3 px-4 font-medium">نام فایل</th>
                  <th className="text-right py-3 px-4 font-medium">جزئیات</th>
                  <th className="text-right py-3 px-4 font-medium">تاریخ</th>
                  <th className="text-left py-3 px-5 font-medium">دانلود</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-5 text-xs font-semibold">
                      <span
                        className={
                          log.action === 'export'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-blue-700 dark:text-blue-400'
                        }
                      >
                        {log.action === 'export' ? 'خروجی (Export)' : 'بازیابی (Import)'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-200" dir="ltr">
                      {log.filename}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                      {log.detail}
                    </td>
                    <td className="py-3 px-4 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {formatJalaliDateTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-5 text-left">
                      {log.action === 'export' && (
                        <a
                          href={`/api/backup/download/${encodeURIComponent(log.filename)}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          <Download size={13} />
                          <span>دانلود</span>
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="تأیید بازیابی پشتیبان"
        message={`تمام داده‌های فعلی با محتوای فایل «${selectedFile?.name ?? ''}» جایگزین می‌شوند. قبل از آن یک بکاپ خودکار ذخیره خواهد شد.`}
        confirmLabel="بازیابی داده‌ها"
        busy={busy}
        onConfirm={handleConfirmImport}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
