"""Unit tests for HTML invoice parser (Lion Electronic, CafeRobot, ECA eShop)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from invoice_parser import parse_invoice_html


class TestInvoiceParser(unittest.TestCase):
    def test_lion_electronic_synthetic(self):
        html = """<!doctype html><html><head>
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
          </tbody></table>
          <table class="invoice-summary-table"><tbody>
            <tr><td>نوع و هزینه ارسال: پست پیشتاز</td><td>500,000 <small>ریال</small></td></tr>
            <tr><td>تخفیف</td><td>10,000 <small>ریال</small></td></tr>
            <tr class="invoice-order-total-row"><td>مجموع سفارش</td><td>2,110,000 <small>ریال</small></td></tr>
            <tr class="invoice-description-row"><td>توضیحات</td><td>بسته بندی محکم</td></tr>
            <tr><td>کد رهگیری</td><td>12345678901234567890</td></tr>
          </tbody></table>
          <p>کلیه مبالغ به ریال می باشد</p>
        </body></html>"""

        res = parse_invoice_html(html)
        self.assertEqual(res["storeKey"], "lion")
        self.assertEqual(res["invoiceNumber"], "5001")
        self.assertEqual(res["orderNumber"], "99901")
        self.assertEqual(res["orderDate"], "۱۴۰۵/۰۷/۰۸")
        self.assertEqual(res["originalCurrency"], "IRR")
        self.assertEqual(len(res["items"]), 1)
        self.assertEqual(res["items"][0]["unitPriceToman"], 1620)
        self.assertEqual(res["items"][0]["totalPriceToman"], 162000)
        self.assertEqual(res["grandTotalToman"], 211000)

    def test_caferobot_synthetic(self):
        html = """<!doctype html><html><head><title>سفارش # 100166000 | کافه ربات</title></head><body>
          <h1 class="page-title"><span>سفارش # 100166000</span></h1>
          <span class="order-status">کامل شده</span>
          <div class="order-date"><span class="label">Order Date:</span><span>1404/5/17</span></div>
          <div class="tracking-number"><a href="#">205690414901098180037111</a></div>
          <table id="my-orders-table">
            <tbody>
              <tr id="order-item-row-10">
                <td class="col name">
                  <a href="https://thecaferobot.com/store/ams1117"><strong class="product-item-name">ماژول رگولاتور AMS1117</strong></a>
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
              <tr class="shipping"><th>ارسال</th><td><span class="price">‎تومان63٬000</span></td></tr>
              <tr class="grand_total"><th>مبلغ کل نهایی</th><td><span class="price">‎تومان205٬000</span></td></tr>
              <tr class="base_grandtotal"><th>ریال</th><td><span class="price">‎ریال2٬050٬000٫00</span></td></tr>
            </tfoot>
          </table>
        </body></html>"""

        res = parse_invoice_html(html)
        self.assertEqual(res["storeKey"], "caferobot")
        self.assertEqual(res["orderNumber"], "100166000")
        self.assertEqual(res["orderDate"], "۱۴۰۴/۰۵/۱۷")
        self.assertEqual(res["items"][0]["quantity"], 10)
        self.assertEqual(res["grandTotalToman"], 205000)

    def test_eca_synthetic(self):
        html = """<!doctype html><html><head>
          <meta property="og:url" content="https://eshop.eca.ir/index.php?controller=order-detail&id_order=752515" />
        </head><body>
          <span class="order-detail-reference">752515</span>
          <div>تاریخ ثبت سفارش: <bdi>1405/08/26</bdi></div>
          <table id="order-products">
            <tbody>
              <tr>
                <td><strong><a href="https://eshop.eca.ir/pc817">تراشه اپتوکوپلر PC817</a></strong><br/><small>کد کالا: 2101009003</small></td>
                <td>5</td><td>69,800&nbsp;ریال</td><td>349,000&nbsp;ریال</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="line-products"><td>کالاها</td><td>349,000 ریال</td></tr>
              <tr class="line-shipping"><td>ارسال</td><td>208,000 ریال</td></tr>
              <tr class="line-total"><td>مجموع</td><td>557,000 ریال</td></tr>
            </tfoot>
          </table>
          <div class="order-bottom-card">
            <div class="obc-row"><span class="obc-lbl">حامل</span><span class="obc-val">تیپاکس</span></div>
            <div class="obc-row"><span class="obc-lbl">کد رهگیری</span><span class="obc-val">504942026111</span></div>
          </div>
        </body></html>"""

        res = parse_invoice_html(html)
        self.assertEqual(res["storeKey"], "eca")
        self.assertEqual(res["orderNumber"], "752515")
        self.assertEqual(res["orderDate"], "۱۴۰۵/۰۸/۲۶")
        self.assertEqual(res["items"][0]["totalPriceToman"], 34900)
        self.assertEqual(res["grandTotalToman"], 55700)
        self.assertEqual(res["trackingCode"], "504942026111")


if __name__ == "__main__":
    unittest.main()
