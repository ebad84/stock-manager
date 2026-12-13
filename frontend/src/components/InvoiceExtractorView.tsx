import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Loader2,
  PackageCheck,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Tag as TagIcon,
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
import {
  buildNewPartDedupKey,
  matchExtractedItemToPart,
  normalizePersianText,
  type PartMatchReason,
} from '../lib/invoiceMatcher';
import { formatMoney, jalaliTodayStr, toPersianDigits } from '../lib/jalali';
import type {
  ExtractedInvoiceDTO,
  InvoiceDetailDTO,
  OrganizationSummary,
  PartSummary,
  ProjectSummary,
  TagSummary,
} from '../lib/types';
import { InlineTagPicker } from './InlineTagPicker';
import { JalaliDateInput } from './JalaliDateInput';
import { PriceInput } from './PriceInput';

interface InvoiceExtractorViewProps {
  orgs: OrganizationSummary[];
  parts: PartSummary[];
  tags: TagSummary[];
  projects: ProjectSummary[];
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
  /** Auto-match hint when matched automatically against existing inventory */
  autoMatchReason: PartMatchReason | null;
  /** Selected tag IDs for new or linked existing part */
  tagIds: number[];
}

interface SaveProgressState {
  current: number;
  total: number;
  label: string;
}

const MATCH_REASON_LABEL: Record<PartMatchReason, string> = {
  url: 'تطابق لینک محصول',
  code: 'تطابق کد کالا / پارت‌نامبر',
  name: 'تطابق نام قطعه',
};

function suggestOrgId(storeName: string, orgs: OrganizationSummary[]): string {
  const key = normalizePersianText(storeName);
  if (key) {
    const exact = orgs.find((o) => {
      const oKey = normalizePersianText(o.name);
      return oKey === key || oKey.includes(key);
    });
    if (exact) return String(exact.id);
  }
  const selfOrg = orgs.find((o) => o.isSelf);
  return selfOrg ? String(selfOrg.id) : orgs[0] ? String(orgs[0].id) : '';
}

export function InvoiceExtractorView({
  orgs,
  parts,
  tags,
  projects,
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
  const [selectedProjectIds, setSelectedProjectIds] = useState<number[]>([]);
  const [received, setReceived] = useState(true);
  const [includeShippingRow, setIncludeShippingRow] = useState(true);
  const [enrichNewPartsFromUrl, setEnrichNewPartsFromUrl] = useState(true);
  const [items, setItems] = useState<EditableItem[]>([]);
  const [nextUid, setNextUid] = useState(500);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<SaveProgressState | null>(null);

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
    setSelectedProjectIds([]);
    setReceived(true);
    setIncludeShippingRow(data.shippingCostToman > 0);
    setEnrichNewPartsFromUrl(true);

    const metaBits: string[] = [];
    if (data.storeName) metaBits.push(`فروشگاه: ${data.storeName}`);
    if (data.invoiceNumber) metaBits.push(`فاکتور #${data.invoiceNumber}`);
    if (data.orderNumber) metaBits.push(`سفارش #${data.orderNumber}`);
    if (data.trackingCode) metaBits.push(`رهگیری: ${data.trackingCode}`);
    if (data.customerNotes) metaBits.push(data.customerNotes);
    setNotes(metaBits.join(' | '));

    setItems(
      data.items.map((it, idx) => {
        const match = matchExtractedItemToPart(it, parts);
        const matchedPart = match ? parts.find((p) => p.id === match.partId) : undefined;
        return {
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
          // Matched existing part -> add to it automatically; unmatched -> default to creating new part
          linkMode: match ? String(match.partId) : 'create',
          autoMatchReason: match ? match.reason : null,
          tagIds: matchedPart ? [...matchedPart.tagIds] : [],
        };
      }),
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
    setSaveProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const updateItem = (uid: number, patch: Partial<EditableItem>, recalcTotal = false) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if ('linkMode' in patch && patch.linkMode !== undefined) {
          next.autoMatchReason = null;
          if (/^\d+$/.test(patch.linkMode)) {
            const existingPart = parts.find((p) => String(p.id) === patch.linkMode);
            if (existingPart) next.tagIds = [...existingPart.tagIds];
          }
        }
        if (recalcTotal) {
          const q = Number(next.quantity) || 0;
          const u = Number(next.unitPriceToman) || 0;
          next.totalPriceToman = q > 0 && u > 0 ? String(Math.round(q * u)) : '0';
        }
        return next;
      }),
    );
  };

  const applyBulkTag = (tagId: number) => {
    setItems((prev) => {
      const targetRows = prev.filter((r) => r.linkMode !== '');
      if (targetRows.length === 0) return prev;
      const allHave = targetRows.every((r) => r.tagIds.includes(tagId));
      return prev.map((r) => {
        if (r.linkMode === '') return r;
        if (allHave) return { ...r, tagIds: r.tagIds.filter((id) => id !== tagId) };
        return r.tagIds.includes(tagId) ? r : { ...r, tagIds: [...r.tagIds, tagId] };
      });
    });
  };

  const toggleProject = (projectId: number) => {
    setSelectedProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId],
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
        linkMode: 'create',
        autoMatchReason: null,
        tagIds: [],
      },
    ]);
    setNextUid((u) => u + 1);
  };

  const removeRow = (uid: number) => {
    setItems((prev) => prev.filter((r) => r.uid !== uid));
  };

  const setUnmatchedLinkMode = (mode: '' | 'create') => {
    setItems((prev) =>
      prev.map((row) => {
        const isExisting = /^\d+$/.test(row.linkMode);
        if (isExisting) return row; // keep matched existing parts linked
        return { ...row, linkMode: mode };
      }),
    );
  };

  const setAllRowsUnlinked = () => {
    setItems((prev) => prev.map((row) => ({ ...row, linkMode: '', autoMatchReason: null })));
  };

  const rowStats = useMemo(() => {
    let existingCount = 0;
    let newCount = 0;
    let newWithUrlCount = 0;
    let textOnlyCount = 0;
    for (const r of items) {
      if (/^\d+$/.test(r.linkMode)) existingCount += 1;
      else if (r.linkMode === 'create') {
        newCount += 1;
        if (r.productUrl.trim()) newWithUrlCount += 1;
      } else {
        textOnlyCount += 1;
      }
    }
    return { existingCount, newCount, newWithUrlCount, textOnlyCount };
  }, [items]);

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
    const key = normalizePersianText(extracted.storeName);
    return orgs.some((o) => normalizePersianText(o.name) === key);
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
        const tot =
          (Number(r.totalPriceToman) || (Number(r.quantity) || 1) * (Number(r.unitPriceToman) || 0)) * multiplier;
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
    const newRowsToProcess = validItems.filter((r) => r.linkMode === 'create');
    const totalNewSteps = newRowsToProcess.length;
    let processedNewSteps = 0;

    try {
      const resolvedItems: Array<{
        partId: number | null;
        quantity: number;
        unitPrice: number;
        totalPrice: number;
        notes: string;
        tagIds?: number[];
      }> = [];

      const createdPartCache = new Map<string, number>();
      let createdPartsCount = 0;
      let enrichedFromUrlCount = 0;
      let linkedExistingCount = 0;

      for (const row of validItems) {
        let partId: number | null = null;
        const cleanName = row.name.trim() || 'قطعه استخراج‌شده';
        const qty = Math.max(1, Math.trunc(Number(row.quantity) || 1));
        const unitP = Math.max(0, Math.round(Number(row.unitPriceToman) || 0));
        const totalP = row.totalPriceToman.trim()
          ? Math.max(0, Math.round(Number(row.totalPriceToman) || 0))
          : qty * unitP;

        if (row.linkMode === 'create') {
          processedNewSteps += 1;
          const dedupKey = buildNewPartDedupKey({
            name: cleanName,
            sku: row.sku,
            partNumber: row.partNumber,
            productUrl: row.productUrl,
          });
          const cachedId = createdPartCache.get(dedupKey);
          if (cachedId !== undefined) {
            partId = cachedId;
          } else {
            let finalName = cleanName;
            let finalImagePath: string | null = null;
            let scrapedDesc = '';
            let datasheetsToAttach: Array<{ title: string; url: string }> = [];

            if (enrichNewPartsFromUrl && row.productUrl.trim()) {
              setSaveProgress({
                current: processedNewSteps,
                total: totalNewSteps,
                label: `استخراج عکس و مشخصات از فروشگاه: ${cleanName.slice(0, 55)}`,
              });
              try {
                const scraped = await api.extractProduct(row.productUrl.trim());
                if (scraped.imagePath) finalImagePath = scraped.imagePath;
                if (scraped.description && scraped.description.trim()) {
                  scrapedDesc = scraped.description.trim();
                }
                if (!row.name.trim() && scraped.name) {
                  finalName = scraped.name.trim();
                }
                if (Array.isArray(scraped.datasheets) && scraped.datasheets.length > 0) {
                  datasheetsToAttach = scraped.datasheets.slice(0, 3);
                }
                if (scraped.imagePath || scrapedDesc || datasheetsToAttach.length > 0) {
                  enrichedFromUrlCount += 1;
                }
              } catch {
                // Gracefully fall back to invoice metadata if store is unreachable or blocked
              }
            } else {
              setSaveProgress({
                current: processedNewSteps,
                total: totalNewSteps,
                label: `ثبت قطعه جدید در انبار: ${cleanName.slice(0, 55)}`,
              });
            }

            const descParts: string[] = [];
            if (scrapedDesc) {
              descParts.push(scrapedDesc);
            } else if (row.description) {
              descParts.push(row.description);
            }
            const metaLines: string[] = [];
            if (row.sku) metaLines.push(`کد کالا: ${row.sku}`);
            if (row.partNumber && row.partNumber !== row.sku) {
              metaLines.push(`پارت‌نامبر: ${row.partNumber}`);
            }
            if (metaLines.length > 0) {
              const joinedDesc = descParts.join('\n');
              const missingMeta = metaLines.filter((m) => !joinedDesc.includes(m));
              if (missingMeta.length > 0) descParts.push(missingMeta.join('\n'));
            }

            const createdPart = await api.createPart({
              name: finalName.slice(0, 180),
              description: descParts.join('\n\n').trim(),
              sourceUrl: row.productUrl.trim() || undefined,
              imagePath: finalImagePath,
              tagIds: row.tagIds,
            });
            partId = createdPart.id;
            createdPartCache.set(dedupKey, partId);
            createdPartsCount += 1;

            // Attach extracted PDF datasheets (best-effort)
            for (const ds of datasheetsToAttach) {
              try {
                await api.addPartAttachment(partId, { title: ds.title, url: ds.url });
              } catch {
                // Non-fatal: continue saving remaining items
              }
            }
          }
        } else if (row.linkMode && /^\d+$/.test(row.linkMode)) {
          partId = Number(row.linkMode);
          linkedExistingCount += 1;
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
          ...(partId !== null ? { tagIds: row.tagIds } : {}),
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

      setSaveProgress({
        current: totalNewSteps,
        total: Math.max(1, totalNewSteps),
        label: 'ثبت نهایی فاکتور و همگام‌سازی موجودی انبار…',
      });

      const saved = await api.createInvoice({
        organizationId: Number(orgId),
        invoiceDate: invoiceDate || jalaliTodayStr(),
        costDate: invoiceDate || '',
        receiptDate: received ? invoiceDate || jalaliTodayStr() : '',
        received,
        notes,
        ...(selectedProjectIds.length > 0 ? { projectIds: selectedProjectIds } : {}),
        items: resolvedItems,
      });

      const summaryBits: string[] = [];
      if (createdPartsCount > 0) {
        const enrichedTxt =
          enrichedFromUrlCount > 0
            ? ` (${toPersianDigits(enrichedFromUrlCount)} مورد با عکس و مشخصات فروشگاه)`
            : '';
        summaryBits.push(`${toPersianDigits(createdPartsCount)} قطعه جدید ساخته شد${enrichedTxt}`);
      }
      if (linkedExistingCount > 0) {
        summaryBits.push(`موجودی ${toPersianDigits(linkedExistingCount)} قطعه موجود افزایش یافت`);
      }

      const detailSuffix = summaryBits.length > 0 ? ` — ${summaryBits.join(' و ')}` : '';
      onToast('success', `فاکتور #${toPersianDigits(saved.invoice.id)} با موفقیت ثبت شد${detailSuffix}.`);
      await onInvoiceSaved(saved);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'خطا در ثبت فاکتور استخراج‌شده');
    } finally {
      setSaving(false);
      setSaveProgress(null);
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
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#c8b89a] dark:border-[#4d3729] text-slate-700 dark:text-slate-200 hover:bg-[#ede5d4] dark:hover:bg-[#2e2219] disabled:opacity-50"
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

            {/* Inventory Sync & Product Page Auto-Enrichment Controls */}
            <div className="rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#f3ecdd]/80 dark:bg-[#2a1f17] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  id="ext-enrich-url"
                  type="checkbox"
                  checked={enrichNewPartsFromUrl}
                  onChange={(e) => setEnrichNewPartsFromUrl(e.target.checked)}
                  disabled={saving}
                  className="mt-0.5 h-4 w-4 rounded border-[#8b5e3c] text-[#8b5e3c] focus:ring-[#8b5e3c]"
                />
                <span className="space-y-0.5">
                  <span className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <Globe size={14} className="text-[#8b5e3c] dark:text-[#d9a773]" />
                    <span>استخراج خودکار عکس، توضیحات و دیتاشیت قطعات جدید از لینک فروشگاه</span>
                  </span>
                  <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                    قطعات موجود در انبار به‌صورت خودکار شناسایی شده و فقط به موجودی‌شان اضافه می‌شود؛ برای قطعات جدید دارای لینک، در صورت فعال بودن این گزینه، تصویر و مشخصات فنی از صفحه محصول واکشی می‌شود.
                  </span>
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-medium">
                {rowStats.existingCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-300/80 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300">
                    <PackageCheck size={13} />
                    <span>{toPersianDigits(rowStats.existingCount)} موجود در انبار</span>
                  </span>
                )}
                {rowStats.newCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#c8b89a] dark:border-[#5a4030] bg-[#faf7f2] dark:bg-[#241a13] text-[#5c3d28] dark:text-[#e5c199]">
                    <PackagePlus size={13} />
                    <span>
                      {toPersianDigits(rowStats.newCount)} قطعه جدید
                      {rowStats.newWithUrlCount > 0
                        ? ` (${toPersianDigits(rowStats.newWithUrlCount)} با لینک)`
                        : ''}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {projects.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <FolderKanban size={13} className="text-[#8b5e3c] dark:text-[#d9a773]" />
                  <span>اختصاص به پروژه (اختیاری):</span>
                </span>
                {projects.map((pr) => {
                  const active = selectedProjectIds.includes(pr.id);
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      disabled={saving}
                      aria-pressed={active}
                      onClick={() => toggleProject(pr.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#8b5e3c] dark:border-[#d9a773] bg-[#ede5d4] dark:bg-[#3a2b20] text-[#5c3d28] dark:text-[#f0cda5]'
                          : 'border-[#d8ccb8] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#1e150f] text-slate-600 dark:text-slate-300 hover:bg-[#f1e8d8]'
                      }`}
                    >
                      <span>{pr.name}</span>
                      {active && <Check size={11} />}
                    </button>
                  );
                })}
              </div>
            )}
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
                  disabled={saving}
                  onClick={() => setUnmatchedLinkMode('create')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] text-[#5c3d28] dark:text-[#e5c199] hover:bg-[#e5d9c3] dark:hover:bg-[#3a2b20] disabled:opacity-50"
                >
                  ساخت قطعه برای ردیف‌های جدید
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setUnmatchedLinkMode('')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  ردیف‌های جدید فقط در فاکتور
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={setAllRowsUnlinked}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  قطع اتصال همه
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={addEmptyRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-blue-700 dark:text-blue-400 hover:underline disabled:opacity-50"
                >
                  <Plus size={14} />
                  <span>افزودن ردیف</span>
                </button>
              </div>
            </div>

            {tags.length > 0 && items.some((r) => r.linkMode !== '') && (
              <div className="px-5 py-2.5 border-b border-[#d8ccb8] dark:border-[#4d3729] bg-[#f4ede0]/70 dark:bg-[#2a1f17]/60 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 ml-1">
                  <TagIcon size={12} className="text-[#8b5e3c] dark:text-[#d9a773]" />
                  <span>اعمال تگ به همه قطعات:</span>
                </span>
                {tags.map((tag) => {
                  const targets = items.filter((r) => r.linkMode !== '');
                  const allHave = targets.length > 0 && targets.every((r) => r.tagIds.includes(tag.id));
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={saving}
                      aria-pressed={allHave}
                      onClick={() => applyBulkTag(tag.id)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        allHave
                          ? 'border-[#8b5e3c] dark:border-[#d9a773] bg-[#ede5d4] dark:bg-[#3a2b20] text-slate-900 dark:text-white'
                          : 'border-[#d8ccb8] dark:border-[#3e2c20] bg-[#faf7f2] dark:bg-[#241a13] text-slate-600 dark:text-slate-300 hover:bg-[#ede5d4]/80'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color }} />
                      <span>{tag.name}</span>
                      {allHave && <Check size={10} />}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-[#ede5d4]/50 dark:bg-[#2e2219]/70">
                    <th className="text-center py-2.5 px-2.5 w-10">#</th>
                    <th className="text-right py-2.5 px-3 min-w-[300px] w-[38%]">نام کالا / قطعه</th>
                    <th className="text-right py-2.5 px-3 min-w-[210px] w-[230px]">اتصال به انبار قطعات</th>
                    <th className="text-center py-2.5 px-2 w-20">تعداد</th>
                    <th className="text-left py-2.5 px-2.5 w-28">قیمت واحد (تومان)</th>
                    <th className="text-left py-2.5 px-2.5 w-32">جمع ردیف (تومان)</th>
                    <th className="text-center py-2.5 px-2 w-10">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {items.map((row, idx) => {
                    const isExistingLinked = /^\d+$/.test(row.linkMode);
                    const isCreatingNew = row.linkMode === 'create';
                    return (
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
                        <td className="py-2 px-3 space-y-1">
                          <select
                            aria-label={`اتصال به قطعه ردیف ${idx + 1}`}
                            value={row.linkMode}
                            onChange={(e) => updateItem(row.uid, { linkMode: e.target.value })}
                            className={`w-full rounded-md border px-2 py-1.5 text-xs ${
                              isExistingLinked
                                ? 'border-emerald-400/90 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200'
                                : 'border-slate-300/90 dark:border-slate-700 bg-sepia-card dark:bg-slate-950'
                            }`}
                          >
                            <option value="create">+ ساخت قطعه جدید در انبار</option>
                            <option value="">— فقط آیتم فاکتور (بدون اتصال) —</option>
                            {parts.map((p) => (
                              <option key={p.id} value={String(p.id)}>
                                {p.name} (موجود: {toPersianDigits(p.quantityFree)})
                              </option>
                            ))}
                          </select>
                          {isExistingLinked && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                              <PackageCheck size={12} className="shrink-0" />
                              <span>
                                {row.autoMatchReason
                                  ? `${MATCH_REASON_LABEL[row.autoMatchReason]} · به موجودی اضافه می‌شود`
                                  : 'به موجودی این قطعه اضافه می‌شود'}
                              </span>
                            </div>
                          )}
                          {isCreatingNew && (
                            <div className="text-[11px] text-[#7a5436] dark:text-[#d9a773] flex items-center gap-1">
                              <PackagePlus size={12} className="shrink-0" />
                              <span>
                                {enrichNewPartsFromUrl && row.productUrl
                                  ? 'قطعه جدید · دریافت عکس و مشخصات از لینک'
                                  : 'قطعه جدید · ثبت با اطلاعات فاکتور'}
                              </span>
                            </div>
                          )}
                          {(isCreatingNew || isExistingLinked) && tags.length > 0 && (
                            <div className="pt-1">
                              <InlineTagPicker
                                tags={tags}
                                selectedIds={row.tagIds}
                                onChange={(nextIds) => updateItem(row.uid, { tagIds: nextIds })}
                                disabled={saving}
                                compact
                                label={`انتخاب تگ‌های ردیف ${idx + 1}`}
                              />
                            </div>
                          )}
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
                            disabled={saving}
                            onClick={() => removeRow(row.uid)}
                            aria-label={`حذف ردیف ${idx + 1}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Live Progress Bar while enriching / saving */}
            {saveProgress && (
              <div className="px-5 py-3 border-t border-[#c8b89a] dark:border-[#4d3729] bg-[#f5efe3] dark:bg-[#211711] space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Loader2 size={14} className="animate-spin text-[#8b5e3c] dark:text-[#d9a773]" />
                    <span>{saveProgress.label}</span>
                  </span>
                  {saveProgress.total > 0 && (
                    <span className="font-mono tabular-nums text-slate-500">
                      {toPersianDigits(saveProgress.current)} / {toPersianDigits(saveProgress.total)}
                    </span>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#e2d6be] dark:bg-[#3a2b20] overflow-hidden">
                  <div
                    className="h-full bg-[#8b5e3c] dark:bg-[#d9a773] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((saveProgress.current / Math.max(1, saveProgress.total)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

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
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                <span>{saving ? 'در حال ثبت و همگام‌سازی…' : 'ثبت در فاکتورهای سیستم'}</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
