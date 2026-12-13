import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildNewPartDedupKey,
  matchExtractedItemToPart,
  normalizePersianText,
  normalizeProductUrl,
} from './invoiceMatcher';
import type { PartSummary } from './types';

function makePart(overrides: Partial<PartSummary>): PartSummary {
  return {
    id: 1,
    name: 'قطعه تست',
    description: '',
    sourceUrl: '',
    imagePath: null,
    tagIds: [],
    createdAt: '۱۴۰۵/۰۱/۰۱',
    tags: [],
    quantityTotal: 5,
    quantityInUse: 0,
    quantityFree: 5,
    totalCost: 50000,
    avgPrice: 10000,
    lastVendor: '',
    lastLink: '',
    purchaseCount: 1,
    attachmentCount: 0,
    ...overrides,
  };
}

describe('Invoice-to-Inventory Part Matcher', () => {
  it('matches existing part by normalized product URL (ignoring www, protocol, trailing slash)', () => {
    const parts = [
      makePart({
        id: 11,
        name: 'ال ای دی قرمز SMD',
        sourceUrl: 'https://www.lionelectronic.ir/products/2201-XL-3216SURC/',
      }),
    ];
    const match = matchExtractedItemToPart(
      {
        name: 'ال ای دی قرمز 1206 (XL-3216SURC)',
        sku: '2201',
        partNumber: 'XL-3216SURC',
        productUrl: 'http://lionelectronic.ir/products/2201-XL-3216SURC',
      },
      parts,
    );
    assert.deepEqual(match, { partId: 11, partName: 'ال ای دی قرمز SMD', reason: 'url' });
  });

  it('matches existing part by exact partNumber / SKU token in name or description', () => {
    const parts = [
      makePart({
        id: 22,
        name: 'رگولاتور ولتاژ AMS1117 3.3V',
        description: 'کد کالا: BAT-02-037\nرگولاتور خطی',
      }),
    ];
    const match = matchExtractedItemToPart(
      {
        name: 'ماژول رگولاتور Ams1117 (مدل: 3.3V)',
        sku: 'BAT-02-037',
        partNumber: 'BAT-02-037',
        productUrl: '',
      },
      parts,
    );
    assert.deepEqual(match, { partId: 22, partName: 'رگولاتور ولتاژ AMS1117 3.3V', reason: 'code' });
  });

  it('matches existing part by normalized Persian name (Arabic/Persian ي/ی and ك/ک)', () => {
    const parts = [
      makePart({
        id: 33,
        name: 'تراشه اپتوکوپلر PC817 پکیج DIP',
      }),
    ];
    const match = matchExtractedItemToPart(
      {
        name: 'تراشه اپتوکوپلر PC817 پكيج DIP',
        sku: '999',
        partNumber: '',
        productUrl: '',
      },
      parts,
    );
    assert.deepEqual(match, { partId: 33, partName: 'تراشه اپتوکوپلر PC817 پکیج DIP', reason: 'name' });
  });

  it('does NOT falsely merge distinct parts that merely share a chip family keyword', () => {
    const parts = [
      makePart({
        id: 44,
        name: 'مبدل باک کاهنده LM2596 با نمایشگر ولتاژ',
        description: 'رگولاتور کاهنده ۳ آمپر',
      }),
      makePart({
        id: 45,
        name: 'ESP32-WROOM-32 DevKit USB-C',
        description: 'برد توسعه دوهسته‌ای',
      }),
    ];
    const match1 = matchExtractedItemToPart(
      {
        name: 'ماژول رگولاتور DC به DC کاهنده 3 آمپر LM2596HVS',
        sku: 'BAT-02-106',
        partNumber: 'BAT-02-106',
        productUrl: 'https://thecaferobot.com/store/lm2596hvs',
      },
      parts,
    );
    const match2 = matchExtractedItemToPart(
      {
        name: 'برد توسعه وای فای و بلوتوث LOLIN-D32 مبتنی بر ماژول ESP32-WROOM-32',
        sku: '3011012049',
        partNumber: '3011012049',
        productUrl: 'https://eshop.eca.ir/esp32/lolin-d32',
      },
      parts,
    );
    assert.equal(match1, null);
    assert.equal(match2, null);
  });

  it('builds consistent deduplication keys for identical rows inside one invoice', () => {
    assert.equal(
      normalizeProductUrl('https://www.lionelectronic.ir/products/2201-XL-3216SURC/'),
      'lionelectronic.ir/products/2201-xl-3216surc',
    );
    assert.equal(normalizePersianText('مقاومت ۱۰ کیلو ك'), 'مقاومت 10 کیلو ک');
    const k1 = buildNewPartDedupKey({
      name: 'LED',
      sku: '2201',
      partNumber: 'XL-3216SURC',
      productUrl: 'https://lionelectronic.ir/products/2201-XL-3216SURC',
    });
    const k2 = buildNewPartDedupKey({
      name: 'LED Red',
      sku: '2201',
      partNumber: 'XL-3216SURC',
      productUrl: 'https://www.lionelectronic.ir/products/2201-XL-3216SURC/',
    });
    assert.equal(k1, k2);
  });
});
