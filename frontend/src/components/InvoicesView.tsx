import { useEffect, useState } from 'react';
import {
  ArrowRight,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, fileToDataUrl } from '../api';
import {
  buildInvoiceCsv,
  buildPrintableInvoiceHtml,
  printHtmlDocument,
  triggerTextDownload,
  type PrintableInvoiceData,
} from '../lib/invoiceExport';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import type {
  InvoiceDetailDTO,
  InvoiceSummary,
  OrganizationSummary,
  PartSummary,
} from '../lib/types';
import { ConfirmDialog } from './ConfirmDialog';
import { InvoiceExtractorView } from './InvoiceExtractorView';
import { JalaliDateInput } from './JalaliDateInput';
import { PartImage } from './PartImage';
import { PriceInput } from './PriceInput';

interface InvoicesViewProps {
  invoices: InvoiceSummary[];
  orgs: OrganizationSummary[];
  parts: PartSummary[];
  loading: boolean;
  onOpenInvoice: (id: number) => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
}

export function InvoicesView({
  invoices,
  orgs,
  parts,
  loading,
  onOpenInvoice,
  onRefresh,
  onToast,
  createModalOpen,
  onCloseCreateModal,
}: InvoicesViewProps) {
  const [activeTab, setActiveTab] = useState<'list' | 'extract'>('list');
  const [deleting, setDeleting] = useState<InvoiceSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteInvoice(deleting.id);
      setDeleting(null);
      await onRefresh();
      onToast('success', 'فاکتور و خریدهای متصل به آن حذف شدند.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف فاکتور');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar: Invoices List vs HTML Invoice Extractor */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="بخش‌های فاکتور"
          className="inline-flex rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/70 dark:bg-[#2e2219] p-1 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'list'}
            onClick={() => setActiveTab('list')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'list'
                ? 'bg-[#faf7f2] dark:bg-[#241a13] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Receipt size={15} />
            <span>فهرست فاکتورها ({toPersianDigits(invoices.length)})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'extract'}
            onClick={() => setActiveTab('extract')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'extract'
                ? 'bg-[#faf7f2] dark:bg-[#241a13] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileCode2 size={15} />
            <span>استخراج فاکتور از HTML</span>
          </button>
        </div>
      </div>

      {activeTab === 'extract' ? (
        <InvoiceExtractorView
          orgs={orgs}
          parts={parts}
          onRefreshRefs={onRefresh}
          onToast={onToast}
          onInvoiceSaved={async (saved) => {
            setActiveTab('list');
            await onRefresh();
            onOpenInvoice(saved.invoice.id);
          }}
        />
      ) : (
      <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">در حال بارگذاری…</div>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            هنوز فاکتوری ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                  <th className="text-right py-3 px-5 font-medium">شماره</th>
                  <th className="text-right py-3 px-4 font-medium">سازمان / تأمین‌کننده</th>
                  <th className="text-right py-3 px-4 font-medium">تاریخ فاکتور</th>
                  <th className="text-right py-3 px-4 font-medium">وضعیت تحویل</th>
                  <th className="text-left py-3 px-4 font-medium">تعداد ردیف</th>
                  <th className="text-left py-3 px-4 font-medium">مبلغ کل</th>
                  <th className="text-left py-3 px-5 font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-5 font-mono text-xs tabular-nums">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(inv.id)}
                        className="font-bold text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        #{toPersianDigits(inv.id)}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                      {inv.organizationName}
                    </td>
                    <td className="py-3.5 px-4 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {inv.invoiceDate || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span
                        className={
                          inv.received
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-amber-700 dark:text-amber-400 font-semibold'
                        }
                      >
                        {inv.received ? 'دریافت‌شده' : 'در انتظار دریافت'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-left tabular-nums">
                      {toPersianDigits(inv.itemCount)}
                    </td>
                    <td className="py-3.5 px-4 text-left font-mono text-xs font-semibold tabular-nums">
                      {formatMoney(inv.totalAmount)} ت
                    </td>
                    <td className="py-3.5 px-5 text-left">
                      <button
                        type="button"
                        onClick={() => setDeleting(inv)}
                        aria-label={`حذف فاکتور شماره ${inv.id}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-rose-600"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {createModalOpen && (
        <InvoiceFormModal
          detail={null}
          orgs={orgs}
          parts={parts}
          onClose={onCloseCreateModal}
          onSaved={async (saved) => {
            onCloseCreateModal();
            await onRefresh();
            onToast('success', `فاکتور #${toPersianDigits(saved.invoice.id)} ثبت و با موجودی انبار همگام شد.`);
            onOpenInvoice(saved.invoice.id);
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="حذف فاکتور"
        message={
          deleting
            ? `آیا از حذف فاکتور #${toPersianDigits(deleting.id)} مطمئن هستید؟ خریدهای ایجادشده از این فاکتور نیز حذف می‌شوند.`
            : ''
        }
        confirmLabel="حذف فاکتور"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

interface InvoiceDetailViewProps {
  detail: InvoiceDetailDTO;
  orgs: OrganizationSummary[];
  parts: PartSummary[];
  onBack: () => void;
  onOpenPart: (id: number) => void;
  onRefresh: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function InvoiceDetailView({
  detail,
  orgs,
  parts,
  onBack,
  onOpenPart,
  onRefresh,
  onDeleted,
  onToast,
}: InvoiceDetailViewProps) {
  const { invoice, items } = detail;
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleDelete = async () => {
    setBusy(true);
    try {
      await api.deleteInvoice(invoice.id);
      setDeleteOpen(false);
      onToast('success', 'فاکتور حذف شد.');
      await onDeleted();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در حذف فاکتور');
    } finally {
      setBusy(false);
    }
  };

  const buildDetailPrintable = (): PrintableInvoiceData => ({
    title: `فاکتور #${toPersianDigits(invoice.id)} — ${invoice.organizationName}`,
    storeName: invoice.organizationName,
    invoiceNumber: String(invoice.id),
    invoiceDate: invoice.invoiceDate,
    status: invoice.received ? 'دریافت‌شده' : 'در انتظار دریافت',
    currencyUnit: 'تومان',
    notes: invoice.notes,
    items: items.map((it) => ({
      name: it.partName || it.notes || 'آیتم عمومی',
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      totalPrice: it.totalPrice,
      notes: it.partName ? it.notes : '',
    })),
    subtotal: invoice.totalAmount,
    grandTotal: invoice.totalAmount,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowRight size={16} />
          <span>بازگشت به فهرست فاکتورها</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => printHtmlDocument(buildPrintableInvoiceHtml(buildDetailPrintable()))}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/80 dark:bg-[#2e2219] text-slate-800 dark:text-slate-100 hover:bg-[#e1d4bc] dark:hover:bg-[#3a2b20] whitespace-nowrap"
          >
            <Printer size={14} />
            <span>چاپ / PDF</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                buildPrintableInvoiceHtml(buildDetailPrintable()),
                `invoice-${invoice.id}.html`,
                'text/html;charset=utf-8',
              );
              onToast('success', 'فایل HTML فاکتور دانلود شد.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] whitespace-nowrap"
          >
            <FileText size={14} />
            <span>خروجی HTML</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerTextDownload(
                buildInvoiceCsv(buildDetailPrintable()),
                `invoice-${invoice.id}.csv`,
                'text/csv;charset=utf-8',
              );
              onToast('success', 'فایل اکسل (CSV) فاکتور دانلود شد.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] whitespace-nowrap"
          >
            <FileSpreadsheet size={14} />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Pencil size={14} />
            <span>ویرایش فاکتور</span>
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

      {/* Invoice Header */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-2">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            فاکتور #{toPersianDigits(invoice.id)} — {invoice.organizationName}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span
              className={
                invoice.received
                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-amber-700 dark:text-amber-400 font-semibold'
              }
            >
              {invoice.received ? 'دریافت‌شده' : 'در انتظار دریافت'}
            </span>
            <span>·</span>
            <span>تاریخ فاکتور: {invoice.invoiceDate || '—'}</span>
            {invoice.costDate && (
              <>
                <span>·</span>
                <span>تاریخ پرداخت: {invoice.costDate}</span>
              </>
            )}
            {invoice.receiptDate && (
              <>
                <span>·</span>
                <span>تاریخ تحویل: {invoice.receiptDate}</span>
              </>
            )}
          </div>
          {invoice.notes && (
            <p className="pt-2 text-sm text-slate-600 dark:text-slate-300">{invoice.notes}</p>
          )}
        </div>

        <div className="md:text-left flex flex-col justify-center">
          <div className="text-xs text-slate-500">جمع کل فاکتور</div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
            {formatMoney(invoice.totalAmount)} تومان
          </div>
        </div>
      </section>

      {/* Items Table */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">اقلام فاکتور</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                <th className="text-right py-3 px-5 font-medium">قطعه</th>
                <th className="text-left py-3 px-4 font-medium">تعداد</th>
                <th className="text-left py-3 px-4 font-medium">قیمت واحد</th>
                <th className="text-left py-3 px-4 font-medium">قیمت کل</th>
                <th className="text-right py-3 px-5 font-medium">یادداشت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {items.map((it) => (
                <tr key={it.id}>
                  <td className="py-3 px-5">
                    {it.partId ? (
                      <button
                        type="button"
                        onClick={() => onOpenPart(it.partId!)}
                        className="font-medium text-blue-700 dark:text-blue-400 hover:underline text-right"
                      >
                        {it.partName}
                      </button>
                    ) : (
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {it.notes || 'آیتم عمومی / قطعه حذف‌شده'}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-left tabular-nums font-medium">
                    {toPersianDigits(it.quantity)}
                  </td>
                  <td className="py-3 px-4 text-left font-mono text-xs tabular-nums">
                    {formatMoney(it.unitPrice)}
                  </td>
                  <td className="py-3 px-4 text-left font-mono text-xs font-semibold tabular-nums">
                    {formatMoney(it.totalPrice)}
                  </td>
                  <td className="py-3 px-5 text-xs text-slate-500 dark:text-slate-400">
                    {it.partId ? it.notes || '—' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Attachments */}
      {(invoice.invoiceImagePath || invoice.receiptImagePath) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {invoice.invoiceImagePath && (
            <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                تصویر فاکتور
              </div>
              <PartImage
                src={invoice.invoiceImagePath}
                alt="تصویر فاکتور"
                size="lg"
                className="w-full max-h-80 rounded-lg"
              />
            </div>
          )}
          {invoice.receiptImagePath && (
            <div className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                تصویر رسید پرداخت
              </div>
              <PartImage
                src={invoice.receiptImagePath}
                alt="تصویر رسید"
                size="lg"
                className="w-full max-h-80 rounded-lg"
              />
            </div>
          )}
        </section>
      )}

      {editOpen && (
        <InvoiceFormModal
          detail={detail}
          orgs={orgs}
          parts={parts}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await onRefresh();
            onToast('success', 'فاکتور به‌روزرسانی شد.');
          }}
          onError={(msg) => onToast('error', msg)}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        title="حذف فاکتور"
        message={`آیا از حذف فاکتور #${toPersianDigits(invoice.id)} اطمینان دارید؟`}
        confirmLabel="حذف فاکتور"
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}

interface DraftRow {
  uid: number;
  partId: string;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  notes: string;
}

function InvoiceFormModal({
  detail,
  orgs,
  parts,
  onClose,
  onSaved,
  onError,
}: {
  detail: InvoiceDetailDTO | null;
  orgs: OrganizationSummary[];
  parts: PartSummary[];
  onClose: () => void;
  onSaved: (inv: InvoiceDetailDTO) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [orgId, setOrgId] = useState(
    detail ? String(detail.invoice.organizationId) : orgs[0] ? String(orgs[0].id) : '',
  );
  const [invoiceDate, setInvoiceDate] = useState(detail?.invoice.invoiceDate ?? jalaliTodayStr());
  const [costDate, setCostDate] = useState(detail?.invoice.costDate ?? '');
  const [receiptDate, setReceiptDate] = useState(detail?.invoice.receiptDate ?? '');
  const [received, setReceived] = useState(detail?.invoice.received ?? false);
  const [notes, setNotes] = useState(detail?.invoice.notes ?? '');
  const [invoiceImageDataUrl, setInvoiceImageDataUrl] = useState('');
  const [receiptImageDataUrl, setReceiptImageDataUrl] = useState('');
  const [nextUid, setNextUid] = useState(100);
  const [rows, setRows] = useState<DraftRow[]>(() =>
    detail && detail.items.length > 0
      ? detail.items.map((it, idx) => ({
          uid: idx + 1,
          partId: it.partId ? String(it.partId) : '',
          quantity: String(it.quantity),
          unitPrice: String(it.unitPrice),
          totalPrice: String(it.totalPrice),
          notes: it.notes,
        }))
      : [{ uid: 1, partId: '', quantity: '1', unitPrice: '', totalPrice: '', notes: '' }],
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      { uid: nextUid, partId: '', quantity: '1', unitPrice: '', totalPrice: '', notes: '' },
    ]);
    setNextUid((u) => u + 1);
  };

  const removeRow = (uid: number) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.uid !== uid) : prev));
  };

  const updateRow = (uid: number, patch: Partial<DraftRow>, recalc = false) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const next = { ...r, ...patch };
        if (recalc) {
          const q = Number(next.quantity) || 0;
          const u = Number(next.unitPrice) || 0;
          next.totalPrice = q > 0 && u > 0 ? String(Math.round(q * u)) : '';
        }
        return next;
      }),
    );
  };

  const grandTotal = rows.reduce((sum, r) => {
    const t = r.totalPrice.trim()
      ? Number(r.totalPrice) || 0
      : (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0);
    return sum + t;
  }, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) {
      onError('انتخاب سازمان الزامی است.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        organizationId: Number(orgId),
        invoiceDate,
        costDate,
        receiptDate,
        received,
        notes,
        ...(invoiceImageDataUrl ? { invoiceImageDataUrl } : {}),
        ...(receiptImageDataUrl ? { receiptImageDataUrl } : {}),
        items: rows.map((r) => ({
          partId: r.partId ? Number(r.partId) : null,
          quantity: Number(r.quantity) || 1,
          unitPrice: Number(r.unitPrice) || 0,
          totalPrice: r.totalPrice.trim() ? Number(r.totalPrice) : null,
          notes: r.notes,
        })),
      };
      const saved = detail
        ? await api.updateInvoice(detail.invoice.id, payload)
        : await api.createInvoice(payload);
      await onSaved(saved);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'خطا در ذخیره فاکتور');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]">
          <h2 id="invoice-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
            {detail ? `ویرایش فاکتور #${toPersianDigits(detail.invoice.id)}` : 'ثبت فاکتور جدید'}
          </h2>
          <button type="button" onClick={onClose} aria-label="بستن فرم فاکتور" className="p-1.5 text-slate-400">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label htmlFor="inv-org" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                سازمان / تأمین‌کننده *
              </label>
              <select
                id="inv-org"
                required
                value={orgId}
                onChange={(e) => setOrgId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <JalaliDateInput id="inv-date" label="تاریخ فاکتور" value={invoiceDate} onChange={setInvoiceDate} />
            <JalaliDateInput id="inv-cost-date" label="تاریخ هزینه" value={costDate} onChange={setCostDate} />
            <JalaliDateInput id="inv-rcpt-date" label="تاریخ دریافت" value={receiptDate} onChange={setReceiptDate} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-center">
            <div className="sm:col-span-2">
              <label htmlFor="inv-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                یادداشت
              </label>
              <input
                id="inv-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <label className="inline-flex items-center gap-2 pt-5 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={received}
                onChange={(e) => setReceived(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>کالاها دریافت شده‌اند</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload size={14} />
              <span>{invoiceImageDataUrl ? 'تصویر فاکتور انتخاب شد' : 'آپلود تصویر فاکتور'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setInvoiceImageDataUrl(await fileToDataUrl(f));
                }}
              />
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload size={14} />
              <span>{receiptImageDataUrl ? 'تصویر رسید انتخاب شد' : 'آپلود تصویر رسید'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setReceiptImageDataUrl(await fileToDataUrl(f));
                }}
              />
            </label>
          </div>

          {/* Dynamic Items */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">اقلام فاکتور</h3>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
              >
                <Plus size={14} />
                <span>افزودن ردیف</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {rows.map((row, idx) => (
                <div
                  key={row.uid}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      قطعه (ردیف {toPersianDigits(idx + 1)})
                    </label>
                    <select
                      aria-label={`قطعه ردیف ${idx + 1}`}
                      value={row.partId}
                      onChange={(e) => updateRow(row.uid, { partId: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">— انتخاب قطعه (اختیاری) —</option>
                      {parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">تعداد</label>
                    <input
                      type="number"
                      min="1"
                      aria-label={`تعداد ردیف ${idx + 1}`}
                      value={row.quantity}
                      onChange={(e) => updateRow(row.uid, { quantity: e.target.value }, true)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">قیمت واحد</label>
                    <PriceInput
                      aria-label={`قیمت واحد ردیف ${idx + 1}`}
                      value={row.unitPrice}
                      onChange={(raw) => updateRow(row.uid, { unitPrice: raw }, true)}
                      placeholder="۰"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">قیمت کل</label>
                    <PriceInput
                      aria-label={`قیمت کل ردیف ${idx + 1}`}
                      value={row.totalPrice}
                      onChange={(raw) => updateRow(row.uid, { totalPrice: raw })}
                      placeholder="۰"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label={`یادداشت ردیف ${idx + 1}`}
                      value={row.notes}
                      onChange={(e) => updateRow(row.uid, { notes: e.target.value })}
                      placeholder="یادداشت"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={rows.length <= 1}
                      onClick={() => removeRow(row.uid)}
                      aria-label={`حذف ردیف ${idx + 1}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 disabled:opacity-30 shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2 text-sm">
              <span className="text-slate-500">جمع کل محاسبه‌شده:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoney(grandTotal)} تومان
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700">
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره…' : detail ? 'ذخیره تغییرات' : 'ایجاد فاکتور'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
