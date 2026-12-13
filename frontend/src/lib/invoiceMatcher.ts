import { toEnglishDigits } from './jalali';
import type { PartSummary } from './types';

export type PartMatchReason = 'url' | 'code' | 'name';

export interface PartMatchResult {
  partId: number;
  partName: string;
  reason: PartMatchReason;
}

export interface MatchableInvoiceItem {
  name: string;
  sku: string;
  partNumber: string;
  productUrl: string;
}

/** Normalizes Persian/Arabic letter variants, digits, and whitespace for comparison. */
export function normalizePersianText(input: string): string {
  return toEnglishDigits(String(input ?? ''))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ۀ/g, 'ه')
    .replace(/ة/g, 'ه')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalizes a product URL for reliable matching across http/https, www, trailing slashes, and encoding. */
export function normalizeProductUrl(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    let pathname = parsed.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      // keep original pathname if percent-encoding is malformed
    }
    pathname = pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

/** Extracts store-specific stable product ID from URL when available (e.g. Lion /products/2201-..., ECA /21215-...). */
function extractStoreProductKey(normalizedUrl: string): string {
  if (!normalizedUrl) return '';
  const lion = /^lionelectronic\.ir\/products\/(\d+)(?:-|$)/.exec(normalizedUrl);
  if (lion) return `lion:${lion[1]}`;
  const eca = /^eshop\.eca\.ir\/.*\/(\d+)-/.exec(normalizedUrl);
  if (eca) return `eca:${eca[1]}`;
  return '';
}

function containsWholeCodeToken(haystack: string, code: string): boolean {
  const cleanCode = toEnglishDigits(code).trim().toLowerCase();
  if (cleanCode.length < 4) return false;
  const hay = toEnglishDigits(haystack).toLowerCase();
  const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return re.test(hay);
}

/**
 * Matches an extracted invoice item against existing inventory parts without false positives.
 * Priority:
 *   1. Exact normalized product URL (or store product ID in URL)
 *   2. Exact part number / SKU token found in part name or description
 *   3. Exact normalized Persian/English name match
 */
export function matchExtractedItemToPart(
  item: MatchableInvoiceItem,
  parts: PartSummary[],
): PartMatchResult | null {
  if (parts.length === 0) return null;

  const itemUrl = normalizeProductUrl(item.productUrl);
  const itemStoreKey = extractStoreProductKey(itemUrl);

  // 1) Product URL match (sourceUrl or lastLink)
  if (itemUrl) {
    for (const part of parts) {
      const candidates = [part.sourceUrl, part.lastLink]
        .map((u) => normalizeProductUrl(u))
        .filter(Boolean);
      for (const cand of candidates) {
        if (cand === itemUrl) {
          return { partId: part.id, partName: part.name, reason: 'url' };
        }
        if (itemStoreKey && extractStoreProductKey(cand) === itemStoreKey) {
          return { partId: part.id, partName: part.name, reason: 'url' };
        }
      }
    }
  }

  // 2) Exact Part Number or SKU token match
  const codes = Array.from(
    new Set(
      [item.partNumber, item.sku]
        .map((c) => toEnglishDigits(String(c ?? '')).trim())
        .filter((c) => c.length >= 4),
    ),
  );
  if (codes.length > 0) {
    for (const part of parts) {
      for (const code of codes) {
        // Avoid matching short purely numeric codes (like 4-digit Lion IDs "2201") against random text
        // unless explicitly labeled as "کد کالا: 2201" in description.
        const isShortNumeric = /^\d{4,5}$/.test(code);
        if (isShortNumeric) {
          const labeledRe = new RegExp(`کد\\s*کالا\\s*:?\\s*${code}(?:\\D|$)`);
          if (labeledRe.test(toEnglishDigits(part.description))) {
            return { partId: part.id, partName: part.name, reason: 'code' };
          }
          continue;
        }
        if (
          containsWholeCodeToken(part.name, code) ||
          containsWholeCodeToken(part.description, code)
        ) {
          return { partId: part.id, partName: part.name, reason: 'code' };
        }
      }
    }
  }

  // 3) Exact normalized name match
  const itemNormName = normalizePersianText(item.name);
  if (itemNormName.length >= 4) {
    for (const part of parts) {
      const partNormName = normalizePersianText(part.name);
      if (partNormName && partNormName === itemNormName) {
        return { partId: part.id, partName: part.name, reason: 'name' };
      }
    }
  }

  return null;
}

/** Stable deduplication key for grouping identical new rows inside a single invoice. */
export function buildNewPartDedupKey(item: MatchableInvoiceItem): string {
  const urlKey = normalizeProductUrl(item.productUrl);
  if (urlKey) return `url:${urlKey}`;
  const code = toEnglishDigits(item.partNumber || item.sku).trim().toLowerCase();
  if (code.length >= 5) return `code:${code}`;
  return `name:${normalizePersianText(item.name)}`;
}
