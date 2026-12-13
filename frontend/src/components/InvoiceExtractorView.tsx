import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import {
  buildInvoiceCsv,
  buildPrintableInvoiceHtml,
  printHtmlDocument,
  triggerTextDownload,
  type PrintableInvoiceData,
} from '../lib/invoiceExport';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import type {
  ExtractedInvoiceDTO,
  InvoiceDetailDTO,
  OrganizationSummary,
  PartSummary,
} from '../lib/types';
import { JalaliDateInput } from './JalaliDateInput';
import { PriceInput } from './PriceInput';

interface InvoiceExtractorViewProps {
  orgs: OrganizationSummary[];
  parts: PartSummary[];
  onInvoiceSaved: (saved: InvoiceDetailDTO) => Promise<void>;
  onRefreshRefs: () => Promise<void>;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

interface EditableItem {
  uid: number;
  name: string;
  sku: string;
  partNumber: string;
  description: string;
  productUrl: string;
  quantity: string;
  unitPriceToman: string;
  totalPriceToman: string;
  unitPriceOriginal: number;
  totalPriceOriginal: number;
  /** '' = unlinked text item, 'create' = create new Part in stock, numeric string = existing partId */
  linkMode: string;
}

function normalizeMatchKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u200c\s\-_()/.,]+/g, '')
    .trim();
}

function suggestPartId(item: { name: string; sku: string; partNumber: string }, parts: PartSummary[]): string {
  const codeKey = normalizeMatchKey(item.partNumber || item.sku);
  const nameKey = normalizeMatchKey(item.name);
  for (const p of parts) {
    const pName = normalizeMatchKey(p.name);
    if (codeKey.length >= 4 && pName.includes(codeKey)) {
      return String(p.id);
    }
    if (nameKey.length >= 6 && (pName === nameKey || pName.includes(nameKey) || nameKey.includes(pName))) {
      return String(p.id);
    }
  }
  return '';
}

function suggestOrgId(storeName: string, orgs: OrganizationSummary[]): string {
  const key = normalizeMatchKey(storeName);
  if (key) {
    const exact = orgs.find((o) => normalizeMatchKey(o.name) === key || normalizeMatchKey(o.name).includes(key));
    if (exact) return String(exact.id);
  }
  const selfOrg = orgs.find((o) => o.isSelf);
  return selfOrg ? String(selfOrg.id) : orgs[0] ? String(orgs[0].id) : '';
}

export function InvoiceExtractorView({
  orgs,
  parts,
  onInvoiceSaved,
  onRefreshRefs,
  onToast,
}: InvoiceExtractorViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedHtml, setPastedHtml] = useState('');
  const [uploadedFilename, setUploadedFilename] = useState('');

  // Extracted state
  const [extracted, setExtracted] = useState<ExtractedInvoiceDTO | null>(null);
  const [displayUnit, setDisplayUnit] = useState<'IRT' | 'IRR'>('IRT');
  const [orgId, setOrgId] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [invoiceDate, setInvoiceDate] = useState(jalaliTodayStr());
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [shippingCost, setShippingCost] = useState('');
  const [shippingMethod, setShippingMethod] = useState('');
  const [discount, setDiscount] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [received, setReceived] = useState(true);
  const [includeShippingRow, setIncludeShippingRow] = useState(true);
  const [items, setItems] = useState<EditableItem[]>([]);
  const [nextUid, setNextUid] = useState(500);
  const [saving, setSaving] = useState(false);

  const hydrateFromExtracted = (data: ExtractedInvoiceDTO, filename: string) => {
    setExtracted(data);
    setUploadedFilename(filename);
    setDisplayUnit('IRT');
    setOrgId(suggestOrgId(data.storeName, orgs));
    setInvoiceDate(data.orderDate || jalaliTodayStr());
    setInvoiceNumber(data.invoiceNumber || '');
    setOrderNumber(data.orderNumber || '');
    setShippingCost(data.shippingCostToman > 0 ? String(data.shippingCostToman) : '');
    setShippingMethod(data.shippingMethod || '');
    setDiscount(data.discountToman > 0 ? String(data.discountToman) : '');
    setTrackingCode(data.trackingCode || '');
    setPaymentMethod(data.paymentMethod || '');
    setReceived(true);
    setIncludeShippingRow(data.shippingCostToman > 0);

    const metaBits: string[] = [];
    if (data.storeName) metaBits.push(`فروشگاه: ${data.storeName}`);
    if (data.invoiceNumber) metaBits.push(`فاکتور #${data.invoiceNumber}`);
    if (data.orderNumber) metaBits.push(`سفارش #${data.orderNumber}`);
    if (data.trackingCode) metaBits.push(`رهگیری: ${data.trackingCode}`);
    if (data.customerNotes) metaBits.push(data.customerNotes);
    setNotes(metaBits.join(' | '));

    setItems(
      data.items.map((it, idx) => ({
        uid: idx + 1,
        name: it.name,
        sku: it.sku,
        partNumber: it.partNumber,
        description: it.description,
        productUrl: it.productUrl,
        quantity: String(it.quantity),
        unitPriceToman: String(it.unitPriceToman),
        totalPriceToman: String(it.totalPriceToman),
        unitPriceOriginal: it.unitPriceOriginal,
        totalPriceOriginal: it.totalPriceOriginal,
        linkMode: suggestPartId(it, parts),
      })),
    );
    setNextUid(data.items.length + 100);
  };

  const runExtraction = async (htmlText: string, filename: string) => {
    if (!htmlText.trim()) {
      onToast('error', 'فایل یا کد HTML خالی است.');
      return;
    }
    setExtracting(true);
    try {
      const data = await api.extractInvoiceHtml(htmlText, filename);
      hydrateFromExtracted(data, filename);
      if (data.items.length > 0) {
        onToast(
          'success',
          `${toPersianDigits(data.items.length)} قلم کالا از فاکتور ${data.storeName} استخراج شد.`,
        );
      } else {
        onToast('error', data.warnings[0] || 'اقلام فاکتور در این فایل پیدا نشد.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در استخراج فاکتور از HTML');
    } finally {
      setExtracting(false);
    }
  };

  const handleFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['html', 'htm', 'mhtml', 'xhtml', 'txt'].includes(ext) && !file.type.includes('html')) {
      onToast('error', 'لطفاً فایل با پسوند HTML یا HTM انتخاب کنید.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onToast('error', 'حجم فایل HTML نباید بیشتر از ۵ مگابایت باشد.');
      return;
    }
    const text = await file.text();
    await runExtraction(text, file.name);
  };

  const handleReset = () => {
    setExtracted(null);
    setItems([]);
    setUploadedFilename('');
    setPastedHtml('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const updateItem = (uid: number, patch: Partial<EditableItem>, recalcTotal = false) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if (recalcTotal) {
          const q = Number(next.quantity) || 0;
          const u = Number(next.unitPriceToman) || 0;
          next.totalPriceToman = q > 0 && u > 0 ? String(Math.round(q * u)) : '0';
        }
        return next;
      }),
    );
  };

  const addEmptyRow = () => {
    setItems((prev) => [
      ...prev,
      {
        uid: nextUid,
        name: '',
        sku: '',
        partNumber: '',
        description: '',
        productUrl: '',
        quantity: '1',
        unitPriceToman: '',
        totalPriceToman: '',
        unitPriceOriginal: 0,
        totalPriceOriginal: 0,
        linkMode: '',
      },
    ]);
    setNextUid((u) => u + 1);
  };

  const removeRow = (uid: number) => {
    setItems((prev) => prev.filter((r) => r.uid !== uid));
  };

  const setAllLinkMode = (mode: '' | 'create') => {
    setItems((prev) =>
      prev.map((row) => {
        if (mode === 'create' && row.linkMode && row.linkMode !== 'create') {
          return row; // keep already matched existing part
        }
        return { ...row, linkMode: mode };
      }),
    );
  };

  const subtotalToman = useMemo(
    () =>
      items.reduce((sum, r) => {
        const t = r.totalPriceToman.trim()
          ? Number(r.totalPriceToman) || 0
          : (Number(r.quantity) || 0) * (Number(r.unitPriceToman) || 0);
        return sum + t;
      }, 0),
    [items],
  );
  const shippingNum = Number(shippingCost) || 0;
  const discountNum = Number(discount) || 0;
  const grandTotalToman = Math.max(0, subtotalToman + shippingNum - discountNum);

  const multiplier = displayUnit === 'IRR' ? 10 : 1;
  const currencyUnitLabel: 'تومان' | 'ریال' = displayUnit === 'IRR' ? 'ریال' : 'تومان';

  const hasExactStoreOrg = useMemo(() => {
    if (!extracted?.storeName) return true;
    const key = normalizeMatchKey(extracted.storeName);
    return orgs.some((o) => normalizeMatchKey(o.name) === key);
  }, [extracted, orgs]);

  const handleQuickCreateOrg = async () => {
    if (!extracted?.storeName) return;
    setCreatingOrg(true);
    try {
      const created = await api.createOrganization(extracted.storeName);
      await onRefreshRefs();
      setOrgId(String(created.id));
      onToast('success', `سازمان «${created.name}» ایجاد و انتخاب شد.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ایجاد سازمان');
    } finally {
      setCreatingOrg(false);
    }
  };

  const buildPrintablePayload = (): PrintableInvoiceData => {
    const storeName = extracted?.storeName || orgs.find((o) => String(o.id) === orgId)?.name || 'فروشگاه';
    const refPart = invoiceNumber || orderNumber ? ` #${invoiceNumber || orderNumber}` : '';
    return {
      title: `فاکتور خرید — ${storeName}${refPart}`,
      storeName,
      invoiceNumber,
      orderNumber,
      invoiceDate,
      status: extracted?.status || (received ? 'دریافت‌شده' : 'در انتظار دریافت'),
      currencyUnit: currencyUnitLabel,
      shippingMethod,
      shippingCost: shippingNum * multiplier,
      discount: discountNum * multiplier,
      trackingCode,
      paymentMethod,
      notes,
      items: items.map((r) => {
        const unit = (Number(r.unitPriceToman) || 0) * multiplier;
        const tot = (Number(r.totalPriceToman) || (Number(r.quantity) || 1) * (Number(r.unitPriceToman) || 0)) * multiplier;
        return {
          name: r.name || 'کالای بدون نام',
          sku: r.partNumber && r.sku && r.partNumber !== r.sku ? `${r.sku} / ${r.partNumber}` : r.partNumber || r.sku,
          quantity: Number(r.quantity) || 1,
          unitPrice: unit,
          totalPrice: tot,
          productUrl: r.productUrl,
        };
      }),
      subtotal: subtotalToman * multiplier,
      grandTotal: grandTotalToman * multiplier,
    };
  };

  const exportFileSlug = () => {
    const store = extracted?.storeKey || 'invoice';
    const num = orderNumber || invoiceNumber || 'export';
    return `invoice-${store}-${num}`.replace(/[^a-zA-Z0-9_-]+/g, '-');
  };

  const handlePrint = () => {
    if (items.length === 0) return;
    printHtmlDocument(buildPrintableInvoiceHtml(buildPrintablePayload()));
  };

  const handleDownloadHtml = () => {
    if (items.length === 0) return;
    triggerTextDownload(
      buildPrintableInvoiceHtml(buildPrintablePayload()),
      `${exportFileSlug()}.html`,
      'text/html;charset=utf-8',
    );
    onToast('success', 'فایل HTML فاکتور آماده و دانلود شد.');
  };

  const handleDownloadCsv = () => {
    if (items.length === 0) return;
    triggerTextDownload(
      buildInvoiceCsv(buildPrintablePayload()),
      `${exportFileSlug()}.csv`,
      'text/csv;charset=utf-8',
    );
    onToast('success', 'فایل اکسل (CSV) فاکتور دانلود شد.');
  };

  const handleDownloadJson = () => {
    if (items.length === 0) return;
    triggerTextDownload(
      JSON.stringify(buildPrintablePayload(), null, 2),
      `${exportFileSlug()}.json`,
      'application/json;charset=utf-8',
    );
    onToast('success', 'فایل JSON فاکتور دانلود شد.');
  };

  const handleSaveToSystem = async () => {
    if (!orgId) {
      onToast('error', 'لطفاً سازمان / تأمین‌کننده فاکتور را انتخاب کنید.');
      return;
    }
    const validItems = items.filter((r) => r.name.trim() || r.linkMode);
    if (validItems.length === 0) {
      onToast('error', 'حداقل یک ردیف کالا برای ثبت فاکتور لازم است.');
      return;
    }

    setSaving(true);
    try {
      const resolvedItems: Array<{
        partId: number | null;
        quantity: number;
        unitPrice: number;
        totalPrice: number;
        notes: string;
      }> = [];

      let createdPartsCount = 0;

      for (const row of validItems) {
        let partId: number | null = null;
        const cleanName = row.name.trim() || 'قطعه استخراج‌شده';
        const qty = Math.max(1, Math.trunc(Number(row.quantity) || 1));
        const unitP = Math.max(0, Math.round(Number(row.unitPriceToman) || 0));
        const totalP = row.totalPriceToman.trim()
          ? Math.max(0, Math.round(Number(row.totalPriceToman) || 0))
          : qty * unitP;

        if (row.linkMode === 'create') {
          const descLines: string[] = [];
          if (row.description) descLines.push(row.description);
          if (row.sku) descLines.push(`کد کالا: ${row.sku}`);
          if (row.partNumber && row.partNumber !== row.sku) descLines.push(`پارت‌نامبر: ${row.partNumber}`);
          const createdPart = await api.createPart({
            name: cleanName.slice(0, 180),
            description: descLines.join('\n'),
            sourceUrl: row.productUrl || undefined,
            tagIds: [],
          });
          partId = createdPart.id;
          createdPartsCount += 1;
        } else if (row.linkMode && /^\d+$/.test(row.linkMode)) {
          partId = Number(row.linkMode);
        }

        const itemNoteParts: string[] = [];
        if (partId === null) itemNoteParts.push(cleanName);
        if (row.sku) itemNoteParts.push(`کد: ${row.sku}`);
        if (row.partNumber && row.partNumber !== row.sku) itemNoteParts.push(row.partNumber);

        resolvedItems.push({
          partId,
          quantity: qty,
          unitPrice: unitP,
          totalPrice: totalP,
          notes: itemNoteParts.join(' · '),
        });
      }

      if (includeShippingRow && shippingNum > 0) {
        resolvedItems.push({
          partId: null,
          quantity: 1,
          unitPrice: shippingNum,
          totalPrice: shippingNum,
          notes: `هزینه ارسال${shippingMethod ? ` (${shippingMethod})` : ''}`,
        });
      }

      const saved = await api.createInvoice({
        organizationId: Number(orgId),
        invoiceDate: invoiceDate || jalaliTodayStr(),
        costDate: invoiceDate || '',
        receiptDate: received ? invoiceDate || jalaliTodayStr() : '',
        received,
        notes,
        items: resolvedItems,
      });

      const extraMsg =
        createdPartsCount > 0
          ? ` و ${toPersianDigits(createdPartsCount)} قطعه جدید به انبار اضافه شد`
          : '';
      onToast('success', `فاکتور #${toPersianDigits(saved.invoice.id)} با موفقیت ثبت شد${extraMsg}.`);
      await onInvoiceSaved(saved);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ثبت فاکتور استخراج‌شده');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Upload / Drop Card */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileCode2 size={18} className="text-[#8b5e3c] dark:text-[#d9a773]" />
              <span>استخراج خودکار فاکتور از فایل HTML</span>
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              صفحه سفارش ذخیره‌شده از فروشگاه‌های{' '}
              <strong className="text-slate-800 dark:text-slate-200">لیون الکترونیک</strong>،{' '}
              <strong className="text-slate-800 dark:text-slate-200">کافه ربات</strong> و{' '}
              <strong className="text-slate-800 dark:text-slate-200">فروشگاه ECA</strong> (با فرمت{' '}
              <span className="font-mono">.htm / .html</span>) را بارگذاری کنید تا اقلام، قیمت‌ها، هزینه ارسال و کد رهگیری استخراج و آماده خروجی یا ثبت در انبار شود.
            </p>
          </div>
          {extracted && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219]"
            >
              <RotateCcw size={14} />
              <span>فایل جدید</span>
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
            dragging
              ? 'border-[#8b5e3c] bg-[#ede5d4]/70 dark:bg-[#2e2219]'
              : 'border-[#c8b89a] dark:border-[#4d3729] bg-[#f5efe3]/60 dark:bg-[#1e150f]/60'
          }`}
        >
          <input
            ref={fileInputRef}
            id="invoice-html-upload"
            type="file"
            accept=".html,.htm,text/html"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          <Upload size={26} className="mx-auto text-[#8b5e3c] dark:text-[#d9a773]" />
          <div className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 break-all">
            {extracting
              ? 'در حال تحلیل ساختار فاکتور…'
              : uploadedFilename
                ? `فایل بارگذاری‌شده: ${uploadedFilename}`
                : 'فایل HTML فاکتور را اینجا بکشید و رها کنید'}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            صفحه جزئیات سفارش فروشگاه را با Ctrl+S ذخیره کرده و اینجا انتخاب کنید
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <label
              htmlFor="invoice-html-upload"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#8b5e3c] hover:bg-[#724b2e] text-white cursor-pointer transition-colors"
            >
              <Upload size={14} />
              <span>انتخاب فایل HTML / HTM</span>
            </label>
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219]"
            >
              <Code2 size={14} />
              <span>{showPasteBox ? 'بستن کادر کد HTML' : 'یا چسباندن کد HTML'}</span>
            </button>
          </div>
        </div>

        {showPasteBox && (
          <div className="space-y-2.5 pt-1">
            <label htmlFor="paste-invoice-html" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              محتوای HTML صفحه فاکتور:
            </label>
            <textarea
              id="paste-invoice-html"
              rows={5}
              dir="ltr"
              value={pastedHtml}
              onChange={(e) => setPastedHtml(e.target.value)}
              placeholder="<!doctype html>..."
              className="w-full rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#1a130e] p-3 text-xs font-mono"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={extracting || !pastedHtml.trim()}
                onClick={() => void runExtraction(pastedHtml, 'pasted-invoice.html')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
              >
                <FileCode2 size={14} />
                <span>استخراج فاکتور</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Extracted Result + Export + Save Workspace */}
      {extracted && (
        <div className="space-y-5">
          {extracted.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div className="space-y-1">
                {extracted.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {/* Detection Summary & Export Toolbar */}
          <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#d9ccb4] dark:border-[#4d3729]">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-700 dark:text-emerald-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    فاکتور استخراج‌شده — {extracted.storeName}
                  </h3>
                  <span className="text-xs font-medium text-[#6b5442] dark:text-[#d4be9e] border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/80 dark:bg-[#2e2219] px-2 py-0.5 rounded-md">
                    {toPersianDigits(items.length)} قلم کالا
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {extracted.originalCurrency === 'IRR'
                    ? 'واحد اصلی فایل «ریال» بود و تمام مبالغ به‌صورت خودکار برای سیستم به «تومان» (÷ ۱۰) تبدیل شده‌اند.'
                    : 'واحد اصلی فایل «تومان» است و مطابق با واحد سیستم ذخیره می‌شود.'}
                </p>
              </div>

              {/* Clean Invoice Outputs */}
              <div className="flex flex-wrap items-center gap-2">
                {extracted.originalCurrency === 'IRR' && (
                  <div className="inline-flex rounded-lg border border-[#c8b89a] dark:border-[#4d3729] overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => setDisplayUnit('IRT')}
                      className={`px-2.5 py-1.5 font-medium transition-colors ${
                        displayUnit === 'IRT'
                          ? 'bg-[#8b5e3c] text-white'
                          : 'bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      خروجی تومان
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisplayUnit('IRR')}
                      className={`px-2.5 py-1.5 font-medium transition-colors ${
                        displayUnit === 'IRR'
                          ? 'bg-[#8b5e3c] text-white'
                          : 'bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      خروجی ریال
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/80 dark:bg-[#2e2219] text-slate-800 dark:text-slate-100 hover:bg-[#e2d6be] dark:hover:bg-[#3a2b20] disabled:opacity-40"
                >
                  <Printer size={14} />
                  <span>چاپ / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  disabled={items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] disabled:opacity-40"
                >
                  <FileText size={14} />
                  <span>خروجی HTML</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  disabled={items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] disabled:opacity-40"
                >
                  <FileSpreadsheet size={14} />
                  <span>اکسل (CSV)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  disabled={items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] disabled:opacity-40"
                >
                  <FileJson size={14} />
                  <span>JSON</span>
                </button>
              </div>
            </div>

            {/* Metadata Form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label htmlFor="ext-org" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  سازمان / تأمین‌کننده *
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="ext-org"
                    value={orgId}
                    onChange={(e) => setOrgId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2.5 py-2 text-sm"
                  >
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  {!hasExactStoreOrg && extracted.storeName && (
                    <button
                      type="button"
                      disabled={creatingOrg}
                      onClick={() => void handleQuickCreateOrg()}
                      title={`ساخت سازمان «${extracted.storeName}»`}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4] dark:bg-[#2e2219] text-[#5c3d28] dark:text-[#e5c199] hover:bg-[#e1d4bc]"
                    >
                      <Building2 size={14} />
                      <span>ثبت</span>
                    </button>
                  )}
                </div>
              </div>

              <JalaliDateInput id="ext-date" label="تاریخ فاکتور" value={invoiceDate} onChange={setInvoiceDate} />

              <div>
                <label htmlFor="ext-order-num" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  شماره سفارش / فاکتور
                </label>
                <input
                  id="ext-order-num"
                  type="text"
                  dir="ltr"
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="ext-track" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  کد رهگیری مرسوله
                </label>
                <input
                  id="ext-track"
                  type="text"
                  dir="ltr"
                  value={trackingCode}
                  onChange={(e) => setTrackingCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="ext-ship" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  هزینه ارسال (تومان)
                </label>
                <PriceInput
                  id="ext-ship"
                  value={shippingCost}
                  onChange={setShippingCost}
                  placeholder="۰"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="ext-disc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  تخفیف (تومان)
                </label>
                <PriceInput
                  id="ext-disc"
                  value={discount}
                  onChange={setDiscount}
                  placeholder="۰"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="ext-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  یادداشت فاکتور
                </label>
                <input
                  id="ext-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={received}
                  onChange={(e) => setReceived(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>کالاها دریافت شده‌اند</span>
              </label>
              {shippingNum > 0 && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeShippingRow}
                    onChange={(e) => setIncludeShippingRow(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    افزودن هزینه ارسال ({formatMoney(shippingNum)} تومان) به ردیف‌های فاکتور
                  </span>
                </label>
              )}
              {shippingMethod && (
                <span className="text-slate-500 dark:text-slate-400">روش ارسال: {shippingMethod}</span>
              )}
              {paymentMethod && (
                <span className="text-slate-500 dark:text-slate-400">پرداخت: {paymentMethod}</span>
              )}
            </div>
          </section>

          {/* Editable Items Table */}
          <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                اقلام استخراج‌شده ({toPersianDigits(items.length)} ردیف)
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAllLinkMode('create')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-[#5c3d28] dark:text-[#e5c199] hover:bg-[#e5d9c3] dark:hover:bg-[#3a2b20]"
                >
                  ساخت خودکار قطعه برای ردیف‌های جدید
                </button>
                <button
                  type="button"
                  onClick={() => setAllLinkMode('')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  فقط ثبت در فاکتور
                </button>
                <button
                  type="button"
                  onClick={addEmptyRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-blue-700 dark:text-blue-400 hover:underline"
                >
                  <Plus size={14} />
                  <span>افزودن ردیف</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/50 dark:bg-[#2e2219]/70">
                    <th className="text-center py-2.5 px-2.5 w-10">#</th>
                    <th className="text-right py-2.5 px-3 min-w-[320px] w-[40%]">نام کالا / قطعه</th>
                    <th className="text-right py-2.5 px-3 min-w-[190px] w-[210px]">اتصال به انبار قطعات</th>
                    <th className="text-center py-2.5 px-2 w-20">تعداد</th>
                    <th className="text-left py-2.5 px-2.5 w-28">قیمت واحد (تومان)</th>
                    <th className="text-left py-2.5 px-2.5 w-32">جمع ردیف (تومان)</th>
                    <th className="text-center py-2.5 px-2 w-10">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {items.map((row, idx) => (
                    <tr key={row.uid} className="align-top hover:bg-[#f4ede0]/60 dark:hover:bg-[#2a1f17]/50">
                      <td className="py-2.5 px-2.5 text-center text-xs font-mono tabular-nums text-slate-500">
                        {toPersianDigits(idx + 1)}
                      </td>
                      <td className="py-2 px-3 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={`نام کالای ردیف ${idx + 1}`}
                            value={row.name}
                            onChange={(e) => updateItem(row.uid, { name: e.target.value })}
                            className="w-full rounded-md border border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium"
                          />
                          {row.productUrl && (
                            <a
                              href={row.productUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="مشاهده صفحه محصول"
                              className="p-1.5 text-slate-400 hover:text-blue-600 shrink-0"
                            >
                              <ExternalLink size={14} />
                            </a>
                          )}
                        </div>
                        {(row.sku || row.partNumber) && (
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-2">
                            {row.sku && <span>کد: {row.sku}</span>}
                            {row.partNumber && row.partNumber !== row.sku && <span>پارت: {row.partNumber}</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <select
                          aria-label={`اتصال به قطعه ردیف ${idx + 1}`}
                          value={row.linkMode}
                          onChange={(e) => updateItem(row.uid, { linkMode: e.target.value })}
                          className="w-full rounded-md border border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2 py-1.5 text-xs"
                        >
                          <option value="">— فقط آیتم فاکتور (بدون اتصال) —</option>
                          <option value="create">+ ساخت قطعه جدید در انبار</option>
                          {parts.map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="1"
                          aria-label={`تعداد ردیف ${idx + 1}`}
                          value={row.quantity}
                          onChange={(e) => updateItem(row.uid, { quantity: e.target.value }, true)}
                          className="w-full rounded-md border border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2 py-1.5 text-xs font-mono tabular-nums text-center"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <PriceInput
                          aria-label={`قیمت واحد ردیف ${idx + 1}`}
                          value={row.unitPriceToman}
                          onChange={(raw) => updateItem(row.uid, { unitPriceToman: raw }, true)}
                          placeholder="۰"
                          className="w-full rounded-md border border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2 py-1.5 text-xs font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <PriceInput
                          aria-label={`جمع کل ردیف ${idx + 1}`}
                          value={row.totalPriceToman}
                          onChange={(raw) => updateItem(row.uid, { totalPriceToman: raw })}
                          placeholder="۰"
                          className="w-full rounded-md border border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950 px-2 py-1.5 text-xs font-mono font-semibold tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeRow(row.uid)}
                          aria-label={`حذف ردیف ${idx + 1}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals & Save Bar */}
            <div className="px-5 py-4 border-t border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/60 dark:bg-[#2e2219]/80 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">جمع اقلام: </span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatMoney(subtotalToman * multiplier)} {currencyUnitLabel}
                  </strong>
                </div>
                {shippingNum > 0 && (
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">ارسال: </span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {formatMoney(shippingNum * multiplier)} {currencyUnitLabel}
                    </strong>
                  </div>
                )}
                {discountNum > 0 && (
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">تخفیف: </span>
                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                      −{formatMoney(discountNum * multiplier)} {currencyUnitLabel}
                    </strong>
                  </div>
                )}
                <div className="text-sm">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">جمع کل نهایی: </span>
                  <strong className="font-mono text-base font-bold text-[#5c3d28] dark:text-[#f0cda5]">
                    {formatMoney(grandTotalToman * multiplier)} {currencyUnitLabel}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                disabled={saving || items.length === 0}
                onClick={() => void handleSaveToSystem()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 transition-colors"
              >
                <Save size={16} />
                <span>{saving ? 'در حال ثبت فاکتور…' : 'ثبت در فاکتورهای سیستم'}</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
