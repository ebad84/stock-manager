import { formatJalaliParts, parseJalaliDate, toEnglishDigits } from './jalali';
import type { ExtractedInvoiceDTO, ExtractedInvoiceItem, InvoiceCurrency } from './types';

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&zwnj;/gi, '\u200c')
    .replace(/&lrm;|&rlm;/gi, '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return Number.isFinite(cp) && cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp < 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAmount(raw: string): number {
  const normalized = toEnglishDigits(cleanText(raw))
    .replace(/[٬,،]/g, '')
    .replace(/٫/g, '.');
  const match = /(\d+(?:\.\d+)?)/.exec(normalized);
  if (!match) return 0;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
}

function parseQty(raw: string): number {
  const normalized = toEnglishDigits(cleanText(raw)).replace(/[٬,،]/g, '');
  const match = /(\d+)/.exec(normalized);
  if (!match) return 1;
  const val = parseInt(match[1], 10);
  return Number.isFinite(val) && val > 0 ? val : 1;
}

function toToman(amount: number, currency: InvoiceCurrency): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return currency === 'IRR' ? Math.round(amount / 10) : Math.round(amount);
}

function normalizeExtractedDate(raw: string): string {
  const eng = toEnglishDigits(cleanText(raw));
  const match = /(1[34]\d{2})[/-](\d{1,2})[/-](\d{1,2})/.exec(eng);
  if (!match) return '';
  const parsed = parseJalaliDate(`${match[1]}/${match[2]}/${match[3]}`);
  if (!parsed) return '';
  return formatJalaliParts(parsed.jy, parsed.jm, parsed.jd);
}

function resolveProductUrl(href: string, baseOrigin: string): string {
  const trimmed = decodeHtmlEntities(href || '').trim();
  if (!trimmed || trimmed.startsWith('#') || /^javascript:/i.test(trimmed)) return '';
  try {
    const resolved = new URL(trimmed, baseOrigin);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    return resolved.toString();
  } catch {
    return '';
  }
}

function extractFirstHref(fragment: string, baseOrigin: string): string {
  const m = /<a[^>]+href=["']([^"']+)["']/i.exec(fragment);
  return m?.[1] ? resolveProductUrl(m[1], baseOrigin) : '';
}

function extractBalancedTagBlock(html: string, openTagRegex: RegExp, tagName: string): string {
  const startMatch = openTagRegex.exec(html);
  if (!startMatch) return '';
  const startIdx = startMatch.index;
  const tagRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = startIdx;
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[1] === '/') {
      depth -= 1;
      if (depth <= 0) {
        return html.slice(startIdx, m.index + m[0].length);
      }
    } else {
      depth += 1;
    }
  }
  return html.slice(startIdx);
}

function getCells(trHtml: string): string[] {
  return [...trHtml.matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)].map((m) => m[1]);
}

function detectStore(html: string): 'lion' | 'caferobot' | 'eca' | 'generic' {
  const lower = html.toLowerCase();
  if (
    lower.includes('product-list-factor') ||
    lower.includes('lionelectronic.ir') ||
    html.includes('لیون الکترونیک')
  ) {
    return 'lion';
  }
  if (
    lower.includes('my-orders-table') ||
    lower.includes('thecaferobot.com') ||
    html.includes('کافه ربات')
  ) {
    return 'caferobot';
  }
  if (
    lower.includes('id="order-products"') ||
    lower.includes("id='order-products'") ||
    lower.includes('eshop.eca.ir') ||
    html.includes('الکترونیک ECA')
  ) {
    return 'eca';
  }
  return 'generic';
}

function parseLionInvoice(html: string): ExtractedInvoiceDTO {
  const baseOrigin = 'https://lionelectronic.ir';
  const currency: InvoiceCurrency = html.includes('تومان') && !html.includes('به ریال') ? 'IRT' : 'IRR';
  const warnings: string[] = [];

  // Canonical URL
  const canonicalMatch =
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i.exec(html) ??
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i.exec(html);
  const sourceUrl = canonicalMatch?.[1] ? resolveProductUrl(canonicalMatch[1], baseOrigin) : '';

  // Header metadata (invoice number, order number, order date)
  let invoiceNumber = '';
  let orderNumber = '';
  let orderDate = '';
  const headerTable = extractBalancedTagBlock(
    html,
    /<table[^>]+class=["'][^"']*invoice-header-table[^"']*["'][^>]*>/i,
    'table',
  );
  if (headerTable) {
    const trs = [...headerTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    for (const tr of trs) {
      const cells = getCells(tr[1]).map((c) => stripTags(c));
      for (let i = 0; i < cells.length - 1; i++) {
        const lbl = cells[i];
        const val = cells[i + 1];
        if (lbl.includes('شماره فاکتور') && !invoiceNumber) invoiceNumber = toEnglishDigits(val);
        if (lbl.includes('شماره سفارش') && !orderNumber) orderNumber = toEnglishDigits(val);
        if (lbl.includes('تاریخ ثبت سفارش') && !orderDate) orderDate = normalizeExtractedDate(val);
      }
    }
  }
  if (!orderNumber) {
    const m = /شماره\s*سفارش[:\s_#-]*([0-9۰-۹]+)/.exec(html);
    if (m) orderNumber = toEnglishDigits(m[1]);
  }

  // Items table
  const items: ExtractedInvoiceItem[] = [];
  let subtotalOriginal = 0;
  const prodTable = extractBalancedTagBlock(
    html,
    /<table[^>]+class=["'][^"']*product-list-factor[^"']*["'][^>]*>/i,
    'table',
  );
  if (prodTable) {
    const tbodyMatch = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(prodTable);
    const bodyHtml = tbodyMatch ? tbodyMatch[1] : prodTable;
    const trRegex = /<tr([^>]*)>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(bodyHtml)) !== null) {
      const trAttrs = trMatch[1] || '';
      const trInner = trMatch[2] || '';
      if (/invoice-words-row/i.test(trAttrs)) continue;
      if (/invoice-total-row/i.test(trAttrs)) {
        const tds = getCells(trInner);
        if (tds.length >= 2) {
          subtotalOriginal = parseAmount(stripTags(tds[tds.length - 1]));
        }
        continue;
      }
      if (/<th\b/i.test(trInner) && !/<td\b/i.test(trInner)) continue;

      const tds = getCells(trInner);
      if (tds.length < 6) continue;

      const code = toEnglishDigits(stripTags(tds[1]));
      const nameCell = tds[2];
      const linkMatch =
        /<a[^>]+class=["'][^"']*invoice-product-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(
          nameCell,
        ) ??
        /<a[^>]+href=["']([^"']+)["'][^>]*class=["'][^"']*invoice-product-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(
          nameCell,
        ) ??
        /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(nameCell);

      const productUrl = linkMatch?.[1] ? resolveProductUrl(linkMatch[1], baseOrigin) : '';
      const partNumber = linkMatch?.[2] ? stripTags(linkMatch[2]) : '';

      const descPs = [...nameCell.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
        .map((m) => stripTags(m[1]))
        .filter(Boolean);
      const persianDesc = descPs[0] || '';
      const englishDesc = descPs[1] || '';

      let displayName = '';
      if (persianDesc && partNumber && !persianDesc.includes(partNumber)) {
        displayName = `${persianDesc} (${partNumber})`;
      } else {
        displayName = persianDesc || partNumber || stripTags(nameCell);
      }

      const quantity = parseQty(stripTags(tds[3]));
      const unitPriceOriginal = parseAmount(stripTags(tds[4]));
      const totalPriceOriginal = parseAmount(stripTags(tds[5])) || quantity * unitPriceOriginal;

      items.push({
        index: items.length + 1,
        name: displayName,
        sku: code,
        partNumber,
        description: [persianDesc, englishDesc].filter(Boolean).join('\n'),
        productUrl,
        quantity,
        unitPriceOriginal,
        totalPriceOriginal,
        unitPriceToman: toToman(unitPriceOriginal, currency),
        totalPriceToman: toToman(totalPriceOriginal, currency),
      });
    }
  }

  // Summary table (shipping, discount, grand total, notes, tracking)
  let shippingCostOriginal = 0;
  let shippingMethod = '';
  let discountOriginal = 0;
  let grandTotalOriginal = 0;
  let customerNotes = '';
  let trackingCode = '';

  const summaryTable = extractBalancedTagBlock(
    html,
    /<table[^>]+class=["'][^"']*invoice-summary-table[^"']*["'][^>]*>/i,
    'table',
  );
  if (summaryTable) {
    const trs = [...summaryTable.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi)];
    for (const tr of trs) {
      const attrs = tr[1] || '';
      const tds = getCells(tr[2]).map((c) => stripTags(c));
      if (tds.length < 2) continue;
      const lbl = tds[0];
      const val = tds[1];

      if (lbl.includes('هزینه ارسال')) {
        const colonIdx = lbl.indexOf(':');
        if (colonIdx !== -1) shippingMethod = lbl.slice(colonIdx + 1).trim();
        shippingCostOriginal = parseAmount(val);
      } else if (lbl === 'تخفیف' || lbl.includes('کد تخفیف')) {
        discountOriginal += parseAmount(val);
      } else if (/invoice-order-total-row/i.test(attrs) || lbl.includes('مجموع سفارش')) {
        grandTotalOriginal = parseAmount(val);
      } else if (/invoice-description-row/i.test(attrs) || lbl.includes('توضیحات')) {
        customerNotes = val;
      } else if (lbl.includes('کد رهگیری')) {
        trackingCode = toEnglishDigits(val);
      }
    }
  }

  if (subtotalOriginal === 0) {
    subtotalOriginal = items.reduce((s, it) => s + it.totalPriceOriginal, 0);
  }
  if (grandTotalOriginal === 0) {
    grandTotalOriginal = Math.max(0, subtotalOriginal + shippingCostOriginal - discountOriginal);
  }
  if (items.length === 0) {
    warnings.push('هیچ ردیف کالایی در جدول فاکتور لیون الکترونیک یافت نشد.');
  }

  return {
    storeKey: 'lion',
    storeName: 'لیون الکترونیک',
    sourceUrl,
    invoiceNumber,
    orderNumber,
    orderDate,
    status: '',
    originalCurrency: currency,
    currencyLabel: currency === 'IRR' ? 'ریال' : 'تومان',
    items,
    subtotalOriginal,
    shippingCostOriginal,
    discountOriginal,
    grandTotalOriginal,
    subtotalToman: toToman(subtotalOriginal, currency),
    shippingCostToman: toToman(shippingCostOriginal, currency),
    discountToman: toToman(discountOriginal, currency),
    grandTotalToman: toToman(grandTotalOriginal, currency),
    shippingMethod,
    trackingCode,
    paymentMethod: '',
    customerNotes,
    warnings,
  };
}

function parseCafeRobotInvoice(html: string): ExtractedInvoiceDTO {
  const baseOrigin = 'https://thecaferobot.com';
  const currency: InvoiceCurrency = 'IRT';
  const warnings: string[] = [];

  // Order number
  let orderNumber = '';
  const titleMatch =
    /<h1[^>]+class=["'][^"']*page-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i.exec(html) ??
    /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (titleMatch) {
    const m = /#?\s*([0-9۰-۹]{4,})/.exec(stripTags(titleMatch[1]));
    if (m) orderNumber = toEnglishDigits(m[1]);
  }

  // Order status
  const statusMatch = /<span[^>]+class=["'][^"']*order-status[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(html);
  const status = statusMatch ? stripTags(statusMatch[1]) : '';

  // Order date
  let orderDate = '';
  const dateBlockMatch = /<div[^>]+class=["'][^"']*order-date[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html);
  if (dateBlockMatch) {
    orderDate = normalizeExtractedDate(stripTags(dateBlockMatch[1]));
  }

  // Shipping & payment methods
  const shipBoxMatch =
    /<div[^>]+class=["'][^"']*box-order-shipping-method[^"']*["'][^>]*>[\s\S]*?<div[^>]+class=["'][^"']*box-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(
      html,
    );
  const shippingMethod = shipBoxMatch ? stripTags(shipBoxMatch[1]) : '';

  const payBoxMatch =
    /<div[^>]+class=["'][^"']*box-order-billing-method[^"']*["'][^>]*>[\s\S]*?<div[^>]+class=["'][^"']*box-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(
      html,
    );
  const paymentMethod = payBoxMatch ? stripTags(payBoxMatch[1]) : '';

  // Tracking code
  let trackingCode = '';
  const trackMatch =
    /<[^>]+class=["'][^"']*tracking-number[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|td|p)>/i.exec(html);
  if (trackMatch) {
    const digits = toEnglishDigits(stripTags(trackMatch[1])).match(/[A-Za-z0-9]{8,}/);
    trackingCode = digits ? digits[0] : stripTags(trackMatch[1]);
  }

  // Items table
  const items: ExtractedInvoiceItem[] = [];
  let subtotalOriginal = 0;
  let shippingCostOriginal = 0;
  let discountOriginal = 0;
  let grandTotalOriginal = 0;

  const orderTable = extractBalancedTagBlock(
    html,
    /<table[^>]+id=["']my-orders-table["'][^>]*>/i,
    'table',
  );
  if (orderTable) {
    const rowRe = /<tr[^>]+id=["']order-item-row-\d+["'][^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(orderTable)) !== null) {
      const trHtml = rm[1];

      const nameTdMatch = /<td[^>]+class=["'][^"']*\bcol\s+name\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(
        trHtml,
      );
      const nameTd = nameTdMatch ? nameTdMatch[1] : '';
      const productUrl = extractFirstHref(nameTd, baseOrigin);

      const strongNameMatch =
        /<strong[^>]+class=["'][^"']*product-item-name[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i.exec(nameTd);
      let name = strongNameMatch ? stripTags(strongNameMatch[1]) : stripTags(nameTd);

      // Append Magento item options (e.g. مدل: 3.3V)
      const optDt = /<dl[^>]+class=["'][^"']*item-options[^"']*["'][^>]*>([\s\S]*?)<\/dl>/i.exec(nameTd);
      if (optDt) {
        const dts = [...optDt[1].matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)];
        const optParts = dts
          .map((o) => `${stripTags(o[1])}: ${stripTags(o[2])}`)
          .filter((s) => s.length > 2);
        if (optParts.length > 0) {
          name = `${name} (${optParts.join('، ')})`;
        }
      }

      const skuMatch = /<td[^>]+class=["'][^"']*\bcol\s+sku\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(trHtml);
      const sku = skuMatch ? stripTags(skuMatch[1]) : '';

      const priceMatch = /<td[^>]+class=["'][^"']*\bcol\s+price\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(
        trHtml,
      );
      const unitPriceOriginal = priceMatch ? parseAmount(stripTags(priceMatch[1])) : 0;

      // CRITICAL: Magento qty cell has BOTH "سفارش داده شده" and "ارسال شده"
      const qtyTdMatch = /<td[^>]+class=["'][^"']*\bcol\s+qty\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(
        trHtml,
      );
      let quantity = 1;
      if (qtyTdMatch) {
        const qtyTd = qtyTdMatch[1];
        const orderedLi =
          /<li[^>]*>[\s\S]*?سفارش داده شده[\s\S]*?<span[^>]+class=["'][^"']*content[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(
            qtyTd,
          ) ??
          /<span[^>]+class=["'][^"']*content[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(qtyTd);
        quantity = orderedLi ? parseQty(stripTags(orderedLi[1])) : parseQty(stripTags(qtyTd));
      }

      const subMatch = /<td[^>]+class=["'][^"']*\bcol\s+subtotal\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i.exec(
        trHtml,
      );
      const totalPriceOriginal = subMatch ? parseAmount(stripTags(subMatch[1])) : quantity * unitPriceOriginal;

      items.push({
        index: items.length + 1,
        name,
        sku,
        partNumber: sku,
        description: '',
        productUrl,
        quantity,
        unitPriceOriginal,
        totalPriceOriginal,
        unitPriceToman: toToman(unitPriceOriginal, currency),
        totalPriceToman: toToman(totalPriceOriginal, currency),
      });
    }

    // tfoot totals
    const tfootMatch = /<tfoot[^>]*>([\s\S]*?)<\/tfoot>/i.exec(orderTable);
    if (tfootMatch) {
      const fRows = [...tfootMatch[1].matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi)];
      for (const fr of fRows) {
        const cls = fr[1] || '';
        const rowText = stripTags(fr[2]);
        // Skip base_grandtotal row (which is in Rial with decimals)
        if (/base_grandtotal/i.test(cls)) continue;
        const priceSpan = /<span[^>]+class=["'][^"']*price[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(fr[2]);
        const amount = priceSpan ? parseAmount(stripTags(priceSpan[1])) : parseAmount(rowText);

        if (/\bsubtotal\b/i.test(cls) || rowText.includes('قیمت کالا')) {
          subtotalOriginal = amount;
        } else if (/\bshipping\b/i.test(cls) || rowText.includes('ارسال و حمل')) {
          shippingCostOriginal = amount;
        } else if (/\bdiscount\b/i.test(cls) || rowText.includes('تخفیف')) {
          discountOriginal = amount;
        } else if (/\bgrand_total\b/i.test(cls) || rowText.includes('مبلغ کل نهایی')) {
          grandTotalOriginal = amount;
        }
      }
    }
  }

  if (subtotalOriginal === 0) {
    subtotalOriginal = items.reduce((s, it) => s + it.totalPriceOriginal, 0);
  }
  if (grandTotalOriginal === 0) {
    grandTotalOriginal = Math.max(0, subtotalOriginal + shippingCostOriginal - discountOriginal);
  }
  if (items.length === 0) {
    warnings.push('هیچ ردیف کالایی در جدول سفارش کافه ربات یافت نشد.');
  }

  return {
    storeKey: 'caferobot',
    storeName: 'کافه ربات',
    sourceUrl: orderNumber ? `${baseOrigin}/store/sales/order/view/` : '',
    invoiceNumber: '',
    orderNumber,
    orderDate,
    status,
    originalCurrency: currency,
    currencyLabel: 'تومان',
    items,
    subtotalOriginal,
    shippingCostOriginal,
    discountOriginal,
    grandTotalOriginal,
    subtotalToman: toToman(subtotalOriginal, currency),
    shippingCostToman: toToman(shippingCostOriginal, currency),
    discountToman: toToman(discountOriginal, currency),
    grandTotalToman: toToman(grandTotalOriginal, currency),
    shippingMethod,
    trackingCode,
    paymentMethod,
    customerNotes: '',
    warnings,
  };
}

function parseEcaInvoice(html: string): ExtractedInvoiceDTO {
  const baseOrigin = 'https://eshop.eca.ir';
  const currency: InvoiceCurrency = html.includes('تومان') && !html.includes('ریال') ? 'IRT' : 'IRR';
  const warnings: string[] = [];

  // Source URL
  const ogUrlMatch =
    /<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i.exec(html) ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url["']/i.exec(html);
  const sourceUrl = ogUrlMatch?.[1] ? resolveProductUrl(ogUrlMatch[1], baseOrigin) : '';

  // Order reference number
  let orderNumber = '';
  const refMatch = /class=["'][^"']*order-detail-reference[^"']*["'][^>]*>([\s\S]*?)<\//i.exec(html);
  if (refMatch) {
    orderNumber = toEnglishDigits(stripTags(refMatch[1]));
  } else {
    const titleNum = /سفارش\s*[#_:\s]*([0-9۰-۹]+)/.exec(html);
    if (titleNum) orderNumber = toEnglishDigits(titleNum[1]);
  }

  // Date
  let orderDate = '';
  const dateMatch = /تاریخ\s*ثبت\s*سفارش\s*:?\s*(?:<[^>]+>\s*)*([0-9۰-۹]{4}[/-][0-9۰-۹]{1,2}[/-][0-9۰-۹]{1,2})/i.exec(
    html,
  );
  if (dateMatch) {
    orderDate = normalizeExtractedDate(dateMatch[1]);
  }

  // Items table (#order-products ONLY — avoids mobile duplicate .order-items)
  const items: ExtractedInvoiceItem[] = [];
  let subtotalOriginal = 0;
  let shippingCostOriginal = 0;
  let discountOriginal = 0;
  let grandTotalOriginal = 0;

  const prodTable = extractBalancedTagBlock(
    html,
    /<table[^>]+id=["']order-products["'][^>]*>/i,
    'table',
  );
  if (prodTable) {
    const tbodyMatch = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(prodTable);
    const bodyHtml = tbodyMatch ? tbodyMatch[1] : prodTable;
    const trs = [...bodyHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    for (const tr of trs) {
      const tds = getCells(tr[1]);
      if (tds.length < 4) continue;

      const nameTd = tds[0];
      const aMatch = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(nameTd);
      const productUrl = aMatch?.[1] ? resolveProductUrl(aMatch[1], baseOrigin) : '';
      let name = aMatch?.[2] ? stripTags(aMatch[2]) : '';

      const fullCellText = stripTags(nameTd);
      const skuMatch = /کد\s*کالا\s*:?\s*([A-Za-z0-9۰-۹_-]+)/.exec(fullCellText);
      const sku = skuMatch ? toEnglishDigits(skuMatch[1]) : '';
      if (!name) {
        name = fullCellText.replace(/کد\s*کالا\s*:?\s*[A-Za-z0-9۰-۹_-]+/g, '').trim();
      }

      const quantity = parseQty(stripTags(tds[1]));
      const unitPriceOriginal = parseAmount(stripTags(tds[2]));
      const totalPriceOriginal = parseAmount(stripTags(tds[3])) || quantity * unitPriceOriginal;

      items.push({
        index: items.length + 1,
        name,
        sku,
        partNumber: sku,
        description: '',
        productUrl,
        quantity,
        unitPriceOriginal,
        totalPriceOriginal,
        unitPriceToman: toToman(unitPriceOriginal, currency),
        totalPriceToman: toToman(totalPriceOriginal, currency),
      });
    }

    const tfootMatch = /<tfoot[^>]*>([\s\S]*?)<\/tfoot>/i.exec(prodTable);
    if (tfootMatch) {
      const fRows = [...tfootMatch[1].matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi)];
      for (const fr of fRows) {
        const cls = fr[1] || '';
        const tds = getCells(fr[2]).map((c) => stripTags(c));
        if (tds.length < 2) continue;
        const lbl = tds[0];
        const amt = parseAmount(tds[tds.length - 1]);
        if (/line-products/i.test(cls) || lbl.includes('کالاها')) {
          subtotalOriginal = amt;
        } else if (/line-shipping/i.test(cls) || lbl.includes('ارسال')) {
          shippingCostOriginal = amt;
        } else if (/line-discount|voucher/i.test(cls) || lbl.includes('تخفیف')) {
          discountOriginal += amt;
        } else if (/line-total/i.test(cls) || lbl.includes('مجموع')) {
          grandTotalOriginal = amt;
        }
      }
    }
  }

  // Bottom cards (.order-bottom-card -> shipping carrier, tracking, payment method)
  let shippingMethod = '';
  let trackingCode = '';
  let paymentMethod = '';
  const rowPairs = [
    ...html.matchAll(
      /<span[^>]+class=["'][^"']*obc-lbl[^"']*["'][^>]*>([\s\S]*?)<\/span>\s*<span[^>]+class=["'][^"']*obc-val[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi,
    ),
  ];
  for (const pair of rowPairs) {
    const lbl = stripTags(pair[1]);
    const val = stripTags(pair[2]);
    if (lbl === 'حامل' && !shippingMethod) shippingMethod = val;
    if (lbl.includes('کد رهگیری') && !trackingCode) trackingCode = toEnglishDigits(val);
    if (lbl.includes('روش پرداخت') && !paymentMethod) paymentMethod = val;
    if (lbl === 'تاریخ' && !orderDate) orderDate = normalizeExtractedDate(val);
  }

  if (subtotalOriginal === 0) {
    subtotalOriginal = items.reduce((s, it) => s + it.totalPriceOriginal, 0);
  }
  if (grandTotalOriginal === 0) {
    grandTotalOriginal = Math.max(0, subtotalOriginal + shippingCostOriginal - discountOriginal);
  }
  if (items.length === 0) {
    warnings.push('هیچ ردیف کالایی در جدول فاکتور فروشگاه ECA یافت نشد.');
  }

  return {
    storeKey: 'eca',
    storeName: 'فروشگاه ECA',
    sourceUrl,
    invoiceNumber: '',
    orderNumber,
    orderDate,
    status: '',
    originalCurrency: currency,
    currencyLabel: currency === 'IRR' ? 'ریال' : 'تومان',
    items,
    subtotalOriginal,
    shippingCostOriginal,
    discountOriginal,
    grandTotalOriginal,
    subtotalToman: toToman(subtotalOriginal, currency),
    shippingCostToman: toToman(shippingCostOriginal, currency),
    discountToman: toToman(discountOriginal, currency),
    grandTotalToman: toToman(grandTotalOriginal, currency),
    shippingMethod,
    trackingCode,
    paymentMethod,
    customerNotes: '',
    warnings,
  };
}

function parseGenericInvoice(html: string): ExtractedInvoiceDTO {
  const warnings: string[] = [];
  const hasRial = /ریال/.test(html);
  const hasToman = /تومان/.test(html);
  const currency: InvoiceCurrency = hasRial && !hasToman ? 'IRR' : 'IRT';

  const titleText = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');
  const orderNumMatch = /(?:سفارش|فاکتور|order|invoice)[^\d۰-۹]{0,12}([0-9۰-۹]{3,})/i.exec(
    `${titleText} ${stripTags(html.slice(0, 6000))}`,
  );
  const orderNumber = orderNumMatch ? toEnglishDigits(orderNumMatch[1]) : '';
  const orderDate = normalizeExtractedDate(html.slice(0, 15000));

  const items: ExtractedInvoiceItem[] = [];
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  for (const tbl of tables) {
    const trs = [...tbl[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (trs.length < 2) continue;
    const headerCells = getCells(trs[0][1]).map((c) => stripTags(c));
    const headerJoined = headerCells.join(' ');
    if (!/(کالا|محصول|شرح|نام|product|item)/i.test(headerJoined)) continue;
    if (!/(قیمت|مبلغ|مجموع|price|total)/i.test(headerJoined)) continue;

    const nameIdx = headerCells.findIndex((h) => /(کالا|محصول|شرح|نام|product|item)/i.test(h));
    const qtyIdx = headerCells.findIndex((h) => /(تعداد|qty|quantity)/i.test(h));
    const unitIdx = headerCells.findIndex((h) => /(واحد|فی|قیمت واحد|unit|price)/i.test(h));
    const totalIdx = headerCells.findIndex((h) => /(جمع|مجموع|کل|subtotal|total)/i.test(h));

    for (let r = 1; r < trs.length; r++) {
      const rawCells = getCells(trs[r][1]);
      if (rawCells.length < 3) continue;
      const cells = rawCells.map((c) => stripTags(c));
      const name = cells[nameIdx >= 0 ? nameIdx : 0];
      if (!name || /^(جمع|مجموع|ارسال|تخفیف|مبلغ به حروف)/.test(name)) continue;

      const qty = qtyIdx >= 0 && cells[qtyIdx] ? parseQty(cells[qtyIdx]) : 1;
      const unitP = unitIdx >= 0 && cells[unitIdx] ? parseAmount(cells[unitIdx]) : 0;
      const totalP =
        totalIdx >= 0 && cells[totalIdx] ? parseAmount(cells[totalIdx]) : qty * unitP;
      if (unitP === 0 && totalP === 0) continue;

      items.push({
        index: items.length + 1,
        name,
        sku: '',
        partNumber: '',
        description: '',
        productUrl: extractFirstHref(rawCells[nameIdx >= 0 ? nameIdx : 0], 'https://example.com'),
        quantity: qty,
        unitPriceOriginal: unitP || Math.round(totalP / Math.max(1, qty)),
        totalPriceOriginal: totalP || qty * unitP,
        unitPriceToman: toToman(unitP || Math.round(totalP / Math.max(1, qty)), currency),
        totalPriceToman: toToman(totalP || qty * unitP, currency),
      });
    }
    if (items.length > 0) break;
  }

  if (items.length === 0) {
    warnings.push(
      'قالب این فایل HTML به‌طور خودکار شناسایی نشد. قالب‌های پشتیبانی‌شده: لیون الکترونیک، کافه ربات و فروشگاه ECA.',
    );
  } else {
    warnings.push('این فاکتور با الگوی عمومی استخراج شده است؛ لطفاً مقادیر را پیش از ثبت بررسی کنید.');
  }

  const subtotalOriginal = items.reduce((s, it) => s + it.totalPriceOriginal, 0);
  return {
    storeKey: 'generic',
    storeName: titleText ? titleText.split(/[|–—-]/)[0].trim().slice(0, 60) : 'فروشگاه نامشخص',
    sourceUrl: '',
    invoiceNumber: '',
    orderNumber,
    orderDate,
    status: '',
    originalCurrency: currency,
    currencyLabel: currency === 'IRR' ? 'ریال' : 'تومان',
    items,
    subtotalOriginal,
    shippingCostOriginal: 0,
    discountOriginal: 0,
    grandTotalOriginal: subtotalOriginal,
    subtotalToman: toToman(subtotalOriginal, currency),
    shippingCostToman: 0,
    discountToman: 0,
    grandTotalToman: toToman(subtotalOriginal, currency),
    shippingMethod: '',
    trackingCode: '',
    paymentMethod: '',
    customerNotes: '',
    warnings,
  };
}

/**
 * Pure parser for Iranian electronics store HTML order/invoice pages.
 * Supports Lion Electronic, CafeRobot, ECA eShop, plus a generic HTML table fallback.
 */
export function parseInvoiceHtml(html: string): ExtractedInvoiceDTO {
  const input = typeof html === 'string' ? html : '';
  if (!input.trim()) {
    return {
      storeKey: 'generic',
      storeName: 'نامشخص',
      sourceUrl: '',
      invoiceNumber: '',
      orderNumber: '',
      orderDate: '',
      status: '',
      originalCurrency: 'IRT',
      currencyLabel: 'تومان',
      items: [],
      subtotalOriginal: 0,
      shippingCostOriginal: 0,
      discountOriginal: 0,
      grandTotalOriginal: 0,
      subtotalToman: 0,
      shippingCostToman: 0,
      discountToman: 0,
      grandTotalToman: 0,
      shippingMethod: '',
      trackingCode: '',
      paymentMethod: '',
      customerNotes: '',
      warnings: ['محتوای فایل HTML خالی است.'],
    };
  }

  const store = detectStore(input);
  if (store === 'lion') return parseLionInvoice(input);
  if (store === 'caferobot') return parseCafeRobotInvoice(input);
  if (store === 'eca') return parseEcaInvoice(input);
  return parseGenericInvoice(input);
}
