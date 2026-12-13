import { ArrowUpLeft } from 'lucide-react';
import { formatMoney, toPersianDigits } from '../lib/jalali';
import type { DashboardDTO } from '../lib/types';
import { PartImage } from './PartImage';

interface DashboardViewProps {
  data: DashboardDTO | null;
  loading: boolean;
  onOpenPart: (id: number) => void;
  onOpenProject: (id: number) => void;
  onOpenSection: (section: 'parts' | 'projects' | 'ideas' | 'invoices' | 'organizations') => void;
}

function stockTone(free: number) {
  if (free === 0) return 'text-[#c0392b] dark:text-[#df7d72]';
  if (free <= 2) return 'text-[#e65100] dark:text-[#e5934c]';
  return 'text-[#2e7d32] dark:text-[#6fb573]';
}

export function DashboardView({
  data,
  loading,
  onOpenPart,
  onOpenProject,
  onOpenSection,
}: DashboardViewProps) {
  if (loading || !data) {
    return (
      <div className="space-y-7 animate-pulse">
        <div className="h-28 rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]" />
          <div className="h-80 rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13]" />
        </div>
      </div>
    );
  }

  const { stats, latestParts, lowStockParts, activeProjects, latestPurchases, orgSummaries } = data;

  const kpis = [
    {
      label: 'انواع قطعات',
      value: toPersianDigits(stats.partTypes),
      sub: `${toPersianDigits(stats.totalItems)} عدد کل موجودی`,
      action: () => onOpenSection('parts'),
    },
    {
      label: 'موجودی آزاد',
      value: toPersianDigits(stats.freeItems),
      sub: `${toPersianDigits(stats.inUseItems)} عدد در پروژه‌ها`,
      action: () => onOpenSection('parts'),
    },
    {
      label: 'پروژه‌های فعال',
      value: toPersianDigits(stats.activeProjects),
      sub: `${toPersianDigits(stats.ideasCount)} ایده ثبت‌شده`,
      action: () => onOpenSection('projects'),
    },
    {
      label: 'فاکتور در انتظار',
      value: toPersianDigits(stats.pendingInvoices),
      sub: 'مشاهده فاکتورها',
      action: () => onOpenSection('invoices'),
    },
    {
      label: 'ارزش کل انبار',
      value: formatMoney(stats.inventoryValue),
      sub: 'تومان (بر اساس تاریخچه خرید)',
      action: () => onOpenSection('organizations'),
    },
  ];

  return (
    <div className="space-y-7">
      {/* Unified Editorial Summary Strip */}
      <section
        aria-label="خلاصه وضعیت انبار"
        className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[#dfd3be] dark:divide-[#4d3729] overflow-hidden"
      >
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.action}
            className="group text-right p-5 hover:bg-[#f3ecdf] dark:hover:bg-[#2e2219] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8b5e3c]"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#7a6050] dark:text-[#c8b89a]">
              <span>{kpi.label}</span>
              <ArrowUpLeft
                size={14}
                className="opacity-0 group-hover:opacity-100 text-[#8b5e3c] dark:text-[#d4a96a] transition-opacity"
              />
            </div>
            <div className="mt-2 text-2xl font-bold text-[#8b5e3c] dark:text-[#d4a96a] tabular-nums tracking-tight">
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums truncate">
              {kpi.sub}
            </div>
          </button>
        ))}
      </section>

      {/* Main 2-Column Editorial Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold text-[#3d2b1f] dark:text-[#faf7f2]">قطعات اخیر انبار</h2>
            <button
              type="button"
              onClick={() => onOpenSection('parts')}
              className="text-xs font-semibold text-[#8b5e3c] dark:text-[#d4a96a] hover:underline whitespace-nowrap"
            >
              مشاهده همه قطعات
            </button>
          </div>
          {latestParts.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#7a6050] dark:text-[#c8b89a]">
              هنوز قطعه‌ای در انبار ثبت نشده است.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#dfd3be] dark:border-[#4d3729] text-xs font-medium text-[#7a6050] dark:text-[#c8b89a]">
                    <th className="text-right py-3 px-5 font-medium">قطعه</th>
                    <th className="text-right py-3 px-4 font-medium">آخرین فروشنده</th>
                    <th className="text-left py-3 px-4 font-medium">میانگین قیمت</th>
                    <th className="text-left py-3 px-5 font-medium">آزاد / کل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ede5d4] dark:divide-[#3a2a1e]">
                  {latestParts.map((part) => (
                    <tr
                      key={part.id}
                      className="hover:bg-[#f3ecdf]/70 dark:hover:bg-[#2e2219]/70 transition-colors"
                    >
                      <td className="py-3 px-5">
                        <button
                          type="button"
                          onClick={() => onOpenPart(part.id)}
                          className="flex items-center gap-3 text-right group focus:outline-none"
                        >
                          <PartImage
                            src={part.imagePath}
                            alt={part.name}
                            size="sm"
                            className="h-10 w-12 rounded-md shrink-0 border border-[#c8b89a] dark:border-[#4d3729]"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#3d2b1f] dark:text-[#faf7f2] group-hover:text-[#8b5e3c] dark:group-hover:text-[#d4a96a] transition-colors truncate max-w-[340px]">
                              {part.name}
                            </div>
                            {part.tags.length > 0 && (
                              <div className="text-xs text-[#7a6050] dark:text-[#c8b89a] truncate max-w-[340px]">
                                {part.tags.map((t) => t.name).join(' · ')}
                              </div>
                            )}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-[#634a3a] dark:text-[#ede5d4]">
                        {part.lastVendor || '—'}
                      </td>
                      <td className="py-3 px-4 text-left font-mono text-xs text-[#3d2b1f] dark:text-[#ede5d4] tabular-nums">
                        {part.avgPrice > 0 ? `${formatMoney(part.avgPrice)} ت` : '—'}
                      </td>
                      <td className="py-3 px-5 text-left tabular-nums">
                        <span className={`font-bold ${stockTone(part.quantityFree)}`}>
                          {toPersianDigits(part.quantityFree)}
                        </span>
                        <span className="text-[#7a6050] dark:text-[#c8b89a]">
                          {' '}
                          / {toPersianDigits(part.quantityTotal)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-between gap-4">
              <h2 className="text-sm font-bold text-[#3d2b1f] dark:text-[#faf7f2]">پروژه‌های فعال</h2>
              <button
                type="button"
                onClick={() => onOpenSection('projects')}
                className="text-xs font-semibold text-[#8b5e3c] dark:text-[#d4a96a] hover:underline whitespace-nowrap"
              >
                همه پروژه‌ها
              </button>
            </div>
            {activeProjects.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#7a6050] dark:text-[#c8b89a]">
                پروژه فعالی ثبت نشده است.
              </div>
            ) : (
              <ul className="divide-y divide-[#ede5d4] dark:divide-[#3a2a1e]">
                {activeProjects.map((proj) => (
                  <li key={proj.id}>
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      className="w-full px-5 py-3.5 text-right hover:bg-[#f3ecdf]/70 dark:hover:bg-[#2e2219] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#3d2b1f] dark:text-[#faf7f2] truncate">
                          {proj.name}
                        </div>
                        <div className="mt-0.5 text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums">
                          {toPersianDigits(proj.activePartUnits)} عدد قطعه فعال · شروع{' '}
                          {proj.startedAt || '—'}
                        </div>
                      </div>
                      <span className="text-xs font-mono text-[#8b5e3c] dark:text-[#d4a96a] shrink-0 tabular-nums">
                        {formatMoney(proj.totalCost)} ت
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {lowStockParts.length > 0 && (
            <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
                <h2 className="text-sm font-bold text-[#3d2b1f] dark:text-[#faf7f2]">
                  هشدار کمبود موجودی
                </h2>
              </div>
              <ul className="divide-y divide-[#ede5d4] dark:divide-[#3a2a1e]">
                {lowStockParts.map((part) => (
                  <li key={part.id}>
                    <button
                      type="button"
                      onClick={() => onOpenPart(part.id)}
                      className="w-full px-5 py-3 text-right hover:bg-[#f3ecdf]/70 dark:hover:bg-[#2e2219] flex items-center justify-between gap-3"
                    >
                      <span className="text-sm text-[#3d2b1f] dark:text-[#ede5d4] truncate">
                        {part.name}
                      </span>
                      <span
                        className={`text-xs font-semibold shrink-0 tabular-nums ${stockTone(part.quantityFree)}`}
                      >
                        {part.quantityFree === 0
                          ? 'اتمام موجودی'
                          : `${toPersianDigits(part.quantityFree)} عدد آزاد`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219] flex items-center justify-between gap-4">
              <h2 className="text-sm font-bold text-[#3d2b1f] dark:text-[#faf7f2]">
                موجودی به تفکیک سازمان
              </h2>
              <button
                type="button"
                onClick={() => onOpenSection('organizations')}
                className="text-xs font-semibold text-[#8b5e3c] dark:text-[#d4a96a] hover:underline whitespace-nowrap"
              >
                مدیریت
              </button>
            </div>
            <ul className="divide-y divide-[#ede5d4] dark:divide-[#3a2a1e]">
              {orgSummaries.map((org) => (
                <li key={org.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#3d2b1f] dark:text-[#faf7f2] truncate">
                      {org.name}
                      {org.isSelf && (
                        <span className="mr-1.5 text-xs font-normal text-[#8b5e3c] dark:text-[#d4a96a]">
                          (شخصی)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums">
                      {toPersianDigits(org.freeQuantity)} آزاد از {toPersianDigits(org.totalQuantity)}{' '}
                      عدد
                    </div>
                  </div>
                  <span className="text-xs font-mono text-[#3d2b1f] dark:text-[#ede5d4] tabular-nums shrink-0">
                    {formatMoney(org.totalValue)} ت
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Full-Width Purchase Ledger */}
      <section className="rounded-xl border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#241a13] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#c8b89a] dark:border-[#4d3729] bg-[#ede5d4]/75 dark:bg-[#2e2219]">
          <h2 className="text-sm font-bold text-[#3d2b1f] dark:text-[#faf7f2]">
            آخرین خریدهای ثبت‌شده
          </h2>
        </div>
        {latestPurchases.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#7a6050] dark:text-[#c8b89a]">
            هنوز خریدی ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#dfd3be] dark:border-[#4d3729] text-xs font-medium text-[#7a6050] dark:text-[#c8b89a]">
                  <th className="text-right py-3 px-5 font-medium">قطعه</th>
                  <th className="text-right py-3 px-4 font-medium">سازمان</th>
                  <th className="text-right py-3 px-4 font-medium">تاریخ</th>
                  <th className="text-left py-3 px-4 font-medium">تعداد</th>
                  <th className="text-left py-3 px-5 font-medium">مبلغ کل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ede5d4] dark:divide-[#3a2a1e]">
                {latestPurchases.map((pu) => (
                  <tr key={pu.id} className="hover:bg-[#f3ecdf]/70 dark:hover:bg-[#2e2219]">
                    <td className="py-3 px-5">
                      <button
                        type="button"
                        onClick={() => onOpenPart(pu.partId)}
                        className="font-medium text-[#3d2b1f] dark:text-[#faf7f2] hover:text-[#8b5e3c] dark:hover:text-[#d4a96a] text-right"
                      >
                        {pu.partName}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#634a3a] dark:text-[#ede5d4]">
                      {pu.organizationName || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#7a6050] dark:text-[#c8b89a] tabular-nums">
                      {pu.purchaseDate || '—'}
                    </td>
                    <td className="py-3 px-4 text-left tabular-nums font-medium">
                      {toPersianDigits(pu.quantity)}
                    </td>
                    <td className="py-3 px-5 text-left font-mono text-xs tabular-nums text-[#3d2b1f] dark:text-[#ede5d4]">
                      {formatMoney(pu.totalPrice)} ت
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
