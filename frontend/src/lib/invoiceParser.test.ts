import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildInvoiceCsv, buildPrintableInvoiceHtml } from './invoiceExport';
import { parseInvoiceHtml } from './invoiceParser';

describe('HTML Invoice Parser — Synthetic Fixtures', () => {
  it('extracts Lion Electronic invoice with Rial -> Toman conversion', () => {
    const html = `<!doctype html><html><head>
      <link rel="canonical" href="https://lionelectronic.ir/profile/orders/view/99901" />
    </head><body>
      <table class="invoice-header-table"><tbody>
        <tr><td>شماره فاکتور</td><td>5001</td><td><h4>فاکتور فروش</h4></td><td>تاریخ ثبت سفارش</td><td>1405/07/08 14:30</td></tr>
        <tr><td>شماره سفارش</td><td>99901</td></tr>
      </tbody></table>
      <table class="product-list-factor"><tbody>
        <tr><th>ردیف</th><th>کد کالا</th><th>نام کالا</th><th>تعداد</th><th>واحد</th><th>مجموع</th></tr>
        <tr>
          <td>1</td><td>2201</td>
          <td><a class="invoice-product-link" href="/products/2201-XL-3216SURC">XL-3216SURC</a>
          <div class="invoice-product-short-description"><p>ال ای دی قرمز 1206</p><p>Red LED 1206</p></div></td>
          <td>100</td><td>16,200</td><td>1,620,000</td>
        </tr>
        <tr class="invoice-total-row"><td colspan="5">جمع کل</td><td>1,620,000 ریال</td></tr>
        <tr class="invoice-words-row"><td colspan="6">مبلغ به حروف</td></tr>
      </tbody></table>
      <table class="invoice-summary-table"><tbody>
        <tr><td>نوع و هزینه ارسال: پست پیشتاز</td><td>500,000 <small>ریال</small></td></tr>
        <tr><td>تخفیف</td><td>10,000 <small>ریال</small></td></tr>
        <tr class="invoice-order-total-row"><td>مجموع سفارش</td><td>2,110,000 <small>ریال</small></td></tr>
        <tr class="invoice-description-row"><td>توضیحات</td><td>بسته بندی محکم باشد</td></tr>
        <tr><td>کد رهگیری</td><td>12345678901234567890</td></tr>
      </tbody></table>
      <p>کلیه مبالغ به ریال می باشد</p>
    </body></html>`;

    const res = parseInvoiceHtml(html);
    assert.equal(res.storeKey, 'lion');
    assert.equal(res.storeName, 'لیون الکترونیک');
    assert.equal(res.invoiceNumber, '5001');
    assert.equal(res.orderNumber, '99901');
    assert.equal(res.orderDate, '۱۴۰۵/۰۷/۰۸');
    assert.equal(res.originalCurrency, 'IRR');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].sku, '2201');
    assert.equal(res.items[0].partNumber, 'XL-3216SURC');
    assert.equal(res.items[0].productUrl, 'https://lionelectronic.ir/products/2201-XL-3216SURC');
    assert.equal(res.items[0].quantity, 100);
    assert.equal(res.items[0].unitPriceOriginal, 16200);
    assert.equal(res.items[0].unitPriceToman, 1620);
    assert.equal(res.items[0].totalPriceToman, 162000);
    assert.equal(res.shippingCostToman, 50000);
    assert.equal(res.discountToman, 1000);
    assert.equal(res.grandTotalToman, 211000);
    assert.equal(res.shippingMethod, 'پست پیشتاز');
    assert.equal(res.trackingCode, '12345678901234567890');
    assert.equal(res.customerNotes, 'بسته بندی محکم باشد');
  });

  it('extracts CafeRobot Magento invoice and handles duplicate ordered/shipped qty labels', () => {
    const html = `<!doctype html><html><head><title>سفارش # 100166000 | کافه ربات</title></head><body>
      <h1 class="page-title"><span>سفارش # 100166000</span></h1>
      <span class="order-status">کامل شده</span>
      <div class="order-date"><span class="label">Order Date:</span><span>1404/5/17</span></div>
      <div class="tracking-number"><a href="#">205690414901098180037111</a></div>
      <table id="my-orders-table">
        <tbody>
          <tr id="order-item-row-10">
            <td class="col name">
              <a href="https://thecaferobot.com/store/ams1117"><strong class="product product-item-name">ماژول رگولاتور AMS1117</strong></a>
              <dl class="item-options"><dt>مدل</dt><dd>3.3V</dd></dl>
            </td>
            <td class="col sku">BAT-02-037</td>
            <td class="col price"><span class="price">‎تومان14٬200</span></td>
            <td class="col qty"><ul class="items-qty">
              <li class="item"><span class="title">سفارش داده شده</span><span class="content">10</span></li>
              <li class="item"><span class="title">ارسال شده</span><span class="content">10</span></li>
            </ul></td>
            <td class="col subtotal"><span class="price">‎تومان142٬000</span></td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="subtotal"><th>قیمت کالا(ها)</th><td><span class="price">‎تومان142٬000</span></td></tr>
          <tr class="shipping"><th>ارسال و حمل و نقل</th><td><span class="price">‎تومان63٬000</span></td></tr>
          <tr class="grand_total"><th>مبلغ کل نهایی</th><td><span class="price">‎تومان205٬000</span></td></tr>
          <tr class="base_grandtotal"><th>مبلغ ریالی</th><td><span class="price">‎ریال2٬050٬000٫00</span></td></tr>
        </tfoot>
      </table>
      <div class="box box-order-shipping-method"><div class="box-content">پست پیشتاز</div></div>
      <div class="box box-order-billing-method"><div class="box-content">زرین پال</div></div>
    </body></html>`;

    const res = parseInvoiceHtml(html);
    assert.equal(res.storeKey, 'caferobot');
    assert.equal(res.orderNumber, '100166000');
    assert.equal(res.orderDate, '۱۴۰۴/۰۵/۱۷');
    assert.equal(res.status, 'کامل شده');
    assert.equal(res.originalCurrency, 'IRT');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].quantity, 10);
    assert.match(res.items[0].name, /3\.3V/);
    assert.equal(res.items[0].sku, 'BAT-02-037');
    assert.equal(res.items[0].unitPriceToman, 14200);
    assert.equal(res.items[0].totalPriceToman, 142000);
    assert.equal(res.shippingCostToman, 63000);
    assert.equal(res.grandTotalToman, 205000);
    assert.equal(res.trackingCode, '205690414901098180037111');
  });

  it('extracts ECA eShop PrestaShop invoice without duplicating mobile rows', () => {
    const html = `<!doctype html><html><head>
      <meta property="og:url" content="https://eshop.eca.ir/index.php?controller=order-detail&id_order=752515" />
    </head><body>
      <span class="order-detail-reference">752515</span>
      <div>تاریخ ثبت سفارش: <bdi>1405/08/26</bdi></div>
      <table id="order-products">
        <tbody>
          <tr>
            <td><strong><a href="https://eshop.eca.ir/pc817">تراشه اپتوکوپلر PC817</a></strong><br/><small>کد کالا: 2101009003</small></td>
            <td>5</td>
            <td>69,800&nbsp;ریال</td>
            <td>349,000&nbsp;ریال</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="line-products"><td>کالاها</td><td>349,000 ریال</td></tr>
          <tr class="line-shipping"><td>ارسال و بسته‌بندی</td><td>208,000 ریال</td></tr>
          <tr class="line-total"><td>مجموع</td><td>557,000 ریال</td></tr>
        </tfoot>
      </table>
      <div class="order-items d-block d-lg-none"><table><tbody><tr><td>Duplicate mobile row</td></tr></tbody></table></div>
      <div class="order-bottom-card">
        <div class="obc-row"><span class="obc-lbl">حامل</span><span class="obc-val">تیپاکس</span></div>
        <div class="obc-row"><span class="obc-lbl">کد رهگیری</span><span class="obc-val">504942026111</span></div>
        <div class="obc-row"><span class="obc-lbl">روش پرداخت</span><span class="obc-val">به پرداخت ملت</span></div>
      </div>
    </body></html>`;

    const res = parseInvoiceHtml(html);
    assert.equal(res.storeKey, 'eca');
    assert.equal(res.orderNumber, '752515');
    assert.equal(res.orderDate, '۱۴۰۵/۰۸/۲۶');
    assert.equal(res.originalCurrency, 'IRR');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].name, 'تراشه اپتوکوپلر PC817');
    assert.equal(res.items[0].sku, '2101009003');
    assert.equal(res.items[0].quantity, 5);
    assert.equal(res.items[0].unitPriceToman, 6980);
    assert.equal(res.items[0].totalPriceToman, 34900);
    assert.equal(res.shippingCostToman, 20800);
    assert.equal(res.grandTotalToman, 55700);
    assert.equal(res.shippingMethod, 'تیپاکس');
    assert.equal(res.trackingCode, '504942026111');
    assert.equal(res.paymentMethod, 'به پرداخت ملت');
  });

  it('escapes untrusted HTML in printable export and generates UTF-8 BOM CSV', () => {
    const html = buildPrintableInvoiceHtml({
      title: 'فاکتور <script>alert(1)</script>',
      storeName: 'فروشگاه تست',
      currencyUnit: 'تومان',
      items: [
        {
          name: 'قطعه <img onerror=alert(1)>',
          sku: 'SKU-1',
          quantity: 2,
          unitPrice: 5000,
          totalPrice: 10000,
          productUrl: 'javascript:alert(1)',
        },
      ],
      subtotal: 10000,
      grandTotal: 10000,
    });
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('javascript:alert(1)'));
    assert.ok(html.includes('&lt;script&gt;'));

    const csv = buildInvoiceCsv({
      title: 'تست',
      storeName: 'کافه ربات',
      currencyUnit: 'تومان',
      items: [{ name: 'مقاومت، 10K', sku: 'R10K', quantity: 10, unitPrice: 500, totalPrice: 5000 }],
      subtotal: 5000,
      grandTotal: 5000,
    });
    assert.ok(csv.startsWith('\ufeff'));
    assert.ok(csv.includes('مقاومت، 10K'));
  });
});

// Local verification against real uploaded sample files when present in workspace
const sampleLion = path.resolve('public/assets/aistudio/_____________-_____________119622_d7e4e0e4.htm');
const sampleCafe = path.resolve('public/assets/aistudio/________100166000_4382a359.htm');
const sampleEca = path.resolve('public/assets/aistudio/______________752515__534c19dc.htm');

if (fs.existsSync(sampleLion) && fs.existsSync(sampleCafe) && fs.existsSync(sampleEca)) {
  describe('HTML Invoice Parser — Real Store HTML Verification', () => {
    it('accurately parses Lion Electronic sample (10 items, 10,916,200 IRR)', () => {
      const res = parseInvoiceHtml(fs.readFileSync(sampleLion, 'utf8'));
      assert.equal(res.storeKey, 'lion');
      assert.equal(res.invoiceNumber, '14836');
      assert.equal(res.orderNumber, '119622');
      assert.equal(res.orderDate, '۱۴۰۵/۰۷/۰۸');
      assert.equal(res.originalCurrency, 'IRR');
      assert.equal(res.items.length, 10);
      assert.equal(res.subtotalOriginal, 10416201);
      assert.equal(res.shippingCostOriginal, 500000);
      assert.equal(res.grandTotalOriginal, 10916200);
      assert.equal(res.grandTotalToman, 1091620);
      assert.equal(res.trackingCode, '187390519500466200037107');
      assert.equal(res.items[0].partNumber, 'XL-3216SURC');
      assert.equal(res.items[0].quantity, 100);
    });

    it('accurately parses CafeRobot sample (6 items, 404,440 IRT)', () => {
      const res = parseInvoiceHtml(fs.readFileSync(sampleCafe, 'utf8'));
      assert.equal(res.storeKey, 'caferobot');
      assert.equal(res.orderNumber, '100166000');
      assert.equal(res.orderDate, '۱۴۰۴/۰۵/۱۷');
      assert.equal(res.originalCurrency, 'IRT');
      assert.equal(res.items.length, 6);
      assert.deepEqual(
        res.items.map((i) => i.quantity),
        [1, 1, 1, 1, 1, 10],
      );
      assert.equal(res.subtotalToman, 341440);
      assert.equal(res.shippingCostToman, 63000);
      assert.equal(res.grandTotalToman, 404440);
      assert.equal(res.trackingCode, '205690414901098180037111');
    });

    it('accurately parses ECA eShop sample (17 items, 27,589,500 IRR)', () => {
      const res = parseInvoiceHtml(fs.readFileSync(sampleEca, 'utf8'));
      assert.equal(res.storeKey, 'eca');
      assert.equal(res.orderNumber, '752515');
      assert.equal(res.orderDate, '۱۴۰۵/۰۸/۲۶');
      assert.equal(res.originalCurrency, 'IRR');
      assert.equal(res.items.length, 17);
      assert.equal(res.subtotalOriginal, 27381500);
      assert.equal(res.shippingCostOriginal, 208000);
      assert.equal(res.grandTotalOriginal, 27589500);
      assert.equal(res.grandTotalToman, 2758950);
      assert.equal(res.trackingCode, '5049420261118141336058');
      assert.equal(res.items[0].sku, '2101009003');
      assert.equal(res.items[0].quantity, 5);
    });
  });
}
