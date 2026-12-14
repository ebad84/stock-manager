import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Receipt, Search, X } from 'lucide-react';
import { toPersianDigits } from '../lib/jalali';
import type { PartSummary, ProjectInvoicePartSummary } from '../lib/types';

export interface SelectedProjectPartChoice {
  partId: number;
  invoiceId: number | null;
  organizationId: number | null;
  remainingInInvoice: number | null;
}

interface ProjectPartComboboxProps {
  allParts: PartSummary[];
  invoiceParts: ProjectInvoicePartSummary[];
  selectedPartId: number | null;
  selectedInvoiceId: number | null;
  onSelect: (choice: SelectedProjectPartChoice | null) => void;
}

function normalizeQuery(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک');
}

export function ProjectPartCombobox({
  allParts,
  invoiceParts,
  selectedPartId,
  selectedInvoiceId,
  onSelect,
}: ProjectPartComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedInvoiceEntry = useMemo(
    () =>
      selectedPartId !== null && selectedInvoiceId !== null
        ? invoiceParts.find(
            (ip) => ip.partId === selectedPartId && ip.invoiceId === selectedInvoiceId,
          ) ?? null
        : null,
    [invoiceParts, selectedPartId, selectedInvoiceId],
  );

  const selectedGeneralPart = useMemo(
    () =>
      selectedPartId !== null
        ? allParts.find((p) => p.id === selectedPartId) ?? null
        : null,
    [allParts, selectedPartId],
  );

  const selectedLabel = selectedInvoiceEntry
    ? `${selectedInvoiceEntry.partName} (فاکتور #${toPersianDigits(selectedInvoiceEntry.invoiceId)})`
    : selectedGeneralPart
      ? selectedGeneralPart.name
      : '';

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const normQ = useMemo(() => normalizeQuery(query), [query]);

  // 1. Highlighted items from this project's linked invoices (sorted: remaining > 0 first)
  const matchingInvoiceParts = useMemo(() => {
    const filtered = invoiceParts.filter((ip) => {
      if (!normQ) return true;
      const hay = normalizeQuery(
        `${ip.partName} ${ip.organizationName} #${ip.invoiceId} فاکتور ${ip.invoiceId}`,
      );
      return hay.includes(normQ);
    });
    return [...filtered].sort((a, b) => {
      const aHas = a.remainingQuantity > 0 ? 1 : 0;
      const bHas = b.remainingQuantity > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return b.invoiceId - a.invoiceId;
    });
  }, [invoiceParts, normQ]);

  // Track partIds that already appear in invoiceParts (we still allow picking from general inventory below)
  const invoicePartIdSet = useMemo(
    () => new Set(invoiceParts.map((ip) => ip.partId)),
    [invoiceParts],
  );

  // 2. Other inventory parts (with invoice-related parts pushed to bottom of general list if duplicated)
  const matchingOtherParts = useMemo(() => {
    const filtered = allParts.filter((p) => {
      if (!normQ) return true;
      const hay = normalizeQuery(`${p.name} ${p.description} ${p.lastVendor}`);
      return hay.includes(normQ);
    });
    return [...filtered].sort((a, b) => {
      const aInInv = invoicePartIdSet.has(a.id) ? 1 : 0;
      const bInInv = invoicePartIdSet.has(b.id) ? 1 : 0;
      if (aInInv !== bInInv) return aInInv - bInInv;
      return b.quantityFree - a.quantityFree;
    });
  }, [allParts, invoicePartIdSet, normQ]);

  const handleClear = () => {
    onSelect(null);
    setQuery('');
    inputRef.current?.focus();
    setOpen(true);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search
          size={14}
          className="pointer-events-none absolute right-3 text-slate-400"
        />
        <input
          ref={inputRef}
          id="pp-part"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label="جستجو و انتخاب قطعه برای پروژه"
          value={open ? query : selectedLabel}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
            }
          }}
          placeholder={
            invoiceParts.length > 0
              ? 'جستجوی قطعه (قطعات فاکتور پروژه در ابتدا)…'
              : 'جستجو و انتخاب قطعه از انبار…'
          }
          className={`w-full rounded-lg border pr-8 pl-8 py-2 text-sm transition-colors ${
            selectedInvoiceEntry
              ? 'border-[#b98344] dark:border-[#d9a773] bg-[#fdf6e7] dark:bg-[#2f2317] text-slate-900 dark:text-white font-medium'
              : 'border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 text-slate-900 dark:text-white'
          }`}
        />
        {selectedPartId !== null || query ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label="پاک کردن انتخاب قطعه"
            className="absolute left-2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X size={14} />
          </button>
        ) : (
          <ChevronDown
            size={14}
            className="pointer-events-none absolute left-2.5 text-slate-400"
          />
        )}
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 left-0 mt-1.5 z-40 max-h-80 overflow-y-auto rounded-xl border border-[#c8b89a] dark:border-[#5a4231] bg-[#faf7f2] dark:bg-[#211812] shadow-xl divide-y divide-[#e4dac8] dark:divide-[#3a2a1f]"
        >
          {/* Priority Group: Project Linked Invoice Parts */}
          {matchingInvoiceParts.length > 0 && (
            <div className="p-1.5 bg-[#f7ebd4]/80 dark:bg-[#312316]/90">
              <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-bold text-[#7c4d1e] dark:text-[#eab97f]">
                <span className="inline-flex items-center gap-1.5">
                  <Receipt size={13} />
                  <span>قطعات فاکتورهای این پروژه (اولویت و کسر از فاکتور)</span>
                </span>
                <span className="font-mono tabular-nums">
                  {toPersianDigits(matchingInvoiceParts.length)} مورد
                </span>
              </div>
              <div className="space-y-1">
                {matchingInvoiceParts.map((ip) => {
                  const isSelected =
                    selectedPartId === ip.partId && selectedInvoiceId === ip.invoiceId;
                  const exhausted = ip.remainingQuantity === 0;
                  return (
                    <button
                      key={`inv-${ip.invoiceId}-${ip.partId}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelect({
                          partId: ip.partId,
                          invoiceId: ip.invoiceId,
                          organizationId: ip.organizationId,
                          remainingInInvoice: ip.remainingQuantity,
                        });
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full text-right px-3 py-2 rounded-lg border transition-colors flex items-start justify-between gap-2 ${
                        isSelected
                          ? 'border-[#9a5f26] dark:border-[#e3ae72] bg-[#f0dec0] dark:bg-[#46311d]'
                          : 'border-[#dfcba8] dark:border-[#543c27] bg-[#fffaf0] dark:bg-[#2a1f16] hover:bg-[#f4e4c8] dark:hover:bg-[#3b2b1d]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {ip.partName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#7a5436] dark:text-[#d9b289] tabular-nums">
                          <span className="font-mono font-bold">
                            فاکتور #{toPersianDigits(ip.invoiceId)}
                          </span>
                          <span>·</span>
                          <span>{ip.organizationName}</span>
                          <span>·</span>
                          <span>آزاد در سازمان: {toPersianDigits(ip.freeInOrg)}</span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-mono tabular-nums px-2 py-0.5 rounded border ${
                          exhausted
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : 'border-[#c58e49] dark:border-[#b98344] bg-[#f8e7c5] dark:bg-[#4a341d] text-[#6d4214] dark:text-[#f5cfa0] font-semibold'
                        }`}
                      >
                        {exhausted
                          ? `کامل (${toPersianDigits(ip.invoiceQuantity)}/${toPersianDigits(ip.invoiceQuantity)})`
                          : `باقی‌مانده: ${toPersianDigits(ip.remainingQuantity)} از ${toPersianDigits(ip.invoiceQuantity)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Secondary Group: All Inventory Parts */}
          <div className="p-1.5">
            <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>
                {matchingInvoiceParts.length > 0 ? 'سایر قطعات انبار' : 'قطعات موجود در انبار'}
              </span>
              <span className="font-mono tabular-nums">
                {toPersianDigits(matchingOtherParts.length)} قطعه
              </span>
            </div>
            {matchingOtherParts.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                قطعه‌ای با این عبارت پیدا نشد.
              </div>
            ) : (
              <div className="space-y-0.5">
                {matchingOtherParts.map((p) => {
                  const isSelected = selectedPartId === p.id && selectedInvoiceId === null;
                  return (
                    <button
                      key={`part-${p.id}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelect({
                          partId: p.id,
                          invoiceId: null,
                          organizationId: null,
                          remainingInInvoice: null,
                        });
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full text-right px-3 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#ede5d4] dark:bg-[#35271d] text-slate-900 dark:text-white font-semibold'
                          : 'hover:bg-[#f2ebde] dark:hover:bg-[#2c2017] text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span className="text-xs sm:text-sm truncate">{p.name}</span>
                      <span
                        className={`shrink-0 text-[11px] font-mono tabular-nums ${
                          p.quantityFree > 0
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        آزاد: {toPersianDigits(p.quantityFree)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
