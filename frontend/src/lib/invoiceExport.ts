import { formatMoney, toPersianDigits } from './jalali';

export interface PrintableInvoiceItem {
  name: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  notes?: string;
  productUrl?: string;
}

export interface PrintableInvoiceData {
  title: string;
  storeName: string;
  invoiceNumber?: string;
  orderNumber?: string;
  invoiceDate?: string;
  status?: string;
  currencyUnit: 'تومان' | 'ریال';
  shippingMethod?: string;
  shippingCost?: number;
  discount?: number;
  trackingCode?: string;
  paymentMethod?: string;
  notes?: string;
  items: PrintableInvoiceItem[];
  subtotal: number;
  grandTotal: number;
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

/** Generates a clean, self-contained printable RTL Persian HTML invoice document. */
export function buildPrintableInvoiceHtml(data: PrintableInvoiceData): string {
  const rowsHtml = data.items
    .map((item, idx) => {
      const link = safeHref(item.productUrl);
      const safeName = escapeHtml(item.name || '—');
      const nameCell = link
        ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${safeName}</a>`
        : safeName;
      const skuHtml = item.sku
        ? `<div class="sku">کد: ${escapeHtml(item.sku)}</div>`
        : '';
      const notesHtml = item.notes
        ? `<div class="note">${escapeHtml(item.notes)}</div>`
        : '';

      return `<tr>
        <td class="num">${toPersianDigits(idx + 1)}</td>
        <td class="desc">${nameCell}${skuHtml}${notesHtml}</td>
        <td class="num">${toPersianDigits(item.quantity)}</td>
        <td class="num">${formatMoney(item.unitPrice)}</td>
        <td class="num bold">${formatMoney(item.totalPrice)}</td>
      </tr>`;
    })
    .join('\n');

  const metaChips: string[] = [];
  if (data.invoiceNumber) metaChips.push(`<span><strong>شماره فاکتور:</strong> ${escapeHtml(toPersianDigits(data.invoiceNumber))}</span>`);
  if (data.orderNumber) metaChips.push(`<span><strong>شماره سفارش:</strong> ${escapeHtml(toPersianDigits(data.orderNumber))}</span>`);
  if (data.invoiceDate) metaChips.push(`<span><strong>تاریخ:</strong> ${escapeHtml(data.invoiceDate)}</span>`);
  if (data.status) metaChips.push(`<span><strong>وضعیت:</strong> ${escapeHtml(data.status)}</span>`);
  if (data.shippingMethod) metaChips.push(`<span><strong>روش ارسال:</strong> ${escapeHtml(data.shippingMethod)}</span>`);
  if (data.trackingCode) metaChips.push(`<span><strong>کد رهگیری:</strong> <span dir="ltr">${escapeHtml(data.trackingCode)}</span></span>`);
  if (data.paymentMethod) metaChips.push(`<span><strong>روش پرداخت:</strong> ${escapeHtml(data.paymentMethod)}</span>`);

  const shippingRow =
    data.shippingCost && data.shippingCost > 0
      ? `<tr><td colspan="4" class="summary-lbl">هزینه ارسال${data.shippingMethod ? ` (${escapeHtml(data.shippingMethod)})` : ''}</td><td class="num">${formatMoney(data.shippingCost)} ${escapeHtml(data.currencyUnit)}</td></tr>`
      : '';
  const discountRow =
    data.discount && data.discount > 0
      ? `<tr><td colspan="4" class="summary-lbl">تخفیف</td><td class="num">− ${formatMoney(data.discount)} ${escapeHtml(data.currencyUnit)}</td></tr>`
      : '';

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(data.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    background: #f5f0e6;
    color: #2c1e14;
    font-family: Vazirmatn, Tahoma, "Segoe UI", sans-serif;
    font-size: 13px;
    line-height: 1.7;
  }
  .sheet {
    max-width: 860px;
    margin: 0 auto;
    background: #faf7f2;
    border: 1.5px solid #c8b89a;
    border-radius: 12px;
    padding: 28px 32px;
  }
  .hdr {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    border-bottom: 2px solid #8b5e3c;
    padding-bottom: 16px;
    margin-bottom: 18px;
  }
  .hdr h1 { margin: 0 0 4px; font-size: 20px; color: #2c1e14; }
  .hdr .sub { font-size: 13px; color: #6b5442; }
  .total-box {
    background: #ede5d4;
    border: 1px solid #c8b89a;
    border-radius: 8px;
    padding: 10px 16px;
    text-align: left;
    min-width: 190px;
  }
  .total-box .lbl { font-size: 11px; color: #6b5442; }
  .total-box .val { font-size: 18px; font-weight: 700; color: #2c1e14; }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 22px;
    padding: 12px 14px;
    background: #f2ebdc;
    border: 1px solid #d9ccb4;
    border-radius: 8px;
    margin-bottom: 18px;
    font-size: 12px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
  }
  th, td {
    border: 1px solid #d5c7ad;
    padding: 8px 10px;
    vertical-align: top;
  }
  thead th {
    background: #ede5d4;
    font-weight: 700;
    font-size: 12px;
    color: #3e2b1d;
    text-align: right;
  }
  th.num, td.num { text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.bold { font-weight: 700; }
  td.desc a { color: #1d4ed8; text-decoration: none; }
  .sku { font-size: 11px; color: #7a624f; margin-top: 2px; font-family: monospace; }
  .note { font-size: 11px; color: #5f4b3b; margin-top: 2px; }
  tfoot td { background: #f5efe3; }
  tfoot tr.grand td { background: #e6dac4; font-weight: 700; font-size: 14px; }
  .summary-lbl { text-align: left; font-weight: 600; color: #4c3727; }
  .notes-box {
    margin-top: 12px;
    padding: 10px 14px;
    border-radius: 8px;
    background: #f5efe3;
    border: 1px dashed #c8b89a;
    font-size: 12px;
  }
  .footer {
    margin-top: 20px;
    font-size: 11px;
    color: #8a7460;
    display: flex;
    justify-content: space-between;
  }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { border: none; border-radius: 0; padding: 0; max-width: none; background: #fff; }
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div>
        <h1>${escapeHtml(data.title)}</h1>
        <div class="sub">تأمین‌کننده / فروشگاه: ${escapeHtml(data.storeName)} · واحد مبالغ: ${escapeHtml(data.currencyUnit)}</div>
      </div>
      <div class="total-box">
        <div class="lbl">مبلغ قابل پرداخت</div>
        <div class="val">${formatMoney(data.grandTotal)} ${escapeHtml(data.currencyUnit)}</div>
      </div>
    </div>

    ${metaChips.length > 0 ? `<div class="meta">${metaChips.join('')}</div>` : ''}

    <table>
      <thead>
        <tr>
          <th class="num" style="width:44px">ردیف</th>
          <th>شرح کالا / قطعه</th>
          <th class="num" style="width:68px">تعداد</th>
          <th class="num" style="width:120px">قیمت واحد (${escapeHtml(data.currencyUnit)})</th>
          <th class="num" style="width:130px">قیمت کل (${escapeHtml(data.currencyUnit)})</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4" class="summary-lbl">جمع اقلام (${toPersianDigits(data.items.length)} قلم)</td>
          <td class="num">${formatMoney(data.subtotal)} ${escapeHtml(data.currencyUnit)}</td>
        </tr>
        ${shippingRow}
        ${discountRow}
        <tr class="grand">
          <td colspan="4" class="summary-lbl">جمع کل نهایی</td>
          <td class="num">${formatMoney(data.grandTotal)} ${escapeHtml(data.currencyUnit)}</td>
        </tr>
      </tfoot>
    </table>

    ${data.notes ? `<div class="notes-box"><strong>توضیحات:</strong> ${escapeHtml(data.notes)}</div>` : ''}

    <div class="footer">
      <span>دفترچه مهندسی — مدیریت انبار قطعات الکترونیکی</span>
      <span>تعداد کل اقلام: ${toPersianDigits(data.items.reduce((s, i) => s + i.quantity, 0))} عدد</span>
    </div>
  </div>
</body>
</html>`;
}

function csvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Builds a UTF-8 BOM CSV file that opens cleanly in Microsoft Excel with Persian text intact. */
export function buildInvoiceCsv(data: PrintableInvoiceData): string {
  const header = [
    'ردیف',
    'نام کالا',
    'کد کالا',
    'تعداد',
    `قیمت واحد (${data.currencyUnit})`,
    `قیمت کل (${data.currencyUnit})`,
    'یادداشت',
    'لینک محصول',
  ];
  const lines = [header.map(csvCell).join(',')];
  data.items.forEach((item, idx) => {
    lines.push(
      [
        idx + 1,
        item.name,
        item.sku ?? '',
        item.quantity,
        Math.round(item.unitPrice),
        Math.round(item.totalPrice),
        item.notes ?? '',
        item.productUrl ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  });
  if (data.shippingCost && data.shippingCost > 0) {
    lines.push(
      ['', `هزینه ارسال${data.shippingMethod ? ` (${data.shippingMethod})` : ''}`, '', 1, data.shippingCost, data.shippingCost, '', '']
        .map(csvCell)
        .join(','),
    );
  }
  if (data.discount && data.discount > 0) {
    lines.push(['', 'تخفیف', '', 1, -data.discount, -data.discount, '', ''].map(csvCell).join(','));
  }
  lines.push(['', 'جمع کل نهایی', '', '', '', Math.round(data.grandTotal), '', ''].map(csvCell).join(','));
  return '\ufeff' + lines.join('\r\n');
}

export function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Prints a standalone HTML document using a hidden iframe (avoids window.open popups). */
export function printHtmlDocument(htmlDoc: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 500);
  };
  iframe.contentWindow.onafterprint = cleanup;
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  }, 150);
}
